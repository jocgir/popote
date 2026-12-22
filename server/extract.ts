// Reading a recipe on a web page. Most recipe sites describe their recipe for search engines, in schema.org's
// Recipe vocabulary (JSON-LD in a <script type="application/ld+json">): its name, ingredients, steps, yield, times,
// photo. Pure functions, with no network: server/importer.ts fetches the page, test/extract.test.ts checks them.
import type { ImportedRecipe } from '../shared/api.ts';
import { isLang, type Lang } from 'descaps-common';
import { LIMITS, cleanLines, cleanSteps } from '../shared/recipe.ts';
import { servingsOf } from '../shared/quantity.ts';

/** A recipe as its page gives it. */
export type SiteRecipe = ImportedRecipe & { tags: string[] };

type Json = unknown;
type Obj = Record<string, Json>;
const isObj = (x: Json): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const list = (x: Json): Json[] => (Array.isArray(x) ? x : x == null ? [] : [x]);

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', deg: '°', frac12: '½', frac14: '¼', frac34: '¾', eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', ccedil: 'ç', ocirc: 'ô', icirc: 'î', ucirc: 'û', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', ndash: '–', mdash: '—' };
/** Text from a value that may hold HTML and entities. */
export function plain(x: Json): string {
  return String(x ?? '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|li|div)>/gi, '\n').replace(/<[^>]*>/g, '')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&([a-z0-9]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').trim();
}
/** Minutes from an ISO 8601 duration (PT1H30M, P0DT45M) or a bare number, else null. */
export function minutes(x: Json): number | null {
  if (typeof x === 'number') return x > 0 ? Math.round(x) : null;
  const m = String(x ?? '').trim().match(/^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i);
  if (!m) return null;
  const n = Math.round(Number(m[1] || 0) * 1440 + Number(m[2] || 0) * 60 + Number(m[3] || 0) + Number(m[4] || 0) / 60);
  return n > 0 ? n : null;
}
const hasType = (o: Obj, type: string): boolean => list(o['@type']).some(t => String(t).toLowerCase() === type.toLowerCase());

/** Every Recipe object in a JSON-LD value: at the top, in arrays, in @graph, or as mainEntity. */
export function findRecipes(x: Json, out: Obj[] = [], depth = 0): Obj[] {
  if (depth > 6) return out;
  for (const v of list(x)) {
    if (!isObj(v)) continue;
    if (hasType(v, 'Recipe')) { out.push(v); continue; }
    for (const k of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item']) if (v[k]) findRecipes(v[k], out, depth + 1);
  }
  return out;
}
/** The steps, from a text, a list of texts, HowToStep objects, or HowToSection objects (their name becomes a heading). */
export function steps(x: Json, depth = 0): string[] {
  if (depth > 4) return [];
  if (typeof x === 'string') return plain(x).split(/\n+/).map(s => s.replace(/^\s*\d+[.)]\s+/, ''));
  const out: string[] = [];
  for (const v of list(x)) {
    if (typeof v === 'string') out.push(...steps(v, depth + 1));
    else if (isObj(v) && (hasType(v, 'HowToSection') || (v.itemListElement && !v.text))) {
      const name = plain(v.name).replace(/\s*[:：]\s*$/, '');
      if (name) out.push(name + ':');
      out.push(...steps(v.itemListElement, depth + 1));
    } else if (isObj(v)) out.push(...steps(v.text ?? v.name ?? v.description ?? '', depth + 1));
  }
  return out.filter(Boolean);
}
const image = (x: Json): string | null => {
  for (const v of list(x)) {
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (isObj(v)) { const u = image(v.url ?? v.contentUrl ?? v['@id']); if (u) return u; }
  }
  return null;
};
const names = (x: Json): string[] => list(x).map(v => plain(isObj(v) ? v.name : v)).filter(Boolean);
const absolute = (u: string | null, base: string): string | null => { if (!u) return null; try { return new URL(u, base).href; } catch { return null; } };
/** The <meta property=…> or name=… content of a page. */
const meta = (html: string, prop: string): string | null => {
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const key = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1];
    if (key?.toLowerCase() === prop) return plain(tag.match(/\bcontent\s*=\s*"([^"]*)"|\bcontent\s*=\s*'([^']*)'/i)?.slice(1).find(Boolean) ?? '') || null;
  }
  return null;
};

/**
 * What a site files its recipe under: its category (recipeCategory: « Dessert », « appetizers ») and its cuisine
 * (recipeCuisine: « Italian »), never its keywords, which sites fill with search phrases (« best cranberry brie dip
 * recipe »). Some sites list in recipeCuisine one « … Cuisine » per ingredient or tool (« Kosher Salt Cuisine »,
 * « Skillet Cuisine »): those are not cuisines, and are left out. Sites also put holidays, occasions and diets there:
 * the import keeps only those that name an existing category (importedTags in server/tags.ts), so none is cut here.
 */
const NOT_A_CUISINE = /\scuisine\s*$/i;
const tagsOf = (r: Obj): string[] =>
  [...new Set([...list(r.recipeCategory), ...list(r.recipeCuisine)].map(x => plain(x).replace(/\s+/g, ' ').toLocaleLowerCase())
    .filter(t => t && !NOT_A_CUISINE.test(t)))].slice(0, 50);

/** The recipe of a page, or null when the page describes none. Its tags are the site's own, still to be matched. */
export function recipeFromHtml(html: string, pageUrl: string): SiteRecipe | null {
  const found: Obj[] = [];
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { findRecipes(JSON.parse(m[1].trim().replace(/^<!--|-->$/g, '')), found); } catch { /* a broken block: try the others */ }
  }
  const r = found[0];
  if (!r) return null;
  const yieldText = list(r.recipeYield).map(plain).find(Boolean) || null;
  const ingredients = cleanLines(list(r.recipeIngredient ?? r.ingredients).map(plain), LIMITS.ingredients, LIMITS.line);
  const how = cleanSteps(steps(r.recipeInstructions), LIMITS.steps, LIMITS.step);
  const title = plain(r.name) || meta(html, 'og:title');
  if (!title || (!ingredients.length && !how.length)) return null;
  const author = names(r.author)[0];
  const site = meta(html, 'og:site_name') || (() => { try { return new URL(pageUrl).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  return {
    title: title.slice(0, LIMITS.title),
    summary: plain(r.description).slice(0, LIMITS.summary) || null,
    servings: servingsOf(yieldText),
    yield: yieldText ? yieldText.slice(0, LIMITS.yield) : null,
    prep: minutes(r.prepTime),
    cook: minutes(r.cookTime) ?? (minutes(r.prepTime) ? null : minutes(r.totalTime)),
    ingredients, steps: how,
    // The page's language (inLanguage, else <html lang>), when the app knows it: its units are read in it.
    lang: pageLang(r.inLanguage, html),
    tags: tagsOf(r),
    source: [author, site].filter(Boolean).join(' · ').slice(0, LIMITS.source) || null,
    sourceUrl: pageUrl,
    photoUrl: absolute(image(r.image) || meta(html, 'og:image'), pageUrl)
  };
}

function pageLang(declared: Json, html: string): Lang | null {
  const code = (plain(declared) || html.match(/<html[^>]*\slang=["']?([a-zA-Z-]+)/i)?.[1] || '').slice(0, 2).toLowerCase();
  return isLang(code) ? code : null;
}
