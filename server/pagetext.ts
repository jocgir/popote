// Reading a recipe from a page's text alone, when the page describes none (no schema.org Recipe): a newspaper's
// article, a simple blog. Plain rules: an « Ingredients » heading with its list, then a « Method » heading with its
// steps; both, or nothing is read. Pages are untrusted: they are gone through once, forward, within set bounds, and
// only text comes out. Pure functions, with no network; server/extract.ts uses them, test/pagetext.test.ts checks them.
import { headingText, isHeading, isStepLabel } from '../shared/recipe.ts';
import { AFTER, INGREDIENTS, STEPS, plain } from './extract.ts';

/** What a page's text gives of its recipe (the first one, when `several`). */
export interface TextRecipe {
  /** The heading just above it, if any. */
  title: string | null;
  yield: string | null;
  prep: number | null;
  cook: number | null;
  ingredients: string[];
  steps: string[];
  several: boolean;
}

/** A piece of a page's text, in order. */
interface Block {
  /** A heading's level: 1 to 6, 7 for a line all in bold that acts as one; 0 for anything else. */
  level: number;
  text: string;
  /** In a list, an ordered one or not. */
  item: 'ol' | 'ul' | null;
  /** All of it is a link. */
  link: boolean;
}

/** At most these many pieces are read, each cut to this length. */
const MAX_BLOCKS = 20_000;
const MAX_TEXT = 4_000;

/** Elements whose content is code or not shown: passed over whole, up to their end tag. */
const RAW = new Set(['script', 'style', 'noscript', 'template', 'svg', 'textarea', 'title', 'iframe', 'select']);
/** Elements beside the text: menus, captions, related articles, forms' buttons. */
const ASIDE = new Set(['nav', 'footer', 'aside', 'figure', 'figcaption', 'button', 'dialog']);
/** Elements that start a new line. */
const BLOCK = new Set(
  'address article blockquote body dd details div dl dt fieldset form header hr legend main p pre section summary table tr'.split(' '),
);
/** Words of a class or id that name what stands beside the text: galleries, captions, credits, ads, comments, other articles. */
const BESIDE = new Set(
  (
    'gallery galerie carousel slideshow slider diaporama caption legende credit credits ad ads advert advertisement adsense publicite ' +
    'sponsor sponsored promo related comment comments commentaires commentlist newsletter infolettre share sharing social breadcrumb breadcrumbs sidebar'
  ).split(' '),
);
/** Words that make such a class say something else of its element (« has-sidebar », « no-comments »). */
const NOT_BESIDE = new Set(['has', 'with', 'without', 'no', 'open', 'closed', 'layout', 'free']);
/** Elements without content, so without an end tag. */
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
/** Elements never left out by their class: they may hold the whole page. */
const WHOLE = new Set(['html', 'body', 'main', 'article']);

function beside(name: string, attrs: string): boolean {
  if (ASIDE.has(name)) return true;
  if (WHOLE.has(name) || VOID.has(name)) return false;
  for (const m of attrs.matchAll(/\b(?:class|id)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi))
    for (const token of (m[1] ?? m[2]).split(/\s+/)) {
      const words = token
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .toLowerCase()
        .split(/[^a-z]+/);
      if (words.some(w => BESIDE.has(w)) && !words.some(w => NOT_BESIDE.has(w))) return true;
    }
  return false;
}

