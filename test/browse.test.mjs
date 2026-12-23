// Going through a list from a recipe's page with the keyboard (src/ui/browse.ts): ← → to the neighbours, Home and End
// to the list's first and last; and how the next recipe shows, by what asked for it. The little of a browser it needs is made up here; the list's pages come from a fake API.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

class El {
  constructor(tag = 'main') {
    this.tag = tag;
    this.style = {};
    this.classes = [];
    this.classList = { add: c => this.classes.push(c), remove() {}, toggle() {}, contains: () => false };
    this.on = {};
    this.children = [];
    this.isConnected = true;
  }
  addEventListener(type, f) {
    this.on[type] = f;
  }
  removeEventListener() {}
  setAttribute() {}
  querySelectorAll() {
    return [];
  }
  getBoundingClientRect() {
    return { top: -120 };
  }
  append(...els) {
    this.children.push(...els);
  }
  remove() {
    body.children = body.children.filter(x => x !== this);
  }
  closest(s) {
    return s.split(', ').includes(this.tag) ? this : null;
  }
}
const store = new Map(),
  keys = new Set(),
  hashes = new Set(),
  toasts = [];
let cooking = false,
  dialog = false,
  opened = [],
  requests = [],
  scrolled = 0,
  reduced = false,
  byId = {},
  serve;
const toastBox = new El(),
  body = new El('body');
body.classList.contains = () => cooking;
Object.defineProperty(toastBox, 'textContent', { set: m => toasts.push(m) });
const on = set => (type, f) => {
  if (type === 'keydown' || type === 'hashchange') set.add(f);
};
const off = set => (type, f) => {
  set.delete(f);
};
Object.assign(globalThis, {
  HTMLElement: El,
  sessionStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) },
  location: { hash: '#f=all', replace: h => opened.push(h) },
  innerWidth: 800,
  matchMedia: q => ({ matches: q.includes('reduced-motion') && reduced }),
  scrollTo: () => {
    scrolled++;
  },
  addEventListener: on(hashes),
  removeEventListener: off(hashes),
  document: {
    title: 'Desserts · Popote',
    cookie: 'lang=en',
    activeElement: null,
    documentElement: new El('html'),
    body,
    getElementById: id => byId[id] ?? null,
    createElement: t => new El(t),
    addEventListener: on(keys),
    removeEventListener: off(keys),
    querySelector: s => (s === 'dialog[open]' ? (dialog ? new El('dialog') : null) : s === '#toast' ? toastBox : new El()),
  },
  fetch: async url => {
    requests.push(url);
    return serve(new URL(url, 'http://x').searchParams);
  },
});
const { setBrowse, placeOf, placeNow, wireBrowse, lastOf, openRecipe, arriving, arrive, inPlace, settled, FAST } = await import(
  '../src/ui/browse.ts'
);

const recipes = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => ({ id: 'r' + (from + i), title: 'Recipe ' + (from + i) }));
const saved = () => JSON.parse(store.get('popote.browse'));
let unwire = () => {},
  main;
/** The recipe's page, open and wired; then `press` a key on it: whether the page took the key. */
async function page(id) {
  const p = await placeOf(id);
  unwire();
  main = new El();
  unwire = p ? wireBrowse(main, p, { prev: 'Previous', next: 'Next' }) : () => {};
  return p;
}
async function press(key, more = {}) {
  let taken = false;
  for (const f of [...keys])
    f({
      key,
      target: new El('body'),
      preventDefault: () => {
        taken = true;
      },
      ...more,
    });
  await new Promise(r => setTimeout(r, 5));
  return taken;
}
/** A list of `n` recipes, its first page of 48 loaded; the server sends the rest, 48 or (names=1) `most` at a time. */
function long(n, most = 1000) {
  setBrowse(recipes(1, 48), { query: 'filter=all', next: '48' });
  serve = q => {
    const from = Number(q.get('cursor')),
      to = Math.min(n, from + (q.get('names') === '1' ? most : 48));
    return Response.json({ recipes: recipes(from + 1, to), next: to < n ? String(to) : null });
  };
}
beforeEach(() => {
  unwire();
  unwire = () => {};
  store.clear();
  toasts.length = 0;
  cooking = dialog = false;
  opened = [];
  requests = [];
  scrolled = 0;
  reduced = false;
  byId = {};
  body.children = [];
  arriving(null);
  document.activeElement = null;
  serve = () => {
    throw new Error('no request expected');
  };
});

