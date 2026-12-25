// The ticks following a person from one device to another (src/ui/sync.ts), without a browser: a page, a clock and a
// server made up here; the other device writes to that server directly. The real server is in api.test.mjs.
import { test, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map(),
  win = new EventTarget(),
  doc = Object.assign(new EventTarget(), { visibilityState: 'visible', documentElement: {} });
globalThis.document = doc;
globalThis.location = { hash: '#r=r1', hostname: 'localhost', search: '' };
globalThis.addEventListener = win.addEventListener.bind(win);
globalThis.removeEventListener = win.removeEventListener.bind(win);
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) },
});
AbortSignal.timeout = () => new AbortController().signal;

const { linesOf, progressOf, readProgress, ticksBelongTo, ticksOn } = await import('../src/ui/progress.ts');
const { cleanProgress, mergeProgress } = await import('../shared/progress.ts');
const { DONE, GAP, LOOK, LOOK_SLOWLY, LULL, SOON, sendUnsent, syncProgress } = await import('../src/ui/sync.ts');

const lines = linesOf(
  {
    updated: '2026-12-01T10:00:00.000Z',
    version: { stale: false, review: false },
    ingredients: ['flour', 'salt', 'water', 'yeast'],
    steps: ['Mix.', 'Rest.', 'Bake.'],
  },
  'en',
);

/** The server: one row per recipe, as server/progress.ts keeps it. */
let rows, calls, network, session;
globalThis.fetch = async (url, { method, body, headers }) => {
  if (network === 'off') throw new TypeError('offline');
  const id = url.match(/recipes\/(\w+)\/progress/)[1],
    row = rows.get(id),
    now = Date.now(),
    answer = (status, x) => ({ ok: status === 200, status, json: async () => x });
  calls.push(method);
  if (headers['popote-account'] !== session) return answer(401, { error: 'no', code: 'account.loginRequired' });
  if (method === 'GET') {
    const same = !row || String(row.version) === new URL(url, 'http://x').searchParams.get('since');
    return answer(200, { now, version: row?.version ?? 0, ...(same ? {} : { progress: row.p }) });
  }
  const b = JSON.parse(body);
  if (row && row.version !== b.since) return answer(200, { now, version: row.version, progress: row.p });
  const version = Math.max(now, b.since + 1);
  rows.set(id, { version, p: cleanProgress(b.progress, now) });
  return answer(200, { now, version });
};
/** The other device: changes what the server has. */
const other = (ings, { clear = false, id = 'r1', servings = null } = {}) => {
  const row = rows.get(id);
  const p = progressOf(lines, { ings: new Set(ings), steps: new Set(), servings, factor: row?.p.factor }, row?.p ?? null, clear);
  // As the app before it knew of the factor: dropped, its date kept.
  delete p.factor;
  rows.set(id, { version: Math.max(Date.now(), (row?.version ?? 0) + 1), p });
};
const atServer = (id = 'r1') => (rows.has(id) ? [...ticksOn(rows.get(id).p, lines).ings] : null);

/** A recipe page: what it shows, and ticking on it. */
let page;
const open = (id = 'r1', wait) => {
  let progress = mergeProgress(lines, readProgress(id) ?? null),
    left = false;
  const p = {
    shows: () => [...ticksOn(progress, lines).ings],
    servings: () => progress.servings,
    progress: () => progress,
    tick: (ings, clear = false, servings = progress.servings) => {
      progress = progressOf(lines, { ings: new Set(ings), steps: new Set(), servings }, progress, clear);
      sync.changed();
    },
    leave: () => {
      left = true;
      win.dispatchEvent(new Event('hashchange'));
    },
    out: 0,
  };
  const sync = syncProgress(
    { id, lines, progress: () => progress, show: x => (progress = x), here: () => !left, signedOut: () => p.out++ },
    readProgress(id) ?? { version: 0, unsent: false },
    wait,
  );
  page = p;
  return p;
};
/** Time passes, each answer coming at once. */
const pass = async ms => {
  for (let left = ms; left >= 0; left -= 100) {
    mock.timers.tick(Math.min(100, left));
    for (let i = 0; i < 20; i++) await Promise.resolve();
    if (!left) break;
  }
};
const visible = state => {
  doc.visibilityState = state;
  doc.dispatchEvent(new Event('visibilitychange'));
};
const asked = () => calls.splice(0).join(' ');

