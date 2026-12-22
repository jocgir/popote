// Reading a Recipe Keeper export (the app's « Export » → recipes.html and images/, in a zip). Each recipe is a
// <div class="recipe-details"> with schema.org-like itemprops: name, recipeCourse, recipeCategory, recipeSource,
// recipeYield, prepTime/cookTime (ISO 8601), recipeIngredients and recipeDirections (one <p> per line), recipeNotes,
// and its photos (images/<recipeId>_<n>.jpg). Pure functions, with no file or network access: the import script
// (scripts/import-recipekeeper.mjs) reads the zip, test/recipekeeper.test.ts checks them with made-up recipes.
import type { RecipeInput } from '../shared/api.ts';
import { LIMITS, cleanLines, cleanSteps, cleanTags, isAlternative, isHeading } from '../shared/recipe.ts';
import { servingsOf } from '../shared/quantity.ts';
import { minutes, plain } from './extract.ts';

/** A Recipe Keeper recipe, ready to save: its fields, its id in Recipe Keeper, and its photos' paths in the export. */
export interface KeeperRecipe extends RecipeInput {
  keeperId: string;
  photos: string[];
  rating: number;
}

/**
 * Tags that say the same thing, as Recipe Keeper lets them drift (singular and plural, two words for breakfast):
 * the key (lowercased) becomes the value. Recipe Keeper's French course names are the plural ones.
 */
export const TAG_MERGES: Record<string, string> = {
  dessert: 'desserts',
  collation: 'collations',
  'plat principal': 'plats principaux',
  entrée: 'entrées',
  accompagnement: 'accompagnements',
  breuvage: 'breuvages',
  'petit-déjeuner': 'déjeuners',
  déjeuner: 'déjeuners',
  gâteau: 'gâteaux',
  tarte: 'tartes',
  biscuit: 'biscuits et galettes',
  biscuits: 'biscuits et galettes',
  barres: 'barres et carrés',
  carrés: 'barres et carrés',
  muffins: 'muffins et pains',
  sauces: 'sauces et tartinades',
  salade: 'salades',
  soupe: 'soupes',
  pain: 'pains',
  pouding: 'poudings',
  végétarien: 'végétariens',
};
export const mergeTag = (t: string): string => TAG_MERGES[t.trim().toLocaleLowerCase()] ?? t.trim().toLocaleLowerCase();

const attr = (block: string, prop: string): string[] =>
  [...block.matchAll(new RegExp(`<meta\\s+content="([^"]*)"\\s+itemprop="${prop}"`, 'g'))].map(m => plain(m[1]));
const inner = (block: string, prop: string): string | null =>
  block.match(new RegExp(`itemprop="${prop}"[^>]*>([\\s\\S]*?)</(?:span|h2|div)>`))?.[1] ?? null;
/** The <p> lines of a section, empty ones dropped unless gaps is set (Recipe Keeper's way to group ingredients). */
const paragraphs = (html: string | null, gaps = false): string[] =>
  [...(html || '').matchAll(/<p>([\s\S]*?)<\/p>/g)].map(m => plain(m[1])).filter(l => gaps || l);

/** « TO FINISH », « GLAÇAGE » alone on a line: a section heading, written the way Popote reads one (« Glaçage: »). */
export function headingOf(line: string): string {
  if (!line || isHeading(line) || isAlternative(line)) return line;
  const letters = line.replace(/[^\p{L}]/gu, '');
  if (
    letters.length >= 3 &&
    line.length <= 40 &&
    !/\d/.test(line) &&
    letters === letters.toLocaleUpperCase() &&
    letters !== letters.toLocaleLowerCase()
  ) {
    const low = line.toLocaleLowerCase();
    return low.charAt(0).toLocaleUpperCase() + low.slice(1) + ':';
  }
  return line;
}

/** One recipe from its <div class="recipe-details"> block, or null when it has no name. */
export function keeperRecipe(block: string): KeeperRecipe | null {
  const title = plain(inner(block, 'name')).slice(0, LIMITS.title);
  if (!title) return null;
  const yieldText = plain(inner(block, 'recipeYield')) || null;
  const servings = servingsOf(yieldText);
  // The source: a link (its address), or a text (« Grand-maman », a book).
  const sourceHtml = inner(block, 'recipeSource') || '';
  const href = sourceHtml.match(/href="([^"]+)"/)?.[1];
  const sourceText = plain(sourceHtml);
  const sourceUrl = href ? plain(href) : /^https?:\/\/\S+$/.test(sourceText) ? sourceText : null;
  const source = sourceText && sourceText !== sourceUrl ? sourceText : null;
  const courses = [...block.matchAll(/itemprop="recipeCourse">([\s\S]*?)<\/span>/g)].map(m => plain(m[1]));
  const keeperId = attr(block, 'recipeId')[0] || '';
  return {
    keeperId,
    title,
    servings,
    // A bare number is the servings; anything more (« 24 biscuits », « 6 à 8 ») is kept as the yield.
    yield: yieldText && !/^\d+(?:[.,]\d+)?$/.test(yieldText) ? yieldText.slice(0, LIMITS.yield) : null,
    prep: minutes(attr(block, 'prepTime')[0]),
    cook: minutes(attr(block, 'cookTime')[0]),
    ingredients: cleanLines(paragraphs(inner(block, 'recipeIngredients'), true).map(headingOf), LIMITS.ingredients, LIMITS.line, true),
    steps: cleanSteps(
      paragraphs(inner(block, 'recipeDirections')).map(l => headingOf(l.replace(/^\s*\d+\s*[.)-]\s+/, ''))),
      LIMITS.steps,
      LIMITS.step,
    ),
    notes: paragraphs(inner(block, 'recipeNotes')).join('\n').slice(0, LIMITS.notes) || null,
    source: source ? source.slice(0, LIMITS.source) : null,
    sourceUrl,
    tags: cleanTags([...courses, ...attr(block, 'recipeCategory')].map(mergeTag)),
    rating: Number(attr(block, 'recipeRating')[0]) || 0,
    // The main photo first, then the others, each once.
    photos: [...new Set([...block.matchAll(/<img\s+src="(images\/[^"]+)"/g)].map(m => plain(m[1])))],
  };
}

/** Every recipe of a Recipe Keeper recipes.html. */
export const keeperRecipes = (html: string): KeeperRecipe[] =>
  html
    .split(/<div class="recipe-details">/)
    .slice(1)
    .map(keeperRecipe)
    .filter((r): r is KeeperRecipe => !!r);