test('← → go to the neighbours, round the ends; Home and End to the first and last', async () => {
  setBrowse(recipes(1, 5));
  await page('r3');
  for (const [key, id] of [
    ['ArrowLeft', 'r2'],
    ['ArrowRight', 'r4'],
    ['Home', 'r1'],
    ['End', 'r5'],
  ]) {
    assert.equal(await press(key), true, key);
    assert.equal(opened.at(-1), '#r=' + id);
    assert.ok(inPlace(arriving(id)), key + ' does not slide');
  }
  await page('r5');
  await press('ArrowRight');
  assert.equal(opened.at(-1), '#r=r1');
  await page('r1');
  await press('ArrowLeft');
  assert.equal(opened.at(-1), '#r=r5');
});

test('already there, or no list: the key is left to the browser', async () => {
  setBrowse(recipes(1, 3));
  await page('r1');
  assert.equal(await press('Home'), false);
  await page('r3');
  assert.equal(await press('End'), false);
  setBrowse(recipes(1, 1));
  await page('r1');
  assert.deepEqual([await press('Home'), await press('End')], [false, false]);
  assert.equal(await page('other'), null, 'not a recipe of the list');
  assert.deepEqual(opened, []);
});

test('not with a modifier, while typing, with a dialog open or in cooking mode', async () => {
  setBrowse(recipes(1, 5));
  await page('r3');
  for (const key of ['Home', 'End']) {
    for (const m of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey']) assert.equal(await press(key, { [m]: true }), false, m);
    assert.equal(await press(key, { target: new El('input') }), false);
    dialog = true;
    assert.equal(await press(key), false);
    dialog = false;
    cooking = true;
    assert.equal(await press(key), false);
    cooking = false;
  }
  assert.deepEqual(opened, []);
});

test('End on a list not all loaded: the real last recipe, in one request, and the whole list is then known', async () => {
  long(400);
  assert.equal((await page('r2')).total, null);
  await Promise.all([press('End'), press('End')]);
  assert.deepEqual(opened, ['#r=r400'], 'once, even with the key held down');
  assert.deepEqual(requests, ['/api/recipes?filter=all&cursor=48&names=1']);
  assert.deepEqual([saved().ids.length, saved().next, saved().titles.r399, saved().back.label], [400, null, 'Recipe 399', 'Desserts']);
  const p = await page('r400');
  assert.deepEqual([p.index, p.total, p.prev.id, p.next.id], [400, 400, 'r399', 'r1']);
  assert.equal(await press('End'), false);
  await press('Home');
  assert.equal(opened.at(-1), '#r=r1');
  assert.equal(requests.length, 1);
});

test('a list longer than one answer is followed to its end', async () => {
  long(2500);
  assert.equal(await lastOf(), 'r2500');
  assert.equal(requests.length, 3);
});

test('gone elsewhere while the list loads: End does not pull the reader back, nor overwrite another list', async () => {
  long(400);
  await page('r2');
  const pressed = press('End');
  for (const f of [...hashes]) f({ oldURL: 'http://x/#r=r2', newURL: 'http://x/#f=all' });
  setBrowse(recipes(900, 902));
  await pressed;
  assert.deepEqual(opened, []);
  assert.deepEqual(saved().ids, ['r900', 'r901', 'r902']);
});

test('the list cannot be loaded: said so, and stays; the rest of it gone: the bottom of the page', async () => {
  long(400);
  await page('r2');
  serve = () => Response.json({ error: 'Down', code: 'x' }, { status: 500 });
  await press('End');
  assert.deepEqual([toasts, opened], [['Down'], []]);
  // The last one loaded, whose next page could not be loaded when it opened; since then, nothing is left after it.
  await page('r48');
  serve = () => Response.json({ recipes: [], next: null });
  assert.equal(await press('End'), true);
  assert.deepEqual([opened, scrolled], [[], 1]);
});

/** Asks for another recipe a while after the last one: how it shows. */
const after = (t, ms, ask) => {
  t.mock.timers.tick(ms);
  ask();
  return arriving(opened.at(-1).slice(3));
};

test('keys and ‹ › fade, not when going fast, with a key held down, or with reduced motion', async t => {
  setBrowse(recipes(1, 5));
  await page('r3');
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 60_000 });
  const key = (key, repeat = false) => {
    for (const f of [...keys]) f({ key, repeat, target: new El('body'), preventDefault() {} });
  };
  for (const k of ['ArrowRight', 'ArrowLeft', 'Home']) {
    assert.equal(
      after(t, FAST, () => key(k)),
      'fade',
      k,
    );
    assert.equal(
      after(t, FAST - 1, () => key(k)),
      'cut',
      k + ' again',
    );
    assert.equal(
      after(t, FAST * 2, () => key(k, true)),
      'held',
      k + ' held',
    );
  }
  const click = () => openRecipe('r4', 'press');
  assert.equal(after(t, FAST, click), 'fade');
  assert.equal(after(t, 100, click), 'cut');
  reduced = true;
  assert.equal(after(t, FAST * 4, click), 'cut');
});

