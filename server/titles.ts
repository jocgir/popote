// The titles in lists, in the reader's language: a recipe translated into it shows that title; else its title alone is
// translated, many per model call, so a list reads in one's language without translating every recipe in it.
//
// The titles are kept, and queued, in title_translations (migrations/0011_title_translations.sql), apart from the full
// translations: a title never makes a recipe pass for translated. They are made after the recipes people are reading
// and the automatic French and English versions (drain, translate.ts), and stop at TITLES_SHARE of the day's cap: the
// rest is for the recipes.
import { isLang, type Lang } from 'descaps-common';
import type { TitlesView } from '../shared/api.ts';
import { LIMITS } from '../shared/recipe.ts';
import type { Segment } from '../shared/translation.ts';
import { fail, now } from './util.ts';
import { needAccount, type Account } from './account.ts';
import { reach, readable } from './sharing.ts';
import {
  MAX_TRIES,
  STUCK_MS,
  budget,
  estimate,
  modelInto,
  neurons,
  readingLangs,
  recentFailure,
  recipeLang,
  reserve,
  settle,
  spent,
  today,
  translator,
  type Outcome,
  type Translator,
} from './translate.ts';
import type { Env, RecipeRow } from './types.ts';

/** Titles per model call; fewer when trying again, so one that breaks the answer holds back less. */
export const TITLES = 40,
  TITLES_AGAIN = 8;
/** The part of the day's cap the titles may reach: past it, only recipes are translated. */
export const TITLES_SHARE = 0.75;
/** Ids asked about at once (GET /api/titles): the largest page of a list. */
const MAX_IDS = 100;
const inJson = 'IN (SELECT value FROM json_each(?))';

/**
 * A recipe's title in the reader's language: its translation's, else its title translated alone, else as written. The
 * queries that use it join CARD_JOIN, whose one value is that language (bound before the others).
 */
export const TITLE = 'COALESCE(tr.title, tt.title, r.title)';
export const CARD_JOIN = `CROSS JOIN (SELECT ? AS lang) page LEFT JOIN recipe_translations tr ON tr.recipe_id=r.id AND tr.lang=page.lang
  LEFT JOIN title_translations tt ON tt.recipe_id=r.id AND tt.lang=page.lang AND tt.title IS NOT NULL AND tt.source=r.title AND tt.source_lang=r.lang`;
/** The recipe has a title in the reader's language, or is written in it (CARD_JOIN). */
export const TITLED = '(r.lang IS page.lang OR tr.title IS NOT NULL OR tt.title IS NOT NULL) titled';

/** Titles may be made today: something is left of their part of the budget. */
async function room(env: Env): Promise<boolean> {
  const b = await budget(env);
  return b.neurons < b.cap * TITLES_SHARE && !(await spent(env));
}

/**
 * Queues the titles of these recipes in a language, unless one can already be read by this reader (translated into the
 * language, or written in or translated into one of their reading languages). A title changed since is queued again; one
 * that failed, only a day later.
 */
export async function queueTitles(env: Env, ids: string[], lang: Lang, reading: Lang[]): Promise<void> {
  const reads = JSON.stringify([lang, ...reading]);
  await env.DB.prepare(`INSERT INTO title_translations (recipe_id, lang, source, source_lang, status, updated)
    SELECT r.id, ?1, r.title, r.lang, 'queued', ?2 FROM recipes r WHERE r.id IN (SELECT value FROM json_each(?3))
      AND (r.lang IS NULL OR r.lang NOT IN (SELECT value FROM json_each(?4)))
      AND NOT EXISTS (SELECT 1 FROM recipe_translations t WHERE t.recipe_id=r.id AND t.lang IN (SELECT value FROM json_each(?4)))
    ON CONFLICT (recipe_id, lang) DO UPDATE SET source=excluded.source, source_lang=excluded.source_lang, title=NULL, status='queued', tries=0,
      updated=excluded.updated
    WHERE title_translations.source<>excluded.source OR title_translations.source_lang IS NOT excluded.source_lang
      OR (title_translations.status='failed' AND title_translations.updated<?5)`)
    .bind(lang, now(), JSON.stringify(ids), reads, recentFailure())
    .run();
}
/** Of these recipes, those whose title is on its way, and whether it waits for tomorrow's budget; undefined when none is. */
async function waiting(env: Env, ids: string[], lang: Lang): Promise<TitlesView | undefined> {
  const rows = (
    await env.DB.prepare(
      `SELECT recipe_id id FROM title_translations WHERE lang=? AND status IN ('queued', 'working') AND recipe_id ${inJson}`,
    )
      .bind(lang, JSON.stringify(ids))
      .all<{ id: string }>()
  ).results;
  return rows.length ? { waiting: rows.map(r => r.id), tomorrow: !(await room(env)) } : undefined;
}
/**
 * What a list says of the titles it shows: those not in the reader's language are queued, and their ids given, for the
 * page to put them in place once made. Signed-in readers only.
 */
