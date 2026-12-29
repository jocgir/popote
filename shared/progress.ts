// How far one is in a recipe, as a device keeps it and as the server holds it for the account: what it is made of, how
// two copies merge, and what the server accepts. No text of the recipe: a line is known by its number and a short hash.
import { isLang } from 'descaps-common';
import { LIMITS } from './recipe.ts';

/** How long it is kept after the last change, in milliseconds: a recipe started one day is often finished the next. */
export const KEEP = 48 * 60 * 60 * 1000;

/** A line ticked or unticked: its number, the hash of what it says, when that was, and whether it is ticked. */
export type Mark = [number, string, number, 0 | 1];
export interface Progress {
  /** The language the lines were in. */
  lang: string;
  /** The recipe's version (its date), or null when the lines shown were not up to date with it (an older translation). */
  rev: string | null;
  /** How many ingredients and steps it had. */
  size: [number, number];
  ings: Mark[];
  steps: Mark[];
  /** The servings chosen, null for the recipe's own; and when that (or the factor) last changed. */
  servings: number | null;
  /** A recipe without servings: how many times it is made (½, 2, 3), absent for once. An older app drops it, and keeps its date. */
  factor?: number;
  servingsAt: number | null;
  /** When the ticks were last cleared: the marks are all later. */
  cleared: number | null;
}
/** A recipe as shown, its lines told apart (a hash each). */
export interface Lines {
  lang: string;
  rev: string | null;
  ings: string[];
  steps: string[];
}

/** When it last changed; 0 when it never did. */
export const lastChange = (p: Progress): number =>
  Math.max(0, p.cleared ?? 0, p.servingsAt ?? 0, ...p.ings.map(m => m[2]), ...p.steps.map(m => m[2]));

/** What is kept of these lines, by their number now. In the same language, a line is found by what it says, wherever it
 * now is. In another one, by its number, only if the recipe has not changed since. A line not found is left out. */
export function placed(p: Progress | null, l: Lines): Record<'ings' | 'steps', Map<number, Mark>> {
  const same = !!p && p.rev !== null && p.rev === l.rev && p.size[0] === l.ings.length && p.size[1] === l.steps.length;
  const find = (marks: Mark[], ids: string[]): Map<number, Mark> =>
    new Map(
      marks
        .map((m): [number, Mark] => [p!.lang === l.lang ? ids.indexOf(m[1]) : same ? m[0] : -1, m])
        .filter(([n]) => n >= 0 && n < ids.length),
    );
  return { ings: find(p?.ings ?? [], l.ings), steps: find(p?.steps ?? [], l.steps) };
}

/** The later of two changes; made at the same moment, the same one whichever copy comes first. */
const later = (a: Mark | undefined, b: Mark | undefined): Mark | undefined =>
  !a || !b ? (a ?? b) : a[2] !== b[2] ? (a[2] > b[2] ? a : b) : a[3] ? a : b;

/**
 * Two copies of a recipe's progress made one, on the lines shown now: line by line, the latest change wins, and a
 * clearing wins over all that is older than it. The order of the two does not matter. With one copy, it is only put on
 * these lines.
 */
export function mergeProgress(l: Lines, a: Progress | null, b: Progress | null = null): Progress {
  const cleared = Math.max(a?.cleared ?? 0, b?.cleared ?? 0),
    [x, y] = [placed(a, l), placed(b, l)];
  const marks = (ids: string[], p: Map<number, Mark>, q: Map<number, Mark>): Mark[] =>
    ids.flatMap((id, n): Mark[] => {
      const m = later(p.get(n), q.get(n));
      return m && m[2] > cleared ? [[n, id, m[2], m[3]]] : [];
    });
  const at = (p: Progress | null): number => p?.servingsAt ?? 0;
  // The same date with and without a factor: an older app dropped it.
  const more = (a?.servings ?? 0) - (b?.servings ?? 0) || (a?.factor ?? 0) - (b?.factor ?? 0);
  const s = at(a) !== at(b) ? (at(a) > at(b) ? a : b) : more >= 0 ? a : b;
  return {
    lang: l.lang,
    rev: l.rev,
    size: [l.ings.length, l.steps.length],
    ings: marks(l.ings, x.ings, y.ings),
    steps: marks(l.steps, x.steps, y.steps),
    servings: s?.servings ?? null,
    ...(s?.factor ? { factor: s.factor } : {}),
    servingsAt: s?.servingsAt ?? null,
    cleared: cleared || null,
  };
}

