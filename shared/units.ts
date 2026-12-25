// Ingredient lines with a known unit: « 2 tasses de jus », written back in the recipe's language with the unit agreeing
// with the quantity once scaled (1 tasse, 2 tasses; 1 cup, 2 cups; 2 стакана, 5 стаканов). A measured line is stored
// as { q, q2?, u?, t, p? }: the quantity (or range), the unit's id, the ingredient's name, and for a line without a
// unit (« 2 œufs ») its plural, since then the name itself agrees. Lines read from text (an import, a paste, an older
// recipe) go through parseIngredient; a line it cannot read stays text, scaled as before (shared/quantity.ts).
import { LANGS, locale, type Lang } from 'descaps-common';
import { formatAmount, leadingAmount } from './quantity.ts';

/** A measured ingredient line. */
export interface Measure {
  /** The quantity, and the top of a range (« 2 à 3 »). Without q, the line has a unit but no number. */
  q?: number;
  q2?: number;
  /** A unit id from UNITS. */
  u?: string;
  /** The ingredient: « jus de canneberges ». Without a unit, its singular (« œuf »). */
  t: string;
  /** Without a unit: the plural (« œufs »), when it differs. */
  p?: string;
}
export type Ingredient = string | Measure;
export const isMeasure = (x: unknown): x is Measure => !!x && typeof x === 'object' && typeof (x as Measure).t === 'string';

type Forms = string | { one: string; other: string; few?: string; many?: string };
/**
 * Each unit in each language: one form when it does not change (« ml », « c. à soupe »), else its plural forms by
 * Intl.PluralRules category. A « # » marks where the number goes when it comes after the unit (Japanese 小さじ1).
 */
