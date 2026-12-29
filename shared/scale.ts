// A recipe halved, doubled or tripled, beyond its list of ingredients: the quantities its steps repeat, and the eggs
// that do not divide. Display only, by calculation, as shared/measures.ts: the steps stay saved as they are written.
//
// A quantity in a step is scaled only when all of this holds; else the step stays as it is:
// - it is a number and a unit of weight or volume, or a number of an ingredient counted by the piece (« les 2 œufs »);
// - right after it comes the name of an ingredient of the list, whole, and nothing that makes it something else
//   (« ¼ tasse de lait » is not « ¼ tasse de lait de coco »);
// - the list has at least that much of it, and the step takes a fair share: a small part of it may be what goes on each
//   piece (« 1 c. à soupe de confiture au centre »), unless the steps' amounts add up to the list's, or speak of the rest;
// - its sentence says nothing of each, at a time, per, half of; its step does not say to repeat;
// - it is not the size of something (« une boîte de 400 ml de… »), nor one end of a longer amount (« 1 tasse + 2 c. à soupe »).
// Only in the languages below, whose words for all this are known.
import type { Lang } from 'descaps-common';
import { isNeutral, stem } from './foods.ts';
import { inCups, showAmount, type Measures, type Note } from './measures.ts';
import { LEAST_TIMES, MOST_TIMES } from './progress.ts';
import { AMOUNT, U, amountValue, formatAmount } from './quantity.ts';
import { VOLUME, WEIGHT, amountText, isMeasure, parseIngredient, sameAmount, unitAt, type Ingredient, type Measure } from './units.ts';

/** What each tap does to the number of times a recipe is made: « ÷2 · ×2 · ×3 ». */
export const TAPS = [0.5, 2, 3] as const;
/** The same factor, but for the last digits of a division. */
export const isTimes = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;
/** A recipe made `now` times, once more divided or multiplied; null past what makes sense in a kitchen. */
export function tapped(now: number, by: number): number | null {
  const to = now * by;
  if (by > 1 ? to > MOST_TIMES + 1e-6 : to < LEAST_TIMES - 1e-6) return null;
  // Back to once exactly, whatever the divisions before.
  return isTimes(to, 1) ? 1 : to;
}

const plain = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .replace(/œ/g, 'oe')
    .replace(/ß/g, 'ss')
    .replace(/’/g, "'");
const WORD = /[\p{L}\p{M}\p{N}]+/gu;
const wordsOf = (s: string): string[] => (plain(s).match(WORD) ?? []).map(stem);

// ---- The quantities in the steps ----

interface Words {
  /** The noun that names the food comes first (« sucre brun ») or last (« brown sugar »). */
  head: 'first' | 'last';
  /** What may follow the name: then it was the whole name. */
  after: Set<string>;
  /** In the same sentence, the amount may not follow the recipe: for each, at a time, half of. */
  each: RegExp;
  /** The same thing done several times. */
  again: RegExp;
  /** What is left of an ingredient: the other amount was a part of it. */
  rest: RegExp;
}
const rules = (head: Words['head'], after: string, each: string, again: string, rest: string): Words => {
  const has = (s: string): RegExp => new RegExp(`(?<!\\p{L})(?:${s})(?!\\p{L})`, 'u');
  return { head, after: new Set(wordsOf(after)), each: has(each), again: has(again), rest: has(rest) };
};
const RULES: Partial<Record<Lang, Words>> = {
  fr: rules(
    'first',
    'et ou dans avec au aux en sur pour puis jusqu sans qui que bien tout ensemble restant restante restants restantes reserve reservee',
    "chaque|chacune?s?|chacun|a la fois|par|moitie|tiers|quarts? d.*|demie? de|l'un|l'une|un a un|une a une|l'unite|individuel\\p{L}*|(?:petites? )?portions? de",
    'repet\\p{L}*|recommenc\\p{L}*|refaire|faire de meme',
    'reste|restante?s?',
  ),
  en: rules(
    'last',
    'and or to in into with over on onto then until for at from while if as together evenly gradually slowly remaining reserved through around plus',
    'each|every|apiece|per|at a time|half (?:of|the)|halves|thirds? of|quarters? of|batch(?:es)?|individual(?:ly)?|one by one|by the',
    'repeat\\p{L}*|do the same',
    'rest|remaining|remainder|left',
  ),
  es: rules(
    'first',
    'y e o u en con a al hasta para sobre sin luego poco junto restante restantes',
    'cada|por|a la vez|mitad|tercio|cuartos? de|tandas?|individual\\p{L}*|uno a uno|una a una',
    'repet\\p{L}*|repit\\p{L}*',
    'resto|restantes?',
  ),
  pt: rules(
    'first',
    'e ou em no na nos nas com a ao ate para sobre sem aos restante restantes',
    'cada|por|de cada vez|metade|terco|quartos? de|individua\\p{L}*|um a um|uma a uma',
    'repet\\p{L}*|repit\\p{L}*',
    'resto|restantes?',
  ),
  it: rules(
    'first',
    'e ed o in nel nella nello nei con a al alla fino su sul sulla senza poi insieme restante restanti rimanente',
    'ogni|ognun\\p{L}*|ciascun\\p{L}*|cadaun\\p{L}*|per|alla volta|a testa|meta|terzo|quarto di|uno alla|una alla|individual\\p{L}*',
    'ripet\\p{L}*',
    'resto|restant[ei]|rimanent[ei]|rimast[oaei]',
  ),
  de: rules(
    'last',
    'und oder in im mit zu zum zur auf uber bis dazu dazugeben hinzufugen hinzugeben unterruhren unterheben zugeben einruhren verruhren verquirlen mischen vermischen vermengen nach dann langsam erhitzen schmelzen unter',
    'jede\\p{L}*|je|pro|jeweils|auf einmal|halfte|drittel|viertel|nacheinander|portionsweise|einzeln|a',
    'wiederhol\\p{L}*|ebenso',
    'rest\\p{L}*|ubrig\\p{L}*',
  ),
};
/** Between the amount and the name, and within a name. */
const LINKS = new Set(
  wordsOf('de d du des la le les l of the del della dello dei degli delle dell di do da dos das von der die den dem el los las lo gli i'),
);
/** Words that change nothing, besides those of shared/foods.ts. */
const SAME = new Set(
  wordsOf(
    'autre autres other entiers batidos fundida fundido derretida derretido blanda batido picado picada grande grandes mediano medianos pequeno pequenos geschmolzene geschmolzen weiche grosse kleine frische fuso morbido sciolto medio medie',
  ),
);

