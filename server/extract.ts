// Reading a recipe on a web page. Most recipe sites describe their recipe for search engines, in schema.org's
// Recipe vocabulary (JSON-LD in a <script type="application/ld+json">): its name, ingredients, steps, yield, times,
// photo. Some leave the ingredients and steps out of it: they are then read from the text the page shows, under its
// « Ingredients » and « Method » headings. A page with no Recipe at all (a newspaper's article, a simple blog) is read
// from its text alone (server/pagetext.ts). Pure functions, with no network: server/importer.ts fetches the page (or
// takes what the « Send to Popote » bookmarklet sent of it), test/extract.test.ts checks them.
import type { ImportedRecipe } from '../shared/api.ts';
import { isLang, type Lang } from 'descaps-common';
import { LIMITS, cleanLines, cleanSteps, isHeading } from '../shared/recipe.ts';
import { servingsOf } from '../shared/quantity.ts';
import { textRecipe } from './pagetext.ts';

/** A recipe as its page gives it. */
export type SiteRecipe = ImportedRecipe & { tags: string[] };

type Json = unknown;
type Obj = Record<string, Json>;
const isObj = (x: Json): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const list = (x: Json): Json[] => (Array.isArray(x) ? x : x == null ? [] : [x]);

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  deg: '°',
  frac12: '½',
  frac14: '¼',
  frac34: '¾',
  eacute: 'é',
  egrave: 'è',
  ecirc: 'ê',
  agrave: 'à',
  ccedil: 'ç',
  ocirc: 'ô',
  icirc: 'î',
  ucirc: 'û',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
  ndash: '–',
  mdash: '—',
};
/** A character by its number, or nothing when there is none (a page's « &#99999999; »). */
const char = (n: number): string => (n <= 0x10ffff ? String.fromCodePoint(n) : '');
/** Text from a value that may hold HTML and entities. */
export function plain(x: Json): string {
  return String(x ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|div)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&#(\d+);/g, (_, d) => char(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => char(parseInt(h, 16)))
    .replace(/&([a-z0-9]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim();
}
/** Minutes from an ISO 8601 duration (PT1H30M, P0DT45M) or a bare number (20, "20"), else null. */
export function minutes(x: Json): number | null {
  if (typeof x === 'number') return x > 0 ? Math.round(x) : null;
  const s = String(x ?? '').trim();
  if (/^\d+(\.\d+)?$/.test(s)) return minutes(Number(s));
  const m = s.match(/^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i);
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
    if (hasType(v, 'Recipe')) {
      out.push(v);
      continue;
    }
    for (const k of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item']) if (v[k]) findRecipes(v[k], out, depth + 1);
  }
  return out;
}
/**
 * A text that numbers its steps on one line (« 1. Mix. 2. Bake. »), cut before each number that follows the last: 2,
 * then 3… A sentence ends before it, else (a site that writes no period) a capital follows and there are at least three.
 * Other numbers stay where they are (« 180 °C (350 °F) », « 1 1/4 cup », « divide by 2. »).
 */
function numbered(text: string): string[] {
  if (!/^\s*1[.)]\s*[^\d\s]/.test(text)) return [text];
  const cuts = [0];
  let sure = true;
  for (let n = 2; ; n++) {
    const from = cuts[cuts.length - 1] + 2,
      after = text.slice(from);
    const strict = after.search(new RegExp(`(?<=[.!?:;)»"”…。]\\s*)(?<!\\d)${n}[.)]\\s*[^\\d\\s]`, 'u'));
    const at = strict >= 0 ? strict : after.search(new RegExp(`(?<=\\s)${n}[.)]\\s*\\p{Lu}`, 'u'));
    if (at < 0) break;
    if (strict < 0) sure = false;
    cuts.push(from + at);
  }
  return sure || cuts.length > 2 ? cuts.map((c, i) => text.slice(c, cuts[i + 1]).trim()) : [text];
}
/** The steps, from a text, a list of texts, HowToStep objects, or HowToSection objects (their name becomes a heading). */
export function steps(x: Json, depth = 0): string[] {
  if (depth > 4) return [];
  if (typeof x === 'string')
    return plain(x)
      .split(/\n+/)
      .flatMap(numbered)
      .map(s => s.replace(/^\s*\d+[.)](?:\s+|(?=\p{L}))/u, ''));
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
/** Images that stand for a missing photo or for the site: a file's name says so (« logo.png », « na.jpg », « no-image »). */
const NOT_A_PHOTO =
  /(^|[-_.])(logos?|placeholder|favicon|no[-_]?(image|photo|picture|img)|(image|photo)[-_]?(not[-_]?(available|found)|non[-_]?disponible|unavailable|missing)|(default|missing)[-_](image|photo|picture|img|recipe|thumbnail))([-_.\d]|$)|^(na|n-a|none|blank|spacer|pixel)\.\w+$|\.svg$/i;
/** Whether an address may be a recipe's photo: on the web, and not a logo or a placeholder. */
export function isPhotoUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) && !NOT_A_PHOTO.test(u.pathname.split('/').pop() || '');
  } catch {
    return false;
  }
}
/** The first usable photo of an image value: an address, an ImageObject, or a list of them. */
const image = (x: Json, base: string, depth = 0): string | null => {
  if (depth > 4) return null;
  for (const v of list(x)) {
    const u =
      typeof v === 'string'
        ? absolute(v.trim() || null, base)
        : isObj(v)
          ? image(v.url ?? v.contentUrl ?? v['@id'], base, depth + 1)
          : null;
    if (u && isPhotoUrl(u)) return u;
  }
  return null;
};
const names = (x: Json): string[] =>
  list(x)
    .map(v => plain(isObj(v) ? v.name : v))
    .filter(Boolean);
