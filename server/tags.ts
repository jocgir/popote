// Categories (tags) in several languages. A recipe keeps its tags as written, in its language (« desserts »): the
// filters, counts and links go by them. tag_labels (migrations/0007_tag_labels.sql) gives a tag's name in other
// languages: the page shows a reader's label when there is one, else the tag as written. A label typed in the editor
// (« desserts » read as « Desserts » by an English reader) is saved as its tag, so a category is not split by language.
//
// Like the recipes, every tag gets its French and English names: the queue's drain (translate.ts) names, within the
// day's budget, the tags that have none yet, a few dozen in one small call. Other languages are written ahead (rows
// added to tag_labels) or left as written.
import { isLang, type Lang } from 'descaps-common';
import { AUTO_LANGS } from '../shared/translation.ts';
import { cleanTags } from '../shared/recipe.ts';
import { SITE_TAGS, siteTags, type NamedTag } from '../shared/tags.ts';
import { ruledTags } from '../shared/tagrules.ts';
import type { RecipeInput, TagLabels } from '../shared/api.ts';
import { json, now, placeholders } from './util.ts';
import { account, type Account } from './account.ts';
import { reach } from './sharing.ts';
import { DEFAULT_MODEL, MODELS, neurons, readAnswer, request, reserve, settle, tokens } from './translate.ts';
import type { Env } from './types.ts';

/** A tag's language: the one most of its recipes are written in. */
const TAG_LANG = `(SELECT r.lang FROM recipe_tags x JOIN recipes r ON r.id=x.recipe_id WHERE x.tag=rt.tag AND r.lang IS NOT NULL
  GROUP BY r.lang ORDER BY COUNT(*) DESC, r.lang LIMIT 1)`;

/**
 * The labels in a language, by tag. A signed-in reader gets them all; a visitor, only those of public recipes' tags (a
 * private recipe's category is not shown to anyone else).
 */
export async function labelsIn(env: Env, lang: Lang, everyone: boolean): Promise<Record<string, string>> {
  const rows = (
    await env.DB.prepare(
      everyone
        ? 'SELECT tag, label FROM tag_labels WHERE lang=?'
        : `SELECT DISTINCT l.tag, l.label FROM tag_labels l JOIN recipe_tags rt ON rt.tag=l.tag JOIN recipes r ON r.id=rt.recipe_id
       WHERE l.lang=? AND r.public=1`,
    )
      .bind(lang)
      .all<{ tag: string; label: string }>()
  ).results;
  return Object.fromEntries(rows.map(r => [r.tag, r.label]));
}

/**
 * The categories the editor offers, with how many recipes each: those of one's own recipes and of those shared with
 * one (the home page's « All »), a visitor's being the public recipes' ones.
 */
export async function tagsInReach(env: Env, me: Account | null): Promise<Record<string, number>> {
  const parts = ['r.public=1'],
    binds: string[] = [];
  if (me) {
    const at = await reach(env, me);
    parts.splice(0, 1, 'r.owner=?');
    binds.push(me.id);
    if (at.targets.length) {
      parts.push('r.id IN (SELECT recipe_id FROM recipe_shares WHERE target IN (SELECT value FROM json_each(?)))');
      binds.push(JSON.stringify(at.targets));
    }
  }
  const rows = (
    await env.DB.prepare(`SELECT rt.tag, COUNT(*) n FROM recipe_tags rt JOIN recipes r ON r.id=rt.recipe_id
    WHERE ${parts.join(' OR ')} GROUP BY rt.tag`)
      .bind(...binds)
      .all<{ tag: string; n: number }>()
  ).results;
  return Object.fromEntries(rows.map(r => [r.tag, r.n]));
}

/**
 * GET /api/tags: the categories' names in the page's language, by tag, and the categories in one's reach, with their
 * French and English names: the editor's suggestions know a category by those, whatever the page's language.
 */
export async function tagLabels(env: Env, req: Request, lang: Lang): Promise<Response> {
  const me = await account(env, req);
  const [labels, tags] = await Promise.all([labelsIn(env, lang, !!me), tagsInReach(env, me)]);
  const names: Record<string, string[]> = {};
  if (me)
    for (const r of (
      await env.DB.prepare(`SELECT tag, label FROM tag_labels WHERE lang IN ('fr','en') AND tag IN (SELECT value FROM json_each(?))`)
        .bind(JSON.stringify(Object.keys(tags)))
        .all<{ tag: string; label: string }>()
    ).results)
      (names[r.tag] ??= []).push(r.label);
  return json({ lang, labels, tags, names } satisfies TagLabels);
}

