// The recipes: an account's book, what its groups share, public ones, and each recipe.
//
// Who reads a recipe: its owner; the active members of a group it is shared with (recipe_groups); anyone when it is
// public. Only its owner changes or deletes it. Anyone who reads it may make their own version (a variant): a private
// copy in their book, which keeps a link to the original (parent). A recipe the reader may not see answers 404, as if
// it did not exist.
import type { BookView, Created, ExploreView, Recipe, RecipeCard, RecipeInput, RecipeLink } from '../shared/api.ts';
import { LIMITS, cleanIngredients, cleanLines, cleanTags } from '../shared/recipe.ts';
import { accountLang, isLang, type Lang } from 'descaps-common';
import { guessLang } from '../shared/units.ts';
import { servingsOf } from '../shared/quantity.ts';
import { json, fail, now, rid, clip, safeUrl, num, placeholders, parseList, parseIngredients } from './util.ts';
import { account, needAccount, groupIds, groupNames, displayName, type Account } from './account.ts';
import { fetchPhoto, photoAddress } from './photos.ts';
import type { Body, Env, RecipeRow } from './types.ts';

/** Recipes per account: plenty for a family book, a bound for the database. */
export const MAX_RECIPES = 3000;
const CARD_COLUMNS = 'r.id, r.owner, r.author, r.title, r.summary, r.tags, r.public, r.photo, r.prep, r.cook, r.updated';
type CardRow = Pick<RecipeRow, 'id' | 'owner' | 'author' | 'title' | 'summary' | 'tags' | 'public' | 'photo' | 'prep' | 'cook' | 'updated'> & { shared?: number };

const total = (r: Pick<RecipeRow, 'prep' | 'cook'>): number | null => (r.prep || r.cook ? (r.prep || 0) + (r.cook || 0) : null);
const card = (r: CardRow, me: Account | null): RecipeCard => ({
  id: r.id, title: r.title, summary: r.summary, author: r.author, tags: parseList(r.tags), photo: photoAddress(r),
  time: total(r), public: !!r.public, shared: !!r.shared, mine: !!me && r.owner === me.id, updated: r.updated
});

/** The SQL condition « the reader may see r », and its values: owner, public, or shared with one of their groups. */
function readable(me: Account | null, groups: string[]): { where: string; binds: string[] } {
  const parts = ['r.public=1'], binds: string[] = [];
  if (me) { parts.push('r.owner=?'); binds.push(me.id); }
  if (groups.length) { parts.push(`r.id IN (SELECT recipe_id FROM recipe_groups WHERE group_id IN (${placeholders(groups.length)}))`); binds.push(...groups); }
  return { where: `(${parts.join(' OR ')})`, binds };
}
/** A recipe the reader may see, or 404. */
async function readRecipe(env: Env, id: string, me: Account | null, groups: string[]): Promise<RecipeRow> {
  const { where, binds } = readable(me, groups);
  return await env.DB.prepare(`SELECT r.* FROM recipes r WHERE r.id=? AND ${where}`).bind(id, ...binds).first<RecipeRow>() || fail(404, 'recipe.notFound');
}
/** A recipe of mine, or 404 (someone else's, readable or not, answers 403). */
async function ownRecipe(env: Env, id: string, me: Account): Promise<RecipeRow> {
  const r = await env.DB.prepare('SELECT * FROM recipes WHERE id=?').bind(id).first<RecipeRow>() || fail(404, 'recipe.notFound');
  if (r.owner !== me.id) {
    await readRecipe(env, id, me, await groupIds(env, me)); // 404 if I may not even see it
    fail(403, 'recipe.ownerOnly');
  }
  return r;
}
const sharedGroups = async (env: Env, id: string): Promise<string[]> =>
  (await env.DB.prepare('SELECT group_id FROM recipe_groups WHERE recipe_id=?').bind(id).all<{ group_id: string }>()).results.map(x => x.group_id);

