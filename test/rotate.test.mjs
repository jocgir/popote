// The home page's category tiles taking turns changing their photo (src/ui/rotate.ts): one at a time, at a pace that
// follows how many are on screen, not one that touches the last nor one that turned recently, no photo twice, still while
// the reader is busy or asked for it, a slow or failed photo giving its place, and stopping. The little of a browser it
// needs is made up here, the clock included.
import { test, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

/** A target of events that says who listens, to check that nothing is left behind. */
class Target {
  listeners = new Map();
  addEventListener(type, f, { signal } = {}) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), f]);
    signal?.addEventListener('abort', () => this.removeEventListener(type, f));
  }
  removeEventListener(type, f) {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter(x => x !== f),
    );
  }
  emit(type, more = {}) {
    for (const f of this.listeners.get(type) ?? []) f({ type, ...more });
  }
  count(type) {
    return (this.listeners.get(type) ?? []).length;
  }
}
const win = new Target(),
  motion = new Target();
let page, watcher, host, tiles, loads, given, loading, most, broken, slow, stuck, turnsMade, columns, timers, bodyWatcher;

globalThis.IntersectionObserver = class {
  constructor(f) {
    this.f = f;
    watcher = this;
  }
  tiles = [];
  observe(t) {
    this.tiles.push(t);
  }
  disconnect() {
    this.gone = true;
  }
};
globalThis.MutationObserver = class {
  constructor(f) {
    this.f = f;
    bodyWatcher = this;
  }
  observe() {}
  disconnect() {
    this.gone = true;
  }
};
globalThis.Image = class {
  #src;
  get src() {
    return this.#src;
  }
  /** An empty address gives up the download, as in a browser. */
  set src(v) {
    if (!v) {
      given.push(this.#src);
      this.giveUp?.();
    } else this.#src = v;
  }
  async decode() {
    const { src } = this;
    loads.push(src);
    most = Math.max(most, ++loading);
    let over = false;
    const end = () => {
      if (!over) loading--;
      over = true;
    };
    try {
      await Promise.race([
        stuck.has(src) ? new Promise(() => {}) : slow,
        new Promise((_, no) => {
          this.giveUp = () => {
            end();
            no(new Error('AbortError'));
          };
        }),
      ]);
    } finally {
      end();
    }
    if (broken.has(src)) throw new Error('EncodingError');
  }
  animate(frames, { duration }) {
    const a = {};
    turnsMade.push({ ph: this.ph, src: this.src, from: frames[0].transform, to: frames[1].transform, duration, at: Date.now() });
    setTimeout(() => a.onfinish?.(), duration, 'animation');
    return a;
  }
  remove() {
    this.ph.children = this.ph.children.filter(x => x !== this);
  }
};
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
Object.assign(globalThis, {
  document: Object.assign(new Target(), { cookie: 'lang=en', querySelector: () => null }),
  matchMedia: q =>
    Object.assign(motion, {
      matches: q.includes('reduced-motion') && page.reduced,
    }),
  addEventListener: win.addEventListener.bind(win),
  removeEventListener: win.removeEventListener.bind(win),
});
const { firstPhotos, photosOf, pick, rotateTiles, gapOf, PER_TILE, MIN_GAP, MAX_GAP, VARIATION, DURATION, SETTLE } = await import(
  '../src/ui/rotate.ts'
);

const flush = () => new Promise(r => setImmediate(r));
/** Lets this much time pass, a little at a time, so that what follows a photo or a turn happens at its moment. */
const STEP = 50;
async function pass(ms) {
  for (let left = ms; left > 0; left -= STEP) {
    mock.timers.tick(Math.min(STEP, left));
    await flush();
  }
}
/** Until so many more tiles have started to turn; `check` after each. Every photo given up meanwhile may take MAX_GAP more. */
async function turns(n, check = () => {}) {
  for (let i = 0; i < n; i++) {
    const before = shown(),
      made = starts().length,
      lost = given.length;
    for (let t = 0; starts().length === made; t += STEP) {
      assert.ok(t < (3 + given.length - lost) * MAX_GAP, 'the flow goes on');
      await pass(STEP);
    }
    check(before, shown());
  }
}
/** Nothing changes, is loaded, or is waited for. */
async function nothing(why) {
  const before = shown(),
    n = loads.length;
  assert.equal(timers.size, 0, `${why}: no timer`);
  await pass(3 * MAX_GAP);
  assert.deepEqual(shown(), before, why);
  assert.equal(loads.length, n, `${why}: nothing loaded`);
  assert.equal(timers.size, 0, `${why}: no timer later either`);
}
/** When each tile started to turn, and which. */
const starts = () => turnsMade.filter(t => t.from.includes('90deg')).map(t => ({ at: t.at, tile: tiles.findIndex(x => x.ph === t.ph) }));
const gaps = () =>
  starts()
    .slice(1)
    .map((t, i) => t.at - starts()[i].at);
const onScreen = (l, isIntersecting) => watcher.f(l.map(target => ({ target, isIntersecting })));
/** The photo on top of each tile. */
const shown = () => tiles.map(t => t.ph.children.at(-1)?.src ?? null);
const changed = (a, b) => a.map((p, i) => (p === b[i] ? -1 : i)).filter(i => i >= 0);

function start(...lists) {
  const first = firstPhotos(lists);
  tiles = first.map((src, i) => {
    const classes = new Set();
    const ph = {
      children: [],
      append: img => ph.children.push(Object.assign(img, { ph })),
      classList: { add: c => classes.add(c), remove: c => classes.delete(c) },
      classes,
      offsetWidth: 200,
      offsetHeight: 120,
    };
    if (src) ph.append(Object.assign(new Image(), { src }));
    const t = { ph, querySelector: () => ph, offsetTop: Math.floor(i / columns) * 134 };
    t.closest = () => t;
    return t;
  });
  host = Object.assign(new Target(), {
    isConnected: true,
    focused: false,
    querySelectorAll: () => tiles,
    querySelector: () => (host.focused ? tiles[0] : null),
  });
  rotateTiles(host, lists, first);
  // The browser says later which ones are on screen.
  watcher.f(watcher.tiles.map(target => ({ target, isIntersecting: true })));
}
const many = () => start(['a1', 'a2', 'a3'], ['b1', 'b2'], ['c1', 'c2', 'c3']);

/** Follows the timers the rotation sets, apart from the animations' own. */
function countTimers() {
  const { setTimeout: set, clearTimeout: clear } = globalThis;
  timers = new Set();
  const mine = timers;
  globalThis.setTimeout = (f, ms, animation) => {
    const id = set(() => {
      mine.delete(id);
      f();
    }, ms);
    if (!animation) mine.add(id);
    return id;
  };
  globalThis.clearTimeout = id => {
    mine.delete(id);
    clear(id);
  };
}

beforeEach(() => {
  win.emit('hashchange');
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1e6 });
  countTimers();
  page = { reduced: false };
  document.hidden = false;
  document.body = { classList: { contains: c => c === 'selecting' && page.selecting } };
  navigator.onLine = true;
  navigator.connection = undefined;
  loads = [];
  given = [];
  loading = most = 0;
  broken = new Set();
  slow = null;
  stuck = new Set();
  turnsMade = [];
  columns = 3;
});

