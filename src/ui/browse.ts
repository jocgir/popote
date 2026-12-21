// Going from one recipe to the next of the list it was opened from: a category, every recipe, search results, a
// filter, the latest recipes, Explore. The lists save what they show (ids and titles in order, and for a paged list
// how to load more); the recipe page offers the previous and next ones. On a touch screen, a swipe: the page follows
// the finger, the neighbour's title and place show at the edge, and the new recipe slides in. With a mouse, ‹ › in
// the row of actions and the arrow keys. Moving replaces the address, so « back » still returns to the list.
import type { ListView, RecipeCard } from '../../shared/api.ts';
import { api } from './api.ts';
import { esc } from './dom.ts';

const KEY = 'popote.browse';
const SLIDE = 'popote.slide';

/** A list as it was shown: its recipes in order with their titles, and for a paged list (/api/recipes?…), the query and next cursor. */
export interface Browse { ids: string[]; titles?: Record<string, string>; query?: string | null; next?: string | null }

/** Saves the list being shown (kept for the tab only). */
export function setBrowse(list: Pick<RecipeCard, 'id' | 'title'>[], more: { query?: string; next?: string | null } = {}): void {
  const b: Browse = { ids: list.map(r => r.id), titles: Object.fromEntries(list.map(r => [r.id, r.title])), ...more };
  save(b);
}
const save = (b: Browse): void => { try { sessionStorage.setItem(KEY, JSON.stringify(b)); } catch { /* private mode: no browsing */ } };
const getBrowse = (): Browse | null => {
  try { const b = JSON.parse(sessionStorage.getItem(KEY) || 'null'); return b && Array.isArray(b.ids) ? b : null; } catch { return null; }
};

/** A neighbour: its id and title (empty if unknown). */
export interface Near { id: string; title: string }
/** Where a recipe stands in the list it came from: its neighbours, and its place (« 3 / 24 », the total once all are loaded). */
export interface Place { prev: Near | null; next: Near | null; index: number; total: number | null }

/** The recipe's place in the saved list, loading the list's next page when it is the last one loaded; null if not in it. */
export async function placeOf(id: string): Promise<Place | null> {
  const b = getBrowse();
  if (!b) return null;
  let i = b.ids.indexOf(id);
  if (i < 0) return null;
  if (i === b.ids.length - 1 && b.query && b.next) {
    try {
      const more = await api<ListView>('GET', `/recipes?${b.query}&cursor=${encodeURIComponent(b.next)}`);
      const add = more.recipes.filter(r => !b.ids.includes(r.id));
      b.ids = [...b.ids, ...add.map(r => r.id)];
      b.titles = { ...b.titles, ...Object.fromEntries(add.map(r => [r.id, r.title])) };
      b.next = more.next;
      save(b);
      i = b.ids.indexOf(id);
    } catch { /* offline: the end of what is loaded */ }
  }
  const near = (x: string | undefined): Near | null => x ? { id: x, title: b.titles?.[x] || '' } : null;
  return { prev: near(b.ids[i - 1]), next: near(b.ids[i + 1]), index: i + 1, total: b.next ? null : b.ids.length };
}

/** « 3 / 24 », or « 3 » while the list's end is not loaded. */
export const placeText = (index: number, total: number | null): string => total ? `${index} / ${total}` : String(index);

const still = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Opens a neighbour in place of this recipe: « back » returns to the list, not to each recipe seen. */
export function openRecipe(id: string, from?: 'next' | 'prev'): void {
  if (from) try { sessionStorage.setItem(SLIDE, from); } catch { /* no slide-in */ }
  location.replace('#r=' + encodeURIComponent(id));
}

/** On a recipe page just opened by a swipe or ‹ ›, slides it in from the side it came from. */
export function slideIn(root: HTMLElement): void {
  let from: string | null = null;
  try { from = sessionStorage.getItem(SLIDE); sessionStorage.removeItem(SLIDE); } catch { /* none */ }
  if (from && !still()) root.classList.add(from === 'next' ? 'in-next' : 'in-prev');
}

/**
 * Wires the keys and swipes of a recipe page to its neighbours. A swipe starts once the finger moves mostly sideways;
 * the page then follows it (held back where there is no neighbour), and a hint at the edge names the recipe that comes.
 * Let go past a quarter of the screen, or with a quick flick, and the page leaves; otherwise it comes back. Keys are
 * ignored while typing, with a modifier, or with a dialog open; neither works in cooking mode. Returns the unwiring.
 */
