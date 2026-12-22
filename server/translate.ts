// Recipes in several languages: the translations kept, the queue of those to make, Workers AI's daily budget, and the
// model calls.
//
// Every recipe is read in French and in English: writing or changing one queues its translation into the other (and a
// machine translation of a changed recipe is made again; a human one is marked to review instead). Other languages are
// translated only when someone asks. The queue is drained while people use the app (after a recipe is shown or a
// translation asked for, in the request's waitUntil), the most urgent first: the recipe someone is reading, then the
// French and English versions, then batches. Each call reserves its neurons in the day's budget first; past the cap
// (TRANSLATE_DAILY_NEURONS, 2,000 of the free 10,000 by default: a modest use, about 170 recipes a day) nothing more is
// translated until the next day (UTC).
// The tables are in migrations/0006_translations.sql; what is translated and how it is put back is shared/translation.ts.
import { isLang, type Lang } from 'descaps-common';
import {
  AUTO_LANGS,
  applySegments,
  chooseVersion,
  mergeIngredients,
  segments,
  sourceHash,
  type Segment,
  type Translatable,
} from '../shared/translation.ts';
import { guessLang, type Ingredient } from '../shared/units.ts';
import type { TranslationState, VersionView } from '../shared/api.ts';
import { now, parseIngredients, parseList } from './util.ts';
import type { Env, RecipeRow } from './types.ts';

/** Workers AI's price of the models compared, in neurons per million tokens (developers.cloudflare.com/workers-ai/platform/pricing, 2026-12). */
/**
 * Workers AI's price of the models compared, in neurons per million tokens (developers.cloudflare.com/workers-ai/
 * platform/pricing, 2026-12), and what each one is sent besides the messages. Gemma 4 reasons before answering unless
 * told not to: thinking spends thousands of output tokens (minutes, and about 220 neurons) on a translation that needs none.
 */
export const MODELS: Record<string, { input: number; output: number; options?: Record<string, unknown> }> = {
  '@cf/google/gemma-4-26b-a4b-it': {
    input: 9091,
    output: 27273,
    options: { chat_template_kwargs: { enable_thinking: false }, response_format: { type: 'json_object' } },
  },
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast': { input: 26668, output: 204805 },
};
/** The request a model is sent. */
export const request = (model: string, messages: { role: string; content: string }[]): Record<string, unknown> => ({
  messages,
  max_tokens: 8192,
  temperature: 0.2,
  ...MODELS[model]?.options,
});
/** The model for now, a setting (TRANSLATE_MODEL): the models are to be tried further later. */
export const DEFAULT_MODEL = '@cf/google/gemma-4-26b-a4b-it';
/** Workers AI's free neurons per day; translation stops at DAILY_CAP of them unless TRANSLATE_DAILY_NEURONS says otherwise. */
export const FREE_NEURONS = 10_000,
  DAILY_CAP = 2_000;
/** Attempts before a request is given up; a request taken longer ago than this is taken again (its worker died). */
export const MAX_TRIES = 3,
  STUCK_MS = 5 * 60_000;
/** Priorities: someone is reading it, the automatic French and English versions, a batch. */
export const PRIORITY = { reading: 0, auto: 1, batch: 2 } as const;

export interface TranslationRow {
  recipe_id: string;
  lang: string;
  title: string;
  summary: string | null;
  yield: string | null;
  notes: string | null;
  ingredients: string;
  steps: string;
  origin: 'machine' | 'human';
  review: number;
  source_hash: string;
  model: string | null;
  edited_by: string | null;
  created: string;
  updated: string;
}
export interface RequestRow {
  id: number;
  recipe_id: string;
  lang: string;
  requested_by: string | null;
  priority: number;
  status: string;
  tries: number;
}

export const today = (d = new Date()): string => d.toISOString().slice(0, 10);
const cap = (env: Env): number => {
  const n = env.TRANSLATE_DAILY_NEURONS ? Number(env.TRANSLATE_DAILY_NEURONS) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.min(n, FREE_NEURONS) : DAILY_CAP;
};