test('the first photos: none twice when it can be avoided', () => {
  assert.deepEqual(firstPhotos([['x', 'y'], ['x'], [], ['y', 'z']]), ['y', 'x', null, 'z']);
  assert.deepEqual(firstPhotos([['x'], ['x']]), ['x', 'x'], 'no choice');
  assert.deepEqual(firstPhotos([]), []);
});

test('an API older than the page sends one photo, or none', () => {
  assert.deepEqual(photosOf({ tag: 't', count: 2, photo: 'p' }), ['p']);
  assert.deepEqual(photosOf({ tag: 't', count: 2, photo: null }), []);
  assert.deepEqual(photosOf({ tag: 't', count: 2, photo: 'p', photos: ['q', 'r'] }), ['q', 'r']);
});

/** So many tiles of three photos each, their names starting with the tile's number. */
const grid = n => start(...Array.from({ length: n }, (_, i) => [`${i}a`, `${i}b`, `${i}c`]));
const touch = (a, b, cols) => Math.abs(a - b) === cols || (Math.abs(a - b) === 1 && Math.floor(a / cols) === Math.floor(b / cols));

test('the pace follows the tiles on screen, within its limits, and varies a little', () => {
  const expected = { 1: 4000, 6: 4000, 7: 4000, 8: 3750, 10: 3000, 12: 2500, 20: 1500, 24: 1250, 25: 1200, 30: 1200, 200: 1200 };
  for (const [n, gap] of Object.entries(expected)) {
    assert.equal(gapOf(+n, 0.5), gap, `${n} tiles`);
    assert.ok(Math.abs(gapOf(+n, 0) - Math.max(DURATION, gap * (1 - VARIATION))) < 1e-6);
    assert.ok(Math.abs(gapOf(+n, 1) - gap * (1 + VARIATION)) < 1e-6);
  }
  assert.deepEqual([PER_TILE, MIN_GAP, MAX_GAP, VARIATION, DURATION], [30_000, 1200, 4000, 0.2, 900]);
  assert.ok(MIN_GAP * (1 - VARIATION) >= DURATION, 'a turn has the time to end');
});

