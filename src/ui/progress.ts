// How far one is in a recipe, kept on the device: the ingredients ticked, the steps done and the servings chosen. They
// survive a reload, another recipe and closing the app, and are forgotten KEEP after the last change. Nothing is sent to
// the server. No text of the recipe is kept in clear: a line is known by its place and a short hash.
import type { Lang } from 'descaps-common';
import type { Recipe } from '../../shared/api.ts';
import { headingText, ingredientItems, isHeading, type IngredientItem } from '../../shared/recipe.ts';
import { formatIngredient } from '../../shared/units.ts';

export const KEY = 'popote.progress';
/** How long it is kept after the last change, in milliseconds. */
export const KEEP = 12 * 60 * 60 * 1000;

/** What shows on the page: the numbers of the lines ticked (data-ing, data-step), and the servings if not the recipe's. */
export interface Ticks {
  ings: Set<number>;
  steps: Set<number>;
  servings: number | null;
}
/** A line ticked: its number, and the hash of what it says. */
type Mark = [number, string];
/** The same, as it is kept. */
export interface Progress {
  /** The language the lines were in. */
  lang: string;
  /** The recipe's version (its date), or null when the lines shown were not up to date with it (an older translation). */
  rev: string | null;
  /** How many ingredients and steps it had. */
  size: [number, number];
  ings: Mark[];
  steps: Mark[];
  servings: number | null;
}
interface Kept extends Progress {
  /** When it last changed. */
  at: number;
}
/** A recipe as shown, its lines told apart. */
export interface Lines {
  lang: string;
  rev: string | null;
  ings: string[];
  steps: string[];
}