const absolute = (u: string | null, base: string): string | null => {
  if (!u) return null;
  try {
    return new URL(u, base).href;
  } catch {
    return null;
  }
};
/** The <meta property=…> or name=… content of a page. */
const meta = (html: string, prop: string): string | null => {
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const key = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1];
    if (key?.toLowerCase() === prop)
      return (
        plain(
          tag
            .match(/\bcontent\s*=\s*"([^"]*)"|\bcontent\s*=\s*'([^']*)'/i)
            ?.slice(1)
            .find(Boolean) ?? '',
        ) || null
      );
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
  [
    ...new Set(
      [...list(r.recipeCategory), ...list(r.recipeCuisine)]
        .map(x => plain(x).replace(/\s+/g, ' ').toLocaleLowerCase())
        .filter(t => t && !NOT_A_CUISINE.test(t)),
    ),
  ].slice(0, 50);

/** The headings a recipe's ingredients and steps are shown under, in the app's languages; then those that end them. */
export const INGREDIENTS = /^(?:(?:les|the|los|gli)\s+)?(?:ingr[ée]di[ea]nt|zutaten|engredyan|ингредиент|材料|食材|재료|सामग्री)/i;
export const STEPS =
  /^(?:(?:la|the)\s+)?(?:pr[ée]paration|[ée]tapes|m[ée]thode?\b|instructions?|directions?|steps|preparaci[óo]n|elaboraci[óo]n|instrucciones|pasos|modo de prepar|preparo|zubereitung|anleitung|preparazione|procedimento|(?:способ )?приготовлени|作り方|手順|做法|步骤|만드는|조리|विधि|preparasyon)/i;
export const AFTER =
  /^(?:cat[ée]gor|mots[- ]cl|tags?\b|keywords|notes?\b|comment|nutrition|valeurs?\b|partage|share|astuce|conseil|tips?\b|related|plus de|more\b|vous aimer|you may|à découvrir)/i;

/**
 * The ingredients and steps a page shows, from its text in order, one piece a line: headings with their level
 * (« ## Ingredients »), list items and paragraphs as they are. A heading under theirs names a part (« Pâte : »).
 */
