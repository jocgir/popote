// Popote's migrations on an empty SQLite database, in order: the shares made before finer sharing are kept.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';

const DIR = new URL('../migrations/', import.meta.url);
const files = readdirSync(DIR)
  .filter(f => f.endsWith('.sql'))
  .sort();
const run = (db: DatabaseSync, f: string): void => {
  db.exec(readFileSync(new URL(f, DIR), 'utf8'));
};

test('0004: the groups a recipe was shared with become whole-group read shares', () => {
  const db = new DatabaseSync(':memory:');
  for (const f of files.filter(f => f < '0004')) run(db, f);
  const t = new Date().toISOString();
  db.exec(`INSERT INTO recipes (id, owner, author, title, created, updated) VALUES ('r1','a1','A','Une','${t}','${t}'), ('r2','a1','A','Deux','${t}','${t}');
    INSERT INTO recipe_groups (recipe_id, group_id) VALUES ('r1','g1'), ('r1','g2'), ('r2','g1');`);
  for (const f of files.filter(f => f >= '0004')) run(db, f);
  assert.deepEqual(
    db
      .prepare('SELECT recipe_id, role, kind, target, group_id FROM recipe_shares ORDER BY recipe_id, target')
      .all()
      .map(r => ({ ...r })),
    [
      { recipe_id: 'r1', role: 'read', kind: 'group', target: 'g1', group_id: 'g1' },
      { recipe_id: 'r1', role: 'read', kind: 'group', target: 'g2', group_id: 'g2' },
      { recipe_id: 'r2', role: 'read', kind: 'group', target: 'g1', group_id: 'g1' },
    ],
  );
  assert.equal(db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name='recipe_groups'").get()?.n, 0, 'the old table is gone');
  assert.throws(() => db.exec("INSERT INTO recipe_shares VALUES ('r1','own','group','g3','g3')"), /CHECK/);
});

test('0005: one row per tag, filled from the recipes and kept in step by triggers', () => {
  const db = new DatabaseSync(':memory:');
  for (const f of files.filter(f => f < '0005')) run(db, f);
  const t = new Date().toISOString();
  db.exec(`INSERT INTO recipes (id, owner, author, title, tags, created, updated) VALUES ('r1','a1','A','Une','["dessert","noël"]','${t}','${t}'),
    ('r2','a1','A','Deux','not json','${t}','${t}')`);
  for (const f of files.filter(f => f >= '0005')) run(db, f);
  const tags = (): unknown[] =>
    db
      .prepare('SELECT recipe_id, tag FROM recipe_tags ORDER BY recipe_id, tag')
      .all()
      .map(r => [r.recipe_id, r.tag]);
  assert.deepEqual(tags(), [
    ['r1', 'dessert'],
    ['r1', 'noël'],
  ]);
  db.exec(
    `INSERT INTO recipes (id, owner, author, title, tags, created, updated) VALUES ('r3','a1','A','Trois','["soupe"," "]','${t}','${t}')`,
  );
  db.exec(`UPDATE recipes SET tags='["dessert"]' WHERE id='r1'`);
  db.exec(`UPDATE recipes SET title='Deux bis' WHERE id='r2'`);
  assert.deepEqual(tags(), [
    ['r1', 'dessert'],
    ['r3', 'soupe'],
  ]);
  db.exec(`DELETE FROM recipes WHERE id='r3'`);
  assert.deepEqual(tags(), [['r1', 'dessert']]);
});

test('0008: only adds a table; a deleted recipe takes its dismissed suggestions along', () => {
  const sql = readFileSync(new URL(files.find(f => f.startsWith('0008'))!, DIR), 'utf8').replace(/--.*$/gm, '');
  assert.deepEqual(
    sql.match(/\b(CREATE|ALTER|DROP|UPDATE|DELETE|INSERT)\b(?! CASCADE)/g),
    ['CREATE'],
    'the app already deployed is not affected',
  );
  const db = new DatabaseSync(':memory:');
  for (const f of files) run(db, f);
  const t = new Date().toISOString();
  db.exec(`INSERT INTO recipes (id, owner, author, title, created, updated) VALUES ('r1','a1','A','Une','${t}','${t}'), ('r2','a1','A','Deux','${t}','${t}');
    INSERT INTO dismissed_tags (recipe_id, tag, created) VALUES ('r1','porc','${t}'), ('r2','porc','${t}'); DELETE FROM recipes WHERE id='r1'`);
  assert.deepEqual(
    db
      .prepare('SELECT recipe_id FROM dismissed_tags')
      .all()
      .map(r => r.recipe_id),
    ['r2'],
  );
});

test('0009: only adds a table; a deleted recipe takes what was read of its source along', () => {
  const sql = readFileSync(new URL(files.find(f => f.startsWith('0009'))!, DIR), 'utf8').replace(/--.*$/gm, '');
  assert.deepEqual(
    sql.match(/\b(CREATE|ALTER|DROP|UPDATE|DELETE|INSERT)\b(?! CASCADE)/g),
    ['CREATE'],
    'the app already deployed is not affected',
  );
  const db = new DatabaseSync(':memory:');
  for (const f of files) run(db, f);
  const t = new Date().toISOString();
  db.exec(`INSERT INTO recipes (id, owner, author, title, created, updated) VALUES ('r1','a1','A','Une','${t}','${t}');
    INSERT INTO source_reads (recipe_id, url) VALUES ('r1','https://x.example/a'); DELETE FROM recipes WHERE id='r1'`);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM source_reads').get()?.n, 0);
});

test('0007: a tag has one label per language; a model never replaces a human one', () => {
  const db = new DatabaseSync(':memory:');
  for (const f of files) run(db, f);
  const t = new Date().toISOString();
  db.exec(`INSERT INTO tag_labels (tag, lang, label, origin, updated) VALUES ('pains','en','breads','human','${t}')`);
  assert.throws(
    () => db.exec(`INSERT INTO tag_labels (tag, lang, label, origin, updated) VALUES ('pains','en','loaves','machine','${t}')`),
    /UNIQUE/,
  );
  assert.throws(
    () => db.exec(`INSERT INTO tag_labels (tag, lang, label, origin, updated) VALUES ('pains','de','Brot','robot','${t}')`),
    /CHECK/,
  );
});

test('0010: the photos already there are kept as they are; the app deployed before it still works on the migrated base', () => {
  const sql = readFileSync(new URL(files.find(f => f.startsWith('0010'))!, DIR), 'utf8').replace(/--.*$/gm, '');
  assert.deepEqual(sql.match(/\b(CREATE|ALTER|DROP|UPDATE|DELETE|INSERT)\b(?! CASCADE)/g), ['CREATE', 'CREATE', 'ALTER'], 'only adds');
  const db = new DatabaseSync(':memory:');
  for (const f of files.filter(f => f < '0010')) run(db, f);
  const t = new Date().toISOString();
  db.exec(`INSERT INTO recipes (id, owner, author, title, photo, created, updated) VALUES ('r1','a1','A','Une',3,'${t}','${t}'), ('r2','a1','A','Deux',1,'${t}','${t}'), ('r3','a1','A','Trois',0,'${t}','${t}');
    INSERT INTO photos (recipe_id, type, data) VALUES ('r1','image/jpeg',X'FFD8FF01'), ('r2','image/png',X'89504E47')`);
  // What a photo's address is made of (recipes.photo), its type and its bytes.
  const photos = (): unknown[] =>
    db
      .prepare('SELECT r.id, r.photo, p.type, hex(p.data) data FROM recipes r LEFT JOIN photos p ON p.recipe_id=r.id ORDER BY r.id')
      .all()
      .map(r => Object.values(r));
  const before = photos();
  for (const f of files.filter(f => f >= '0010')) run(db, f);
  assert.deepEqual(photos(), before);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM extra_photos').get()?.n, 0);
  // The statements of the version online: a photo set, replaced, copied and removed, a recipe deleted.
  const set = db.prepare(
    'INSERT INTO photos (recipe_id, type, data) VALUES (?,?,?) ON CONFLICT(recipe_id) DO UPDATE SET type=excluded.type, data=excluded.data',
  );
  set.run('r3', 'image/png', new Uint8Array([1]));
  set.run('r1', 'image/png', new Uint8Array([2]));
  db.exec(`INSERT INTO recipes (id, owner, author, title, photo, created, updated) VALUES ('r4','a1','A','Copie',1,'${t}','${t}');
    INSERT INTO photos (recipe_id, type, data) SELECT 'r4', type, data FROM photos WHERE recipe_id='r1'; DELETE FROM photos WHERE recipe_id='r2'`);
  assert.deepEqual(
    db
      .prepare('SELECT recipe_id, hex(data) data FROM photos ORDER BY recipe_id')
      .all()
      .map(r => Object.values(r)),
    [
      ['r1', '02'],
      ['r3', '01'],
      ['r4', '02'],
    ],
  );
  // An address is never used again, and the others go with their recipe.
  db.exec(`INSERT INTO extra_photos (recipe_id, pos, type, data) VALUES ('r1',1,'image/png',X'01'), ('r3',1,'image/png',X'01'); DELETE FROM extra_photos WHERE recipe_id='r3';
    INSERT INTO extra_photos (recipe_id, pos, type, data) VALUES ('r3',1,'image/png',X'01'); DELETE FROM recipes WHERE id='r1'`);
  assert.deepEqual(
    db
      .prepare('SELECT id, recipe_id FROM extra_photos')
      .all()
      .map(r => Object.values(r)),
    [[3, 'r3']],
  );
});

test('0011: only adds a table; one title per recipe and language, gone with its recipe', () => {
  const sql = readFileSync(new URL(files.find(f => f.startsWith('0011'))!, DIR), 'utf8').replace(/--.*$/gm, '');
  assert.deepEqual(
    sql.match(/\b(CREATE|ALTER|DROP|UPDATE|DELETE|INSERT)\b(?! CASCADE)/g),
    ['CREATE', 'CREATE'],
    'the app already deployed is not affected',
  );
  const db = new DatabaseSync(':memory:');
  for (const f of files) run(db, f);
  const t = new Date().toISOString();
  db.exec(`INSERT INTO recipes (id, owner, author, title, created, updated) VALUES ('r1','a1','A','Une','${t}','${t}');
    INSERT INTO title_translations (recipe_id, lang, source, updated) VALUES ('r1','es','Une','${t}')`);
  assert.throws(
    () => db.exec(`INSERT INTO title_translations (recipe_id, lang, source, updated) VALUES ('r1','es','Une','${t}')`),
    /UNIQUE/,
  );
  db.exec("DELETE FROM recipes WHERE id='r1'");
  assert.equal(db.prepare('SELECT COUNT(*) n FROM title_translations').get()?.n, 0);
});

test('0012: only adds a table; one progress per recipe and account, gone with the recipe', () => {
  const sql = readFileSync(new URL(files.find(f => f.startsWith('0012'))!, DIR), 'utf8').replace(/--.*$/gm, '');
  assert.deepEqual(
    sql.match(/\b(CREATE|ALTER|DROP|UPDATE|DELETE|INSERT)\b(?! CASCADE)/g),
    ['CREATE'],
    'the app already deployed is not affected',
  );
  const db = new DatabaseSync(':memory:');
  for (const f of files) run(db, f);
  const t = new Date().toISOString();
  db.exec(`INSERT INTO recipes (id, owner, author, title, created, updated) VALUES ('r1','a1','A','Une','${t}','${t}');
    INSERT INTO cooking_progress (recipe_id, account, version, changed, data) VALUES ('r1','a1',1,1,'{}'), ('r1','a2',1,1,'{}')`);
  assert.throws(() => db.exec("INSERT INTO cooking_progress VALUES ('r1','a1',2,2,'{}')"), /UNIQUE/);
  // As the version online deletes a recipe, without knowing of this table.
  db.exec("DELETE FROM recipes WHERE id='r1'");
  assert.equal(db.prepare('SELECT COUNT(*) n FROM cooking_progress').get()?.n, 0);
});

test('0013: only adds a table; one row of preferences per account', () => {
  const sql = readFileSync(new URL(files.find(f => f.startsWith('0013'))!, DIR), 'utf8').replace(/--.*$/gm, '');
  assert.deepEqual(sql.match(/\b(CREATE|ALTER|DROP|UPDATE|DELETE|INSERT)\b/g), ['CREATE'], 'the app already deployed is not affected');
  const db = new DatabaseSync(':memory:');
  for (const f of files) run(db, f);
  const t = new Date().toISOString();
  db.exec(`INSERT INTO preferences (account_id, measures, updated) VALUES ('a1','cups','${t}'), ('a2','metric','${t}')`);
  assert.throws(() => db.exec(`INSERT INTO preferences (account_id, measures, updated) VALUES ('a1','metric','${t}')`), /UNIQUE/);
});
