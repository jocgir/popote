// The home page's category tiles taking turns changing their photo (src/ui/rotate.ts): a share of them at each turn, one
// shortly after the other, not two that touch, no photo twice, still while the reader is busy or asked for it, a failed photo left out, and stopping. The little of a browser it
// needs is made up here, the clock included.
import { test, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

/** A target of events that says who listens, to check that nothing is left behind. */
class Target {
  listeners = new Map();
  addEventListener(type, f) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), f]);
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
const win = new Target();
let page, watcher, host, tiles, loads, loading, most, broken, slow, turnsMade, columns;

globalThis.IntersectionObserver = class {
  constructor(f) {
    this.f = f;
    watcher = this;
  }
  observe(t) {
    this.f([{ target: t, isIntersecting: true }]);
  }
  disconnect() {
    this.gone = true;
  }
};
globalThis.Image = class {
  async decode() {
    loads.push(this.src);
    most = Math.max(most, ++loading);
    await slow;
    loading--;
    if (broken.has(this.src)) throw new Error('EncodingError');
  }
  animate(frames, { duration }) {
    const a = {};
    turnsMade.push({ src: this.src, from: frames[0].transform, to: frames[1].transform, duration, at: Date.now() });
    setTimeout(() => a.onfinish?.(), duration);
    return a;
  }
  remove() {
    this.ph.children = this.ph.children.filter(x => x !== this);
  }
};
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
Object.assign(globalThis, {
  document: Object.assign(new Target(), { cookie: 'lang=en', querySelector: () => null }),
  matchMedia: q => ({ matches: q.includes('reduced-motion') && page.reduced }),
  addEventListener: win.addEventListener.bind(win),
  removeEventListener: win.removeEventListener.bind(win),
});
const { firstPhotos, photosOf, pick, rotateTiles, shareOf, INTERVAL, DURATION, MOST, SETTLE, STAGGER } = await import(
  '../src/ui/rotate.ts'
);

const flush = () => new Promise(r => setImmediate(r));
async function pass(ms) {
  mock.timers.tick(ms);
  await flush();
}
/** So many turns. After each, `check`. */
async function turns(n, check = () => {}) {
  for (let i = 0; i < n; i++) {
    const before = shown();
    await pass(INTERVAL);
    check(before, shown());
  }
}
/** The photo on top of each tile. */
const shown = () => tiles.map(t => t.ph.children.at(-1)?.src ?? null);
const changed = (a, b) => a.map((p, i) => (p === b[i] ? -1 : i)).filter(i => i >= 0);
const same = (a, b) => assert.deepEqual(b, a);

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
}
const many = () => start(['a1', 'a2', 'a3'], ['b1', 'b2'], ['c1', 'c2', 'c3']);

beforeEach(() => {
  win.emit('hashchange');
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1e6 });
  page = { reduced: false };
  document.hidden = false;
  document.body = { classList: { contains: c => c === 'selecting' && page.selecting } };
  navigator.onLine = true;
  navigator.connection = undefined;
  loads = [];
  loading = most = 0;
  broken = new Set();
  slow = null;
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
/** A whole turn: its interval, then the time its tiles take to start. */
const wholeTurn = async () => {
  await pass(INTERVAL);
  for (let i = 1; i < MOST; i++) await pass(STAGGER);
};
const touch = (a, b, cols) => Math.abs(a - b) === cols || (Math.abs(a - b) === 1 && Math.floor(a / cols) === Math.floor(b / cols));

test('the share of the tiles on screen: one in six, at least one, at most four', () => {
  const expected = { 1: 1, 6: 1, 7: 1, 11: 1, 12: 2, 17: 2, 18: 3, 23: 3, 24: 4, 30: 4, 200: 4 };
  for (const [n, share] of Object.entries(expected)) assert.equal(shareOf(+n), share, `${n} tiles`);
});

test('the share counts the tiles on screen, not all of them', async () => {
  columns = 6;
  for (const [all, visible, share] of [
    [30, 30, 4],
    [30, 18, 3],
    [30, 12, 2],
    [30, 5, 1],
  ]) {
    grid(all);
    watcher.f(tiles.slice(visible).map(target => ({ target, isIntersecting: false })));
    const before = shown();
    await wholeTurn();
    const c = changed(before, shown());
    assert.equal(c.length, share, `${visible} on screen`);
    assert.ok(c.every(i => i < visible));
    win.emit('hashchange');
  }
});

