// Finding recipes to import in bulk: the recipe links of an article that lists recipes (a roundup, « 72 party
// appetizers »), and the address a recipe is known by (its source URL, the key that tells an import already done).
// Also an article's next page, and the links a page showed in the person's browser (the « Send to Popote » bookmarklet).
// Pure functions, with no network: server/importer.ts fetches the pages, test/links.test.ts checks them.
import { AFTER, INGREDIENTS, STEPS, plain } from './extract.ts';

/** A recipe link found on a page: its address and, when the page says it, the recipe's name. */
export interface FoundLink {
  url: string;
  title: string | null;
}

/** Query parameters that only track a visit: the same recipe with or without them is the same recipe. */
const TRACKING = /^(utm_\w+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|ref_src|_ga|_gl|cmp|cmpid|src)$/i;

/** The address a recipe is known by: without its #fragment and tracking parameters. */
export function sourceKey(url: string): string {
  try {
    const u = new URL(url);
    u.hash = '';
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    return u.href;
  } catch {
    return url;
  }
}

/** What two addresses of the same page share: http or https, « www. » or not, with or without a last slash. */
export function samePage(url: string): string {
  try {
    const u = new URL(sourceKey(url));
    return u.host.replace(/^www\./, '') + u.pathname.replace(/\/+$/, '').replace(/%[0-9a-f]{2}/gi, x => x.toUpperCase()) + u.search;
  } catch {
    return url;
  }
}

/** « recipe » in the languages of the sites people import from. */
const RECIPE = /recipe|recette|receta|rezept|ricetta|receita|recept|przepis/i;
/** Its plural, in a page's last segment: a list of recipes (« christmas-recipes »), not one. */
const RECIPES = /^(recipes|recettes|recetas|rezepte|ricette|receitas|recepten|recepty|przepisy)$/i;
/** Words of a listing page's address: with nothing else besides « recipe », the page lists recipes. */
const LISTING = new Set([
  'ideas',
  'idea',
  'index',
  'all',
  'collection',
  'collections',
  'category',
  'categories',
  'tag',
  'tags',
  'search',
  'page',
  'latest',
  'popular',
  'best',
  'top',
  'easy',
  'quick',
  'new',
  'video',
  'videos',
  'the',
  'of',
  'for',
  'and',
  'our',
  'more',
  'de',
  'des',
  'les',
  'la',
  'le',
]);
/** Folders of listing pages anywhere in an address. */
const LISTING_DIR =
  /^(tag|tags|category|categories|categorie|categoria|collections?|search|recherche|author|authors|auteur|page|topics?|gallery|galleries)$/i;
/** Sites that are never a recipe page: sharing, social networks, shops, video. */
const SKIP_HOST =
  /(^|\.)(facebook|fb|twitter|x|t|pinterest|pin|instagram|tiktok|youtube|youtu|linkedin|reddit|whatsapp|threads|snapchat|amazon|amzn|walmart|target|instacart|google|apple|bit|flipboard)\.[a-z.]+$/i;
const FILE = /\.(jpe?g|png|gif|webp|avif|svg|pdf|mp4|mp3|zip)$/i;

const words = (segment: string): string[] =>
  decodeURIComponent(segment)
    .toLowerCase()
    .split(/[-_+.\s]+/)
    .filter(Boolean);

/**
 * Whether an address looks like one recipe's page, not a list of them (a gallery, a category) nor another page:
 * « …/cranberry-brie-bites-recipe/ », « /recipes/mini-crab-cakes », « /recette/1234-tarte-au-sucre ».
 * `byText`: the link's text says it is a recipe (« Get the recipe »), which is enough for an address that is no listing.
 */
