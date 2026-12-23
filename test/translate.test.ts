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
  modelInto,
  modelsByLang,
  prompt,
  readAnswer,
  reserve,
  saveTranslation,
  stateOf,
  textOf,
  today,
  translator,
  trapsIn,
  work,
  versionFor,
  type Translator,
} from '../server/translate.ts';
import { TITLES, TITLES_AGAIN, TITLES_SHARE, queueTitles, workTitles } from '../server/titles.ts';
import { redo, redoRows, type RedoRow } from '../scripts/redo.ts';
import { segments, sourceHash, type Translatable } from '../shared/translation.ts';
import type { Lang } from 'descaps-common';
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
  return {
    prepare: (sql: string) => stmt(sql),
    batch: async (all: D1PreparedStatement[]) => {
      for (const s of all) await s.run();
    },
  } as unknown as D1Database;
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
  assert.ok(estimate('@cf/google/gemma-4-26b-a4b-it', segments(textOf(r)), 'fr', 'en') > 0);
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

// ---- What opening a recipe starts ----

const recipeRow = (db: DatabaseSync, id: string): RecipeRow =>
  db.prepare('SELECT * FROM recipes WHERE id=?').get(id) as unknown as RecipeRow;
/** The translation opening the recipe starts, for a reader of a page in this language. */
const starts = async (
  { env, db }: { env: Env; db: DatabaseSync },
  id: string,
  page: Lang,
  o: { reading?: Lang[]; asked?: Lang | 'original'; out?: boolean } = {},
): Promise<unknown> => (await versionFor(env, recipeRow(db, id), page, o.reading ?? [], o.asked ?? null, !o.out)).view.auto;

test('opening a recipe starts its translation into the page’s language: signed in only, reading languages respected', async () => {
  const s = setup();
  const id = recipe(s.db);
  assert.deepEqual(await starts(s, id, 'es'), { lang: 'es', status: 'queued' });
  assert.deepEqual(requests(s.db), [], 'reading it (or fetching it ahead) queues nothing by itself');
  assert.equal(await starts(s, id, 'es', { out: true }), null, 'signed out: nothing, not even a French or English version');
  assert.equal(await starts(s, id, 'en', { out: true }), null);
  assert.equal(await starts(s, id, 'fr'), null, 'written in it');
  assert.equal(await starts(s, id, 'es', { asked: 'original' }), null, 'a version asked for');
  assert.equal(await starts(s, id, 'es', { asked: 'es' }), null);
  assert.equal(await starts(s, id, 'es', { reading: ['fr'] }), null, 'written in a language they read');
  assert.deepEqual(await starts(s, id, 'es', { reading: ['de'] }), { lang: 'es', status: 'queued' });
  assert.deepEqual(await starts(s, id, 'en', { reading: ['fr'] }), { lang: 'en', status: 'queued' }, 'French and English: always');
  await enqueue(s.env, id, 'en', PRIORITY.auto, null);
  await drain(s.env);
  assert.equal(await starts(s, id, 'es', { reading: ['en'] }), null, 'translated into a language they read');
  assert.equal(await starts({ ...s, env: { DB: s.env.DB } }, id, 'es'), null, 'no translator here');
});

test('opening: the budget spent waits for tomorrow; a failure of the last day is not tried again; a stale one is', async () => {
  const s = setup(),
    { env, db } = s;
  const id = recipe(db);
  await reserve(env, DAILY_CAP);
  assert.deepEqual(await starts(s, id, 'es'), { lang: 'es', status: 'tomorrow' });
  db.exec('DELETE FROM translation_budget');
  await enqueue(env, id, 'es', 0, 'a1');
  db.exec("UPDATE translation_requests SET status='failed'");
  assert.equal(await starts(s, id, 'es'), null, 'failed today');
  assert.deepEqual(await starts(s, id, 'de'), { lang: 'de', status: 'queued' }, 'another language is another matter');
  db.exec("UPDATE translation_requests SET updated='2000-01-01T00:00:00.000Z'");
  assert.deepEqual(await starts(s, id, 'es'), { lang: 'es', status: 'queued' }, 'long ago');
  await enqueue(env, id, 'es', 0, 'a1');
  await drain(env);
  assert.equal(await starts(s, id, 'es'), null, 'made');
  db.prepare('UPDATE recipes SET title=? WHERE id=?').run('Soupe aux pois et au jambon', id);
  assert.deepEqual(await starts(s, id, 'es'), { lang: 'es', status: 'queued' }, 'out of date');
  await saveTranslation(env, id, 'es', textOf(recipeRow(db, id)), 'old', { human: 'a1' });
  assert.equal(await starts(s, id, 'es'), null, 'someone’s translation is never made again');
});

