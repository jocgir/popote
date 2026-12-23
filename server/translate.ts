// Recipes in several languages: the translations kept, the queue of those to make, Workers AI's daily budget, and the
// model calls.
//
// Every recipe is read in French and in English: writing or changing one queues its translation into the other (and a
// machine translation of a changed recipe is made again; a human one is marked to review instead). Into the other
// languages, a recipe is translated when a signed-in reader opens it (or asks), and lists have their titles translated
// alone (titles.ts). The queue is drained while people use the app (after a recipe is shown or a translation asked for,
// in the request's waitUntil), the most urgent first: the recipe someone is reading, then the French and English
// versions, then the lists' titles, then batches. Each call reserves its neurons in the day's budget first; past the cap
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
import { workTitles } from './titles.ts';
import type { Env, RecipeRow } from './types.ts';

/**
 * Workers AI's price of the models compared, in neurons per million tokens (developers.cloudflare.com/workers-ai/
 * platform/pricing, 2026-12), and what each one is sent besides the messages. Gemma 4 reasons before answering unless
 * told not to: thinking spends thousands of output tokens (minutes, and about 220 neurons) on a translation that needs none.
 */
export const MODELS: Record<string, { input: number; output: number; thinking?: number; options?: Record<string, unknown> }> = {
  '@cf/google/gemma-4-26b-a4b-it': {
    input: 9091,
    output: 27273,
    options: { chat_template_kwargs: { enable_thinking: false }, response_format: { type: 'json_object' } },
  },
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast': { input: 26668, output: 204805 },
  // Always thinks a little (200 to 350 tokens seen at the lowest effort), counted in what it should cost.
  '@cf/openai/gpt-oss-120b': { input: 31818, output: 68182, thinking: 400, options: { reasoning_effort: 'low' } },
  '@cf/aisingapore/gemma-sea-lion-v4-27b-it': { input: 31876, output: 50488 },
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
/**
 * The models of some target languages (TRANSLATE_MODELS, « ht=@cf/openai/gpt-oss-120b », separated by commas); the others
 * have TRANSLATE_MODEL's. What is not a language and a model is ignored.
 */
export const modelsByLang = (setting: string | undefined): Partial<Record<Lang, string>> =>
  Object.fromEntries(
    (setting ?? '')
      .split(',')
      .map(x => x.split('=').map(s => s.trim()))
      .filter(([lang, model]) => isLang(lang) && model),
  );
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
export function estimate(model: string, segs: Segment[], from: Lang, to: Lang): number {
  const text = segs.map(s => s.text).join('\n');
  const input = tokens(systemOf(segs, from, to)) + 30 + tokens(text) + segs.length * 4;
  const output = Math.ceil(tokens(text) * (['zh', 'ja', 'ko', 'hi'].includes(to) ? 2 : 1.4)) + segs.length * 4 + 20;
  return neurons(model, input, output + (MODELS[model]?.thinking ?? 0));
}
/** The day's use. */
export async function budget(env: Env, day = today()): Promise<{ day: string; neurons: number; calls: number; cap: number }> {
  const r = await env.DB.prepare('SELECT neurons, calls FROM translation_budget WHERE day=?')
    .bind(day)
    .first<{ neurons: number; calls: number }>();
  return { day, neurons: r?.neurons ?? 0, calls: r?.calls ?? 0, cap: cap(env) };
}
/** Reserves neurons for a call, unless that would take the day past its cap (or the given share of it). */
export async function reserve(env: Env, amount: number, day = today(), share = 1): Promise<boolean> {
  await env.DB.prepare('INSERT OR IGNORE INTO translation_budget (day, neurons, calls) VALUES (?, 0, 0)').bind(day).run();
  const r = await env.DB.prepare('UPDATE translation_budget SET neurons=neurons+?1, calls=calls+1 WHERE day=?2 AND neurons+?1 <= ?3')
    .bind(amount, day, cap(env) * share)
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
  /** Another model for some target languages. */
  models?: Partial<Record<Lang, string>>;
  translate(segs: Segment[], from: Lang, to: Lang): Promise<Translation>;
}
/** The model that translates into a language. */
export const modelInto = (tr: Translator, to: Lang): string => tr.models?.[to] ?? tr.model;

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
/** Titles alone (titles.ts): a shorter prompt, and plain texts, as there are many calls' worth of them in a list. */
const TITLES_SYSTEM = `You translate the titles of home-cooking recipes. You get {"from", "to", "count", "items"}. Translate
each title from the "from" language into the "to" language, as a cookbook would name the dish. Keep proper names, and the
name of a dish that has no usual translation. Never add, merge, split, skip or reorder items.
Answer with JSON only: {"t": [exactly "count" strings, in the same order]}.`;
const onlyTitles = (segs: Segment[]): boolean => segs.every(s => s.kind === 'title');
/**
 * Cooking words the models get wrong, by the language of the recipe: what each one is, and the usual word where a model
 * misses it. Sent only when the text holds the word (every call pays for its prompt), and only into the languages of
 * `to` when given. Each one was seen going wrong: check with « translations.ts sample » and « compare » before adding any.
 */
interface Trap {
  when: RegExp;
  say: string;
  words?: Partial<Record<Lang, string>>;
  to?: readonly Lang[];
}
const TRAPS: Partial<Record<Lang, Trap[]>> = {
  en: [
    {
      when: /(?<!\b(?:digestive|graham|dog) )\bbiscuits?\b/i,
      say: '"biscuit" is the North American one: a small, soft, savoury bread roll, never a cookie or a sponge cake',
      words: { fr: 'petit pain', es: 'panecillo', pt: 'pãozinho', de: 'Brötchen', it: 'panino', ht: 'ti pen' },
    },
    {
      when: /\bcranberr(?:y|ies)\b/i,
      say: '"cranberry" is the tart red berry, not the blueberry',
      words: { fr: 'canneberge', es: 'arándano rojo', pt: 'cranberry', it: 'mirtillo rosso' },
    },
    {
      when: /\bhalf[- ]and[- ]half\b/i,
      say: '"half-and-half" is a light cream (10% fat): translate it',
      words: { fr: 'crème 10 %', es: 'crema ligera', pt: 'creme de leite leve' },
    },
    {
      when: /\bbroil(?:s|ed|ing|er)?\b/i,
      say: '"broil" is to cook right under the oven\'s hot top element, not to bake or boil',
      words: { fr: 'griller', es: 'gratinar, asar al grill', pt: 'grelhar' },
    },
  ],
  fr: [
    { when: /\bbiscuits?\b/i, say: '« biscuit » is a cookie (a cracker if savoury), never a "biscuit"', to: ['en'] },
    {
      when: /\b(?:canneberges?|atocas?)\b/i,
      say: '« canneberge » is the tart red cranberry, not the blueberry',
      words: { es: 'arándano rojo', pt: 'cranberry', it: 'mirtillo rosso' },
    },
    {
      when: /\b(?:soda à pâte|bicarbonate)\b/i,
      say: '« soda à pâte » is baking soda (sodium bicarbonate), not baking powder',
      words: { es: 'bicarbonato de sodio', pt: 'bicarbonato de sódio', de: 'Natron', it: 'bicarbonato', ht: 'bikabonat' },
    },
  ],
};
/** The traps a text holds, for a translation from one language into another. */
export const trapsIn = (texts: string[], from: Lang, to: Lang): Trap[] =>
  (TRAPS[from] ?? []).filter(t => (!t.to || t.to.includes(to)) && texts.some(s => t.when.test(s)));
const systemOf = (segs: Segment[], from: Lang, to: Lang): string => {
  const hints = trapsIn(
    segs.map(s => s.text),
    from,
    to,
  ).map(t => `- ${t.say}.${t.words?.[to] ? ` In ${NAMES[to]}, always write: ${t.words[to]}.` : ''}`);
  return [onlyTitles(segs) ? TITLES_SYSTEM : SYSTEM, ...(hints.length ? ['Beware of these words:', ...hints] : [])].join('\n');
};

/** The model's request for some segments. */
export const prompt = (segs: Segment[], from: Lang, to: Lang): { role: string; content: string }[] => [
  { role: 'system', content: systemOf(segs, from, to) },
  {
    role: 'user',
    content: JSON.stringify({
      from: NAMES[from],
      to: NAMES[to],
      count: segs.length,
      items: segs.map(s => (onlyTitles(segs) ? s.text : [s.kind, s.text])),
    }),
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
export function workersAi(ai: NonNullable<Env['AI']>, byDefault: string, models: Partial<Record<Lang, string>> = {}): Translator {
  return {
    model: byDefault,
    models,
    async translate(segs, from, to) {
      const model = models[to] ?? byDefault;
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
  env.DEV === '1' && env.TRANSLATE_LIVE !== '1'
    ? fakeTranslator
    : env.AI
      ? workersAi(env.AI, env.TRANSLATE_MODEL || DEFAULT_MODEL, modelsByLang(env.TRANSLATE_MODELS))
      : null;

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
/**
 * Takes the next request: the most urgent, then the oldest; a request left « working » too long is taken again. With
 * `least`, none less urgent than that priority.
 */
export async function claim(env: Env, least: number = PRIORITY.batch): Promise<RequestRow | null> {
  const at = now(),
    stuck = new Date(Date.now() - STUCK_MS).toISOString();
  return env.DB.prepare(`UPDATE translation_requests SET status='working', tries=tries+1, updated=?1 WHERE id=(
      SELECT id FROM translation_requests WHERE (status='queued' OR (status='working' AND updated < ?2)) AND priority<=?3 ORDER BY priority, id LIMIT 1)
    RETURNING id, recipe_id, lang, requested_by, priority, status, tries`)
    .bind(at, stuck, least)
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
    model = modelInto(tr, to),
    cost = estimate(model, segs, from, to);
  if (!(await reserve(env, cost))) {
    await finish(env, q, 'queued', null, q.tries - 1);
    return 'budget';
  }
  let used = cost;
  try {
    const res = await tr.translate(segs, from, to);
    used = neurons(model, res.input, res.output);
    const t = applySegments(text, res.texts, to);
    if (!t) throw new Error(`answer did not fit: ${res.texts.length} texts for ${segs.length}`);
    await saveTranslation(env, r.id, to, t, hash, { model });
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
/**
 * Drains the queue: up to `max` translations (a batch of titles counts as one), the most urgent first, stopping when
 * today's budget is spent. The lists' titles come after what is being read and the French and English versions.
 */
export async function drain(env: Env, max = 1): Promise<Outcome[]> {
  const tr = translator(env);
  const out: Outcome[] = [];
  // Spent for today: nothing is taken, so the queue says « tomorrow » rather than flickering to « working ».
  if (!tr || (await spent(env))) return out;
  for (let n = 0; n < max * 3 && out.filter(o => o === 'translated').length < max; n++) {
    const urgent = await claim(env, PRIORITY.auto);
    const titles = urgent ? null : await workTitles(env, tr);
    if (titles) {
      out.push(titles);
      continue;
    }
    const q = urgent ?? (await claim(env));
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
 * the latter with the recipe's quantities and units), what the page says about it, which translations are queued, and
 * the one that opening the recipe starts (view.auto). Reading it queues nothing: the page says when the
 * recipe is really open (openRecipe, translations.ts), as it also fetches the neighbours of the one shown.
 */
export async function versionFor(
  env: Env,
  r: RecipeRow,
  page: Lang,
  reading: Lang[],
  asked: Lang | 'original' | null,
  signedIn: boolean,
): Promise<{ text: Translatable; lang: Lang; view: VersionView }> {
  const original = await recipeLang(env, r),
    text = textOf(r),
    hash = await sourceHash(text, original);
  const rows = (await translationRows(env, r.id)).filter(t => isLang(t.lang) && t.lang !== original);
  const available = rows.map(t => t.lang as Lang);
  const choice = chooseVersion(original, page, reading, available, asked);
  const t = choice.show ? rows.find(x => x.lang === choice.show)! : null;
  const stale = !!t && t.source_hash !== hash;
  // Opening it starts: a machine translation gone stale, made again; else the page's language, when it is in none the
  // reader reads (French and English, always). Never for a visitor, nor for a version asked for.
  const missing = page !== original && !available.includes(page) && (AUTO_LANGS.includes(page) || !choice.readable);
  const starts = !signedIn || asked ? null : stale && t.origin === 'machine' ? (t.lang as Lang) : missing ? page : null;
  const waiting = await pending(env, r.id);
  const view: VersionView = {
    lang: (t?.lang as Lang) ?? original,
    original,
    origin: t ? t.origin : 'original',
    review: !!t && (!!t.review || (stale && t.origin === 'human')),
    stale,
    model: t?.model ?? null,
    readable: choice.readable,
    available: [original, ...available],
    pending: waiting,
    // One that failed in the last day is not tried again at each opening.
    auto:
      starts && translator(env) && !waiting.some(p => p.lang === starts && p.status === 'failed')
        ? { lang: starts, status: (await paused(env)) ? 'tomorrow' : 'queued' }
        : null,
  };
  if (!t) return { text, lang: original, view };
  const tr: Translatable = {
    title: t.title,
    summary: t.summary,
    yield: t.yield,
    notes: t.notes,
    ingredients: mergeIngredients(text.ingredients, parseIngredients(t.ingredients) as Ingredient[]),
    steps: parseList(t.steps),
  };
  return { text: tr, lang: t.lang as Lang, view };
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

/**
 * A recipe's open requests, as the page shows them: queued, being translated, or waiting for tomorrow's budget; and the
 * failures of the last day, unless the language was asked for again since.
 */
export async function pending(env: Env, id: string): Promise<TranslationState[]> {
  const rows = (
    await env.DB.prepare(`SELECT q.lang, q.status, q.updated FROM translation_requests q WHERE q.recipe_id=? AND (q.status IN ('queued', 'working')
    OR (q.status='failed' AND q.updated > ? AND NOT EXISTS
      (SELECT 1 FROM translation_requests n WHERE n.recipe_id=q.recipe_id AND n.lang=q.lang AND n.id>q.id))) ORDER BY q.id`)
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
