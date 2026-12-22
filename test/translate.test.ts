// The translation queue and Workers AI's daily budget (server/translate.ts), on Popote's migrations in an empty SQLite
// database (node:sqlite, behind a small stand-in for D1), with a fake model. Made-up recipes only.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import {
  DAILY_CAP,
  MAX_TRIES,
  PRIORITY,
  STUCK_MS,
  afterSave,
  budget,
  claim,
  drain,
  enqueue,
  estimate,
  fakeTranslator,
  readAnswer,
  reserve,
  saveTranslation,
  stateOf,
  textOf,
  today,
  work,
  type Translator,
} from '../server/translate.ts';
import { segments, sourceHash } from '../shared/translation.ts';
import type { Env, RecipeRow } from '../server/types.ts';

/** D1's calls over node:sqlite: prepare, bind, first, all, run. */
function d1(db: DatabaseSync): D1Database {
  const stmt = (sql: string, args: SQLInputValue[] = []): unknown => ({
    bind: (...a: SQLInputValue[]) => stmt(sql, a),
    first: async () => {
      const r = db.prepare(sql).get(...args);
      return r ? { ...r } : null;
    },
    all: async () => ({
      results: db
        .prepare(sql)
        .all(...args)
        .map(r => ({ ...r })),
    }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  });
  return { prepare: (sql: string) => stmt(sql) } as unknown as D1Database;
}
const DIR = new URL('../migrations/', import.meta.url);
function setup(extra: Partial<Env> = {}): { env: Env; db: DatabaseSync } {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(DIR)
    .filter(f => f.endsWith('.sql'))
    .sort())
    db.exec(readFileSync(new URL(f, DIR), 'utf8'));
  return { db, env: { DB: d1(db), DEV: '1', ...extra } };
}
let n = 0;
function recipe(db: DatabaseSync, fields: Partial<RecipeRow> = {}): string {
  const id = fields.id ?? `r${++n}`,
    t = new Date().toISOString();
  db.prepare(`INSERT INTO recipes (id, owner, author, title, ingredients, steps, lang, created, updated) VALUES (?,?,?,?,?,?,?,?,?)`).run(
    id,
    'a1',
    'A',
    fields.title ?? 'Soupe aux pois',
    fields.ingredients ?? JSON.stringify([{ q: 2, u: 'cup', t: 'pois jaunes' }, 'Sel']),
    fields.steps ?? JSON.stringify(['Faire tremper les pois.', 'Mijoter trois heures.']),
    fields.lang === undefined ? 'fr' : fields.lang,
    t,
    t,
  );
  return id;
}
const requests = (db: DatabaseSync): unknown[] =>
  db
    .prepare('SELECT recipe_id, lang, priority, status FROM translation_requests ORDER BY id')
    .all()
    .map(r => ({ ...r }));
const row = (db: DatabaseSync, id: string, lang: string) =>
  db.prepare('SELECT * FROM recipe_translations WHERE recipe_id=? AND lang=?').get(id, lang) as Record<string, unknown> | undefined;

test('a new recipe queues its other automatic language; reading it makes it', async () => {
  const { env, db } = setup();
  const id = recipe(db);
  await afterSave(env, id);
  assert.deepEqual(requests(db), [{ recipe_id: id, lang: 'en', priority: PRIORITY.auto, status: 'queued' }], 'French: English is queued');
  await afterSave(env, id);
  assert.equal(requests(db).length, 1, 'once');
  assert.deepEqual(await drain(env, 5), ['translated']);
  const t = row(db, id, 'en')!;
  assert.equal(t.title, '[en] Soupe aux pois');
  assert.equal(t.origin, 'machine');
  assert.equal(t.model, 'fake');
  assert.deepEqual(JSON.parse(String(t.ingredients)), [{ q: 2, u: 'cup', t: '[en] pois jaunes' }, '[en] Sel']);
  assert.deepEqual(requests(db), [{ recipe_id: id, lang: 'en', priority: 1, status: 'done' }]);
  assert.ok((await budget(env)).neurons > 0, 'its neurons are counted');
});

