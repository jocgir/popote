// Putting a list in order by dragging (mouse, finger or pen): never ↑ / ↓ buttons, which take a tap per row to bring the
// last one to the top. A list is an element with data-sort="<name>"; its items are its children with data-key; each has a
// handle, grip(). The item goes to its new place as the pointer moves, and the page scrolls near the window's edges;
// letting go reports the new order to the page's handler, onSort(name, keys), and Escape puts it back. The handle is a
// button: with the keyboard, the arrow keys move the item.
// The same interface as jocgir/pep's src/ui/drag.ts, for a shared version to take its place.
import { $$, esc } from './dom.ts';

type Handler = (keys: string[], name: string) => void;
const handlers = new Map<string, Handler>();

/** A list's handler: its name is data-sort's value up to the first « : » (data-sort="items:cake" → « items »). */
export function onSort(name: string, fn: Handler): void {
  handlers.set(name, fn);
}

/** The handle of an item, labelled for screen readers (« Move: flour (2 / 9) »). */
export const grip = (label: string): string =>
  `<button type="button" class="grip" aria-label="${esc(label)}" title="${esc(label)}">⠿</button>`;

/** How near the top or the bottom of the window the page scrolls, and how much at most each time it is drawn. */
const EDGE = 80;
const SPEED = 14;

