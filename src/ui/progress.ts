// How far one is in a recipe, kept on the device: the ingredients ticked, the steps done and the servings chosen. They
// survive a reload, another recipe and closing the app, and are forgotten KEEP after the last change. Signed in, they
// also follow the person to their other devices (src/ui/sync.ts); this copy is still the one the page works from.
// No text of the recipe is kept in clear: a line is known by its place and a short hash.
import type { Lang } from 'descaps-common';
import type { Recipe } from '../../shared/api.ts';
import { KEEP, isFactor, lastChange, placed, type Lines, type Mark, type Progress } from '../../shared/progress.ts';
import { headingText, ingredientItems, isHeading, type IngredientItem } from '../../shared/recipe.ts';
import { formatIngredient } from '../../shared/units.ts';

/** What shows on the page: the numbers of the lines ticked (data-ing, data-step), and the servings if not the recipe's;
 * for a recipe without servings, how many times it is made, if not once. */
export interface Ticks {
  ings: Set<number>;
  steps: Set<number>;
  servings: number | null;
  factor?: number | null;
}
/** Where it stands with the server. */
export interface Sent {
  /** The version it had when this device last heard from it, 0 for none. */
  version: number;
  /** Something changed here since: to send. */
  unsent: boolean;
}
interface Kept extends Progress, Partial<Sent> {
  /** When it last changed, by this device's clock. */
  at: number;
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

/** What to keep of the ticks on these lines, after `before`: a line that did not change keeps its time. `clear`: all were just cleared.
 * A change is dated after all that `before` knows of, even from a device whose clock is ahead: it is the latest. */
export function progressOf(l: Lines, t: Ticks, before: Progress | null = null, clear = false): Progress {
  const now = Math.max(Date.now(), before ? lastChange(before) + 1 : 0),
    was = placed(clear ? null : before, l);
  const marks = (ids: string[], on: Set<number>, had: Map<number, Mark>): Mark[] =>
    ids.flatMap((id, n): Mark[] => {
      const m = had.get(n),
        is = on.has(n) ? 1 : 0;
      return m || is ? [[n, id, m?.[3] === is ? m[2] : now, is]] : [];
    });
  return {
    lang: l.lang,
    rev: l.rev,
    size: [l.ings.length, l.steps.length],
    ings: marks(l.ings, t.ings, was.ings),
    steps: marks(l.steps, t.steps, was.steps),
    servings: t.servings,
    ...(t.factor ? { factor: t.factor } : {}),
    servingsAt:
      t.servings === (before?.servings ?? null) && (t.factor ?? null) === (before?.factor ?? null) ? (before?.servingsAt ?? null) : now,
    cleared: clear ? now : (before?.cleared ?? null),
  };
}

/** The ticks that still hold on these lines (see placed). */
export function ticksOn(p: Progress | null, l: Lines): Ticks {
  const { ings, steps } = placed(p, l);
  const on = (marks: Map<number, Mark>): Set<number> => new Set([...marks].filter(([, m]) => m[3]).map(([n]) => n));
  return { ings: on(ings), steps: on(steps), servings: p?.servings ?? null, factor: p?.factor ?? null };
}

const isMarks = (x: unknown): boolean =>
  Array.isArray(x) && x.every(m => Array.isArray(m) && Number.isInteger(m[0]) && typeof m[1] === 'string' && Number.isFinite(m[2]));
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
    (k.servings === null || (k.servings > 0 && k.servings <= 1000)) &&
    (k.factor === undefined || isFactor(k.factor))
  );
}
/** Everything kept under a key that is still good; the rest is dropped. Throws when storage is refused. */
function readAll(key: string): Record<string, Kept> {
  const raw = localStorage.getItem(key);
  if (!raw) return {};
  let all: unknown;
  try {
    all = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!all || typeof all !== 'object') return {};
  // Kept before the servings had their date: that of the last change.
  const dated = (k: Kept): Kept => ({ ...k, servingsAt: k.servingsAt ?? (k.servings === null ? null : k.at), cleared: k.cleared ?? null });
  return Object.fromEntries(
    Object.entries(all)
      .filter(([, k]) => isKept(k))
      .map(([id, k]) => [id, dated(k)]),
  );
}
function writeAll(key: string, all: Record<string, Kept>): void {
  if (Object.keys(all).length) localStorage.setItem(key, JSON.stringify(all));
  else localStorage.removeItem(key);
}

