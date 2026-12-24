// What is kept of the ticks and servings while cooking (src/ui/progress.ts), and when the « new version » bar waits
// (src/ui/unsaved.ts, style.css). The little of a browser it needs is made up here.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const store = new Map(),
  win = new EventTarget(),
  doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
let refuse = '';
Object.assign(globalThis, {
  document: doc,
  addEventListener: win.addEventListener.bind(win),
  removeEventListener: win.removeEventListener.bind(win),
});
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  get() {
    if (refuse === 'all') throw new Error('refused');
    return {
      getItem: k => store.get(k) ?? null,
      setItem: (k, v) => {
        if (refuse === 'write') throw new Error('full');
        store.set(k, v);
      },
      removeItem: k => store.delete(k),
    };
  },
});
const { KEEP, KEY, forgetOld, linesOf, onElsewhere, progressOf, readProgress, saveProgress, ticksOn } = await import(
  '../src/ui/progress.ts'
);
const { watchUnsaved } = await import('../src/ui/unsaved.ts');

const recipe = (over = {}) => ({
  updated: '2026-12-01T10:00:00.000Z',
  version: { stale: false, review: false },
  ingredients: ['Dough:', { q: 2, u: 'cup', t: 'flour' }, 'salt', '', 'Sauce:', 'tomatoes', 'salt'],
  steps: ['Dough:', 'Mix.', 'Rest.', 'Sauce:', 'Simmer.'],
  ...over,
});
const french = {
  ingredients: ['Pâte :', { q: 2, u: 'cup', t: 'farine' }, 'sel', '', 'Sauce :', 'tomates', 'sel'],
  steps: ['Pâte :', 'Mélanger.', 'Laisser reposer.', 'Sauce :', 'Mijoter.'],
};
const ticks = (ings, steps = [], servings = null) => ({ ings: new Set(ings), steps: new Set(steps), servings });
const keep = (t, r = recipe(), lang = 'en', id = 'r1') => saveProgress(id, progressOf(linesOf(r, lang), t));
/** What a page opened now shows. */
const shown = (r = recipe(), lang = 'en', id = 'r1') => {
  const t = ticksOn(readProgress(id) ?? null, linesOf(r, lang));
  return [[...t.ings], [...t.steps], t.servings];
};
const none = [[], [], null];

beforeEach(() => {
  refuse = '';
  // A save that works: the module trusts the storage again.
  keep(ticks([]));
  store.clear();
  doc.visibilityState = 'visible';
});

test('kept after a reload, each recipe its own', () => {
  keep(ticks([0, 3], [1]));
  keep(ticks([2], [], 8), recipe(), 'en', 'r2');
  assert.deepEqual(shown(), [[0, 3], [1], null]);
  assert.deepEqual(shown(recipe(), 'en', 'r2'), [[2], [], 8]);
  assert.deepEqual(shown(recipe(), 'en', 'r3'), none);
});

test('forgotten 48 hours after the last change, and cleaned up', t => {
  assert.equal(KEEP, 48 * 60 * 60 * 1000);
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-23T12:00:00Z') });
  keep(ticks([0]));
  t.mock.timers.tick(KEEP - 1);
  assert.deepEqual(shown(), [[0], [], null]);
  keep(ticks([0, 1]));
  t.mock.timers.tick(KEEP - 1);
  assert.deepEqual(shown(), [[0, 1], [], null], 'a new tick starts the time over');
  t.mock.timers.tick(1);
  assert.deepEqual(shown(), none);
  assert.ok(store.has(KEY));
  forgetOld();
  assert.ok(!store.has(KEY));
  keep(ticks([0]));
  t.mock.timers.tick(KEEP);
  keep(ticks([1]), recipe(), 'en', 'r2');
  assert.deepEqual(Object.keys(JSON.parse(store.get(KEY))), ['r2']);
});

test('a recipe that changed: only the lines that still say the same, wherever they are', () => {
  keep(ticks([0, 2, 3], [0, 2]));
  const changed = recipe({
    updated: '2026-12-02T10:00:00.000Z',
    ingredients: ['Dough:', 'yeast', { q: 3, u: 'cup', t: 'flour' }, 'salt', '', 'Sauce:', 'onion', 'tomatoes', 'salt'],
    steps: ['Dough:', 'Wait.', 'Mix.', 'Rest.', 'Sauce:', 'Simmer gently.'],
  });
  assert.deepEqual(shown(changed), [[4, 5], [1], null]);
});

test('a line written twice: never the other one', () => {
  keep(ticks([1]));
  const without = over => recipe({ updated: '2026-12-02', ...over });
  assert.deepEqual(shown(without({ ingredients: ['Dough:', 'flour', '', 'Sauce:', 'tomatoes', 'salt'] })), none);
  const twice = recipe({ ingredients: ['salt', 'flour', 'salt'] });
  keep(ticks([0]), twice);
  assert.deepEqual(shown(twice), [[0], [], null]);
  assert.deepEqual(shown(without({ ingredients: ['flour', 'salt'] })), none);
});