export async function titlesFor(
  env: Env,
  me: Account | null,
  rows: { id: string; titled?: number }[],
  lang: Lang,
): Promise<TitlesView | undefined> {
  const ids = rows.filter(r => !r.titled).map(r => r.id);
  if (!me || !ids.length || !translator(env)) return undefined;
  await queueTitles(env, ids, lang, await readingLangs(env, me.id));
  return waiting(env, ids, lang);
}
/**
 * GET /api/titles?ids=…: the titles a list still waited for, in the page's language, those made since (`made`, by
 * recipe) and those still to come. Queues nothing. A recipe the reader may not read is left out.
 */
export async function titlesView(env: Env, req: Request, lang: Lang): Promise<TitlesView> {
  const me = await needAccount(env, req);
  const ids = (new URL(req.url).searchParams.get('ids') || '').split(',').filter(Boolean);
  if (!ids.length || ids.length > MAX_IDS) fail(400, 'request.notFound');
  const { where, binds } = readable(me, await reach(env, me));
  const rows = (
    await env.DB.prepare(`SELECT r.id, ${TITLE} title, ${TITLED} FROM recipes r ${CARD_JOIN} WHERE r.id ${inJson} AND ${where}`)
      .bind(lang, JSON.stringify(ids), ...binds)
      .all<{ id: string; title: string; titled: number }>()
  ).results;
  const left = rows.filter(r => !r.titled).map(r => r.id);
  return {
    ...((left.length ? await waiting(env, left, lang) : undefined) ?? { waiting: [], tomorrow: false }),
    made: Object.fromEntries(rows.filter(r => r.titled).map(r => [r.id, r.title])),
  };
}

// ---- Making them ----

interface TitleRow {
  recipe_id: string;
  lang: string;
  tries: number;
}
const OPEN = "(t.status='queued' OR (t.status='working' AND t.updated < ?))";

/** Takes the next titles, all from one language into another: those never tried first, then the oldest. */
async function claimTitles(env: Env): Promise<{ from: Lang; to: Lang; rows: TitleRow[] } | null> {
  const stuck = new Date(Date.now() - STUCK_MS).toISOString();
  const next = await env.DB.prepare(`SELECT t.lang, t.tries, r.id, r.lang source, r.title, r.ingredients, r.steps
    FROM title_translations t JOIN recipes r ON r.id=t.recipe_id WHERE ${OPEN} ORDER BY t.tries, t.updated, t.rowid LIMIT 1`)
    .bind(stuck)
    .first<{ lang: string; tries: number; id: string; source: string | null; title: string; ingredients: string; steps: string }>();
  if (!next || !isLang(next.lang)) return null;
  const from = await recipeLang(env, { ...next, lang: next.source } satisfies Pick<
    RecipeRow,
    'id' | 'lang' | 'title' | 'ingredients' | 'steps'
  >);
  const rows = (
    await env.DB.prepare(`UPDATE title_translations SET status='working', tries=tries+1, updated=? WHERE rowid IN (
        SELECT t.rowid FROM title_translations t JOIN recipes r ON r.id=t.recipe_id
        WHERE ${OPEN} AND t.lang=? AND t.tries=? AND r.lang=? ORDER BY t.updated, t.rowid LIMIT ?)
      RETURNING recipe_id, lang, tries`)
      .bind(now(), stuck, next.lang, next.tries, from, next.tries ? TITLES_AGAIN : TITLES)
      .all<TitleRow>()
  ).results;
  return rows.length ? { from, to: next.lang, rows } : null;
}
/** Titles a model gave, one line each and clipped; null for one that is empty or not a text. */
const clean = (t: unknown): string | null => (typeof t === 'string' && t.replace(/\s+/g, ' ').trim().slice(0, LIMITS.title)) || null;