const F = (one: string, other: string): Forms => ({ one, other });
const RU = (one: string, few: string, many: string, other = few): Forms => ({ one, few, many, other });
export const UNITS: Record<string, Record<Lang, Forms>> = {
  ml: { fr: 'ml', en: 'ml', es: 'ml', pt: 'ml', de: 'ml', it: 'ml', zh: '毫升', ja: 'ml', ru: 'мл', ko: 'ml', hi: 'मि.ली.', ht: 'ml' },
  l: { fr: 'l', en: 'L', es: 'l', pt: 'l', de: 'l', it: 'l', zh: '升', ja: 'L', ru: 'л', ko: 'L', hi: 'लीटर', ht: 'l' },
  tsp: {
    fr: 'c. à thé',
    en: 'tsp',
    es: 'cdta.',
    pt: F('colher de chá', 'colheres de chá'),
    de: 'TL',
    it: F('cucchiaino', 'cucchiaini'),
    zh: '茶匙',
    ja: '小さじ#',
    ru: 'ч. л.',
    ko: '작은술',
    hi: F('छोटा चम्मच', 'छोटे चम्मच'),
    ht: 'ti kiyè',
  },
  tbsp: {
    fr: 'c. à soupe',
    en: 'tbsp',
    es: 'cda.',
    pt: F('colher de sopa', 'colheres de sopa'),
    de: 'EL',
    it: F('cucchiaio', 'cucchiai'),
    zh: '汤匙',
    ja: '大さじ#',
    ru: 'ст. л.',
    ko: '큰술',
    hi: F('बड़ा चम्मच', 'बड़े चम्मच'),
    ht: 'gwo kiyè',
  },
  cup: {
    fr: F('tasse', 'tasses'),
    en: F('cup', 'cups'),
    es: F('taza', 'tazas'),
    pt: F('xícara', 'xícaras'),
    de: F('Tasse', 'Tassen'),
    it: F('tazza', 'tazze'),
    zh: '杯',
    ja: 'カップ',
    ru: RU('стакан', 'стакана', 'стаканов'),
    ko: '컵',
    hi: 'कप',
    ht: 'tas',
  },
  g: { fr: 'g', en: 'g', es: 'g', pt: 'g', de: 'g', it: 'g', zh: '克', ja: 'g', ru: 'г', ko: 'g', hi: 'ग्राम', ht: 'g' },
  kg: { fr: 'kg', en: 'kg', es: 'kg', pt: 'kg', de: 'kg', it: 'kg', zh: '千克', ja: 'kg', ru: 'кг', ko: 'kg', hi: 'किलो', ht: 'kg' },
  lb: {
    fr: 'lb',
    en: 'lb',
    es: 'lb',
    pt: 'lb',
    de: 'lb',
    it: 'lb',
    zh: '磅',
    ja: 'ポンド',
    ru: RU('фунт', 'фунта', 'фунтов'),
    ko: '파운드',
    hi: 'पाउंड',
    ht: 'liv',
  },
  oz: { fr: 'oz', en: 'oz', es: 'oz', pt: 'oz', de: 'oz', it: 'oz', zh: '盎司', ja: 'オンス', ru: 'унц.', ko: '온스', hi: 'औंस', ht: 'ons' },
  pinch: {
    fr: F('pincée', 'pincées'),
    en: F('pinch', 'pinches'),
    es: F('pizca', 'pizcas'),
    pt: F('pitada', 'pitadas'),
    de: F('Prise', 'Prisen'),
    it: F('pizzico', 'pizzichi'),
    zh: '撮',
    ja: 'つまみ',
    ru: RU('щепотка', 'щепотки', 'щепоток'),
    ko: '꼬집',
    hi: 'चुटकी',
    ht: 'pense',
  },
  clove: {
    fr: F('gousse', 'gousses'),
    en: F('clove', 'cloves'),
    es: F('diente', 'dientes'),
    pt: F('dente', 'dentes'),
    de: F('Zehe', 'Zehen'),
    it: F('spicchio', 'spicchi'),
    zh: '瓣',
    ja: '片',
    ru: RU('зубчик', 'зубчика', 'зубчиков'),
    ko: '쪽',
    hi: F('कली', 'कलियाँ'),
    ht: 'grenn',
  },
  slice: {
    fr: F('tranche', 'tranches'),
    en: F('slice', 'slices'),
    es: F('rebanada', 'rebanadas'),
    pt: F('fatia', 'fatias'),
    de: F('Scheibe', 'Scheiben'),
    it: F('fetta', 'fette'),
    zh: '片',
    ja: '枚',
    ru: RU('ломтик', 'ломтика', 'ломтиков'),
    ko: '조각',
    hi: 'स्लाइस',
    ht: 'tranch',
  },
  can: {
    fr: F('boîte', 'boîtes'),
    en: F('can', 'cans'),
    es: F('lata', 'latas'),
    pt: F('lata', 'latas'),
    de: F('Dose', 'Dosen'),
    it: F('scatola', 'scatole'),
    zh: '罐',
    ja: '缶',
    ru: RU('банка', 'банки', 'банок'),
    ko: '캔',
    hi: F('डिब्बा', 'डिब्बे'),
    ht: 'bwat',
  },
  bottle: {
    fr: F('bouteille', 'bouteilles'),
    en: F('bottle', 'bottles'),
    es: F('botella', 'botellas'),
    pt: F('garrafa', 'garrafas'),
    de: F('Flasche', 'Flaschen'),
    it: F('bottiglia', 'bottiglie'),
    zh: '瓶',
    ja: '本',
    ru: RU('бутылка', 'бутылки', 'бутылок'),
    ko: '병',
    hi: F('बोतल', 'बोतलें'),
    ht: 'boutèy',
  },
  package: {
    fr: F('paquet', 'paquets'),
    en: F('package', 'packages'),
    es: F('paquete', 'paquetes'),
    pt: F('pacote', 'pacotes'),
    de: F('Packung', 'Packungen'),
    it: F('confezione', 'confezioni'),
    zh: '包',
    ja: 'パック',
    ru: RU('упаковка', 'упаковки', 'упаковок'),
    ko: '팩',
    hi: 'पैकेट',
    ht: 'pake',
  },
  packet: {
    fr: F('sachet', 'sachets'),
    en: F('packet', 'packets'),
    es: F('sobre', 'sobres'),
    pt: F('sachê', 'sachês'),
    de: 'Päckchen',
    it: F('bustina', 'bustine'),
    zh: '袋',
    ja: '袋',
    ru: RU('пакетик', 'пакетика', 'пакетиков'),
    ko: '봉지',
    hi: 'पाउच',
    ht: 'sache',
  },
  bunch: {
    fr: F('botte', 'bottes'),
    en: F('bunch', 'bunches'),
    es: F('manojo', 'manojos'),
    pt: F('maço', 'maços'),
    de: 'Bund',
    it: F('mazzo', 'mazzi'),
    zh: '把',
    ja: '束',
    ru: RU('пучок', 'пучка', 'пучков'),
    ko: '단',
    hi: F('गुच्छा', 'गुच्छे'),
    ht: 'pake',
  },
  leaf: {
    fr: F('feuille', 'feuilles'),
    en: F('leaf', 'leaves'),
    es: F('hoja', 'hojas'),
    pt: F('folha', 'folhas'),
    de: F('Blatt', 'Blätter'),
    it: F('foglia', 'foglie'),
    zh: '片',
    ja: '枚',
    ru: RU('лист', 'листа', 'листов'),
    ko: '장',
    hi: F('पत्ता', 'पत्ते'),
    ht: 'fèy',
  },
};
export const UNIT_IDS = Object.keys(UNITS);
/** Weights and volumes in the metric system read best as decimals (1,5 kg), the others as fractions (1 ½ tasse). */
const METRIC = new Set(['ml', 'l', 'g', 'kg']);
/** The smaller spoon a unit becomes below an amount, and how many of it make one. */
const SMALLER: Record<string, [string, number, number]> = { cup: ['tbsp', 0.25, 16], tbsp: ['tsp', 1, 3] };
/**
 * Measures read but not kept: each becomes the unit it is an exact number of (20 cl → 200 ml, 1 pint → 2 cups), so the
 * list one chooses from stays short.
 */
