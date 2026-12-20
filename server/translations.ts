// The translation routes: asking for a recipe in a language, correcting a translation (those who may edit the recipe),
// translating all one's recipes into a language, and « My reading languages ». The work itself is in translate.ts.
import { isLang, type Lang } from 'descaps-common';
import type { BatchResult, ReadingLangs, TranslationEdit, TranslationState } from '../shared/api.ts';
import { applySegments, segments, sourceHash } from '../shared/translation.ts';
import { json, fail, now, parseIngredients, parseList } from './util.ts';
import { needAccount } from './account.ts';
import { reach, readRecipe, editableRecipe } from './sharing.ts';
import { PRIORITY, drain, enqueue, pending, readingLangs, recipeLang, saveTranslation, textOf, translationRow } from './translate.ts';
import { nameTags } from './tags.ts';
import type { Body, Env } from './types.ts';

/** What a request may leave running after its answer (the queue being drained). */
export interface Ctx { waitUntil(p: Promise<unknown>): void }
/** Drains a little of the queue after the answer is sent; a failure there is only logged. */
export const drainLater = (env: Env, ctx: Ctx | undefined, max = 1): void => {
  // Then the categories still missing their French or English name, with what is left of the day's budget.
  ctx?.waitUntil(drain(env, max).then(() => nameTags(env)).catch(e => console.log('Translation queue:', (e as Error).message)));
};
const langParam = (raw: unknown): Lang => isLang(raw) ? raw : fail(400, 'request.badLang');

/** POST /api/recipes/:id/translate { lang }: anyone who reads the recipe asks for it in a language; made first in the queue. */
export async function askTranslation(env: Env, req: Request, id: string, b: Body, ctx?: Ctx): Promise<Response> {
  const me = await needAccount(env, req);
  const r = await readRecipe(env, id, me, await reach(env, me));
  const lang = langParam(b.lang);
  const original = await recipeLang(env, r);
  const known = await translationRow(env, r.id, lang);
  if (lang !== original && (!known || (known.origin === 'machine' && known.source_hash !== await sourceHash(textOf(r), original)))) {
    await enqueue(env, r.id, lang, PRIORITY.reading, me.id);
    const out = await pending(env, r.id);
    drainLater(env, ctx);
    return json({ pending: out } satisfies { pending: TranslationState[] });
  }
  return json({ pending: await pending(env, r.id) } satisfies { pending: TranslationState[] });
}

/** GET /api/recipes/:id/translations/:lang: a translation to correct, text by text beside the original's. */
export async function translationForm(env: Env, req: Request, id: string, rawLang: string): Promise<Response> {
  const me = await needAccount(env, req);
  const { r } = await editableRecipe(env, id, me);
  const lang = langParam(rawLang), original = await recipeLang(env, r);
  if (lang === original) fail(400, 'translation.sameLang');
  const text = textOf(r), segs = segments(text), t = await translationRow(env, r.id, lang);
  const theirs = t ? segments({ title: t.title, summary: t.summary, yield: t.yield, notes: t.notes, ingredients: parseIngredients(t.ingredients), steps: parseList(t.steps) }) : null;
  // A translation made from an older text may not line up with it any more: then each text starts from the original.
  const fits = !!theirs && theirs.length === segs.length && theirs.every((s, k) => s.kind === segs[k].kind);
  const stale = !!t && t.source_hash !== await sourceHash(text, original);
  return json({
    lang, original, title: r.title, origin: t?.origin ?? null, review: !!t && (!!t.review || (stale && t.origin === 'human')), stale,
    segments: segs.map((s, k) => ({ kind: s.kind, source: s.text, text: fits ? theirs![k].text : s.text }))
  } satisfies TranslationEdit);
}

/** PUT /api/recipes/:id/translations/:lang { texts }: corrected by someone who may edit the recipe: « Reviewed ». */
export async function saveCorrection(env: Env, req: Request, id: string, rawLang: string, b: Body): Promise<Response> {
  const me = await needAccount(env, req);
  const { r } = await editableRecipe(env, id, me);
  const lang = langParam(rawLang), original = await recipeLang(env, r);
  if (lang === original) fail(400, 'translation.sameLang');
  const text = textOf(r);
  const t = Array.isArray(b.texts) ? applySegments(text, b.texts, lang) : null;
  if (!t) fail(400, 'translation.badTexts');
  await saveTranslation(env, r.id, lang, t, await sourceHash(text, original), { human: me.id });
  // Nothing of it is waiting any more.
  await env.DB.prepare("UPDATE translation_requests SET status='done', updated=? WHERE recipe_id=? AND lang=? AND status='queued'").bind(now(), r.id, lang).run();
  return json({ ok: true });
}

/** POST /api/translations/batch { lang }: all my recipes into a language, after what people are reading. */
export async function translateMine(env: Env, req: Request, b: Body, ctx?: Ctx): Promise<Response> {
  const me = await needAccount(env, req);
  const lang = langParam(b.lang);
  const rows = (await env.DB.prepare(`SELECT r.id FROM recipes r WHERE r.owner=? AND (r.lang IS NULL OR r.lang<>?)
    AND NOT EXISTS (SELECT 1 FROM recipe_translations t WHERE t.recipe_id=r.id AND t.lang=?)
    AND NOT EXISTS (SELECT 1 FROM translation_requests q WHERE q.recipe_id=r.id AND q.lang=? AND q.status IN ('queued', 'working'))`)
    .bind(me.id, lang, lang, lang).all<{ id: string }>()).results;
  let queued = 0;
  for (const x of rows) {
    const r = await env.DB.prepare('SELECT id, lang, title, ingredients, steps FROM recipes WHERE id=?').bind(x.id)
      .first<{ id: string; lang: string | null; title: string; ingredients: string; steps: string }>();
    if (!r || await recipeLang(env, r) === lang) continue;
    await enqueue(env, r.id, lang, PRIORITY.batch, me.id);
    queued++;
  }
  if (queued) drainLater(env, ctx);
  return json({ queued } satisfies BatchResult);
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
    ON CONFLICT (account_id) DO UPDATE SET langs=excluded.langs, updated=excluded.updated`).bind(me.id, JSON.stringify(langs), now()).run();
  return json({ langs } satisfies ReadingLangs);
}
