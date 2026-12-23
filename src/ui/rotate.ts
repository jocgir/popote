// The home page's category tiles take turns changing their photo, one at a time and in a steady flow: a tile picked at
// random turns like a die to another of its photos, then another one, at a pace that follows how many are on screen.
// Nothing moves while the reader is busy (scrolling, a tile pointed at or with the keyboard focus, selecting recipes,
// the page in the background), nor with « reduce motion » or the data saver. The next photo is loaded while the current
// one turns, and a tile changes only once its own can be drawn, so nothing flashes.
import type { Category } from '../../shared/api.ts';
import { $$ } from './dom.ts';

// What to adjust to make the tiles livelier or calmer; the times are in milliseconds.
/** How often each tile changes, on average: with so many on screen, one starts every PER_TILE / n… */
export const PER_TILE = 30_000;
/** …but never more often than this… */
export const MIN_GAP = 1200;
/** …nor less often than this. */
export const MAX_GAP = 4000;
/** How much that time varies at random, either way, so that the flow is not mechanical. */
export const VARIATION = 0.2;
/** How long a photo takes to turn. */
export const DURATION = 900;
/** How long after a scroll, or any other pause, the flow starts again. */
export const SETTLE = 1000;
/** How far the eye is from the die, in sides of it: nearer, the turn looks deeper. */
const EYE = 3;

/** From one start to the next, with so many tiles on screen; `random` is from 0 to 1. */
export const gapOf = (n: number, random = Math.random()): number =>
  Math.max(DURATION, Math.min(MAX_GAP, Math.max(MIN_GAP, PER_TILE / n)) * (1 + VARIATION * (2 * random - 1)));

/** Whether two tiles, by their place in a grid of so many columns, are side by side or one above the other. */
const touching = (a: number, b: number, columns: number): boolean =>
  Math.abs(a - b) === columns || (Math.abs(a - b) === 1 && Math.floor(a / columns) === Math.floor(b / columns));

/**
 * The next tile to turn, at random among those able to: not one of the half of them that had their turn most recently
 * (`recent`, the latest at the end), and not one that touches the tile that turned last, when it can be avoided.
 */
export function pick(able: number[], columns: number, recent: number[], last?: number): number | undefined {
  const had = recent.filter(i => able.includes(i)).slice(-Math.ceil(able.length / 2)),
    fresh = able.filter(i => !had.includes(i)),
    apart = fresh.filter(i => last === undefined || !touching(i, last, columns)),
    from = [apart, fresh, able].find(l => l.length) ?? [];
  return from[Math.floor(Math.random() * from.length)];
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

const reducedMotion = (): MediaQueryList => matchMedia('(prefers-reduced-motion: reduce)');
/** Not in every browser. */
const connection = () => (navigator as Navigator & { connection?: Partial<EventTarget> & { saveData?: boolean } }).connection;

/** The reader asked for less motion, or for less data. Read each time: either may change while the page is open. */
const still = (): boolean => reducedMotion().matches || !!connection()?.saveData;

const offline = (): boolean => !navigator.onLine;

/**
 * Turns the photo in `ph` to `img` as a die would, a quarter turn to a side at random. Each of the two faces has the
 * whole movement in its own transform, instead of a cube with `preserve-3d`, which Safari mixes badly with the tile's
 * rounded corners; two faces of a cube seen from outside never overlap, so their order does not matter.
 * `done` is called once it is over.
 */
function roll(ph: HTMLElement, img: HTMLImageElement, done: () => void): void {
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
    done();
  };
}

/** The photo that turns next, and its tile: loaded once `img` is there. */
type Next = { tile: number; photo: string; since: number; loading: HTMLImageElement; img?: HTMLImageElement };

/**
 * Starts the rotation in `host`, whose .tile elements have these photos, in order, and show these ones now. It stops
 * when the page is left or drawn again.
 *
 * Everything goes through `step`, called when something it depends on changes (a photo loaded, a turn over, a pause
 * that starts or ends, tiles coming on screen) and by a timer, set only when the next thing to do is to wait.
 */