// ---- The recipe's text ----

/** A recipe's translatable fields. */
export const textOf = (r: Pick<RecipeRow, 'title' | 'summary' | 'yield' | 'notes' | 'ingredients' | 'steps'>): Translatable => ({
  title: r.title,
  summary: r.summary,
  yield: r.yield,
  notes: r.notes,
  ingredients: parseIngredients(r.ingredients),
  steps: parseList(r.steps),
});
/**
 * The language a recipe is written in. An older recipe without one gets the one its text is clearly in, else French
 * (the language of those recipes), kept so it is guessed once.
 */
export async function recipeLang(env: Env, r: Pick<RecipeRow, 'id' | 'lang' | 'title' | 'ingredients' | 'steps'>): Promise<Lang> {
  if (isLang(r.lang)) return r.lang;
  const lang =
    guessLang([r.title, ...parseIngredients(r.ingredients).map(x => (typeof x === 'string' ? x : x.t)), ...parseList(r.steps)]) ?? 'fr';
  await env.DB.prepare('UPDATE recipes SET lang=? WHERE id=? AND lang IS NULL').bind(lang, r.id).run();
  r.lang = lang;
  return lang;
}

// ---- The budget ----

/** Neurons a call costs, from its tokens. */
export const neurons = (model: string, input: number, output: number): number => {
  const p = MODELS[model] ?? { input: 30_000, output: 210_000 };
  return (input * p.input + output * p.output) / 1e6;
};
/** Tokens of a text, roughly (about 3 characters each across these languages; more for Chinese, Japanese, Korean, Hindi). */
export const tokens = (s: string): number => Math.ceil(s.length / 3) + (s.match(/[ऀ-ॿ぀-ヿ㐀-鿿가-힯]/g)?.length ?? 0);
/** What a translation should cost, before it is made: generous, so a call never takes the day past its cap. */
export function estimate(model: string, segs: Segment[], to: Lang): number {
  const text = segs.map(s => s.text).join('\n');
  const input = PROMPT_TOKENS + tokens(text) + segs.length * 4;
  const output = Math.ceil(tokens(text) * (['zh', 'ja', 'ko', 'hi'].includes(to) ? 2 : 1.4)) + segs.length * 4 + 20;
  return neurons(model, input, output);
}
/** The day's use. */
export async function budget(env: Env, day = today()): Promise<{ day: string; neurons: number; calls: number; cap: number }> {
  const r = await env.DB.prepare('SELECT neurons, calls FROM translation_budget WHERE day=?')
    .bind(day)
    .first<{ neurons: number; calls: number }>();
  return { day, neurons: r?.neurons ?? 0, calls: r?.calls ?? 0, cap: cap(env) };
}
/** Reserves neurons for a call, unless that would take the day past its cap. */
export async function reserve(env: Env, amount: number, day = today()): Promise<boolean> {
  await env.DB.prepare('INSERT OR IGNORE INTO translation_budget (day, neurons, calls) VALUES (?, 0, 0)').bind(day).run();
  const r = await env.DB.prepare('UPDATE translation_budget SET neurons=neurons+?1, calls=calls+1 WHERE day=?2 AND neurons+?1 <= ?3')
    .bind(amount, day, cap(env))
    .run();
  return r.meta.changes > 0;
}
/** After the call: its actual use replaces what was reserved. */
export const settle = (env: Env, reserved: number, used: number, day = today()): Promise<unknown> =>
  env.DB.prepare('UPDATE translation_budget SET neurons=MAX(0, neurons-?+?) WHERE day=?').bind(reserved, used, day).run();
/** Today's budget is spent: what is queued waits for tomorrow. */
export async function spent(env: Env): Promise<boolean> {
  const b = await budget(env);
  // Less left than a short recipe costs.
  return b.cap - b.neurons < neurons(DEFAULT_MODEL, PROMPT_TOKENS + 400, 600);
}

// ---- The model ----

export interface Translation {
  texts: unknown[];
  input: number;
  output: number;
}
export interface Translator {
  model: string;
  translate(segs: Segment[], from: Lang, to: Lang): Promise<Translation>;
}