export function isRecipeUrl(url: string, byText = false): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (!/^https?:$/.test(u.protocol) || SKIP_HOST.test(u.hostname) || FILE.test(u.pathname)) return false;
  const segs = u.pathname.split('/').filter(Boolean);
  const last = segs[segs.length - 1];
  if (!last) return false;
  // A gallery (« /g38401460/… », as Hearst's sites name them) or a listing folder lists recipes.
  if (segs.some(s => /^g\d{3,}$/i.test(s) || LISTING_DIR.test(s))) return false;
  const w = words(last);
  // « recipes » in its name: a list of them (« christmas-cookie-recipes »).
  if (w.some(x => RECIPES.test(x))) return false;
  // The page's own name, besides « recipe » and listing words: none, it is a listing (« recipe-ideas », « best-recipes »).
  const own = w.filter(x => !RECIPE.test(x) && !LISTING.has(x) && !/^\d+$/.test(x));
  if (!own.length) return false;
  if (w.some(x => RECIPE.test(x) && !RECIPES.test(x))) return true;
  // Under a recipe folder (« /recipes/mini-crab-cakes »): a name of a few words, or an id with one.
  const slug = own.length >= 2 || /\d/.test(last);
  if (slug && segs.slice(0, -1).some(s => RECIPE.test(s))) return true;
  return byText && slug;
}

/** A link's text that names no recipe: « Get the recipe », « Delish », « here ». */
const generic = (text: string): boolean => text.split(/\s+/).length < 2 || (RECIPE.test(text) && text.split(/\s+/).length <= 6);
const attr = (attrs: string, name: string): string | null => {
  const m = attrs.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return m ? plain(m[1] ?? m[2] ?? m[3]) : null;
};
const hrefOf = (attrs: string): string | null => attr(attrs, 'href');
const clean = (s: string | null): string | null => {
  const t = (s || '').replace(/\s+/g, ' ').trim();
  return t && t.length <= 160 ? t : null;
};
/** A page's markup as it shows: without its comments, scripts, styles and templates. */
const visible = (html: string): string =>
  html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, '');

/** What a page shows, in order, that names its recipes: a heading, or a link with its text and its own name, if any. */
type Piece = { heading: string | null } | { href: string | null; text: string | null; name?: string | null };

/**
 * The name a link gives itself: the heading it holds, else its first line (a card's title, without the date or the
 * summary under it), else its title attribute, else its picture's description. A line that ends with that description
 * (« Our column Apple Pie », of a picture of « Apple Pie ») is cut to it.
 */
function linkName(attrs: string, inner: string): string | null {
  const text = (s: string): string[] =>
    plain(s.replace(/<(?=(?:p|div|li|h[1-6])\b)/gi, '\n<'))
      .split('\n')
      .map(l => l.trim())
      .filter(Boolean);
  const alt = attr(inner.match(/<img\b([^>]*)>/i)?.[1] ?? '', 'alt');
  const own = text(inner.match(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/i)?.[2] ?? '')[0] ?? text(inner)[0] ?? attr(attrs, 'title');
  const name = clean(alt && (!own || own.endsWith(alt)) ? alt : (own ?? null));
  return name && !generic(name) ? name : null;
}

/** The recipe links found so far, each once: `add` takes one, and says whether it is a recipe's. */
function collector(pageUrl: string, max: number, ownNames = false) {
  const page = sourceKey(pageUrl);
  const found = new Map<string, FoundLink>();
  const add = (raw: string | null, title: string | null, byText: boolean): boolean => {
    if (!raw || found.size >= max) return false;
    let url: string;
    try {
      url = sourceKey(new URL(raw, pageUrl).href);
    } catch {
      return false;
    }
    if (url === page || !isRecipeUrl(url, byText)) return false;
    const known = found.get(url);
    if (!known) found.set(url, { url, title });
    else if (!known.title && title) known.title = title;
    return true;
  };
  // A link's name is the heading just before it (a roundup's « Cranberry Brie Bites » above « Get the recipe from
  // Delish »), else its own text. The last heading counts until a link takes it: the next links (a second « Get the
  // recipe ») get none from it.
  // A recipe's own « Ingredients » and « Method » headings name no other recipe. With ownNames (a page that is a recipe
  // itself, beside links to others), a link's own name comes first: the heading above is often « Related articles ».
  let heading: string | null = null;
  const piece = (p: Piece): void => {
    if ('heading' in p) {
      const h = p.heading;
      heading = h && !INGREDIENTS.test(h) && !STEPS.test(h) && !(ownNames && AFTER.test(h)) ? h : null;
      return;
    }
    const byText = !!p.text && RECIPE.test(p.text);
    const own = p.name ?? (p.text && !generic(p.text) ? p.text : null);
    const title = ownNames ? (own ?? heading) : (heading ?? own);
    if (add(p.href, title, byText)) heading = null;
  };
  return { add, piece, links: (): FoundLink[] => [...found.values()] };
}