export interface Spot {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
/**
 * Where the item at `from` goes for a pointer at x, y. In a column, rows have any height: one is passed only when the
 * item, once there, is under the pointer (or before it), so that a short row and a tall one never swap back and forth.
 * In a grid: the nearest place.
 */
export function landing(spots: Spot[], from: number, x: number, y: number): number {
  const me = spots[from],
    high = me.bottom - me.top;
  let to = from;
  if (spots.every(s => Math.abs(s.left - me.left) < 1)) {
    while (to + 1 < spots.length && y > Math.max(spots[to].bottom, spots[to + 1].bottom - high)) to++;
    if (to === from) while (to > 0 && y < Math.min(spots[to].top, spots[to - 1].top + high)) to--;
    return to;
  }
  const far = spots.map(s => Math.hypot((s.left + s.right) / 2 - x, (s.top + s.bottom) / 2 - y));
  for (const [i, d] of far.entries()) if (d < far[to]) to = i;
  return to;
}

const itemsOf = (list: HTMLElement): HTMLElement[] => ([...list.children] as HTMLElement[]).filter(c => c.dataset.key !== undefined);
const report = (list: HTMLElement): void => {
  const name = list.dataset.sort!;
  handlers.get(name.split(':')[0])?.(
    itemsOf(list).map(i => i.dataset.key!),
    name,
  );
};
const parts = (t: EventTarget | null): { handle: HTMLElement; item: HTMLElement; list: HTMLElement } | null => {
  const handle = t instanceof Element ? t.closest<HTMLElement>('.grip') : null,
    item = handle?.closest<HTMLElement>('[data-key]'),
    list = item?.parentElement;
  return handle && item && list?.dataset.sort ? { handle, item, list } : null;
};
/** Puts the item at `to`. The others go around it: taken out of the page, it would lose the finger on it and the focus. */
function place(list: HTMLElement, item: HTMLElement, to: number): void {
  const all = itemsOf(list),
    from = all.indexOf(item);
  if (to > from) item.before(...all.slice(from + 1, to + 1));
  else if (to < from) item.after(...all.slice(to, from));
}
/** Keeps the field being typed in, and its cursor: a row that goes around the one held loses the focus. */
function keepFocus(): () => void {
  const el = document.activeElement as HTMLInputElement | null,
    at = el?.matches('input, textarea') ? [el.selectionStart, el.selectionEnd] : null;
  return () => {
    if (!el?.isConnected || el === document.activeElement) return;
    el.focus({ preventScroll: true });
    if (at && at[0] !== null) el.setSelectionRange(at[0], at[1]);
  };
}
let says: HTMLElement | null = null;
/** Tells a screen reader the handle's name, with its new place. */
function say(text: string): void {
  if (!says) {
    says = document.createElement('div');
    says.className = 'dragsays';
    says.setAttribute('role', 'status');
    document.body.append(says);
  }
  says.textContent = text;
}

/** What lets go of the item held, if there is one: in its new place, or back in its own. */
let letGo: ((there: boolean) => void) | null = null;

function pick(e: PointerEvent, { handle, item, list }: NonNullable<ReturnType<typeof parts>>): void {
  const was = itemsOf(list),
    first = was.indexOf(item),
    refocus = keepFocus(),
    r = item.getBoundingClientRect(),
    // In a grid, the middle of the item is what goes to the nearest place, wherever its handle is.
    dx = (r.left + r.right) / 2 - e.clientX,
    dy = (r.top + r.bottom) / 2 - e.clientY,
    stop = new AbortController(),
    { signal } = stop;
  let x = e.clientX,
    y = e.clientY;
  handle.setPointerCapture(e.pointerId);
  item.classList.add('dragging');
  list.classList.add('sorting');

  const seek = (): void => {
    const all = itemsOf(list),
      spots = all.map(i => i.getBoundingClientRect()),
      column = spots.every(s => Math.abs(s.left - spots[0].left) < 1);
    place(list, item, landing(spots, all.indexOf(item), column ? x : x + dx, column ? y : y + dy));
  };
  /** Near an edge the page scrolls, faster the nearer, even under a finger that stays still, as far as the list goes. */
  const edges = (): void => {
    if (signal.aborted) return;
    // Drawn again, or closed, meanwhile: there is nothing left to hold.
    if (!item.isConnected) {
      letGo?.(false);
      return;
    }
    // What the keyboard of a phone leaves of the window.
    const top = visualViewport?.offsetTop ?? 0,
      bottom = top + (visualViewport?.height ?? innerHeight),
      box = list.getBoundingClientRect(),
      by =
        y < top + EDGE && box.top < top + EDGE ? y - top - EDGE : y > bottom - EDGE && box.bottom > bottom - EDGE ? y - bottom + EDGE : 0;
    if (by) {
      scrollBy({ top: Math.max(-1, Math.min(1, by / EDGE)) * SPEED, behavior: 'instant' });
      seek();
    }
    requestAnimationFrame(edges);
  };
  letGo = there => {
    letGo = null;
    stop.abort();
    item.classList.remove('dragging');
    list.classList.remove('sorting');
    if (!item.isConnected) return;
    if (!there) place(list, item, first);
    else if (itemsOf(list).indexOf(item) !== first) report(list);
    refocus();
  };
  const mine = (f: (ev: PointerEvent) => void) => (ev: PointerEvent) => {
    if (ev.pointerId === e.pointerId) f(ev);
  };
  addEventListener(
    'pointermove',
    mine(ev => {
      x = ev.clientX;
      y = ev.clientY;
      seek();
    }),
    { signal },
  );
  addEventListener(
    'pointerup',
    mine(() => letGo?.(true)),
    { signal },
  );
  addEventListener(
    'pointercancel',
    mine(() => letGo?.(false)),
    { signal },
  );
  requestAnimationFrame(edges);
}

const STEP: Record<string, number> = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 };
let started = false;
/** Listens once, for every list of every page. */
export function enableDrag(): void {
  if (started) return;
  started = true;
  document.addEventListener('pointerdown', e => {
    const p = e.button > 0 || letGo ? null : parts(e.target);
    if (!p) return;
    e.preventDefault();
    pick(e, p);
  });
  // The field being typed in keeps the focus: only the keyboard brings it to a handle.
  document.addEventListener('mousedown', e => {
    if (parts(e.target)) e.preventDefault();
  });
  document.addEventListener(
    'keydown',
    e => {
      if (letGo) {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        letGo(false);
        return;
      }
      const by = STEP[e.key],
        p = by && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey ? parts(e.target) : null;
      if (!p) return;
      e.preventDefault();
      const { item, list } = p,
        to = itemsOf(list).indexOf(item) + by;
      if (to < 0 || to >= itemsOf(list).length) return;
      place(list, item, to);
      const name = list.dataset.sort;
      report(list);
      // The page may have drawn the list again: the focus goes to the handle at the same place.
      const now = list.isConnected ? list : $$('[data-sort]').find(l => l.dataset.sort === name),
        handle = now && itemsOf(now)[to]?.querySelector<HTMLElement>('.grip');
      if (!handle) return;
      handle.focus({ preventScroll: true });
      handle.scrollIntoView({ block: 'nearest' });
      say(handle.getAttribute('aria-label') ?? '');
    },
    true,
  );
}