/** Language names for the model, in English. */
const NAMES: Record<Lang, string> = {
  fr: 'French (Canada)',
  en: 'English (Canada)',
  es: 'Spanish',
  pt: 'Portuguese (Brazil)',
  de: 'German',
  it: 'Italian',
  zh: 'Simplified Chinese',
  ja: 'Japanese',
  ru: 'Russian',
  ko: 'Korean',
  hi: 'Hindi',
  ht: 'Haitian Creole',
};
const SYSTEM = `You translate home-cooking recipes. You get a JSON object: "from", "to", "count" and "items", a list of
[kind, text]. Translate every text from the "from" language into the "to" language, naturally, as a cook would write it.
Kinds: title, summary, yield, notes, heading (a section heading: keep its trailing colon), ingredient (an ingredient's name
only: its quantity and unit are shown apart, so add none), plural (the plural of the ingredient name just before it; for
an uncountable name such as flour, sugar or milk, repeat the name as is), line (a whole ingredient line: keep its numbers
and units, translate the words), step (one step of the method).
Keep numbers, temperatures, times and proper names. In these recipes, « tournevis » (a family joke for the toothpick
that tests a cake) is always translated literally, by the word for screwdriver, never by toothpick.
Never add, merge, split, skip or reorder items: item k of your answer translates item k.
Answer with JSON only: {"t": [exactly "count" strings, the translated texts, in the same order]}.`;
const PROMPT_TOKENS = tokens(SYSTEM) + 30;

/** The model's request for some segments. */
export const prompt = (segs: Segment[], from: Lang, to: Lang): { role: string; content: string }[] => [
  { role: 'system', content: SYSTEM },
  {
    role: 'user',
    content: JSON.stringify({ from: NAMES[from], to: NAMES[to], count: segs.length, items: segs.map(s => [s.kind, s.text]) }),
  },
];
/** The texts in a model's answer: {"t": [...]}, possibly in a code fence or with words around it; null if unreadable. */
export function readAnswer(answer: unknown): unknown[] | null {
  if (answer && typeof answer === 'object' && Array.isArray((answer as { t?: unknown }).t)) return (answer as { t: unknown[] }).t;
  if (typeof answer !== 'string') return null;
  const start = answer.indexOf('{'),
    end = answer.lastIndexOf('}');
  if (start < 0 || end < start) return null;
  try {
    return readAnswer(JSON.parse(answer.slice(start, end + 1)));
  } catch {
    return null;
  }
}

