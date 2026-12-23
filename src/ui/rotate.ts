// The home page's category tiles take turns changing their photo: every few seconds a share of the tiles on screen,
// picked at random and one shortly after the other, turn like a die to another of their photos. Nothing moves while the
// reader is busy (scrolling, a tile pointed at or with the keyboard focus, selecting recipes, the page in the
// background), nor with « reduce motion » or the data saver. The next photos are loaded just before their turn, and a
// tile changes only once its own can be drawn, so nothing flashes.
import type { Category } from '../../shared/api.ts';
import { $$ } from './dom.ts';

// What to adjust to make the tiles livelier or calmer; the times are in milliseconds.
/** From one turn to the next. */
export const INTERVAL = 7000;
/** One tile in so many on screen changes at each turn (at least one)… */
export const ONE_IN = 6;
/** …and never more than this. */
export const MOST = 4;
/** From one tile's start to the next one's, in the same turn. */
export const STAGGER = 300;
/** How long a photo takes to turn. */
export const DURATION = 900;
/** How long after a scroll the page counts as still. */
export const SETTLE = 1000;
/** How far the eye is from the die, in sides of it: nearer, the turn looks deeper. */
const EYE = 3;

/** How many tiles change at each turn, with so many on screen. */
export const shareOf = (n: number): number => Math.min(MOST, Math.max(1, Math.floor(n / ONE_IN)));

/** Whether two tiles, by their place in a grid of so many columns, are side by side or one above the other. */
const touching = (a: number, b: number, columns: number): boolean =>
  Math.abs(a - b) === columns || (Math.abs(a - b) === 1 && Math.floor(a / columns) === Math.floor(b / columns));

/** The first `n` of these tiles, in this order, none touching another; null when there is no such choice. */
function apart(from: number[], n: number, columns: number): number[] | null {
  if (!n) return [];
  for (let k = 0; k <= from.length - n; k++) {
    const rest = apart(
      from.slice(k + 1).filter(i => !touching(i, from[k], columns)),
      n - 1,
      columns,
    );
    if (rest) return [from[k], ...rest];
  }
  return null;
}

function shuffle<T>(l: T[]): T[] {
  const a = [...l];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * The tiles of a turn: `n` of those able to change, at random, none touching another and none of the last turn's when
 * it can be avoided.
 */
export function pick(able: number[], n: number, columns: number, last: number[]): number[] {
  const fresh = shuffle(able.filter(i => !last.includes(i))),
    all = [...fresh, ...shuffle(able.filter(i => last.includes(i)))],
    count = Math.min(n, all.length);
  return apart(fresh, count, columns) ?? apart(all, count, columns) ?? all.slice(0, count);
}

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
 * Turns the photo in `ph` to `img` as a die would, a quarter turn to a side at random. Each of the two faces has the
 * whole movement in its own transform, instead of a cube with `preserve-3d`, which Safari mixes badly with the tile's
 * rounded corners; two faces of a cube seen from outside never overlap, so their order does not matter.
 */
function roll(ph: HTMLElement, img: HTMLImageElement): void {
  const old = [...ph.children],
    axis = Math.random() < 0.5 ? 'X' : 'Y',
    way = Math.random() < 0.5 ? 90 : -90,
    // Measured at each turn: the tiles follow the window's size, and need not be square.
    side = axis === 'X' ? ph.offsetHeight : ph.offsetWidth;
  const face = (angle: number) => ({
    transform: `perspective(${side * EYE}px) translateZ(${-side / 2}px) rotate${axis}(${angle}deg) translateZ(${side / 2}px)`,
  });
  const timing = { duration: DURATION, easing: 'ease-in-out' };
  ph.classList.add('turning');
  ph.append(img);
  for (const o of old) o.animate([face(0), face(way)], timing);
  // Nothing is left of the movement once it is over: a flat photo, alone.
  img.animate([face(-way), face(0)], timing).onfinish = () => {
    for (const o of old) o.remove();
    ph.classList.remove('turning');
  };
}

const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));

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
  let last: number[] = [],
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

  /** The tile's next photo, going round its list: one that no tile shows or is about to (`taken`), and that has not failed. */
  const nextOf = (i: number, taken: string[] = []): string | undefined => {
    const l = lists[i],
      at = l.indexOf(shown[i] ?? '');
    return [...l.slice(at + 1), ...l.slice(0, Math.max(at, 0))].find(p => !failed.has(p) && !shown.includes(p) && !taken.includes(p));
  };

  /** Loads a photo until it can be drawn at once; null when it cannot be. */
  const load = async (photo: string): Promise<HTMLImageElement | null> => {
    const img = new Image();
    img.alt = '';
    img.src = photo;
    try {
      await img.decode();
      return img;
    } catch {
      // Offline, it is not the photo's fault: it may be tried again.
      if (!offline()) failed.add(photo);
      return null;
    }
  };

  const turn = async (): Promise<void> => {
    if (busy() || offline()) return;
    const able = tiles.map((_, i) => i).filter(i => onScreen.has(tiles[i]) && nextOf(i)),
      secondRow = tiles.findIndex(t => t.offsetTop !== tiles[0].offsetTop),
      columns = secondRow < 0 ? tiles.length : secondRow,
      next = new Map<number, string>();
    for (const i of pick(able, shareOf(onScreen.size), columns, last)) {
      const photo = nextOf(i, [...next.values()]);
      if (photo) next.set(i, photo);
    }
    const turned: number[] = [];
    let free = 0,
      cut = false;
    // Each tile waits for its own photo only, then for its moment: the first one ready goes first.
    await Promise.all(
      [...next].map(async ([i, photo]) => {
        const img = await load(photo);
        if (!img) return;
        const at = Math.max(Date.now(), free);
        free = at + STAGGER;
        if (at > Date.now()) await sleep(at - Date.now());
        // The reader may have moved meanwhile: this tile and those left wait for another turn, their photos in the
        // browser's cache.
        cut ||= stopped || !host.isConnected || busy();
        if (cut || !onScreen.has(tiles[i])) return;
        roll(tiles[i].querySelector<HTMLElement>('.ph')!, img);
        shown[i] = photo;
        turned.push(i);
      }),
    );
    if (turned.length) last = turned;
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