/** A page's text, piece by piece, without what stands beside it. Each character is looked at a set number of times. */
function blocks(html: string): Block[] {
  const out: Block[] = [];
  const lists: ('ol' | 'ul')[] = [];
  let text = '',
    bold = '',
    linked = '',
    level = 0,
    item = false,
    inBold = false,
    broken = false,
    inLink = false;
  /** The element left out, and how many of its name are open within it. */
  let skip: { name: string; depth: number } | null = null;
  const size = (s: string): number => s.replace(/&nbsp;|<br>|\s/g, '').length;
  const flush = (): void => {
    const n = size(text);
    if (n) {
      const t = plain(text);
      // A line all in bold, or that says only « Ingredients: », is a heading in all but its tag.
      const short = !item && !t.includes('\n') && t.length <= 100;
      const asHeading =
        short && ((size(bold) >= n && !/[.!?]$/.test(t)) || (/^\p{L}+\s*[:：]?$/u.test(t) && (INGREDIENTS.test(t) || STEPS.test(t))));
      if (t)
        out.push({
          level: level || (asHeading ? 7 : 0),
          text: level ? t.replace(/\s+/g, ' ') : t,
          item: item && !level ? (lists[lists.length - 1] ?? 'ul') : null,
          link: size(linked) >= n,
        });
    }
    text = bold = linked = '';
    inBold = broken = false;
  };
  const add = (s: string): void => {
    if (skip || text.length >= MAX_TEXT) return;
    const t = s.slice(0, MAX_TEXT);
    text += t;
    if (inBold) bold += t;
    if (inLink) linked += t;
  };
  let at = 0;
  while (at < html.length && out.length < MAX_BLOCKS) {
    const lt = html.indexOf('<', at);
    if (lt < 0) break;
    if (lt > at) add(html.slice(at, lt).replace(/\s+/g, ' '));
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      if (end < 0) break;
      at = end + 3;
      continue;
    }
    if (!/[a-z/!?]/i.test(html[lt + 1] ?? '')) {
      add('&lt;');
      at = lt + 1;
      continue;
    }
    const gt = html.indexOf('>', lt);
    if (gt < 0) break;
    const tag = html.slice(lt + 1, Math.min(gt, lt + 2000));
    at = gt + 1;
    const m = tag.match(/^(\/?)([a-z][a-z0-9]*)/i);
    if (!m) continue;
    const close = !!m[1],
      name = m[2].toLowerCase();
    if (!close && RAW.has(name)) {
      const end = new RegExp(`</${name}`, 'gi');
      end.lastIndex = at;
      const e = end.exec(html);
      if (!e) break;
      at = e.index;
      continue;
    }
    const heading = /^h[1-6]$/.test(name),
      starts = heading || BLOCK.has(name) || name === 'ul' || name === 'ol' || name === 'li';
    if (skip) {
      // A paragraph's end tag may be left out: the next block ends it.
      const next = skip.name === 'p' && starts && !(close && name === 'p');
      if (!next) {
        if (name === skip.name) skip.depth += close ? -1 : 1;
        if (skip.depth <= 0) skip = null;
        continue;
      }
      skip = null;
    }
    if (!close && !tag.endsWith('/') && beside(name, tag)) {
      if (starts && !item) flush();
      skip = { name, depth: 1 };
    } else if (heading) {
      flush();
      level = close ? 0 : Number(name[1]);
    } else if (name === 'ul' || name === 'ol') {
      flush();
      level = 0;
      if (close) lists.pop();
      else if (lists.length < 50) lists.push(name);
      item = close && lists.length > 0;
    } else if (name === 'li') {
      flush();
      level = 0;
      item = !close;
    } else if (name === 'br') {
      // « <b>Ingredients</b><br>2 eggs<br>… »: the line in bold stands alone.
      if (!broken && !level && !item && size(text) && size(bold) >= size(text)) flush();
      else {
        add('<br>');
        broken = true;
      }
    } else if (BLOCK.has(name)) {
      if (item) add(' ');
      else if (!level) flush();
    } else if (name === 'td' || name === 'th') add(' ');
    else if (name === 'b' || name === 'strong') inBold = !close;
    else if (name === 'a') inLink = !close;
  }
  flush();
  return out;
}