/**
 * Whose ticks these are. Each account has its own on the device, and those made signed out are apart: nobody sees, nor
 * sends to their account, those of someone else. KEY alone is for when that is not known yet: what the device kept
 * before there were accounts here, and a first visit without a network. It goes to whoever is next known.
 */
export const KEY = 'popote.progress';
const WHO = 'popote.progress-of',
  OUT = 'out';
const keyOf = (who: string | null): string => (who === null ? KEY : `${KEY}:${who}`);
/** An account's id, OUT signed out, null when never known. Read from the device until the session answers. */
let who: string | null | undefined;
const owner = (): string | null => {
  if (who === undefined)
    try {
      who = localStorage.getItem(WHO);
    } catch {
      who = null;
    }
  return who;
};
/** The account whose ticks are shown, null signed out or when not known. */
export const ticksAccount = (): string | null => (owner() === OUT ? null : owner());
/** The session said who is signed in (null: nobody): from now on, their ticks. */
export function ticksBelongTo(account: string | null): void {
  who = account ?? OUT;
  try {
    localStorage.setItem(WHO, who);
    const loose = readAll(KEY);
    if (!Object.keys(loose).length) return;
    const theirs = readAll(keyOf(who));
    for (const [id, k] of Object.entries(loose)) if (!theirs[id] || theirs[id].at < k.at) theirs[id] = { ...k, version: 0, unsent: true };
    writeAll(keyOf(who), theirs);
    localStorage.removeItem(KEY);
  } catch {
    /* refused: nothing is kept */
  }
}

/** The last change could not be kept: what is kept is then older than the page, and must not replace what it shows. */
let failed = false;

/** What is kept for a recipe, null if nothing; undefined when what the device keeps cannot be relied on. */
export function readProgress(id: string): (Progress & Sent) | null | undefined {
  if (failed) return undefined;
  try {
    const all = readAll(keyOf(owner()));
    if (!Object.hasOwn(all, id)) return null;
    const { at: _, ...k } = all[id];
    return { ...k, version: k.version ?? 0, unsent: k.unsent ?? true };
  } catch {
    return undefined;
  }
}
/** Keeps a recipe's progress, for KEEP from `at`; nothing ever ticked and the recipe's own servings: forgets it. */
export function saveProgress(id: string, p: Progress, sent: Sent = { version: 0, unsent: true }, at: number = Date.now()): void {
  try {
    const key = keyOf(owner()),
      { [id]: _, ...others } = readAll(key);
    writeAll(key, lastChange(p) || p.servings !== null ? { ...others, [id]: { ...p, ...sent, at } } : others);
    failed = false;
  } catch {
    failed = true; // refused or full: the page works as if nothing was kept
  }
}
/** The server has this progress of an account's, as `version`; ticked again meanwhile, there is still something to send. */
export function markSent(account: string, id: string, p: Progress, version: number): void {
  try {
    const all = readAll(keyOf(account)),
      k = all[id];
    if (!k) return;
    all[id] = { ...k, version, unsent: !sameProgress(k, p) };
    writeAll(keyOf(account), all);
  } catch {
    /* refused: nothing is kept */
  }
}
/** The recipes with something to send. */
export function unsentProgress(): [string, Progress & Sent][] {
  try {
    return Object.keys(readAll(keyOf(owner()))).flatMap((id): [string, Progress & Sent][] => {
      const k = readProgress(id);
      return k?.unsent ? [[id, k]] : [];
    });
  } catch {
    return [];
  }
}
/** The two say the same of the same lines. */
export const sameProgress = (a: Progress, b: Progress): boolean => bare(a) === bare(b);
const bare = (p: Progress): string => JSON.stringify(progressAlone(p));
/** A recipe's progress without what only this device needs, for the server. */
export const progressAlone = ({ lang, rev, size, ings, steps, servings, factor, servingsAt, cleared }: Progress): Progress => ({
  lang,
  rev,
  size,
  ings,
  steps,
  servings,
  ...(factor ? { factor } : {}),
  servingsAt,
  cleared,
});
/** Drops what is too old, whoever's it is, when the app starts. */
export function forgetOld(): void {
  try {
    for (const key of Object.keys(localStorage)) if (key === KEY || key.startsWith(KEY + ':')) writeAll(key, readAll(key));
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
    if (e.key === keyOf(owner()) || e.key === null) then();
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