beforeEach(() => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse('2026-12-23T12:00:00Z') });
  store.clear();
  rows = new Map();
  calls = [];
  network = 'on';
  session = 'acc-a';
  doc.visibilityState = 'visible';
  ticksBelongTo('acc-a');
});
afterEach(() => {
  page?.leave();
  page = null;
  mock.timers.reset();
});

test('a tick goes in a moment, those that follow it together', async () => {
  open();
  await pass(0);
  assert.equal(asked(), 'GET');
  page.tick([0]);
  await pass(SOON - 100);
  assert.equal(asked(), '');
  await pass(100);
  assert.equal(asked(), 'PUT');
  assert.deepEqual(atServer(), [0]);
  assert.equal(readProgress('r1').unsent, false);
  for (const n of [1, 2, 3]) {
    page.tick([...page.shows(), n]);
    await pass(300);
  }
  assert.equal(asked(), '');
  await pass(GAP);
  assert.equal(asked(), 'PUT', 'at most one write per GAP');
  assert.deepEqual(atServer(), [0, 1, 2, 3]);
});

test("the other device's ticks: when it opens, then every few seconds, then less often, then not at all", async () => {
  other([1]);
  open();
  await pass(0);
  assert.deepEqual(page.shows(), [1]);
  other([1, 2], { servings: 8 });
  await pass(LOOK);
  assert.deepEqual([page.shows(), page.servings()], [[1, 2], 8]);
  asked();
  await pass(LULL);
  const quick = calls.splice(0).length;
  assert.ok(quick > LULL / LOOK - 5 && quick <= LULL / LOOK, String(quick));
  await pass(LULL);
  assert.ok(Math.abs(calls.splice(0).length - LULL / LOOK_SLOWLY) <= 1);
  await pass(DONE);
  asked();
  await pass(DONE);
  assert.equal(asked(), '', 'nobody is cooking any more');
  page.tick([3]);
  await pass(SOON);
  assert.equal(asked(), 'PUT');
});

test('a recipe with no tick: one look; passed by: none; signed out: never', async () => {
  open();
  await pass(5 * LOOK_SLOWLY);
  assert.equal(asked(), 'GET');
  page.leave();
  open('r2', 400);
  await pass(300);
  page.leave();
  await pass(1000);
  assert.equal(asked(), '');
  ticksBelongTo(null);
  open();
  page.tick([0]);
  await pass(LOOK_SLOWLY);
  visible('hidden');
  await sendUnsent();
  assert.equal(asked(), '');
  assert.deepEqual([...ticksOn(readProgress('r1'), lines).ings], [0], 'kept on the device');
});

test('both ticked at once: the first one saved, the other merged and sent again', async () => {
  other([0]);
  open();
  await pass(0);
  asked();
  page.tick([0, 1]);
  other([0, 2]);
  await pass(SOON);
  assert.deepEqual(page.shows(), [0, 1, 2]);
  await pass(SOON);
  assert.equal(asked(), 'PUT PUT');
  assert.deepEqual(atServer(), [0, 1, 2]);
  await pass(LOOK);
  assert.equal(asked(), 'GET', 'settled');
});

test('cleared elsewhere, then undone there', async () => {
  open();
  page.tick([0, 1]);
  await pass(1000);
  mock.timers.tick(10);
  other([], { clear: true });
  await pass(LOOK);
  assert.deepEqual(page.shows(), []);
  other([0, 1]);
  await pass(LOOK);
  assert.deepEqual(page.shows(), [0, 1]);
});