/** GET /api/recipes: my book, and the recipes my groups share (others' only). */
export async function bookView(env: Env, req: Request): Promise<Response> {
  const me = await needAccount(env, req);
  const groups = await groupIds(env, me);
  const shared = '(SELECT COUNT(*) FROM recipe_groups g WHERE g.recipe_id=r.id) shared';
  const mine = (await env.DB.prepare(`SELECT ${CARD_COLUMNS}, ${shared} FROM recipes r WHERE r.owner=? ORDER BY r.title COLLATE NOCASE`).bind(me.id).all<CardRow>()).results;
  const family = groups.length ? (await env.DB.prepare(`SELECT DISTINCT ${CARD_COLUMNS}, 1 shared FROM recipes r JOIN recipe_groups g ON g.recipe_id=r.id
    WHERE g.group_id IN (${placeholders(groups.length)}) AND r.owner<>? ORDER BY r.updated DESC LIMIT 1000`).bind(...groups, me.id).all<CardRow>()).results : [];
  return json({ mine: mine.map(r => card(r, me)), family: family.map(r => card(r, me)) } satisfies BookView);
}

/** GET /api/explore?q=…: the public recipes, the latest first, found by title, tag, author or ingredient. */
export async function exploreView(env: Env, req: Request): Promise<Response> {
  const me = await account(env, req);
  const q = (new URL(req.url).searchParams.get('q') || '').trim().slice(0, 60).toLocaleLowerCase();
  const like = '%' + q.replace(/[\\%_]/g, c => '\\' + c) + '%';
  const rows = (await env.DB.prepare(`SELECT ${CARD_COLUMNS} FROM recipes r WHERE r.public=1
    ${q ? "AND (lower(r.title) LIKE ?1 ESCAPE '\\' OR lower(r.tags) LIKE ?1 ESCAPE '\\' OR lower(r.author) LIKE ?1 ESCAPE '\\' OR lower(r.ingredients) LIKE ?1 ESCAPE '\\')" : ''}
    ORDER BY r.updated DESC LIMIT 60`).bind(...(q ? [like] : [])).all<CardRow>()).results;
  return json({ recipes: rows.map(r => card(r, me)) } satisfies ExploreView);
}

const link = (r: Pick<RecipeRow, 'id' | 'title' | 'author'>): RecipeLink => ({ id: r.id, title: r.title, author: r.author });

/** GET /api/recipes/:id */
export async function recipeView(env: Env, req: Request, id: string): Promise<Response> {
  const me = await account(env, req);
  const groups = await groupIds(env, me);
  const r = await readRecipe(env, id, me, groups);
  const mine = !!me && r.owner === me.id;
  const shared = await sharedGroups(env, r.id);
  // The group names the reader may see: all of them for the owner, else the groups they share with the recipe.
  const visible = mine ? shared : shared.filter(g => groups.includes(g));
  const names = await groupNames(env, visible);
  const { where, binds } = readable(me, groups);
  const parent = r.parent ? await env.DB.prepare(`SELECT r.id, r.title, r.author FROM recipes r WHERE r.id=? AND ${where}`).bind(r.parent, ...binds).first<RecipeLink>() : null;
  const variants = (await env.DB.prepare(`SELECT r.id, r.title, r.author FROM recipes r WHERE r.parent=? AND ${where} ORDER BY r.created LIMIT 50`)
    .bind(r.id, ...binds).all<RecipeLink>()).results;
  const out: Recipe = {
    ...card({ ...r, shared: shared.length }, me),
    servings: r.servings, yield: r.yield, prep: r.prep, cook: r.cook,
    ingredients: parseIngredients(r.ingredients), steps: parseList(r.steps), notes: r.notes, lang: isLang(r.lang) ? r.lang : null,
    source: r.source, sourceUrl: r.source_url,
    groups: mine ? shared : [], groupNames: visible.map(g => names[g]).filter(Boolean),
    parent: parent ? link(parent) : null, variants: variants.map(link), created: r.created
  };
  return json(out);
}

