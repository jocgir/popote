// Going from one recipe to the next of the list it was opened from: a category, every recipe, search results, a
// filter, the latest recipes, Explore. The lists save what they show (ids and titles in order, and for a paged list
// how to load more); the recipe page offers the previous and next ones, going round from the last to the first. On a
// touch screen, a swipe: the page follows the finger with the neighbour drawn beside it, as it will look. With a mouse,
// ‹ › at the page's top right and the arrow keys; Home and End go to the list's first and last. Then the new recipe takes
// the other's place where it is, with a short fade. Moving replaces the address, so « back » still returns to the list.
import type { ListNames, ListView, RecipeCard } from '../../shared/api.ts';
import { api } from './api.ts';
import { app, esc, toast } from './dom.ts';

const KEY = 'popote.browse';

/** A list as it was shown: its recipes in order with their titles, and for a paged list (/api/recipes?…), the query and next cursor. */
export interface Browse {
  ids: string[];
  titles?: Record<string, string>;
  query?: string | null;
  next?: string | null;
  back?: Back;
}
/** The list's address (its hash, without #) and name, for the recipe page's link back to it. */
export interface Back {
  hash: string;
  label: string;
}

/** Saves the list being shown (kept for the tab only). */
export function setBrowse(list: Pick<RecipeCard, 'id' | 'title'>[], more: { query?: string; next?: string | null } = {}): void {
  // The list is the page being shown: its address, and its name from the page's title (« Desserts · Popote »).
  const back = { hash: location.hash.replace(/^#/, ''), label: document.title.split(' · ')[0] };
  const b: Browse = { ids: list.map(r => r.id), titles: Object.fromEntries(list.map(r => [r.id, r.title])), ...more, back };
  save(b);
}
const save = (b: Browse): void => {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(b));
  } catch {
    /* private mode: no browsing */
  }
};
const getBrowse = (): Browse | null => {
  try {
    const b = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    return b && Array.isArray(b.ids) ? b : null;
  } catch {
    return null;
  }
};

/** Titles of the saved list translated since it was shown (titles.ts). */
export function retitle(titles: Record<string, string>): void {
  const b = getBrowse();
  if (b?.titles && b.ids.some(id => titles[id]))
    save({ ...b, titles: { ...b.titles, ...Object.fromEntries(Object.entries(titles).filter(([id]) => b.ids.includes(id))) } });
}

/** The list a recipe was opened from, if it is in it: for « ‹ Desserts » on its page. */
export function backOf(id: string): Back | null {
  const b = getBrowse();
  return b?.back && b.ids.includes(id) ? b.back : null;
}