test('a steady flow, one tile at a time, at the pace of the tiles on screen, not of them all', async () => {
  columns = 6;
  for (const visible of [30, 18, 12, 5]) {
    turnsMade = [];
    grid(30);
    onScreen(tiles.slice(visible), false);
    await turns(60, () => assert.equal(tiles.filter(t => t.ph.classes.has('turning')).length, 1, 'one at a time'));
    const mean = gapOf(visible, 0.5),
      all = gaps();
    assert.ok(starts().every(t => t.tile < visible));
    assert.ok(Math.min(...all) >= mean * (1 - VARIATION) - 1, `${visible}: ${Math.min(...all)}`);
    assert.ok(Math.max(...all) <= mean * (1 + VARIATION) + STEP, `${visible}: ${Math.max(...all)}`);
    assert.ok(new Set(all).size > 3, 'not mechanical');
    const average = all.reduce((a, b) => a + b) / all.length;
    assert.ok(Math.abs(average - mean) < mean * 0.1, `${visible}: ${average} on average`);
    win.emit('hashchange');
  }
  assert.equal(most, 1, 'one loaded at a time');
});

test('the pace changes with the tiles on screen while the page is open', async () => {
  columns = 6;
  grid(30);
  await turns(5);
  onScreen(tiles.slice(6), false);
  await turns(2);
  turnsMade = [];
  await turns(5);
  assert.ok(gaps().every(g => g >= MAX_GAP * (1 - VARIATION)));
  onScreen(tiles.slice(6), true);
  await turns(2);
  turnsMade = [];
  await turns(5);
  assert.ok(gaps().every(g => g <= MIN_GAP * (1 + VARIATION) + STEP));
});

test('the next start waits for the end of a turn that lasts longer than expected', async () => {
  const { animate } = Image.prototype;
  Image.prototype.animate = function (frames, timing) {
    const a = animate.call(this, frames, timing);
    turnsMade.at(-1).animation = a;
    return {
      set onfinish(f) {
        this.f = f;
        a.late = f;
      },
    };
  };
  try {
    columns = 6;
    grid(30);
    await turns(1);
    await pass(3 * MAX_GAP);
    assert.equal(starts().length, 1);
    assert.equal(timers.size, 0, 'and no timer meanwhile');
    turnsMade.at(-1).animation.late();
    await flush();
    assert.equal(starts().length, 2);
  } finally {
    Image.prototype.animate = animate;
  }
});