const READ_AS: Record<string, [string, number]> = {
  mg: ['g', 0.001],
  cl: ['ml', 10],
  dl: ['ml', 100],
  halflitre: ['ml', 500],
  hl: ['l', 100],
  floz: ['ml', 30],
  pint: ['cup', 2],
  quart: ['cup', 4],
  gallon: ['cup', 16],
};
/** Units whose size in parentheses belongs to them (« 1 boîte (796 ml) »), not an equivalent amount. */
const CONTAINERS = new Set(['can', 'bottle', 'package', 'packet']);
/** What a unit measures, in ml or g; an ounce is a weight or a volume, which a line rarely says. */
export const VOLUME: Record<string, number> = { ml: 1, l: 1000, tsp: 5, tbsp: 15, cup: 250, oz: 30 };
export const WEIGHT: Record<string, number> = { g: 1, kg: 1000, lb: 454, oz: 28.35 };
/**
 * Whether two measures are the same amount: in the same unit, exactly; in two units of volume or of weight, about (a
 * cup is 240 or 250 ml, ⅓ cup is written 75 or 80, ¼ tsp 1 ml). Null when they do not compare: a can and grams, cups and grams.
 */
export function sameAmount(a: Measure, b: Measure): boolean | null {
  if (a.q === undefined || b.q === undefined) return null;
  const close = (x: number, y: number, by: number): boolean => {
    const [lowA, lowB] = [a.q! * x, b.q! * y],
      [topA, topB] = [(a.q2 ?? a.q!) * x, (b.q2 ?? b.q!) * y];
    return lowA <= topB * (1 + by) && lowB <= topA * (1 + by);
  };
  if (a.u === b.u) return close(1, 1, 0.03);
  if (!a.u || !b.u) return null;
  const sizes = [VOLUME, WEIGHT].filter(s => s[a.u!] && s[b.u!]);
  if (!sizes.length) return null;
  if (sizes.some(s => close(s[a.u!], s[b.u!], 0.12))) return true;
  // Pinches of a spoon are rounded to the millilitre.
  if (sizes[0] === VOLUME && Math.abs(a.q * VOLUME[a.u] - b.q * VOLUME[b.u]) <= 0.5) return true;
  // « 14 oz » of condensed milk is a weight: it is not another amount than 300 ml.
  return sizes[0] === VOLUME && (a.u === 'oz' || b.u === 'oz') ? null : false;
}

/** Languages that write the ingredient first (小麦粉 2カップ, мука — 2 стакана), and between what. */
const NAME_FIRST: Partial<Record<Lang, string>> = { zh: ' ', ja: ' ', ko: ' ', ru: ' — ' };
/** Languages that write the unit against the number (2カップ, 2컵, 2杯). */
const TIGHT = new Set<Lang>(['zh', 'ja', 'ko']);
/** « ou » in each language: what the editor writes between two choices (isAlternative reads them all). */
export const OR_WORD: Record<Lang, string> = {
  fr: 'ou',
  en: 'or',
  es: 'o',
  pt: 'ou',
  de: 'oder',
  it: 'oppure',
  zh: '或',
  ja: 'または',
  ru: 'или',
  ko: '또는',
  hi: 'या',
  ht: 'oswa',
};
/** The end of a spoon's name written twice, as some sites do (« 1/4 c. à thé à thé bicarbonate »). */
const SPOON_AGAIN = /^(?:[àa]\s+(?:thé|the|café|cafe|soupe|table)\s+)+/i;
/** « or » before a second measure (« 125 mL ou 1/2 tasse »). */
const OR_START = new RegExp(`^(?:${[...new Set(Object.values(OR_WORD))].join('|')})(?:\\s+|(?=\\d))`, 'i');