const NUMBER = '(\\d{1,4}(?:[.,]\\d+)?)';
const HOURS = 'h(?:eures?|ours?|rs?)?(?![\\p{L}])\\.?';
const MINUTES = 'min(?:utes?|s)?(?![\\p{L}])\\.?';
/** « 30 minutes », « 1 h 15 », « 18 à 22 min » (the longer), « 2 hours ». */
const DURATION = `(?:${NUMBER}\\s*${HOURS}(?:\\s*(?:et|and)?\\s*(\\d{1,2})(?:\\s*${MINUTES})?)?|${NUMBER}(?:\\s*(?:-|–|à|to)\\s*${NUMBER})?\\s*${MINUTES})`;
const hasDuration = (t: string): boolean => new RegExp(DURATION, 'iu').test(t);
/** The time a text gives after a label, in minutes. */
function timeOf(text: string, label: string): number | null {
  const m = text.match(new RegExp(`(?<![\\p{L}])(?:${label})\\s*[:：]?\\s*${DURATION}`, 'iu'));
  if (!m) return null;
  const n = (s: string | undefined): number => Number((s ?? '0').replace(',', '.'));
  return Math.round(m[1] ? n(m[1]) * 60 + n(m[2]) : n(m[4] ?? m[3])) || null;
}
const PREP = '(?:temps\\s+de\\s+)?pr[ée]paration(?:\\s+time)?|prep(?:\\s+time)?|active\\s+time';
const COOK = '(?:temps\\s+de\\s+)?cuisson|(?:cook(?:ing)?|bak(?:e|ing))(?:\\s+time)?';
const TOTAL = 'temps\\s+total|total(?:\\s+time)?';

const PEOPLE = 'portions?|personnes?|convives|servings?|people|persons?';
/** How much it makes, as written: « Rendement : 6 muffins », « 4 portions », « Serves 4 », « Portions : 8 ». */
function yieldOf(text: string): string | null {
  const labelled = (label: string): string | null => {
    const m = text.match(new RegExp(`(?<![\\p{L}])(?:${label})\\s*[:：]?\\s*((?:environ|about|approx\\.?)?\\s*\\d[^\\n|•]{0,59})`, 'iu'));
    // On one line with the times: what comes before them.
    const v = m?.[1].split(new RegExp(`\\s*[/,;–-]?\\s*(?:${PREP}|${COOK}|${TOTAL})`, 'iu'))[0].trim();
    return v && !new RegExp(`^${DURATION}`, 'iu').test(v) ? v : null;
  };
  return (
    labelled('rendement|quantit[ée]|donne|yields?|makes') ??
    text.match(new RegExp(`(?<![\\d.,/])\\d{1,3}(?:\\s*(?:-|–|à|to)\\s*\\d{1,3})?\\s+(?:${PEOPLE})(?![\\p{L}])`, 'iu'))?.[0] ??
    labelled(`serves|(?:nombre\\s+de\\s+)?(?:${PEOPLE})`)
  );
}

/** Headings that end a recipe's part, besides those that end one described by its page. */
const ENDS =
  /^(?:[ée]quipement|mat[ée]riel|ustensiles|equipment|info|[àa] lire|lire aussi|voir aussi|[àa] voir|read\b|see also|autres?\b|other\b|suggestions?|[àa] propos|about\b|abonne|subscribe|newsletter|infolettre|laisse|leave\b|variantes?|variations?|conservation|storage)/i;
/** A line beside the recipe: an advertisement, a photo's credit, a link to another article. */
const NOISE =
  /^(?:publicit[ée]|advertisement|annonce|sponsored)\s*$|^(?:photos?|cr[ée]dits?|images?)\s*(?:[:：©]|(?:par|by)\b)|^©|^(?:[àa] lire|[àa] voir|lire aussi|voir aussi|read (?:also|more|next)|see also|related)(?![\p{L}])/iu;
/** « PHOTO JEANNE EXEMPLE, LE JOURNAL », in capitals. */
const CREDIT = /^PHOTOS?\s+\p{Lu}{2}/u;
const noise = (t: string): boolean => NOISE.test(t) || CREDIT.test(t) || !/[\p{L}\d]/u.test(t);
/** A remark under the steps (« Note : … »): they are over. */
const REMARK = /^(?:notes?|remarques?|astuces?|conseils?|tips?|nb|n\.\s?b\.)\s*[:：]/i;
/** A line that says how much: « 250 ml de lait », « ½ oignon », « une pincée de sel ». */
const AMOUNT =
  /^(?:environ|about|~)?\s*[\d½⅓⅔¼¾⅛⅜⅝⅞]|^(?:une?|deux|trois|quatre|cinq|six|an?|one|two|three|four|five|half|quelques|some)\s|\d\s*(?:g|kg|ml|cl|dl|l|oz|lb|tasses?|cups?)(?![\p{L}])/iu;