test('the next tile: not one that touches the last, nor one that turned recently', async () => {
  columns = 5;
  grid(24);
  await turns(200);
  const order = starts().map(t => t.tile);
  order.forEach((tile, i) => {
    if (i) assert.ok(!touch(tile, order[i - 1], 5), `${order[i - 1]} then ${tile}`);
    assert.ok(!order.slice(Math.max(0, i - 12), i).includes(tile), 'twelve others at least before it turns again');
  });
  assert.equal(new Set(order).size, 24, 'every one had its turn');
});

test('the choice of a tile when there is little of it', () => {
  for (let n = 0; n < 50; n++) {
    assert.equal(pick([0, 1, 2], 3, [0], 0), 2, 'not the one beside');
    assert.equal(pick([0, 1, 2], 3, [2, 0], 0), 1, 'better one that touches than one that turned recently');
    // The end of a row and the start of the next one do not touch.
    assert.equal(pick([2, 3, 5], 3, [2], 2), 3);
    assert.equal(pick([1, 2], 3, [2, 1], 1), 2);
    assert.equal(pick([1, 2], 3, [9, 1, 8], 8), 2, 'the ones off screen do not count');
  }
  assert.equal(pick([7], 3, [7], 7), 7);
  assert.equal(pick([], 3, [], undefined), undefined);
});

test('the next photo is loaded while the current tile turns, one ahead at most', async () => {
  columns = 6;
  grid(24);
  for (let n = 1; n <= 20; n++) {
    await turns(1);
    assert.equal(tiles.filter(t => t.ph.classes.has('turning')).length, 1);
    assert.equal(loads.length, n + 1, 'the next one, and no other');
  }
  assert.equal(most, 1);
});

test('few tiles: never the same twice in a row, each going round its photos', async () => {
  many();
  let last = -1;
  const all = new Set(shown());
  await turns(60, (a, b) => {
    const c = changed(a, b);
    assert.equal(c.length, 1, 'one tile');
    assert.notEqual(c[0], last);
    last = c[0];
    all.add(b[last]);
  });
  assert.equal(all.size, 8, 'every photo had its turn');
});

test('the die: a quarter turn of two faces, as deep as the tile is long that way; then a flat photo, alone', async () => {
  start(['a1', 'a2']);
  await pass(SETTLE - STEP);
  assert.deepEqual(shown(), ['a1']);
  await pass(STEP);
  const { ph } = tiles[0];
  assert.deepEqual(
    ph.children.map(i => i.src),
    ['a1', 'a2'],
  );
  assert.equal(ph.children[1].alt, '', 'nothing to announce');
  assert.ok(ph.classes.has('turning'));
  await pass(DURATION);
  assert.deepEqual(
    ph.children.map(i => i.src),
    ['a2'],
  );
  assert.equal(ph.classes.size, 0);
  await turns(40);
  const ways = new Set();
  for (let i = 0; i < turnsMade.length; i += 2) {
    const [old, img] = turnsMade.slice(i, i + 2);
    const [, axis, angle] = old.to.match(/rotate([XY])\((-?90)deg\)/);
    const depth = axis === 'X' ? 60 : 100;
    const face = a => `perspective(${depth * 6}px) translateZ(-${depth}px) rotate${axis}(${a}deg) translateZ(${depth}px)`;
    assert.deepEqual([old.from, old.to, img.from, img.to], [face(0), face(+angle), face(-angle), face(0)]);
    assert.deepEqual([old.duration, img.duration], [DURATION, DURATION]);
    ways.add(axis + angle);
  }
  assert.equal(ways.size, 4, 'left, right, up and down');
});

test('no photo in two tiles at once; no timer when nothing can turn', async () => {
  start(['x', 'y', 'z'], ['z', 'x', 'w'], ['y', 'w', 'v']);
  await turns(60, (_, b) => assert.equal(new Set(b).size, 3, b.join()));
  win.emit('hashchange');
  start(['x', 'y'], ['y', 'x']);
  await nothing('no other photo');
});