/** Clocks a little ahead are left alone, in milliseconds. */
const AHEAD = 60 * 1000;
/**
 * The dates of a clock that is ahead, brought back to `now`: a change dated next year must not win until then, nor be
 * kept until then. The marks stay later than the clearing they came after.
 */
export function notAhead(p: Progress, now: number): Progress {
  if (lastChange(p) <= now + AHEAD) return p;
  const back = (t: number): number => Math.min(t, now);
  const marks = (ms: Mark[]): Mark[] => ms.map(([n, id, t, on]) => [n, id, back(t), on]);
  return {
    ...p,
    ings: marks(p.ings),
    steps: marks(p.steps),
    servingsAt: p.servingsAt === null ? null : back(p.servingsAt),
    cleared: p.cleared === null ? null : Math.min(p.cleared, now - 1),
  };
}

/** How many times a recipe may be made at once, by tapping « ÷2 · ×2 · ×3 ». */
export const LEAST_TIMES = 1 / 8;
export const MOST_TIMES = 24;
export const isFactor = (x: unknown): x is number => typeof x === 'number' && x > 0 && x <= MOST_TIMES;
const isTime = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) > 0;
/**
 * What a device sent, checked and rebuilt field by field, so that nothing else is ever kept: null when it is not a
 * recipe's progress. Its size is bounded by the lines a recipe may have.
 */
export function cleanProgress(raw: unknown, now: number): Progress | null {
  const p = raw as Partial<Record<keyof Progress, unknown>> | null;
  if (!p || typeof p !== 'object' || !isLang(p.lang) || !Array.isArray(p.size)) return null;
  if (p.rev !== null && !(typeof p.rev === 'string' && /^\d{4}-[\dT:.Z-]{6,25}$/.test(p.rev))) return null;
  const [ni, ns] = p.size as unknown[];
  const isCount = (x: unknown, max: number): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= max;
  if (!isCount(ni, LIMITS.ingredients) || !isCount(ns, LIMITS.steps)) return null;
  const marks = (x: unknown, size: number): Mark[] | null => {
    if (!Array.isArray(x) || x.length > size) return null;
    const out: Mark[] = [],
      seen = new Set<number>();
    for (const m of x) {
      if (!Array.isArray(m)) return null;
      const [n, id, t, on] = m as unknown[];
      if (!isCount(n, size - 1) || seen.has(n) || typeof id !== 'string' || !/^[0-9a-z]{1,11}$/.test(id) || !isTime(t)) return null;
      if (on !== 0 && on !== 1) return null;
      seen.add(n);
      out.push([n, id, t, on]);
    }
    return out;
  };
  const ings = marks(p.ings, ni),
    steps = marks(p.steps, ns);
  if (!ings || !steps) return null;
  const { servings, servingsAt, cleared, factor } = p;
  if (servings !== null && !(typeof servings === 'number' && servings > 0 && servings <= LIMITS.servings)) return null;
  if (factor !== undefined && !isFactor(factor)) return null;
  if ((servingsAt !== null && !isTime(servingsAt)) || (cleared !== null && !isTime(cleared))) return null;
  return notAhead(
    {
      lang: p.lang,
      rev: p.rev as string | null,
      size: [ni, ns],
      ings,
      steps,
      servings,
      ...(factor ? { factor } : {}),
      servingsAt,
      cleared,
    },
    now,
  );
}