export function rotateTiles(host: HTMLElement, lists: string[][], first: (string | null)[]): void {
  if (!lists.some(l => l.length > 1)) return;
  const tiles = $$('.tile', host),
    shown = [...first],
    failed = new Set<string>(),
    /** The photos that were too slow once. */
    slow = new Set<string>(),
    onScreen = new Set<Element>(),
    left = new AbortController();
  /** The tiles that had their turn, or lost it to a photo that did not come; the latest at the end. */
  let recent: number[] = [],
    last: number | undefined,
    next: Next | null = null,
    turning = false,
    // As after a pause: the first tile turns a moment after the page opens.
    held = true,
    /** When the next tile may start. */
    due = 0,
    /** How long a photo has to load, at least, before another tile takes its place: twice what the last one took. */
    patience = MIN_GAP,
    scrolled = -Infinity,
    pointed = false,
    timer: ReturnType<typeof setTimeout> | undefined;

  const busy = (): boolean =>
    document.hidden ||
    offline() ||
    pointed ||
    document.body.classList.contains('selecting') ||
    still() ||
    !!host.querySelector('.tile:focus-visible');

  /** The tile's next photo, going round its list: one that no tile shows, and that has not failed. */
  const nextOf = (i: number): string | undefined => {
    const l = lists[i],
      at = l.indexOf(shown[i] ?? '');
    return [...l.slice(at + 1), ...l.slice(0, Math.max(at, 0))].find(p => !failed.has(p) && !shown.includes(p));
  };

  const hadTurn = (i: number): void => {
    recent = [...recent.filter(x => x !== i), i];
  };

  /** Loads a photo until it can be drawn at once, unless it is given up meanwhile. */
  const load = async (n: Next): Promise<void> => {
    try {
      await n.loading.decode();
      if (next !== n) return;
      n.img = n.loading;
      patience = Math.min(MAX_GAP, Math.max(MIN_GAP, 2 * (Date.now() - n.since)));
    } catch {
      if (next !== n) return;
      next = null;
      // Offline, it is not the photo's fault: it may be tried again.
      if (!offline()) {
        failed.add(n.photo);
        hadTurn(n.tile);
      }
    }
    step();
  };

  /** Chooses the next tile and starts loading its photo; null when no tile on screen can change. */
  const prepare = (): Next | null => {
    const able = tiles.map((_, i) => i).filter(i => onScreen.has(tiles[i]) && nextOf(i)),
      secondRow = tiles.findIndex(t => t.offsetTop !== tiles[0].offsetTop),
      tile = pick(able, secondRow < 0 ? tiles.length : secondRow, recent, last);
    if (tile === undefined) return null;
    const loading = new Image(),
      n: Next = { tile, photo: nextOf(tile)!, since: Date.now(), loading };
    loading.alt = '';
    loading.src = n.photo;
    void load(n);
    return n;
  };

  /** Gives up the next photo, and its download if it is not over: never more than one at a time. */
  const drop = (n: Next): void => {
    next = null;
    if (!n.img) n.loading.src = '';
  };

  const stop = (): void => {
    left.abort();
    clearTimeout(timer);
    seen.disconnect();
    selecting.disconnect();
    if (next) drop(next);
  };

  const step = (): void => {
    clearTimeout(timer);
    if (left.signal.aborted) return;
    // Drawn again without a change of address (another language, after an action on a selection).
    if (!host.isConnected) {
      stop();
      return;
    }
    // No timer: the end of the pause comes back here.
    if (busy()) {
      held = true;
      return;
    }
    const now = Date.now(),
      wait = (until: number): void => {
        timer = setTimeout(step, until - now);
      };
    // What was missed is not caught up on: the flow only starts again.
    if (held) due = now + SETTLE;
    held = false;
    if (now < scrolled + SETTLE) {
      due = scrolled + SETTLE;
      wait(due);
      return;
    }
    if (next && !onScreen.has(tiles[next.tile])) drop(next);
    next ??= prepare();
    // Nothing can turn, or a tile still does: tiles coming on screen, or the end of the turn, come back here.
    if (!next || turning) return;
    const until = next.img ? due : Math.max(due, next.since + patience);
    if (now < until) {
      wait(until);
      return;
    }
    if (!next.img) {
      // Its place goes to another tile, whose photo gets a little longer: the connection may be slow, not the photo. One
      // that is slow twice is left out, not to download it for nothing again.
      patience = Math.min(MAX_GAP, patience * 2);
      (slow.has(next.photo) ? failed : slow).add(next.photo);
      hadTurn(next.tile);
      drop(next);
      step();
      return;
    }
    const { tile, photo, img } = next;
    next = null;
    shown[tile] = photo;
    last = tile;
    hadTurn(tile);
    due = now + gapOf(onScreen.size);
    turning = true;
    roll(tiles[tile].querySelector<HTMLElement>('.ph')!, img, () => {
      turning = false;
      step();
    });
    // The next photo loads while this one turns.
    step();
  };

  const { signal } = left;
  const seen = new IntersectionObserver(entries => {
    for (const e of entries) {
      if (e.isIntersecting) onScreen.add(e.target);
      else onScreen.delete(e.target);
    }
    step();
  });
  for (const t of tiles) seen.observe(t);
  const selecting = new MutationObserver(step);
  selecting.observe(document.body, { attributeFilter: ['class'] });
  const onScroll = (): void => {
    scrolled = Date.now();
    step();
  };
  // Pointer events rather than :hover, which stays on a touch screen after the finger is gone.
  const onPoint = (e: Event): void => {
    const was = pointed;
    pointed = e.type === 'pointerover' && !!(e.target as Element).closest('.tile');
    if (pointed !== was) step();
  };
  addEventListener('hashchange', stop, { signal });
  // In the capture phase: the row of latest recipes scrolls too, and its scrolling does not bubble.
  document.addEventListener('scroll', onScroll, { capture: true, passive: true, signal });
  document.addEventListener('visibilitychange', step, { signal });
  for (const type of ['online', 'offline']) addEventListener(type, step, { signal });
  for (const type of ['pointerover', 'pointerleave']) host.addEventListener(type, onPoint, { signal });
  for (const type of ['focusin', 'focusout']) host.addEventListener(type, step, { signal });
  reducedMotion().addEventListener('change', step, { signal });
  connection()?.addEventListener?.('change', step, { signal });
}