/** The recipe's fields from an editor's body, checked and clipped; text ingredient lines are read in its language. */
function fields(b: Body & Partial<RecipeInput>, lang: Lang) {
  const title = clip(b.title, LIMITS.title) || fail(400, 'recipe.titleRequired');
  const yieldText = clip(b.yield, LIMITS.yield);
  return {
    title, summary: clip(b.summary, LIMITS.summary),
    servings: num(b.servings, LIMITS.servings) ?? (yieldText ? servingsOf(yieldText) : null), yield: yieldText,
    prep: num(b.prep, LIMITS.minutes, true), cook: num(b.cook, LIMITS.minutes, true),
    ingredients: JSON.stringify(cleanIngredients(b.ingredients, lang, LIMITS.ingredients, LIMITS.line)), lang,
    steps: JSON.stringify(cleanLines(b.steps, LIMITS.steps, LIMITS.step)),
    notes: clip(b.notes, LIMITS.notes), source: clip(b.source, LIMITS.source), source_url: safeUrl(b.sourceUrl),
    tags: JSON.stringify(cleanTags(b.tags)), public: b.public === true ? 1 : 0
  };
}
/** The groups to share with: only groups the owner belongs to. */
async function chosenGroups(env: Env, me: Account, raw: unknown): Promise<string[]> {
  if (!Array.isArray(raw)) return [];
  const mine = await groupIds(env, me);
  const wanted = [...new Set(raw.map(String))];
  if (wanted.some(g => !mine.includes(g))) fail(403, 'recipe.badGroup');
  return wanted;
}
const groupStmts = (env: Env, id: string, groups: string[]): D1PreparedStatement[] => [
  env.DB.prepare('DELETE FROM recipe_groups WHERE recipe_id=?').bind(id),
  ...groups.map(g => env.DB.prepare('INSERT INTO recipe_groups (recipe_id, group_id) VALUES (?,?)').bind(id, g))
];
async function roomFor(env: Env, me: Account): Promise<void> {
  const n = (await env.DB.prepare('SELECT COUNT(*) n FROM recipes WHERE owner=?').bind(me.id).first<{ n: number }>())?.n || 0;
  if (n >= MAX_RECIPES) fail(400, 'recipe.tooMany', { max: MAX_RECIPES });
}

