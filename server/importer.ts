// Importing recipes from the web.
//   POST /api/import { url }: fetches a recipe page and reads its recipe (server/extract.ts), for the editor to show
//     before anything is saved. The photo is fetched only when the recipe is saved (photoUrl).
//     Here as in /api/import/one, its categories are existing ones only: those the site's name, and those its title and
//     ingredients call for (server/tags.ts).
//   POST /api/import/links { url }, { urls } or { page, lines }: the recipes a bulk import offers (#bulk): the recipe
//     links of an article that lists recipes (server/links.ts), following its next pages (at most MAX_PAGES), or the
//     page itself when it is one recipe; or the addresses pasted, one per line; or the links a page showed in the
//     person's browser, sent by the « Send to Popote » bookmarklet (read here, nothing fetched). Each says whether it
//     is already in my book (same source address).
//   POST /api/import/one { url, readers? }: imports one of them, as it is: a recipe already in my book (same source
//     address) is not imported again. Private, or shared with the groups chosen; never public (other sites' content).
//     The page asks for them one at a time: that keeps each request short and the sites' servers spared.
import type { BulkImported, BulkLinks, Created, ImportedRecipe } from '../shared/api.ts';
import { LIMITS } from '../shared/recipe.ts';
import { json, fail, safeUrl, placeholders, HttpError } from './util.ts';
import { needAccount } from './account.ts';
import { recipeFromHtml } from './extract.ts';
import { readArticle, sentLinks, sourceKey, type FoundLink } from './links.ts';
import { createRecipe } from './recipes.ts';
import { importedTags } from './tags.ts';
import type { Ctx } from './translations.ts';
import type { Body, Env } from './types.ts';
import type { Lang } from 'descaps-common';

const MAX_PAGE = 4_000_000;
/** An article's pages a bulk import reads at most: itself and its next ones, one at a time. */
const MAX_PAGES = 10;
/** What the « Send to Popote » bookmarklet sends at most (it sends less: it goes in an address's #fragment). */
const MAX_SENT = 400_000;

/** A web page's HTML, or a refusal to show: the address is not valid or the page could not be read. */
async function fetchPage(req: Request, raw: unknown): Promise<{ url: string; html: string }> {
  const url = safeUrl(raw) || fail(400, 'import.badUrl');
  try {
    const r = await fetch(url, {
      headers: { accept: 'text/html,application/xhtml+xml', 'accept-language': req.headers.get('accept-language') || 'fr,en;q=0.8',
        'user-agent': 'Mozilla/5.0 (compatible; Popote; +https://popote.descaps.ca)' },
      redirect: 'follow', signal: AbortSignal.timeout(12000)
    });
    if (!r.ok) fail(422, 'import.unreachable', { status: r.status });
    return { url, html: (await r.text()).slice(0, MAX_PAGE) };
  } catch (e) {
    if (e instanceof HttpError) throw e;
    fail(422, 'import.unreachable', { status: 0 });
  }
}

export async function importRecipe(env: Env, req: Request, b: Body): Promise<Response> {
  const me = await needAccount(env, req);
  const { url, html } = await fetchPage(req, b.url);
  const recipe = recipeFromHtml(html, url) || fail(422, 'import.noRecipe');
  return json({ ...recipe, tags: await importedTags(env, me, recipe) } satisfies ImportedRecipe);
}

/** My recipes imported from these addresses (their source address), by address. */
async function knownSources(env: Env, owner: string, urls: string[]): Promise<Map<string, { id: string; title: string }>> {
  const out = new Map<string, { id: string; title: string }>();
  // D1 binds 100 values at most: the owner and 50 addresses at a time.
  for (let i = 0; i < urls.length; i += 50) {
    const part = urls.slice(i, i + 50);
    const rows = (await env.DB.prepare(`SELECT id, title, source_url FROM recipes WHERE owner=? AND source_url IN (${placeholders(part.length)})`)
      .bind(owner, ...part).all<{ id: string; title: string; source_url: string }>()).results;
    for (const r of rows) if (!out.has(r.source_url)) out.set(r.source_url, { id: r.id, title: r.title });
  }
  return out;
}

/** An article's recipe links, its next pages followed: until none is left, MAX_PAGES are read or enough are found. */
async function articleLinks(req: Request, url: string, html: string): Promise<{ links: FoundLink[]; pages: number; listed: number | null }> {
  const first = readArticle(html, url);
  const links = first.links, seen = new Set([sourceKey(url)]), have = new Set(links.map(l => l.url));
  let next = first.next, pages = 1;
  while (next && !seen.has(next) && pages < MAX_PAGES && links.length <= LIMITS.bulk) {
    seen.add(next);
    let page;
    try { page = await fetchPage(req, next); } catch { break; }
    pages++;
    const more = readArticle(page.html, page.url);
    for (const l of more.links) if (!have.has(l.url)) { have.add(l.url); links.push(l); }
    next = more.next;
  }
  return { links, pages, listed: first.listed };
}

/** POST /api/import/links { url } (an article, or one recipe), { urls } (pasted addresses) or { page, lines } (sent). */
export async function importLinks(env: Env, req: Request, b: Body): Promise<Response> {
  const me = await needAccount(env, req);
  let links: FoundLink[], article = false, pages: number | undefined, listed: number | null = null, sent = false;
  if (Array.isArray(b.urls)) {
    const seen = new Set<string>();
    links = [];
    for (const raw of b.urls.slice(0, 1000)) {
      const u = safeUrl(raw);
      if (!u) continue;
      const url = sourceKey(u);
      if (!seen.has(url)) { seen.add(url); links.push({ url, title: null }); }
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
    if (own) links = [{ url: sourceKey(url), title: own.title }];
    else { ({ links, pages, listed } = await articleLinks(req, url, html)); article = true; }
    if (!links.length) fail(422, 'import.noLinks');
  }
  const found = links.length;
  const truncated = found > LIMITS.bulk;
  links = links.slice(0, LIMITS.bulk);
  const known = await knownSources(env, me.id, links.map(l => l.url));
  return json({
    links: links.map(l => ({ url: l.url, title: l.title, existing: known.get(l.url)?.id ?? null })),
    article, truncated,
    ...(pages ? { pages } : {}),
    ...(listed && listed > found ? { listed } : {}),
    ...(sent ? { sent } : {})
  } satisfies BulkLinks);
}

/** POST /api/import/one { url, readers? }: one recipe of a bulk import. */
export async function importOne(env: Env, req: Request, b: Body, lang: Lang, ctx?: Ctx): Promise<Response> {
  const me = await needAccount(env, req);
  const url = sourceKey(safeUrl(b.url) || fail(400, 'import.badUrl'));
  const known = (await knownSources(env, me.id, [url])).get(url);
  if (known) return json({ id: known.id, title: known.title, existing: true } satisfies BulkImported);
  const { html } = await fetchPage(req, url);
  const recipe = recipeFromHtml(html, url) || fail(422, 'import.noRecipe');
  const tags = await importedTags(env, me, recipe);
  // Saved as a recipe written by hand is (its language, its categories, its translations queued, its photo fetched),
  // never public; shared only with the groups chosen (checked there).
  const res = await createRecipe(env, req, { ...recipe, tags, sourceUrl: url, public: false, readers: Array.isArray(b.readers) ? b.readers : [] }, lang, ctx);
  const c = await res.json() as Created;
  return json({ id: c.id, title: recipe.title, existing: false, photo: !!c.photo } satisfies BulkImported);
}