export function shownRecipe(lines: string[]): { ingredients: string[]; steps: string[] } {
  const out: { ingredients: string[]; steps: string[] } = { ingredients: [], steps: [] };
  let part: keyof typeof out | null = null,
    at = 0;
  for (const line of lines) {
    const m = line.match(/^(#{1,6}) +(.*)$/);
    if (!m) {
      if (part && line.trim()) out[part].push(line);
      continue;
    }
    const level = m[1].length,
      text = m[2].replace(/\s*[:：]\s*$/, '').trim();
    // « Préparation : 15 min » is a time.
    const starts = /\d/.test(text) ? null : INGREDIENTS.test(text) ? 'ingredients' : STEPS.test(text) ? 'steps' : null;
    if (starts && !out[starts].length) {
      part = starts;
      at = level;
    } else if (!part || level <= at || AFTER.test(text)) part = null;
    else if (text) out[part].push(text + ' :');
  }
  // A heading with nothing under it names no part.
  for (const k of ['ingredients', 'steps'] as const) while (out[k].length && isHeading(out[k][out[k].length - 1])) out[k].pop();
  return out;
}
/** A page's text for shownRecipe: its headings, list items and paragraphs. */
const shownLines = (html: string): string[] =>
  [
    ...html
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<(script|style|noscript|template|svg|nav|footer)\b[\s\S]*?<\/\1>/gi, '')
      .matchAll(/<(h[1-6]|li|p)\b[^>]*>([\s\S]*?)<\/\1>/gi),
  ].map(m => (/^h/i.test(m[1]) ? '#'.repeat(Number(m[1][1])) + ' ' : '') + plain(m[2]).replace(/\s+/g, ' '));

/** What a page says besides its Recipe: its language, its site's name, its own title and image, and its text. */
interface PageAround {
  lang: Json;
  site: Json;
  title: Json;
  image: Json;
  lines: () => string[];
}

/** A recipe as its page gives it, maybe in part: without a name, ingredients or steps, which an import needs. */
function siteRecipe(r: Obj | null, pageUrl: string, page: PageAround): SiteRecipe {
  const o = r ?? {};
  const yieldText = list(o.recipeYield).map(plain).find(Boolean) || null;
  let ingredients = cleanLines(list(o.recipeIngredient ?? o.ingredients).map(plain), LIMITS.ingredients, LIMITS.line);
  let how = cleanSteps(steps(o.recipeInstructions), LIMITS.steps, LIMITS.step);
  if (r && (!ingredients.length || !how.length)) {
    const shown = shownRecipe(page.lines());
    if (!ingredients.length) ingredients = cleanLines(shown.ingredients, LIMITS.ingredients, LIMITS.line);
    if (!how.length) how = cleanSteps(shown.steps, LIMITS.steps, LIMITS.step);
  }
  const author = names(o.author)[0];
  const site =
    plain(page.site) ||
    (() => {
      try {
        return new URL(pageUrl).hostname.replace(/^www\./, '');
      } catch {
        return '';
      }
    })();
  return {
    title: (plain(o.name) || plain(page.title)).slice(0, LIMITS.title),
    summary: plain(o.description).slice(0, LIMITS.summary) || null,
    servings: servingsOf(yieldText),
    yield: yieldText ? yieldText.slice(0, LIMITS.yield) : null,
    prep: minutes(o.prepTime),
    cook: minutes(o.cookTime) ?? (minutes(o.prepTime) ? null : minutes(o.totalTime)),
    ingredients,
    steps: how,
    // The page's language (inLanguage, else <html lang>), when the app knows it: its units are read in it.
    lang: pageLang(o.inLanguage, page.lang),
    tags: tagsOf(o),
    source: [author, site].filter(Boolean).join(' · ').slice(0, LIMITS.source) || null,
    sourceUrl: pageUrl,
    // A placeholder as the recipe's own image says it has none: the page's is then the site's, not the dish's.
    photoUrl: image(list(o.image).some(Boolean) ? o.image : page.image, pageUrl),
  };
}
/** Enough of a recipe to import: a name, and ingredients or steps. */
const whole = (r: SiteRecipe): SiteRecipe | null => (r.title && (r.ingredients?.length || r.steps?.length) ? r : null);

/** A page's title without its site's name (« Muffins | Le Journal »). */
function ownTitle(title: string, site: string, pageUrl: string): string {
  const key = (x: string): string => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  let host = '';
  try {
    host = new URL(pageUrl).hostname.replace(/^www\./, '');
  } catch {
    /* no address: the site's name alone */
  }
  const names = new Set([site, host, host.replace(/\.[^.]+$/, '')].map(key).filter(Boolean));
  const parts = title.split(/(\s+[|·•–—-]\s+)/);
  if (parts.length > 2 && names.has(key(parts[parts.length - 1]))) parts.splice(-2);
  if (parts.length > 2 && names.has(key(parts[0]))) parts.splice(0, 2);
  return parts.join('').trim();
}
/** The recipe of a page without a Recipe, read from its text alone; null when that is not clearly one. */
function readText(html: string, pageUrl: string, page: PageAround): SiteRecipe | null {
  const t = textRecipe(html);
  if (!t) return null;
  const title = plain(page.title) || plain(html.match(/<title\b[^>]{0,200}>([^<]{1,1000})/i)?.[1]);
  const name = t.title || ownTitle(title, plain(page.site), pageUrl);
  const r = {
    name,
    recipeYield: t.yield,
    prepTime: t.prep,
    cookTime: t.cook,
    recipeIngredient: t.ingredients,
    recipeInstructions: t.steps,
  };
  return {
    // Its lines are those just read: the page is not gone through again.
    ...siteRecipe(r, pageUrl, { ...page, lines: () => [] }),
    fromText: true,
    ...(t.several ? { several: true } : {}),
  };
}

/** What a page says of its recipe, maybe only its photo: enough to compare with, not to import. */
export function pageRecipe(html: string, pageUrl: string): SiteRecipe & { described: boolean } {
  const found: Obj[] = [];
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      findRecipes(JSON.parse(m[1].trim().replace(/^<!--|-->$/g, '')), found);
    } catch {
      /* a broken block: try the others */
    }
  }
  const r = found[0] ?? null;
  const page: PageAround = {
    lang: html.match(/<html[^>]*\slang=["']?([a-zA-Z-]+)/i)?.[1],
    site: meta(html, 'og:site_name'),
    title: meta(html, 'og:title'),
    image: meta(html, 'og:image'),
    lines: () => shownLines(html),
  };
  // A Recipe always comes first, even one that lacks something: the text alone is read only without any.
  const text = r ? null : readText(html, pageUrl, page);
  return { ...(text ?? siteRecipe(r, pageUrl, page)), described: !!r || !!text };
}
/** The recipe of a page, described or read from its text, or null when it has none. Its tags are the site's own, still to be matched. */
export function recipeFromHtml(html: string, pageUrl: string): SiteRecipe | null {
  const r = pageRecipe(html, pageUrl);
  if (!r.described) return null;
  const { described: _, ...recipe } = r;
  return whole(recipe);
}

/**
 * The recipe the « Send to Popote » bookmarklet read on a page in the person's browser (shared/bookmarklet.ts): the
 * page's own Recipe, and its text when that has no ingredients or steps. Untrusted: read as a page is, as text.
 */
export function sentRecipe(raw: string, pageUrl: string): SiteRecipe | null {
  let x: Json;
  try {
    x = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObj(x) || !isObj(x.ld)) return null;
  const { text } = x;
  return siteRecipe(x.ld, pageUrl, {
    lang: x.lang,
    site: x.site,
    title: x.title,
    image: x.image,
    lines: () => list(text).filter((l): l is string => typeof l === 'string'),
  });
}

function pageLang(declared: Json, page: Json): Lang | null {
  const code = (plain(declared) || plain(page)).slice(0, 2).toLowerCase();
  return isLang(code) ? code : null;
}