const plurals = new Map<Lang, Intl.PluralRules>();
/** The plural category of a quantity. Below one, the singular: « ½ tasse », « ½ cup ». */
function category(lang: Lang, n: number): string {
  if (!plurals.has(lang)) plurals.set(lang, new Intl.PluralRules(locale(lang)));
  return (plurals.get(lang) as Intl.PluralRules).select(n > 0 && n < 1 ? 1 : n);
}
const formOf = (forms: Forms, cat: string): string =>
  typeof forms === 'string' ? forms : ((forms as Record<string, string | undefined>)[cat] ?? forms.other);
/** A unit's name in a language, agreeing with n (the editor's menu uses n = 1). */
export const unitName = (u: string, lang: Lang, n = 1): string => {
  const forms = UNITS[u]?.[lang];
  return forms ? formOf(forms, category(lang, n)).replace('#', '').trim() : u;
};

const commaLangs = new Map<Lang, boolean>();
const usesComma = (lang: Lang): boolean => {
  if (!commaLangs.has(lang)) commaLangs.set(lang, (1.5).toLocaleString(locale(lang)).includes(','));
  return commaLangs.get(lang) as boolean;
};
/** A quantity written the way the unit reads: fractions for cups and spoons, decimals for grams and litres. */
export const amountText = (n: number, lang: Lang, u?: string): string =>
  formatAmount(n, { fraction: !(u && METRIC.has(u)), comma: usesComma(lang) });

/** French « de » / « d’ » before the ingredient: elided before a vowel or a mute h. */
const ASPIRATED = /^(h[aâ](ri|ch|m|re|ng|ddock)|homard|houblon|hot|hum)/i;
function linkTo(lang: Lang, name: string): string {
  if (lang === 'fr') return /^[aàâäeéèêëiîïoôöuùûüyœæ]/i.test(name) || (/^h/i.test(name) && !ASPIRATED.test(name)) ? 'd’' : 'de ';
  if (lang === 'es' || lang === 'pt') return 'de ';
  if (lang === 'it') return 'di ';
  return '';
}

/** An amount, or a range, in one unit; without a unit, only a number; without a number, only a unit. */
export interface Amount {
  q?: number;
  q2?: number;
  u?: string;
}
/** A measured line's amount multiplied by factor, in the unit it reads best in. */
export function scaledAmount(m: Measure, factor: number): Amount {
  let f = Number.isFinite(factor) && factor > 0 ? factor : 1;
  // Too little to measure in cups or tablespoons: the next spoon down (⅛ tasse → 2 c. à soupe, ½ c. à soupe → 1 ½ c. à thé).
  let u = m.u;
  for (let step = SMALLER[u ?? '']; step && m.q !== undefined && m.q * f < step[1]; step = SMALLER[u ?? '']) {
    f *= step[2];
    u = step[0];
  }
  const out: Amount = {};
  if (m.q !== undefined) out.q = m.q * f;
  if (m.q !== undefined && m.q2 !== undefined) out.q2 = m.q2 * f;
  if (u) out.u = u;
  return out;
}
/** An amount written with its unit (« 2 tasses », « 小さじ1 »), or its number alone. */
export function writeAmount({ q, q2, u }: Amount, lang: Lang, forms: Forms | undefined = u ? UNITS[u]?.[lang] : undefined): string {
  const amount = q === undefined ? '' : amountText(q, lang, u) + (q2 !== undefined ? '–' + amountText(q2, lang, u) : '');
  if (!forms) return amount;
  const form = formOf(forms, category(lang, q2 ?? q ?? 1));
  return form.includes('#') ? form.replace('#', amount) : amount ? amount + (TIGHT.has(lang) ? '' : ' ') + form : form;
}
/** An ingredient's name beside its measure, linked and placed as the language wants. */
export function writeLine(measure: string, name: string, lang: Lang, unit = true): string {
  if (!measure || !name) return measure || name;
  return NAME_FIRST[lang] ? name + NAME_FIRST[lang] + measure : measure + ' ' + (unit ? linkTo(lang, name) : '') + name;
}
/** A measured line written out in the recipe's language, its quantity multiplied by factor. */
export function formatIngredient(m: Measure, factor: number, lang: Lang): string {
  const a = scaledAmount(m, factor);
  const name = !a.u && m.p && category(lang, a.q2 ?? a.q ?? 1) !== 'one' ? m.p : m.t;
  return writeLine(writeAmount(a, lang), name, lang, !!a.u);
}

