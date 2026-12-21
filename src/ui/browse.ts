// Going from one recipe to the next of the list it was opened from: a category, every recipe, search results, a
// filter, the latest recipes, Explore. The lists save what they show (ids in order, and for a paged list how to load
// more); the recipe page offers the previous and next ones: a swipe left or right on a phone or tablet, the arrow keys
// on a computer, and two buttons. Moving replaces the address, so « back » still returns to the list.
import type { ListView } from '../../shared/api.ts';
import { api } from './api.ts';

const KEY = 'popote.browse';

/** A list as it was shown: its recipes in order, and for a paged list (/api/recipes?…), the query and next cursor. */
export interface Browse { ids: string[]; query?: string | null; next?: string | null; title?: string }

/** Saves the list being shown (kept for the tab only). */
export function setBrowse(b: Browse): void {
  try { sessionStorage.setItem(KEY, JSON.stringify(b)); } catch { /* private mode: no browsing */ }
}
const getBrowse = (): Browse | null => {
  try { const b = JSON.parse(sessionStorage.getItem(KEY) || 'null'); return b && Array.isArray(b.ids) ? b : null; } catch { return null; }
};

/** Where a recipe stands in the list it came from: its neighbours, and its place (« 3 / 24 », the total once all are loaded). */
export interface Place { prev: string | null; next: string | null; index: number; total: number | null }

/** The recipe's place in the saved list, loading the list's next page when it is the last one loaded; null if not in it. */
export async function placeOf(id: string): Promise<Place | null> {
  const b = getBrowse();
  if (!b) return null;
  let i = b.ids.indexOf(id);
  if (i < 0) return null;
  if (i === b.ids.length - 1 && b.query && b.next) {
    try {
      const more = await api<ListView>('GET', `/recipes?${b.query}&cursor=${encodeURIComponent(b.next)}`);
      b.ids = [...b.ids, ...more.recipes.map(r => r.id).filter(x => !b.ids.includes(x))];
      b.next = more.next;
      setBrowse(b);
      i = b.ids.indexOf(id);
    } catch { /* offline: the end of what is loaded */ }
  }
  return { prev: b.ids[i - 1] ?? null, next: b.ids[i + 1] ?? null, index: i + 1, total: b.next ? null : b.ids.length };
}

/** Opens a neighbour in place of this recipe: « back » returns to the list, not to each recipe seen. */
export const openRecipe = (id: string): void => { location.replace('#r=' + encodeURIComponent(id)); };

/**
 * Wires the keys and swipes of a recipe page to its neighbours. A swipe is a mostly horizontal move of 60 px or more,
 * not on a field; the keys are ignored while typing, with a modifier, or with a dialog open; neither works in cooking
 * mode. Returns the unwiring.
 */
export function wireBrowse(root: HTMLElement, p: Place): () => void {
  // Not while cooking: a hand on the screen should not leave the recipe.
  const go = (to: string | null): void => { if (to && !document.body.classList.contains('cook')) openRecipe(to); };
  const typing = (t: EventTarget | null): boolean => t instanceof HTMLElement && !!t.closest('input, textarea, select, [contenteditable], dialog');
  const onKey = (e: KeyboardEvent): void => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || typing(e.target) || document.querySelector('dialog[open]')) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(p.prev); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); go(p.next); }
  };
  let x0 = 0, y0 = 0, t0 = 0, on = false;
  const start = (e: TouchEvent): void => {
    on = e.touches.length === 1 && !typing(e.target);
    if (on) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now(); }
  };
  const end = (e: TouchEvent): void => {
    if (!on) return;
    on = false;
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 2 || Date.now() - t0 > 800) return;
    // Left shows the next one (like turning a page), right the previous one.
    go(dx < 0 ? p.next : p.prev);
  };
  document.addEventListener('keydown', onKey);
  root.addEventListener('touchstart', start, { passive: true });
  root.addEventListener('touchend', end, { passive: true });
  const off = (): void => {
    document.removeEventListener('keydown', onKey);
    root.removeEventListener('touchstart', start);
    root.removeEventListener('touchend', end);
    removeEventListener('hashchange', off);
  };
  addEventListener('hashchange', off);
  return off;
}
