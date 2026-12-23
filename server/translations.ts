// The translation routes: asking for a recipe in a language, correcting a translation (those who may edit the recipe),
// translating all one's recipes into a language, « Waiting translations », and « My reading languages ». The work itself is in translate.ts.
import { isLang, type Lang } from 'descaps-common';
import type { BatchResult, ReadingLangs, TranslationEdit, TranslationState, WaitingTranslation, WaitingView } from '../shared/api.ts';
import { AUTO_LANGS, applySegments, segments, sourceHash } from '../shared/translation.ts';
import { json, fail, now, parseIngredients, parseList } from './util.ts';
import { needAccount, type Account } from './account.ts';
import { reach, readable, readRecipe, editableRecipe } from './sharing.ts';
import {
  PRIORITY,
  drain,
  enqueue,
  paused,
  pending,
  readingLangs,
  recentFailure,
  recipeLang,
  saveTranslation,
  stateOf,
  textOf,
  translationRow,
  versionFor,
} from './translate.ts';
import { CARD_JOIN, TITLE, titlesView } from './titles.ts';
import { nameTags } from './tags.ts';
import type { Body, Env } from './types.ts';

/** What a request may leave running after its answer (the queue being drained). */
export interface Ctx {
  waitUntil(p: Promise<unknown>): void;
}
/** Drains a little of the queue after the answer is sent; a failure there is only logged. */
export const drainLater = (env: Env, ctx: Ctx | undefined, max = 1): void => {
  // Then the categories still missing their French or English name, with what is left of the day's budget.
  ctx?.waitUntil(
    drain(env, max)
      .then(() => nameTags(env))
      .catch(e => console.log('Translation queue:', (e as Error).message)),
  );
};
const langParam = (raw: unknown): Lang => (isLang(raw) ? raw : fail(400, 'request.badLang'));

/** POST /api/recipes/:id/translate { lang }: anyone who reads the recipe asks for it in a language; made first in the queue. */
export async function askTranslation(env: Env, req: Request, id: string, b: Body, ctx?: Ctx): Promise<Response> {
  const me = await needAccount(env, req);
  const r = await readRecipe(env, id, me, await reach(env, me));
  const lang = langParam(b.lang);
  const original = await recipeLang(env, r);
  const known = await translationRow(env, r.id, lang);
  if (lang !== original && (!known || (known.origin === 'machine' && known.source_hash !== (await sourceHash(textOf(r), original))))) {
    await enqueue(env, r.id, lang, PRIORITY.reading, me.id);
    const out = await pending(env, r.id);
    drainLater(env, ctx);
    return json({ pending: out } satisfies { pending: TranslationState[] });
  }
  return json({ pending: await pending(env, r.id) } satisfies { pending: TranslationState[] });
}

/**
 * POST /api/recipes/:id/opened: a signed-in reader has the recipe open (the page says so once it has been on screen a
 * moment, src/ui/opened.ts). Its translation into the page's language is queued first, when it has none this reader can
 * read, or the machine one they see is out of date (versionFor's `auto`). Answers what is on its way.
 */
export async function openRecipe(env: Env, req: Request, id: string, page: Lang, ctx?: Ctx): Promise<Response> {
  const me = await needAccount(env, req);
  const r = await readRecipe(env, id, me, await reach(env, me));
  const { view } = await versionFor(env, r, page, await readingLangs(env, me.id), null, true);
  if (view.auto) {
    const { lang } = view.auto;
    // French and English versions are everyone's: nobody asked for them (« Waiting translations »).
    await enqueue(env, r.id, lang, PRIORITY.reading, AUTO_LANGS.includes(lang) ? null : me.id);
    drainLater(env, ctx);
  }
  return json({ pending: view.auto ? await pending(env, r.id) : view.pending } satisfies { pending: TranslationState[] });
}

/** GET /api/recipes/:id/translations/:lang: a translation to correct, text by text beside the original's. */
export async function translationForm(env: Env, req: Request, id: string, rawLang: string): Promise<Response> {
  const me = await needAccount(env, req);
  const { r } = await editableRecipe(env, id, me);
  const lang = langParam(rawLang),
    original = await recipeLang(env, r);
  if (lang === original) fail(400, 'translation.sameLang');
  const text = textOf(r),
    segs = segments(text),
    t = await translationRow(env, r.id, lang);
  const theirs = t
    ? segments({
        title: t.title,
        summary: t.summary,
        yield: t.yield,
        notes: t.notes,
        ingredients: parseIngredients(t.ingredients),
        steps: parseList(t.steps),
      })
    : null;
  // A translation made from an older text may not line up with it any more: then each text starts from the original.
  const fits = !!theirs && theirs.length === segs.length && theirs.every((s, k) => s.kind === segs[k].kind);
  const stale = !!t && t.source_hash !== (await sourceHash(text, original));
  return json({
    lang,
    original,
    title: r.title,
    origin: t?.origin ?? null,
    review: !!t && (!!t.review || (stale && t.origin === 'human')),
    stale,
    segments: segs.map((s, k) => ({ kind: s.kind, source: s.text, text: fits ? theirs![k].text : s.text })),
  } satisfies TranslationEdit);
}

