// Comparing a recipe with what its source says now (POST /api/recipes/:id/source): what differs, for the person to
// choose what to take (src/ui/compare.ts). Pure functions, checked by test/compare.test.ts.
import type { Recipe, SourceRead } from './api.ts';
import type { Lang } from 'descaps-common';
import { headingText, isHeading } from './recipe.ts';
import { formatIngredient, type Ingredient } from './units.ts';

/** What one may take from the source, each apart. */
export type SourcePart = 'photo' | 'servings' | 'prep' | 'cook' | 'ingredients' | 'steps';
export interface Comparison {
  /** What the source says otherwise, in the page's order. */
  differs: SourcePart[];
  /** The source is in another language: its ingredients and steps are not compared. */
  otherLang: boolean;
  /** What the source's page does not give, so was not compared. */
  missing: ('ingredients' | 'steps')[];
}
type Mine = Pick<Recipe, 'servings' | 'prep' | 'cook' | 'ingredients' | 'steps' | 'lang'>;

/** Ingredients as lines to read, without the gaps between groups. */
export const ingredientLines = (list: Ingredient[], lang: Lang): string[] =>
  list.map(x => (typeof x === 'string' ? x : formatIngredient(x, 1, lang))).filter(Boolean);

/** A line without what only changes its look: case, spaces, punctuation, kinds of apostrophes. */
const bare = (line: string): string =>
  (isHeading(line) ? headingText(line) : line)
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}/%°]+/gu, ' ')
    .trim();
/** The same text, even cut into lines otherwise. */
const same = (a: string[], b: string[]): boolean => a.map(bare).join(' ') === b.map(bare).join(' ');

export function compareSource(mine: Mine, source: SourceRead): Comparison {
  const otherLang = !!mine.lang && !!source.lang && mine.lang !== source.lang;
  const lang = mine.lang ?? source.lang ?? 'fr';
  const differs: SourcePart[] = [];
  if (source.photoUrl) differs.push('photo');
  for (const k of ['servings', 'prep', 'cook'] as const) if (source[k] && source[k] !== mine[k]) differs.push(k);
  if (!otherLang) {
    if (source.ingredients.length && !same(ingredientLines(mine.ingredients, lang), ingredientLines(source.ingredients, lang)))
      differs.push('ingredients');
    if (source.steps.length && !same(mine.steps, source.steps)) differs.push('steps');
  }
  return { differs, otherLang, missing: (['ingredients', 'steps'] as const).filter(k => !source[k].length) };
}

/** A line of both, of mine only, or of the source only. */
export interface DiffLine {
  in: 'both' | 'mine' | 'source';
  text: string;
}
/** Two lists of lines side by side: the longest common run of lines kept, the others marked with where they are. */
export function diffLines(mine: string[], source: string[]): DiffLine[] {
  const a = mine.map(bare),
    b = source.map(bare);
  const common = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) {
      common[i][j] = a[i] === b[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
    }
  const out: DiffLine[] = [];
  let i = 0,
    j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push({ in: 'both', text: mine[i] });
      i++;
      j++;
    } else if (j >= b.length || (i < a.length && common[i + 1][j] >= common[i][j + 1])) out.push({ in: 'mine', text: mine[i++] });
    else out.push({ in: 'source', text: source[j++] });
  }
  return out;
}
