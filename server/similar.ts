// Whether a recipe read on a website is one already written down without its source: by its title, then its
// ingredients, with plain rules (no AI, no translation). It is only ever proposed, and a match missed costs less than a
// wrong one: a title in common is not enough, nor are the same ingredients in other quantities (two banana breads).
// Pure functions, with no database: server/importer.ts gives them the recipes, test/similar.test.ts measures them.
import type { Lang } from 'descaps-common';
import { isAlternative, isHeading } from '../shared/recipe.ts';
import { isMeasure, parseIngredient, sameAmount, withUnit, type Ingredient, type Measure } from '../shared/units.ts';
import { singulars, words } from '../shared/tags.ts';

/** Words that say nothing of a dish or an ingredient, in the languages written with spaces. */
const SMALL = new Set(
  (
    'a à au aux avec d de del des di do du e el en et gout i l la las le les los mit o of or ou oder para per pour s sans ' +
    'taste the to un una und une with y and for in da dos das com con recette recettes recipe recipes receta rezept ricetta receita'
  ).split(' '),
);
/** A text's words that count, each once. */
const key = (s: string): string[] => [...new Set(words(s).filter(w => !SMALL.has(w) && !/^\d+$/.test(w)))];
/** Feminines that do more than add an e (« molle », « fraîche »), without accents, and their masculine. */
const MASCULINE: Record<string, string> = {
  molle: 'mou',
  fraiche: 'frais',
  seche: 'sec',
  douce: 'doux',
  blanche: 'blanc',
  epaisse: 'epais',
  entiere: 'entier',
};
/** What a word may be, its number and gender aside: « hachées » → hachées, hachée, haché. */
const forms = (w: string): string[] =>
  singulars(w).flatMap(s => (MASCULINE[s] ? [s, MASCULINE[s]] : s.length > 3 && s.endsWith('e') ? [s, s.slice(0, -1)] : [s]));
const sameWord = (a: string, b: string): boolean => {
  const x = forms(b);
  return forms(a).some(f => x.includes(f));
};
/** How many words of a are in b too, whatever their number and gender. */
const shared = (a: string[], b: string[]): number => a.filter(w => b.some(x => sameWord(w, x))).length;
const sameKey = (a: string[], b: string[]): boolean => a.length > 0 && a.length === b.length && shared(a, b) === a.length;
/** The shorter one's words are all in the other: « beurre », « beurre ramolli ». */
const within = (a: string[], b: string[]): boolean => {
  const [few, many] = a.length <= b.length ? [a, b] : [b, a];
  return few.length > 0 && shared(few, many) === few.length;
};

/** The same title, whatever its word order, small words, accents and plurals: all a bulk import's list can tell. */
export const sameTitle = (a: string, b: string): boolean => sameKey(key(a), key(b));
/** Titles that may name the same dish: at least half of their words in common, or one within the other. */
export function closeTitle(a: string, b: string): boolean {
  const x = key(a),
    y = key(b);
  return within(x, y) || (x.length > 0 && 4 * shared(x, y) >= x.length + y.length);
}

/** An ingredient as compared: its name's words, and its amount in each measure it is given in. */
interface Item {
  name: string[];
  amounts: Measure[];
}
function item(x: Ingredient, lang: Lang): Item | null {
  if (typeof x === 'string' && (!x.trim() || isHeading(x) || isAlternative(x))) return null;
  const amounts: Measure[] = [];
  let m: Measure | null;
  if (isMeasure(x)) {
    m = withUnit(x, lang);
    if (m.q !== undefined) amounts.push(m);
    // Saved before a second measure was read (« ou 1/2 tasse farine »), or with its can's size.
    if (m.u) m = parseIngredient('1 ml ' + m.t, lang, amounts) ?? m;
  } else {
    m = parseIngredient(x, lang, amounts);
    if (m) amounts.push(m);
  }
  const text = m?.t ?? String(x);
  // « beurre, ramolli », « tomates (796 ml) »: the name comes first.
  const name = key(text.replace(/\([^)]*\)/g, ' ').split(/[,;]/)[0]);
  return name.length ? { name, amounts } : null;
}
const items = (list: Ingredient[], lang: Lang): Item[] => list.map(x => item(x, lang)).filter(x => x !== null);

/** The same quantity in one of their measures; another one; or null when no measure of theirs compares (14 oz, 1 can). */
function agree(a: Item, b: Item): boolean | null {
  const said = a.amounts.flatMap(x => b.amounts.map(y => sameAmount(x, y)));
  return said.includes(true) ? true : said.includes(false) ? false : null;
}

/**
 * How alike two lists of ingredients are, from 0 (not the same recipe) to 1. The same recipe has:
 * - at least 80% of their ingredients in common, by name;
 * - at least 3 of these, and half of them, in the same quantity;
 * - at most one other quantity for three that are the same.
 * A quantity that cannot be compared counts neither way. A name with more words (« beurre ramolli ») is the same
 * ingredient only with the same quantity, or when one of them says none (« sel », « 1 pincée de sel fin »).
 */
export function likeness(a: { ingredients: Ingredient[]; lang: Lang }, b: { ingredients: Ingredient[]; lang: Lang }): number {
  const x = items(a.ingredients, a.lang),
    y = items(b.ingredients, b.lang),
    total = x.length + y.length;
  let same = 0,
    other = 0,
    unknown = 0;
  // Each is paired once, the surest pairs first: butter may come twice, in the cake and in its icing.
  const pair = (ok: (i: Item, j: Item) => boolean): number => {
    let n = 0;
    for (let i = x.length - 1; i >= 0; i--) {
      const j = y.findIndex(k => ok(x[i], k));
      if (j >= 0) {
        x.splice(i, 1);
        y.splice(j, 1);
        n++;
      }
    }
    return n;
  };
  same += pair((i, j) => sameKey(i.name, j.name) && agree(i, j) === true);
  same += pair((i, j) => within(i.name, j.name) && agree(i, j) === true);
  unknown += pair((i, j) => sameKey(i.name, j.name) && agree(i, j) === null);
  unknown += pair((i, j) => within(i.name, j.name) && (!i.amounts.length || !j.amounts.length));
  other += pair((i, j) => sameKey(i.name, j.name));
  const pairs = same + other + unknown;
  if (same < 3 || 2 * pairs < 0.8 * total || 2 * same < pairs || same < 3 * other) return 0;
  return (2 * (same + unknown / 2)) / total;
}