// ---- Titles alone, for the lists ----

const titles = (db: DatabaseSync): unknown[] =>
  db
    .prepare('SELECT recipe_id, lang, title, status, tries FROM title_translations ORDER BY rowid')
    .all()
    .map(r => Object.values(r));

test('titles: many per call, after the recipes read and the French and English versions, before a batch', async () => {
  const { env, db } = setup();
  const ids = Array.from({ length: TITLES + 2 }, (_, k) => recipe(db, { title: `Soupe ${k}` }));
  const calls: number[] = [];
  await queueTitles(env, ids, 'es', []);
  await queueTitles(env, ids, 'es', []);
  assert.equal(titles(db).length, ids.length, 'queued once');
  assert.deepEqual(requests(db), [], 'not among the recipes to translate');
  await enqueue(env, ids[0], 'pt', PRIORITY.batch, 'a1');
  await enqueue(env, ids[0], 'en', PRIORITY.auto, null);
  await enqueue(env, ids[0], 'de', PRIORITY.reading, 'a1');
  const done = (): string[] =>
    db
      .prepare("SELECT lang FROM translation_requests WHERE status='done' ORDER BY updated, id")
      .all()
      .map(r => String(r.lang));
  const made = (): number => Number(db.prepare("SELECT COUNT(*) n FROM title_translations WHERE status='done'").get()!.n);
  for (let k = 0; k < 5; k++) {
    await drain(env, 1);
    calls.push(made());
  }
  assert.deepEqual(calls, [0, 0, TITLES, TITLES + 2, TITLES + 2]);
  assert.deepEqual(done().sort(), ['de', 'en', 'pt']);
  assert.deepEqual(titles(db)[1], [ids[1], 'es', '[es] Soupe 1', 'done', 1]);
  assert.equal(row(db, ids[1], 'es'), undefined, 'the recipe itself is not translated');
  assert.deepEqual(await starts({ env, db }, ids[1], 'es'), { lang: 'es', status: 'queued' }, 'opening it still translates it');
  assert.equal((await budget(env)).calls, 5, 'two calls for 42 titles');
});

test('titles: not for one readable already; a changed title is made again; one made needless is dropped', async () => {
  const { env, db } = setup();
  const [fr, es, en] = [recipe(db), recipe(db, { lang: 'es', title: 'Sopa' }), recipe(db, { title: 'Tarte' })];
  await saveTranslation(env, en, 'en', { ...textOf(recipeRow(db, en)), title: 'Pie' }, 'h', { model: 'm' });
  await queueTitles(env, [fr, es, en], 'es', ['en']);
  assert.deepEqual(titles(db), [[fr, 'es', null, 'queued', 0]], 'neither written in it, nor translated into a language read');
  await queueTitles(env, [fr], 'de', ['fr']);
  assert.equal(titles(db).length, 1, 'written in a language read');
  assert.equal(await workTitles(env, fakeTranslator), 'translated');
  await queueTitles(env, [fr], 'es', []);
  assert.deepEqual(titles(db), [[fr, 'es', '[es] Soupe aux pois', 'done', 1]], 'kept');
  db.prepare('UPDATE recipes SET title=? WHERE id=?').run('Soupe aux lentilles', fr);
  await queueTitles(env, [fr], 'es', []);
  assert.deepEqual(titles(db), [[fr, 'es', null, 'queued', 0]], 'changed since');
  // Translated in full before its turn: its title alone is not needed any more.
  await saveTranslation(env, fr, 'es', textOf(recipeRow(db, fr)), 'h', { model: 'm' });
  assert.equal(await workTitles(env, fakeTranslator), 'skipped');
  assert.deepEqual(titles(db), []);
  assert.equal((await budget(env)).calls, 1);
});

