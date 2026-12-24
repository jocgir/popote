// Importing recipes from the web.
//   POST /api/import { url }: fetches a recipe page and reads its recipe (server/extract.ts), for the editor to show
//     before anything is saved. The photo is fetched only when the recipe is saved (photoUrl).
//     A page without a recipe that links to some says so (import.onlyLinks): the bulk import takes it.
//     When one of my recipes has that source, or looks like it (server/similar.ts), the answer says which.
//     Here as in /api/import/one, its categories are existing ones only: those the site's name, and those its title and
//     ingredients call for (server/tags.ts).
//   POST /api/import/links { url }, { urls } or { page, lines }: the recipes a bulk import offers (#bulk): the recipe
//     links of an article that lists recipes (server/links.ts), following its next pages (at most MAX_PAGES), or the
//     page itself when it is one recipe (followed by those it leads to, when it was read from its text); or the addresses pasted, one per line; or the links a page showed in the
//     person's browser, sent by the « Send to Popote » bookmarklet (read here, nothing fetched). Each says whether it
//     is already in my book (same source address), or has the title of one of my recipes: ingredients are not known yet.
//   POST /api/import/one { url, readers?, create? }: imports one of them, as it is: a recipe already in my book (same source
//     address) is not imported again. Private, or shared with the groups chosen; never public (other sites' content).
//     Nor is one that looks like a recipe of mine: the answer says which, and create: true imports it all the same.
//     The page asks for them one at a time: that keeps each request short and the sites' servers spared.
//   POST /api/import/sent { page, recipe }: a recipe the « Send to Popote » bookmarklet read in the person's browser, on
//     a site that may refuse this server (nothing fetched): my recipe that has this source, to compare, or the recipe
//     for the editor, and the one of mine it looks like.
// A recipe is known by its source address (server/links.ts samePage), or by the one it leads to now (source_reads).
import type { BulkImported, BulkLinks, Created, ImportedRecipe, SentRecipe, SimilarRecipe } from '../shared/api.ts';
import { LIMITS } from '../shared/recipe.ts';
import { guessLang } from '../shared/units.ts';
import { json, fail, safeUrl, parseIngredients } from './util.ts';
import { needAccount, type Account } from './account.ts';
import { reach } from './sharing.ts';
import { closeTitle, likeness, sameTitle } from './similar.ts';
import { recipeFromHtml, sentRecipe, type SiteRecipe } from './extract.ts';
import { otherRecipes, readArticle, samePage, sentLinks, sourceKey, type FoundLink } from './links.ts';
import { createRecipe } from './recipes.ts';
import { importedTags } from './tags.ts';
import type { Ctx } from './translations.ts';
import type { Body, Env } from './types.ts';
import { isLang, type Lang } from 'descaps-common';

const MAX_PAGE = 4_000_000;
/** An article's pages a bulk import reads at most: itself and its next ones, one at a time. */
const MAX_PAGES = 10;
/** What the « Send to Popote » bookmarklet sends at most (it sends less: it goes in an address's #fragment). */
export const MAX_SENT = 400_000;

