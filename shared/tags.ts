// Choosing a recipe's categories in the editor (src/ui/tagpicker.ts): which existing categories match what is typed,
// by their label in the page's language or as written, accents and case aside, and when « Create » is offered.
import { LIMITS } from './recipe.ts';

/** A suggestion: an existing category (its tag), or creating one from the text typed. */
export type TagOption = { tag: string } | { create: string };

/** Text for matching: no accents, lowercase, spaces tidied (« Crème brûlée » → « creme brulee »). */
export const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Suggestions for what is typed, `chosen` aside: the categories whose label or tag contains it (those starting with it
 * first, then the most used), at most `max`; then « Create » when no category is exactly that. With nothing typed, the
 * most used ones.
 */
export function suggest(query: string, chosen: string[], tags: Record<string, number>, label: (t: string) => string,
  cmp: (a: string, b: string) => number = (a, b) => a.localeCompare(b), max = 8): TagOption[] {
  const q = fold(query), taken = new Set(chosen);
  const rank = (t: string): number => {
    if (!q) return 1;
    const names = [fold(label(t)), fold(t)];
    if (names.some(n => n === q)) return 0;
    if (names.some(n => n.startsWith(q))) return 1;
    if (names.some(n => n.split(/[ '’-]/).some(w => w.startsWith(q)))) return 2;
    return names.some(n => n.includes(q)) ? 3 : -1;
  };
  const found = Object.keys(tags).filter(t => !taken.has(t)).map(t => ({ t, r: rank(t) })).filter(x => x.r >= 0)
    .sort((a, b) => a.r - b.r || (tags[b.t] ?? 0) - (tags[a.t] ?? 0) || cmp(label(a.t), label(b.t))).slice(0, max);
  const out: TagOption[] = found.map(x => ({ tag: x.t }));
  const exact = Object.keys(tags).some(t => fold(label(t)) === q || fold(t) === q) || chosen.some(t => fold(label(t)) === q || fold(t) === q);
  if (q && !exact && query.trim().length <= LIMITS.tag) out.push({ create: query.trim().replace(/\s+/g, ' ') });
  return out;
}

/** An existing category a text names (by label or as written, accents and case aside), else null. */
export function existing(text: string, tags: Record<string, number>, label: (t: string) => string): string | null {
  const q = fold(text);
  return Object.keys(tags).find(t => fold(t) === q) ?? Object.keys(tags).find(t => fold(label(t)) === q) ?? null;
}