/** Every way a unit is written, lowercased, longest first: each language's forms and the usual abbreviations. */
const ALIASES: [string, string][] = (() => {
  const extra: Record<string, string[]> = {
    ml: ['millilitre', 'millilitres', 'milliliter', 'milliliters', 'mls', 'cc'],
    l: ['litre', 'litres', 'liter', 'liters', 'lt'],
    tsp: [
      'c. à thé',
      'c. a thé',
      'c.à thé',
      'c à thé',
      'c.a.thé',
      'c. à t.',
      'c.à.t.',
      'càt',
      'c. à café',
      'c. a café',
      'c.à.c.',
      'càc',
      'c.c.',
      'cuil. à thé',
      'cuil à thé',
      'cuill. à thé',
      'cuillère à thé',
      'cuillères à thé',
      'cuillere à thé',
      'cuillère à café',
      'cuillères à café',
      'cuil. à café',
      'cuil. a thé',
      'cuil a thé',
      'cil. à thé',
      'cu à thé',
      'cui. à thé',
      'cui à thé',
      'cuillerée à thé',
      'cuillerées à thé',
      'cuillerée à café',
      'cuillerées à café',
      'teaspoon',
      'teaspoons',
      'tsps',
      'cucharadita',
      'cucharaditas',
      'cdtas.',
      'colher (chá)',
      'teelöffel',
      'tl.',
      'cucchiaino',
      'cucchiaini',
      'ч.л.',
      'ч. ложка',
    ],
    tbsp: [
      'c. à soupe',
      'c. a soupe',
      'c.à soupe',
      'c à soupe',
      'c. à s.',
      'c.à.s.',
      'càs',
      'c.s.',
      'c. à table',
      'c. a table',
      'c.à table',
      'cuil. à soupe',
      'cuil à soupe',
      'cuil. a soupe',
      'cuil a soupe',
      'cuil. a table',
      'cuill. à soupe',
      'cuil. à table',
      'cuil à table',
      'cuill. à table',
      'cuillère à soupe',
      'cuillères à soupe',
      'cuillere à soupe',
      'cuillère à table',
      'cuillères à table',
      'cui. à soupe',
      'cui. à table',
      'cui à table',
      'cuillerée à soupe',
      'cuillerées à soupe',
      'cuillerée à table',
      'cuillerées à table',
      'tablespoon',
      'tablespoons',
      'tbsps',
      'tbs',
      'cucharada',
      'cucharadas',
      'cdas.',
      'colher (sopa)',
      'esslöffel',
      'el.',
      'ст.л.',
      'ст. ложка',
    ],
    // « t. », « t » (Québec), and « demiard » (a carton of cream, about a cup: 250 ml) in older recipes.
    cup: ['tasse', 'tasses', 'cup', 'cups', 'tza.', 't.', 't', 'demiard', 'demiards'],
    g: ['gr', 'gr.', 'gramme', 'grammes', 'gram', 'grams', 'gramos', 'grammi'],
    kg: ['kilo', 'kilos', 'kilogramme', 'kilogrammes', 'kilogram', 'kilograms'],
    lb: ['lbs', 'livre', 'livres', 'pound', 'pounds', 'libra', 'libras'],
    oz: ['once', 'onces', 'on.', 'ounce', 'ounces', 'onza', 'onzas'],
    can: ['boite', 'boites', 'conserve', 'conserves', 'canette', 'canettes', 'tin', 'tins'],
    package: ['pqt', 'pkg', 'pkgs', 'paquet', 'paquets'],
    packet: ['enveloppe', 'enveloppes', 'envelope', 'envelopes', 'sachet', 'sachets'],
    leaf: ['leafs'],
    mg: ['mg', 'milligramme', 'milligrammes', 'milligram', 'milligrams', 'мг'],
    cl: ['cl', 'centilitre', 'centilitres', 'centiliter', 'centiliters', 'centilitro', 'centilitros', 'centilitri', 'zentiliter', 'сл'],
    dl: [
      'dl',
      'décilitre',
      'décilitres',
      'decilitre',
      'decilitres',
      'deciliter',
      'deciliters',
      'decilitro',
      'decilitros',
      'decilitri',
      'deziliter',
      'дл',
    ],
    halflitre: ['demi-litre', 'demi-litres', 'demi litre'],
    hl: ['hl', 'hectolitre', 'hectolitres'],
    floz: ['fl oz', 'fl. oz', 'fl.oz', 'floz', 'fluid ounce', 'fluid ounces', 'once liquide', 'onces liquides'],
  };
  const out = new Map<string, string>();
  const add = (alias: string, u: string): void => {
    const a = alias.toLocaleLowerCase().replace('#', '').trim();
    if (a && !out.has(a)) out.set(a, u);
  };
  for (const u of Object.keys(READ_AS)) for (const a of extra[u] || []) add(a, u);
  for (const u of UNIT_IDS) {
    for (const a of extra[u] || []) add(a, u);
    for (const lang of LANGS) {
      const f = UNITS[u][lang];
      for (const s of typeof f === 'string' ? [f] : Object.values(f)) if (s) add(s, u);
    }
  }
  return [...out].sort((a, b) => b[0].length - a[0].length);
})();
/**
 * Abbreviations read by the recipe's language first. « c. » is a cup in American recipes (« 1/2 c. sugar », as some
 * sites write it in their recipe data even when the page says « cup »), but a spoon of some size in French. « t » is a
 * teaspoon in English and « T » a tablespoon, when « t. » is a cup (tasse) in Québec. « quart » is a quarter in French,
 * and « pinte » a pint or a quart depending on where: it is left as text.
 */