/** A finger going from x = 700 to `x` on the page. */
async function swipe(x) {
  const touches = x => ({ touches: [{ clientX: x, clientY: 300 }], target: main, preventDefault() {} });
  main.on.touchstart(touches(700));
  main.on.touchmove(touches(x));
  main.on.touchend({});
  await new Promise(r => setTimeout(r, 220));
}
test('a swipe slides the next recipe in when it could not be drawn beforehand, from its side; a short one goes nowhere', async () => {
  setBrowse(recipes(1, 5));
  await page('r3');
  await swipe(660);
  assert.deepEqual(opened, []);
  await swipe(100);
  assert.deepEqual([opened.at(-1), arriving('r4')], ['#r=r4', 'next']);
  assert.equal(inPlace('next') || inPlace('prev') || inPlace('shown'), false);
  const to = new El();
  arrive(
    'next',
    () => to,
    () => {},
  );
  assert.deepEqual([to.classes, body.children.some(x => x.className === 'was')], [['in-next'], false]);
});

test('in place: the one left fades over the new one, which starts at its top; at once when not fading', () => {
  const old = new El(),
    next = new El();
  let shown = old;
  const go = how => {
    shown = old;
    arrive(
      how,
      () => shown,
      () => {
        shown = next;
      },
    );
    return body.children.filter(x => x.className === 'was');
  };
  const [was] = go('fade');
  assert.deepEqual([was.children, was.style.top, scrolled], [[old], '-120px', 1]);
  was.onanimationend({ target: was });
  assert.deepEqual(body.children, []);
  // Another one while it fades: the first is gone at once.
  go('fade');
  assert.deepEqual([go('cut').length, go('held').length, scrolled], [0, 0, 4]);
  // Not from another recipe (a translation taking its place, a link): nothing, and the page does not move.
  assert.deepEqual([go(null).length, scrolled, next.classes], [0, 4, []]);
});

test('the focus stays on ‹ or ›', () => {
  const focus = [];
  const button = Object.assign(new El('button'), { id: 'rnext', closest: s => (s === '.rnav button' ? button : null) });
  byId.rnext = { focus: o => focus.push(o) };
  const draw = () => {
    document.activeElement = null;
  };
  document.activeElement = button;
  arrive('cut', () => null, draw);
  assert.deepEqual(focus, [{ preventScroll: true }]);
  document.activeElement = new El('input');
  arrive('cut', () => null, draw);
  assert.equal(focus.length, 1);
});

test('asked for, then gone to another page: the recipe opened later shows as usual', () => {
  openRecipe('r4', 'press');
  assert.equal(arriving(null), null);
  assert.equal(arriving('r4'), null);
});

test('the neighbours are fetched at once, but with a key held down only where it stops', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  assert.equal(await settled('fade', () => true), true);
  let here = 'r2';
  const passed = settled('held', () => here === 'r2');
  here = 'r3';
  const stopped = settled('held', () => here === 'r3');
  t.mock.timers.tick(1000);
  assert.deepEqual([await passed, await stopped], [false, true]);
});

test('the place is known without waiting for the list’s next page', async () => {
  long(60);
  const p = placeNow('r48');
  assert.deepEqual([p.index, p.total, p.prev.id, p.next, requests.length], [48, null, 'r47', null, 0]);
  assert.equal((await placeOf('r48')).next.id, 'r49');
  assert.equal(placeNow('other'), null);
});