const NUMBERED = /^\s*\d{1,2}\s*[.)](?!\d)/;

type Part = 'ingredients' | 'steps';
const partOf = (text: string): Part | null => {
  const t = headingText(text);
  if (INGREDIENTS.test(t)) return 'ingredients';
  // « Préparation : 15 min », « Preparation time » are times.
  return STEPS.test(t) && !hasDuration(t) && !/[:：]\s*\d|\btime\b/i.test(t) ? 'steps' : null;
};
/** The part a heading names: « Ingrédients pour la sauce au caramel » → « Sauce au caramel : »; null for the whole. */
function sectionOf(text: string): string | null {
  const m = headingText(text).match(
    /^\P{L}*(?:(?:les?|la|the)\s+)?\p{L}+\s*(?:[:：–-]|(?:pour|for|para|per|für|de|du|des|of)(?![\p{L}])|d['’])\s*(?:(?:les?|la|the|los|las|el|il|lo|gli|den|die|das)\s+|l['’]\s*)?(.+)$/iu,
  );
  const name = m?.[1].trim();
  // « Ingrédients pour 4 personnes » is a yield; « Modo de preparo », « Ingrédients de la recette » name no part.
  return name && !/^(?:\d|recettes?\b|recipes?\b)/i.test(name) && !STEPS.test(name) && !INGREDIENTS.test(name)
    ? name[0].toLocaleUpperCase() + name.slice(1) + ' :'
    : null;
}

/** The recipe a page's text holds, or null when it is not clearly one. */
export function textRecipe(html: string): TextRecipe | null {
  const all = blocks(html);
  /** What follows a heading, up to the next one, a few pieces at most. */
  const under = (i: number): Block[] => {
    const out: Block[] = [];
    for (let k = i + 1; k < all.length && !all[k].level && out.length < 12; k++) out.push(all[k]);
    return out;
  };
  const amounts = (bs: Block[]): number => bs.filter(b => b.item && AMOUNT.test(b.text)).length;

  let part: Part | null = null,
    taking = false,
    level = 0,
    from = 0,
    end = all.length;
  let ingredients: Block[] = [],
    steps: Block[] = [];
  const isLine = (b: Block): boolean => !b.level && !isHeading(b.text);
  const lines = (bs: Block[]): Block[] => bs.filter(isLine);
  const section = (text: string | null): Block[] => (text ? [{ level: 7, text, item: null, link: false }] : []);
  for (const [i, b] of all.entries()) {
    if (!b.level) {
      if (!taking || noise(b.text)) continue;
      if (part === 'ingredients') {
        // A list; or lines that each say how much, without one.
        if (b.item) ingredients.push(b);
        else
          for (const text of b.text.split('\n'))
            if (text.length <= 200 && (AMOUNT.test(text) || (isHeading(text) && text.length <= 60)))
              ingredients.push({ ...b, text, link: false });
      } else if (REMARK.test(b.text)) taking = false;
      else if (!b.link) steps.push(b);
      continue;
    }
    const starts = partOf(b.text);
    if (starts === 'ingredients') {
      if (steps.some(isLine)) {
        end = i;
        break;
      }
      // The first heading with something under it is the recipe's.
      if (!ingredients.some(isLine)) {
        ingredients = [];
        from = i;
        level = b.level;
      }
      steps = [];
      part = starts;
      taking = true;
      ingredients.push(...section(sectionOf(b.text)));
    } else if (starts === 'steps' && part) {
      if (part === 'ingredients') {
        if (!isIngredients(lines(ingredients))) {
          part = null;
          taking = false;
          ingredients = [];
          continue;
        }
        level = b.level;
      }
      part = starts;
      taking = true;
      steps.push(...section(sectionOf(b.text)));
    } else if (part && !isStepLabel(b.text)) {
      const over = AFTER.test(b.text) || ENDS.test(b.text),
        next = under(i);
      // A heading of the same level names a part only when what follows says so.
      const more = part === 'ingredients' ? amounts(next) >= 1 : next.some(x => x.item === 'ol' || NUMBERED.test(x.text));
      if (!over && (b.level > level || (b.level === level && more))) {
        taking = true;
        (part === 'ingredients' ? ingredients : steps).push(...section(headingText(b.text) + ' :'));
      } else if (part === 'steps' && steps.some(isLine)) {
        end = i;
        break;
      } else {
        taking = false;
        // A heading above them opens something else: these ingredients have no method.
        if (b.level < level) {
          part = null;
          ingredients = [];
          steps = [];
        }
      }
    }
  }
  const how = stepsOf(steps);
  if (!how.some(s => !isHeading(s)) || !isIngredients(lines(ingredients))) return null;

  const { title, at } = titleAbove(all, from);
  // What stands between its name and its ingredients: times and yield.
  const about = all
    .slice(Math.max(at, from - 30), from + 1)
    .map(b => b.text.slice(0, 500))
    .join('\n');
  const prep = timeOf(about, PREP);
  return {
    title,
    yield: yieldOf(about),
    prep,
    cook: timeOf(about, COOK) ?? (prep ? null : timeOf(about, TOTAL)),
    ingredients: named(ingredients.map(b => b.text)),
    steps: how,
    several: all.slice(end).some((b, k) => b.level > 0 && partOf(b.text) === 'ingredients' && amounts(under(end + k)) >= 2),
  };
}