// Where the recipes being read were entered from: the page before the first of them (moving between recipes
// replaces the address, so that page is the one before in the history).
let entered: string | null = null;
addEventListener('hashchange', e => {
  const isRecipe = (u: string): boolean => /[#&]r=/.test(new URL(u).hash);
  if (isRecipe(e.newURL) && !isRecipe(e.oldURL)) entered = new URL(e.oldURL).hash.replace(/^#/, '');
  else if (!isRecipe(e.newURL)) entered = null;
});

/** Back to the list: through the history when the list is the page before (it stays as it was), else to its address. */
export function goBack(b: Back): void {
  if (entered !== null && entered === b.hash) history.back();
  else location.hash = b.hash;
}

/** A neighbour: its id, title (empty if unknown) and place in the list. */
export interface Near {
  id: string;
  title: string;
  index: number;
}
/** Where a recipe stands in the list it came from: its id and neighbours, its place (« 3 / 24 », the total once all are loaded), and the list's first recipe. */
export interface Place {
  id: string;
  prev: Near | null;
  next: Near | null;
  index: number;
  total: number | null;
  first: string;
}

/**
 * Adds the list's next page to what is saved: the next cards, or with `names` the ids and titles of all that remains
 * (up to 1000 at a time). The cards are read ahead: nobody sees them yet, so their titles are not translated. Not saved if another list was opened, or this one loaded further, in the meantime.
 */
async function loadNext(b: Browse, names = false): Promise<void> {
  const from = b.next;
  if (!b.query || !from) return;
  const more = await api<ListView | ListNames>(
    'GET',
    `/recipes?${b.query}&cursor=${encodeURIComponent(from)}${names ? '&names=1' : '&ahead=1'}`,
  );
  const have = new Set(b.ids),
    add = more.recipes.filter(r => !have.has(r.id));
  b.ids = [...b.ids, ...add.map(r => r.id)];
  b.titles = { ...b.titles, ...Object.fromEntries(add.map(r => [r.id, r.title])) };
  b.next = more.next;
  const now = getBrowse();
  if (now?.query === b.query && now.next === from) save(b);
}

/** The last recipe of the saved list, loading what remains of it first (its names only: one request, but for a huge list). */
export async function lastOf(): Promise<string | null> {
  const b = getBrowse();
  if (!b) return null;
  while (b.query && b.next) await loadNext(b, true);
  return b.ids.at(-1) ?? null;
}

/** The recipe's place in the saved list as it is loaded so far; null if not in it. */
export function placeNow(id: string): Place | null {
  const b = getBrowse();
  return b && placeIn(b, id);
}

/** The recipe's place in the saved list, loading the list's next page when it is the last one loaded; null if not in it. */
export async function placeOf(id: string): Promise<Place | null> {
  const b = getBrowse();
  if (!b) return null;
  if (b.ids.at(-1) === id && b.query && b.next) {
    try {
      await loadNext(b);
    } catch {
      /* offline: the end of what is loaded */
    }
  }
  return placeIn(b, id);
}

function placeIn(b: Browse, id: string): Place | null {
  const i = b.ids.indexOf(id);
  if (i < 0) return null;
  // Round from the last to the first and back, once the whole list is known (a paged list's end may not be loaded).
  const n = b.ids.length,
    whole = !b.next && n > 1;
  const near = (j: number): Near | null => {
    const k = whole ? (j + n) % n : j;
    return k >= 0 && k < n && k !== i ? { id: b.ids[k], title: b.titles?.[b.ids[k]] || '', index: k + 1 } : null;
  };
  return { id, prev: near(i - 1), next: near(i + 1), index: i + 1, total: b.next ? null : n, first: b.ids[0] };
}

/** « 3 / 24 », or « 3 » while the list's end is not loaded. */
export const placeText = (index: number, total: number | null): string => (total ? `${index} / ${total}` : String(index));

const still = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * How a recipe asked for from another one shows. A swipe: `shown`, its drawing is already in place, or `next` / `prev`,
 * it slides in from that side (it could not be drawn beforehand). Keys, or ‹ ›: in place of the other, with a short
 * `fade`, or at once (`cut`: going fast, or reduced motion; `held`: a key held down).
 */
export type Arrival = 'next' | 'prev' | 'shown' | 'fade' | 'cut' | 'held';
/** Another recipe asked for within this time, in milliseconds, is going fast: no fade. */
export const FAST = 500;
/** Once a key held down stops, the time before the neighbours are fetched, in milliseconds. */
const SETTLE = 300;

let arrival: { id: string; how: Arrival } | null = null,
  asked = 0;

/**
 * Opens a neighbour in place of this recipe: « back » returns to the list, not to each recipe seen. `by` says what
 * asked for it: a swipe (its side, or `shown`), or a key or ‹ › (`press`, or `held` when the key is repeating).
 */
export function openRecipe(id: string, by: 'next' | 'prev' | 'shown' | 'press' | 'held'): void {
  const fast = Date.now() - asked < FAST;
  asked = Date.now();
  arrival = { id, how: by !== 'press' ? by : fast || still() ? 'cut' : 'fade' };
  location.replace('#r=' + encodeURIComponent(id));
}

/** How the recipe being opened shows, if it was asked for from another one. Asked for another page: forgotten. */
export function arriving(id: string | null): Arrival | null {
  if (arrival?.id !== id) arrival = null;
  return arrival?.how ?? null;
}
/** The recipe takes the other's place where it is (keys, ‹ ›): the page stays as it is until the new one is drawn. */
export const inPlace = (how: Arrival | null): boolean => how === 'fade' || how === 'cut' || how === 'held';

/**
 * Draws a recipe page (`draw`) over the one shown, the way it was asked for: `root` gives the page's <main>. The
 * keyboard's focus stays on ‹ or › if it was there.
 */
export function arrive(how: Arrival | null, root: () => HTMLElement | null, draw: () => void): void {
  arrival = null;
  const old = how === 'fade' ? root() : null,
    at = old?.getBoundingClientRect().top ?? 0;
  const focused = document.activeElement?.closest('.rnav button')?.id;
  dissolved();
  draw();
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
  if (inPlace(how)) scrollTo(0, 0);
  if (old) dissolve(old, at);
  else if (how === 'next' || how === 'prev') if (!still()) root()?.classList.add(how === 'next' ? 'in-next' : 'in-prev');
}

let dissolved = (): void => {};
/** The page just replaced, kept over the new one where it was while it fades out: no blank between the two. */
function dissolve(old: HTMLElement, at: number): void {
  const el = document.createElement('div');
  el.className = 'was';
  el.setAttribute('aria-hidden', 'true');
  el.inert = true;
  el.style.top = at + 'px';
  old.querySelectorAll('[id]').forEach(x => x.removeAttribute('id'));
  el.append(old);
  document.body.append(el);
  const timer = setTimeout(() => dissolved(), 400);
  dissolved = () => {
    clearTimeout(timer);
    el.remove();
    dissolved = () => {};
  };
  el.onanimationend = e => {
    if (e.target === el) dissolved();
  };
}

/**
 * When to fetch a recipe's neighbours: now, or with a key held down once it stops, so that the recipes passed fetch
 * none. False if the reader is then elsewhere (`here`).
 */
export async function settled(how: Arrival | null, here: () => boolean): Promise<boolean> {
  if (how === 'held') await new Promise(r => setTimeout(r, SETTLE));
  return here();
}

/**
 * Wires the keys and swipes of a recipe page to its neighbours. A swipe starts once the finger moves mostly sideways;
 * the page then follows it with the neighbour beside it, drawn by `peek` beforehand (its photo loaded too), or its
 * title at the edge if it could not be drawn. Where there is no neighbour the page is held back. Let go past a quarter
 * of the screen, or with a quick flick, and the neighbour takes the page's place; otherwise the page comes back. Home
 * and End go to the list's first and last recipes, and are left to the browser (the page's top and bottom) there. Keys
 * are ignored while typing, with a modifier, or with a dialog open; neither works in cooking mode. Returns the unwiring.
 */
export function wireBrowse(
  root: HTMLElement,
  p: Place,
  labels: { prev: string; next: string },
  peek?: (id: string) => Promise<string | null>,
): () => void {
  const cooking = (): boolean => document.body.classList.contains('cook');
  const go = (id: string, e: KeyboardEvent): void => {
    if (!cooking()) openRecipe(id, e.repeat ? 'held' : 'press');
  };
  const typing = (t: EventTarget | null): boolean =>
    t instanceof HTMLElement && !!t.closest('input, textarea, select, [contenteditable], dialog');
  const busy = (): boolean => cooking() || !!document.querySelector('dialog[open]');
  // To the last recipe, once the rest of the list is loaded; not if the reader went elsewhere or started something else.
  let ending = false,
    left = false;
  const toLast = async (): Promise<void> => {
    if (ending) return;
    ending = true;
    try {
      const id = await lastOf();
      if (left || busy() || typing(document.activeElement)) return;
      // This one after all (the rest of the list is gone): what the browser would have done.
      if (!id || id === p.id) scrollTo(0, document.documentElement.scrollHeight);
      else openRecipe(id, 'press');
    } catch (e) {
      if (!left) toast((e as Error).message);
    } finally {
      ending = false;
    }
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || typing(e.target) || document.querySelector('dialog[open]')) return;
    if (e.key === 'ArrowLeft' && p.prev) {
      e.preventDefault();
      go(p.prev.id, e);
    } else if (e.key === 'ArrowRight' && p.next) {
      e.preventDefault();
      go(p.next.id, e);
    } else if (cooking()) return;
    else if (e.key === 'Home' && p.index > 1) {
      e.preventDefault();
      go(p.first, e);
    }
    // Without a total, the list goes on after what is loaded.
    else if (e.key === 'End' && p.index !== p.total) {
      e.preventDefault();
      void toLast();
    }
  };

  // The neighbours as they will look, kept out of sight until a swipe; no ids (the page's own stay unique), not reachable.
  const sides: Record<'next' | 'prev', HTMLElement | null> = { next: null, prev: null };
  const touch = matchMedia('(pointer: coarse)').matches;
  if (peek && touch)
    for (const side of ['next', 'prev'] as const) {
      const n = p[side];
      if (!n || (side === 'prev' && p.next?.id === n.id && sides.next)) continue;
      void peek(n.id).then(html => {
        if (!html || !root.isConnected) return;
        const el = document.createElement('div');
        el.className = 'peek';
        el.setAttribute('aria-hidden', 'true');
        el.inert = true;
        el.innerHTML = html;
        el.querySelectorAll('[id]').forEach(x => x.removeAttribute('id'));
        document.body.append(el);
        sides[side] = el;
      });
    }
  // Two recipes in the list: the same one on both sides.
  const sideEl = (side: 'next' | 'prev'): HTMLElement | null =>
    sides[side] ?? (p.next?.id === p.prev?.id ? (sides.next ?? sides.prev) : null);

  // Without a drawing: which recipe comes, and its place, at the edge.
  const hint = document.createElement('div');
  hint.className = 'swhint';
  hint.setAttribute('aria-hidden', 'true');
  document.body.append(hint);

  let x0 = 0,
    y0 = 0,
    t0 = 0,
    dx = 0,
    top = 0,
    state: 'idle' | 'maybe' | 'drag' | 'scroll' = 'idle';
  let shown: HTMLElement | null = null,
    leaving: HTMLElement | null = null;
  const place = (side: 'next' | 'prev', d: number): void => {
    const el = sideEl(side),
      n = p[side];
    if (shown && shown !== el) shown.style.visibility = 'hidden';
    shown = el;
    if (el && n) {
      el.style.top = top + 'px';
      el.style.visibility = 'visible';
      el.style.transform = `translateX(${(side === 'next' ? innerWidth : -innerWidth) + d}px)`;
      hint.style.opacity = '0';
    } else {
      hint.className = `swhint ${side}${n ? '' : ' none'}`;
      hint.innerHTML = n
        ? `<small>${esc(side === 'next' ? labels.next : labels.prev)} · ${placeText(n.index, p.total)}</small><b>${esc(n.title)}</b>`
        : '';
      hint.style.opacity = String(n ? Math.min(1, Math.abs(d) / 90) : 0);
    }
  };
  const clear = (): void => {
    document.documentElement.classList.remove('swiping');
    for (const el of [sides.next, sides.prev])
      if (el) {
        el.style.transition = '';
        el.style.visibility = 'hidden';
      }
    hint.style.opacity = '0';
  };

  const start = (e: TouchEvent): void => {
    if (e.touches.length !== 1 || typing(e.target) || cooking()) {
      state = 'idle';
      return;
    }
    x0 = e.touches[0].clientX;
    y0 = e.touches[0].clientY;
    t0 = Date.now();
    dx = 0;
    state = 'maybe';
    root.style.transition = '';
  };
  const move = (e: TouchEvent): void => {
    if (state === 'idle' || state === 'scroll') return;
    const t = e.touches[0],
      mx = t.clientX - x0,
      my = t.clientY - y0;
    if (state === 'maybe') {
      if (Math.abs(mx) < 10 && Math.abs(my) < 10) return;
      state = Math.abs(mx) > Math.abs(my) * 1.5 ? 'drag' : 'scroll';
      if (state === 'scroll') return;
      // The neighbour lines up with the top of this recipe as it is on screen.
      top = Math.max(0, root.getBoundingClientRect().top);
      document.documentElement.classList.add('swiping');
    }
    e.preventDefault();
    const side = mx < 0 ? 'next' : 'prev';
    // Held back where there is nothing to go to.
    dx = p[side] ? mx : mx * 0.25;
    root.style.transform = `translateX(${dx}px)`;
    place(side, dx);
  };
  const end = (): void => {
    if (state !== 'drag') {
      state = 'idle';
      return;
    }
    state = 'idle';
    const side = dx < 0 ? 'next' : 'prev',
      n = p[side],
      el = sideEl(side);
    const fast = Math.abs(dx) > 50 && Math.abs(dx) / Math.max(1, Date.now() - t0) > 0.5;
    const ease = still() ? '' : 'transform .2s ease-out';
    root.style.transition = ease;
    if (el) el.style.transition = ease;
    if (n && (Math.abs(dx) > innerWidth / 4 || fast)) {
      root.style.transform = `translateX(${dx < 0 ? -innerWidth : innerWidth}px)`;
      if (el) {
        el.style.transform = 'translateX(0)';
        leaving = el;
      }
      // The drawing is already in place: the new page appears where it is, without sliding in again.
      setTimeout(
        () => {
          if (!cooking()) openRecipe(n.id, el ? 'shown' : side);
        },
        still() ? 0 : 200,
      );
    } else {
      root.style.transform = '';
      if (el) el.style.transform = `translateX(${side === 'next' ? innerWidth : -innerWidth}px)`;
      setTimeout(clear, still() ? 0 : 200);
    }
  };
  document.addEventListener('keydown', onKey);
  root.addEventListener('touchstart', start, { passive: true });
  root.addEventListener('touchmove', move, { passive: false });
  root.addEventListener('touchend', end, { passive: true });
  root.addEventListener('touchcancel', end, { passive: true });
  const off = (): void => {
    if (left) return;
    left = true;
    document.removeEventListener('keydown', onKey);
    root.removeEventListener('touchstart', start);
    root.removeEventListener('touchmove', move);
    root.removeEventListener('touchend', end);
    root.removeEventListener('touchcancel', end);
    document.documentElement.classList.remove('swiping');
    // The drawing that took the page's place stays until the new page is drawn under it: no blank between the two.
    for (const el of [sides.next, sides.prev]) if (el && el !== leaving) el.remove();
    hint.remove();
    if (leaving) {
      const el = leaving;
      const gone = (): void => {
        watch.disconnect();
        el.remove();
      };
      const watch = new MutationObserver(() => requestAnimationFrame(gone));
      // Already drawn (the neighbour was fetched beforehand): gone at the next frame; else once it is.
      if (!root.isConnected) requestAnimationFrame(gone);
      else {
        watch.observe(app, { childList: true });
        setTimeout(gone, 4000);
      }
    }
    removeEventListener('hashchange', off);
  };
  addEventListener('hashchange', off);
  return off;
}
