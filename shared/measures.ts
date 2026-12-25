// A recipe in the reader's measures: cups and spoons, or metric. Display only, by calculation: the recipe stays saved,
// edited, exported, compared, translated and ticked as it is written. The servings are applied first.
//
// - A volume to a volume, whatever the food. A weight to a volume, or a cup to a weight, only for a food whose cup has a
//   known weight (shared/foods.ts); any other food keeps its measure.
// - One simple measure as soon as it is within TOLERANCE of the amount, never tablespoons with teaspoons; a cup with
//   tablespoons only when no single measure is close; else the measure stays as written.
// - The oven's temperatures in the steps: the other scale is added after, unless the step already gives it.
import type { Lang } from 'descaps-common';
import { foodOf, type Food } from './foods.ts';
import { VOLUME, WEIGHT, formatIngredient, scaledAmount, writeAmount, writeLine, type Amount, type Measure } from './units.ts';

/** As in the recipe; in cups and spoons (and °F); in grams and millilitres (and °C). */
export const MEASURES = ['recipe', 'cups', 'metric'] as const;
export type Measures = (typeof MEASURES)[number];
export const isMeasures = (x: unknown): x is Measures => MEASURES.includes(x as Measures);

/** How far from the amount a simple measure may be: about 8 % (8 oz of cream cheese is a cup). */
const TOLERANCE = 0.085;
const near = (x: number, v: number): boolean => Math.abs(x - v) <= TOLERANCE * v + 1e-9;
/** The one closest to v. */
const closest = (xs: number[], v: number): number => xs.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));

const { cup: CUP, tbsp: TBSP, tsp: TSP } = VOLUME;
/** Beyond this many cups, one weighs or reads the litres. */
const MOST_CUPS = 16;
/** What measuring cups give around an amount, in ml: quarters, thirds and halves; past four cups, halves only. */
const cupsAround = (v: number): number[] =>
  [0, 1].flatMap(n => (v > 4 * CUP ? [0, 1 / 2] : [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4]).map(x => (Math.floor(v / CUP) + n + x) * CUP));
/** Whole spoons and halves; quarters of a teaspoon too, when small. */
const steps = (size: number, by: number, from: number, to: number): number[] =>
  Array.from({ length: Math.round((to - from) / by) + 1 }, (_, i) => (from + i * by) * size);
const TBSPS = steps(TBSP, 0.5, 1, 5),
  TSPS = steps(TSP, 0.5, 0.5, 8.5),
  TSP_QUARTERS = steps(TSP, 0.25, 0.25, 3);

/** So many ml in one unit, or null when none of its simple measures is close. */
function inUnit(v: number, u: string): number | null {
  if (u === 'cup') {
    const x = closest(cupsAround(v), v);
    return x >= CUP / 4 && x <= MOST_CUPS * CUP && near(x, v) ? x / CUP : null;
  }
  if (u === 'tbsp') {
    const x = closest(TBSPS, v);
    return near(x, v) ? x / TBSP : null;
  }
  for (const list of [TSPS, TSP_QUARTERS]) {
    const x = closest(list, v);
    if (near(x, v)) return x / TSP;
  }
  // Up to two teaspoons, the nearest quarter: the difference is a few grains.
  return v >= 0.9 && v < 2 * TSP ? closest(TSP_QUARTERS, v) / TSP : null;
}
/** The measures to try, the most usual first for that much. */
const unitsFor = (v: number): string[] => (v >= 57 ? ['cup', 'tbsp'] : v >= 13.5 ? ['tbsp', 'tsp'] : ['tsp']);

/** So many ml (or from v to top) in cups and spoons: one measure, or cups and tablespoons; null when nothing is close. */
export function inCups(v: number, top?: number): Amount[] | null {
  for (const u of unitsFor(v)) {
    const q = inUnit(v, u),
      q2 = top === undefined ? undefined : inUnit(top, u);
    if (q !== null && q2 !== null) return [q2 === undefined || q2 <= q ? { q, u } : { q, q2, u }];
  }
  if (top !== undefined || v < CUP / 4 || v > MOST_CUPS * CUP) return null;
  let best: { cups: number; spoons: number; ml: number } | null = null;
  // Three spoons only when one or two will not do.
  for (const some of [[1, 2], [3]])
    if (!best)
      for (const cups of cupsAround(v))
        for (const spoons of some) {
          const ml = cups + spoons * TBSP;
          if (cups && near(ml, v) && (!best || Math.abs(ml - v) < Math.abs(best.ml - v))) best = { cups, spoons, ml };
        }
  return (
    best && [
      { q: best.cups / CUP, u: 'cup' },
      { q: best.spoons, u: 'tbsp' },
    ]
  );
}