test('a turn: no two tiles that touch, nor any of the last turn, when it can be avoided', async () => {
  columns = 5;
  grid(24);
  let last = [];
  for (let n = 0; n < 60; n++) {
    const before = shown();
    await wholeTurn();
    const c = changed(before, shown());
    assert.equal(c.length, 4);
    assert.ok(!c.some(a => c.some(b => touch(a, b, 5))), c.join());
    assert.ok(!c.some(i => last.includes(i)), 'not twice in a row');
    last = c;
  }
  assert.ok(most <= MOST, 'four loaded at once at most');
});

test('the choice of tiles when there is little of it', () => {
  for (let n = 0; n < 50; n++) {
    // Only 0, 2 and 4 do not touch, in a row of five.
    assert.deepEqual(pick([0, 1, 2, 3, 4], 3, 5, []).sort(), [0, 2, 4]);
    assert.deepEqual(pick([0, 1, 2], 2, 3, [2]).sort(), [0, 2], 'better one of the last turn than two that touch');
    // The end of a row and the start of the next one do not touch.
    assert.deepEqual(pick([2, 3], 2, 3, []).sort(), [2, 3]);
    assert.deepEqual(pick([1, 4], 2, 3, []).sort(), [1, 4], 'no choice');
    assert.deepEqual(pick([1, 2], 1, 3, [1]), [2]);
  }
  assert.deepEqual(pick([7], 4, 3, [7]), [7]);
  assert.deepEqual(pick([], 1, 3, []), []);
});

test('the tiles of a turn start one after the other, each once its own photo is there', async () => {
  columns = 6;
  grid(24);
  await wholeTurn();
  const starts = () => [...new Set(turnsMade.map(t => t.at))];
  assert.deepEqual(
    starts().map(t => t - starts()[0]),
    [0, STAGGER, 2 * STAGGER, 3 * STAGGER],
  );
  // One photo of the next turn is slow: the others do not wait for it.
  turnsMade = [];
  let loaded;
  const { decode } = Image.prototype;
  Image.prototype.decode = async () => {
    Image.prototype.decode = decode;
    await new Promise(r => {
      loaded = r;
    });
  };
  await wholeTurn();
  assert.equal(starts().length, 3);
  loaded();
  await flush();
  assert.equal(starts().length, 4);
});

test('a pause in the middle of a turn: the tiles under way finish, the next ones do not start', async () => {
  for (const [on, off] of [
    [() => host.emit('pointerover', { target: tiles[1] }), () => host.emit('pointerleave', { target: host })],
    [() => document.emit('scroll'), () => {}],
    [() => (page.reduced = true), () => (page.reduced = false)],
    [() => (document.hidden = true), () => (document.hidden = false)],
    [() => win.emit('hashchange'), () => {}],
  ]) {
    columns = 6;
    grid(24);
    const before = shown();
    await pass(INTERVAL);
    const c = changed(before, shown());
    assert.equal(c.length, 1);
    on();
    await pass(STAGGER);
    off();
    for (let i = 0; i < 4; i++) await pass(STAGGER);
    assert.deepEqual(changed(before, shown()), c, 'no other one, even once the pause is over');
    assert.equal(tiles[c[0]].ph.children.length, 1, 'the turn under way is over');
    assert.equal(tiles[c[0]].ph.classes.size, 0);
    win.emit('hashchange');
  }
});

test('one tile at a time when they are few, never the same twice in a row, each going round its photos', async () => {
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
  assert.equal(most, 1, 'one loaded at a time');
});