/** PUT /api/recipes/:id/translations/:lang { texts }: corrected by someone who may edit the recipe: « Reviewed ». */
export async function saveCorrection(env: Env, req: Request, id: string, rawLang: string, b: Body): Promise<Response> {
  const me = await needAccount(env, req);
  const { r } = await editableRecipe(env, id, me);
  const lang = langParam(rawLang),
    original = await recipeLang(env, r);
  if (lang === original) fail(400, 'translation.sameLang');
  const text = textOf(r);
  const t = Array.isArray(b.texts) ? applySegments(text, b.texts, lang) : null;
  if (!t) fail(400, 'translation.badTexts');
  await saveTranslation(env, r.id, lang, t, await sourceHash(text, original), { human: me.id });
  // Nothing of it is waiting any more.
  await env.DB.prepare("UPDATE translation_requests SET status='done', updated=? WHERE recipe_id=? AND lang=? AND status='queued'")
    .bind(now(), r.id, lang)
    .run();
  return json({ ok: true });
}

/** POST /api/translations/batch { lang }: all my recipes into a language, after what people are reading. */
export async function translateMine(env: Env, req: Request, b: Body, ctx?: Ctx): Promise<Response> {
  const me = await needAccount(env, req);
  const lang = langParam(b.lang);
  const rows = (
    await env.DB.prepare(`SELECT r.id FROM recipes r WHERE r.owner=? AND (r.lang IS NULL OR r.lang<>?)
    AND NOT EXISTS (SELECT 1 FROM recipe_translations t WHERE t.recipe_id=r.id AND t.lang=?)
    AND NOT EXISTS (SELECT 1 FROM translation_requests q WHERE q.recipe_id=r.id AND q.lang=? AND q.status IN ('queued', 'working'))`)
      .bind(me.id, lang, lang, lang)
      .all<{ id: string }>()
  ).results;
  let queued = 0;
  for (const x of rows) {
    const r = await env.DB.prepare('SELECT id, lang, title, ingredients, steps FROM recipes WHERE id=?')
      .bind(x.id)
      .first<{ id: string; lang: string | null; title: string; ingredients: string; steps: string }>();
    if (!r || (await recipeLang(env, r)) === lang) continue;
    await enqueue(env, r.id, lang, PRIORITY.batch, me.id);
    queued++;
  }
  if (queued) drainLater(env, ctx);
  return json({ queued } satisfies BatchResult);
}

const OPEN = "q.status IN ('queued', 'working')";
/**
 * The SQL condition « request q, on recipe r, concerns me », and its values: my recipe, or one I asked for on a recipe
 * I may still read. Always 0 or 1 (IS, never NULL), so that NOT gives everyone else's.
 */
async function concerns(env: Env, me: Account): Promise<{ where: string; binds: string[] }> {
  const { where, binds } = readable(me, await reach(env, me));
  return { where: `(r.owner=? OR (q.requested_by IS ? AND ${where}))`, binds: [me.id, me.id, ...binds] };
}
interface WaitingRow {
  id: number;
  recipe_id: string;
  title: string;
  lang: Lang;
  status: string;
  updated: string;
  error: string | null;
  priority: number;
  requested_by: string | null;
}
/**
 * The requests that concern me: the open ones, and the failures of the last day, unless asked again since or the
 * translation was written by someone meanwhile.
 */
