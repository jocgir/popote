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
    // The keys kept are its own, as in a browser.
    return Object.assign(
      Object.create({
        getItem: k => store.get(k) ?? null,
        setItem: (k, v) => {
          if (refuse === 'write') throw new Error('full');
          store.set(k, v);
        },
        removeItem: k => store.delete(k),
      }),
      Object.fromEntries(store),
    );
  },
});
const {
  KEY,
  forgetOld,
  linesOf,
  markSent,
  onElsewhere,
  progressOf,
  readProgress,
  saveProgress,
  ticksAccount,
  ticksBelongTo,
  ticksOn,
  unsentProgress,
} = await import('../src/ui/progress.ts');
const { KEEP, cleanProgress, lastChange, mergeProgress, notAhead } = await import('../shared/progress.ts');
const { MEASURES, ovenNotes, showIngredient } = await import('../shared/measures.ts');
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

test('a recipe without servings: how many times it is made is kept, in another language too, and « clear » leaves it', () => {
  const times = (r, lang) => ticksOn(readProgress('r1') ?? null, linesOf(r, lang)).factor;
  keep({ ...ticks([0]), factor: 2 });
  assert.deepEqual([shown(), times(recipe(), 'en')], [[[0], [], null], 2]);
  assert.equal(times(recipe(french), 'fr'), 2);
  saveProgress('r1', progressOf(linesOf(recipe(), 'en'), { ...ticks([]), factor: 2 }, readProgress('r1'), true));
  assert.deepEqual([shown(), times(recipe(), 'en')], [none, 2]);
  keep({ ...ticks([]), factor: 0.5 });
  assert.equal(times(recipe(), 'en'), 0.5, 'without any tick');
  // Kept before there was one: once.
  keep(ticks([0], [], 6));
  assert.ok(!('factor' in JSON.parse(store.get(KEY)).r1));
  assert.deepEqual([shown(), times(recipe(), 'en')], [[[0], [], 6], null]);
});

test('the factor merged: the latest choice wins, and an older app that dropped it does not undo it', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  const l = linesOf(recipe(), 'en');
  const both = (a, b) => {
    assert.deepEqual(mergeProgress(l, a, b), mergeProgress(l, b, a), 'in either order');
    return mergeProgress(l, a, b).factor;
  };
  const twice = progressOf(l, { ...ticks([]), factor: 2 });
  assert.equal(twice.servingsAt, 1000);
  t.mock.timers.tick(10);
  // Ticked on the older app: the same date for the choice, without the factor.
  const { factor: _, ...old } = progressOf(l, { ...ticks([0]), factor: 2 }, twice);
  assert.equal(both(twice, old), 2);
  const once = progressOf(l, ticks([]), twice);
  assert.equal(once.servingsAt, 1010);
  assert.equal(both(twice, once), undefined, 'back to once is a choice too');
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

test('two copies merged: line by line, the latest change wins, whichever copy comes first', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  const l = linesOf(recipe(), 'en'),
    fr = linesOf(recipe(french), 'fr');
  const both = (a, b, lines = l) => {
    const m = mergeProgress(lines, a, b);
    assert.deepEqual(mergeProgress(lines, b, a), m, 'in either order');
    assert.deepEqual(mergeProgress(lines, m, b), m, 'again: nothing new');
    const on = ticksOn(m, lines);
    return [[...on.ings], [...on.steps], on.servings];
  };
  const after = (ms, lines, on, before, clear) => {
    t.mock.timers.tick(ms);
    return progressOf(lines, on, before, clear);
  };
  const start = progressOf(l, ticks([0, 1]));
  const a = after(10, l, ticks([0, 1, 2]), start),
    b = after(10, l, ticks([0], [1], 8), start);
  assert.deepEqual(both(a, b), [[0, 2], [1], 8], 'ticked on one, unticked on the other');
  assert.deepEqual(both(a, null), [[0, 1, 2], [], null]);
  // On a device in another language: the same lines.
  const c = after(10, fr, ticks([0, 2, 3]), mergeProgress(fr, a));
  assert.deepEqual(both(c, b), [[0, 2, 3], [1], 8]);
  assert.deepEqual(both(c, b, fr), [[0, 2, 3], [1], 8]);

  // Cleared on one: older ticks do not come back, later ones hold, the servings stay.
  const cleared = after(10, l, ticks([], [], 8), mergeProgress(l, a, b), true);
  assert.deepEqual(both(cleared, c), [[], [], 8]);
  const later = after(10, l, ticks([0, 3]), a);
  assert.deepEqual(both(cleared, later), [[3], [], 8]);
  // « Undo »: ticked again, later than the clearing.
  const undone = after(10, l, ticks([0, 2], [1], 8), cleared);
  assert.deepEqual(both(undone, b), [[0, 2], [1], 8]);
  assert.deepEqual(both(undone, cleared), [[0, 2], [1], 8]);

  // The recipe's own servings again: a choice too.
  const own = after(10, l, ticks([], [], null), cleared);
  assert.deepEqual(both(own, cleared), [[], [], null]);
  // The same moment on both: ticked wins, on every device.
  assert.deepEqual(both(progressOf(l, ticks([0])), { ...start, ings: [[0, l.ings[0], Date.now(), 0]] })[0], [0]);
});

