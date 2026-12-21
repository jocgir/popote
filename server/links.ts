// Finding recipes to import in bulk: the recipe links of an article that lists recipes (a roundup, « 72 party
// appetizers »), and the address a recipe is known by (its source URL, the key that tells an import already done).
// Pure functions, with no network: server/importer.ts fetches the pages, test/links.test.ts checks them.
import { plain } from './extract.ts';

/** A recipe link found on a page: its address and, when the page says it, the recipe's name. */
export interface FoundLink { url: string; title: string | null }

/** Query parameters that only track a visit: the same recipe with or without them is the same recipe. */
const TRACKING = /^(utm_\w+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|ref_src|_ga|_gl|cmp|cmpid|src)$/i;

/** The address a recipe is known by: without its #fragment and tracking parameters. */
export function sourceKey(url: string): string {
  try {
    const u = new URL(url);
    u.hash = '';
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    return u.href;
  } catch { return url; }
}

/** « recipe » in the languages of the sites people import from. */
const RECIPE = /recipe|recette|receta|rezept|ricetta|receita|recept|przepis/i;
/** Its plural, in a page's last segment: a list of recipes (« christmas-recipes »), not one. */
const RECIPES = /^(recipes|recettes|recetas|rezepte|ricette|receitas|recepten|recepty|przepisy)$/i;
/** Words of a listing page's address: with nothing else besides « recipe », the page lists recipes. */
const LISTING = new Set(['ideas', 'idea', 'index', 'all', 'collection', 'collections', 'category', 'categories', 'tag', 'tags', 'search',
  'page', 'latest', 'popular', 'best', 'top', 'easy', 'quick', 'new', 'video', 'videos', 'the', 'of', 'for', 'and', 'our', 'more', 'de', 'des', 'les', 'la', 'le']);
/** Folders of listing pages anywhere in an address. */
const LISTING_DIR = /^(tag|tags|category|categories|categorie|categoria|collections?|search|recherche|author|authors|auteur|page|topics?|gallery|galleries)$/i;
/** Sites that are never a recipe page: sharing, social networks, shops, video. */
const SKIP_HOST = /(^|\.)(facebook|fb|twitter|x|t|pinterest|pin|instagram|tiktok|youtube|youtu|linkedin|reddit|whatsapp|threads|snapchat|amazon|amzn|walmart|target|instacart|google|apple|bit|flipboard)\.[a-z.]+$/i;
const FILE = /\.(jpe?g|png|gif|webp|avif|svg|pdf|mp4|mp3|zip)$/i;

const words = (segment: string): string[] => decodeURIComponent(segment).toLowerCase().split(/[-_+.\s]+/).filter(Boolean);

/**
 * Whether an address looks like one recipe's page, not a list of them (a gallery, a category) nor another page:
 * « …/cranberry-brie-bites-recipe/ », « /recipes/mini-crab-cakes », « /recette/1234-tarte-au-sucre ».
 * `byText`: the link's text says it is a recipe (« Get the recipe »), which is enough for an address that is no listing.
 */
export function isRecipeUrl(url: string, byText = false): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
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
const hrefOf = (attrs: string): string | null => {
  const m = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
  return m ? plain(m[1] ?? m[2] ?? m[3]) : null;
};
const clean = (s: string | null): string | null => {
  const t = (s || '').replace(/\s+/g, ' ').trim();
  return t && t.length <= 160 ? t : null;
};

/**
 * The recipe links of a page that lists recipes, in the page's order, each once: its <a> links whose address looks like
 * a recipe's (or whose text says « recipe »), and the items of its schema.org ItemList. A link's name is the heading
 * just before it (a roundup's « Cranberry Brie Bites » above « Get the recipe from Delish »), else its own text.
 */
export function recipeLinks(html: string, pageUrl: string, max = 300): FoundLink[] {
  const page = sourceKey(pageUrl);
  const found = new Map<string, FoundLink>();
  const add = (raw: string | null, title: string | null, byText: boolean): boolean => {
    if (!raw || found.size >= max) return false;
    let url: string;
    try { url = sourceKey(new URL(raw, pageUrl).href); } catch { return false; }
    if (url === page || !isRecipeUrl(url, byText)) return false;
    const known = found.get(url);
    if (!known) found.set(url, { url, title });
    else if (!known.title && title) known.title = title;
    return true;
  };

  // The schema.org list first: its items carry their names (when their addresses are other pages, not this one's #slides).
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { itemUrls(JSON.parse(m[1].trim().replace(/^<!--|-->$/g, '')), (u, n) => add(u, clean(plain(n)), true)); } catch { /* a broken block */ }
  }

  const body = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, '');
  // The last heading, until a link takes it: the next links (a second « Get the recipe ») get none from it.
  let heading: string | null = null;
  const anchor = (attrs: string, inner: string): void => {
    const text = clean(plain(inner));
    const byText = !!text && RECIPE.test(text);
    const title = heading ?? (text && !generic(text) ? text : null);
    if (add(hrefOf(attrs), title, byText)) heading = null;
  };
  for (const m of body.matchAll(/<(h[1-4])\b[^>]*>([\s\S]*?)<\/\1>|<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    if (m[1]) {
      heading = clean(plain(m[2]));
      // A heading that is itself a link: the link has the heading's name.
      for (const a of m[2].matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) anchor(a[1], a[2]);
    } else anchor(m[3], m[4]);
  }
  return [...found.values()];
}

/** Each url (and name) of the ItemLists of a JSON-LD value. */
function itemUrls(x: unknown, each: (url: string, name: unknown) => void, depth = 0): void {
  if (depth > 6 || !x || typeof x !== 'object') return;
  if (Array.isArray(x)) { for (const v of x) itemUrls(v, each, depth + 1); return; }
  const o = x as Record<string, unknown>;
  if ([o['@type']].flat().includes('ItemList')) {
    for (const it of [o.itemListElement].flat()) {
      if (!it || typeof it !== 'object') continue;
      const i = it as Record<string, unknown>;
      const item = i.item && typeof i.item === 'object' ? i.item as Record<string, unknown> : null;
      const url = typeof i.url === 'string' ? i.url : typeof item?.url === 'string' ? item.url : typeof i.item === 'string' ? i.item : null;
      if (url) each(url, i.name ?? item?.name);
    }
    return;
  }
  for (const k of ['@graph', 'mainEntity', 'mainEntityOfPage', 'hasPart']) if (o[k]) itemUrls(o[k], each, depth + 1);
}