/** Makes one batch of titles, within their part of the budget; null when there is none to make, or no room for them today. */
export async function workTitles(env: Env, tr: Translator): Promise<Outcome | null> {
  if (!(await room(env))) return null;
  const batch = await claimTitles(env);
  if (!batch) return null;
  const { from, to } = batch;
  const back = (rows: TitleRow[], tried: boolean): D1PreparedStatement[] =>
    rows.map(q =>
      env.DB.prepare('UPDATE title_translations SET status=?, tries=?, updated=? WHERE recipe_id=? AND lang=? AND status=?').bind(
        tried && q.tries >= MAX_TRIES ? 'failed' : 'queued',
        tried ? q.tries : q.tries - 1,
        now(),
        q.recipe_id,
        to,
        'working',
      ),
    );
  // As the recipes are now: one translated since, or now written in that language, needs no title of its own.
  const ids = JSON.stringify(batch.rows.map(q => q.recipe_id));
  const recipes = new Map(
    (
      await env.DB.prepare(`SELECT r.id, r.title FROM recipes r WHERE r.id ${inJson} AND r.lang=?
        AND NOT EXISTS (SELECT 1 FROM recipe_translations t WHERE t.recipe_id=r.id AND t.lang=?)`)
        .bind(ids, from, to)
        .all<{ id: string; title: string }>()
    ).results.map(r => [r.id, r.title]),
  );
  const rows = batch.rows.filter(q => recipes.has(q.recipe_id) && from !== to);
  const needless = batch.rows.filter(q => !rows.includes(q));
  if (needless.length)
    await env.DB.prepare(`DELETE FROM title_translations WHERE lang=? AND status='working' AND recipe_id ${inJson}`)
      .bind(to, JSON.stringify(needless.map(q => q.recipe_id)))
      .run();
  if (!rows.length) return 'skipped';
  const segs = rows.map((q): Segment => ({ kind: 'title', text: recipes.get(q.recipe_id)! })),
    model = modelInto(tr, to),
    cost = estimate(model, segs, from, to);
  if (!(await reserve(env, cost, today(), TITLES_SHARE))) {
    await env.DB.batch(back(rows, false));
    return null;
  }
  let used = cost;
  try {
    const res = await tr.translate(segs, from, to);
    used = neurons(model, res.input, res.output);
    // Another count: which title is which is unknown, so none is kept.
    if (res.texts.length !== rows.length) throw new Error(`answer did not fit: ${res.texts.length} titles for ${rows.length}`);
    const titles = res.texts.map(clean);
    await env.DB.batch([
      ...rows.flatMap((q, k) =>
        titles[k]
          ? [
              env.DB.prepare(`UPDATE title_translations SET title=?, source=?, source_lang=?, status='done', model=?, updated=?
                WHERE recipe_id=? AND lang=?`).bind(titles[k], segs[k].text, from, model, now(), q.recipe_id, to),
            ]
          : [],
      ),
      ...back(
        rows.filter((_, k) => !titles[k]),
        true,
      ),
    ]);
    return titles.some(Boolean) ? 'translated' : 'retry';
  } catch (e) {
    console.log('Titles:', from, to, String((e as Error).message || e).slice(0, 300));
    await env.DB.batch(back(rows, true));
    return rows.some(q => q.tries >= MAX_TRIES) ? 'failed' : 'retry';
  } finally {
    await settle(env, cost, used);
  }
}