test('another language: the same lines, unless the recipe changed since or a translation is behind', () => {
  keep(ticks([0, 3], [2]));
  assert.deepEqual(shown(recipe(french), 'fr'), [[0, 3], [2], null]);
  assert.deepEqual(shown(recipe({ ...french, updated: '2026-12-02' }), 'fr'), none);
  assert.deepEqual(shown(recipe({ ...french, version: { stale: true } }), 'fr'), none);
  assert.deepEqual(shown(recipe({ ...french, version: { review: true } }), 'fr'), none);
  assert.deepEqual(shown(recipe({ ...french, steps: french.steps.slice(0, 3) }), 'fr'), none);
  // Ticked on an older translation, then made again: found by what the lines say, not by their place.
  keep(ticks([0]), recipe({ ...french, version: { stale: true } }), 'fr');
  assert.deepEqual(shown(), none);
  const again = { ...french, ingredients: ['Pâte :', 'levure', ...french.ingredients.slice(1)] };
  assert.deepEqual(shown(recipe(again), 'fr'), [[1], [], null]);
});

test('other servings keep the ticks, and are kept without any', () => {
  keep(ticks([0], [], 6));
  assert.deepEqual(shown(), [[0], [], 6]);
  keep(ticks([], [], 6));
  assert.deepEqual(shown(), [[], [], 6]);
});

test('cleared: they stay cleared', () => {
  keep(ticks([0], [1]));
  saveProgress('r1', progressOf(linesOf(recipe(), 'en'), ticks([]), readProgress('r1'), true));
  assert.deepEqual(shown(), none);
  keep(ticks([]));
  assert.ok(!store.has(KEY), 'nothing ever ticked: nothing kept');
});

test('when each line last changed, and when all were cleared, for merging two copies later', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  const l = linesOf(recipe(), 'en');
  const times = p => p.ings.map(([n, , at, on]) => [n, at, on]);
  let p = progressOf(l, ticks([0]));
  t.mock.timers.tick(10);
  p = progressOf(l, ticks([0, 2]), p);
  assert.deepEqual(
    times(p),
    [
      [0, 1000, 1],
      [2, 1010, 1],
    ],
    'a line that did not change keeps its time',
  );
  t.mock.timers.tick(10);
  p = progressOf(l, ticks([2]), p);
  assert.deepEqual(times(p), [
    [0, 1020, 0],
    [2, 1010, 1],
  ]);
  assert.deepEqual([...ticksOn(p, l).ings], [2]);
  p = progressOf(linesOf(recipe(french), 'fr'), ticks([2]), p);
  assert.deepEqual(
    times(p),
    [
      [0, 1020, 0],
      [2, 1010, 1],
    ],
    'in another language too',
  );
  t.mock.timers.tick(10);
  p = progressOf(l, ticks([]), p, true);
  assert.deepEqual([times(p), p.cleared], [[], 1030]);
  t.mock.timers.tick(10);
  p = progressOf(l, ticks([1]), p);
  assert.deepEqual([times(p), p.cleared], [[[1, 1040, 1]], 1030]);
});

test('the page looks again when another tab changed them, and when it is back', () => {
  let looks = 0;
  const stop = onElsewhere(() => looks++);
  const stored = key => win.dispatchEvent(Object.assign(new Event('storage'), { key }));
  stored(KEY);
  stored(null);
  stored('other');
  assert.equal(looks, 2);
  doc.visibilityState = 'hidden';
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(looks, 2);
  doc.visibilityState = 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
  win.dispatchEvent(new Event('pageshow'));
  assert.equal(looks, 4);
  stop();
  stored(KEY);
  assert.equal(looks, 4);
});

test('storage refused, full or broken: nothing is kept, nothing fails', () => {
  refuse = 'all';
  forgetOld();
  keep(ticks([0]));
  assert.equal(readProgress('r1'), undefined);
  assert.deepEqual(shown(), none);
  refuse = '';
  keep(ticks([0]));
  refuse = 'write';
  keep(ticks([0, 1]));
  assert.equal(readProgress('r1'), undefined, 'what is kept is older than the page: not to be shown over it');
  refuse = '';
  keep(ticks([0, 1]));
  assert.deepEqual(shown(), [[0, 1], [], null]);
  const now = Date.now();
  for (const bad of [
    '{',
    '3',
    'null',
    '[]',
    '{"r1":null}',
    '{"r1":{"at":"x"}}',
    `{"r1":{"at":${now},"size":[4,3],"ings":[0],"steps":[]}}`,
  ]) {
    store.set(KEY, bad);
    assert.deepEqual(shown(), none, bad);
  }
});

test('no text of the recipe in clear', () => {
  keep(ticks([0, 1, 2, 3], [0, 1, 2]));
  assert.doesNotMatch(store.get(KEY), /flour|salt|tomato|dough|sauce|mix|simmer/i);
});

test('the « new version » bar waits for ticks and for what a form has not saved', () => {
  const page = Object.assign(new EventTarget(), { dataset: {} });
  watchUnsaved(page);
  const click = found => {
    const e = new Event('click');
    Object.defineProperty(e, 'target', { value: { closest: () => found } });
    page.dispatchEvent(e);
  };
  click(null);
  assert.ok(!('unsaved' in page.dataset));
  click({});
  assert.ok('unsaved' in page.dataset, 'a row added');
  page.dataset = {};
  page.dispatchEvent(new Event('input'));
  assert.ok('unsaved' in page.dataset, 'something typed');
  // The rule is the stylesheet's: what it looks at is what the page writes, in #app, which the next view replaces.
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  assert.match(css, /body:has\(#app :is\(\[data-ing\]:checked, \[data-step\]\.done, \[data-unsaved\]\)\) \.pwa-update \{\s*display: none;/);
});