/** Rounded as one weighs or pours: 132 → 130, 330 → 330, 227 → 225, 62 → 60. */
function rounded(n: number, volume: boolean): number {
  const to = (by: number): number => Math.round(n / by) * by;
  if (to(25) && Math.abs(to(25) - n) <= 0.01 * n) return to(25);
  if (n >= 150 || (volume && near(to(10), n))) return to(10);
  return near(to(5), n) ? to(5) : Math.max(1, Math.round(n));
}
/** Grams or millilitres (or a range), in kilograms or litres from a thousand on. */
function metric(n: number, top: number | undefined, volume: boolean): Amount {
  const by = (top ?? n) >= 1000 && n >= 500 ? 1000 : 1;
  const q = rounded(n, volume) / by,
    q2 = top === undefined ? undefined : rounded(top, volume) / by;
  const u = volume ? (by > 1 ? 'l' : 'ml') : by > 1 ? 'kg' : 'g';
  return q2 === undefined || q2 <= q ? { q, u } : { q, q2, u };
}

/** What is sold by weight: its ounces are ounces of weight. Of anything else, they may be fluid (« 1 oz de rhum »). */
const BY_WEIGHT =
  /(?<!\p{L})(?:b(?:œ|oe)uf|beef|steak|porc|pork|veau|veal|agneau|lamb|poulet|chicken|dinde|turkey|canard|duck|jambon|ham|bacon|pancetta|prosciutto|saucisses?|sausages?|chorizo|poissons?|fish|saumon|salmon|thon|tuna|morue|cod|crevettes?|shrimps?|fromages?|cheeses?|cheddar|mozzarella|parmesan|gruy[èe]re|feta|chocolate?|tofu|p[âa]tes|pasta|spaghettis?|linguines?|nouilles|noodles|champignons?|mushrooms?)(?!\p{L})/iu;
/** An ounce is a weight, a volume, or it cannot be told: « 8 oz de miel ». */
function ounce(m: Measure, food: Food | null): 'weight' | 'volume' | null {
  if (food?.ml) return 'volume';
  // As heavy as water, or measured dry: the two read the same, or it is weighed.
  if (food) return food.g < 275 ? 'weight' : null;
  return BY_WEIGHT.test(m.t) ? 'weight' : null;
}

/** An ingredient line as shown: `was`, its measure as written when it is shown in another; `about`, by the food's weight. */
export interface Shown {
  text: string;
  was?: string;
  about?: boolean;
}
/** In France, a teaspoon is a coffee spoon. */
const COFFEE_SPOON = 'c. à café';

/** The amount of a line with a unit, multiplied by factor, in the reader's measures; null when it stays in the recipe's. */
function convert(m: Measure, factor: number, lang: Lang, to: Measures): Shown | null {
  const a = scaledAmount(m, factor),
    { q, q2, u } = a;
  if (to === 'recipe' || q === undefined || !u) return null;
  if (u === 'tsp' && to === 'metric' && lang === 'fr') return { text: writeAmount(a, lang, COFFEE_SPOON) };
  if (u === 'tsp' || u === 'tbsp' || (u === 'cup' && to === 'cups') || (!VOLUME[u] && !WEIGHT[u])) return null;
  const food = foodOf(m.t, lang);
  const oz = u === 'oz' ? ounce(m, food) : null;
  if (u === 'oz' && !oz) return null;
  const weight = oz ? oz === 'weight' : !!WEIGHT[u],
    size = weight ? WEIGHT[u] : VOLUME[u];
  const [low, top] = [q * size, q2 === undefined ? undefined : q2 * size];
  const by = (x: number): [number, number | undefined] => [low * x, top === undefined ? undefined : top * x];
  let out: Amount[] | null = null,
    about = false;
  if (to === 'cups') {
    if (!weight) out = inCups(low, top);
    else if (food) {
      out = inCups(...by(CUP / food.g));
      about = true;
    }
  } else if (weight) {
    if (u === 'lb' || u === 'oz') out = [metric(low, top, false)];
  } else if (food && !food.ml && low >= 50) {
    // By the cup or by 250 ml, the same flour is weighed; a few ml stay a spoon's worth.
    out = [metric(...by(food.g / CUP), false)];
    about = true;
  } else if (u === 'cup' || u === 'oz') out = [metric(low, top, true)];
  if (!out) return null;
  const text = (about ? '≈ ' : '') + out.map(x => writeAmount(x, lang)).join(' + ');
  return { text, was: writeAmount(a, lang), ...(about ? { about } : {}) };
}
/** A measured line multiplied by factor, in the reader's measures. */
export function showIngredient(m: Measure, factor: number, lang: Lang, to: Measures): Shown {
  const shown = convert(m, factor, lang, to);
  return shown ? { ...shown, text: writeLine(shown.text, m.t, lang) } : { text: formatIngredient(m, factor, lang) };
}
/** The same, its amount alone: what the line of the ingredient says, without its name. */
export const showAmount = (m: Measure, factor: number, lang: Lang, to: Measures): string =>
  convert(m, factor, lang, to)?.text ?? writeAmount(scaledAmount(m, factor), lang);

// ---- The oven ----