/** An ingredient the steps may name: its line, its words, and the one that must be there. */
interface Named {
  m: Measure;
  words: Set<string>;
  head: string;
}
function namedOf(all: Ingredient[], lang: Lang, head: Words['head']): Named[] {
  return all.flatMap((x): Named[] => {
    const m = isMeasure(x) ? x : parseIngredient(x, lang);
    if (!m || m.q === undefined) return [];
    const main = wordsOf(plain(m.t).split(/[,;(]|\s(?:ou|or|o|oder|oppure|pour|for|para|fur|per)\s/)[0]).filter(
      w => !LINKS.has(w) && !isNeutral(w),
    );
    const first = head === 'first' ? main[0] : main[main.length - 1];
    // Its singular and its plural: « uovo », « uova ».
    return first ? [{ m, words: new Set([...wordsOf(m.t), ...wordsOf(m.p ?? '')].filter(w => !LINKS.has(w))), head: first }] : [];
  });
}
/** Where an ingredient's name, starting this text, ends; null when it does not start with it, or goes on as something else. */
function nameEnd(text: string, x: Named, w: Words): number | null {
  let end: number | null = null,
    from = 0,
    head = false;
  const tokens = [...text.matchAll(WORD)].slice(0, 14).map(t => ({ at: t.index, end: t.index + t[0].length, w: wordsOf(t[0])[0] ?? '' }));
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    // Punctuation closes the name.
    if (!/^(?:\s*|['’-])$/.test(text.slice(from, t.at))) break;
    const known = x.words.has(t.w) || t.w === x.head;
    if (known || isNeutral(t.w) || SAME.has(t.w)) {
      if (known) head ||= t.w === x.head || wordsOf(x.m.p ?? '').includes(t.w);
      end = t.end;
    } else if (!LINKS.has(t.w) || (head && !x.words.has(tokens[i + 1]?.w ?? ''))) {
      const next = tokens[i + 1]?.w;
      const closes = w.after.has(t.w) || (t.w === 'a' && ['la', 'l', 'feu', 'temperature'].includes(next ?? ''));
      if (!closes) return null;
      break;
    }
    from = t.end;
  }
  return head ? end : null;
}

/** How much of the list's line this amount is (1: all of it), or null when they do not compare. */
function shareOf(a: Measure, m: Measure): number | null {
  const top = (x: Measure): number => x.q2 ?? x.q ?? 0;
  if (a.u === m.u) return top(a) / top(m);
  if (!a.u || !m.u) return null;
  for (const size of [VOLUME, WEIGHT]) {
    // An ounce of a liquid or of a solid: only against another weight.
    if (size === VOLUME && (a.u === 'oz' || m.u === 'oz')) continue;
    if (size[a.u] && size[m.u]) return (top(a) * size[a.u]) / (top(m) * size[m.u]);
  }
  return null;
}
/** A cup is 240 or 250 ml, a third of a cup 75 or 80. */
const SLACK = 0.12;
/** Under that part of an ingredient, the amount may be for one piece of many. */
const FAIR = 0.3;

/** An amount read in a step, with the unit if it has one of weight or volume. */
interface Read {
  m: Measure;
  end: number;
}
const START = new RegExp(`^(${AMOUNT})(?:\\s*(?:-|–|—|à|to|bis|a)\\s*(${AMOUNT}))?(?![\\d/]|[.,]\\d)`, 'iu');
const AMOUNTS = new RegExp(`(?<![\\p{L}\\d.,/${U}]|[\\d${U}]\\s)(?=[\\d${U}])`, 'gu');
/** The amount at `at`: null when there is none, or when it is of something else (a clove, a can). */
function readAmount(text: string, at: number, lang: Lang): Read | null {
  const n = text.slice(at).match(START);
  // « 1,000 g » is a thousand in English, and one in French.
  if (!n || /^\d{1,3}[.,]\d{3}$/.test(n[1])) return null;
  const q = amountValue(n[1]),
    q2 = n[2] ? amountValue(n[2]) : undefined;
  // « 2-1/2 cups » is two and a half.
  if (!q || q2 === null || (q2 !== undefined && q2 <= q)) return null;
  let end = at + n[0].length;
  const space = (text.slice(end).match(/^\s*/) as RegExpMatchArray)[0].length;
  const unit = unitAt(text.slice(end + space), q, lang);
  if (!unit) return { m: { q, ...(q2 ? { q2 } : {}), t: '' }, end };
  if (!VOLUME[unit.u] && !WEIGHT[unit.u]) return null;
  end += space + unit.end;
  // An abbreviation's point, not the end of the sentence.
  if (/^\.\s+\p{Ll}/u.test(text.slice(end))) end++;
  return { m: { q: q * unit.by, ...(q2 ? { q2: q2 * unit.by } : {}), u: unit.u, t: '' }, end };
}

interface Found extends Note {
  step: number;
  m: Measure;
  /** The ingredients it may be, and how much of each it is. */
  of: { x: Named; share: number }[];
}
function find(text: string, step: number, named: Named[], w: Words, lang: Lang): Found[] {
  const out: Found[] = [];
  if (w.again.test(plain(text))) return out;
  const sentences = [0, ...[...text.matchAll(/[.!?]\s+(?=\p{Lu})/gu)].map(s => s.index + 1), text.length];
  let last = -1;
  for (const { index: at } of text.matchAll(AMOUNTS)) {
    if (at < last) continue;
    const before = text.slice(0, at),
      gap = last < 0 ? null : text.slice(last, at);
    const a = readAmount(text, at, lang);
    if (!a) continue;
    last = a.end;
    // « 1 tasse + 2 c. à soupe », « 250 g ou 1 tasse »; « 9 x 13 », « 2 ou 3 »; « une boîte de 400 ml », « diviser en 50 g ».
    if (gap !== null && /^[\s.]*(?:[+&,;/]|\p{L}{1,6})?\s*$/u.test(gap)) continue;
    if (new RegExp(`[\\d${U}]\\s*[^\\s\\d]{0,4}\\s*$`, 'u').test(before)) continue;
    if (/\p{L}\s+(?:(?:de|of|di|von|à|en|into)\s+|d['’]\s*)$/iu.test(before)) continue;
    const s = sentences.findIndex((x, i) => x <= at && at < sentences[i + 1]);
    if (w.each.test(plain(text.slice(sentences[s], sentences[s + 1])))) continue;

    // The same amount in a second measure: « ¼ tasse (60 ml) », « 60 ml / ¼ tasse ». One note for the two.
    let note = a.end,
      inside = false;
    const second = a.m.u ? text.slice(a.end).match(/^\s*([(/])\s*/) : null;
    if (second) {
      const b = readAmount(text, a.end + second[0].length, lang);
      if (!b?.m.u || sameAmount(a.m, b.m) === false) continue;
      inside = second[1] === '(';
      note = b.end;
      if (inside && text[note] !== ')') continue;
      last = inside ? note + 1 : note;
    }
    const tail = text.slice(last);
    const of = named.flatMap(x => {
      const share = shareOf(a.m, x.m),
        end = share === null || share > 1 + SLACK ? null : nameEnd(tail, x, w);
      return share === null || end === null ? [] : [{ x, share, end }];
    });
    if (!of.length) continue;
    // Counted: after the name, « les 2 œufs (→ 4) ».
    if (!a.m.u) note = last + Math.max(...of.map(o => o.end));
    out.push({ step, at: note, text: '', m: a.m, of, ...(inside ? { inside } : {}) });
  }
  return out;
}

/** What to add in each step of a recipe made `factor` times: « (→ ½ tasse) » after « ¼ tasse ». */
export function stepNotes(steps: string[], ingredients: Ingredient[], factor: number, lang: Lang, to: Measures): Note[][] {
  const notes: Note[][] = steps.map(() => []);
  const w = RULES[lang];
  if (!w || isTimes(factor, 1) || !(factor > 0)) return notes;
  const named = namedOf(ingredients, lang, w.head);
  const found = steps.flatMap((s, i) => find(s, i, named, w, lang));
  const total = new Map<Named, number>();
  for (const f of found) for (const { x, share } of f.of) total.set(x, (total.get(x) ?? 0) + share);
  const said = steps.flatMap(s => s.split(/[.!?;]\s/)).filter(s => w.rest.test(plain(s)));
  const rest = (x: Named): boolean => said.some(s => wordsOf(s).includes(x.head));
  for (const { step, at, inside, m, of } of found) {
    const sure = of.filter(({ x, share }) => share >= FAIR || Math.abs((total.get(x) as number) - 1) <= SLACK || rest(x));
    // The line it names the most fully: « sucre » rather than « sucre à glacer ».
    const least = Math.min(...sure.map(o => o.x.words.size));
    const texts = new Set(
      sure
        .filter(o => o.x.words.size === least)
        .map(({ x }) =>
          m.u ? showAmount({ ...m, t: x.m.t }, factor, lang, to) : amountText((m.q as number) * factor, lang) + top(m, factor, lang),
        ),
    );
    // Nothing sure, or two ingredients that do not read the same.
    if (texts.size !== 1) continue;
    const [text] = texts;
    notes[step].push({ at, text: inside ? `; → ${text}` : `(→ ${text})`, ...(inside ? { inside } : {}) });
  }
  return notes;
}
const top = (m: Measure, factor: number, lang: Lang): string => (m.q2 === undefined ? '' : '–' + amountText(m.q2 * factor, lang));

// ---- The eggs ----

/** « Egg », in the 12 languages, and what may be said of one without making it a part of it, or cooked. */
const EGG = new Set(
  [
    'œuf',
    'egg',
    'huevo',
    'ovo',
    'ei',
    'eier',
    'uovo',
    'uova',
    'яйцо',
    'яйца',
    'яиц',
    '鸡蛋',
    '雞蛋',
    '卵',
    'たまご',
    '玉子',
    '全卵',
    '달걀',
    '계란',
    'अंडा',
    'अंडे',
    'ze',
  ].flatMap(wordsOf),
);
const EGG_IS = new Set(
  wordsOf(
    'gros petit moyen extra frais bio entier battu légèrement à température ambiante de la pièce large medium small fresh organic whole beaten lightly at room temperature grande mediano pequeño batido entero fresco médio pequeno inteiro große kleine mittelgroße ganze frische verquirlt m l grandi medie piccole intere fresche sbattute крупное крупных крупные куриное куриных куриные gwo',
  ),
);
/** What a large egg measures, beaten: 50 g without its shell, some 3 tablespoons (America's Test Kitchen; USDA's weight). */
const EGG_ML = 48;
/** Whole eggs, nothing else: not a yolk, a white, a hard-boiled or a quail's egg. */
const isEgg = (name: string): boolean => {
  const all = wordsOf(name.replace(/^[个個개]\s*/, ''));
  return all.some(w => EGG.has(w)) && all.every(w => EGG.has(w) || EGG_IS.has(w));
};
/** The part of an egg a scaled line ends on, as it is written there, and how much that is once beaten; null when there is none. */
export function eggPart(
  line: Ingredient,
  factor: number,
  lang: Lang,
): { part: string; ml: number; spoons: { q?: number; u?: string } } | null {
  if (isTimes(factor, 1)) return null;
  const m = isMeasure(line) ? line : parseIngredient(line, lang);
  if (!m || m.u || m.q === undefined || m.q2 !== undefined || !isEgg(m.t)) return null;
  const shown = amountValue(formatAmount(m.q * factor, { fraction: true, comma: false })) ?? 0,
    part = shown - Math.floor(shown + 1e-9);
  if (part < 0.05) return null;
  const exact = part * EGG_ML,
    spoons = inCups(exact);
  if (!spoons) return null;
  return {
    part: formatAmount(part, { fraction: true, comma: false }),
    ml: exact < 15 ? Math.round(exact) : Math.round(exact / 5) * 5,
    spoons: spoons[0],
  };
}