test('titles: an older recipe’s language is worked out first; each language apart', async () => {
  const { env, db } = setup();
  const old = recipe(db, { lang: null, title: 'Xyz', ingredients: '[]', steps: '[]' }),
    english = recipe(db, { lang: 'en', title: 'Soup' });
  await queueTitles(env, [old, english], 'es', []);
  const asked: string[] = [];
  const spy: Translator = {
    model: 'fake',
    translate: (s, f, t) => {
      asked.push(`${f}>${t}:${s.map(x => x.text)}`);
      return fakeTranslator.translate(s, f, t);
    },
  };
  await workTitles(env, spy);
  await workTitles(env, spy);
  assert.deepEqual(asked, ['fr>es:Xyz', 'en>es:Soup']);
  assert.equal(await workTitles(env, spy), null, 'none left');
});

test('titles stop at their part of the budget: the rest is for the recipes being read', async () => {
  const { env, db } = setup();
  const id = recipe(db);
  await queueTitles(env, [id], 'es', []);
  await reserve(env, DAILY_CAP * TITLES_SHARE);
  assert.equal(await workTitles(env, fakeTranslator), null);
  // Some room, but less than the call would take: given back as they were.
  db.prepare('UPDATE translation_budget SET neurons=?').run(DAILY_CAP * TITLES_SHARE - 0.01);
  assert.equal(await workTitles(env, fakeTranslator), null);
  assert.deepEqual(titles(db), [[id, 'es', null, 'queued', 0]], 'waiting, no try counted');
  await enqueue(env, id, 'de', PRIORITY.reading, 'a1');
  assert.deepEqual(await drain(env, 3), ['translated'], 'a recipe still is');
  assert.equal(titles(db).length, 1);
});

test('titles: an answer that does not fit is tried again in smaller batches, then given up for a day', async () => {
  const { env, db } = setup();
  const ids = Array.from({ length: TITLES_AGAIN + 1 }, (_, k) => recipe(db, { title: `Tarte ${k}` }));
  await queueTitles(env, ids, 'es', []);
  const sizes: number[] = [];
  const short: Translator = {
    model: 'fake',
    translate: async s => {
      sizes.push(s.length);
      return { texts: s.slice(1).map(x => x.text), input: 10, output: 10 };
    },
  };
  while (await workTitles(env, short));
  assert.deepEqual(sizes, [TITLES_AGAIN + 1, TITLES_AGAIN, 1, TITLES_AGAIN, 1]);
  assert.ok(titles(db).every(t => (t as unknown[])[3] === 'failed' && (t as unknown[])[2] === null));
  await queueTitles(env, ids, 'es', []);
  assert.equal(await workTitles(env, fakeTranslator), null, 'not queued again the same day');
  db.exec("UPDATE title_translations SET updated='2000-01-01T00:00:00.000Z'");
  await queueTitles(env, ids, 'es', []);
  assert.equal(await workTitles(env, fakeTranslator), 'translated');
  // One empty title among good ones: only that one is tried again.
  const [a, b] = [recipe(db, { title: 'Un' }), recipe(db, { title: 'Deux' })];
  await queueTitles(env, [a, b], 'es', []);
  await workTitles(env, { model: 'fake', translate: async () => ({ texts: ['Uno', ' '], input: 1, output: 1 }) });
  assert.deepEqual(titles(db).slice(-2), [
    [a, 'es', 'Uno', 'done', 1],
    [b, 'es', null, 'queued', 1],
  ]);
});

test('titles have a prompt of their own, and what a batch should cost', () => {
  const segs = Array.from({ length: TITLES }, () => ({ kind: 'title' as const, text: 'Tarte aux pommes et à l’érable' }));
  assert.deepEqual(JSON.parse(prompt(segs, 'fr', 'es')[1].content).items[0], 'Tarte aux pommes et à l’érable');
  const model = '@cf/google/gemma-4-26b-a4b-it';
  const cost = estimate(model, segs, 'fr', 'es');
  assert.ok(cost > 10 && cost < 40, `${cost} neurons`);
});

// ---- Known cooking traps, and a model per language ----

const sample = JSON.parse(readFileSync(new URL('./fixtures/translation-sample.json', import.meta.url), 'utf8')) as {
  recipes: { id: string; lang: Lang; text: Translatable }[];
  titles: Record<string, string[]>;
};
const GEMMA = '@cf/google/gemma-4-26b-a4b-it',
  GPT = '@cf/openai/gpt-oss-120b';