test('an older recipe without a language gets the one its text is in, kept', async () => {
  const { env, db } = setup();
  const id = recipe(db, {
    lang: null,
    title: 'Pea soup',
    ingredients: JSON.stringify(['2 cups of yellow peas', 'Salt and pepper']),
    steps: JSON.stringify(['Soak the peas overnight.', 'Simmer for three hours with the ham.']),
  });
  await afterSave(env, id);
  assert.equal(db.prepare('SELECT lang FROM recipes WHERE id=?').get(id)?.lang, 'en');
  assert.deepEqual(
    requests(db).map(r => (r as { lang: string }).lang),
    ['fr'],
  );
  const unclear = recipe(db, { lang: null, title: 'Xyz', ingredients: '[]', steps: '[]' });
  await afterSave(env, unclear);
  assert.equal(
    db.prepare('SELECT lang FROM recipes WHERE id=?').get(unclear)?.lang,
    'fr',
    'unclear: French, the language of those recipes',
  );
});

test('the queue: the most urgent first, then the oldest; a request stuck working is taken again', async () => {
  const { env, db } = setup();
  const [a, b, c] = [recipe(db), recipe(db), recipe(db)];
  await enqueue(env, a, 'it', PRIORITY.batch, 'a1');
  await enqueue(env, b, 'en', PRIORITY.auto, null);
  await enqueue(env, c, 'de', PRIORITY.batch, 'a1');
  await enqueue(env, c, 'es', PRIORITY.reading, 'a2');
  // Asked again while reading: it moves up, it is not doubled.
  await enqueue(env, a, 'it', PRIORITY.reading, 'a2');
  assert.equal(requests(db).length, 4);
  const order: string[] = [];
  for (let q = await claim(env); q; q = await claim(env)) order.push(`${q.recipe_id}:${q.lang}`);
  assert.deepEqual(order, [`${a}:it`, `${c}:es`, `${b}:en`, `${c}:de`]);
  assert.equal(await claim(env), null, 'all taken');
  db.prepare("UPDATE translation_requests SET updated='2000-01-01T00:00:00.000Z' WHERE lang='de'").run();
  assert.equal((await claim(env))?.lang, 'de', 'taken again after its worker died');
});