const LANG_ALIASES: Partial<Record<Lang, [string, string][]>> = {
  en: [
    ['c.', 'cup'],
    ['t.', 'tsp'],
    ['t', 'tsp'],
    ['pint', 'pint'],
    ['pints', 'pint'],
    ['pt', 'pint'],
    ['pts', 'pint'],
    ['quart', 'quart'],
    ['quarts', 'quart'],
    ['qt', 'quart'],
    ['qts', 'quart'],
    ['gallon', 'gallon'],
    ['gallons', 'gallon'],
    ['gal', 'gallon'],
  ],
  fr: [
    ['cc', 'tsp'],
    ['cac', 'tsp'],
    ['c. café', 'tsp'],
    ['cuil. café', 'tsp'],
    ['cuil. à c.', 'tsp'],
    ['cuiller à café', 'tsp'],
    ['cuillers à café', 'tsp'],
    ['cuiller à thé', 'tsp'],
    ['cuillers à thé', 'tsp'],
    ['cs', 'tbsp'],
    ['cas', 'tbsp'],
    ['c. soupe', 'tbsp'],
    ['cuil. soupe', 'tbsp'],
    ['cuil. à s.', 'tbsp'],
    ['cuiller à soupe', 'tbsp'],
    ['cuillers à soupe', 'tbsp'],
  ],
};
/** Spellings of another language that are something else in this one: « 1 dose de levure » is not a German can. */
const NOT_IN: Partial<Record<Lang, Set<string>>> = { fr: new Set(['dose', 'dosen']) };
const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const unitRegex = (list: [string, string][]): RegExp => new RegExp(`^(${list.map(([a]) => esc(a)).join('|')})(?=$|[\\s.,;:()])\\.?`, 'i');
/** The units a line may start with in a language, longest first, and the matching expression; built once per language. */
const byLang = new Map<Lang, { units: Map<string, string>; re: RegExp }>();
function unitsOf(lang: Lang): { units: Map<string, string>; re: RegExp } {
  let u = byLang.get(lang);
  if (!u) {
    const units = new Map([...ALIASES.filter(([a]) => !NOT_IN[lang]?.has(a)), ...(LANG_ALIASES[lang] || [])]);
    u = { units, re: unitRegex([...units].sort((a, b) => b[0].length - a[0].length)) };
    byLang.set(lang, u);
  }
  return u;
}
/** The unit a text starts with, how many of it one of what is written makes (1 cl: 10 ml), what follows, and where the unit ends. */
export function unitAt(text: string, q: number, lang: Lang): { u: string; by: number; rest: string; end: number } | null {
  const { units, re } = unitsOf(lang);
  const m = text.match(re);
  let id = m && units.get(m[1].toLocaleLowerCase());
  if (!m || !id) return null;
  if (lang === 'en' && /^T\.?$/.test(m[1])) id = 'tbsp';
  // « 1 cc de sel » is a spoon (cuillère à café), « 250 cc de lait » is in cubic centimetres.
  if (lang === 'fr' && q >= 5 && /^cc$/i.test(m[1])) id = 'ml';
  const [u, by] = READ_AS[id] ?? [id, 1];
  return { u, by, rest: text.slice(m[0].length).trim().replace(SPOON_AGAIN, ''), end: m[1].length };
}
const times = (q: number, by: number): number => Math.round(q * by * 1e4) / 1e4;