test('the die: a quarter turn of two faces, as deep as the tile is long that way; then a flat photo, alone', async () => {
  start(['a1', 'a2']);
  await pass(INTERVAL - 1);
  assert.deepEqual(loads, [], 'nothing loaded ahead of its turn');
  await pass(1);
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

test('no photo in two tiles at once', async () => {
  start(['x', 'y', 'z'], ['z', 'x', 'w'], ['y', 'w', 'v']);
  await turns(60, (_, b) => assert.equal(new Set(b).size, 3, b.join()));
  start(['x', 'y'], ['y', 'x']);
  await turns(3, same);
});

test('tiles off screen, or with one photo or none, do not change', async () => {
  start(['a1', 'a2'], ['b1', 'b2'], ['c1'], []);
  watcher.f([{ target: tiles[0], isIntersecting: false }]);
  await turns(6, (a, b) => assert.deepEqual(changed(a, b), [1]));
  start(['c1'], []);
  await turns(3, same);
});

test('still while the reader is busy, then on again', async () => {
  many();
  const cases = {
    'pointing at a tile': [
      () => host.emit('pointerover', { target: tiles[1] }),
      () => host.emit('pointerover', { target: { closest: () => null } }),
    ],
    'leaving the tiles': [() => host.emit('pointerover', { target: tiles[1] }), () => host.emit('pointerleave', { target: host })],
    'keyboard focus': [() => (host.focused = true), () => (host.focused = false)],
    selecting: [() => (page.selecting = true), () => (page.selecting = false)],
    'in the background': [() => (document.hidden = true), () => (document.hidden = false)],
    'reduce motion': [() => (page.reduced = true), () => (page.reduced = false)],
    'the data saver': [() => (navigator.connection = { saveData: true }), () => (navigator.connection = { saveData: false })],
    offline: [() => (navigator.onLine = false), () => (navigator.onLine = true)],
  };
  for (const [name, [on, off]] of Object.entries(cases)) {
    on();
    const n = loads.length;
    await turns(3, same);
    assert.equal(loads.length, n, `${name}: nothing loaded either`);
    off();
    await turns(1, (a, b) => assert.equal(changed(a, b).length, 1, `after: ${name}`));
  }
  // Scrolling: until the page has been still for a moment.
  await pass(INTERVAL - SETTLE / 2);
  document.emit('scroll');
  const before = shown();
  await pass(SETTLE / 2);
  same(before, shown());
  await turns(1, (a, b) => assert.equal(changed(a, b).length, 1));
});

test('busy, gone or off screen once the photo is loaded: the tile stays as it is', async () => {
  for (const [on, off] of [
    [() => (page.selecting = true), () => (page.selecting = false)],
    [() => watcher.f([{ target: tiles[0], isIntersecting: false }]), () => watcher.f([{ target: tiles[0], isIntersecting: true }])],
    [() => win.emit('hashchange'), null],
  ]) {
    start(['a1', 'a2']);
    let loaded;
    slow = new Promise(r => {
      loaded = r;
    });
    await pass(INTERVAL);
    const n = loads.length;
    await pass(INTERVAL * 3);
    assert.equal(loads.length, n, 'a slow photo: no other one meanwhile');
    on();
    loaded();
    slow = null;
    await flush();
    assert.deepEqual(shown(), ['a1']);
    if (off) {
      off();
      await turns(1);
      assert.deepEqual(shown(), ['a2'], 'at a later turn');
    }
  }
});

test('a photo that fails is skipped and not tried again; offline, it may be', async () => {
  broken.add('a2');
  start(['a1', 'a2', 'a3']);
  await turns(8);
  assert.equal(loads.filter(p => p === 'a2').length, 1);
  assert.ok(loads.filter(p => p === 'a3').length > 1);
  start(['b1', 'b2']);
  broken.add('b2');
  let cut;
  slow = new Promise(r => {
    cut = r;
  });
  await pass(INTERVAL);
  navigator.onLine = false;
  cut();
  slow = null;
  await flush();
  assert.deepEqual(shown(), ['b1']);
  broken.clear();
  navigator.onLine = true;
  await turns(1);
  assert.deepEqual(shown(), ['b2']);
});

test('leaving the page or drawing it again stops everything', async () => {
  for (const leave of [() => win.emit('hashchange'), () => (host.isConnected = false)]) {
    many();
    await turns(1);
    leave();
    const n = loads.length;
    await turns(3, same);
    assert.equal(loads.length, n);
    assert.ok(watcher.gone);
    assert.deepEqual([win.count('hashchange'), document.count('scroll')], [0, 0], 'no listener left');
  }
});