/** 53 bits (cyrb53): enough to tell a recipe's lines apart; no secret depends on it. */
function hash(s: string): string {
  let a = 0xdeadbeef,
    b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/**
 * A hash per line: what it says, under which heading (the salt of the dough is not that of the sauce), and for one
 * written twice there, which of how many it is: with one of them gone, the other is not taken for it.
 */
function idsOf(lines: { text: string; under: string }[]): string[] {
  const keys = lines.map(l => `${l.under}\n${l.text}`),
    seen = new Map<string, number>();
  return keys.map(key => {
    const k = (seen.get(key) ?? 0) + 1;
    seen.set(key, k);
    return hash(`${key}\n${k}/${keys.filter(x => x === key).length}`);
  });
}

/** The recipe's lines that can be ticked, numbered as the page numbers them; `lang`: the language its units are written in. */
export function linesOf(r: Pick<Recipe, 'ingredients' | 'steps' | 'updated' | 'version'>, lang: Lang): Lines {
  const ings: { text: string; under: string }[] = [],
    steps: { text: string; under: string }[] = [];
  let under = '';
  const walk = (items: IngredientItem[]): void => {
    for (const it of items)
      if (it.kind === 'heading') under = headingText(it.text);
      else if (it.kind === 'choice') it.options.forEach(walk);
      else if (it.kind === 'line')
        ings.push({ text: it.measure && typeof it.measure !== 'string' ? formatIngredient(it.measure, 1, lang) : it.text, under });
  };
  walk(ingredientItems(r.ingredients));
  under = '';
  for (const l of r.steps)
    if (isHeading(l)) under = headingText(l);
    else steps.push({ text: l, under });
  return { lang, rev: r.version.stale || r.version.review ? null : r.updated, ings: idsOf(ings), steps: idsOf(steps) };
}

/** What to keep of the ticks on these lines. */
export function progressOf(l: Lines, t: Ticks): Progress {
  const marks = (ids: string[], on: Set<number>): Mark[] => ids.flatMap((id, n): Mark[] => (on.has(n) ? [[n, id]] : []));
  return {
    lang: l.lang,
    rev: l.rev,
    size: [l.ings.length, l.steps.length],
    ings: marks(l.ings, t.ings),
    steps: marks(l.steps, t.steps),
    servings: t.servings,
  };
}

/**
 * The ticks that still hold on these lines. In the same language, a line is found by what it says, wherever it now is. In
 * another one, by its number, only if the recipe has not changed since. A line that is not found is not ticked.
 */
export function ticksOn(p: Progress | null, l: Lines): Ticks {
  const same = !!p && p.rev !== null && p.rev === l.rev && p.size[0] === l.ings.length && p.size[1] === l.steps.length;
  const find = (marks: Mark[], ids: string[]): Set<number> =>
    new Set(marks.map(([n, id]) => (p!.lang === l.lang ? ids.indexOf(id) : same ? n : -1)).filter(n => n >= 0 && n < ids.length));
  return { ings: find(p?.ings ?? [], l.ings), steps: find(p?.steps ?? [], l.steps), servings: p?.servings ?? null };
}

const isMarks = (x: unknown): boolean =>
  Array.isArray(x) && x.every(m => Array.isArray(m) && Number.isInteger(m[0]) && typeof m[1] === 'string');
function isKept(x: unknown): x is Kept {
  const k = x as Kept | null;
  return (
    !!k &&
    typeof k === 'object' &&
    // A date ahead of the clock (it was put right since) does not keep it for ever.
    Math.abs(Date.now() - k.at) < KEEP &&
    Array.isArray(k.size) &&
    isMarks(k.ings) &&
    isMarks(k.steps) &&
    (k.servings === null || (k.servings > 0 && k.servings <= 1000))
  );
}
/** Everything kept that is still good; the rest is dropped. Throws when storage is refused. */
function readAll(): Record<string, Kept> {
  const raw = localStorage.getItem(KEY);
  if (!raw) return {};
  let all: unknown;
  try {
    all = JSON.parse(raw);
  } catch {
    return {};
  }
  return all && typeof all === 'object' ? Object.fromEntries(Object.entries(all).filter(([, k]) => isKept(k))) : {};
}
function writeAll(all: Record<string, Kept>): void {
  if (Object.keys(all).length) localStorage.setItem(KEY, JSON.stringify(all));
  else localStorage.removeItem(KEY);
}

/** The last change could not be kept: what is kept is then older than the page, and must not replace what it shows. */
let failed = false;

/** What is kept for a recipe, null if nothing; undefined when what the device keeps cannot be relied on. */
export function readProgress(id: string): Progress | null | undefined {
  if (failed) return undefined;
  try {
    const all = readAll();
    return Object.hasOwn(all, id) ? all[id] : null;
  } catch {
    return undefined;
  }
}
/** Keeps a recipe's progress, for KEEP from now; nothing ticked and the recipe's own servings: forgets it. */
export function saveProgress(id: string, p: Progress): void {
  try {
    const { [id]: _, ...others } = readAll();
    writeAll(p.ings.length || p.steps.length || p.servings !== null ? { ...others, [id]: { ...p, at: Date.now() } } : others);
    failed = false;
  } catch {
    failed = true; // refused or full: the page works as if nothing was kept
  }
}
/** Drops what is too old, when the app starts. */
export function forgetOld(): void {
  try {
    if (localStorage.getItem(KEY)) writeAll(readAll());
  } catch {
    /* refused: nothing is kept */
  }
}

/**
 * Calls `then` when what is kept may have changed behind the page: in another tab, or while this one was away (in the
 * background, or restored by « back »). Returns the unwiring.
 */
export function onElsewhere(then: () => void): () => void {
  const stored = (e: StorageEvent): void => {
    if (e.key === KEY || e.key === null) then();
  };
  const back = (): void => {
    if (document.visibilityState === 'visible') then();
  };
  addEventListener('storage', stored);
  addEventListener('pageshow', back);
  document.addEventListener('visibilitychange', back);
  return () => {
    removeEventListener('storage', stored);
    removeEventListener('pageshow', back);
    document.removeEventListener('visibilitychange', back);
  };
}