test('the budget: a call reserves its neurons, and nothing runs past the day’s cap', async () => {
  const { env, db } = setup({ TRANSLATE_DAILY_NEURONS: '100' });
  assert.equal(await reserve(env, 60), true);
  assert.equal(await reserve(env, 50), false, 'past the cap');
  assert.equal(await reserve(env, 40), true, 'up to the cap');
  assert.deepEqual(await budget(env), { day: today(), neurons: 100, calls: 2, cap: 100 });
  assert.equal(await reserve(env, 1, '2099-01-01'), true, 'another day starts afresh');
  // At the cap, a request waits in the queue as it was (its try not counted), and the queue stops.
  const id = recipe(db);
  await afterSave(env, id);
  const other = recipe(db);
  await afterSave(env, other);
  assert.deepEqual(await drain(env, 5), [], 'spent: nothing is taken');
  const left = (): unknown[] =>
    db
      .prepare('SELECT status, tries FROM translation_requests ORDER BY id')
      .all()
      .map(r => ({ ...r }));
  assert.deepEqual(left(), [
    { status: 'queued', tries: 0 },
    { status: 'queued', tries: 0 },
  ]);
  // Some left, but less than this recipe would cost: the request goes back to the queue as it was.
  db.prepare('UPDATE translation_budget SET neurons=99.5 WHERE day=?').run(today());
  assert.equal(await work(env, (await claim(env))!, { ...fakeTranslator, model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast' }), 'budget');
  assert.deepEqual(left(), [
    { status: 'queued', tries: 0 },
    { status: 'queued', tries: 0 },
  ]);
  assert.equal(row(db, id, 'en'), undefined);
  assert.equal((await budget(env)).neurons, 99.5, 'nothing spent');
  // The default cap: a fifth of the free 10,000 neurons, and never above them.
  assert.equal((await budget(setup().env)).cap, DAILY_CAP);
  assert.equal((await budget(setup({ TRANSLATE_DAILY_NEURONS: '50000' }).env)).cap, 10_000);
});

test('the actual use replaces the estimate', async () => {
  const { env, db } = setup();
  const id = recipe(db);
  const r = db.prepare('SELECT * FROM recipes WHERE id=?').get(id) as unknown as RecipeRow;
  const cheap: Translator = {
    model: fakeTranslator.model,
    translate: async (s, f, t) => ({ ...(await fakeTranslator.translate(s, f, t)), input: 0, output: 0 }),
  };
  assert.ok(estimate('@cf/google/gemma-4-26b-a4b-it', segments(textOf(r)), 'en') > 0);
  await enqueue(env, id, 'en', 1, null);
  assert.equal(await work(env, (await claim(env))!, cheap), 'translated');
  assert.equal((await budget(env)).neurons, 0);
  assert.equal((await budget(env)).calls, 1);
});

test('editing: a machine translation is made again, a human one is marked to review and never replaced', async () => {
  const { env, db } = setup();
  const id = recipe(db);
  await afterSave(env, id);
  await drain(env, 1);
  const r = db.prepare('SELECT * FROM recipes WHERE id=?').get(id) as unknown as RecipeRow;
  await saveTranslation(env, id, 'de', { ...textOf(r), title: 'Erbsensuppe' }, await sourceHash(textOf(r), 'fr'), { human: 'a1' });
  db.prepare('UPDATE recipes SET steps=? WHERE id=?').run(
    JSON.stringify(['Faire tremper les pois la veille.', 'Mijoter trois heures.']),
    id,
  );
  await afterSave(env, id);
  assert.deepEqual(
    requests(db).filter(q => (q as { status: string }).status === 'queued'),
    [{ recipe_id: id, lang: 'en', priority: PRIORITY.auto, status: 'queued' }],
  );
  assert.equal(row(db, id, 'de')!.review, 1);
  await drain(env, 5);
  assert.equal(JSON.parse(String(row(db, id, 'en')!.steps))[0], '[en] Faire tremper les pois la veille.');
  // A model asked for German anyway leaves the person's translation alone.
  await enqueue(env, id, 'de', PRIORITY.reading, 'a2');
  assert.deepEqual(await drain(env, 5), ['skipped']);
  assert.equal(row(db, id, 'de')!.title, 'Erbsensuppe');
  assert.equal(row(db, id, 'de')!.origin, 'human');
  // Nor does a model's answer stored later replace it.
  assert.equal(await saveTranslation(env, id, 'de', { ...textOf(r), title: '[de] x' }, 'h', { model: 'm' }), false);
  // A quantity changed only: the translations stay up to date.
  const before = requests(db).length;
  db.prepare('UPDATE recipes SET ingredients=? WHERE id=?').run(JSON.stringify([{ q: 3, u: 'cup', t: 'pois jaunes' }, 'Sel']), id);
  await afterSave(env, id);
  assert.equal(requests(db).length, before);
});

test('a model’s answer that does not fit is tried again, then given up', async () => {
  const { env, db } = setup();
  const id = recipe(db);
  const broken: Translator = { model: 'fake', translate: async () => ({ texts: ['only one'], input: 10, output: 10 }) };
  await enqueue(env, id, 'en', 1, null);
  const outcomes = [];
  for (let k = 0; k < MAX_TRIES; k++) outcomes.push(await work(env, (await claim(env))!, broken));
  assert.deepEqual(outcomes, ['retry', 'retry', 'failed']);
  const q = db.prepare('SELECT status, tries, error FROM translation_requests').get() as { status: string; tries: number; error: string };
  assert.equal(q.status, 'failed');
  assert.match(q.error, /did not fit/);
  assert.equal(await claim(env), null);
});

test('a request’s state: one left working by an interrupted run waits, like the queued ones', () => {
  const now = new Date().toISOString(),
    old = new Date(Date.now() - STUCK_MS - 1000).toISOString();
  assert.equal(stateOf({ status: 'working', updated: now }, true), 'working');
  assert.equal(stateOf({ status: 'working', updated: old }, false), 'queued');
  assert.equal(stateOf({ status: 'working', updated: old }, true), 'tomorrow');
  assert.equal(stateOf({ status: 'queued', updated: old }, false), 'queued');
  assert.equal(stateOf({ status: 'failed', updated: now }, true), 'failed');
});

test('readAnswer: the model’s JSON, even wrapped', () => {
  assert.deepEqual(readAnswer('{"t": ["a", "b"]}'), ['a', 'b']);
  assert.deepEqual(readAnswer('```json\n{"t": ["a"]}\n```'), ['a']);
  assert.deepEqual(readAnswer({ t: ['a'] }), ['a']);
  assert.equal(readAnswer('Sorry.'), null);
  assert.equal(readAnswer('{"t": "a"}'), null);
});