/** The headings and links of a page's markup, in order. */
function* pieces(html: string): Generator<Piece> {
  for (const m of visible(html).matchAll(/<(h[1-4])\b[^>]*>([\s\S]*?)<\/\1>|<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    if (m[1]) {
      yield { heading: clean(plain(m[2])) };
      // A heading that is itself a link: the link has the heading's name.
      for (const a of m[2].matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi))
        yield { href: hrefOf(a[1]), text: clean(plain(a[2])), name: linkName(a[1], a[2]) };
    } else yield { href: hrefOf(m[3]), text: clean(plain(m[4])), name: linkName(m[3], m[4]) };
  }
}

/** What an article that lists recipes gives a bulk import. */
export interface ArticleLinks {
  /** Its recipe links, in the page's order, each once. */
  links: FoundLink[];
  /** How many items its schema.org ItemList says it has, when it has one: more than the links found means the page
   * loads the rest of its list later (as one scrolls), out of a server's reach. */
  listed: number | null;
  /** Its next page, when it has one (<link rel="next">, or an obvious « page 2 » link on the same site). */
  next: string | null;
}

/**
 * The recipe links of a page that lists recipes: its <a> links whose address looks like a recipe's (or whose text says
 * « recipe »), and the items of its schema.org ItemList, whose names often carry the recipe's link when their address
 * is only this page's #slide; then its next page.
 */
export function readArticle(html: string, pageUrl: string, max = 300): ArticleLinks {
  const c = collector(pageUrl, max);
  let listed: number | null = null;
  // The schema.org list first: its items carry their names.
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    let ld: unknown;
    try {
      ld = JSON.parse(m[1].trim().replace(/^<!--|-->$/g, ''));
    } catch {
      continue; /* a broken block */
    }
    itemLists(ld, (items, count) => {
      listed = Math.max(listed ?? 0, count);
      for (const it of items) {
        const title = clean(plain(it.name));
        if (it.url && c.add(it.url, title, true)) continue;
        // Its address is this page's (« …/#slide-3 »): the link its name or description holds (« <a href=…>Cheese Log</a> »).
        for (const a of `${it.name ?? ''} ${it.description ?? ''}`.matchAll(/<a\b([^>]*)>/gi)) if (c.add(hrefOf(a[1]), title, true)) break;
      }
    });
  }
  for (const p of pieces(html)) c.piece(p);
  return { links: c.links(), listed, next: nextPage(html, pageUrl) };
}

/** The other recipes a page leads to when it is a recipe itself, named by their own links; its next page is not looked for. */
export function otherRecipes(html: string, pageUrl: string, max = 300): FoundLink[] {
  const c = collector(pageUrl, max, true);
  for (const p of pieces(html)) c.piece(p);
  const here = samePage(pageUrl);
  return c.links().filter(l => samePage(l.url) !== here);
}

/** The recipe links of a page that lists recipes, in the page's order, each once (readArticle's). */
export function recipeLinks(html: string, pageUrl: string, max = 300): FoundLink[] {
  return readArticle(html, pageUrl, max).links;
}

/**
 * The recipe links of a page as the person's browser shows it, sent by the « Send to Popote » bookmarklet (with what
 * a page loads as one scrolls): one piece a line, « # heading » or « address text ». The same links are kept and named
 * as in readArticle.
 */