/** Whether these lines are a recipe's ingredients: two at least, a third of them saying how much, not a list of links. */
const isIngredients = (ls: Block[]): boolean =>
  ls.length >= 2 &&
  ls.filter(b => AMOUNT.test(b.text)).length * 3 >= ls.length &&
  !(ls.every(b => b.link) && !ls.every(b => AMOUNT.test(b.text)));

/** Lines without the headings that have nothing under them. */
const named = (ls: string[]): string[] => ls.filter((l, i) => !isHeading(l) || (i + 1 < ls.length && !isHeading(ls[i + 1])));

/** The steps among what stands under the method's heading: its numbered ones, else its lists, else its paragraphs. */
function stepsOf(bs: Block[]): string[] {
  const isNumbered = (b: Block): boolean => !b.level && (b.item === 'ol' || NUMBERED.test(b.text));
  const inList = bs.filter(b => b.item && !b.level);
  let kept = bs;
  if (inList.filter(isNumbered).length >= 2) kept = bs.filter(b => b.level || (b.item && isNumbered(b)));
  else if (inList.length >= 2) kept = bs.filter(b => b.level || b.item);
  else if (bs.filter(isNumbered).length >= 2) kept = bs.slice(0, bs.lastIndexOf(bs.filter(isNumbered).at(-1)!) + 1);
  return named(
    kept.flatMap(b =>
      // An item is one step, whatever its lines.
      (b.item ? [b.text.replace(/\s+/g, ' ')] : b.text.split('\n'))
        .map(t => t.replace(/^(?:[ée]tape|step)\s*\d{1,2}\s*[:.)–-]\s*/i, '').trim())
        .filter(t => t && !isStepLabel(t) && !noise(t)),
    ),
  );
}

/** The heading just above a recipe's ingredients: a larger one with little text between, or one right above them. */
function titleAbove(all: Block[], from: number): { title: string | null; at: number } {
  let prose = 0;
  for (let i = from - 1; i >= 0 && i >= from - 40 && prose <= 2; i--) {
    const { level, text } = all[i];
    if (!level) {
      if (text.length > 120) prose++;
      continue;
    }
    if (level > all[from].level || (level === all[from].level && prose)) continue;
    if (partOf(text) || hasDuration(text) || AFTER.test(text) || ENDS.test(text) || yieldOf(text) || noise(text)) continue;
    // « Recette : Muffins aux dattes »; « La recette » alone names nothing.
    const title = headingText(text)
      .replace(/^(?:(?:la|the)\s+)?(?:recettes?|recipes?)\s*(?:[:：–-]\s*|$)/i, '')
      .trim();
    if (title) return { title, at: i };
  }
  return { title: null, at: 0 };
}