async function concerning(env: Env, me: Account, lang: Lang): Promise<WaitingRow[]> {
  const mine = await concerns(env, me);
  return (
    await env.DB.prepare(`SELECT q.id, q.recipe_id, ${TITLE} title, q.lang, q.status, q.updated, q.error, q.priority, q.requested_by
    FROM translation_requests q JOIN recipes r ON r.id=q.recipe_id ${CARD_JOIN}
    WHERE (${OPEN} OR (q.status='failed' AND q.updated > ?
        AND NOT EXISTS (SELECT 1 FROM translation_requests n WHERE n.recipe_id=q.recipe_id AND n.lang=q.lang AND n.id>q.id)
        AND NOT EXISTS (SELECT 1 FROM recipe_translations t WHERE t.recipe_id=q.recipe_id AND t.lang=q.lang AND t.origin='human')))
      AND ${mine.where} ORDER BY q.priority, q.id`)
      .bind(lang, recentFailure(), ...mine.binds)
      .all<WaitingRow>()
  ).results.filter(q => isLang(q.lang));
}
async function waitingView(env: Env, me: Account, lang: Lang): Promise<WaitingView> {
  const rows = await concerning(env, me, lang),
    tomorrow = await paused(env);
  const requests = rows.map((q): WaitingTranslation => {
    const status = stateOf(q, tomorrow);
    // The error kept is technical: people get its kind only (work, translate.ts).
    return {
      id: q.id,
      recipe: q.recipe_id,
      title: q.title,
      lang: q.lang,
      status,
      ...(status === 'failed' ? { reason: q.error?.startsWith('answer did not fit') ? ('answer' as const) : ('service' as const) } : {}),
    };
  });
  // Everyone else's requests before my first waiting one: a count, never which ones.
  const k = requests.findIndex(q => q.status === 'queued' || q.status === 'tomorrow');
  let ahead = 0;
  if (k >= 0) {
    const mine = await concerns(env, me),
      first = rows[k];
    ahead =
      (
        await env.DB.prepare(`SELECT COUNT(*) n FROM translation_requests q JOIN recipes r ON r.id=q.recipe_id
      WHERE ${OPEN} AND (q.priority<? OR (q.priority=? AND q.id<?)) AND NOT ${mine.where}`)
          .bind(first.priority, first.priority, first.id, ...mine.binds)
          .first<{ n: number }>()
      )?.n ?? 0;
  }
  const rank = { failed: 0, working: 1, queued: 2, tomorrow: 2 };
  return { requests: requests.sort((a, b) => rank[a.status] - rank[b.status]), ahead, tomorrow };
}

/** GET /api/translations/waiting: « Waiting translations ». Like a recipe's page, looking at the queue drains it. */
export async function waitingTranslations(env: Env, req: Request, lang: Lang, ctx?: Ctx): Promise<Response> {
  const view = await waitingView(env, await needAccount(env, req), lang);
  if (view.requests.some(q => q.status === 'queued')) drainLater(env, ctx);
  return json(view satisfies WaitingView);
}
/**
 * POST /api/translations/retry { id? }: queues one failed request again, or all of them without an id; only those the
 * list shows me (404 otherwise). It keeps its priority and who asked for it, who still sees it.
 */
export async function retryTranslations(env: Env, req: Request, b: Body, lang: Lang, ctx?: Ctx): Promise<Response> {
  const me = await needAccount(env, req);
  const failed = (await concerning(env, me, lang)).filter(q => q.status === 'failed' && (b.id === undefined || q.id === b.id));
  if (!failed.length && b.id !== undefined) fail(404, 'request.notFound');
  for (const q of failed) await enqueue(env, q.recipe_id, q.lang, q.priority, q.requested_by);
  const view = await waitingView(env, me, lang);
  if (failed.length) drainLater(env, ctx);
  return json(view satisfies WaitingView);
}

/** GET /api/titles?ids=…: the titles a list waits for (titles.ts). Like the lists, asking drains the queue. */
export async function waitingTitles(env: Env, req: Request, lang: Lang, ctx?: Ctx): Promise<Response> {
  const view = await titlesView(env, req, lang);
  if (view.waiting.length && !view.tomorrow) drainLater(env, ctx);
  return json(view);
}

/** GET /api/reading-langs: the languages I read besides the page's. */
export async function getReadingLangs(env: Env, req: Request): Promise<Response> {
  const me = await needAccount(env, req);
  return json({ langs: await readingLangs(env, me.id) } satisfies ReadingLangs);
}
/** PUT /api/reading-langs { langs }: « My reading languages ». */
export async function putReadingLangs(env: Env, req: Request, b: Body): Promise<Response> {
  const me = await needAccount(env, req);
  if (!Array.isArray(b.langs) || !b.langs.every(isLang)) fail(400, 'request.badLang');
  const langs = [...new Set(b.langs as Lang[])];
  await env.DB.prepare(`INSERT INTO reading_langs (account_id, langs, updated) VALUES (?,?,?)
    ON CONFLICT (account_id) DO UPDATE SET langs=excluded.langs, updated=excluded.updated`)
    .bind(me.id, JSON.stringify(langs), now())
    .run();
  return json({ langs } satisfies ReadingLangs);
}