/**
 * The singular of a plural ingredient, in French and English (where an s makes most plurals): each word up to the
 * first « de », « à », comma or parenthesis (« grosses pommes de terre » → « grosse pomme de terre », « œufs battus »
 * → « œuf battu », « large eggs, beaten » → « large egg, beaten »). Words that end the same in both (« gros », « pois »,
 * « morceaux ») are left. Other languages: null, the name stays as written.
 */
const STOP = /^(de|des|du|d['’].*|à|au|aux|en|pour|ou|et|of|for|or|and|with|in|to)$/i;
function singular(lang: Lang, name: string): string | null {
  if (lang !== 'fr' && lang !== 'en') return null;
  const words = name.split(' ');
  for (let i = 0; i < words.length; i++) {
    const w = words[i],
      core = w.replace(/[,;:.]+$/, ''),
      tail = w.slice(core.length);
    if (STOP.test(core) || /^[(\d]/.test(core)) break;
    let one = core;
    if (lang === 'en' && /\p{L}{2}ies$/u.test(core)) one = core.slice(0, -3) + 'y';
    else if (lang === 'en' && /\p{L}{2}oes$/u.test(core)) one = core.slice(0, -2);
    else if (/\p{L}{2}s$/u.test(core) && !/(ss|is|os|as|ys|ous)$/i.test(core) && !/^\p{L}{1,2}us$/u.test(core)) one = core.slice(0, -1);
    words[i] = one + tail;
    if (tail) break;
  }
  return words.join(' ');
}

/** Words that say which language a recipe is written in. */
const CUES: Partial<Record<Lang, RegExp>> = {
  fr: /^(de|des|du|et|la|le|les|tasses?|cuil|cuillères?|dans|avec|beurre|sucre|farine|sel|oeufs?|œufs?|jusqu|four|mélanger|ajouter|minutes)$/i,
  en: /^(the|and|of|cups?|tbsp|tsp|teaspoons?|tablespoons?|with|into|until|butter|sugar|flour|salt|eggs?|oven|mix|add|stir|minutes)$/i,
};
/** The language a recipe's text is clearly in, among those with cue words, or null when it is not clear. */
export function guessLang(texts: string[]): Lang | null {
  const score: Partial<Record<Lang, number>> = {};
  for (const word of texts
    .join(' ')
    .toLocaleLowerCase()
    .split(/[^\p{L}']+/u))
    for (const [l, re] of Object.entries(CUES) as [Lang, RegExp][]) if (re.test(word)) score[l] = (score[l] || 0) + 1;
  const [best, second] = Object.entries(score).sort((a, b) => b[1] - a[1]);
  return best && best[1] >= 3 && best[1] >= 2 * (second?.[1] || 0) ? (best[0] as Lang) : null;
}

/**
 * A text line read as a measured line: its leading quantity, then a unit it knows (in any language), then the
 * ingredient, its « de »/« of » dropped (it is written back as the language wants). A size in parentheses after the
 * unit goes after the name (« 1 boîte de tomates (796 ml) »). The same amount in a second measure (« 125 mL ou 1/2
 * tasse farine ») is dropped, and given in `also`. Null when the line does not start with a quantity.
 */
/**
 * A measured line read before its unit was known (« 4 » + « t. de cassonade », « 1 » + « demiard de crème »): the
 * unit at the start of its text is taken out, as parseIngredient would have. Anything else is returned as it is.
 */
export function withUnit(m: Measure, lang: Lang): Measure {
  if (m.u || !m.t) return m;
  const p = parseIngredient('1 ' + m.t, lang);
  if (!p?.u) return m;
  const { p: _plural, ...rest } = m;
  // One of what was written may be several of the unit kept (« 20 » + « cl de crème » → 200 ml).
  const by = p.q ?? 1;
  if (rest.q !== undefined) rest.q = times(rest.q, by);
  if (rest.q2 !== undefined) rest.q2 = times(rest.q2, by);
  return { ...rest, u: p.u, t: p.t };
}

export function parseIngredient(line: string, lang: Lang, also?: Measure[]): Measure | null {
  // A list bullet before the quantity (« • 2 œufs », « - 1 tasse ») is not part of the line.
  const lead = leadingAmount(line.trim().replace(/^[•·▪◦●‣*–—-]\s+/u, ''));
  if (!lead) return null;
  let rest = lead.rest.trim();
  const out: Measure = { q: lead.q, t: '' };
  if (lead.q2 !== null) out.q2 = lead.q2;
  // « ¾ de tasse de lait », « ½ of a cup »: a link word before the unit is dropped (written back as the language wants).
  const link = rest.match(/^(?:de\s+|d['’]\s*|di\s+|of\s+(?:an?\s+)?)/iu);
  if (link && unitAt(rest.slice(link[0].length), lead.q, lang)) rest = rest.slice(link[0].length);
  const unit = unitAt(rest, lead.q, lang);
  if (unit) {
    out.u = unit.u;
    out.q = times(lead.q, unit.by);
    if (lead.q2 !== null) out.q2 = times(lead.q2, unit.by);
    rest = unit.rest;
    // What follows the unit: a size in parentheses, kept after the name for a container (« boîte (796 ml) »); the same
    // amount in another unit (« (500 ml) », « / 50 g »), dropped, since it would not follow the servings.
    const second = (text: string): { m: Measure; rest: string } | null => {
      const n = leadingAmount(text),
        w = n && unitAt(n.rest.trim(), n.q, lang);
      return n && w
        ? { m: { q: times(n.q, w.by), ...(n.q2 !== null ? { q2: times(n.q2, w.by) } : {}), u: w.u, t: '' }, rest: w.rest }
        : null;
    };
    let size = '';
    const pm = rest.match(/^(\([^)]{1,40}\))\s*/);
    if (pm) {
      rest = rest.slice(pm[0].length);
      const inside = second(pm[1].slice(1, -1).trim());
      if (inside) also?.push(inside.m);
      if (CONTAINERS.has(out.u) || !/^\(\s*[\d½¼¾⅓⅔⅛]/.test(pm[1])) size = pm[1].replace(/\(\s+/, '(').replace(/\s+\)/, ')');
    } else if (rest.startsWith('/')) {
      const other = second(rest.slice(1).trim());
      if (other) {
        also?.push(other.m);
        rest = other.rest;
      }
    }
    // « 125 mL ou 1/2 tasse farine », « 300 mL or 1 can milk »: one amount in two measures. « 1 or 2 cups », « 1 cup or
    // 1 tbsp », « 1 clove or 1 tsp » are choices.
    const or = OR_START.exec(rest),
      other = or && second(rest.slice(or[0].length));
    const measured = (u: string): boolean => !!VOLUME[u] || !!WEIGHT[u] || CONTAINERS.has(u);
    if (other && other.m.u !== out.u && measured(out.u) && measured(other.m.u!) && sameAmount(out, other.m) !== false) {
      also?.push(other.m);
      rest = other.rest.replace(/^\(\s*[\d½¼¾⅓⅔⅛][^)]{0,40}\)\s*/, '');
    }
    // « 1 t - Eau »: a dash between the unit and the name, as some recipe sites write it.
    rest = rest
      .replace(/^[-–—]\s+/u, '')
      .replace(/^(?:de\s+|d['’]\s*|d\s+(?=\p{L})|di\s+|of\s+)/iu, '')
      .trim();
    out.t = [rest, size].filter(Boolean).join(' ');
    if (!out.t) return null;
    return out;
  }
  if (!rest || !/^\p{L}/u.test(rest)) return null;
  const one = category(lang, lead.q2 ?? lead.q) !== 'one' ? singular(lang, rest) : null;
  out.t = one ?? rest;
  if (one !== null && one !== rest) out.p = rest;
  return out;
}

/** A measured line checked and clipped, or null when it holds nothing usable. */
export function cleanMeasure(x: unknown, each: number): Measure | null {
  if (!isMeasure(x)) return null;
  const t = String(x.t).replace(/\s+/g, ' ').trim().slice(0, each);
  const num = (v: unknown): number | undefined =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 100000 ? Math.round(v * 1e4) / 1e4 : undefined;
  // Always in the same order (q, q2, u, t, p), so the same line is stored the same way wherever it comes from.
  const q = num(x.q),
    q2 = num(x.q2);
  const u = typeof x.u === 'string' && UNITS[x.u] ? x.u : undefined;
  const p = typeof x.p === 'string' ? x.p.replace(/\s+/g, ' ').trim().slice(0, each) : '';
  if (!t && q === undefined) return null;
  const out = {} as Measure;
  if (q !== undefined) out.q = q;
  if (q !== undefined && q2 !== undefined && q2 > q) out.q2 = q2;
  if (u) out.u = u;
  out.t = t;
  if (p && !u && p !== t) out.p = p;
  return out;
}