/** Workers AI. Its answer is { response, usage } (or OpenAI's { choices, usage } for some models). */
export function workersAi(ai: NonNullable<Env['AI']>, model: string): Translator {
  return {
    model,
    async translate(segs, from, to) {
      const messages = prompt(segs, from, to);
      const out = (await ai.run(model, request(model, messages))) as {
        response?: unknown;
        choices?: { message?: { content?: string } }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const answer = out.response ?? out.choices?.[0]?.message?.content ?? '';
      const text = typeof answer === 'string' ? answer : JSON.stringify(answer);
      return {
        texts: readAnswer(answer) ?? [],
        input: out.usage?.prompt_tokens ?? tokens(messages.map(m => m.content).join('')),
        output: out.usage?.completion_tokens ?? tokens(text),
      };
    },
  };
}
/** A local run without Workers AI (DEV=1, the tests): « [en] Tarte au sucre », headings kept as headings. */
export const fakeTranslator: Translator = {
  model: 'fake',
  async translate(segs, from, to) {
    const texts = segs.map(s => (s.kind === 'heading' ? `[${to}] ${s.text.replace(/\s*[:：]\s*$/, '')}:` : `[${to}] ${s.text}`));
    return { texts, input: PROMPT_TOKENS + tokens(segs.map(s => s.text).join('')), output: tokens(texts.join('')) };
  },
};
/**
 * The translator of this deployment: Workers AI when bound; on a local run (DEV=1), the fake, unless TRANSLATE_LIVE=1
 * asks for the real model (it spends the account's neurons); else none (nothing is translated).
 */
export const translator = (env: Env): Translator | null =>
  env.DEV === '1' && env.TRANSLATE_LIVE !== '1' ? fakeTranslator : env.AI ? workersAi(env.AI, env.TRANSLATE_MODEL || DEFAULT_MODEL) : null;

// ---- Translations ----

export const translationRow = (env: Env, id: string, lang: Lang): Promise<TranslationRow | null> =>
  env.DB.prepare('SELECT * FROM recipe_translations WHERE recipe_id=? AND lang=?').bind(id, lang).first<TranslationRow>();
export const translationRows = async (env: Env, id: string): Promise<TranslationRow[]> =>
  (await env.DB.prepare('SELECT * FROM recipe_translations WHERE recipe_id=? ORDER BY lang').bind(id).all<TranslationRow>()).results;

/** Stores a translation (made by a model, or written by someone). A human one is never replaced by a model's. */
export async function saveTranslation(
  env: Env,
  id: string,
  lang: Lang,
  t: Translatable,
  hash: string,
  by: { model: string } | { human: string },
): Promise<boolean> {
  const at = now(),
    human = 'human' in by;
  const res =
    await env.DB.prepare(`INSERT INTO recipe_translations (recipe_id, lang, title, summary, yield, notes, ingredients, steps, origin, review, source_hash, model, edited_by, created, updated)
    VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,0,?10,?11,?12,?13,?13)
    ON CONFLICT (recipe_id, lang) DO UPDATE SET title=excluded.title, summary=excluded.summary, yield=excluded.yield, notes=excluded.notes,
      ingredients=excluded.ingredients, steps=excluded.steps, origin=excluded.origin, review=0, source_hash=excluded.source_hash, model=excluded.model,
      edited_by=excluded.edited_by, updated=excluded.updated
    WHERE ?9='human' OR recipe_translations.origin='machine'`)
      .bind(
        id,
        lang,
        t.title,
        t.summary,
        t.yield,
        t.notes,
        JSON.stringify(t.ingredients),
        JSON.stringify(t.steps),
        human ? 'human' : 'machine',
        hash,
        human ? null : by.model,
        human ? by.human : null,
        at,
      )
      .run();
  return res.meta.changes > 0;
}

// ---- The queue ----

/** Asks for a translation: queued once per recipe and language, at the most urgent priority asked. */
export async function enqueue(env: Env, id: string, lang: Lang, priority: number, by: string | null): Promise<void> {
  const at = now();
  await env.DB.prepare(`INSERT INTO translation_requests (recipe_id, lang, requested_by, priority, status, created, updated) VALUES (?,?,?,?, 'queued', ?, ?)
    ON CONFLICT (recipe_id, lang) WHERE status IN ('queued', 'working') DO UPDATE SET priority=MIN(priority, excluded.priority),
      requested_by=COALESCE(requested_by, excluded.requested_by)`)
    .bind(id, lang, by, priority, at, at)
    .run();
}
/** Takes the next request: the most urgent, then the oldest; a request left « working » too long is taken again. */
export async function claim(env: Env): Promise<RequestRow | null> {
  const at = now(),
    stuck = new Date(Date.now() - STUCK_MS).toISOString();
  return env.DB.prepare(`UPDATE translation_requests SET status='working', tries=tries+1, updated=?1 WHERE id=(
      SELECT id FROM translation_requests WHERE status='queued' OR (status='working' AND updated < ?2) ORDER BY priority, id LIMIT 1)
    RETURNING id, recipe_id, lang, requested_by, priority, status, tries`)
    .bind(at, stuck)
    .first<RequestRow>();
}
const finish = (
  env: Env,
  q: RequestRow,
  status: 'done' | 'failed' | 'queued',
  error: string | null = null,
  tries = q.tries,
): Promise<unknown> =>
  env.DB.prepare('UPDATE translation_requests SET status=?, error=?, tries=?, updated=? WHERE id=?')
    .bind(status, error, tries, now(), q.id)
    .run();

/**
 * What to translate after a recipe was written or changed: its French and English versions when missing, a machine
 * translation made from another text again, a human one marked to review.
 */
export async function afterSave(env: Env, id: string): Promise<void> {
  const r = await env.DB.prepare('SELECT * FROM recipes WHERE id=?').bind(id).first<RecipeRow>();
  if (!r) return;
  const lang = await recipeLang(env, r),
    hash = await sourceHash(textOf(r), lang);
  const rows = await translationRows(env, id);
  for (const l of AUTO_LANGS) if (l !== lang && !rows.some(t => t.lang === l)) await enqueue(env, id, l, PRIORITY.auto, null);
  for (const t of rows) {
    if (t.source_hash === hash || t.lang === lang || !isLang(t.lang)) continue;
    if (t.origin === 'human')
      await env.DB.prepare('UPDATE recipe_translations SET review=1 WHERE recipe_id=? AND lang=?').bind(id, t.lang).run();
    else await enqueue(env, id, t.lang, AUTO_LANGS.includes(t.lang) ? PRIORITY.auto : PRIORITY.batch, null);
  }
}

/** What became of one request. */
export type Outcome = 'translated' | 'skipped' | 'budget' | 'failed' | 'retry';
/** Makes one translation, within the budget. */
export async function work(env: Env, q: RequestRow, tr: Translator): Promise<Outcome> {
  const r = await env.DB.prepare('SELECT * FROM recipes WHERE id=?').bind(q.recipe_id).first<RecipeRow>();
  if (!r || !isLang(q.lang)) {
    await finish(env, q, 'done');
    return 'skipped';
  }
  const from = await recipeLang(env, r),
    to = q.lang,
    text = textOf(r),
    hash = await sourceHash(text, from);
  const known = await translationRow(env, r.id, to);
  // Nothing to do: the recipe is in that language, or its translation is up to date, or written by someone (a model
  // never replaces it: it is marked to review instead).
  if (to === from || known?.source_hash === hash || known?.origin === 'human') {
    if (known?.origin === 'human' && known.source_hash !== hash)
      await env.DB.prepare('UPDATE recipe_translations SET review=1 WHERE recipe_id=? AND lang=?').bind(r.id, to).run();
    await finish(env, q, 'done');
    return 'skipped';
  }
  const segs = segments(text),
    cost = estimate(tr.model, segs, to);
  if (!(await reserve(env, cost))) {
    await finish(env, q, 'queued', null, q.tries - 1);
    return 'budget';
  }
  let used = cost;
  try {
    const res = await tr.translate(segs, from, to);
    used = neurons(tr.model, res.input, res.output);
    const t = applySegments(text, res.texts, to);
    if (!t) throw new Error(`answer did not fit: ${res.texts.length} texts for ${segs.length}`);
    await saveTranslation(env, r.id, to, t, hash, { model: tr.model });
    await finish(env, q, 'done');
    return 'translated';
  } catch (e) {
    const error = String((e as Error).message || e).slice(0, 300);
    console.log('Translation:', r.id, to, error);
    await finish(env, q, q.tries >= MAX_TRIES ? 'failed' : 'queued', error);
    return q.tries >= MAX_TRIES ? 'failed' : 'retry';
  } finally {
    await settle(env, cost, used);
  }
}
/** Drains the queue: up to `max` translations, the most urgent first, stopping when today's budget is spent. */
export async function drain(env: Env, max = 1): Promise<Outcome[]> {
  const tr = translator(env);
  const out: Outcome[] = [];
  // Spent for today: nothing is taken, so the queue says « tomorrow » rather than flickering to « working ».
  if (!tr || (await spent(env))) return out;
  for (let n = 0; n < max * 3 && out.filter(o => o === 'translated').length < max; n++) {
    const q = await claim(env);
    if (!q) break;
    const o = await work(env, q, tr);
    out.push(o);
    if (o === 'budget') break;
  }
  return out;
}

// ---- What a reader sees ----

/** The languages an account reads (its choice), else none: the page's language is always read. */
export async function readingLangs(env: Env, accountId: string | null): Promise<Lang[]> {
  if (!accountId) return [];
  const r = await env.DB.prepare('SELECT langs FROM reading_langs WHERE account_id=?').bind(accountId).first<{ langs: string }>();
  return parseList(r?.langs ?? '[]').filter(isLang);
}

/**
 * The version of a recipe a reader sees, and what is waiting: the fields to show (the original's or a translation's,
 * the latter with the recipe's quantities and units), what the page says about it, and which translations are queued.
 * Queues what this reader should have: the French or English version they read, or a machine translation gone stale.
 */
export async function versionFor(
  env: Env,
  r: RecipeRow,
  page: Lang,
  reading: Lang[],
  asked: Lang | 'original' | null,
): Promise<{ text: Translatable; lang: Lang; view: VersionView; queued: boolean }> {
  const original = await recipeLang(env, r),
    text = textOf(r),
    hash = await sourceHash(text, original);
  const rows = (await translationRows(env, r.id)).filter(t => isLang(t.lang) && t.lang !== original);
  const available = rows.map(t => t.lang as Lang);
  const choice = chooseVersion(original, page, reading, available, asked);
  let queued = false;
  // French and English readers always get their language: queued now, at the top, if it is not there yet.
  if (AUTO_LANGS.includes(page) && page !== original && !available.includes(page)) {
    await enqueue(env, r.id, page, PRIORITY.reading, null);
    queued = true;
  }
  const t = choice.show ? rows.find(x => x.lang === choice.show)! : null;
  const stale = !!t && t.source_hash !== hash;
  if (t && stale && t.origin === 'machine') {
    await enqueue(env, r.id, t.lang as Lang, PRIORITY.reading, null);
    queued = true;
  }
  const view: VersionView = {
    lang: (t?.lang as Lang) ?? original,
    original,
    origin: t ? t.origin : 'original',
    review: !!t && (!!t.review || (stale && t.origin === 'human')),
    stale,
    model: t?.model ?? null,
    readable: choice.readable,
    available: [original, ...available],
    pending: await pending(env, r.id),
  };
  if (!t) return { text, lang: original, view, queued };
  const tr: Translatable = {
    title: t.title,
    summary: t.summary,
    yield: t.yield,
    notes: t.notes,
    ingredients: mergeIngredients(text.ingredients, parseIngredients(t.ingredients) as Ingredient[]),
    steps: parseList(t.steps),
  };
  return { text: tr, lang: t.lang as Lang, view, queued };
}

/** A failure is told for a day. */
export const recentFailure = (): string => new Date(Date.now() - 86_400_000).toISOString();
/** Nothing is translated for now: today's budget is spent (or this deployment has no translator). */
export const paused = async (env: Env): Promise<boolean> => (await spent(env)) || !translator(env);
/**
 * A request's state, as people see it. One left « working » by an interrupted run is waiting, not in progress: it is
 * taken again once STUCK_MS have passed (claim).
 */
export const stateOf = (q: { status: string; updated: string }, wait: boolean): TranslationState['status'] =>
  q.status === 'failed'
    ? 'failed'
    : q.status === 'working' && q.updated >= new Date(Date.now() - STUCK_MS).toISOString()
      ? 'working'
      : wait
        ? 'tomorrow'
        : 'queued';

/** A recipe's open requests, as the page shows them: queued, being translated, or waiting for tomorrow's budget. */
export async function pending(env: Env, id: string): Promise<TranslationState[]> {
  const rows = (
    await env.DB.prepare(`SELECT lang, status, updated FROM translation_requests WHERE recipe_id=? AND (status IN ('queued', 'working')
    OR (status='failed' AND updated > ?)) ORDER BY id`)
      .bind(id, recentFailure())
      .all<{ lang: string; status: string; updated: string }>()
  ).results;
  if (!rows.length) return [];
  const wait = await paused(env);
  return rows
    .filter(x => isLang(x.lang))
    .map(
      (x): TranslationState => ({
        lang: x.lang as Lang,
        status: stateOf(x, wait),
      }),
    );
}
