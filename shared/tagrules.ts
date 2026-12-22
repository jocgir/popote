// A recipe's categories worked out from its title and ingredients, by plain rules (no AI), for a web import
// (server/tags.ts) and the editor's suggestions (src/ui/edit.ts). Only categories one already has: a rule knows its
// category by its usual names in French and English, compared with the tag and its labels (tagFinder).
//
// Two strengths. `apply`: sure enough for an import to add it. `suggest`: worth offering in the editor, never added
// alone: bacon in a quiche makes few people file it under pork. « Vegetarian » is always the latter: it says what is
// absent, and people rely on it. The thresholds come from comparing the rules with recipes categorised by hand: they
// prefer missing a category to adding a wrong one.
//
// An ingredient counts by its weight, estimated from its quantity: a line without one is a trace. French and English
// recipes only: another language gives nothing.
import type { Lang } from 'descaps-common';
import { leadingAmount } from './quantity.ts';
import { isAlternative, isHeading } from './recipe.ts';
import { SITE_TAGS, tagFinder, type NamedTag } from './tags.ts';
import { isMeasure, parseIngredient, type Ingredient, type Measure } from './units.ts';

export interface RuledRecipe {
  title: string;
  ingredients: Ingredient[];
  lang?: Lang | null;
}
export interface RuledTags {
  apply: string[];
  suggest: string[];
}

/** Text for the rules: lowercase, no accents, « œ » as oe. « pâté » is not « pâtes »: it becomes terrine first. */
const plain = (s: string): string =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(/(?<!\p{L})p[âa]t[ée]s?(?!\p{L})/gu, m => (/é/.test(m) ? 'terrine' : m))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/œ/g, 'oe')
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
/** Whole words (the text is plain: ASCII letters). */
const any = (words: string): RegExp => new RegExp(`(?<![a-z])(?:${words})(?![a-z])`);

// ---- Ingredients ----

interface Line {
  m: Measure;
  text: string;
}
/** What only tastes of an ingredient, or is named after it: broth, seasoning, « sauce à spaghetti », egg roll wrappers. */
const FLAVOUR = any(
  'bouillons?|broth|stock|consommes?|soupe|soup|gravy|fond de (?:veau|volaille|boeuf)|assaisonnement|seasoning|epices? a|saveur|arome|essence|extrait|extract|flavou?r(?:ed|ing)?|sauce a|graisse|wrappers?|egg wash|dorure|vegetarien(?:ne)?s?|vegetalien(?:ne)?s?|vegane?|vegetarian|meatless|sans viande|plant-based|imitation',
);

function linesOf(r: RuledRecipe): Line[] {
  return r.ingredients.flatMap(x => {
    if (typeof x === 'string' && (!x || isHeading(x) || isAlternative(x))) return [];
    // « 1 (8-oz.) block cream cheese » is kept as text: its number counts all the same.
    const lead = typeof x === 'string' ? leadingAmount(x.trim()) : null;
    const m = isMeasure(x) ? x : (parseIngredient(x, r.lang ?? 'fr') ?? (lead ? { q: lead.q, t: lead.rest } : { t: x }));
    return [{ m, text: plain(m.t) }];
  });
}

const GRAMS: Record<string, number> = { g: 1, kg: 1000, lb: 454, oz: 28.35 };
/** A can or a package whose size is not said. */
const PACKED = 350;
const ML: Record<string, number> = { ml: 1, l: 1000, tsp: 5, tbsp: 15, cup: 240 };
/** What a rule weighs: its words, those that are something else, grams in a ml, and in one piece (or slice, or can). */
interface Food {
  is: RegExp;
  not?: RegExp;
  ml: number;
  piece: number;
  slice?: number;
}

