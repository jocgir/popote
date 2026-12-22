// Recipes in several languages: what of a recipe is translated, how a translation is put back together, when it is out
// of date, and which version a reader sees. Shared by the server, the page and the scripts; no network, no database.
//
// Only text is translated. A measured ingredient line keeps its quantity and unit: its name (t) and plural (p) are
// translated, and the unit is written in the translation's language from the catalogs (shared/units.ts), like in the
// original. Headings keep their colon, blank lines stay, and « ou » between two choices becomes the language's word.
import type { Lang } from 'descaps-common';
import { LIMITS, isAlternative, isHeading } from './recipe.ts';
import { OR_WORD, isMeasure, type Ingredient, type Measure } from './units.ts';

/** Every recipe is read in these languages: the original, plus a machine translation into the other(s). */
export const AUTO_LANGS: readonly Lang[] = ['fr', 'en'];

/** A recipe's translatable fields (an original or a translation). */
export interface Translatable {
  title: string;
  summary: string | null;
  yield: string | null;
  notes: string | null;
  ingredients: Ingredient[];
  steps: string[];
}

/**
 * What a piece of text is, for the model (and the correction form): a heading ends with a colon, an ingredient is a
 * name without quantity or unit, a plural is the plural form of the ingredient name before it, a line is a whole
 * ingredient line kept as text (« Sel et poivre », « 2 gousses d'ail hachées »).
 */
export type SegmentKind = 'title' | 'summary' | 'yield' | 'notes' | 'heading' | 'ingredient' | 'plural' | 'line' | 'step';
export interface Segment {
  kind: SegmentKind;
  text: string;
}

const LIMIT: Record<SegmentKind, number> = {
  title: LIMITS.title,
  summary: LIMITS.summary,
  yield: LIMITS.yield,
  notes: LIMITS.notes,
  heading: LIMITS.line,
  ingredient: LIMITS.line,
  plural: LIMITS.line,
  line: LIMITS.line,
  step: LIMITS.step,
};

/** The texts of a recipe to translate, in a fixed order (applySegments reads them back in the same order). */
export function segments(r: Translatable): Segment[] {
  const out: Segment[] = [{ kind: 'title', text: r.title }];
  if (r.summary) out.push({ kind: 'summary', text: r.summary });
  if (r.yield) out.push({ kind: 'yield', text: r.yield });
  if (r.notes) out.push({ kind: 'notes', text: r.notes });
  for (const x of r.ingredients) {
    if (isMeasure(x)) {
      out.push({ kind: 'ingredient', text: x.t });
      // Without a unit the name itself agrees with the number (1 œuf, 2 œufs): both forms are needed.
      if (!x.u) out.push({ kind: 'plural', text: x.p ?? x.t });
    } else if (x.trim() && !isAlternative(x)) out.push({ kind: isHeading(x) ? 'heading' : 'line', text: x });
  }
  for (const s of r.steps) out.push({ kind: isHeading(s) ? 'heading' : 'step', text: s });
  return out;
}

/** A heading keeps its colon, whatever the model did with it, spaced as the language writes it. */
const asHeading = (s: string, lang: Lang): string =>
  isHeading(s) ? s : s.replace(/[\s:：.]*$/, '') + (lang === 'fr' ? ' :' : lang === 'zh' || lang === 'ja' ? '：' : ':');

/**
 * The recipe in another language: its segments replaced by `texts` (one per segment, in order). Null when the texts do
 * not fit (another count, an empty or non-text one): the translation is then refused, not stored half-made.
 */
export function applySegments(r: Translatable, texts: unknown[], target: Lang): Translatable | null {
  const segs = segments(r);
  if (texts.length !== segs.length) return null;
  const clean: string[] = [];
  for (let i = 0; i < segs.length; i++) {
    const t = texts[i];
    if (typeof t !== 'string') return null;
    // A step or a heading may span lines in the model's answer; a single-line field may not.
    const v = (segs[i].kind === 'notes' ? t.trim() : t.replace(/\s+/g, ' ').trim()).slice(0, LIMIT[segs[i].kind]);
    if (!v) return null;
    clean.push(segs[i].kind === 'heading' ? asHeading(v, target) : v);
  }
  let i = 0;
  const next = (): string => clean[i++];
  const out: Translatable = {
    title: next(),
    summary: r.summary ? next() : null,
    yield: r.yield ? next() : null,
    notes: r.notes ? next() : null,
    ingredients: [],
    steps: [],
  };
  for (const x of r.ingredients) {
    if (isMeasure(x)) {
      const m: Measure = { ...x, t: next() };
      delete m.p;
      if (!x.u) {
        const p = next();
        if (p !== m.t) m.p = p;
      }
      out.ingredients.push(m);
    } else if (!x.trim()) out.ingredients.push('');
    else if (isAlternative(x)) out.ingredients.push(OR_WORD[target]);
    else out.ingredients.push(next());
  }
  for (const _ of r.steps) out.steps.push(next());
  return out;
}

/**
 * A translation's ingredients as shown: each measured line takes its quantity and unit from the recipe as it is now
 * (a change of quantity does not make the translation out of date), the line's name from the translation.
 */
export function mergeIngredients(source: Ingredient[], translated: Ingredient[]): Ingredient[] {
  if (source.length !== translated.length) return translated;
  return translated.map((x, k) => {
    const s = source[k];
    if (!isMeasure(x) || !isMeasure(s)) return x;
    const m: Measure = { t: x.t };
    if (s.q !== undefined) m.q = s.q;
    if (s.q2 !== undefined) m.q2 = s.q2;
    if (s.u) m.u = s.u;
    else if (x.p) m.p = x.p;
    return m;
  });
}

/**
 * The hash of what a translation is made from: the recipe's language and its segments (kind and text). Quantities and
 * units are not in it: they are taken from the recipe when shown.
 */
export async function sourceHash(r: Translatable, lang: Lang): Promise<string> {
  const data = new TextEncoder().encode(JSON.stringify([lang, segments(r).map(s => [s.kind, s.text])]));
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return [...d.slice(0, 12)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Which version a reader sees. */
export interface VersionChoice {
  /** The translation shown, or null for the original. */
  show: Lang | null;
  /** The version shown is in the page's language or one the reader reads. Else the page offers « Translate into … ». */
  readable: boolean;
}
/**
 * The version for a reader: the one they asked for (« See the original »), else the page's language when the recipe is
 * in it or translated into it, else the first of their reading languages it is in or translated into, else the
 * original. French and English readers always get their language once it is made (it is made automatically).
 */
export function chooseVersion(
  original: Lang,
  page: Lang,
  reading: readonly Lang[],
  available: readonly Lang[],
  asked?: Lang | 'original' | null,
): VersionChoice {
  const has = (l: Lang): boolean => l === original || available.includes(l);
  const reads = (l: Lang): boolean => l === page || reading.includes(l);
  if (asked === 'original') return { show: null, readable: reads(original) };
  if (asked && has(asked)) return { show: asked === original ? null : asked, readable: reads(asked) };
  for (const l of [page, ...reading]) if (has(l)) return { show: l === original ? null : l, readable: true };
  return { show: null, readable: false };
}