const title = (text: string) => [{ kind: 'title' as const, text }];
const system = (text: string, from: Lang, to: Lang): string => prompt(title(text), from, to)[0].content;

test('prompts: a trap’s hint is sent only when the text holds it, by the language it is written in', () => {
  const plain = system('Tomato soup', 'en', 'es');
  assert.doesNotMatch(plain, /Beware/);
  const es = system('Cranberry Biscuit Pudding', 'en', 'es');
  assert.ok(es.startsWith(plain), 'the same prompt, and the hints after it');
  assert.match(es, /bread roll.*Spanish, always write: panecillo/);
  assert.match(es, /arándano rojo/);
  assert.doesNotMatch(es, /broil|half-and-half/);
  assert.match(system('Biscuits', 'en', 'pt'), /pãozinho/);
  assert.match(system('Biscuits', 'en', 'fr'), /petit pain/);
  assert.match(system('Biscuits', 'en', 'ja'), /bread roll[^\n]*sponge cake\.$/, 'no word given: only what it is');
  // A French « biscuit » is a cookie: said into English only, where the model kept the word.
  assert.match(system('Biscuits aux canneberges', 'fr', 'en'), /cookie/);
  assert.doesNotMatch(system('Biscuits aux canneberges', 'fr', 'en'), /bread roll/);
  assert.doesNotMatch(system('Biscuits à l’avoine', 'fr', 'es'), /Beware/);
  assert.match(system('Pain au soda à pâte', 'fr', 'es'), /bicarbonato de sodio/);
  for (const t of ['Digestive biscuit crust', 'Biscuiterie', 'Blueberry pie', 'Boiled ham'])
    assert.equal(trapsIn([t], 'en', 'es').length, 0, t);
  assert.equal(trapsIn(['Broiled fish', 'Half and half', 'CRANBERRIES', 'Tea biscuits'], 'en', 'es').length, 4);
});

test('prompts: a recipe’s hints come from all its texts; the family joke stays; the estimate counts them', () => {
  const [wreath, glaces] = sample.recipes.map(r => segments(r.text));
  const to = prompt(wreath, 'en', 'es')[0].content;
  for (const word of ['panecillo', 'arándano rojo', 'crema ligera', 'gratinar']) assert.ok(to.includes(word), word);
  assert.match(prompt(glaces, 'fr', 'en')[0].content, /screwdriver, never by toothpick/);
  assert.ok(estimate(GEMMA, title('Biscuit pie'), 'en', 'es') > estimate(GEMMA, title('Raisin pie'), 'en', 'es'));
});

test('a model per target language: the one called, its options, what is reserved and counted, and the model kept', async () => {
  assert.deepEqual(modelsByLang(` ht = ${GPT}, xx=${GPT}, es=, junk`), { ht: GPT });
  assert.deepEqual(modelsByLang(undefined), {});
  const { env, db } = setup();
  const calls: { model: string; input: Record<string, unknown>; reserved: number }[] = [];
  const reserved = (): number => Number(db.prepare('SELECT neurons FROM translation_budget').get()?.neurons);
  const AI = {
    run: async (model: string, input: unknown) => {
      calls.push({ model, input: input as Record<string, unknown>, reserved: reserved() });
      const { count } = JSON.parse((input as { messages: { content: string }[] }).messages[1].content);
      return { response: { t: Array(count).fill('x') }, usage: { prompt_tokens: 1000, completion_tokens: 1000 } };
    },
  };
  const live: Env = { DB: env.DB, AI, TRANSLATE_MODELS: `ht=${GPT}` };
  const tr = translator(live)!;
  assert.deepEqual([modelInto(tr, 'ht'), modelInto(tr, 'es')], [GPT, GEMMA]);
  assert.equal(modelInto(translator({ DB: env.DB, AI })!, 'ht'), GEMMA, 'one model for all by default');
  const id = recipe(db),
    other = recipe(db);
  const segs = segments(textOf(recipeRow(db, id)));
  await enqueue(live, id, 'ht', PRIORITY.reading, 'a1');
  assert.deepEqual(await drain(live), ['translated']);
  assert.equal(calls[0].model, GPT);
  assert.equal(calls[0].input.reasoning_effort, 'low');
  assert.equal(calls[0].reserved, estimate(GPT, segs, 'fr', 'ht'), 'its own price, its thinking included');
  assert.ok(calls[0].reserved > estimate(GEMMA, segs, 'fr', 'ht') * 4);
  assert.ok(Math.abs((await budget(live)).neurons - 100) < 0.001, '31.818 + 68.182 for a thousand tokens each way');
  assert.equal(row(db, id, 'ht')!.model, GPT);
  await enqueue(live, id, 'es', PRIORITY.reading, 'a1');
  await drain(live);
  assert.equal(calls[1].model, GEMMA);
  assert.equal(row(db, id, 'es')!.model, GEMMA);
  await queueTitles(live, [other], 'ht', []);
  await drain(live);
  assert.equal(calls[2].model, GPT, 'the titles too');
  assert.equal(db.prepare('SELECT model FROM title_translations').get()!.model, GPT);
});

