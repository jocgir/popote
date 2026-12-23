// The home page's category tiles take turns changing their photo: every few seconds one tile on screen, picked at
// random, fades to another of its photos. Nothing moves while the reader is busy (scrolling, a tile pointed at or with
// the keyboard focus, selecting recipes, the page in the background), nor with « reduce motion » or the data saver.
// The next photo is loaded just before its turn, and the tile changes only once it can be drawn, so nothing flashes.
import type { Category } from '../../shared/api.ts';
import { $$ } from './dom.ts';

/** From one change to the next, how long the crossfade lasts, and how long after a scroll the page counts as still. */
export const INTERVAL = 5000,
  FADE = 1000,
  SETTLE = 1000;

/** A category's photos; an API older than this page sends only one. */
export const photosOf = (c: Category): string[] => c.photos ?? (c.photo ? [c.photo] : []);

/**
 * The photo each tile shows first, given each tile's photos: its first one that no other tile shows, moving other tiles
 * to another of theirs when that is what it takes (a matching). When there are not enough, a photo shows twice.
 */
export function firstPhotos(lists: string[][]): (string | null)[] {
  const taker = new Map<string, number>();
  const place = (i: number, tried: Set<string>): boolean => {
    for (const p of lists[i]) {
      if (tried.has(p)) continue;
      tried.add(p);
      const other = taker.get(p);
      if (other === undefined || place(other, tried)) {
        taker.set(p, i);
        return true;
      }
    }
    return false;
  };
  lists.forEach((_, i) => {
    place(i, new Set());
  });
  const first = lists.map(l => l[0] ?? null);
  for (const [p, i] of taker) first[i] = p;
  return first;
}

/** The reader asked for less motion, or for less data. Read at each turn: either may change while the page is open. */
const still = (): boolean =>
  matchMedia('(prefers-reduced-motion: reduce)').matches ||
  !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;

const offline = (): boolean => !navigator.onLine;

/**
 * Starts the rotation in `host`, whose .tile elements have these photos, in order, and show these ones now. It stops
 * when the page is left or drawn again.
 */
export function rotateTiles(host: HTMLElement, lists: string[][], first: (string | null)[]): void {
  if (!lists.some(l => l.length > 1)) return;
  const tiles = $$('.tile', host),
    shown = [...first],
    failed = new Set<string>(),
    onScreen = new Set<Element>();
  let last = -1,
    scrolled = -Infinity,
    pointed = false,
    stopped = false,
    timer: ReturnType<typeof setTimeout> | undefined;

  const seen = new IntersectionObserver(entries => {
    for (const e of entries) {
      if (e.isIntersecting) onScreen.add(e.target);
      else onScreen.delete(e.target);
    }
  });
  for (const t of tiles) seen.observe(t);
  const onScroll = (): void => {
    scrolled = Date.now();
  };
  // Pointer events rather than :hover, which stays on a touch screen after the finger is gone.
  const onPoint = (e: Event): void => {
    pointed = e.type === 'pointerover' && !!(e.target as Element).closest('.tile');
  };
  const stop = (): void => {
    stopped = true;
    clearTimeout(timer);
    seen.disconnect();
    document.removeEventListener('scroll', onScroll, true);
    removeEventListener('hashchange', stop);
  };
  // In the capture phase: the row of latest recipes scrolls too, and its scrolling does not bubble.
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  addEventListener('hashchange', stop);
  host.addEventListener('pointerover', onPoint);
  host.addEventListener('pointerleave', onPoint);

  const busy = (): boolean =>
    document.hidden ||
    still() ||
    pointed ||
    Date.now() - scrolled < SETTLE ||
    document.body.classList.contains('selecting') ||
    !!host.querySelector('.tile:focus-visible');

  /** The tile's next photo, going round its list: one that no tile shows and that has not failed. */
  const nextOf = (i: number): string | undefined => {
    const l = lists[i],
      at = l.indexOf(shown[i] ?? '');
    return [...l.slice(at + 1), ...l.slice(0, Math.max(at, 0))].find(p => !failed.has(p) && !shown.includes(p));
  };

  const turn = async (): Promise<void> => {
    if (busy() || offline()) return;
    const able = tiles.map((_, i) => i).filter(i => onScreen.has(tiles[i]) && nextOf(i));
    const others = able.filter(i => i !== last),
      from = others.length ? others : able;
    if (!from.length) return;
    const i = from[Math.floor(Math.random() * from.length)],
      photo = nextOf(i)!;
    const img = new Image();
    img.alt = '';
    img.src = photo;
    try {
      await img.decode();
    } catch {
      // Offline, it is not the photo's fault: it may be tried again.
      if (!offline()) failed.add(photo);
      return;
    }
    // The reader may have moved meanwhile: the photo, now in the browser's cache, waits for another turn.
    if (stopped || !host.isConnected || busy() || !onScreen.has(tiles[i])) return;
    const ph = tiles[i].querySelector('.ph')!,
      old = [...ph.children];
    ph.append(img);
    shown[i] = photo;
    last = i;
    // Over the old one, which stays until it is covered.
    img.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE, easing: 'ease-in-out' }).onfinish = () => {
      for (const o of old) o.remove();
    };
  };
  const wait = (): void => {
    timer = setTimeout(async () => {
      // Drawn again without a change of address (another language, after an action on a selection).
      if (!host.isConnected) stop();
      else await turn();
      if (!stopped) wait();
    }, INTERVAL);
  };
  wait();
}