type Scale = 'C' | 'F';
/** A temperature read in a step: from where to where it is written, its degrees, and its scale (null: not said). */
interface Heat {
  at: number;
  end: number;
  low: number;
  top: number | null;
  scale: Scale | null;
  /** « th 6 »: the thermostat of French ovens, 30 °C a mark. */
  mark?: true;
}
const DEGREES =
  /(?<![\d.,])(\d{2,3})\s*[°º˚]?(?:\s*(?:-|–|—|à|to|bis|a)\s*(\d{2,3}))?(?:\s*(℃|℉)|\s*(?:[°º˚]|degr[ée]s?|degrees?|deg\.?|grados|graus|gradi|grad|град\p{L}*|度|도)\s*(celsius|fahrenheit|[cfсф](?![\p{L}\p{N}]))?|\s?([CF])(?![\p{L}\p{N}'’]))/giu;
const MARK = /(?<![\p{L}\d])(?:th|thermostat)\.?\s*(\d{1,2})(?:\s*(?:-|–|à|\/)\s*(\d{1,2}))?(?![\d°%])/giu;
/** Said of an oven: a bare « 180° » is only then a temperature, not half a turn. */
const OVEN = /four|enfourn|oven|bake|broil|horno|hornea|forno|ofen|back|духов|烤箱|オーブン|오븐|fou(?!\p{L})/iu;
/** Sugar and frying are read on a thermometer: to the degree. */
const EXACT = /sirop|caramel|thermom|syrup|candy|friteuse|friture|deep.?fry|sonde|probe/i;

function heats(text: string): Heat[] {
  const out: Heat[] = [];
  const oven = OVEN.test(text);
  for (const m of text.matchAll(DEGREES)) {
    const [all, a, b, sign, word, letter] = m;
    // « 200 c » is no temperature: alone, the letter is a capital.
    if (letter && letter !== letter.toUpperCase()) continue;
    const s = (sign === '℃' ? 'c' : sign === '℉' ? 'f' : (word ?? letter ?? '')).toLowerCase();
    if (!s && !oven) continue;
    const scale = !s ? null : /^[cс]/.test(s) ? 'C' : 'F';
    const low = Number(a),
      top = b ? Number(b) : null;
    if (top !== null && top <= low) continue;
    out.push({ at: m.index, end: m.index + all.trimEnd().length, low, top, scale });
  }
  for (const m of text.matchAll(MARK)) {
    const low = Number(m[1]),
      top = m[2] ? Number(m[2]) : null;
    if (low < 1 || low > 10 || (top !== null && (top <= low || top > 10))) continue;
    out.push({ at: m.index, end: m.index + m[0].length, low: low * 30, top: top && top * 30, scale: 'C', mark: true });
  }
  return out.sort((x, y) => x.at - y.at);
}
const toF = (c: number): number => (c * 9) / 5 + 32,
  toC = (f: number): number => ((f - 32) * 5) / 9;
/** As an oven offers it: 180 °C → 350 °F, 375 °F → 190 °C; to the nearest 5 when no usual mark is close. */
function dial(exact: number, from: number, to: Scale, precise: boolean): number {
  if (precise || from % 5) return Math.round(exact);
  const [by, within] = to === 'F' ? [25, 8] : [10, 4.5];
  const mark = Math.round(exact / by) * by;
  return Math.abs(mark - exact) <= within ? mark : Math.round(exact / 5) * 5;
}
/** A text without a scale after its degrees: °C up to 190, °F from 300 on; between the two, it cannot be told. */
const guessed = (h: Heat): Scale | null => h.scale ?? (h.low <= 190 ? 'C' : h.low >= 300 ? 'F' : null);

/** What a step gets beside what it says, and after which character; `inside`, in a parenthesis it already has. */
export interface Note {
  at: number;
  text: string;
  inside?: true;
}
/** What to add in a step, and after which character: « (350 °F) » after « 180 °C ». Nothing it already says. */
export function ovenNotes(text: string, to: Measures): Note[] {
  if (to === 'recipe') return [];
  const want: Scale = to === 'cups' ? 'F' : 'C';
  const all = heats(text),
    precise = EXACT.test(text) && !OVEN.test(text);
  // Given already, in the scale wanted (or without one): never written twice.
  const given = all.filter(h => !h.mark && (h.scale ?? want) === want).flatMap(h => [h.low, h.top ?? h.low]);
  const slack = want === 'F' ? 16 : 9;
  const notes: Note[] = [];
  for (const h of all) {
    const scale = guessed(h);
    // « th 6 (180 °C) »: the degrees are written, they are what is converted.
    if (h.mark && all.some(x => !x.mark && guessed(x) === 'C' && Math.abs(x.low - h.low) <= 9)) continue;
    if (!scale || (scale === want && !h.mark)) continue;
    // Colder than an oven: a meat's heart, a yeast's water.
    if (h.low < (scale === 'C' ? 90 : 200) || (h.top ?? h.low) > (scale === 'C' ? 300 : 575)) continue;
    const values = [h.low, ...(h.top === null ? [] : [h.top])].map(x => {
      const exact = scale === want ? x : want === 'F' ? toF(x) : toC(x);
      return scale === want ? x : dial(exact, x, want, precise);
    });
    if (values.every(v => given.some(g => Math.abs(g - v) <= slack))) continue;
    given.push(...values);
    notes.push({ at: h.end, text: `(${[...new Set(values)].join('–')} °${want})` });
  }
  return notes;
}
