// « Review categories » (#review, src/ui/review.ts): the recipes one may edit whose title and ingredients call for
// categories they do not have (shared/tagrules.ts, the import's and the editor's rules, no AI), and those without any
// category. Accepting, dismissing and « Accept all the sure ones » are actions of POST /api/recipes/bulk (bulk.ts),
// which checks each recipe.
import { isLang, type Lang } from 'descaps-common';
import type { ReviewRecipe, ReviewView } from '../shared/api.ts';
import { ruledTags } from '../shared/tagrules.ts';
import type { NamedTag } from '../shared/tags.ts';
import { json, now, parseIngredients, parseList } from './util.ts';
import { needAccount } from './account.ts';
import { reach } from './sharing.ts';
import { knownTags } from './tags.ts';
import { CARD_JOIN, TITLE } from './recipes.ts';
import type { Env, RecipeRow } from './types.ts';

/** Recipes read per request: the rules take some computing, and a request has little of it on the free plan. */
const PAGE = 100;
const inJson = 'IN (SELECT value FROM json_each(?))';

/** The categories dismissed for these recipes, by recipe. */
export async function dismissedTags(env: Env, ids: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!ids.length) return out;
  for (const d of (
    await env.DB.prepare(`SELECT recipe_id, tag FROM dismissed_tags WHERE recipe_id ${inJson}`)
      .bind(JSON.stringify(ids))
      .all<{ recipe_id: string; tag: string }>()
  ).results)
    out.set(d.recipe_id, [...(out.get(d.recipe_id) ?? []), d.tag]);
  return out;
}
/** The statement that keeps these categories from being suggested again for a recipe. */
export const dismissStmt = (env: Env, id: string, tags: string[]): D1PreparedStatement =>
  env.DB.prepare('INSERT OR IGNORE INTO dismissed_tags (recipe_id, tag, created) SELECT ?, value, ? FROM json_each(?)').bind(
    id,
    now(),
    JSON.stringify(tags),
  );

/** What the rules find for a stored recipe, without the categories it has nor those dismissed for it. */
export function suggestions(
  r: Pick<RecipeRow, 'title' | 'ingredients' | 'lang' | 'tags'>,
  known: NamedTag[],
  dismissed: string[] = [],
): { apply: string[]; suggest: string[] } {
  const not = new Set([...parseList(r.tags), ...dismissed]);
  const found = ruledTags({ title: r.title, ingredients: parseIngredients(r.ingredients), lang: isLang(r.lang) ? r.lang : null }, known);
  return { apply: found.apply.filter(t => !not.has(t)), suggest: found.suggest.filter(t => !not.has(t)) };
}

/** GET /api/categories/review?cursor=…: the recipes to review among the next ones I may edit (in no useful order). */
export async function reviewView(env: Env, req: Request, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req);
  const at = await reach(env, me);
  const rows = (
    await env.DB.prepare(`SELECT r.id, r.title, ${TITLE} shown, r.ingredients, r.lang, r.tags FROM recipes r ${CARD_JOIN}
    WHERE r.id > ? AND (r.owner=? OR r.id IN (SELECT recipe_id FROM recipe_shares WHERE role='edit' AND target ${inJson})) ORDER BY r.id LIMIT ?`)
      .bind(lang, new URL(req.url).searchParams.get('cursor') || '', me.id, JSON.stringify(at.targets), PAGE + 1)
      .all<Pick<RecipeRow, 'id' | 'title' | 'ingredients' | 'lang' | 'tags'> & { shown: string }>()
  ).results;
  const page = rows.slice(0, PAGE);
  const [known, dismissed] = await Promise.all([
    knownTags(env, me),
    dismissedTags(
      env,
      page.map(r => r.id),
    ),
  ]);
  const recipes = page
    .map((r): ReviewRecipe => ({ id: r.id, title: r.shown, tags: parseList(r.tags), ...suggestions(r, known, dismissed.get(r.id)) }))
    .filter(r => r.apply.length || r.suggest.length || !r.tags.length);
  return json({ recipes, next: rows.length > PAGE ? page[PAGE - 1].id : null } satisfies ReviewView);
}