export function sentLinks(lines: string, pageUrl: string, max = 300): FoundLink[] {
  const c = collector(pageUrl, max);
  for (const line of lines.split('\n')) {
    if (line.startsWith('# ')) c.piece({ heading: clean(line.slice(2)) });
    else {
      const sp = line.indexOf(' ');
      const href = (sp < 0 ? line : line.slice(0, sp)).trim();
      if (/^https?:\/\//i.test(href)) c.piece({ href, text: sp < 0 ? null : clean(line.slice(sp + 1)) });
    }
  }
  return c.links();
}

/** An item of an ItemList: its address and name, and its description (both may hold markup). */
interface ListItem {
  url: string | null;
  name: string | null;
  description: string | null;
}

/** Each ItemList of a JSON-LD value: its items, and how many it says it has. */
function itemLists(x: unknown, each: (items: ListItem[], count: number) => void, depth = 0): void {
  if (depth > 6 || !x || typeof x !== 'object') return;
  if (Array.isArray(x)) {
    for (const v of x) itemLists(v, each, depth + 1);
    return;
  }
  const o = x as Record<string, unknown>;
  const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
  if ([o['@type']].flat().includes('ItemList')) {
    const items: ListItem[] = [];
    for (const it of [o.itemListElement].flat()) {
      if (!it || typeof it !== 'object') continue;
      const i = it as Record<string, unknown>;
      const item = i.item && typeof i.item === 'object' ? (i.item as Record<string, unknown>) : null;
      items.push({
        url: str(i.url) ?? str(item?.url) ?? str(i.item),
        name: str(i.name) ?? str(item?.name),
        description: str(i.description) ?? str(item?.description),
      });
    }
    const n = Number(o.numberOfItems);
    each(items, Math.max(items.length, Number.isInteger(n) && n > 0 && n < 10000 ? n : 0));
    return;
  }
  for (const k of ['@graph', 'mainEntity', 'mainEntityOfPage', 'hasPart']) if (o[k]) itemLists(o[k], each, depth + 1);
}

/** The query parameters a site numbers its pages with. `p` only when the page has it: elsewhere it is often a post's id. */
const PAGE_KEYS = ['page', 'pg', 'paged'];

/** The addresses an article's page 2 (or the one after this) would have: « ?page=2 », « …/page/2/ ». */
function nextGuesses(here: URL): Set<string> {
  const out = new Set<string>();
  const at = (f: (u: URL) => void): void => {
    const u = new URL(here.href);
    u.hash = '';
    f(u);
    out.add(sourceKey(u.href));
  };
  for (const k of [...PAGE_KEYS, ...(here.searchParams.has('p') ? ['p'] : [])]) {
    const n = Number(here.searchParams.get(k) || 1);
    if (Number.isInteger(n) && n >= 1) at(u => u.searchParams.set(k, String(n + 1)));
  }
  const m = here.pathname.match(/^(.*\/)page\/(\d+)\/?$/);
  const path = m ? `${m[1]}page/${Number(m[2]) + 1}` : here.pathname.replace(/\/?$/, '/page/2');
  at(u => {
    u.pathname = path;
  });
  at(u => {
    u.pathname = path + '/';
  });
  return out;
}

/**
 * An article's next page, on its own site: the one its <link rel="next"> or <a rel="next"> names, else a link to its
 * obvious next page (« ?page=2 », « …/page/2/ »). None when it has none: no address is guessed that the page does not
 * link to.
 */
export function nextPage(html: string, pageUrl: string): string | null {
  let here: URL;
  try {
    here = new URL(pageUrl);
  } catch {
    return null;
  }
  const page = sourceKey(here.href);
  const own = (raw: string | null): string | null => {
    if (!raw) return null;
    try {
      const u = new URL(raw, here);
      if (u.origin !== here.origin) return null;
      const key = sourceKey(u.href);
      return key === page ? null : key;
    } catch {
      return null;
    }
  };
  const body = visible(html);
  for (const m of body.matchAll(/<(?:link|a)\b([^>]*)>/gi)) {
    if (/(^|\s)next(\s|$)/i.test(attr(m[1], 'rel') || '')) {
      const u = own(hrefOf(m[1]));
      if (u) return u;
    }
  }
  const wanted = nextGuesses(here);
  for (const m of body.matchAll(/<a\b([^>]*)>/gi)) {
    const u = own(hrefOf(m[1]));
    if (u && wanted.has(u)) return u;
  }
  return null;
}
