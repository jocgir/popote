// The home page's category tiles taking turns changing their photo (src/ui/rotate.ts): one at a time, no photo twice,
// still while the reader is busy or asked for it, a failed photo left out, and stopping. The little of a browser it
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
let page, watcher, host, tiles, loads, loading, most, broken, slow, fades;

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
    fades.push({ frames, duration });
    setTimeout(() => a.onfinish(), duration);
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
const { firstPhotos, photosOf, rotateTiles, INTERVAL, FADE, SETTLE } = await import('../src/ui/rotate.ts');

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
  tiles = first.map(src => {
    const ph = { children: [], append: img => ph.children.push(Object.assign(img, { ph })) };
    if (src) ph.append(Object.assign(new Image(), { src }));
    const t = { ph, querySelector: () => ph };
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
  fades = [];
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

test('one tile at a time, never the same twice in a row, each going round its photos', async () => {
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

test('a crossfade: the old photo stays under the new one until covered; nothing to announce', async () => {
  start(['a1', 'a2']);
  await pass(INTERVAL - 1);
  assert.deepEqual(loads, [], 'nothing loaded ahead of its turn');
  await pass(1);
  const { children } = tiles[0].ph;
  assert.deepEqual(
    children.map(i => i.src),
    ['a1', 'a2'],
  );
  assert.equal(children[1].alt, '');
  assert.deepEqual(fades, [{ frames: [{ opacity: 0 }, { opacity: 1 }], duration: FADE }]);
  await pass(FADE);
  assert.deepEqual(
    tiles[0].ph.children.map(i => i.src),
    ['a2'],
  );
  await turns(1);
  assert.deepEqual(shown(), ['a1'], 'the only tile that can change does, again');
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