/** A web page as its site answers: its address once redirected, the status (0: no answer) and the HTML. */
export async function openPage(req: Request, raw: unknown): Promise<{ url: string; status: number; html: string }> {
  const url = safeUrl(raw) || fail(400, 'import.badUrl');
  try {
    const r = await fetch(url, {
      headers: {
        accept: 'text/html,application/xhtml+xml',
        'accept-language': req.headers.get('accept-language') || 'fr,en;q=0.8',
        'user-agent': 'Mozilla/5.0 (compatible; Popote; +https://popote.descaps.ca)',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(12000),
    });
    const at = r.url && r.url.length <= LIMITS.url ? r.url : url;
    return { url: at, status: r.status, html: r.ok ? (await r.text()).slice(0, MAX_PAGE) : '' };
  } catch {
    return { url, status: 0, html: '' };
  }
}
/** Says why a page was not read: the site refuses the app (the person's browser may read it), it is gone, or else. */
export function checkRead(status: number): void {
  if (status >= 200 && status < 300) return;
  if (status === 401 || status === 403) fail(422, 'import.refused', { status });
  if (status === 404 || status === 410) fail(422, 'import.gone');
  fail(422, 'import.unreachable', { status });
}
/** A web page's HTML, or a refusal to show: the address is not valid or the page could not be read. */
async function fetchPage(req: Request, raw: unknown): Promise<{ url: string; html: string }> {
  const { url, status, html } = await openPage(req, raw);
  checkRead(status);
  return { url, html };
}

export async function importRecipe(env: Env, req: Request, b: Body): Promise<Response> {
  const me = await needAccount(env, req);
  const { url, html } = await fetchPage(req, b.url);
  // No recipe, but links to some: the page goes on to the bulk import.
  const recipe = recipeFromHtml(html, url) || fail(422, readArticle(html, url).links.length ? 'import.onlyLinks' : 'import.noRecipe');
  const known = (await knownSources(env, me.id, [url])).get(url);
  const similar = known ? { ...known, known: true as const } : await similarRecipe(env, me, recipe);
  const leads = recipe.fromText ? otherRecipes(html, url).length : 0;
  return json({
    ...recipe,
    tags: await importedTags(env, me, recipe),
    ...(similar ? { similar } : {}),
    ...(leads ? { leads } : {}),
  } satisfies ImportedRecipe);
}

/** What the person is told of a recipe read from a page's text. */
export const textMarks = (r: SiteRecipe): Pick<ImportedRecipe, 'fromText' | 'several'> => ({
  ...(r.fromText ? { fromText: true } : {}),
  ...(r.several ? { several: true } : {}),
});

/** The recipes I may edit, by title: those without a source first, then mine, then the oldest. */
async function editableTitles(env: Env, me: Account): Promise<SimilarRecipe[]> {
  return (
    await env.DB.prepare(`SELECT r.id, r.title FROM recipes r WHERE r.owner=? OR r.id IN
    (SELECT recipe_id FROM recipe_shares WHERE role='edit' AND target IN (SELECT value FROM json_each(?))) ORDER BY r.source_url IS NOT NULL, r.owner<>?, r.created`)
      .bind(me.id, JSON.stringify((await reach(env, me)).targets), me.id)
      .all<SimilarRecipe>()
  ).results;
}
/** The recipe I may edit that a site's one looks most like, if any, one without a source rather. Ingredients are read only for the close titles. */
async function similarRecipe(env: Env, me: Account, found: SiteRecipe): Promise<SimilarRecipe | null> {
  const close = new Map((await editableTitles(env, me)).filter(r => closeTitle(found.title, r.title)).map(r => [r.id, r]));
  if (!close.size) return null;
  const rows = new Map(
    (
      await env.DB.prepare('SELECT id, ingredients, lang, source_url FROM recipes WHERE id IN (SELECT value FROM json_each(?))')
        .bind(JSON.stringify([...close.keys()]))
        .all<{ id: string; ingredients: string; lang: string | null; source_url: string | null }>()
    ).results.map(r => [r.id, r]),
  );
  const ingredients = found.ingredients as string[];
  const lang = guessLang([found.title, ...ingredients, ...(found.steps as string[])]) ?? found.lang ?? 'fr';
  let best: SimilarRecipe | null = null,
    top = 0;
  for (const [id, r] of close) {
    const row = rows.get(id);
    const score = row
      ? likeness({ ingredients, lang }, { ingredients: parseIngredients(row.ingredients), lang: isLang(row.lang) ? row.lang : lang })
      : 0;
    const rank = score && !row?.source_url ? score + 1 : score;
    if (rank > top) {
      best = r;
      top = rank;
    }
  }
  return best;
}

/** My recipes that have these addresses as their source, by address. */
async function knownSources(env: Env, owner: string, urls: string[]): Promise<Map<string, { id: string; title: string }>> {
  const mine = new Map<string, { id: string; title: string }>();
  for (const r of (
    await env.DB.prepare(`SELECT r.id, r.title, r.source_url, s.moved_to FROM recipes r
    LEFT JOIN source_reads s ON s.recipe_id=r.id AND s.url=r.source_url WHERE r.owner=? AND r.source_url IS NOT NULL ORDER BY r.created`)
      .bind(owner)
      .all<{ id: string; title: string; source_url: string; moved_to: string | null }>()
  ).results) {
    for (const u of [r.source_url, r.moved_to]) if (u && !mine.has(samePage(u))) mine.set(samePage(u), { id: r.id, title: r.title });
  }
  return new Map(
    urls.flatMap(u => {
      const r = mine.get(samePage(u));
      return r ? [[u, r]] : [];
    }),
  );
}

/** POST /api/import/sent { page, recipe }: my recipe that has this source, or the recipe, to check before saving. */
export async function importSent(env: Env, req: Request, b: Body): Promise<Response> {
  const me = await needAccount(env, req);
  const url = sourceKey(safeUrl(b.page) || fail(400, 'import.badUrl'));
  const recipe =
    (typeof b.recipe === 'string' && b.recipe.length <= MAX_SENT && sentRecipe(b.recipe, url)) || fail(422, 'import.sentNoRecipe');
  const known = (await knownSources(env, me.id, [url])).get(url);
  if (known) return json({ existing: known.id } satisfies SentRecipe);
  if (!recipe.title) fail(422, 'import.sentNoRecipe');
  const similar = await similarRecipe(env, me, recipe);
  return json({
    existing: null,
    recipe: { ...recipe, tags: await importedTags(env, me, recipe), ...(similar ? { similar } : {}) },
  } satisfies SentRecipe);
}

/** An article's recipe links, its next pages followed: until none is left, MAX_PAGES are read or enough are found. */
async function articleLinks(
  req: Request,
  url: string,
  html: string,
): Promise<{ links: FoundLink[]; pages: number; listed: number | null }> {
  const first = readArticle(html, url);
  const links = first.links,
    seen = new Set([sourceKey(url)]),
    have = new Set(links.map(l => l.url));
  let next = first.next,
    pages = 1;
  while (next && !seen.has(next) && pages < MAX_PAGES && links.length <= LIMITS.bulk) {
    seen.add(next);
    let page: Awaited<ReturnType<typeof fetchPage>>;
    try {
      page = await fetchPage(req, next);
    } catch {
      break;
    }
    pages++;
    const more = readArticle(page.html, page.url);
    for (const l of more.links)
      if (!have.has(l.url)) {
        have.add(l.url);
        links.push(l);
      }
    next = more.next;
  }
  return { links, pages, listed: first.listed };
}

/** POST /api/import/links { url } (an article, or one recipe), { urls } (pasted addresses) or { page, lines } (sent). */
export async function importLinks(env: Env, req: Request, b: Body): Promise<Response> {
  const me = await needAccount(env, req);
  let links: FoundLink[],
    article = false,
    pages: number | undefined,
    listed: number | null = null,
    sent = false,
    alone: SiteRecipe | null = null;
  if (Array.isArray(b.urls)) {
    const seen = new Set<string>();
    links = [];
    for (const raw of b.urls.slice(0, 1000)) {
      const u = safeUrl(raw);
      if (!u) continue;
      const url = sourceKey(u);
      if (!seen.has(url)) {
        seen.add(url);
        links.push({ url, title: null });
      }
    }
    if (!links.length) fail(400, 'import.badUrl');
  } else if (typeof b.lines === 'string') {
    // The bookmarklet's: the page's links as the person's browser showed them, filtered and named here.
    const page = safeUrl(b.page) || fail(400, 'import.badUrl');
    links = sentLinks(b.lines.slice(0, MAX_SENT), page);
    article = sent = true;
    if (!links.length) fail(422, 'import.noLinks');
  } else {
    const { url, html } = await fetchPage(req, b.url);
    const own = recipeFromHtml(html, url);
    if (own) {
      links = [{ url: sourceKey(url), title: own.title }];
      // An article read from its text may lead to other recipes: they follow it.
      if (own.fromText) links.push(...otherRecipes(html, url));
      alone = own;
    } else {
      ({ links, pages, listed } = await articleLinks(req, url, html));
      article = true;
    }
    if (!links.length) fail(422, 'import.noLinks');
  }
  const found = links.length;
  const truncated = found > LIMITS.bulk;
  links = links.slice(0, LIMITS.bulk);
  const known = await knownSources(
    env,
    me.id,
    links.map(l => l.url),
  );
  // A page read is compared whole; the others by their titles only, the same ones.
  const mine = links.slice(alone ? 1 : 0).some(l => l.title) ? await editableTitles(env, me) : [];
  const like = alone ? await similarRecipe(env, me, alone) : null;
  const similar = (title: string | null): SimilarRecipe | null => (title && mine.find(r => sameTitle(title, r.title))) || null;
  return json({
    links: links.map((l, i) => {
      const existing = known.get(l.url)?.id ?? null,
        read = i === 0 ? alone : null,
        s = existing ? null : read ? like : similar(l.title);
      return { url: l.url, title: l.title, existing, ...(s ? { similar: s } : {}), ...(read ? textMarks(read) : {}) };
    }),
    article,
    truncated,
    ...(pages ? { pages } : {}),
    ...(listed && listed > found ? { listed } : {}),
    ...(sent ? { sent } : {}),
  } satisfies BulkLinks);
}

/** POST /api/import/one { url, readers?, create? }: one recipe of a bulk import. */
export async function importOne(env: Env, req: Request, b: Body, lang: Lang, ctx?: Ctx): Promise<Response> {
  const me = await needAccount(env, req);
  const url = sourceKey(safeUrl(b.url) || fail(400, 'import.badUrl'));
  const known = (await knownSources(env, me.id, [url])).get(url);
  if (known) return json({ id: known.id, title: known.title, existing: true } satisfies BulkImported);
  const page = await fetchPage(req, url);
  // Where it leads now is its address, and may be one I have already.
  const at = sourceKey(page.url);
  const there = at === url ? undefined : (await knownSources(env, me.id, [at])).get(at);
  if (there) return json({ id: there.id, title: there.title, existing: true } satisfies BulkImported);
  const recipe = recipeFromHtml(page.html, at) || fail(422, 'import.noRecipe');
  const similar = b.create === true ? null : await similarRecipe(env, me, recipe);
  if (similar) return json({ title: recipe.title, similar } satisfies BulkImported);
  const tags = await importedTags(env, me, recipe);
  // Saved as a recipe written by hand is (its language, its categories, its translations queued, its photo fetched),
  // never public; shared only with the groups chosen (checked there).
  const res = await createRecipe(
    env,
    req,
    { ...recipe, tags, sourceUrl: at, public: false, readers: Array.isArray(b.readers) ? b.readers : [] },
    lang,
    ctx,
  );
  const c = (await res.json()) as Created;
  return json({ id: c.id, title: recipe.title, existing: false, photo: !!c.photo, ...textMarks(recipe) } satisfies BulkImported);
}
