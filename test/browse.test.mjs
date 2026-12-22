// Going through a list from a recipe's page with the keyboard (src/ui/browse.ts): ← → to the neighbours, Home and End
// to the list's first and last. The little of a browser it needs is made up here; the list's pages come from a fake API.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

class El {
  constructor(tag = 'main') {
    this.tag = tag;
    this.style = {};
    this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
  }
  addEventListener() {}
  removeEventListener() {}
  setAttribute() {}
  append() {}
  remove() {}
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
  serve;
const toastBox = new El();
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
  matchMedia: () => ({ matches: false }),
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
    body: Object.assign(new El('body'), { classList: { contains: () => cooking } }),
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
const { setBrowse, placeOf, wireBrowse, lastOf } = await import('../src/ui/browse.ts');

const recipes = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => ({ id: 'r' + (from + i), title: 'Recipe ' + (from + i) }));
const saved = () => JSON.parse(store.get('popote.browse'));
let unwire = () => {};
/** The recipe's page, open and wired; then `press` a key on it: whether the page took the key. */
async function page(id) {
  const p = await placeOf(id);
  unwire();
  unwire = p ? wireBrowse(new El(), p, { prev: 'Previous', next: 'Next' }) : () => {};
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
  document.activeElement = null;
  serve = () => {
    throw new Error('no request expected');
  };
});

test('← → go to the neighbours, round the ends; Home and End to the first and last', async () => {
  setBrowse(recipes(1, 5));
  await page('r3');
  for (const [key, id, side] of [
    ['ArrowLeft', 'r2', 'prev'],
    ['ArrowRight', 'r4', 'next'],
    ['Home', 'r1', 'prev'],
    ['End', 'r5', 'next'],
  ]) {
    assert.equal(await press(key), true, key);
    assert.equal(opened.at(-1), '#r=' + id);
    assert.equal(store.get('popote.slide'), side, key + ' slides');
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