test('tiles off screen, or with one photo or none, do not change', async () => {
  start(['a1', 'a2'], ['b1', 'b2'], ['c1'], []);
  onScreen([tiles[0]], false);
  await turns(6, (a, b) => assert.deepEqual(changed(a, b), [1]));
  await pass(DURATION);
  onScreen([tiles[1]], false);
  await nothing('none on screen can change');
  onScreen([tiles[0]], true);
  await turns(1, (a, b) => assert.deepEqual(changed(a, b), [0]));
  win.emit('hashchange');
  start(['c1'], []);
  await nothing('one photo each');
});

/** What makes the page busy, and what ends it. */
const pauses = {
  'pointing at a tile': [
    () => host.emit('pointerover', { target: tiles[1] }),
    () => host.emit('pointerover', { target: { closest: () => null } }),
  ],
  'leaving the tiles': [() => host.emit('pointerover', { target: tiles[1] }), () => host.emit('pointerleave', { target: host })],
  'keyboard focus': [
    () => {
      host.focused = true;
      host.emit('focusin');
    },
    () => {
      host.focused = false;
      host.emit('focusout');
    },
  ],
  selecting: [
    () => {
      page.selecting = true;
      bodyWatcher.f();
    },
    () => {
      page.selecting = false;
      bodyWatcher.f();
    },
  ],
  'in the background': [
    () => {
      document.hidden = true;
      document.emit('visibilitychange');
    },
    () => {
      document.hidden = false;
      document.emit('visibilitychange');
    },
  ],
  'reduce motion': [
    () => {
      page.reduced = true;
      motion.emit('change');
    },
    () => {
      page.reduced = false;
      motion.emit('change');
    },
  ],
  'the data saver': [
    () => {
      navigator.connection.saveData = true;
      navigator.connection.emit('change');
    },
    () => {
      navigator.connection.saveData = false;
      navigator.connection.emit('change');
    },
  ],
  offline: [
    () => {
      navigator.onLine = false;
      win.emit('offline');
    },
    () => {
      navigator.onLine = true;
      win.emit('online');
    },
  ],
};

test('still while the reader is busy, with no timer, then on again after a second, without catching up', async () => {
  navigator.connection = new Target();
  columns = 6;
  grid(24);
  for (const [name, [on, off]] of Object.entries(pauses)) {
    await turns(2);
    on();
    // In the middle of a turn: it ends.
    await pass(DURATION);
    assert.ok(
      tiles.every(t => t.ph.children.length === 1 && !t.ph.classes.size),
      `${name}: the turn under way is over`,
    );
    await nothing(name);
    turnsMade = [];
    off();
    await pass(SETTLE - STEP);
    assert.equal(starts().length, 0, `${name}: not at once`);
    await pass(STEP);
    assert.equal(starts().length, 1, `${name}: after a second`);
    await turns(3);
    assert.ok(Math.min(...gaps()) >= MIN_GAP * (1 - VARIATION), `${name}: no catching up`);
  }
});

test('still from the start when the reader asked for it before the page opened', async () => {
  page.reduced = true;
  many();
  await nothing('reduce motion');
  assert.deepEqual(loads, []);
});

test('scrolling: until the page has been still for a moment', async () => {
  columns = 6;
  grid(24);
  await turns(2);
  await pass(DURATION);
  const before = shown(),
    n = loads.length;
  for (let i = 0; i < 100; i++) {
    document.emit('scroll');
    await pass(STEP);
  }
  await pass(SETTLE - 2 * STEP);
  assert.deepEqual(shown(), before);
  assert.equal(loads.length, n, 'nothing loaded either');
  await pass(STEP);
  assert.equal(changed(before, shown()).length, 1);
});