// ---- Making the affected ones again (scripts/redo.ts) ----

test('redo: only Workers AI’s translations that hold a trap, made before; a person’s and the backfill’s are kept', async () => {
  const { env, db } = setup();
  const OLD = '2026-01-01T00:00:00.000Z',
    before = '2026-06-01T00:00:00.000Z',
    now = new Date().toISOString();
  const add = async (name: string, to: Lang, by: { model: string } | { human: string }, updated = OLD): Promise<string> => {
    const id = recipe(db, { lang: 'en', title: name, ingredients: '["Flour"]', steps: '["Mix."]' });
    const text = textOf(recipeRow(db, id));
    await saveTranslation(env, id, to, { ...text, title: `old ${name}` }, await sourceHash(text, 'en'), by);
    db.prepare('UPDATE recipe_translations SET updated=? WHERE recipe_id=?').run(updated, id);
    return id;
  };
  const hit = await add('Biscuits', 'es', { model: GEMMA });
  const kept = [
    await add('Biscuits by hand', 'es', { human: 'a1' }),
    await add('Biscuits of the backfill', 'es', { model: 'haiku' }),
    await add('Biscuits made since', 'es', { model: GEMMA }, now),
    await add('Soup', 'es', { model: GEMMA }),
  ];
  const creole = await add('Rice', 'ht', { model: GEMMA });
  // Titles alone: one with a trap (and an apostrophe), one without.
  const [t1, t2] = [recipe(db, { lang: 'en', title: "Jo's biscuits" }), recipe(db, { lang: 'en', title: 'Stew' })];
  await queueTitles(env, [t1, t2], 'es', []);
  await workTitles(env, fakeTranslator);
  db.prepare('UPDATE title_translations SET model=?, updated=?').run(GEMMA, OLD);
  const rows = (): RedoRow[] => db.prepare(redoRows(before)).all() as unknown as RedoRow[];

  const plan = redo(rows(), { before, now });
  assert.deepEqual([plan.recipes.map(r => r.id), plan.titles.map(r => r.id)], [[hit], [t1]]);
  assert.ok(plan.neurons > 5 && plan.neurons < 40, `${plan.neurons} neurons`);
  assert.equal(redo(rows(), { before, now, to: ['pt'] }).sql.length, 0, 'other languages only');
  assert.deepEqual(
    redo(rows(), { before, now, to: ['ht'], all: true }).recipes.map(r => r.id),
    [creole],
  );
  // Twice: queued once.
  db.exec(plan.sql.join('\n'));
  db.exec(plan.sql.join('\n'));
  assert.deepEqual(requests(db), [{ recipe_id: hit, lang: 'es', priority: PRIORITY.batch, status: 'queued' }]);
  assert.equal(row(db, hit, 'es')!.title, 'old Biscuits', 'still shown until made again');
  assert.deepEqual(titles(db), [
    [t1, 'es', "[es] Jo's biscuits", 'queued', 0],
    [t2, 'es', '[es] Stew', 'done', 1],
  ]);
  assert.deepEqual(await drain(env, 5), ['translated', 'translated']);
  assert.equal(row(db, hit, 'es')!.title, '[es] Biscuits');
  assert.deepEqual(
    kept.map(id => String(row(db, id, 'es')!.title).startsWith('old ')),
    [true, true, true, true],
  );
  db.exec(plan.sql.join('\n'));
  assert.equal(requests(db).length, 1, 'made since: not again');
  assert.equal(titles(db).filter(t => (t as unknown[])[3] === 'queued').length, 0);
});