/**
 * Tags as an editor sent them, as they are kept: a label in any language (« Desserts », « Breads ») becomes its tag
 * (« desserts », « pains »); any other text stays (a new tag). The JSON of recipes.tags, in and out.
 */
export async function canonicalTags(env: Env, tagsJson: string): Promise<string> {
  const tags = cleanTags(JSON.parse(tagsJson));
  if (!tags.length) return tagsJson;
  const rows = (
    await env.DB.prepare(`SELECT lower(label) label, tag FROM tag_labels WHERE lower(label) IN (${placeholders(tags.length)})
    AND tag NOT IN (${placeholders(tags.length)}) ORDER BY origin='human' DESC, lang`)
      .bind(...tags, ...tags)
      .all<{ label: string; tag: string }>()
  ).results;
  const known = new Set(
    (
      await env.DB.prepare(`SELECT DISTINCT tag FROM recipe_tags WHERE tag IN (${placeholders(tags.length)})`)
        .bind(...tags)
        .all<{ tag: string }>()
    ).results.map(r => r.tag),
  );
  const out = tags.map(t => (known.has(t) ? t : (rows.find(r => r.label === t)?.tag ?? t)));
  return JSON.stringify([...new Set(out)]);
}

/** The categories in one's reach, the most used first, with their names in every language: what the rules look among. */
export async function knownTags(env: Env, me: Account): Promise<NamedTag[]> {
  const counts = await tagsInReach(env, me);
  const tags = Object.keys(counts).sort((a, b) => counts[b] - counts[a] || (a < b ? -1 : 1));
  if (!tags.length) return [];
  const labels = new Map<string, string[]>(tags.map(t => [t, []]));
  for (const r of (
    await env.DB.prepare('SELECT tag, label FROM tag_labels WHERE tag IN (SELECT value FROM json_each(?))')
      .bind(JSON.stringify(tags))
      .all<{ tag: string; label: string }>()
  ).results)
    labels.get(r.tag)?.push(r.label);
  return tags.map(tag => ({ tag, labels: labels.get(tag) ?? [] }));
}

/**
 * A web import's categories, among those in one's reach only: those the site's own ones name, the most used first when
 * several would do (the others are dropped, shared/tags.ts), then those its title and ingredients call for
 * (shared/tagrules.ts), SITE_TAGS at most. So another account's private tag never shows either.
 */
export async function importedTags(env: Env, me: Account, recipe: RecipeInput & { tags: string[] }): Promise<string[]> {
  const known = await knownTags(env, me);
  if (!known.length) return [];
  const ruled = ruledTags(
    { title: recipe.title, ingredients: Array.isArray(recipe.ingredients) ? recipe.ingredients : [], lang: recipe.lang },
    known,
  );
  return [...new Set([...siteTags(recipe.tags, known), ...ruled.apply])].slice(0, SITE_TAGS);
}

// ---- Naming the tags ----

/** A tag missing its French or English name: the tag, its language, the one to name it in. */
export interface Missing {
  tag: string;
  from: Lang;
  to: Lang;
}

/** Tags in use without their French or English name (a tag needs none in its own language), the most used first. */
export async function missingLabels(env: Env, max = 40): Promise<Missing[]> {
  const rows = (
    await env.DB.prepare(`SELECT rt.tag, ${TAG_LANG} lang, COUNT(*) n FROM recipe_tags rt GROUP BY rt.tag ORDER BY n DESC, rt.tag`).all<{
      tag: string;
      lang: string | null;
    }>()
  ).results;
  const have = new Set(
    (
      await env.DB.prepare(`SELECT tag || '|' || lang k FROM tag_labels WHERE lang IN (${placeholders(AUTO_LANGS.length)})`)
        .bind(...AUTO_LANGS)
        .all<{ k: string }>()
    ).results.map(r => r.k),
  );
  const out: Missing[] = [];
  for (const r of rows) {
    const from: Lang = isLang(r.lang) ? r.lang : 'fr';
    for (const to of AUTO_LANGS) if (to !== from && !have.has(r.tag + '|' + to)) out.push({ tag: r.tag, from, to });
  }
  return out.slice(0, max);
}

/** Names tags in a language, or says it cannot. */
export interface TagNamer {
  model: string;
  name(tags: string[], from: Lang, to: Lang): Promise<{ labels: unknown[]; input: number; output: number }>;
}