export function wireBrowse(root: HTMLElement, p: Place, labels: { prev: string; next: string }): () => void {
  const cooking = (): boolean => document.body.classList.contains('cook');
  const go = (n: Near | null, side: 'next' | 'prev'): void => { if (n && !cooking()) openRecipe(n.id, side); };
  const typing = (t: EventTarget | null): boolean => t instanceof HTMLElement && !!t.closest('input, textarea, select, [contenteditable], dialog');
  const onKey = (e: KeyboardEvent): void => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || typing(e.target) || document.querySelector('dialog[open]')) return;
    if (e.key === 'ArrowLeft' && p.prev) { e.preventDefault(); go(p.prev, 'prev'); }
    else if (e.key === 'ArrowRight' && p.next) { e.preventDefault(); go(p.next, 'next'); }
  };

  // The hint at the edge: which recipe comes, and its place.
  const hint = document.createElement('div');
  hint.className = 'swhint';
  hint.setAttribute('aria-hidden', 'true');
  document.body.append(hint);
  const showHint = (dx: number): void => {
    const side = dx < 0 ? 'next' : 'prev', n = p[side];
    hint.className = `swhint ${side}${n ? '' : ' none'}`;
    hint.innerHTML = n ? `<small>${esc(side === 'next' ? labels.next : labels.prev)} · ${placeText(p.index + (side === 'next' ? 1 : -1), p.total)}</small>
      <b>${esc(n.title)}</b>` : '';
    hint.style.opacity = String(n ? Math.min(1, Math.abs(dx) / 90) : 0);
  };

  let x0 = 0, y0 = 0, t0 = 0, dx = 0, state: 'idle' | 'maybe' | 'drag' | 'scroll' = 'idle';
  const start = (e: TouchEvent): void => {
    if (e.touches.length !== 1 || typing(e.target) || cooking()) { state = 'idle'; return; }
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now(); dx = 0; state = 'maybe';
    root.style.transition = '';
  };
  const move = (e: TouchEvent): void => {
    if (state === 'idle' || state === 'scroll') return;
    const t = e.touches[0], mx = t.clientX - x0, my = t.clientY - y0;
    if (state === 'maybe') {
      if (Math.abs(mx) < 10 && Math.abs(my) < 10) return;
      state = Math.abs(mx) > Math.abs(my) * 1.5 ? 'drag' : 'scroll';
      if (state === 'scroll') return;
    }
    e.preventDefault();
    // Held back where there is nothing to go to.
    dx = p[mx < 0 ? 'next' : 'prev'] ? mx : mx * 0.25;
    root.style.transform = `translateX(${dx}px)`;
    root.style.opacity = String(1 - Math.min(0.4, Math.abs(dx) / innerWidth));
    showHint(mx);
  };
  const end = (): void => {
    if (state !== 'drag') { state = 'idle'; return; }
    state = 'idle';
    const side = dx < 0 ? 'next' : 'prev', n = p[side];
    const fast = Math.abs(dx) > 50 && Math.abs(dx) / Math.max(1, Date.now() - t0) > 0.5;
    root.style.transition = still() ? '' : 'transform .18s ease-out, opacity .18s ease-out';
    if (n && (Math.abs(dx) > innerWidth / 4 || fast)) {
      root.style.transform = `translateX(${dx < 0 ? -innerWidth : innerWidth}px)`;
      root.style.opacity = '0';
      setTimeout(() => go(n, side), still() ? 0 : 170);
    } else {
      root.style.transform = '';
      root.style.opacity = '';
      hint.style.opacity = '0';
    }
  };
  document.addEventListener('keydown', onKey);
  root.addEventListener('touchstart', start, { passive: true });
  root.addEventListener('touchmove', move, { passive: false });
  root.addEventListener('touchend', end, { passive: true });
  root.addEventListener('touchcancel', end, { passive: true });
  const off = (): void => {
    document.removeEventListener('keydown', onKey);
    root.removeEventListener('touchstart', start);
    root.removeEventListener('touchmove', move);
    root.removeEventListener('touchend', end);
    root.removeEventListener('touchcancel', end);
    hint.remove();
    removeEventListener('hashchange', off);
  };
  addEventListener('hashchange', off);
  return off;
}