test('clocks that differ: what one has seen, one can change; a date in the future does not win for ever', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const l = linesOf(recipe(), 'en');
  // Ticked by a device a little ahead: seen here, unticked here, and that is the latest.
  const ahead = { ...progressOf(l, ticks([0])), ings: [[0, l.ings[0], 1_030_000, 1]] };
  assert.equal(notAhead(ahead, 1_000_000), ahead, 'a few seconds: left alone');
  const off = progressOf(l, ticks([]), ahead);
  assert.deepEqual([...ticksOn(mergeProgress(l, ahead, off), l).ings], []);
  const cleared = progressOf(l, ticks([]), ahead, true);
  assert.deepEqual([...ticksOn(mergeProgress(l, ahead, cleared), l).ings], []);
  // A clock a year ahead.
  const year = 365 * 24 * 3600_000;
  t.mock.timers.setTime(1_000_000 + year);
  const wrong = progressOf(l, ticks([1], [], 4), progressOf(l, ticks([]), null, true));
  const back = notAhead(wrong, 1_000_000);
  assert.equal(lastChange(back), 1_000_000);
  assert.deepEqual([...ticksOn(mergeProgress(l, back), l).ings], [1], 'still later than its clearing');
  t.mock.timers.setTime(1_000_010);
  assert.deepEqual([...ticksOn(mergeProgress(l, back, progressOf(l, ticks([]), mergeProgress(l, back))), l).ings], []);
});

test('what the server accepts: a progress and nothing else', () => {
  const p = progressOf(linesOf(recipe(), 'en'), ticks([0, 2], [1], 2.5)),
    now = Date.now();
  assert.deepEqual(cleanProgress(JSON.parse(JSON.stringify({ ...p, title: 'Bread', at: 3 })), now), p);
  const doubled = { ...p, servings: null, factor: 2 };
  assert.deepEqual(cleanProgress(JSON.parse(JSON.stringify(doubled)), now), doubled);
  const mark = p.ings[0];
  for (const bad of [
    null,
    'x',
    [],
    {},
    { ...p, lang: 'xx' },
    { ...p, rev: 'a note' },
    { ...p, size: [1e6, 3] },
    { ...p, size: [1, 3] },
    { ...p, ings: 'x' },
    { ...p, ings: [mark, mark] },
    { ...p, ings: [[0, 'Two cups of flour', now, 1]] },
    { ...p, ings: [[0, 'abc', now, 2]] },
    { ...p, ings: [[0, 'abc', '12', 1]] },
    { ...p, ings: [[-1, 'abc', now, 1]] },
    { ...p, steps: [null] },
    { ...p, servings: -1 },
    { ...p, servings: 1e9 },
    { ...p, factor: 0 },
    { ...p, factor: '2' },
    { ...p, factor: null },
    { ...p, factor: 1e6 },
    { ...p, servingsAt: 'x' },
    { ...p, cleared: undefined },
  ])
    assert.equal(cleanProgress(bad, now), null, JSON.stringify(bad));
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

test('each account its own ticks, and those made signed out apart', () => {
  // Last in this file: from here on, it is known whose ticks they are.
  // What the device had before ticks followed an account: no date for the servings, no owner. It goes to the first one known.
  const { servingsAt: _, ...before } = progressOf(linesOf(recipe(), 'en'), ticks([0], [], 6));
  store.set(KEY, JSON.stringify({ r1: { ...before, at: Date.now() - 5 } }));
  assert.deepEqual(shown(), [[0], [], 6]);
  ticksBelongTo('acc-a');
  assert.equal(ticksAccount(), 'acc-a');
  assert.deepEqual(shown(), [[0], [], 6]);
  assert.ok(readProgress('r1').servingsAt > 0);
  assert.ok(!store.has(KEY));
  assert.deepEqual(
    unsentProgress().map(([id]) => id),
    ['r1'],
  );

  ticksBelongTo(null);
  assert.equal(ticksAccount(), null);
  assert.deepEqual(shown(), none);
  keep(ticks([1]));
  ticksBelongTo('acc-b');
  assert.deepEqual(shown(), none);
  assert.deepEqual(unsentProgress(), []);
  keep(ticks([2]));
  ticksBelongTo('acc-a');
  assert.deepEqual(shown(), [[0], [], 6]);
  ticksBelongTo(null);
  assert.deepEqual(shown(), [[1], [], null]);

  // Sent: nothing more to send, unless ticked again meanwhile.
  ticksBelongTo('acc-b');
  const p = readProgress('r1');
  keep(ticks([2, 3]));
  markSent('acc-b', 'r1', p, 7);
  assert.deepEqual([readProgress('r1').version, readProgress('r1').unsent], [7, true]);
  markSent('acc-b', 'r1', readProgress('r1'), 8);
  assert.deepEqual([readProgress('r1').version, readProgress('r1').unsent], [8, false]);
});

test('the reader’s measures lose no tick: a line is known by what the recipe says, not by what is shown', () => {
  const r = recipe({
    ingredients: [
      { q: 125, u: 'g', t: 'farine' },
      { q: 200, u: 'ml', t: 'lait' },
      { q: 0.125, u: 'cup', t: 'sucre' },
      { q: 2, t: 'œuf', p: 'œufs' },
      { q: 2, q2: 3, u: 'clove', t: 'ail' },
    ],
    steps: ['Préchauffer le four à 180 °C.'],
  });
  const before = structuredClone(r);
  keep(ticks([0, 1], [0]), r, 'fr');
  for (const to of MEASURES) {
    for (const m of r.ingredients) showIngredient(m, 1, 'fr', to);
    ovenNotes(r.steps[0], to);
    assert.deepEqual(shown(r, 'fr'), [[0, 1], [0], null], to);
  }
  assert.deepEqual(r, before, 'showing a recipe changes nothing in it');
  // The hashes devices and accounts already hold, from before there were measures to choose.
  const l = linesOf(r, 'fr');
  assert.deepEqual([...l.ings, ...l.steps], ['1k25ndlomq8', '19g8ouqa5vo', '15rz4t3uiyr', '1iskcw4djbj', '7c2l7ftbcj', 'cw91ebj1tr']);
});