/** POST /api/recipes: a new recipe in my book. With photoUrl (an import), its photo is fetched from the web. */
export async function createRecipe(env: Env, req: Request, b: Body, uiLang: Lang): Promise<Response> {
  const me = await needAccount(env, req);
  // Its language: the one chosen, else the one it had, else the one its text is clearly in (an import), else the
  // account's, else the page's.
  const texts = [b.title, ...(Array.isArray(b.ingredients) ? b.ingredients : [b.ingredients]), ...(Array.isArray(b.steps) ? b.steps : [b.steps])]
    .filter((x): x is string => typeof x === 'string');
  const lang = async (known?: string | null): Promise<Lang> => isLang(b.lang) ? b.lang : isLang(known) ? known : guessLang(texts)
    ?? (env.PL ? await accountLang(env.PL, me.id).catch(() => null) : null) ?? uiLang;
  // An import: a recipe already brought in from the same place is not created again (importing again adds only the new
  // ones). Untouched since then (updated is still its creation time), its contents follow the import, which may read
  // the source better than before; its author, sharing and photo stay. Edited here, it stays as it is.
  const origin = typeof b.origin === 'string' && /^[a-z]+:[\w.-]{1,100}$/.test(b.origin) ? b.origin : null;
  if (origin) {
    const known = await env.DB.prepare('SELECT id, created, updated, lang FROM recipes WHERE owner=? AND origin=?').bind(me.id, origin)
      .first<{ id: string; created: string; updated: string; lang: string | null }>();
    if (known && known.updated === known.created) {
      const f = fields(b, await lang(known.lang));
      const res = await env.DB.prepare(`UPDATE recipes SET title=?, summary=?, servings=?, yield=?, prep=?, cook=?, ingredients=?, steps=?, notes=?, source=?,
        source_url=?, tags=?, lang=? WHERE id=? AND (title, summary, servings, yield, prep, cook, ingredients, steps, notes, source, source_url, tags, lang)
        IS NOT (?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(f.title, f.summary, f.servings, f.yield, f.prep, f.cook, f.ingredients, f.steps, f.notes, f.source,
        f.source_url, f.tags, f.lang, known.id, f.title, f.summary, f.servings, f.yield, f.prep, f.cook, f.ingredients, f.steps, f.notes, f.source,
        f.source_url, f.tags, f.lang).run();
      return json({ id: known.id, existing: true, refreshed: res.meta.changes > 0 } satisfies Created);
    }
    if (known) return json({ id: known.id, existing: true } satisfies Created);
  }
  await roomFor(env, me);
  const f = fields(b, await lang()), groups = await chosenGroups(env, me, b.groups);
  const id = rid(), t = now();
  const author = clip(b.author, LIMITS.author) || await displayName(env, me);
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO recipes (id, owner, author, title, summary, servings, yield, prep, cook, ingredients, steps, notes, source, source_url, tags, public, origin, lang, created, updated)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id, me.id, author, f.title, f.summary, f.servings, f.yield, f.prep, f.cook,
      f.ingredients, f.steps, f.notes, f.source, f.source_url, f.tags, f.public, origin, f.lang, t, t),
    ...groupStmts(env, id, groups)
  ]);
  const out: Created = { id };
  if (b.photoUrl) out.photo = await fetchPhoto(env, id, b.photoUrl);
  return json(out);
}

/** PUT /api/recipes/:id */
export async function updateRecipe(env: Env, req: Request, id: string, b: Body, uiLang: Lang): Promise<Response> {
  const me = await needAccount(env, req);
  const r = await ownRecipe(env, id, me);
  const f = fields(b, isLang(b.lang) ? b.lang : isLang(r.lang) ? r.lang : uiLang), groups = await chosenGroups(env, me, b.groups);
  const author = clip(b.author, LIMITS.author) || r.author;
  await env.DB.batch([
    env.DB.prepare(`UPDATE recipes SET author=?, title=?, summary=?, servings=?, yield=?, prep=?, cook=?, ingredients=?, steps=?, notes=?, source=?, source_url=?,
      tags=?, public=?, lang=?, updated=? WHERE id=?`).bind(author, f.title, f.summary, f.servings, f.yield, f.prep, f.cook, f.ingredients, f.steps, f.notes,
      f.source, f.source_url, f.tags, f.public, f.lang, now(), id),
    ...groupStmts(env, id, groups)
  ]);
  return json({ ok: true });
}

/** DELETE /api/recipes/:id. Its variants stay, in their owners' books. */
export async function deleteRecipe(env: Env, req: Request, id: string): Promise<Response> {
  const me = await needAccount(env, req);
  await ownRecipe(env, id, me);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM recipe_groups WHERE recipe_id=?').bind(id),
    env.DB.prepare('DELETE FROM photos WHERE recipe_id=?').bind(id),
    env.DB.prepare('DELETE FROM recipes WHERE id=?').bind(id)
  ]);
  return json({ ok: true });
}

/** POST /api/recipes/:id/copy: my own version of a recipe I may see, private, in my book, signed with my name. */
export async function copyRecipe(env: Env, req: Request, id: string): Promise<Response> {
  const me = await needAccount(env, req);
  const r = await readRecipe(env, id, me, await groupIds(env, me));
  await roomFor(env, me);
  const nid = rid(), t = now();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO recipes (id, owner, author, title, summary, servings, yield, prep, cook, ingredients, steps, notes, source, source_url, tags, public, parent, photo, lang, created, updated)
      SELECT ?, ?, ?, title, summary, servings, yield, prep, cook, ingredients, steps, notes, COALESCE(source, ?), source_url, tags, 0, id, photo, lang, ?, ? FROM recipes WHERE id=?`)
      .bind(nid, me.id, await displayName(env, me), r.author, t, t, id),
    env.DB.prepare('INSERT INTO photos (recipe_id, type, data) SELECT ?, type, data FROM photos WHERE recipe_id=?').bind(nid, id)
  ]);
  return json({ id: nid } satisfies Created);
}