const NAMES: Partial<Record<Lang, string>> = { fr: 'French (Canada)', en: 'English (Canada)' };
const SYSTEM = `You translate the names of recipe categories (such as « desserts », « plats principaux », « muffins et
pains ») for a home-cooking recipe app. You get {"from", "to", "count", "items"}. Translate each name into the "to"
language as a short category name a cookbook would use: plural where the original is, lowercase except proper names,
no explanation. Never add, merge, skip or reorder items. Answer with JSON only: {"t": [exactly "count" strings]}.`;
const prompt = (tags: string[], from: Lang, to: Lang) => [
  { role: 'system', content: SYSTEM },
  { role: 'user', content: JSON.stringify({ from: NAMES[from] ?? from, to: NAMES[to] ?? to, count: tags.length, items: tags }) },
];

export function workersAiNamer(ai: NonNullable<Env['AI']>, model: string): TagNamer {
  return {
    model,
    async name(tags, from, to) {
      const messages = prompt(tags, from, to);
      const out = (await ai.run(model, request(model, messages))) as {
        response?: unknown;
        choices?: { message?: { content?: string } }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const answer = out.response ?? out.choices?.[0]?.message?.content ?? '';
      return {
        labels: readAnswer(answer) ?? [],
        input: out.usage?.prompt_tokens ?? tokens(messages.map(m => m.content).join('')),
        output: out.usage?.completion_tokens ?? tokens(typeof answer === 'string' ? answer : JSON.stringify(answer)),
      };
    },
  };
}
/** A local run and the tests: « [en] desserts ». */
export const fakeNamer: TagNamer = {
  model: 'fake',
  async name(tags, from, to) {
    return { labels: tags.map(t => `[${to}] ${t}`), input: 100, output: 10 * tags.length };
  },
};
export const namer = (env: Env): TagNamer | null =>
  env.DEV === '1' && env.TRANSLATE_LIVE !== '1' ? fakeNamer : env.AI ? workersAiNamer(env.AI, env.TRANSLATE_MODEL || DEFAULT_MODEL) : null;

/** Stores labels; a human one is never replaced by a model's. */
export async function saveLabels(
  env: Env,
  rows: { tag: string; lang: Lang; label: string }[],
  by: { model: string } | { human: true },
): Promise<void> {
  if (!rows.length) return;
  const at = now(),
    human = 'human' in by;
  await env.DB.batch(
    rows.map(r =>
      env.DB.prepare(`INSERT INTO tag_labels (tag, lang, label, origin, model, updated) VALUES (?1,?2,?3,?4,?5,?6)
    ON CONFLICT (tag, lang) DO UPDATE SET label=excluded.label, origin=excluded.origin, model=excluded.model, updated=excluded.updated
    WHERE ?4='human' OR tag_labels.origin='machine'`).bind(
        r.tag,
        r.lang,
        r.label,
        human ? 'human' : 'machine',
        human ? null : by.model,
        at,
      ),
    ),
  );
}

/**
 * Names the tags missing their French or English name, one call per pair of languages, within the day's budget.
 * Returns how many were named.
 */
export async function nameTags(env: Env, n = namer(env)): Promise<number> {
  if (!n) return 0;
  const missing = await missingLabels(env);
  let named = 0;
  const groups = new Map<string, Missing[]>();
  for (const m of missing) groups.set(m.from + '>' + m.to, [...(groups.get(m.from + '>' + m.to) ?? []), m]);
  for (const [key, group] of groups) {
    const [from, to] = key.split('>') as [Lang, Lang];
    const tags = group.map(m => m.tag);
    const price = MODELS[n.model] ? n.model : DEFAULT_MODEL;
    const cost = neurons(
      price,
      tokens(SYSTEM) + 40 + tokens(tags.join(',')) + tags.length * 4,
      tokens(tags.join(',')) * 2 + tags.length * 4 + 20,
    );
    if (!(await reserve(env, cost))) break;
    let used = cost;
    try {
      const res = await n.name(tags, from, to);
      used = neurons(price, res.input, res.output);
      if (res.labels.length !== tags.length) throw new Error(`answer did not fit: ${res.labels.length} labels for ${tags.length}`);
      const rows = tags.flatMap((tag, k) => {
        const label = String(res.labels[k] ?? '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 60);
        return label ? [{ tag, lang: to, label }] : [];
      });
      await saveLabels(env, rows, { model: n.model });
      named += rows.length;
    } catch (e) {
      console.log('Tag names:', from, to, String((e as Error).message || e).slice(0, 300));
    } finally {
      await settle(env, cost, used);
    }
  }
  return named;
}
