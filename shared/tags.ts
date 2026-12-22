// Choosing a recipe's categories in the editor (src/ui/tagpicker.ts): which existing categories match what is typed,
// by their label in the page's language or as written, accents and case aside, and when « Create » is offered. And, for
// a recipe read on a website (server/importer.ts), which existing categories the site's own ones name.
import { LIMITS } from './recipe.ts';

/** A suggestion: an existing category (its tag), or creating one from the text typed. */
export type TagOption = { tag: string } | { create: string };

/** Text for matching: no accents, lowercase, spaces tidied (« Crème brûlée » → « creme brulee »). */
export const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Suggestions for what is typed, `chosen` aside: the categories whose label or tag contains it (those starting with it
 * first, then the most used), at most `max`; then « Create » when no category is exactly that. With nothing typed, the
 * most used ones.
 */
export function suggest(
  query: string,
  chosen: string[],
  tags: Record<string, number>,
  label: (t: string) => string,
  cmp: (a: string, b: string) => number = (a, b) => a.localeCompare(b),
  max = 8,
): TagOption[] {
  const q = fold(query),
    taken = new Set(chosen);
  const rank = (t: string): number => {
    if (!q) return 1;
    const names = [fold(label(t)), fold(t)];
    if (names.some(n => n === q)) return 0;
    if (names.some(n => n.startsWith(q))) return 1;
    if (names.some(n => n.split(/[ '’-]/).some(w => w.startsWith(q)))) return 2;
    return names.some(n => n.includes(q)) ? 3 : -1;
  };
  const found = Object.keys(tags)
    .filter(t => !taken.has(t))
    .map(t => ({ t, r: rank(t) }))
    .filter(x => x.r >= 0)
    .sort((a, b) => a.r - b.r || (tags[b.t] ?? 0) - (tags[a.t] ?? 0) || cmp(label(a.t), label(b.t)))
    .slice(0, max);
  const out: TagOption[] = found.map(x => ({ tag: x.t }));
  const exact =
    Object.keys(tags).some(t => fold(label(t)) === q || fold(t) === q) || chosen.some(t => fold(label(t)) === q || fold(t) === q);
  if (q && !exact && query.trim().length <= LIMITS.tag) out.push({ create: query.trim().replace(/\s+/g, ' ') });
  return out;
}

/** An existing category a text names (by label or as written, accents and case aside), else null. */
export function existing(text: string, tags: Record<string, number>, label: (t: string) => string): string | null {
  const q = fold(text);
  return Object.keys(tags).find(t => fold(t) === q) ?? Object.keys(tags).find(t => fold(label(t)) === q) ?? null;
}

// ---- A website's categories ----

/** A category as a site may name it: its tag, and its labels in every language. */
export interface NamedTag {
  tag: string;
  labels: string[];
}
/** Tags a web import gives a recipe at most. */
export const SITE_TAGS = 6;

/**
 * A name's words, for comparing it whole: no case, Latin accents nor punctuation (« Hors-d’œuvre » → hors, d, oeuvre).
 * Only the Latin accents go: in Hindi or Japanese, a mark makes another letter.
 */
export const words = (s: string): string[] =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/œ/g, 'oe')
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);

/**
 * A word and what its singular may be, its language unknown: « dishes » → dish, dishe; « gateaux » → gateau. A form
 * that is no word does no harm: two names are the same only when they share one. Plurals in -s and -x only (English,
 * French, Spanish, Portuguese), not those that change a vowel (« zuppa », « zuppe »).
 */
export function singulars(w: string): string[] {
  const out = [w];
  const cut = (end: RegExp, by = ''): void => {
    if (end.test(w)) {
      const s = w.replace(end, by);
      if (s.length >= 3) out.push(s);
    }
  };
  cut(/(?<!s)s$/);
  cut(/(?<=s|x|z|ch|sh|o|n|l|r|d)es$/);
  cut(/ies$/, 'y');
  cut(/ves$/, 'f');
  cut(/ves$/, 'fe');
  cut(/(?<=eau|au|eu|ou)x$/);
  cut(/aux$/, 'al');
  return out;
}
/** The same word, singular or plural. */
export const sameWord = (a: string, b: string): boolean => {
  const forms = singulars(b);
  return singulars(a).some(f => forms.includes(f));
};
const sameWords = (a: string[], b: string[]): boolean => a.length > 0 && a.length === b.length && a.every((w, i) => w === b[i]);
const sameButNumber = (a: string[], b: string[]): boolean => a.length > 0 && a.length === b.length && a.every((w, i) => sameWord(w, b[i]));

/** Finds the existing category a name is (see siteTags), the categories' own names read once for many. */
export function tagFinder(known: NamedTag[]): (name: string) => string | undefined {
  const names = known.map(k => ({ tag: k.tag, own: [words(k.tag)], labels: k.labels.map(words) }));
  return text => {
    const w = words(text);
    for (const same of [sameWords, sameButNumber]) {
      const hit = names.find(n => n.own.some(x => same(w, x))) ?? names.find(n => n.labels.some(x => same(w, x)));
      if (hit) return hit.tag;
    }
  };
}

/**
 * The existing categories a site's ones name, by tag or by label in any language, case, accents and singular / plural
 * aside; the others are dropped: an import never starts a category. Whole names only (« cocktail party » is not
 * « cocktails »); a list in one text (« Dessert, Snack ») is read as its items. An exact name wins over another number,
 * and a tag over a label; then the first of `known`.
 */
export function siteTags(values: string[], known: NamedTag[]): string[] {
  const find = tagFinder(known);
  const out = values.flatMap(v => {
    const whole = find(v);
    return whole ? [whole] : v.split(/[,;]/).map(find);
  });
  return [...new Set(out.filter(t => t !== undefined))].slice(0, SITE_TAGS);
}