test('a slow photo gives its place to another tile, and its download is given up', async () => {
  columns = 6;
  for (let i = 0; i < 24; i += 3) stuck.add(`${i}b`);
  grid(24);
  // Chance may pick several slow ones in a row: each holds the flow for MAX_GAP at most.
  const lost = [];
  await turns(250, () => lost.push(given.length));
  gaps().forEach((gap, i) => {
    const n = lost[i + 1] - lost[i];
    assert.ok(gap <= Math.max(1, n) * MAX_GAP + (n + 1) * STEP, `${gap} ms, ${n} given up`);
  });
  assert.equal(most, 1, 'never two at a time');
  assert.ok(given.length > 0);
  for (const p of stuck) assert.ok(loads.filter(x => x === p).length <= 2, 'left out once slow twice');
  assert.equal(new Set(starts().map(t => t.tile)).size, 24, 'those tiles go on with their other photos');
  assert.ok(!shown().some(p => stuck.has(p)));
});

test('a slow connection: photos get longer to load, and the flow goes on', async () => {
  columns = 6;
  const { decode } = Image.prototype;
  Image.prototype.decode = async function () {
    slow = new Promise(r => {
      setTimeout(r, 2000, 'animation');
    });
    return decode.call(this);
  };
  try {
    grid(24);
    await turns(30);
    assert.equal(given.length, 1, 'only the first one is given up');
    assert.ok(Math.max(...gaps()) <= 2000 + STEP);
  } finally {
    Image.prototype.decode = decode;
  }
});

test('busy or off screen once the photo is loaded: the tile stays as it is', async () => {
  for (const [on, off] of [pauses.selecting, [() => onScreen([tiles[0]], false), () => onScreen([tiles[0]], true)]]) {
    let loaded;
    slow = new Promise(r => {
      loaded = r;
    });
    start(['a1', 'a2']);
    await pass(STEP);
    assert.equal(loads.length, 1);
    on();
    loaded();
    slow = null;
    await flush();
    await nothing('once loaded');
    assert.deepEqual(shown(), ['a1']);
    off();
    await turns(1);
    assert.deepEqual(shown(), ['a2'], 'later');
    win.emit('hashchange');
    loads = [];
  }
});

test('a photo that fails gives its place at once and is not tried again; offline, it may be', async () => {
  columns = 6;
  for (let i = 0; i < 24; i += 2) broken.add(`${i}b`);
  grid(24);
  await turns(100);
  assert.ok(Math.max(...gaps()) <= MIN_GAP * 1.25 * (1 + VARIATION), 'no hole');
  for (const p of broken) assert.ok(loads.filter(x => x === p).length <= 1);
  win.emit('hashchange');
  broken.add('b2');
  let cut;
  slow = new Promise(r => {
    cut = r;
  });
  start(['b1', 'b2']);
  await pass(STEP);
  pauses.offline[0]();
  cut();
  slow = null;
  await flush();
  assert.deepEqual(shown(), ['b1']);
  broken.clear();
  pauses.offline[1]();
  await turns(1);
  assert.deepEqual(shown(), ['b2']);
});

test('every photo fails: no timer is left', async () => {
  start(['a1', 'a2', 'a3'], ['b1', 'b2']);
  broken = new Set(['a2', 'a3', 'b2']);
  await pass(SETTLE);
  await nothing('none left');
  assert.equal(loads.length, 3);
});

test('leaving the page or drawing it again stops everything', async () => {
  navigator.connection = new Target();
  for (const leave of [() => win.emit('hashchange'), () => (host.isConnected = false)]) {
    many();
    await turns(1);
    leave();
    // Drawn again: seen at the next step.
    await pass(MAX_GAP * (1 + VARIATION));
    await nothing('left');
    assert.ok(watcher.gone && bodyWatcher.gone);
    for (const t of [win, document, host, motion, navigator.connection])
      for (const type of t.listeners.keys()) assert.equal(t.count(type), 0, `${type}: no listener left`);
  }
});

test('leaving while a photo loads gives it up', async () => {
  slow = new Promise(() => {});
  many();
  await pass(SETTLE / 2);
  assert.equal(loading, 1);
  win.emit('hashchange');
  await flush();
  assert.equal(loading, 0);
  assert.equal(timers.size, 0);
});