test('nothing in the background; a change not sent goes when the page is hidden, and it looks when it is back', async () => {
  open();
  await pass(0);
  page.tick([0]);
  visible('hidden');
  await pass(0);
  assert.equal(asked(), 'GET PUT');
  await pass(LULL);
  assert.equal(asked(), '');
  other([0, 1]);
  visible('visible');
  win.dispatchEvent(new Event('pageshow'));
  win.dispatchEvent(new Event('focus'));
  await pass(0);
  assert.equal(asked(), 'GET', 'one look');
  assert.deepEqual(page.shows(), [0, 1]);
});

test('without a network: ticked at once, sent when it is back, merged with what the others did', async () => {
  open();
  page.tick([0]);
  await pass(1000);
  network = 'off';
  page.tick([0, 1]);
  await pass(60_000);
  assert.deepEqual(page.shows(), [0, 1]);
  other([0, 2]);
  network = 'on';
  win.dispatchEvent(new Event('online'));
  await pass(1000);
  assert.deepEqual(page.shows(), [0, 1, 2]);
  assert.deepEqual(atServer(), [0, 1, 2]);
});

test('ticked without a network, then left: sent later, unless another device came first', async () => {
  network = 'off';
  for (const id of ['r1', 'r2']) {
    open(id);
    page.tick([0]);
    await pass(1000);
    page.leave();
    await pass(0);
  }
  network = 'on';
  other([1], { id: 'r2' });
  globalThis.location.hash = '#';
  await sendUnsent();
  globalThis.location.hash = '#r=r1';
  assert.deepEqual([atServer('r1'), atServer('r2')], [[0], [1]]);
  assert.deepEqual([readProgress('r1').unsent, readProgress('r2').unsent], [false, true]);
  open('r2');
  await pass(1000);
  assert.deepEqual(
    [page.shows(), atServer('r2')],
    [
      [0, 1],
      [0, 1],
    ],
  );
});

test('someone else signed in meanwhile, in another tab: nothing goes to them', async () => {
  open();
  await pass(0);
  session = 'acc-b';
  page.tick([0]);
  await pass(LOOK_SLOWLY * 2);
  assert.equal(asked(), 'GET PUT', 'refused once, and not asked again');
  assert.equal(page.out, 1);
  assert.equal(rows.size, 0);
  assert.equal(readProgress('r1').unsent, true, 'still on the device, for its own account');
});

test('left in the middle of a request: what was ticked since still goes', async () => {
  open();
  page.tick([0]);
  const real = globalThis.fetch;
  let release;
  globalThis.fetch = async (...a) => {
    await new Promise(r => (release = r));
    globalThis.fetch = real;
    return real(...a);
  };
  await pass(SOON);
  page.tick([0, 1]);
  page.leave();
  release();
  await pass(100);
  assert.deepEqual(atServer(), [0, 1]);
  assert.equal(readProgress('r1').unsent, false);
});

test('how many times a recipe without servings is made follows too, and an older app does not take it away', async () => {
  const twice = progressOf(lines, { ings: new Set(), steps: new Set(), servings: null, factor: 2 });
  rows.set('r1', { version: Date.now(), p: twice });
  open();
  await pass(100);
  assert.equal(page.progress().factor, 2);
  // Ticked on a device whose app does not know of it.
  await pass(1000);
  other([1]);
  assert.equal(rows.get('r1').p.factor, undefined);
  await pass(LOOK + GAP + SOON);
  assert.deepEqual([page.shows(), page.progress().factor], [[1], 2]);
  assert.deepEqual([atServer(), rows.get('r1').p.factor], [[1], 2], 'given back to the server');
  asked();
  await pass(LOOK * 2);
  assert.ok(!asked().includes('PUT'), 'once');
});