/** A line's weight in grams, roughly; 0 without a quantity. « 2 (8-oz.) blocks » is read from its size. */
function grams({ m, text }: Line, f: Food): number {
  if (m.q === undefined) return 0;
  if (m.u && GRAMS[m.u] && !/^\(?\d/.test(text)) return m.q * GRAMS[m.u];
  if (m.u && ML[m.u]) return m.q * ML[m.u] * f.ml;
  const size = text.match(/(\d+(?:[.,]\d+)?)\s*-?\s*(oz|onces?|g|kg|lbs?|livres?)(?![a-z])/);
  if (size)
    return (
      m.q * Number(size[1].replace(',', '.')) * (/^(oz|on)/.test(size[2]) ? 28.35 : size[2] === 'g' ? 1 : size[2] === 'kg' ? 1000 : 454)
    );
  if (m.u === 'can' || m.u === 'package') return m.q * PACKED;
  return m.q * (m.u === 'slice' || /(?<![a-z])(?:slices?|sliced|tranches?)(?![a-z])/.test(text) ? (f.slice ?? f.piece) : f.piece);
}
const found = (lines: Line[], f: Food): Line[] => lines.filter(l => f.is.test(l.text) && !FLAVOUR.test(l.text) && !f.not?.test(l.text));
const weight = (lines: Line[], f: Food): number => found(lines, f).reduce((n, l) => n + grams(l, f), 0);

const CHICKEN: Food = { is: any('poulets?|chickens?'), ml: 0.6, piece: 180, slice: 25 };
const BEEF: Food = {
  is: any('boeuf|beef|steaks?|bifteck'),
  not: any('tomates?|tomato(?:es)?|dinde|turkey|porc|pork|thon|tuna'),
  ml: 0.6,
  piece: 200,
  slice: 25,
};
const PORK: Food = { is: any('porc|pork'), ml: 0.6, piece: 180, slice: 25 };
const CURED: Food = {
  is: any('bacon|lardons?|jambon|ham|prosciutto|pancetta'),
  not: any('dinde|turkey|bits'),
  ml: 0.6,
  piece: 25,
  slice: 25,
};
const PASTA: Food = {
  is: any(
    'pates(?! (?:a|brisees?|sablees?|feuilletees?|phyllo|filo|sucrees?|de)(?![a-z]))|pastas?|macaronis?|spaghettis?|spaghettinis?|lasagnes?|lasagnas?|linguines?|fettuc+ines?|pennes?|rigatonis?|fusillis?|farfalles?|orzo|tagliatelles?|vermicelles?|cannellonis?|raviolis?|tortellinis?|gnocchis?|nouilles?|noodles?',
  ),
  not: any('sauce|salad|spaghetti squash|courge'),
  ml: 0.45,
  piece: 100,
};
const CHOCOLATE: Food = {
  is: any('chocolats?|chocolates?'),
  not: any('blanc|white|biscuits?|cookies?|wafers?|garnir|garnish|liqueur|lait au|chocolate milk|sauce|copeaux'),
  ml: 0.7,
  piece: 28,
};
const COCOA: Food = { is: any('cacao|cocoa'), not: any('beurre de|cocoa butter|chocolats?|chocolates?'), ml: 0.42, piece: 0 };
const CHEESE: Food = {
  is: any(
    'fromages?|cheeses?|cheddar|mozzarella|parmesan|parmigiano|brie|camembert|feta|gruyere|emmental|ricotta|provolone|gouda|suisse|raclette|mascarpone|boursin|halloumi|bocconcini',
  ),
  not: any('tortellinis?|raviolis?|crackers?|sauce|cheesecake|cheesecloth'),
  ml: 0.47,
  piece: 200,
  slice: 22,
};
/** A cheese served whole: a wheel, a round. */
const WHOLE = any('wheels?|rounds?|meules?|entiers?|whole|rond');
const EGG: Food = {
  is: any('oeufs?|eggs?'),
  not: any('jaunes?|blancs?|yolks?|whites?|noodles?|nouilles?|rolls?|chocolat|chocolate'),
  ml: 0,
  piece: 1,
};
const MAPLE: Food = { is: any('erable|maple'), ml: 1.3, piece: 500 };
const SWEET: Food = {
  is: any(
    'sucre|sugar|cassonade|miel|honey|sirops?|syrup|melasse|molasses|lait (?:condense|eagle brand)|condensed milk|guimauves?|marshmallows?|caramels?|nutella|chocolats?|chocolates?|erable|dulce de leche|confiture|jam',
  ),
  not: any('non sucree?s?|unsweetened|sans sucre|sugar-free|snap'),
  ml: 0.85,
  piece: 25,
};
/** Meat, fish and what is made of them, whatever the quantity; gelatin and lard too. Broad: « vegetarian » needs none. */
const MEATY = any(
  'poulets?|chickens?|boeuf|beef|porc|pork|bacon|lardons?|jambons?|hams?|prosciutto|pancetta|salamis?|pepperonis?|chorizos?|saucis(?:se|son)s?|sausages?|smokies|hot[- ]?dogs?|franks?|frankfurters?|wieners?|weiners?|bologne|viandes?|meats?|meatballs?|boulettes?|dindes?|dindons?|turkeys?|canards?|ducks?|oies?|goose|lapins?|rabbits?|veau|veal|agneau|lamb|mouton|bison|cerf|venison|steaks?|bifteck|terrine|foies?|livers?|creton?s|bouillon|cesar|caesar|broth|stock|consommes?|gelatine?|suif|suet|saindoux|lard|poissons?|fish|saumons?|salmon|thons?|tuna|morue|cod|truites?|trout|aiglefin|haddock|tilapia|sole|sardines?|anchois|anchov(?:y|ies)|maquereaux?|mackerel|crevettes?|shrimps?|prawns?|crabes?|crab(?:meat)?|homards?|lobsters?|petoncles?|scallops?|moules|mussels?|huitres?|oysters?|palourdes?|clams?|calmars?|squid|surimi|worcestershire|caviar|roe|goberge|pollock|gravy|fond de veau|nuoc|cocktail (?:sausages?|wieners?)|pastrami|charcuteries?|mortadella|capicollo|coppa',
);
/** Broth said to be of vegetables is none of those. */
const VEGETABLE_BROTH = /(?:vegetable|veggie) (?:broth|stock)|(?:broth|stock) vegetable|bouillon (?:de |aux )?legumes/g;
const SAVOURY = any('ail|garlic|oignons?|onions?|soya|soy|vinaigre|vinegar|moutarde|mustard|poivre|pepper');

// ---- The title ----

/** The dish itself: « Gâteau aux biscuits » is a cake, « Dates with Cookies » no cookie. */
const headOf = (title: string): string =>
  title
    .split(/ (?:aux?|a|avec|sur|dans|with|in|on|and|et|&|sans|pour|for)(?= )/)[0]
    .replace(/\s*[(\d].*$/, '')
    .trim();
/** A dish named in French (anywhere before « à la… ») or in English (the last word: « Apple Pie Dip » is no pie). */
const dish = (fr: string, en: string) => {
  const f = any(fr),
    e = new RegExp(`(?<![a-z])(?:${en})$`);
  return (head: string): boolean => f.test(head) || e.test(head);
};
const CAKE = dish('gateaux?|buche|quatre-quarts|shortcake|cheesecake|cupcakes?', '(?<!pan)cakes?|cheesecakes?|shortcakes?|cupcakes?|bundt');
const PIE = dish('tartes?|tartelettes?', 'pies?|tarts?');
const COOKIE_FR = dish('biscuits?|galettes?|cookies?|sables?|macarons?', 'cookies?|shortbread|gingersnaps?');
const COOKIE_EN = dish('cookies?', 'cookies?|shortbread|gingersnaps?|macarons?|macaroons?');
const BAR = dish('barres?|carres?|brownies?|fudge', 'bars?|squares?|brownies?|blondies?|fudge');
const MUFFIN = dish('muffins?', 'muffins?');
const LOAF = dish('pains?(?! de viande)', 'breads?|loaf|loaves|focaccia|baguettes?');
const NOT_LOAF = any('viande|meat|pizza|perdu|epices?|garlic bread pizza|grilles?');
const MOUSSE = dish('mousses?', 'mousses?|panna cotta|custards?');
const PUDDING = dish('poudings?|puddings?', 'puddings?');
const SAUCE = dish('sauces?|tartinades?|vinaigrettes?|coulis|pesto|confitures?', 'sauces?|spreads?|dressings?|gravy|pesto');
const SOUP = dish(
  "soupes?|potages?|veloutes?|chaudrees?|minestrone|gaspacho|creme (?:de|d') ?(?:poireaux?|champignons?|carottes?|brocolis?|asperges?|celeri|tomates?|legumes|courges?|navets?|chou-fleur)",
  'soups?|chowders?|bisques?|gazpacho|minestrone',
);
const SALAD = dish('salades?', 'salads?|coleslaw');
const DRINK = dish(
  'punch|smoothies?|limonade|sangria|mojitos?|margaritas?|lait frappe|chocolat chaud|the glace|cidre|eggnog',
  'punch|smoothies?|lemonade|sangria|mojitos?|margaritas?|milkshakes?|eggnog|hot chocolate|iced tea|latte|martinis?',
);
const BREAKFAST = dish('crepes?|gaufres?|pain dore|granola|gruau|cereales?', 'pancakes?|crepes?|waffles?|french toast|granola|oatmeal');
const EGG_DISH = dish(
  'quiches?|omelettes?|frittatas?|oeufs?(?! (?:de paques|en chocolat))',
  'quiches?|omelets?|omelettes?|frittatas?|(?:deviled|scrambled|poached|baked|fried|boiled) eggs?',
);
const CREPES = dish('crepes?', 'crepes?');
const STARTER = dish(
  "entrees?|trempettes?|canapes?|bouchees?|hors-d'oeuvres?",
  'dips?|bites?|pinwheels?|poppers|canapes?|appetizers?|crostinis?|bruschettas?|stuffed mushrooms',
);
/** A starter or a main dish: neither is said. */
const EITHER = any('meatballs|sliders|skewers|wings');
const SWEET_DISH = dish(
  'croustades?|croquants?|crumbles?|truffes?|sorbets?|glaces?|creme (?:brulee|caramel|glacee)|beignes?|eclairs?|clafoutis|tiramisu|meringues?|sucre a la creme',
  'crisp|crumble|cobbler|truffles?|sorbet|ice cream|donuts?|doughnuts?|tiramisu|meringues?|candy',
);
const YEAST = any('levure(?! chimique)|yeast|levain|sourdough starter');
const PASTRY = /^pates? a tartes?(?![a-z])/;
const CREAM_FUDGE = /^sucre a la creme(?![a-z])/;
const CHRISTMAS = any('noel|christmas|xmas');

// ---- The rules ----

/** Each category's usual names, singular or plural: the first one that a category has wins. */
const NAMES = {
  desserts: ['desserts', 'sucreries', 'sweets'],
  cakes: ['gâteaux', 'cakes'],
  pies: ['tartes', 'pies', 'tarts'],
  cookies: ['biscuits et galettes', 'biscuits', 'cookies'],
  bars: ['barres et carrés', 'bars and squares', 'carrés', 'barres', 'bars', 'squares'],
  muffins: ['muffins et pains', 'muffins and quick breads', 'muffins and breads', 'muffins'],
  quickBreads: ['muffins et pains', 'muffins and quick breads', 'muffins and breads', 'quick breads'],
  breads: ['pains', 'breads'],
  mousses: ['crèmes et mousses', 'creams and mousses', 'mousses'],
  puddings: ['poudings', 'puddings'],
  sauces: ['sauces et tartinades', 'sauces and spreads', 'sauces'],
  soups: ['soupes', 'soups', 'soupes et potages'],
  salads: ['salades', 'salads'],
  drinks: ['breuvages', 'boissons', 'drinks', 'beverages'],
  breakfasts: ['déjeuners', 'petits déjeuners', 'breakfasts', 'brunchs'],
  mains: ['plats principaux', 'plats', 'main dishes', 'main courses', 'mains'],
  starters: ['entrées', 'hors-d’œuvre', 'appetizers', 'starters'],
  chicken: ['poulet', 'chicken'],
  beef: ['boeuf', 'beef'],
  pork: ['porc', 'pork'],
  pasta: ['pâtes', 'pâtes alimentaires', 'pasta'],
  chocolate: ['chocolat', 'chocolate'],
  maple: ['érable', 'maple', 'maple syrup'],
  cheese: ['fromage', 'cheese'],
  eggs: ['oeufs', 'eggs'],
  christmas: ['noël', 'christmas'],
  vegetarian: ['végétariens', 'végétarien', 'végétarienne', 'végé', 'vegetarian', 'veggie'],
};
type Rule = keyof typeof NAMES;

/** The rules a recipe meets, the surest and most telling first. */
export function rulesMet(r: RuledRecipe): { apply: Rule[]; suggest: Rule[] } {
  const apply: Rule[] = [],
    suggest: Rule[] = [];
  if (r.lang && r.lang !== 'fr' && r.lang !== 'en') return { apply, suggest };
  const title = plain(r.title),
    head = CREAM_FUDGE.test(title) ? 'sucre a la creme' : headOf(title);
  // « sans chocolat », « chocolate-free » name what is not there.
  const named = title.replace(/(?<![a-z])sans [a-z']+|[a-z]+-free/g, '');
  const lines = linesOf(r),
    inTitle = (f: Food): boolean => f.is.test(named);
  const met = (rule: Rule, sure: boolean, maybe = false): void => {
    if (sure) apply.push(rule);
    else if (maybe) suggest.push(rule);
  };

  const meaty = lines.some(l => MEATY.test(l.text.replace(VEGETABLE_BROTH, ''))) || MEATY.test(named);
  const sweet = weight(lines, SWEET),
    cookie = r.lang === 'en' ? COOKIE_EN : COOKIE_FR;
  const sugary = sweet >= 45 && !meaty,
    drink = DRINK(head),
    breakfast = BREAKFAST(head);
  const chocolate = weight(lines, CHOCOLATE) + 2 * weight(lines, COCOA);
  const cake = CAKE(head) && sugary,
    pie = (PIE(head) && sugary) || PASTRY.test(title),
    bar = (BAR(head) && sugary) || CREAM_FUDGE.test(title);
  const muffin = MUFFIN(head),
    loaf = LOAF(head) && !NOT_LOAF.test(head);
  // Banana bread, not white bread: sugar and no yeast.
  const quick = loaf && sugary && !muffin && !lines.some(l => YEAST.test(l.text));
  const pudding = PUDDING(head) && sugary,
    mousse = MOUSSE(head) && !meaty;
  const sweetDish = cake || bar || pudding || pie || (sugary && (cookie(head) || muffin || quick || mousse || SWEET_DISH(head)));
  const dessert =
    !drink &&
    !breakfast &&
    (sweetDish ||
      // No telling title: mostly sugar or chocolate, nothing savoury.
      (sweet >= 150 && !meaty && !lines.some(l => SAVOURY.test(l.text)) && !STARTER(head) && !loaf));

  const chicken = weight(lines, CHICKEN),
    beef = weight(lines, BEEF),
    pork = weight(lines, PORK),
    pasta = weight(lines, PASTA);
  const isMeat = (f: Food, g: number): boolean => g >= 200 || (inTitle(f) && found(lines, f).length > 0);
  const starter = STARTER(head) && !dessert && !breakfast;
  met('desserts', dessert);
  met('cakes', cake);
  met('pies', pie);
  met('cookies', cookie(head));
  met('bars', bar);
  met('muffins', muffin);
  met('quickBreads', quick);
  met('breads', loaf && !quick);
  met('mousses', mousse);
  met('puddings', pudding);
  met('sauces', SAUCE(head));
  met('soups', SOUP(head));
  met('salads', SALAD(head));
  met('drinks', drink);
  met('breakfasts', breakfast);
  met('chicken', isMeat(CHICKEN, chicken), chicken > 80);
  met('beef', isMeat(BEEF, beef), beef > 80);
  met('pork', isMeat(PORK, pork), pork > 80 || weight(lines, CURED) >= 100);
  met('pasta', pasta >= 100 || (inTitle(PASTA) && found(lines, PASTA).length > 0));
  met('chocolate', !drink && (inTitle(CHOCOLATE) || inTitle(COCOA) || chocolate >= 200), chocolate >= 100);
  met('maple', inTitle(MAPLE), weight(lines, MAPLE) >= 100);
  const cheese = weight(lines, CHEESE),
    whole = found(lines, CHEESE).some(l => WHOLE.test(l.text) && grams(l, CHEESE) >= 150);
  met('cheese', cheese >= 400 || whole, inTitle(CHEESE) || cheese >= 200);
  met('eggs', !dessert && !starter && (EGG_DISH(head) || (!SALAD(head) && weight(lines, EGG) >= 4)), !dessert && CREPES(head));
  met(
    'mains',
    !starter &&
      !EITHER.test(head) &&
      !dessert &&
      !SOUP(head) &&
      !SALAD(head) &&
      ((EGG_DISH(head) && /quiche/.test(head)) ||
        pasta >= 100 ||
        (['chicken', 'beef', 'pork'] as Rule[]).some((k, i) => apply.includes(k) && inTitle([CHICKEN, BEEF, PORK][i]))),
  );
  met('starters', starter);
  met('christmas', CHRISTMAS.test(named));
  // Absence is only as sure as the list is complete: suggested, for a dish where it tells something, in a language read.
  met(
    'vegetarian',
    false,
    !!r.lang &&
      lines.length >= 3 &&
      !/^pates? a /.test(title) &&
      !meaty &&
      !dessert &&
      !drink &&
      !loaf &&
      !cookie(head) &&
      !breakfast &&
      !muffin &&
      !SAUCE(head) &&
      sweet < 150,
  );
  return { apply, suggest };
}

/** The existing categories a recipe's title and ingredients call for: those sure enough to apply, and those to offer. */
export function ruledTags(r: RuledRecipe, known: NamedTag[]): RuledTags {
  const { apply, suggest } = rulesMet(r);
  const find = tagFinder(known);
  const own = (rules: Rule[]): string[] => [
    ...new Set(
      rules.flatMap(k => {
        for (const n of NAMES[k]) {
          const t = find(n);
          if (t) return [t];
        }
        return [];
      }),
    ),
  ];
  const sure = own(apply);
  return { apply: sure, suggest: own(suggest).filter(t => !sure.includes(t)) };
}

/** « Accept all the sure ones »: which of its sure categories a recipe takes, up to SITE_TAGS in all, as an import. */
export const sureTags = (r: { tags: string[]; apply: string[] }): string[] =>
  r.apply.filter(t => !r.tags.includes(t)).slice(0, Math.max(0, SITE_TAGS - r.tags.length));
