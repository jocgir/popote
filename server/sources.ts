// Reading a recipe's source again.
//   POST /api/recipes/:id/source: what its source says now, for whoever may edit it, to compare (#compare=…,
//     src/ui/compare.ts). Nothing is changed: the page takes what the person ticks, through the usual routes. With
//     { page, recipe }, what the « Send to Popote » bookmarklet read in the person's browser is used, nothing is fetched.
//     With { url }, an address that looks like its source (server/similar.ts) is read instead, and not kept.
//   GET /api/sources: my recipes with a source and no photo (#sources, src/ui/sources.ts). It reads no site: the page
//     then asks for each source, one at a time, when the person says so.
//   PUT /api/recipes/:id/source/dismissed: leaves a recipe out of that list, as long as its source address is the same.
import type { SourceRead, SourcesView } from '../shared/api.ts';
import { LIMITS, cleanIngredients } from '../shared/recipe.ts';
import { guessLang } from '../shared/units.ts';
import { isLang, type Lang } from 'descaps-common';
import { fail, json, safeUrl } from './util.ts';
import { needAccount } from './account.ts';
import { editableRecipe, ownRecipe } from './sharing.ts';
import { MAX_SENT, checkRead, openPage, textMarks } from './importer.ts';
import { pageRecipe, sentRecipe, type SiteRecipe } from './extract.ts';
import { samePage, sourceKey } from './links.ts';
import { hasPhoto, webPhoto } from './photos.ts';
import { CARD_JOIN, TITLE } from './titles.ts';
import type { Body, Env } from './types.ts';

/** GET /api/sources */
export async function sourcesView(env: Env, req: Request, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req);
  const recipes = (
    await env.DB.prepare(`SELECT r.id, ${TITLE} title, r.source_url url FROM recipes r ${CARD_JOIN}
    LEFT JOIN source_reads s ON s.recipe_id=r.id AND s.url=r.source_url
    WHERE r.owner=? AND r.photo=0 AND r.source_url IS NOT NULL AND COALESCE(s.dismissed, 0)=0`)
      .bind(lang, me.id)
      .all<SourcesView['recipes'][number]>()
  ).results;
  return json({ recipes } satisfies SourcesView);
}

const isHome = (url: string): boolean => {
  const u = new URL(url);
  return u.pathname === '/' && !u.search;
};

/** The recipe of a source, fetched; where its address leads now is kept (but for one only compared), to know the recipe by it too. */
async function fetchSource(env: Env, req: Request, id: string, url: string, keep: boolean): Promise<SiteRecipe> {
  const page = await openPage(req, url);
  // Sent to the site's home page: the recipe is not there any more.
  if (isHome(page.url) && !isHome(url)) fail(422, 'import.gone');
  // Also when the site refuses the app: the bookmarklet then sends the page from its new address.
  if (keep && page.status !== 404 && page.status !== 410 && samePage(page.url) !== samePage(url)) {
    await env.DB.prepare(`INSERT INTO source_reads (recipe_id, url, moved_to) VALUES (?,?,?)
      ON CONFLICT(recipe_id) DO UPDATE SET dismissed=CASE WHEN url=excluded.url THEN dismissed ELSE 0 END, url=excluded.url, moved_to=excluded.moved_to`)
      .bind(id, url, sourceKey(page.url))
      .run();
  }
  checkRead(page.status);
  const found = pageRecipe(page.html, page.url);
  if (!found.described && !found.photoUrl) fail(422, 'import.noRecipe');
  return found;
}

/** POST /api/recipes/:id/source */
export async function readSource(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const { r } = await editableRecipe(env, id, await needAccount(env, req));
  let found: SiteRecipe;
  if (typeof b.recipe === 'string') {
    const page = safeUrl(b.page) || fail(400, 'import.badUrl');
    found = (b.recipe.length <= MAX_SENT && sentRecipe(b.recipe, page)) || fail(422, 'import.sentNoRecipe');
  } else found = await fetchSource(env, req, id, safeUrl(b.url ?? r.source_url) || fail(400, 'import.badUrl'), b.url === undefined);
  const ingredients = found.ingredients as string[],
    steps = found.steps as string[];
  // Its text says its language better than the page's declaration, often the site's template's.
  const lang = guessLang([found.title, ...ingredients, ...steps]) ?? found.lang ?? null;
  // Offered only once seen: it may answer « not found », or be one the recipe has.
  const photo = found.photoUrl ? await webPhoto(found.photoUrl) : null;
  return json({
    lang,
    source: found.source ?? null,
    servings: found.servings as number | null,
    yield: found.yield ?? null,
    prep: found.prep as number | null,
    cook: found.cook as number | null,
    ingredients: cleanIngredients(ingredients, lang ?? (isLang(r.lang) ? r.lang : 'fr'), LIMITS.ingredients, LIMITS.line),
    steps,
    photoUrl: photo && !(await hasPhoto(env, id, photo)) ? found.photoUrl : null,
    ...textMarks(found),
  } satisfies SourceRead);
}

/** PUT /api/recipes/:id/source/dismissed */
export async function dismissSource(env: Env, req: Request, id: string): Promise<Response> {
  await ownRecipe(env, id, await needAccount(env, req));
  await env.DB.prepare(`INSERT INTO source_reads (recipe_id, url, dismissed) SELECT id, source_url, 1 FROM recipes WHERE id=? AND source_url IS NOT NULL
    ON CONFLICT(recipe_id) DO UPDATE SET moved_to=CASE WHEN url=excluded.url THEN moved_to END, url=excluded.url, dismissed=1`)
    .bind(id)
    .run();
  return json({ ok: true });
}
