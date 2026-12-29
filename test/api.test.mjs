// API tests: start the app with wrangler on throwaway local databases (Popote's migrations/, and the shared database's
// real schema from descaps-common for the accounts, sessions and groups), then use it the way the browser does.
// The app runs as a local run (DEV=1) with no mail key: codes are not emailed but returned as devCode; OFFLINE=1 skips
// the breached-password check, so the tests need no network.
// Run: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { request, createServer } from 'node:http';

const PORT = 8991 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}`;
const DIR = mkdtempSync(join(tmpdir(), 'popote-test-'));
let server;
const wrangler = (...args) => execFileSync('npx', ['wrangler', ...args, '--local', '--persist-to', DIR], { stdio: 'pipe' });
const hash = t => createHash('sha256').update(t).digest('hex');
const C = `'${new Date().toISOString()}'`;

before(async () => {
  wrangler('d1', 'migrations', 'apply', 'DB');
  wrangler('d1', 'execute', 'PL', '--file', 'node_modules/descaps-common/schema.sql');
  // Made-up people: Jules and Fanny are in the Tremblay group; Jules is also in another group; Sam is in none.
  // Addresses are confirmed (account_emails): membership goes through a confirmed address only.
  // Léa, Max and Zoé are in the Tremblay group too: Léa in its Gagnon sub-group, Max and Zoé in none (yet).
  // Léo's account is an old one made by a personal link: no address, tied to his member by account_id, which still
  // counts. Noé is tied by account_id to a member whose email is not his: that does not count.
  // Camille's address (the Tremblays have her as a member) is on no account yet: someone confirms it in a test below.
  const people = [
    ['jules', 'jules'],
    ['fan', 'fan'],
    ['sam', 'sam'],
    ['lea', 'lea'],
    ['max', 'max'],
    ['zoe', 'zoe'],
    ['noe', 'noe'],
  ];
  wrangler(
    'd1',
    'execute',
    'PL',
    '--command',
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',${C},'acc-jules'), ('AUTRE','Bureau',${C},NULL);
    INSERT INTO accounts (id,email,created) VALUES ${people.map(([a, e]) => `('acc-${a}','${e}@exemple.test',${C})`).join(', ')}, ('acc-leo',NULL,${C});
    INSERT INTO account_emails (email,account_id,confirmed) VALUES ${people.map(([a, e]) => `('${e}@exemple.test','acc-${a}',${C})`).join(', ')};
    INSERT INTO sessions (hash,account_id,created,seen,agent) VALUES ${[...people, ['leo']].map(([a]) => `('${hash('t-' + a)}','acc-${a}',${C},${C},NULL)`).join(', ')};
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test','acc-jules',1,1,0,${C}), ('m-fan','PG','Fanny','fan@exemple.test',NULL,0,1,0,${C}),
      ('m-ailleurs','AUTRE','Jules','jules@exemple.test',NULL,1,1,0,${C}), ('m-parti','PG','Sam','sam@exemple.test',NULL,0,0,0,${C}),
      ('m-lea','PG','Léa','lea@exemple.test',NULL,0,1,0,${C}), ('m-max','PG','Max','max@exemple.test',NULL,0,1,0,${C}),
      ('m-zoe','PG','Zoé','zoe@exemple.test',NULL,0,1,0,${C}), ('m-bob','AUTRE','Bob',NULL,NULL,0,1,0,${C}),
      ('m-leo','PG','Léo',NULL,'acc-leo',0,1,0,${C}), ('m-autre','PG','Noé','pas-noe@exemple.test','acc-noe',0,1,0,${C}),
      ('m-camille','PG','Camille','camille@exemple.test',NULL,0,1,0,${C});
    INSERT INTO families (id,group_id,name,pos) VALUES ('f-gagnon','PG','Les Gagnon',1), ('f-roy','PG','Les Roy',2), ('f-bureau','AUTRE','Équipe',1);
    INSERT INTO member_families (member_id,family_id) VALUES ('m-lea','f-gagnon'), ('m-jules','f-roy'), ('m-bob','f-bureau');`,
  );
  server = spawn(
    'npx',
    [
      'wrangler',
      'pages',
      'dev',
      'public',
      '--ip',
      '127.0.0.1',
      '--port',
      String(PORT),
      '--persist-to',
      DIR,
      '--binding',
      'DEV=1',
      '--binding',
      'OFFLINE=1',
      '--binding',
      'ACCOUNTS_SECRET=test-secret',
      '--show-interactive-dev-session=false',
    ],
    { stdio: 'ignore', detached: true },
  );
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(BASE + '/')).ok) return;
    } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('Test server did not start');
});
after(() => {
  try {
    process.kill(-server.pid);
  } catch {}
  rmSync(DIR, { recursive: true, force: true });
});

const JULES = 't-jules',
  FANNY = 't-fan',
  SAM = 't-sam',
  LEA = 't-lea',
  MAX = 't-max',
  ZOE = 't-zoe';
/** Changes Potluck's database while the app runs: someone joins or leaves a group or a family. */
const potluck = sql => wrangler('d1', 'execute', 'PL', '--command', sql);
/** One page of a list (GET /api/recipes), for someone, with a query string. */
const list = async (who, qs = '') => (await ok('GET', '/recipes' + (qs ? '?' + qs : ''), null, who)).recipes;
const group = id => ({ kind: 'group', id }),
  family = id => ({ kind: 'family', id }),
  person = id => ({ kind: 'member', id });
async function api(method, path, body, who, extra = {}) {
  const headers = { 'content-type': 'application/json', 'accept-language': 'fr', ...extra };
  if (who) headers.cookie = `pl_session=${who}`;
  const r = await fetch(BASE + '/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}
const ok = async (...args) => {
  const r = await api(...args);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const R = {};

test('the session: nobody, then a logged-in account with its groups and its name', async () => {
  const none = await ok('GET', '/session');
  assert.equal(none.email, null);
  assert.equal(none.signedIn, false);
  assert.equal(none.enabled, true);
  assert.equal(none.login, '#signin', 'Popote serves sign-in itself');
  const j = await ok('GET', '/session', null, JULES);
  assert.equal(j.email, 'jules@exemple.test');
  assert.equal(j.name, 'Jules');
  assert.equal(j.password, false);
  assert.equal(j.needsEmail, false);
  assert.deepEqual(
    j.groups.map(g => g.id),
    ['AUTRE', 'PG'],
  );
  const s = await ok('GET', '/session', null, SAM);
  assert.deepEqual(s.groups, [], 'an inactive member is in no group');
  assert.equal(s.name, 'sam');
});

test('writing a recipe needs an account and a title; the fields are cleaned', async () => {
  assert.equal((await api('POST', '/recipes', { title: 'X' })).status, 401);
  const r = await api('POST', '/recipes', { title: '  ' }, JULES);
  assert.equal(r.status, 400);
  assert.equal(r.body.code, 'recipe.titleRequired');
  assert.equal(r.body.error, 'Donnez un titre à la recette.');
  R.tarte = (
    await ok(
      'POST',
      '/recipes',
      {
        title: 'Tarte au sucre',
        servings: '8',
        prep: '20',
        cook: 45.4,
        ingredients: '1 abaisse\n\n  1 tasse de cassonade  \nGarniture :\n1/2 tasse de crème',
        steps: ['Mélanger.', 'Cuire.'],
        tags: 'Dessert, Noël, dessert',
        sourceUrl: 'javascript:alert(1)',
      },
      JULES,
    )
  ).id;
  const v = await ok('GET', '/recipes/' + R.tarte, null, JULES);
  assert.equal(v.author, 'Jules');
  assert.equal(v.servings, 8);
  assert.equal(v.cook, 45);
  assert.equal(v.time, 65);
  assert.deepEqual(v.ingredients, [
    { q: 1, t: 'abaisse' },
    '',
    { q: 1, u: 'cup', t: 'cassonade' },
    'Garniture :',
    { q: 0.5, u: 'cup', t: 'crème' },
  ]);
  assert.deepEqual(v.tags, ['dessert', 'noël']);
  assert.equal(v.sourceUrl, null);
  assert.equal(v.mine, true);
  assert.equal(v.public, false);
});

test('a private recipe: only its owner sees it', async () => {
  for (const who of [undefined, FANNY, SAM]) assert.equal((await api('GET', '/recipes/' + R.tarte, null, who)).status, 404);
  assert.deepEqual(
    (await list(JULES, 'filter=mine')).map(r => r.title),
    ['Tarte au sucre'],
  );
  assert.deepEqual(await list(FANNY), []);
  assert.equal((await api('GET', '/recipes')).status, 401);
});

test('shared with a group: its active members read it, only the owner changes it', async () => {
  const v = await ok('GET', '/recipes/' + R.tarte, null, JULES);
  await ok('PUT', '/recipes/' + R.tarte, { ...v, readers: [group('PG')] }, JULES);
  assert.deepEqual(
    (await list(FANNY)).map(r => [r.title, r.author, r.shared, r.mine]),
    [['Tarte au sucre', 'Jules', true, false]],
  );
  const seen = await ok('GET', '/recipes/' + R.tarte, null, FANNY);
  assert.deepEqual(
    seen.readers,
    [{ kind: 'group', name: 'Famille Tremblay', group: 'Famille Tremblay' }],
    'the ids are the owner’s business',
  );
  assert.deepEqual(seen.editors, []);
  assert.equal(seen.canEdit, false);
  assert.deepEqual((await ok('GET', '/recipes/' + R.tarte, null, JULES)).readers, [
    { kind: 'group', name: 'Famille Tremblay', group: 'Famille Tremblay', id: 'PG' },
  ]);
  const put = await api('PUT', '/recipes/' + R.tarte, { title: 'Volée' }, FANNY);
  assert.equal(put.status, 403);
  assert.equal(put.body.code, 'recipe.cannotEdit');
  assert.equal((await api('DELETE', '/recipes/' + R.tarte, null, FANNY)).status, 403);
  assert.equal((await api('GET', '/recipes/' + R.tarte, null, SAM)).status, 404, 'a former member no longer sees it');
  assert.equal((await api('PUT', '/recipes/' + R.tarte, { title: 'X' }, SAM)).status, 404, 'nor learns it exists');
});

test('« Share » from the recipe page: the owner changes only whom it is shared with', async () => {
  const id = (await ok('POST', '/recipes', { title: 'Tire sainte-catherine', steps: 'Cuire.' }, JULES)).id;
  const before = await ok('GET', '/recipes/' + id, null, JULES);
  assert.equal((await api('PUT', `/recipes/${id}/sharing`, { public: true })).status, 401);
  assert.equal((await api('PUT', `/recipes/${id}/sharing`, { public: true }, FANNY)).status, 404, 'not shared with Fanny');
  await ok('PUT', `/recipes/${id}/sharing`, { readers: [group('PG')], editors: [person('m-fan')] }, JULES);
  assert.equal((await api('PUT', `/recipes/${id}/sharing`, { public: true }, FANNY)).status, 403, 'an editor does not choose the sharing');
  await ok('PUT', `/recipes/${id}/sharing`, { public: true }, JULES);
  const after = await ok('GET', '/recipes/' + id, null, JULES);
  assert.equal(after.public, true);
  assert.deepEqual(
    after.readers.map(s => s.id),
    ['PG'],
    'what is not sent stays',
  );
  assert.deepEqual(
    after.editors.map(s => s.id),
    ['m-fan'],
  );
  assert.deepEqual(
    [after.title, after.steps, after.updated],
    [before.title, before.steps, before.updated],
    'its content and date are not touched',
  );
  await ok('PUT', `/recipes/${id}/sharing`, {}, JULES);
  await ok('DELETE', '/recipes/' + id, null, JULES);
});

test('one shares only with one’s own groups', async () => {
  const id = (await ok('POST', '/recipes', { title: 'Soupe' }, FANNY)).id;
  const r = await api('PUT', '/recipes/' + id, { title: 'Soupe', readers: [group('AUTRE')] }, FANNY);
  assert.equal(r.status, 403);
  assert.equal(r.body.code, 'recipe.badGroup');
  assert.equal((await api('POST', '/recipes', { title: 'Soupe', readers: [group('nope')] }, FANNY)).status, 403);
  // Nor with a family or a person of a group one is not in, as a reader or as an editor.
  assert.equal((await api('PUT', '/recipes/' + id, { title: 'Soupe', readers: [family('f-bureau')] }, FANNY)).body.code, 'recipe.badGroup');
  assert.equal((await api('PUT', '/recipes/' + id, { title: 'Soupe', editors: [person('m-bob')] }, FANNY)).body.code, 'recipe.badGroup');
  assert.equal(
    (await api('PUT', '/recipes/' + id, { title: 'Soupe', readers: [{ kind: 'everyone', id: 'PG' }] }, FANNY)).body.code,
    'recipe.badShare',
  );
  assert.equal((await api('PUT', '/recipes/' + id, { title: 'Soupe', readers: [{ kind: 'group' }] }, FANNY)).body.code, 'recipe.badShare');
  // A family or a person no longer in Potluck (deleted, gone) is dropped, not refused.
  await ok('PUT', '/recipes/' + id, { title: 'Soupe', readers: [family('f-gone'), person('m-parti'), person('m-lea')] }, FANNY);
  assert.deepEqual(
    (await ok('GET', '/recipes/' + id, null, FANNY)).readers.map(s => s.id),
    ['m-lea'],
  );
  await ok('DELETE', '/recipes/' + id, null, FANNY);
});

test('public: read by anyone, listed and searched in Explore', async () => {
  R.chili = (
    await ok(
      'POST',
      '/recipes',
      { title: 'Chili du dimanche', public: true, ingredients: ['1 kg de bœuf haché', '2 boîtes de haricots'] },
      SAM,
    )
  ).id;
  const anon = await ok('GET', '/recipes/' + R.chili);
  assert.equal(anon.mine, false);
  assert.deepEqual([anon.readers, anon.editors, anon.canEdit], [[], [], false]);
  assert.deepEqual(
    (await ok('GET', '/explore')).recipes.map(r => r.title),
    ['Chili du dimanche'],
  );
  assert.deepEqual(
    (await ok('GET', '/explore?q=HARICOTS')).recipes.map(r => r.id),
    [R.chili],
    'found by an ingredient',
  );
  assert.deepEqual((await ok('GET', '/explore?q=sucre')).recipes, [], 'a private or family recipe is never listed');
  assert.deepEqual((await ok('GET', '/explore?q=100%25')).recipes, []);
});

test('my version: a private copy that links to the original, shown on it to those who may see it', async () => {
  const c = await ok('POST', `/recipes/${R.tarte}/copy`, null, FANNY);
  R.copy = c.id;
  const v = await ok('GET', '/recipes/' + c.id, null, FANNY);
  assert.equal(v.author, 'Fanny');
  assert.equal(v.source, 'Jules', 'the original author is its source');
  assert.equal(v.public, false);
  assert.deepEqual(v.parent, { id: R.tarte, title: 'Tarte au sucre', author: 'Jules' });
  assert.deepEqual(v.ingredients, [
    { q: 1, t: 'abaisse' },
    '',
    { q: 1, u: 'cup', t: 'cassonade' },
    'Garniture :',
    { q: 0.5, u: 'cup', t: 'crème' },
  ]);
  assert.deepEqual((await ok('GET', '/recipes/' + R.tarte, null, JULES)).variants, [], 'a private variant stays private');
  await ok('PUT', '/recipes/' + c.id, { ...v, title: 'Tarte au sucre de Fanny', readers: [group('PG')] }, FANNY);
  assert.deepEqual((await ok('GET', '/recipes/' + R.tarte, null, JULES)).variants, [
    { id: c.id, title: 'Tarte au sucre de Fanny', author: 'Fanny' },
  ]);
  assert.equal((await api('POST', `/recipes/${R.tarte}/copy`, null, SAM)).status, 404, 'only what one may see');
});

test('shared with a family: its members read it; a newcomer to the family gains access, one who leaves loses it', async () => {
  const id = (await ok('POST', '/recipes', { title: 'Pâté chinois', readers: [family('f-gagnon')] }, JULES)).id;
  const lea = await ok('GET', '/recipes/' + id, null, LEA);
  assert.deepEqual(lea.readers, [{ kind: 'family', name: 'Les Gagnon', group: 'Famille Tremblay' }]);
  const inBook = async who => (await list(who)).some(r => r.id === id);
  assert.ok(await inBook(LEA), 'in her book, with what the family shares');
  for (const who of [FANNY, MAX, ZOE, SAM])
    assert.equal((await api('GET', '/recipes/' + id, null, who)).status, 404, 'the rest of the group does not');
  potluck(`INSERT INTO member_families (member_id,family_id) VALUES ('m-zoe','f-gagnon')`);
  assert.equal((await api('GET', '/recipes/' + id, null, ZOE)).status, 200, 'a newcomer to the family');
  potluck(`DELETE FROM member_families WHERE member_id='m-lea'`);
  assert.equal((await api('GET', '/recipes/' + id, null, LEA)).status, 404, 'one who left the family');
  assert.ok(!(await inBook(LEA)));
  potluck(
    `INSERT INTO member_families (member_id,family_id) VALUES ('m-lea','f-gagnon'); DELETE FROM member_families WHERE member_id='m-zoe'`,
  );
  // Inactive in the group: out of its families too.
  potluck(`UPDATE members SET active=0 WHERE id='m-lea'`);
  assert.equal((await api('GET', '/recipes/' + id, null, LEA)).status, 404, 'one who left the group');
  potluck(`UPDATE members SET active=1 WHERE id='m-lea'`);
  await ok('DELETE', '/recipes/' + id, null, JULES);
});

test('shared with people: they read it, the rest of their group does not; one who leaves the group loses it', async () => {
  const id = (await ok('POST', '/recipes', { title: 'Galettes', readers: [person('m-max'), person('m-zoe')] }, JULES)).id;
  for (const who of [MAX, ZOE]) assert.equal((await api('GET', '/recipes/' + id, null, who)).status, 200);
  for (const who of [FANNY, LEA]) assert.equal((await api('GET', '/recipes/' + id, null, who)).status, 404);
  assert.deepEqual(
    (await ok('GET', '/recipes/' + id, null, MAX)).readers.map(s => [s.kind, s.name]),
    [
      ['member', 'Max'],
      ['member', 'Zoé'],
    ],
  );
  potluck(`UPDATE members SET active=0 WHERE id='m-max'`);
  assert.equal((await api('GET', '/recipes/' + id, null, MAX)).status, 404);
  assert.deepEqual(
    (await ok('GET', '/recipes/' + id, null, JULES)).readers.map(s => s.id),
    ['m-zoe'],
    'a former member is not listed',
  );
  potluck(`UPDATE members SET active=1 WHERE id='m-max'`);
  // A mix: a group, a family of another group and a person; a reader sees only the names of their own groups.
  await ok('PUT', '/recipes/' + id, { title: 'Galettes', readers: [group('AUTRE'), family('f-gagnon'), person('m-max')] }, JULES);
  assert.deepEqual(
    (await ok('GET', '/recipes/' + id, null, JULES)).readers.map(s => s.id),
    ['AUTRE', 'f-gagnon', 'm-max'],
  );
  assert.deepEqual(
    (await ok('GET', '/recipes/' + id, null, LEA)).readers.map(s => s.name),
    ['Les Gagnon', 'Max'],
    'not the Bureau, not her group',
  );
  assert.equal((await api('GET', '/recipes/' + id, null, ZOE)).status, 404);
  await ok('DELETE', '/recipes/' + id, null, JULES);
});

test('editors: whom the owner lets edit, by group, family or person; they change the content only', async () => {
  const id = (await ok('POST', '/recipes', { title: 'Sucre à la crème', readers: [group('PG')], editors: [person('m-fan')] }, JULES)).id;
  const f = await ok('GET', '/recipes/' + id, null, FANNY);
  assert.equal(f.canEdit, true);
  assert.equal(f.mine, false);
  assert.deepEqual(f.editors, [{ kind: 'member', name: 'Fanny', group: 'Famille Tremblay' }]);
  assert.equal((await ok('GET', '/recipes/' + id, null, LEA)).canEdit, false, 'a reader only reads');
  // Fanny edits the content; what she sends for its author, sharing, editors and public is ignored.
  await ok(
    'PUT',
    '/recipes/' + id,
    {
      ...f,
      title: 'Sucre à la crème de grand-maman',
      steps: ['Bouillir.'],
      author: 'Fanny',
      public: true,
      readers: [],
      editors: [person('m-lea')],
    },
    FANNY,
  );
  const after = await ok('GET', '/recipes/' + id, null, JULES);
  assert.equal(after.title, 'Sucre à la crème de grand-maman');
  assert.deepEqual(after.steps, ['Bouillir.']);
  assert.equal(after.author, 'Jules');
  assert.equal(after.public, false);
  assert.deepEqual(
    after.readers.map(s => s.id),
    ['PG'],
  );
  assert.deepEqual(
    after.editors.map(s => s.id),
    ['m-fan'],
  );
  assert.equal((await putPhoto(id, FANNY, PNG)).status, 200, 'an editor changes the photo');
  assert.equal((await putPhoto(id, LEA, PNG)).status, 403);
  const del = await api('DELETE', '/recipes/' + id, null, FANNY);
  assert.equal(del.status, 403, 'only the owner deletes it');
  assert.equal(del.body.code, 'recipe.ownerOnly');
  for (const who of [LEA, MAX]) assert.equal((await api('PUT', '/recipes/' + id, { title: 'X' }, who)).body.code, 'recipe.cannotEdit');
  // By family, then by the whole group; an editor reads it even when it is not shared with them.
  await ok('PUT', '/recipes/' + id, { ...after, readers: [], editors: [family('f-gagnon')] }, JULES);
  assert.equal((await api('GET', '/recipes/' + id, null, FANNY)).status, 404, 'no longer an editor, and not a reader');
  assert.equal((await ok('GET', '/recipes/' + id, null, LEA)).canEdit, true);
  await ok('PUT', '/recipes/' + id, { ...after, title: 'Par Léa' }, LEA);
  assert.ok(
    (await list(LEA)).some(r => r.id === id && r.title === 'Par Léa'),
    'in her recipes',
  );
  await ok('PUT', '/recipes/' + id, { ...after, editors: [group('PG')] }, JULES);
  for (const who of [FANNY, MAX, ZOE]) await ok('PUT', '/recipes/' + id, { ...after, title: 'Par ' + who }, who);
  assert.equal((await api('PUT', '/recipes/' + id, { title: 'X' }, SAM)).status, 404, 'a former member, not even a reader');
  // The owner leaves out readers and editors: they stay as they are.
  await ok('PUT', '/recipes/' + id, { title: 'Sucre à la crème' }, JULES);
  const kept = await ok('GET', '/recipes/' + id, null, JULES);
  assert.deepEqual([kept.readers.map(s => s.id), kept.editors.map(s => s.id)], [['PG'], ['PG']]);
  // Whoever reads it may still make their own version.
  assert.equal((await api('POST', `/recipes/${id}/copy`, null, MAX)).status, 200);
  await ok('DELETE', '/recipes/' + id, null, JULES);
});

test('the sharing picker: my groups, their families and their active people, me apart', async () => {
  assert.equal((await api('GET', '/share-options')).status, 401);
  const j = await ok('GET', '/share-options', null, JULES);
  assert.deepEqual(
    j.map(g => [g.id, g.name, g.families.map(f => f.name), g.members.map(m => m.name)]),
    [
      ['AUTRE', 'Bureau', ['Équipe'], ['Bob']],
      ['PG', 'Famille Tremblay', ['Les Gagnon', 'Les Roy'], ['Camille', 'Fanny', 'Léa', 'Léo', 'Max', 'Noé', 'Zoé']],
    ],
  );
  assert.deepEqual(await ok('GET', '/share-options', null, SAM), []);
});

test('the home page and the lists: filters, categories with a count and a photo, pages', async () => {
  // Zoé's recipes: three desserts (one with a photo), a soup, one without a tag; one public, one shared with her group,
  // one with a sub-group she is not in.
  const mk = body => ok('POST', '/recipes', body, ZOE).then(r => r.id);
  const z = {
    brownies: await mk({ title: 'Brownies', tags: 'dessert', readers: [group('PG')] }),
    flan: await mk({ title: 'Flan', tags: 'dessert, été', public: true }),
    crepes: await mk({ title: 'crêpes', tags: 'dessert', readers: [family('f-gagnon')] }),
    soupe: await mk({ title: 'Soupe aux pois', tags: 'soupe' }),
    pain: await mk({ title: 'Pain' }),
  };
  assert.equal((await putPhoto(z.flan, ZOE, PNG)).status, 200);
  const home = await ok('GET', '/home?filter=mine', null, ZOE);
  assert.equal(home.total, 5);
  assert.equal((await ok('GET', '/home', null, ZOE)).total, 7, 'all: hers and the two shared with her group');
  assert.deepEqual(
    home.categories.map(c => [c.tag, c.count, c.photo?.split('?')[0] ?? null]),
    [
      ['dessert', 3, `/api/recipes/${z.flan}/photo`],
      ['été', 1, `/api/recipes/${z.flan}/photo`],
      ['soupe', 1, null],
      ['', 1, null],
    ],
  );
  const latestFirst = list => list.every((r, i) => !i || list[i - 1].updated >= r.updated);
  assert.equal(home.recent.length, 5);
  assert.ok(latestFirst(home.recent), 'the latest changed first');
  assert.deepEqual(home.filters, [{ id: 'PG', name: 'Famille Tremblay', subgroups: [{ id: 'f-gagnon', name: 'Les Gagnon' }] }]);

  // A list: one category, by title, a page at a time.
  const p1 = await ok('GET', '/recipes?filter=mine&tag=dessert&limit=2', null, ZOE);
  assert.deepEqual(
    p1.recipes.map(r => r.title),
    ['Brownies', 'crêpes'],
    'by title, case aside',
  );
  assert.ok(p1.filters, 'the first page has the filters');
  const p2 = await ok('GET', `/recipes?filter=mine&tag=dessert&limit=2&cursor=${encodeURIComponent(p1.next)}`, null, ZOE);
  assert.deepEqual([p2.recipes.map(r => r.title), p2.next, p2.filters], [['Flan'], null, undefined]);
  // The rest of a list by name only (the End key): ids and titles in the same order, from the same cursor.
  const names = await ok(
    'GET',
    `/recipes?filter=mine&names=1&cursor=${encodeURIComponent((await ok('GET', '/recipes?filter=mine&limit=1', null, ZOE)).next)}`,
    null,
    ZOE,
  );
  assert.deepEqual(names, {
    recipes: [
      ['crepes', 'crêpes'],
      ['flan', 'Flan'],
      ['pain', 'Pain'],
      ['soupe', 'Soupe aux pois'],
    ].map(([k, title]) => ({ id: z[k], title })),
    next: null,
  });
  const n1 = await ok('GET', '/recipes?filter=mine&names=1&limit=3', null, ZOE);
  const n2 = await ok('GET', `/recipes?filter=mine&names=1&limit=3&cursor=${encodeURIComponent(n1.next)}`, null, ZOE);
  assert.deepEqual(
    [...n1.recipes, ...n2.recipes].map(r => r.title),
    ['Brownies', 'crêpes', 'Flan', 'Pain', 'Soupe aux pois'],
  );
  assert.equal(n2.next, null);
  assert.equal((await api('GET', '/recipes?filter=mine&names=1')).status, 401);
  assert.deepEqual(
    (await list(ZOE, 'filter=mine&tag=')).map(r => r.title),
    ['Pain'],
    'no tag',
  );
  assert.deepEqual(
    (await list(ZOE, 'q=POIS')).map(r => r.title),
    ['Soupe aux pois'],
  );
  const r1 = await ok('GET', '/recipes?filter=mine&sort=recent&limit=3', null, ZOE);
  const r2 = await ok('GET', `/recipes?filter=mine&sort=recent&limit=3&cursor=${encodeURIComponent(r1.next)}`, null, ZOE);
  const all = [...r1.recipes, ...r2.recipes];
  assert.deepEqual([all.length, new Set(all.map(r => r.id)).size, r2.next], [5, 5, null], 'every recipe once, across pages');
  assert.ok(latestFirst(all));
  assert.equal((await api('GET', '/recipes?cursor=nope', null, ZOE)).body.code, 'list.badCursor');

  // Filters for others: a group shows what is shared in it; a sub-group, what is shared with it; others' public ones.
  const titles = async (who, qs) => (await list(who, qs)).map(r => r.title);
  assert.deepEqual(await titles(LEA, 'filter=s:f-gagnon'), ['crêpes']);
  const inGroup = await titles(LEA, 'filter=g:PG');
  assert.ok(inGroup.includes('Brownies') && inGroup.includes('crêpes') && !inGroup.includes('Flan'), inGroup.join());
  const fanny = await titles(FANNY, 'filter=g:PG');
  assert.ok(fanny.includes('Brownies') && !fanny.includes('crêpes'), 'not a sub-group she is not in');
  assert.ok((await titles(FANNY, 'filter=public')).includes('Flan'));
  assert.ok(!(await titles(FANNY)).includes('Flan'), 'all: hers and those shared with her, not every public recipe');
  assert.deepEqual(
    (await ok('GET', '/home?filter=s:f-gagnon', null, LEA)).categories.map(c => c.tag),
    ['dessert'],
    'the filter narrows the categories',
  );
  for (const f of ['g:AUTRE', 's:f-bureau', 's:nope', 'everything'])
    assert.equal((await api('GET', '/recipes?filter=' + f, null, LEA)).body.code, 'list.badFilter', f);
  assert.equal((await api('GET', '/home')).status, 401);
  assert.ok(
    (await ok('GET', '/recipes?filter=public')).recipes.some(r => r.id === z.flan),
    'public needs no account',
  );

  // A recipe's tags change its categories.
  await ok('PUT', '/recipes/' + z.soupe, { title: 'Soupe aux pois', tags: 'dessert' }, ZOE);
  assert.deepEqual(
    (await ok('GET', '/home?filter=mine', null, ZOE)).categories.map(c => [c.tag, c.count]),
    [
      ['dessert', 4],
      ['été', 1],
      ['', 1],
    ],
  );
  for (const id of Object.values(z)) await ok('DELETE', '/recipes/' + id, null, ZOE);
  assert.equal((await ok('GET', '/home?filter=mine', null, ZOE)).total, 0);
});

test('« Sharing »: one’s own recipes only visible to oneself, not public, or not shared with a group', async () => {
  // Jules is in two groups, PG (Tremblay) and AUTRE (Bureau).
  const mk = (body, who = JULES) => ok('POST', '/recipes', { tags: 'partage', ...body }, who).then(r => r.id);
  const made = [
    { title: 'P01 seule' },
    { title: 'P02 publique', public: true },
    { title: 'P03 groupe', readers: [group('PG')] },
    { title: 'P04 groupe modifie', editors: [group('PG')] },
    { title: 'P05 sous-groupe', readers: [family('f-gagnon')] },
    { title: 'P06 personne modifie', editors: [person('m-fan')], tags: 'partage, soupe' },
    { title: 'P07 bureau', readers: [group('AUTRE')] },
    { title: 'P08 publique et groupe', public: true, readers: [group('PG')] },
    { title: 'P09 publique et personne', public: true, readers: [person('m-max')] },
    { title: 'P10 les deux groupes', readers: [group('PG'), group('AUTRE')] },
    { title: 'P11 partie', readers: [person('m-zoe')] },
  ];
  const ids = [];
  for (const m of made) ids.push(await mk(m));
  const hers = await mk({ title: 'P99 de Fanny', readers: [person('m-jules')], editors: [person('m-jules')] }, FANNY);
  const short = rs => rs.map(r => r.title.slice(0, 3)).join(' ');
  const shows = async (sharing, qs = 'tag=partage', who = JULES) => short(await list(who, `filter=mine&sharing=${sharing}&${qs}`));

  assert.equal(await shows('none'), 'P01');
  assert.equal(await shows('private'), 'P01 P03 P04 P05 P06 P07 P10 P11');
  assert.equal(await shows('no:PG'), 'P01 P02 P05 P06 P07 P09 P11', 'public or not; shared for editing counts');
  assert.equal(await shows('no:AUTRE'), 'P01 P02 P03 P04 P05 P06 P08 P09 P11');
  assert.equal(await shows('no:PG', 'tag=partage', FANNY), 'P99', 'each reader, their own only');
  assert.equal(short(await list(JULES, 'sharing=none&tag=partage')), 'P01', 'without a filter, or with all: mine');
  assert.equal(short(await list(JULES, 'filter=all&sharing=none&tag=partage')), 'P01');

  // Shared with a part of that group only: said on the card, in that list alone.
  const partly = async sharing => short((await list(JULES, `filter=mine&sharing=${sharing}&tag=partage`)).filter(r => r.partly));
  assert.equal(await partly('no:PG'), 'P05 P06 P09 P11');
  assert.equal(await partly('no:AUTRE'), '');
  assert.equal(await partly('private'), '');

  // With a category, a search, the sort and the pages (names alone too).
  assert.equal(await shows('no:PG', 'tag=soupe&q=P0'), 'P06');
  assert.equal(await shows('no:PG', 'q=publique'), 'P02 P09');
  assert.equal(await shows('private', 'q=publique'), '');
  for (const sort of ['title', 'recent'])
    for (const names of ['', '&names=1']) {
      const got = [];
      let cursor = '';
      do {
        const p = await ok('GET', `/recipes?filter=mine&sharing=no:PG&tag=partage&sort=${sort}&limit=3${names}${cursor}`, null, JULES);
        got.push(...p.recipes);
        cursor = p.next && '&cursor=' + encodeURIComponent(p.next);
      } while (cursor);
      assert.equal(short(got.sort((a, b) => (a.title < b.title ? -1 : 1))), 'P01 P02 P05 P06 P07 P09 P11', sort + names);
      assert.equal(got.length, 7, 'each one once');
    }

  // Access: an account, one of its own groups, a choice that exists, and a filter it goes with.
  for (const s of ['none', 'private', 'no:PG']) assert.equal((await api('GET', '/recipes?sharing=' + s)).status, 401, s);
  assert.equal((await api('GET', '/recipes?filter=public&sharing=none')).status, 401);
  for (const [who, qs] of [
    [FANNY, 'sharing=no:AUTRE'],
    [SAM, 'sharing=no:PG'],
    [JULES, 'sharing=no:nope'],
    [JULES, 'sharing=no:'],
    [JULES, 'sharing=no:f-gagnon'],
    [JULES, 'sharing=everything'],
    [JULES, 'filter=public&sharing=none'],
    [JULES, 'filter=g:PG&sharing=no:PG'],
  ]) {
    const r = await api('GET', '/recipes?' + qs, null, who);
    assert.deepEqual([r.status, r.body.code], [400, 'list.badFilter'], qs);
  }

  // Someone gone from Potluck: a share that reaches nobody is not one; it counts again if they come back.
  potluck("UPDATE members SET active=0 WHERE id='m-zoe'");
  const alone = await list(JULES, 'filter=mine&sharing=none&tag=partage');
  assert.deepEqual([short(alone), alone.map(r => r.shared)], ['P01 P11', [false, false]]);
  assert.equal(await partly('no:PG'), 'P05 P06 P09');
  potluck("UPDATE members SET active=1 WHERE id='m-zoe'");
  assert.equal(await shows('none'), 'P01');

  // What the page does: all that is not shared with the group, selected and shared with it, leaves the list.
  const rest = (await list(JULES, 'filter=mine&sharing=no:PG&tag=partage')).map(r => r.id);
  const some = await ok('POST', '/recipes/bulk', { ids: rest.slice(0, 2), action: 'share', readers: [group('PG')] }, JULES);
  assert.deepEqual(some.done, rest.slice(0, 2));
  assert.equal(await shows('no:PG'), 'P05 P06 P07 P09 P11');
  await ok('POST', '/recipes/bulk', { ids: rest.slice(2), action: 'share', readers: [group('PG')] }, JULES);
  assert.equal(await shows('no:PG'), '');
  assert.equal(await shows('none'), '');

  for (const id of ids) await ok('DELETE', '/recipes/' + id, null, JULES);
  await ok('DELETE', '/recipes/' + hers, null, FANNY);
});

const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201e2b5b1a20000000049454e44ae426082',
  'hex',
);
const putPhoto = (id, who, bytes, type = 'image/png') =>
  fetch(`${BASE}/api/recipes/${id}/photo`, { method: 'PUT', headers: { 'content-type': type, cookie: `pl_session=${who}` }, body: bytes });

test('a photo: set by the owner, read by whoever reads the recipe, copied with a variant', async () => {
  assert.equal((await putPhoto(R.chili, SAM, Buffer.from('not an image'))).status, 415);
  assert.equal((await putPhoto(R.chili, JULES, PNG)).status, 403);
  assert.equal((await putPhoto(R.chili, SAM, PNG)).status, 200);
  const card = (await ok('GET', '/explore')).recipes[0];
  assert.match(card.photo, new RegExp(`^/api/recipes/${R.chili}/photo\\?v=\\d+$`));
  const img = await fetch(BASE + card.photo);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await img.arrayBuffer()), PNG);
  // A family recipe's photo: its group only.
  assert.equal((await putPhoto(R.tarte, JULES, PNG)).status, 200);
  assert.equal((await fetch(`${BASE}/api/recipes/${R.tarte}/photo`)).status, 404);
  assert.equal((await fetch(`${BASE}/api/recipes/${R.tarte}/photo`, { headers: { cookie: 'pl_session=' + SAM } })).status, 404);
  assert.equal((await fetch(`${BASE}/api/recipes/${R.tarte}/photo`, { headers: { cookie: 'pl_session=' + FANNY } })).status, 200);
  const copy = await ok('POST', `/recipes/${R.chili}/copy`, null, JULES);
  assert.equal((await fetch(`${BASE}/api/recipes/${copy.id}/photo`, { headers: { cookie: 'pl_session=' + JULES } })).status, 200);
  await ok('PUT', `/recipes/${copy.id}/photos`, { remove: [(await ok('GET', '/recipes/' + copy.id, null, JULES)).photo] }, JULES);
  assert.equal((await ok('GET', '/recipes/' + copy.id, null, JULES)).photo, null);
});

/** Another photo each time: the PNG with bytes after its end. */
const png = n => Buffer.concat([PNG, Buffer.from('photo ' + n)]);
const addPhoto = async (id, who, n, qs = '') => {
  const r = await fetch(`${BASE}/api/recipes/${id}/photo${qs}`, {
    method: 'PUT',
    headers: { 'content-type': 'image/png', cookie: `pl_session=${who}` },
    body: png(n),
  });
  const body = await r.json();
  assert.equal(r.status, 200, JSON.stringify(body));
  return body.photo;
};
/** Which photos a recipe shows, in order: the n of each png(n), read at the address it gives. */
const shows = async (id, who) => {
  const { photos, photo } = await ok('GET', '/recipes/' + id, null, who);
  assert.equal(photo, photos[0] ?? null, 'the main photo is the first');
  return Promise.all(
    photos.map(async a =>
      Number(
        Buffer.from(await (await fetch(BASE + a, { headers: { cookie: 'pl_session=' + who } })).arrayBuffer())
          .subarray(PNG.length)
          .toString()
          .slice(6),
      ),
    ),
  );
};
const status = async (path, who) => (await fetch(BASE + path, { headers: who ? { cookie: 'pl_session=' + who } : {} })).status;

test('several photos: added in order, 6 at most, the same one once; put in order and removed; no address used twice', async () => {
  const { id } = await ok('POST', '/recipes', { title: 'Tourtière', editors: [person('m-lea')], readers: [group('PG')] }, JULES);
  const at = [];
  for (const n of [1, 2, 3, 4, 5]) at.push(await addPhoto(id, JULES, n));
  assert.equal(await addPhoto(id, JULES, 3), at[2], 'already there');
  assert.equal(await addPhoto(id, JULES, 1), at[0]);
  at.push(await addPhoto(id, LEA, 6));
  assert.deepEqual(await shows(id, JULES), [1, 2, 3, 4, 5, 6]);
  assert.equal((await putPhoto(id, JULES, png(7))).status, 400, 'one too many');
  const listed = async () => (await list(JULES, 'filter=mine')).find(r => r.id === id).photo;
  assert.equal(await listed(), at[0]);

  // Another main one: the old one takes its rank; addresses follow the photos, a photo that did not move keeps its own.
  const arrange = async (body, who = JULES) => (await ok('PUT', `/recipes/${id}/photos`, body, who)).photos;
  const moved = await arrange({ order: [at[3], at[1], at[0], at[2], at[4], at[5]] });
  assert.deepEqual(await shows(id, JULES), [4, 2, 1, 3, 5, 6]);
  assert.notEqual(moved[0], at[0]);
  assert.deepEqual([moved[1], moved[3], moved[4], moved[5]], [at[1], at[2], at[4], at[5]]);
  assert.equal(await listed(), moved[0]);
  // The main one removed: the next takes its place. One not named stays, after the others; an unknown one is ignored.
  const left = await arrange({ order: [moved[4], moved[3]], remove: [moved[0], moved[1], '/nothing', at[0], 3] }, LEA);
  assert.deepEqual(await shows(id, JULES), [5, 3, 1, 6]);
  assert.equal(await status(moved[1], JULES), 404, 'removed');
  // Neither a reader nor a stranger changes them.
  assert.deepEqual(
    [
      (await api('PUT', `/recipes/${id}/photos`, { remove: left }, FANNY)).status,
      (await api('PUT', `/recipes/${id}/photos`, { remove: left }, SAM)).status,
    ],
    [403, 404],
  );
  assert.deepEqual(await arrange({ remove: left }), []);
  assert.deepEqual([await shows(id, JULES), await listed()], [[], null]);
  const again = await addPhoto(id, JULES, 8);
  assert.ok(![...at, ...moved, ...left].includes(again), 'a browser may still keep the photo of an earlier address');
  await ok('DELETE', '/recipes/' + id, null, JULES);
});

test('the categories’ photos: a few of each, at random, only of recipes the filter shows', async () => {
  const mk = async (title, tags, n, more = {}) => {
    const { id } = await ok('POST', '/recipes', { title, tags, ...more }, ZOE);
    return n ? addPhoto(id, ZOE, n) : null;
  };
  const cakes = [];
  for (let n = 1; n <= 7; n++) cakes.push(await mk('Gâteau ' + n, 'gâteaux', n));
  await mk('Gâteau sans photo', 'gâteaux', 0);
  const punch = await mk('Punch', 'boissons, fêtes', 8, { readers: [group('PG')] });
  await mk('Thé', 'boissons', 0, { readers: [group('PG')] });
  await mk('Bouillon', 'soupes', 0);
  const photos = async (who, filter) =>
    Object.fromEntries((await ok('GET', '/home?filter=' + filter, null, who)).categories.map(c => [c.tag, c]));

  const seen = new Set(),
    firsts = new Set();
  for (let i = 0; i < 12; i++) {
    const { gâteaux: c } = await photos(ZOE, 'mine');
    assert.equal(c.count, 8);
    assert.equal(c.photo, cakes[6], 'the latest changed one with a photo, for a page from before');
    assert.equal(c.photos.length, 5, 'five at most');
    assert.equal(new Set(c.photos).size, 5, 'each once');
    assert.ok(c.photos.every(p => cakes.includes(p)));
    for (const p of c.photos) seen.add(p);
    firsts.add(c.photos[0]);
  }
  assert.ok(firsts.size > 1, 'the first one varies');
  assert.ok(seen.size > 5, 'and which ones too');
  const mine = await photos(ZOE, 'mine');
  assert.deepEqual([mine.boissons.photos, mine.fêtes.photos], [[punch], [punch]], 'one photo; the same recipe in two categories');
  assert.deepEqual([mine.soupes.photo, mine.soupes.photos], [null, []], 'none');

  // Someone else: only what is shared with them, and in the filter; each photo can be read.
  const fanny = await photos(FANNY, 'g:PG');
  assert.equal(fanny.gâteaux, undefined, 'private recipes stay private');
  assert.deepEqual(fanny.boissons.photos, [punch]);
  for (const p of Object.values(await photos(FANNY, 'all')).flatMap(c => c.photos)) assert.equal(await status(p, FANNY), 200);
  assert.ok(!Object.values(await photos(FANNY, 'mine')).some(c => c.photos.includes(punch)), 'the filter');
  assert.ok(!Object.values(await photos(ZOE, 'public')).some(c => c.photos.some(p => cakes.includes(p))));
  for (const r of await list(ZOE, 'filter=mine')) await ok('DELETE', '/recipes/' + r.id, null, ZOE);
});

test('the other photos too: private with the recipe, copied with it, gone with it; no translation for them', async () => {
  const { id } = await ok(
    'POST',
    '/recipes',
    { title: 'Cipaille', lang: 'fr', ingredients: ['1 tasse de lard'], steps: ['Cuire.'] },
    JULES,
  );
  const english = () =>
    until(async () => {
      const { version } = await read(id, JULES, EN, 'en');
      return version.lang === 'en' && version;
    }, 'the English version');
  await english();
  for (const n of [1, 2, 3]) await addPhoto(id, JULES, n);
  const r = await read(id, JULES, undefined, 'original'),
    [main, second, third] = r.photos;
  // Saved from the editor, photos only.
  await ok('PUT', '/recipes/' + id, r, JULES);
  await ok('PUT', `/recipes/${id}/photos`, { order: [main, third, second] }, JULES);
  const v = await english();
  assert.deepEqual([v.stale, v.pending], [false, []]);
  for (const a of [main, second, third])
    assert.deepEqual([await status(a, JULES), await status(a, FANNY), await status(a, SAM), await status(a)], [200, 404, 404, 404], a);
  // Not by way of a recipe one may read.
  const open = (await ok('POST', '/recipes', { title: 'Ouverte', public: true }, SAM)).id;
  assert.equal(await status(second.replace(id, open), SAM), 404);
  // Shared with the group, then public.
  await ok('PUT', `/recipes/${id}/sharing`, { readers: [group('PG')] }, JULES);
  assert.deepEqual([await status(second, FANNY), await status(second, SAM), await status(second)], [200, 404, 404]);
  await ok('PUT', `/recipes/${id}/sharing`, { public: true, readers: [] }, JULES);
  assert.equal(await status(second), 200);
  const copy = (await ok('POST', `/recipes/${id}/copy`, null, SAM)).id;
  assert.deepEqual(await shows(copy, SAM), [1, 3, 2]);
  await ok('DELETE', '/recipes/' + id, null, JULES);
  assert.equal(await status(second), 404);
  assert.deepEqual(await shows(copy, SAM), [1, 3, 2], 'the copy has its own');
  const rows = JSON.parse(
    wrangler('d1', 'execute', 'DB', '--json', '--command', `SELECT COUNT(*) n FROM extra_photos WHERE recipe_id='${id}'`),
  )[0].results[0].n;
  assert.equal(rows, 0);
  for (const x of [copy, open]) await ok('DELETE', '/recipes/' + x, null, SAM);
});

test('Recipe Keeper imported twice: the photos missing are asked for, once each; not for a recipe edited since', async () => {
  const hash = n =>
    createHash('sha256')
      .update('keeper ' + n)
      .digest('hex');
  const recipe = (o, ...n) => ({
    title: 'Grands-pères',
    ingredients: ['1 tasse de sirop'],
    origin: 'recipekeeper:' + o,
    photoHashes: n.map(hash),
  });
  /** What src/ui/keeper.ts does: the recipe, then the photos asked for. */
  const run = async (body, only = 9) => {
    const c = await ok('POST', '/recipes', body, JULES);
    for (const h of (c.missing ?? []).slice(0, only))
      await addPhoto(
        c.id,
        JULES,
        [1, 2, 3, 4, 5, 6, 7, 8].find(n => hash(n) === h),
        '?origin=' + h,
      );
    return c;
  };
  const { id, missing } = await run(recipe('photos-1', 1, 2, 3));
  assert.deepEqual(missing, [1, 2, 3].map(hash));
  assert.deepEqual(await run(recipe('photos-1', 1, 2, 3)), { id, existing: true, refreshed: false, missing: [] });
  await run(recipe('photos-1', 3, 1, 4, 2));
  assert.deepEqual(await shows(id, JULES), [1, 2, 3, 4], 'a newer export, in another order: the new one only');
  await run(recipe('photos-1', 1, 2, 3, 4, 5, 6, 7, 8));
  assert.deepEqual(await shows(id, JULES), [1, 2, 3, 4, 5, 6], 'within the limit');

  // Imported when only the main photo was: it is known as the first one, and the others come.
  const old = (await run(recipe('photos-2', 1, 2, 3), 1)).id;
  wrangler('d1', 'execute', 'DB', '--command', `UPDATE photos SET origin=NULL WHERE recipe_id='${old}'`);
  assert.deepEqual((await run(recipe('photos-2', 1, 2, 3))).missing, [2, 3].map(hash));
  assert.deepEqual((await run(recipe('photos-2', 1, 2, 3))).missing, []);
  assert.deepEqual(await shows(old, JULES), [1, 2, 3]);

  // Edited here (a photo taken off, from the editor): left as it is.
  const r = await read(old, JULES, undefined, 'original');
  await ok('PUT', '/recipes/' + old, r, JULES);
  await ok('PUT', `/recipes/${old}/photos`, { remove: [r.photos[1]] }, JULES);
  assert.deepEqual(await run(recipe('photos-2', 1, 2, 3, 4)), { id: old, existing: true });
  assert.deepEqual(await shows(old, JULES), [1, 3]);
  for (const x of [id, old]) await ok('DELETE', '/recipes/' + x, null, JULES);
});

test('deleting a recipe: its owner only; the variants stay, without their link', async () => {
  await ok('DELETE', '/recipes/' + R.tarte, null, JULES);
  assert.equal((await api('GET', '/recipes/' + R.tarte, null, JULES)).status, 404);
  const v = await ok('GET', '/recipes/' + R.copy, null, FANNY);
  assert.equal(v.parent, null);
  assert.equal(v.title, 'Tarte au sucre de Fanny');
});

test('a recipe has a language: chosen, else guessed from an import, else the account’s; its text lines are read in it', async () => {
  // These readers read French: ?v=original asks for the recipe as written, not its French version.
  const en = await ok(
    'POST',
    '/recipes',
    { title: 'Pancakes', lang: 'en', public: true, ingredients: ['2 cups flour', { q: 2, t: 'egg', p: 'eggs' }, 'Salt'] },
    JULES,
  );
  let v = await ok('GET', '/recipes/' + en.id + '?v=original', null, JULES);
  assert.equal(v.lang, 'en');
  assert.deepEqual(v.ingredients, [{ q: 2, u: 'cup', t: 'flour' }, { q: 2, t: 'egg', p: 'eggs' }, 'Salt']);
  await ok('PUT', '/recipes/' + en.id, { ...v, lang: undefined, ingredients: [...v.ingredients, '1 tbsp sugar'] }, JULES);
  v = await ok('GET', '/recipes/' + en.id + '?v=original', null, JULES);
  assert.equal(v.lang, 'en', 'kept when not sent');
  assert.deepEqual(v.ingredients.at(-1), { q: 1, u: 'tbsp', t: 'sugar' });
  const copy = await ok('POST', `/recipes/${en.id}/copy`, null, FANNY);
  assert.equal((await ok('GET', '/recipes/' + copy.id, null, FANNY)).version.original, 'en');
  // An import without a language: its text says English.
  const imp = await ok(
    'POST',
    '/recipes',
    {
      title: 'Bread',
      ingredients: ['3 cups of flour', '1 tsp salt'],
      steps: ['Mix the flour and the salt.'],
      origin: 'recipekeeper:bread-1',
    },
    JULES,
  );
  assert.equal((await ok('GET', '/recipes/' + imp.id, null, JULES)).version.original, 'en');
  // A bad measured line is cleaned, not refused.
  const odd = await ok(
    'POST',
    '/recipes',
    { title: 'Odd', lang: 'fr', ingredients: [{ q: 'two', u: 'spoonful', t: ' sel ' }, { q: 3 }] },
    JULES,
  );
  assert.deepEqual((await ok('GET', '/recipes/' + odd.id, null, JULES)).ingredients, [{ t: 'sel' }]);
});

test('the language chosen is kept on the account; errors follow the language', async () => {
  assert.equal((await api('PUT', '/lang', { lang: 'xx' }, FANNY)).status, 400);
  await ok('PUT', '/lang', { lang: 'de' }, FANNY);
  assert.equal((await ok('GET', '/session', null, FANNY)).lang, 'de');
  const r = await api('GET', '/recipes/nope', null, null, { cookie: 'lang=en' });
  assert.equal(r.body.error, 'This recipe does not exist, or it is not shared with you.');
});

// Recipes in several languages. With DEV=1 and no Workers AI, a fake model marks each text: « [en] Pouding chômeur ».
const EN = { 'accept-language': 'en' },
  DE = { 'accept-language': 'de' },
  IT = { 'accept-language': 'it' };
/** Popote's database, changed while the app runs. */
const popote = sql => wrangler('d1', 'execute', 'DB', '--command', sql);
/** Waits for a condition the queue makes true after an answer (it is drained in the request's waitUntil). */
async function until(fn, what) {
  for (let i = 0; i < 100; i++) {
    const v = await fn();
    if (v) return v;
    await new Promise(r => setTimeout(r, 150));
  }
  assert.fail(
    'timed out waiting for ' +
      what +
      popote('SELECT lang, status, priority, tries, error, COUNT(*) n FROM translation_requests GROUP BY 1,2,3,4,5').toString(),
  );
}
const read = (id, who, lang, v) => ok('GET', '/recipes/' + id + (v ? '?v=' + v : ''), null, who, lang);

test('every recipe in French and English: an English reader gets the English version, marked, the original a click away', async () => {
  const id = (R.pouding = (
    await ok(
      'POST',
      '/recipes',
      {
        title: 'Pouding chômeur',
        lang: 'fr',
        readers: [group('PG')],
        ingredients: ['1 tasse de cassonade', 'Sauce :', '2 tasses de sirop'],
        steps: ['Mélanger.', 'Cuire 40 minutes.'],
      },
      JULES,
    )
  ).id);
  const v = await until(async () => {
    const r = await read(id, FANNY, EN);
    return r.version.origin === 'machine' && r;
  }, 'the English version');
  assert.equal(v.title, '[en] Pouding chômeur');
  assert.equal(v.lang, 'en', 'its units are written in English');
  assert.deepEqual(v.ingredients, [{ q: 1, u: 'cup', t: '[en] cassonade' }, '[en] Sauce:', { q: 2, u: 'cup', t: '[en] sirop' }]);
  assert.deepEqual(v.steps, ['[en] Mélanger.', '[en] Cuire 40 minutes.']);
  assert.deepEqual(v.version, {
    lang: 'en',
    original: 'fr',
    origin: 'machine',
    review: false,
    stale: false,
    model: 'fake',
    readable: true,
    available: ['fr', 'en'],
    pending: [],
    auto: null,
  });
  const fr = await read(id, FANNY);
  assert.equal(fr.title, 'Pouding chômeur', 'a French reader: the original');
  assert.equal(fr.version.origin, 'original');
  const orig = await read(id, FANNY, EN, 'original');
  assert.equal(orig.title, 'Pouding chômeur', '« See the original »');
  assert.equal(orig.version.readable, false);
  // Search covers the translations; the lists show the reader's language.
  assert.deepEqual(
    (await ok('GET', '/recipes?q=' + encodeURIComponent('[en] pouding'), null, FANNY, EN)).recipes.map(r => r.title),
    ['[en] Pouding chômeur'],
  );
  assert.deepEqual(
    (await list(FANNY, 'q=' + encodeURIComponent('[en] sirop'))).map(r => r.title),
    ['Pouding chômeur'],
  );
  assert.ok((await ok('GET', '/home', null, FANNY, EN)).recent.some(r => r.title === '[en] Pouding chômeur'));
});

test('« Translate into … »: anyone who reads it asks, it is made first and then serves everyone; reading languages', async () => {
  const id = R.pouding;
  assert.equal((await api('POST', `/recipes/${id}/translate`, { lang: 'de' })).status, 401);
  assert.equal((await api('POST', `/recipes/${id}/translate`, { lang: 'de' }, SAM)).status, 404, 'not shared with Sam');
  assert.equal((await api('POST', `/recipes/${id}/translate`, { lang: 'xx' }, FANNY)).status, 400);
  const before = await read(id, LEA, DE);
  assert.equal(before.version.origin, 'original');
  assert.equal(before.version.readable, false, 'German only: the page offers to translate it');
  const asked = await ok('POST', `/recipes/${id}/translate`, { lang: 'de' }, FANNY);
  assert.ok(asked.pending.some(p => p.lang === 'de'));
  const de = await until(async () => {
    const r = await read(id, LEA, DE);
    return r.version.lang === 'de' && r;
  }, 'the German version');
  assert.equal(de.title, '[de] Pouding chômeur', 'made once, read by everyone');
  assert.deepEqual(de.version.available, ['fr', 'de', 'en']);
  // Someone who reads Italian and English: the English version, read, until there is an Italian one.
  assert.equal((await api('PUT', '/reading-langs', { langs: ['en', 'xx'] }, ZOE)).status, 400);
  assert.deepEqual(await ok('PUT', '/reading-langs', { langs: ['en'] }, ZOE), { langs: ['en'] });
  assert.deepEqual((await ok('GET', '/session', null, ZOE)).reading, ['en']);
  const it = await read(id, ZOE, IT);
  assert.equal(it.version.lang, 'en');
  assert.equal(it.version.readable, true);
  assert.equal((await read(id, MAX, IT)).version.readable, false, 'without English among one’s languages: the offer');
});

test('correcting a translation: only those who may edit the recipe; « Reviewed », then « to review » after a change', async () => {
  const id = R.pouding;
  assert.equal((await api('GET', `/recipes/${id}/translations/en`, null, FANNY)).status, 403, 'a reader may not');
  assert.equal((await api('PUT', `/recipes/${id}/translations/en`, { texts: [] }, FANNY)).status, 403);
  assert.equal((await api('GET', `/recipes/${id}/translations/en`, null, SAM)).status, 404);
  const form = await ok('GET', `/recipes/${id}/translations/en`, null, JULES);
  assert.equal(form.origin, 'machine');
  assert.deepEqual(form.segments[0], { kind: 'title', source: 'Pouding chômeur', text: '[en] Pouding chômeur' });
  const texts = form.segments.map(s => s.text);
  texts[0] = 'Poor man’s pudding';
  assert.equal((await api('PUT', `/recipes/${id}/translations/fr`, { texts }, JULES)).body.code, 'translation.sameLang');
  assert.equal((await api('PUT', `/recipes/${id}/translations/en`, { texts: texts.slice(1) }, JULES)).body.code, 'translation.badTexts');
  await ok('PUT', `/recipes/${id}/translations/en`, { texts }, JULES);
  let v = await read(id, FANNY, EN);
  assert.equal(v.title, 'Poor man’s pudding');
  assert.deepEqual([v.version.origin, v.version.review, v.version.model], ['human', false, null], '« Reviewed »');
  // An editor of the recipe may correct it too.
  const orig = await read(id, JULES, null, 'original');
  await ok('PUT', '/recipes/' + id, { ...orig, editors: [person('m-lea')] }, JULES);
  await ok(
    'PUT',
    `/recipes/${id}/translations/de`,
    { texts: (await ok('GET', `/recipes/${id}/translations/de`, null, LEA)).segments.map(s => s.text) },
    LEA,
  );
  assert.equal((await read(id, LEA, DE)).version.origin, 'human');
  // The recipe changes: the human translation is kept, marked to review; the machine ones are made again.
  await ok('PUT', '/recipes/' + id, { ...orig, steps: ['Mélanger la pâte.', 'Cuire 40 minutes.'] }, JULES);
  v = await read(id, FANNY, EN);
  assert.equal(v.title, 'Poor man’s pudding');
  assert.deepEqual([v.version.origin, v.version.review], ['human', true]);
  assert.equal((await ok('GET', `/recipes/${id}/translations/en`, null, JULES)).review, true);
});

test('the daily budget: past it, a translation waits for tomorrow, and says so', async () => {
  const id = R.pouding;
  popote(`INSERT OR REPLACE INTO translation_budget (day, neurons, calls) VALUES ('${new Date().toISOString().slice(0, 10)}', 8000, 0)`);
  const asked = await ok('POST', `/recipes/${id}/translate`, { lang: 'it' }, FANNY);
  assert.deepEqual(asked.pending, [{ lang: 'it', status: 'tomorrow' }]);
  await new Promise(r => setTimeout(r, 600));
  const v = await read(id, FANNY, IT);
  assert.equal(v.version.lang, 'fr', 'not translated');
  assert.deepEqual(v.version.pending, [{ lang: 'it', status: 'tomorrow' }]);
  popote('DELETE FROM translation_budget');
  // A new day: the next visits drain the queue again.
  await until(async () => (await read(id, FANNY, IT)).version.lang === 'it', 'the Italian version');
});

test('« My measures »: each account its own, as in the recipe until it chooses; the recipe itself never changes', async () => {
  assert.equal((await ok('GET', '/session')).measures, 'recipe', 'signed out');
  assert.equal((await ok('GET', '/session', null, ZOE)).measures, 'recipe');
  const before = await read(R.pouding, FANNY);
  assert.equal((await api('PUT', '/measures', { measures: 'cups' })).status, 401);
  for (const measures of ['pints', null, ['cups'], 'constructor'])
    assert.equal((await api('PUT', '/measures', { measures }, FANNY)).status, 400, String(measures));
  assert.deepEqual(await ok('PUT', '/measures', { measures: 'cups' }, FANNY), { measures: 'cups' });
  assert.deepEqual(await ok('PUT', '/measures', { measures: 'metric' }, FANNY), { measures: 'metric' });
  assert.equal((await ok('GET', '/session', null, FANNY)).measures, 'metric');
  assert.equal((await ok('GET', '/session', null, ZOE)).measures, 'recipe', 'someone else’s choice');
  assert.deepEqual(await read(R.pouding, FANNY), before);
  await ok('PUT', '/measures', { measures: 'recipe' }, FANNY);
});

test('« Translate all my recipes into … »: one’s own recipes, after what people are reading', async () => {
  assert.equal((await api('POST', '/translations/batch', { lang: 'es' })).status, 401);
  assert.equal((await api('POST', '/translations/batch', { lang: 'xx' }, JULES)).status, 400);
  const first = await ok('POST', '/translations/batch', { lang: 'es' }, JULES);
  assert.ok(first.queued >= 2, JSON.stringify(first));
  assert.deepEqual(await ok('POST', '/translations/batch', { lang: 'es' }, JULES), { queued: 0 }, 'queued once');
  await until(async () => (await read(R.pouding, JULES, { 'accept-language': 'es' })).version.lang === 'es', 'the Spanish version');
});

test('« Waiting translations »: my recipes’ and those I asked for on a recipe I still read; of the others, a count only', async () => {
  const waiting = (who, extra) => ok('GET', '/translations/waiting', null, who, extra);
  const recipe = async (title, who, readers = []) =>
    (await ok('POST', '/recipes', { title, lang: 'fr', readers, ingredients: ['Sel'], steps: ['Mêler.'] }, who)).id;
  const day = new Date().toISOString().slice(0, 10),
    ago = min => new Date(Date.now() - min * 60_000).toISOString();
  // The day's budget is spent: the queue stays still while the test looks at it.
  popote(`INSERT OR REPLACE INTO translation_budget (day, neurons, calls) VALUES ('${day}', 8000, 0)`);
  const secret = await recipe('Secret de Sam', SAM),
    shared = await recipe('Soupe partagée', JULES, [group('PG')]),
    open = await recipe('Soupe publique', SAM);
  await ok('PUT', `/recipes/${open}/sharing`, { public: true }, SAM);
  const rows = [
    // id, recipe, language, asked by, priority, status, minutes ago, error
    [9001, secret, 'de', null, -9, 'queued', 1],
    [9002, secret, 'es', 'acc-sam', -9, 'queued', 1],
    [9003, secret, 'it', 'acc-fan', -9, 'queued', 1], // asked for while she read it: no longer
    [9004, shared, 'de', 'acc-fan', -8, 'queued', 1],
    [9005, shared, 'es', null, -7, 'working', 1],
    [9006, shared, 'it', null, -7, 'working', 10],
    [9007, shared, 'pt', 'acc-fan', -6, 'failed', 5, 'answer did not fit: 1 texts for 3'],
    [9008, shared, 'ko', null, -6, 'failed', 5, '3040: Capacity temporarily exceeded'],
    [9009, shared, 'ja', null, -6, 'failed', 60 * 25, 'old'],
    [9010, shared, 'ru', null, -6, 'failed', 9, 'asked again since'],
    [9011, shared, 'ru', null, -6, 'done', 8],
    [9012, open, 'de', 'acc-fan', -5, 'queued', 1],
    [9013, open, 'es', 'acc-jules', -5, 'queued', 1],
    [9014, secret, 'pt', 'acc-fan', -6, 'failed', 5, 'x'],
  ];
  popote(
    `INSERT INTO translation_requests (id, recipe_id, lang, requested_by, priority, status, tries, created, updated, error) VALUES ${rows
      .map(
        ([id, r, l, by, p, st, min, e]) =>
          `(${id}, '${r}', '${l}', ${by ? `'${by}'` : 'NULL'}, ${p}, '${st}', 1, '${ago(min)}', '${ago(min)}', ${e ? `'${e}'` : 'NULL'})`,
      )
      .join(', ')}`,
  );
  const mine = v => v.requests.filter(q => q.id > 9000 && q.id < 9100).map(q => [q.id, q.status]);

  // Signed out: nothing.
  assert.equal((await api('GET', '/translations/waiting')).status, 401);
  assert.equal((await api('POST', '/translations/retry', {})).status, 401);

  // Fanny: what she asked for, on what she still reads; never Sam's private recipe, though she once asked for it.
  let raw = await api('GET', '/translations/waiting', null, FANNY);
  assert.deepEqual(mine(raw.body), [
    [9007, 'failed'],
    [9004, 'tomorrow'],
    [9012, 'tomorrow'],
  ]);
  assert.equal(raw.body.tomorrow, true);
  assert.equal(raw.body.ahead, 3, 'the private recipe’s requests are counted only');
  assert.ok(!JSON.stringify(raw.body).includes('Secret') && !JSON.stringify(raw.body).includes(secret), 'neither its title nor its id');
  assert.deepEqual(
    raw.body.requests[0],
    { id: 9007, recipe: shared, title: 'Soupe partagée', lang: 'pt', status: 'failed', reason: 'answer' },
    'a readable reason, not the error',
  );

  // Jules: everything on his recipe, whoever asked; an interrupted « working » waits; failures of the last day, not asked again since.
  const j = await waiting(JULES);
  assert.deepEqual(mine(j), [
    [9007, 'failed'],
    [9008, 'failed'],
    [9005, 'working'],
    [9004, 'tomorrow'],
    [9006, 'tomorrow'],
    [9013, 'tomorrow'],
  ]);
  assert.equal(j.requests.find(q => q.id === 9008).reason, 'service');
  // Sam owns the private and the public recipes; Léa reads the shared one, but asked for nothing.
  assert.deepEqual(
    mine(await waiting(SAM))
      .map(([id]) => id)
      .sort(),
    [9001, 9002, 9003, 9012, 9013, 9014],
  );
  assert.deepEqual(await waiting(LEA), { requests: [], ahead: 0, tomorrow: true });

  // Retrying: only what one sees, and only failures.
  for (const [who, id] of [
    [FANNY, 9014],
    [FANNY, 9008],
    [LEA, 9007],
    [FANNY, 9004],
    [FANNY, 'x'],
    [FANNY, null],
  ])
    assert.equal((await api('POST', '/translations/retry', { id }, who)).status, 404, `${who} ${id}`);
  // Jules retries what Fanny asked for: it waits again, and she still sees it.
  const again = await ok('POST', '/translations/retry', { id: 9007 }, JULES);
  assert.ok(!again.requests.some(q => q.id === 9007) && again.requests.some(q => q.id === 9008));
  const f = await waiting(FANNY);
  assert.deepEqual(
    f.requests.filter(q => q.lang === 'pt').map(q => [q.recipe, q.status]),
    [[shared, 'tomorrow']],
  );
  assert.equal((await api('POST', '/translations/retry', { id: 9007 }, JULES)).status, 404, 'once');
  // All of them: each one's own only.
  await ok('POST', '/translations/retry', {}, FANNY);
  assert.ok(
    (await waiting(SAM)).requests.some(q => q.id === 9014 && q.status === 'failed'),
    'Sam’s failure is not hers to retry',
  );
  assert.ok(!(await ok('POST', '/translations/retry', {}, JULES)).requests.some(q => q.status === 'failed'));

  // The recipe is no longer shared with Fanny: her requests on it are gone from her list, not from the owner's.
  await ok('PUT', `/recipes/${shared}/sharing`, { readers: [] }, JULES);
  raw = await api('GET', '/translations/waiting', null, FANNY);
  assert.deepEqual(mine(raw.body), [[9012, 'tomorrow']]);
  assert.ok(!JSON.stringify(raw.body).includes('partagée') && !JSON.stringify(raw.body).includes(shared));
  assert.ok(mine(await waiting(JULES)).some(([id]) => id === 9004));

  // A new day: looking at the list drains it, and titles come in the reader's language.
  popote('DELETE FROM translation_budget');
  await until(async () => !(await waiting(FANNY)).requests.length, 'Fanny’s list to empty');
  popote("UPDATE translation_requests SET status='done' WHERE status<>'done'");
});

/** The page's language, as an es, ko… reader's browser asks for it. */
const speaks = l => ({ 'accept-language': l });
const opened = (id, who, l) => ok('POST', `/recipes/${id}/opened`, {}, who, speaks(l));
const spend = n =>
  popote(`INSERT OR REPLACE INTO translation_budget (day, neurons, calls) VALUES ('${new Date().toISOString().slice(0, 10)}', ${n}, 0)`);
const count = where =>
  JSON.parse(wrangler('d1', 'execute', 'DB', '--json', '--command', `SELECT COUNT(*) n FROM ${where}`).toString())[0].results[0].n;

test('opening a recipe translates it into the page’s language: signed in, really open, and not in a language one reads', async () => {
  const { id } = await ok(
    'POST',
    '/recipes',
    { title: 'Tourtière', lang: 'fr', public: true, ingredients: ['Sel'], steps: ['Cuire.'] },
    JULES,
  );
  await until(async () => (await read(id, JULES, EN)).version.lang === 'en', 'the English version');
  // Shown, or fetched ahead: the answer says what opening it would start, and queues nothing.
  const v = await read(id, SAM, speaks('ko'));
  assert.deepEqual([v.title, v.version.auto, v.version.pending], ['Tourtière', { lang: 'ko', status: 'queued' }, []]);
  // Signed out, a visitor starts nothing, even by asking for it.
  assert.equal((await read(id, null, speaks('ko'))).version.auto, null);
  assert.equal((await api('POST', `/recipes/${id}/opened`, {}, null, speaks('ko'))).status, 401);
  // Zoé reads English; a version asked for starts nothing.
  assert.equal((await read(id, ZOE, speaks('ko'))).version.auto, null);
  assert.deepEqual(await opened(id, ZOE, 'ko'), { pending: [] });
  assert.equal((await read(id, SAM, speaks('ko'), 'original')).version.auto, null);
  assert.equal(count(`translation_requests WHERE recipe_id='${id}' AND lang='ko'`), 0);
  const { pending } = await opened(id, SAM, 'ko');
  assert.deepEqual(
    pending.map(p => p.lang),
    ['ko'],
  );
  await until(async () => (await read(id, null, speaks('ko'))).title === '[ko] Tourtière', 'the Korean version, for everyone');
  assert.deepEqual(await opened(id, SAM, 'ko'), { pending: [] }, 'nothing more to do');
  assert.equal(count(`translation_requests WHERE recipe_id='${id}' AND lang='ko' AND priority=0`), 1);
  const secret = (await ok('POST', '/recipes', { title: 'Secrète', lang: 'fr', steps: ['Cuire.'] }, JULES)).id;
  assert.equal((await api('POST', `/recipes/${secret}/opened`, {}, SAM, speaks('ko'))).status, 404, 'not one she may read');
  // Failed today: not queued again by opening it.
  popote(
    `INSERT INTO translation_requests (recipe_id, lang, priority, status, tries, created, updated) VALUES ('${id}','hi',0,'failed',3,${C},${C})`,
  );
  assert.equal((await read(id, SAM, speaks('hi'))).version.auto, null);
  assert.deepEqual(await opened(id, SAM, 'hi'), { pending: [{ lang: 'hi', status: 'failed' }] });
  // The day's budget spent: the original stays, and it says so.
  popote("UPDATE translation_requests SET status='done' WHERE status='failed'");
  spend(8000);
  assert.deepEqual((await read(id, SAM, speaks('ru'))).version.auto, { lang: 'ru', status: 'tomorrow' });
  assert.deepEqual(await opened(id, SAM, 'ru'), { pending: [{ lang: 'ru', status: 'tomorrow' }] });
  popote('DELETE FROM translation_budget');
  popote("UPDATE translation_requests SET status='done' WHERE status<>'done'");
});

test('lists in the page’s language: titles alone, for signed-in readers, only for what they see', async () => {
  const add = (title, more = {}) =>
    ok('POST', '/recipes', { title, lang: 'fr', tags: ['titres'], steps: ['Cuire.'], ...more }, LEA).then(r => r.id);
  const a = await add('Aubergines', { public: true }),
    b = await add('Betteraves'),
    c = await add('Zeste', { lang: 'ht' });
  const names = async (l, qs = '') =>
    (await ok('GET', '/recipes?tag=titres&filter=mine' + qs, null, LEA, speaks(l))).recipes.map(r => r.title);
  await until(
    async () => (await read(c, LEA, EN)).version.lang === 'en' && (await read(c, LEA)).version.lang === 'fr',
    'French and English',
  );
  // Neither a visitor, nor the names of a list's end, nor a page read ahead.
  assert.equal((await ok('GET', '/explore', null, null, speaks('ht'))).titles, undefined);
  await ok('GET', '/recipes?filter=mine&names=1', null, LEA, speaks('ht'));
  assert.equal((await ok('GET', '/recipes?filter=mine&ahead=1', null, LEA, speaks('ht'))).titles, undefined);
  assert.equal(count('title_translations'), 0);
  // Budget spent: queued, told, not made.
  spend(8000);
  const spent = await ok('GET', '/recipes?tag=titres&filter=mine', null, LEA, speaks('ht'));
  assert.deepEqual([spent.titles.waiting.sort(), spent.titles.tomorrow], [[a, b].sort(), true], 'not the one written in it');
  assert.deepEqual(
    spent.recipes.map(r => r.title),
    ['Aubergines', 'Betteraves', 'Zeste'],
  );
  popote('DELETE FROM translation_budget');
  const titles = (who, ids, l = 'ht') => api('GET', '/titles?ids=' + ids, null, who, speaks(l));
  const v = await until(async () => {
    const t = (await titles(LEA, [a, b])).body;
    return !t.waiting.length && t;
  }, 'the titles');
  assert.deepEqual(v, { waiting: [], tomorrow: false, made: { [a]: '[ht] Aubergines', [b]: '[ht] Betteraves' } });
  assert.deepEqual(await names('ht'), ['[ht] Aubergines', '[ht] Betteraves', 'Zeste'], 'sorted by the title shown');
  assert.deepEqual(await names('ht', '&q=' + encodeURIComponent('[ht] bett')), ['[ht] Betteraves'], 'and found by it');
  // Private: its title is not given to someone who may not read it; the public one's serves visitors too.
  assert.deepEqual((await titles(SAM, [a, b])).body.made, { [a]: '[ht] Aubergines' });
  assert.equal((await titles(null, [a])).status, 401);
  assert.ok((await ok('GET', '/explore?q=titres', null, null, speaks('ht'))).recipes.some(r => r.title === '[ht] Aubergines'));
  // Not a line of « Waiting translations », and not a translated recipe: opening it translates it, and its title wins.
  assert.ok(!(await ok('GET', '/translations/waiting', null, LEA)).requests.some(q => q.lang === 'ht'));
  let r = await read(b, LEA, speaks('ht'));
  assert.deepEqual([r.title, r.version.available, r.version.auto?.lang], ['Betteraves', ['fr', 'en'], 'ht']);
  popote(`UPDATE title_translations SET title='Titre seul' WHERE recipe_id='${b}'`);
  assert.deepEqual((await names('ht'))[1], 'Titre seul');
  await opened(b, LEA, 'ht');
  await until(async () => (await read(b, LEA, speaks('ht'))).version.lang === 'ht', 'the full translation');
  assert.ok((await names('ht')).includes('[ht] Betteraves'));
  // Another title: the old translation is not shown any more, and a new one is made.
  r = await read(a, LEA, null, 'original');
  await ok('PUT', '/recipes/' + a, { ...r, title: 'Aubergines farcies' }, LEA);
  assert.ok((await names('ht')).includes('Aubergines farcies'));
  await until(async () => (await names('ht')).includes('[ht] Aubergines farcies'), 'the new title');
  // Someone who reads French sees them as written: nothing is translated for her.
  await ok('PUT', '/reading-langs', { langs: ['fr'] }, LEA);
  const ko = await ok('GET', '/recipes?tag=titres&filter=mine', null, LEA, speaks('hi'));
  assert.equal(ko.titles, undefined);
  assert.equal(count("title_translations WHERE lang='hi'"), 0);
  await ok('PUT', '/reading-langs', { langs: [] }, LEA);
  for (const id of [a, b, c]) await ok('DELETE', '/recipes/' + id, null, LEA);
  assert.equal(count(`title_translations WHERE recipe_id IN ('${a}','${b}','${c}')`), 0);
});

test('importing needs an account and a web address', async () => {
  assert.equal((await api('POST', '/import', { url: 'https://x.example' })).status, 401);
  assert.equal((await api('POST', '/import', { url: 'javascript:alert(1)' }, JULES)).body.code, 'import.badUrl');
  assert.equal((await api('POST', '/nothing', {}, JULES)).status, 404);
});

test('a bulk import: an article’s recipes, each imported once by its address, private or shared with the groups chosen, never public', async () => {
  // Made-up pages on a local server: an article that lists recipes, two recipes, a page without one.
  const recipe = (name, ingredients) =>
    `<html><head><script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'Recipe',
      name,
      recipeIngredient: ingredients,
      recipeInstructions: 'Mélanger.\nCuire.',
      inLanguage: 'fr',
    })}</script></head><body></body></html>`;
  const pages = {
    '/article': `<html><body><h1>Nos recettes réconfortantes</h1><a href="/recettes/">Toutes les recettes</a>
      <h2>Pain aux bananes</h2><a href="/recettes/pain-aux-bananes?utm_source=article">Voir la recette</a>
      <h2>Soupe aux pois</h2><a href="/recettes/soupe-aux-pois">Voir la recette</a>
      <h2>Tourtière</h2><a href="/recettes/tourtiere-du-lac">Voir la recette</a></body></html>`,
    '/vide': '<html><body><a href="/a-propos/">À propos</a></body></html>',
    // An article in pages: the first links the second (« ?page=2 »), which says it has no other.
    '/fetes': `<html><head><link rel="next" href="/fetes?page=2"></head><body><h2>Pain aux bananes</h2><a href="/recettes/pain-aux-bananes">Voir la recette</a>
      <a href="/fetes?page=2">Suivante</a></body></html>`,
    '/fetes?page=2': `<html><body><h2>Soupe aux pois</h2><a href="/recettes/soupe-aux-pois">Voir la recette</a><a href="/recettes/pain-aux-bananes">Encore</a>
      <a href="/fetes">Précédente</a></body></html>`,
    '/recettes/pain-aux-bananes': recipe('Pain aux bananes', ['3 bananes', '2 tasses de farine']),
    '/recettes/soupe-aux-pois': recipe('Soupe aux pois', ['1 tasse de pois jaunes']),
    '/recettes/tourtiere-du-lac': '<html><body>Bientôt</body></html>',
  };
  const site = createServer((req, res) => {
    const u = new URL(req.url, 'http://x'),
      page = pages[u.pathname + u.search] ?? pages[u.pathname];
    res.writeHead(page ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }).end(page || 'Introuvable');
  });
  await new Promise(r => site.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${site.address().port}`,
    pain = at + '/recettes/pain-aux-bananes',
    soupe = at + '/recettes/soupe-aux-pois';
  try {
    assert.equal((await api('POST', '/import/links', { url: at + '/article' })).status, 401);
    assert.equal((await api('POST', '/import/one', { url: pain })).status, 401);
    // The article: its recipe links, named by their headings, without tracking; a listing is not one of them.
    const found = await ok('POST', '/import/links', { url: at + '/article' }, ZOE);
    assert.equal(found.article, true);
    assert.deepEqual(found.links, [
      { url: pain, title: 'Pain aux bananes', existing: null },
      { url: soupe, title: 'Soupe aux pois', existing: null },
      { url: at + '/recettes/tourtiere-du-lac', title: 'Tourtière', existing: null },
    ]);
    // Opened as one recipe (shared, or pasted alone), it says it leads to some: the page goes on to the bulk import.
    const alone = await api('POST', '/import', { url: at + '/article' }, ZOE);
    assert.equal(alone.status, 422);
    assert.equal(alone.body.code, 'import.onlyLinks');
    assert.equal((await api('POST', '/import', { url: at + '/vide' }, ZOE)).body.code, 'import.noRecipe');
    // An article in pages: its next pages followed, each recipe once.
    const paged = await ok('POST', '/import/links', { url: at + '/fetes' }, ZOE);
    assert.deepEqual(
      paged.links.map(l => l.title),
      ['Pain aux bananes', 'Soupe aux pois'],
    );
    assert.equal(paged.pages, 2);
    // Sent by the bookmarklet: the page's links as the browser showed them, read here (nothing fetched: the site has no
    // such page), filtered and named as an article's.
    const sent = await ok(
      'POST',
      '/import/links',
      {
        page: 'https://magazine.example/food/g1/bites/',
        lines: `# Bites\nhttps://magazine.example/author/1/jane-doe/ Jane\n# Pain aux bananes\n${pain} Voir la recette\n# Ailleurs\nhttps://cooking.example/recipes/hot-spinach-dip Get the recipe`,
      },
      ZOE,
    );
    assert.deepEqual(sent.links, [
      { url: pain, title: 'Pain aux bananes', existing: null },
      { url: 'https://cooking.example/recipes/hot-spinach-dip', title: 'Ailleurs', existing: null },
    ]);
    assert.equal(sent.sent, true);
    assert.equal((await api('POST', '/import/links', { page: 'javascript:alert(1)', lines: pain }, ZOE)).body.code, 'import.badUrl');
    assert.equal((await api('POST', '/import/links', { page: at + '/x', lines: '# Rien' }, ZOE)).body.code, 'import.noLinks');
    // A recipe page itself is the one recipe offered.
    assert.deepEqual(await ok('POST', '/import/links', { url: pain }, ZOE), {
      links: [{ url: pain, title: 'Pain aux bananes', existing: null }],
      article: false,
      truncated: false,
    });
    assert.equal((await api('POST', '/import/links', { url: at + '/vide' }, ZOE)).body.code, 'import.noLinks');

    // Imported, shared with the group chosen; never public, whatever is sent.
    const one = await ok('POST', '/import/one', { url: pain + '?utm_source=x#top', readers: [group('PG')], public: true }, ZOE);
    assert.equal(one.existing, false);
    assert.equal(one.title, 'Pain aux bananes');
    const v = await ok('GET', '/recipes/' + one.id, null, ZOE);
    assert.equal(v.public, false);
    assert.equal(v.sourceUrl, pain);
    assert.deepEqual(
      v.ingredients.map(i => [i.q, i.u]),
      [
        [3, undefined],
        [2, 'cup'],
      ],
      'read as a recipe written here is',
    );
    assert.equal((await api('GET', '/recipes/' + one.id, null, MAX)).status, 200, 'shared with the group');
    assert.equal((await api('GET', '/recipes/' + one.id, null, SAM)).status, 404, 'not with others');
    assert.equal((await api('GET', '/recipes/' + one.id)).status, 404, 'not public');
    // Private when no group is chosen.
    const two = await ok('POST', '/import/one', { url: soupe }, ZOE);
    assert.equal((await api('GET', '/recipes/' + two.id, null, MAX)).status, 404, 'private');

    // Already there, by its address: not imported again; the lists say so before.
    assert.deepEqual(await ok('POST', '/import/one', { url: pain + '#again' }, ZOE), {
      id: one.id,
      title: 'Pain aux bananes',
      existing: true,
    });
    const pasted = await ok(
      'POST',
      '/import/links',
      { urls: [pain, soupe + '?fbclid=z', pain + '#x', 'javascript:alert(1)', at + '/recettes/tourtiere-du-lac'] },
      ZOE,
    );
    assert.deepEqual(
      pasted.links.map(l => l.existing),
      [one.id, two.id, null],
    );
    assert.equal(pasted.article, false);
    // Someone else's book: theirs to import.
    assert.equal((await ok('POST', '/import/one', { url: pain }, MAX)).existing, false);

    // A failure says why, and changes nothing.
    const bad = await api('POST', '/import/one', { url: at + '/recettes/tourtiere-du-lac' }, ZOE);
    assert.equal(bad.status, 422);
    assert.equal(bad.body.code, 'import.noRecipe');
    assert.equal((await api('POST', '/import/one', { url: at + '/recettes/disparue' }, ZOE)).body.code, 'import.gone');
    assert.equal((await api('POST', '/import/links', { urls: ['javascript:alert(1)'] }, ZOE)).body.code, 'import.badUrl');
  } finally {
    site.close();
  }
});

test('a recipe’s source read again: what it says now, a photo taken, gone, refused or moved; nothing changed unasked', async () => {
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('made up')]);
  const at0 = { '@context': 'https://schema.org', '@type': 'Recipe' };
  const page = (ld, head = '', body = '') =>
    `<html lang="fr"><head>${head}<script type="application/ld+json">${JSON.stringify({ ...at0, ...ld })}</script></head><body>${body}</body></html>`;
  const tarte = {
    name: 'Tarte',
    recipeYield: '8 portions',
    prepTime: 'PT20M',
    recipeIngredient: ['1 tasse de sucre'],
    recipeInstructions: 'Mélanger le sucre et la crème.\nCuire au four.',
  };
  const pages = {
    '/tarte': page({ ...tarte, image: '/img/tarte' }),
    '/logo': page({ ...tarte, image: '/assets/logo.png' }),
    '/photo-morte': page({ ...tarte, image: '/img/morte.jpg' }),
    '/photo-seule': page({ name: 'Mousse', image: '/img/tarte', recipeIngredient: [], recipeInstructions: '' }),
    '/anglais': page({
      ...tarte,
      image: '/img/tarte',
      recipeIngredient: ['1 cup of sugar', '2 cups of the flour'],
      recipeInstructions: 'Mix the sugar and the flour with the cream.\nBake.',
    }),
    '/nouvelle': page({ ...tarte, image: '/img/tarte' }),
    '/': '<html><meta property="og:image" content="/img/tarte"></html>',
  };
  const asked = [];
  const site = createServer((req, res) => {
    asked.push(req.url);
    if (req.url === '/img/tarte') {
      res.writeHead(200, { 'content-type': 'binary/octet-stream' }).end(PNG);
      return;
    }
    if (req.url === '/ancienne') {
      res.writeHead(301, { location: '/nouvelle' }).end();
      return;
    }
    if (req.url === '/refus-deplace') {
      res.writeHead(301, { location: '/refus/2' }).end();
      return;
    }
    if (req.url === '/retiree') {
      res.writeHead(302, { location: '/' }).end();
      return;
    }
    if (req.url.startsWith('/refus')) {
      res.writeHead(403).end('no');
      return;
    }
    res.writeHead(pages[req.url] ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }).end(pages[req.url] || 'x');
  });
  await new Promise(r => site.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${site.address().port}`,
    made = [];
  const mk = async (path, more = {}, who = MAX) => {
    const { id } = await ok(
      'POST',
      '/recipes',
      {
        title: 'Source ' + path,
        lang: 'fr',
        ingredients: ['1 tasse de sucre'],
        steps: ['Mélanger.'],
        servings: 4,
        sourceUrl: at + path,
        ...more,
      },
      who,
    );
    made.push([id, who]);
    return id;
  };
  const source = (id, body = {}, who = MAX) => api('POST', `/recipes/${id}/source`, body, who);
  const listed = async () => (await ok('GET', '/sources', null, MAX)).recipes.map(r => r.id);
  try {
    // What it says now, and nothing changed.
    const id = await mk('/tarte', { editors: [person('m-lea')], readers: [group('PG')] });
    const before = await read(id, MAX, undefined, 'original');
    const said = await source(id);
    assert.equal(said.status, 200, JSON.stringify(said.body));
    assert.deepEqual(said.body, {
      lang: 'fr',
      source: '127.0.0.1',
      servings: 8,
      yield: '8 portions',
      prep: 20,
      cook: null,
      ingredients: [{ q: 1, u: 'cup', t: 'sucre' }],
      steps: ['Mélanger le sucre et la crème.', 'Cuire au four.'],
      photoUrl: at + '/img/tarte',
    });
    assert.deepEqual(await read(id, MAX, undefined, 'original'), before);
    // Whoever may edit it; not a reader, a stranger, nor nobody.
    assert.equal((await source(id, {}, LEA)).status, 200);
    assert.deepEqual(
      [(await source(id, {}, FANNY)).status, (await source(id, {}, SAM)).status, (await source(id, {}, null)).status],
      [403, 404, 401],
    );
    assert.equal((await api('POST', `/recipes/${id}/photo`, { url: at + '/img/tarte' }, FANNY)).status, 403);

    // The photo alone: no translation is asked for, its text and date are as they were.
    const english = () =>
      until(async () => {
        const { version } = await read(id, MAX, EN, 'en');
        return version.lang === 'en' && version;
      }, 'the English version');
    await english();
    assert.equal((await api('POST', `/recipes/${id}/photo`, { url: at + '/img/morte.jpg' }, MAX)).body.code, 'photo.notFetched');
    assert.equal((await api('POST', `/recipes/${id}/photo`, { url: 'file:///etc/passwd' }, MAX)).body.code, 'photo.notFetched');
    await ok('POST', `/recipes/${id}/photo`, { url: at + '/img/tarte' }, MAX);
    const after = await read(id, MAX, undefined, 'original');
    assert.ok(after.photo);
    assert.equal(after.updated, before.updated);
    const v = await english();
    assert.deepEqual([v.stale, v.pending], [false, []]);
    assert.equal((await source(id)).body.photoUrl, null, 'the photo it already has is not offered');
    // Added to those it has, none removed; still known when it is not the main one.
    const both = await mk('/tarte');
    await addPhoto(both, MAX, 1);
    await ok('POST', `/recipes/${both}/photo`, { url: at + '/img/tarte' }, MAX);
    const { photos } = await read(both, MAX);
    assert.equal(photos.length, 2);
    assert.match(photos[1], /\/photos\/\d+$/);
    assert.equal((await source(both)).body.photoUrl, null);

    // No photo: a logo, or an address that answers 404. A photo alone is enough to compare.
    const logo = await mk('/logo'),
      dead = await mk('/photo-morte'),
      alone = await mk('/photo-seule');
    assert.equal((await source(logo)).body.photoUrl, null);
    assert.equal((await source(dead)).body.photoUrl, null);
    const only = (await source(alone)).body;
    assert.deepEqual([only.photoUrl, only.ingredients, only.steps], [at + '/img/tarte', [], []]);
    assert.equal((await source(await mk('/anglais'))).body.lang, 'en', 'its text, not the template’s declaration');

    // Gone, sent to the home page, refused, no answer: said, each its way.
    const gone = await mk('/disparue'),
      home = await mk('/retiree'),
      refused = await mk('/refus-deplace');
    assert.deepEqual(
      [(await source(gone)).body.code, (await source(home)).body.code, (await source(refused)).body.code],
      ['import.gone', 'import.gone', 'import.refused'],
    );
    assert.match((await source(refused)).body.error, /403.*« Envoyer à Popote »/);
    assert.equal((await api('POST', '/import', { url: at + '/refus/x' }, MAX)).body.code, 'import.refused');

    // « Check the sources »: mine with a source and no photo; listing them asks no site; one dismissed is gone until its source changes.
    const moved = await mk('/ancienne');
    asked.length = 0;
    const l = await listed();
    assert.deepEqual(
      [logo, dead, alone, gone, moved].every(x => l.includes(x)),
      true,
    );
    assert.ok(!l.includes(id), 'it has a photo');
    assert.deepEqual(asked, []);
    assert.equal((await api('GET', '/sources')).status, 401);
    assert.equal((await api('PUT', `/recipes/${logo}/source/dismissed`, {}, FANNY)).status, 404);
    await ok('PUT', `/recipes/${logo}/source/dismissed`, {}, MAX);
    await source(logo);
    assert.ok(!(await listed()).includes(logo));
    const whole = await read(logo, MAX, undefined, 'original');
    await ok('PUT', '/recipes/' + logo, { ...whole, sourceUrl: at + '/tarte-2' }, MAX);
    assert.ok((await listed()).includes(logo));

    // Sent from the browser: my recipe with this source, even moved (once its source was read, refused or not), else the recipe.
    const recipe = JSON.stringify({ ld: { ...tarte, name: 'Sent', image: at + '/img/tarte' }, lang: 'fr' });
    const send = (path, who = MAX) => ok('POST', '/import/sent', { page: at + path, recipe }, who);
    assert.equal((await send('/nouvelle')).existing, null, 'its source was not read yet');
    await source(moved);
    assert.deepEqual(await send('/nouvelle/?utm_source=x'), { existing: moved });
    assert.deepEqual(await send('/refus/2'), { existing: refused });
    asked.length = 0;
    const fresh = await send('/tarte', ZOE);
    assert.equal(fresh.existing, null);
    assert.deepEqual(
      [fresh.recipe.title, fresh.recipe.ingredients, fresh.recipe.sourceUrl, fresh.recipe.photoUrl],
      ['Sent', ['1 tasse de sucre'], at + '/tarte', at + '/img/tarte'],
    );
    assert.deepEqual(asked, [], 'nothing fetched');
    assert.equal(
      (await source(refused, { page: at + '/refus/2', recipe })).body.photoUrl,
      at + '/img/tarte',
      'compared with what was sent',
    );
    for (const bad of [{ page: at + '/x', recipe: 'x' }, { page: at + '/x' }, { page: at + '/x', recipe: '{"ld":{}}' }])
      assert.equal((await api('POST', '/import/sent', bad, MAX)).body.code, 'import.sentNoRecipe');
    assert.equal((await api('POST', '/import/sent', { page: 'javascript:1', recipe }, MAX)).body.code, 'import.badUrl');
    assert.equal((await api('POST', '/import/sent', { page: at, recipe })).status, 401);

    // A bulk import knows the new address too, and a page that moved to one I have.
    assert.equal((await ok('POST', '/import/one', { url: at + '/nouvelle' }, MAX)).id, moved);
    const one = await ok('POST', '/import/one', { url: at + '/nouvelle' }, ZOE);
    made.push([one.id, ZOE]);
    assert.deepEqual(await ok('POST', '/import/one', { url: at + '/ancienne' }, ZOE), { id: one.id, title: 'Tarte', existing: true });
  } finally {
    site.close();
    for (const [id, who] of made) await api('DELETE', '/recipes/' + id, null, who);
  }
});

test('a recipe one has without its source is recognized, proposed, and linked only when the person says so', async () => {
  const lines = [
    '125 mL ou 1/2 tasse beurre',
    '250 mL ou 1 tasse farine',
    '300 mL ou 1 boîte lait condensé',
    '2 oeufs',
    '5 mL ou 1 c. à thé vanille',
  ];
  const other = ['1 tasse de beurre', '3 tasses de farine', '1 tasse de miel', '4 oeufs'];
  const page = (name, recipeIngredient) =>
    `<html lang="fr"><head><meta property="og:site_name" content="Miam"><script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'Recipe',
      name,
      recipeIngredient,
      recipeInstructions: '1. Mélanger le tout. 2. Cuire.',
      prepTime: '20',
      inLanguage: 'fr',
    })}</script></head><body></body></html>`;
  const pages = {
    '/recettes/carres-dores': page('Carrés dorés au beurre', lines),
    '/recettes/autres-carres-dores': page('Carrés dorés', other),
    '/recettes/carres-de-rita': page('Les carrés dorés de Rita', lines),
    '/article':
      '<html><body><h2>Carré doré</h2><a href="/recettes/carres-dores">Voir la recette</a><h2>Gros carrés</h2><a href="/recettes/carres-de-rita">Voir la recette</a></body></html>',
    '/app': '<html><body><div id="root"></div></body></html>',
  };
  const site = createServer((req, res) => {
    const p = pages[req.url.split('?')[0]];
    res.writeHead(p ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }).end(p || '');
  });
  await new Promise(r => site.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${site.address().port}`,
    url = at + '/recettes/carres-dores',
    made = [];
  const mk = async (body, who) => {
    const { id } = await ok('POST', '/recipes', { lang: 'fr', ...body }, who);
    made.push([id, who]);
    return id;
  };
  const looks = async (path, who) => (await ok('POST', '/import', { url: at + path }, who)).similar;
  try {
    const text = {
      title: 'Carrés dorés',
      ingredients: ['½ tasse de beurre', '1 tasse de farine', '14 oz de lait condensé', '2 œufs', '1 c. à thé de vanille'],
      steps: ['À ma façon.'],
    };
    const id = await mk(text, LEA),
      similar = { id, title: 'Carrés dorés' };
    const before = await read(id, LEA);

    // From an address, and sent by the bookmarklet.
    assert.deepEqual(await looks('/recettes/carres-dores', LEA), similar);
    assert.equal(await looks('/recettes/autres-carres-dores', LEA), undefined, 'the same title, another recipe');
    const recipe = JSON.stringify({ ld: { name: 'Carrés dorés', recipeIngredient: lines, recipeInstructions: 'Cuire.' }, lang: 'fr' });
    const sent = await ok('POST', '/import/sent', { page: url, recipe }, LEA);
    assert.deepEqual([sent.existing, sent.recipe.similar], [null, similar]);
    // Only recipes one may edit: not one only read, yes one edited for someone.
    await ok('PUT', `/recipes/${id}/sharing`, { readers: [person('m-max')], editors: [person('m-zoe')] }, LEA);
    assert.equal(await looks('/recettes/carres-dores', MAX), undefined);
    assert.deepEqual(await looks('/recettes/carres-dores', ZOE), similar);

    // In bulk: by its title in the list, by its ingredients while importing, where nothing is created.
    const { links } = await ok('POST', '/import/links', { url: at + '/article' }, LEA);
    assert.deepEqual(
      links.map(l => l.similar),
      [similar, undefined],
    );
    assert.deepEqual((await ok('POST', '/import/links', { url }, LEA)).links[0].similar, similar, 'one page, read whole');
    assert.equal((await ok('POST', '/import/links', { url: at + '/recettes/autres-carres-dores' }, LEA)).links[0].similar, undefined);
    const count = async () => (await list(LEA, 'filter=mine')).length,
      n = await count();
    assert.deepEqual(await ok('POST', '/import/one', { url: at + '/recettes/carres-de-rita' }, LEA), {
      title: 'Les carrés dorés de Rita',
      similar,
    });
    assert.equal(await count(), n);
    const created = await ok('POST', '/import/one', { url: at + '/recettes/carres-de-rita', create: true }, LEA);
    made.push([created.id, LEA]);
    assert.equal(created.existing, false);
    assert.deepEqual(await looks('/recettes/carres-dores', LEA), similar, 'the one without a source, though the other is liker');
    assert.deepEqual((await read(created.id, LEA)).steps, ['Mélanger le tout.', 'Cuire.']);

    // Compared with a page that is not its source: nothing changes until it is saved.
    const read1 = await ok('POST', `/recipes/${id}/source`, { url }, LEA);
    assert.deepEqual([read1.source, read1.prep, read1.ingredients[0]], ['Miam', 20, { q: 125, u: 'ml', t: 'beurre' }]);
    assert.equal((await api('POST', `/recipes/${id}/source`, { url: 'javascript:1' }, LEA)).body.code, 'import.badUrl');
    assert.equal((await api('POST', `/recipes/${id}/source`, { url }, MAX)).status, 403);
    assert.deepEqual(await read(id, LEA).then(r => [r.sourceUrl, r.updated]), [null, before.updated]);
    await ok('PUT', '/recipes/' + id, { ...text, lang: 'fr', sourceUrl: url }, LEA);
    assert.deepEqual(await looks('/recettes/carres-dores', LEA), { ...similar, known: true });

    // A page built in the browser: the message says what can read it.
    const empty = await api('POST', '/import', { url: at + '/app' }, LEA);
    assert.equal(empty.body.code, 'import.noRecipe');
    assert.match(empty.body.error, /« Envoyer à Popote »/);
  } finally {
    site.close();
    for (const [id, who] of made) await api('DELETE', '/recipes/' + id, null, who);
  }
});

test('a page that describes no recipe, read from its text: said to the reader, one at a time, in bulk and compared', async () => {
  const text = more => `<html lang="fr"><head><meta property="og:site_name" content="Le Journal"></head><body><h1>Un article d’hiver</h1>
    <h2>Galettes inventées</h2><p>Préparation : 20 minutes<br>Rendement : 12 galettes</p>
    <h3>Ingrédients pour la pâte</h3><ul><li>250 ml de farine</li><li>1 œuf</li></ul>
    <h3>Préparation</h3><ul><li>1. Mélanger la farine et l’œuf.</li><li>2. Cuire au four.</li></ul>${more}</body></html>`;
  const pages = {
    '/article': text(''),
    '/deux': text('<h2>Soupe</h2><h3>Ingrédients</h3><ul><li>1 oignon</li><li>1 litre d’eau</li></ul>'),
    '/mene': text(
      '<a href="/mene">Ici</a><a href="/recettes/soupe-aux-pois">Soupe aux pois</a><a href="/recettes/tarte-aux-noix">Tarte aux noix</a>',
    ),
    '/propos': '<html lang="fr"><h2>Ingrédients</h2><p>On en parle, sans recette.</p></html>',
  };
  const site = createServer((req, res) => {
    const html = pages[req.url];
    res.writeHead(html ? 200 : 404, { 'content-type': 'text/html' }).end(html ?? '');
  });
  await new Promise(r => site.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${site.address().port}`,
    made = [];
  try {
    const r = await ok('POST', '/import', { url: at + '/article' }, SAM);
    assert.deepEqual([r.title, r.prep, r.servings, r.sourceUrl], ['Galettes inventées', 20, 12, at + '/article']);
    assert.deepEqual(r.ingredients, ['Pâte :', '250 ml de farine', '1 œuf']);
    assert.deepEqual(r.steps, ['Mélanger la farine et l’œuf.', 'Cuire au four.']);
    assert.deepEqual([r.fromText, r.several], [true, undefined]);
    assert.equal((await ok('POST', '/import', { url: at + '/deux' }, SAM)).several, true);
    assert.equal((await api('POST', '/import', { url: at + '/propos' }, SAM)).body.code, 'import.noRecipe');

    // In bulk: the page is the recipe offered, marked before and after.
    const found = await ok('POST', '/import/links', { url: at + '/deux' }, SAM);
    assert.equal(found.article, false);
    assert.deepEqual(found.links, [{ url: at + '/deux', title: 'Galettes inventées', existing: null, fromText: true, several: true }]);
    // It leads to other recipes: the form says how many, a bulk import lists them after it.
    assert.equal(r.leads, undefined);
    assert.equal((await ok('POST', '/import', { url: at + '/mene' }, SAM)).leads, 2);
    assert.deepEqual((await ok('POST', '/import/links', { url: at + '/mene' }, SAM)).links, [
      { url: at + '/mene', title: 'Galettes inventées', existing: null, fromText: true },
      { url: at + '/recettes/soupe-aux-pois', title: 'Soupe aux pois', existing: null },
      { url: at + '/recettes/tarte-aux-noix', title: 'Tarte aux noix', existing: null },
    ]);
    const one = await ok('POST', '/import/one', { url: at + '/article' }, SAM);
    made.push(one.id);
    assert.deepEqual([one.title, one.existing, one.fromText], ['Galettes inventées', false, true]);

    const source = await ok('POST', `/recipes/${one.id}/source`, {}, SAM);
    assert.deepEqual([source.fromText, source.prep, source.steps.length], [true, 20, 2]);
  } finally {
    site.close();
    for (const id of made) await api('DELETE', '/recipes/' + id, null, SAM);
  }
});

test('a web import never starts a category: it keeps the site’s ones that name a category in one’s reach', async () => {
  const page = (name, recipeCategory, recipeCuisine) =>
    `<html><head><script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'Recipe',
      name,
      recipeIngredient: ['1 cup flour'],
      recipeInstructions: 'Bake.',
      inLanguage: 'en',
      recipeCategory,
      recipeCuisine,
    })}</script></head><body></body></html>`;
  const site = createServer((req, res) => {
    res
      .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      .end(
        page(
          'Bites ' + req.url,
          ['Super Bowl', 'Side Dish', 'snack', 'Dessert', 'BREAKFAST', 'cocktail party', 'Cachette de Jules'],
          'Italian',
        ),
      );
  });
  await new Promise(r => site.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${site.address().port}`,
    made = [];
  const single = async who => (await ok('POST', '/import', { url: at + '/single' }, who)).tags;
  const bulk = async (path, who) => {
    const { id } = await ok('POST', '/import/one', { url: at + path }, who);
    made.push([id, who]);
    return (await read(id, who)).tags;
  };
  try {
    wrangler(
      'd1',
      'execute',
      'DB',
      '--command',
      `INSERT INTO tag_labels (tag, lang, label, origin, model, updated) VALUES
      ('accompagnements','en','side dishes','human',NULL,${C}), ('collations','en','snacks','human',NULL,${C}), ('déjeuners','en','breakfasts','human',NULL,${C})`,
    );
    // Jules's private tag is his only, even where the site names it.
    const mine = await ok('POST', '/recipes', { title: 'À moi', lang: 'fr', tags: 'cachette de jules' }, JULES);
    made.push([mine.id, JULES]);
    // No category yet: none.
    assert.deepEqual(await single(SAM), []);
    assert.deepEqual(await bulk('/first', SAM), []);
    const own = await ok(
      'POST',
      '/recipes',
      { title: 'Mes catégories', lang: 'fr', tags: 'accompagnements, collations, desserts, déjeuners, cocktails' },
      SAM,
    );
    made.push([own.id, SAM]);
    const before = Object.keys((await ok('GET', '/tags', null, SAM)).tags).sort();
    const kept = ['accompagnements', 'collations', 'desserts', 'déjeuners'];
    assert.deepEqual(await single(SAM), kept, 'the editor gets existing categories only');
    assert.deepEqual(await bulk('/second', SAM), kept, 'a bulk import saves existing categories only');
    assert.deepEqual(Object.keys((await ok('GET', '/tags', null, SAM)).tags).sort(), before, 'no new category');
    assert.ok((await single(JULES)).includes('cachette de jules'), 'his own is used for him');
    // Shared with one: a category one sees too.
    assert.ok(!(await single(FANNY)).includes('cachette de jules'));
    await ok('PUT', '/recipes/' + mine.id, { title: 'À moi', lang: 'fr', tags: 'cachette de jules', readers: [group('PG')] }, JULES);
    assert.ok((await single(FANNY)).includes('cachette de jules'));
  } finally {
    site.close();
    for (const [id, who] of made) await api('DELETE', '/recipes/' + id, null, who);
  }
});

test('a web import adds the existing categories its title and ingredients call for, never « vegetarian »', async () => {
  const pages = {
    '/poulet': {
      name: 'Poulet du mardi',
      recipeIngredient: ['1 kg de poulet', '1 tasse de bouillon de boeuf', '8 tranches de bacon'],
      recipeCategory: 'Dessert',
    },
    '/lentilles': { name: 'Mijoté de lentilles', recipeIngredient: ['2 tasses de lentilles', '1 oignon', '1 l de bouillon de légumes'] },
  };
  const site = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(
      `<html><head><script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'Recipe',
        recipeInstructions: 'Cuire.',
        inLanguage: 'fr',
        ...pages[req.url],
      })}</script></head><body></body></html>`,
    );
  });
  await new Promise(r => site.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${site.address().port}`,
    made = [];
  try {
    const { id } = await ok(
      'POST',
      '/recipes',
      { title: 'Mes catégories', lang: 'fr', tags: 'desserts, volaille du jour, boeuf, porc, végétariens' },
      SAM,
    );
    made.push(id);
    wrangler(
      'd1',
      'execute',
      'DB',
      '--command',
      `INSERT OR REPLACE INTO tag_labels (tag, lang, label, origin, model, updated) VALUES ('volaille du jour','en','chicken','human',NULL,${C})`,
    );
    const single = async path => (await ok('POST', '/import', { url: at + path }, SAM)).tags;
    assert.deepEqual(await single('/poulet'), ['desserts', 'volaille du jour'], 'the site’s first, then the rules’, found by its label');
    assert.deepEqual(await single('/lentilles'), []);
    const one = await ok('POST', '/import/one', { url: at + '/poulet' }, SAM);
    made.push(one.id);
    assert.deepEqual((await read(one.id, SAM)).tags, ['desserts', 'volaille du jour'], 'in bulk too');
    // The editor's suggestions find a category by its French and English names; a visitor needs none.
    assert.deepEqual((await ok('GET', '/tags', null, SAM)).names['volaille du jour'], ['chicken']);
    assert.deepEqual((await ok('GET', '/tags')).names, {});
  } finally {
    site.close();
    for (const id of made) await api('DELETE', '/recipes/' + id, null, SAM);
  }
});

test('an imported recipe remembers its origin: importing it again finds it instead of doubling it', async () => {
  const body = { title: 'Pouding chômeur', ingredients: ['1 tasse de sirop'], origin: 'recipekeeper:aaaa-1111' };
  const first = await ok('POST', '/recipes', body, JULES);
  assert.ok(!first.existing);
  // Untouched since: it takes the contents of the new import (not its sharing), and says so only when they differ.
  const again = await ok(
    'POST',
    '/recipes',
    { ...body, ingredients: ['1 tasse de sirop', '', 'ou', '1 tasse de fruits'], public: true },
    JULES,
  );
  assert.deepEqual(again, { id: first.id, existing: true, refreshed: true });
  const fresh = await ok('GET', `/recipes/${first.id}`, null, JULES);
  assert.deepEqual(fresh.ingredients, [{ q: 1, u: 'cup', t: 'sirop' }, '', 'ou', { q: 1, u: 'cup', t: 'fruits' }]);
  assert.equal(fresh.public, false);
  assert.deepEqual(await ok('POST', '/recipes', { ...body, ingredients: fresh.ingredients }, JULES), {
    id: first.id,
    existing: true,
    refreshed: false,
  });
  // Edited here: left as it was.
  await ok('PUT', `/recipes/${first.id}`, { ...fresh, title: 'Pouding chômeur de Jules' }, JULES);
  assert.deepEqual(await ok('POST', '/recipes', { ...body, title: 'Autre titre' }, JULES), { id: first.id, existing: true });
  assert.equal((await ok('GET', `/recipes/${first.id}`, null, JULES)).title, 'Pouding chômeur de Jules', 'left as it was');
  // Another account importing the same export gets its own copy; an origin that does not look like one is ignored.
  const other = await ok('POST', '/recipes', body, FANNY);
  assert.notEqual(other.id, first.id);
  const odd = await ok('POST', '/recipes', { ...body, origin: 'not an origin' }, JULES);
  assert.ok(!odd.existing);
  assert.notEqual(odd.id, first.id);
  // A variant of an imported recipe is not an import: copying it twice makes two copies.
  const v1 = await ok('POST', `/recipes/${first.id}/copy`, null, JULES),
    v2 = await ok('POST', `/recipes/${first.id}/copy`, null, JULES);
  assert.notEqual(v1.id, v2.id);
});

// ---------- shared accounts, served by Popote ----------

/** A POST for another host name (fetch may not set Host): as if on popote.descaps.ca. Returns a fetch-like Response. */
function hostPost(path, headers, body) {
  return new Promise((done, failed) => {
    const req = request(BASE + '/api' + path, { method: 'POST', headers }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const h = new Headers();
        for (const [k, v] of Object.entries(res.headers)) for (const x of [].concat(v)) h.append(k, x);
        done(new Response(Buffer.concat(chunks), { status: res.statusCode, headers: h }));
      });
    });
    req.on('error', failed);
    req.end(body);
  });
}
/** A request that also returns the session token it sets (Set-Cookie), '' when it signs out, undefined when none.
 *  `host`: the address the request is for (the session cookie is for the whole domain on descaps.ca). */
async function signIn(path, body, who, host) {
  const headers = { 'content-type': 'application/json', 'accept-language': 'fr', ...(host ? { host } : {}) };
  if (who) headers.cookie = `pl_session=${who}`;
  const r = host
    ? await hostPost(path, headers, JSON.stringify(body))
    : await fetch(BASE + '/api' + path, { method: 'POST', headers, body: JSON.stringify(body) });
  const cookies = r.headers.getSetCookie().filter(c => c.startsWith('pl_session='));
  // On descaps.ca, signing in sets the domain's cookie and removes the host's: the token is the one with a value.
  const cookie = cookies.find(c => !c.startsWith('pl_session=;')) ?? cookies[0];
  return {
    status: r.status,
    cookies,
    body: await r.json().catch(() => null),
    token: cookie === undefined ? undefined : decodeURIComponent(cookie.split(';')[0].slice('pl_session='.length)),
  };
}
/** Signs up a new address by its emailed code (shown locally as devCode); returns the session token. */
async function signUp(email, password) {
  const start = await ok('POST', '/auth/start', { email });
  assert.equal(start.method, 'code');
  assert.equal(start.known, false);
  assert.match(start.devCode, /^\d{6}$/, 'locally, without a mail key, the code is returned');
  const r = await signIn('/auth/code', { email, code: start.devCode, ...(password ? { password } : {}) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body, { ok: true, created: true });
  assert.ok(r.token, 'a session cookie is set');
  return r.token;
}

test('someone who never used Potluck signs up in Popote by code, and uses it', async () => {
  const start = await ok('POST', '/auth/start', { email: '  Nouveau@Exemple.test ' });
  assert.equal(start.method, 'code');
  assert.equal(start.known, false);
  const wrong = await api('POST', '/auth/code', { email: 'nouveau@exemple.test', code: start.devCode === '000000' ? '111111' : '000000' });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.code, 'account.wrongCode');
  assert.equal(wrong.body.error, 'Code incorrect', 'a refusal of the accounts code, in the request’s language');
  const r = await signIn('/auth/code', { email: 'nouveau@exemple.test', code: start.devCode });
  assert.deepEqual(r.body, { ok: true, created: true });
  const s = await ok('GET', '/session', null, r.token);
  assert.equal(s.email, 'nouveau@exemple.test');
  assert.equal(s.name, 'nouveau');
  assert.equal(s.password, false);
  assert.deepEqual(s.groups, [], 'signing up makes nobody a member of a group');
  const id = (await ok('POST', '/recipes', { title: 'Galettes' }, r.token)).id;
  assert.deepEqual(
    (await list(r.token, 'filter=mine')).map(x => x.id),
    [id],
  );
  assert.deepEqual(
    (await list(r.token)).map(x => x.id),
    [id],
    'nothing shared with a new account',
  );
  // Choosing a password later: from then on no code is offered, and this session stays.
  assert.equal((await api('POST', '/account/password', { password: 'court' }, r.token)).body.code, 'account.passwordTooShort');
  assert.equal(
    (await ok('POST', '/account/password', { password: 'une soupe aux pois' }, r.token)).password,
    true,
    'the answer is the page’s view',
  );
  assert.deepEqual(await ok('POST', '/auth/start', { email: 'nouveau@exemple.test' }), { method: 'password' });
  assert.equal((await ok('GET', '/session', null, r.token)).password, true);
  assert.equal(
    (await api('POST', '/account/password', { current: 'mauvais', password: 'autre chose encore' }, r.token)).body.code,
    'account.wrongPassword',
  );
  // Signing out forgets the session and removes the cookie.
  const out = await signIn('/auth/signout', {}, r.token);
  assert.equal(out.token, '');
  assert.equal((await ok('GET', '/session', null, r.token)).email, null);
});

test('a password chosen at sign-up: signing in with it, never with a code', async () => {
  await signUp('mdp@exemple.test', 'tarte aux bleuets');
  assert.deepEqual(await ok('POST', '/auth/start', { email: 'mdp@exemple.test' }), { method: 'password' }, 'no code is sent any more');
  assert.equal((await api('POST', '/auth/code', { email: 'mdp@exemple.test', code: '123456' })).body.code, 'account.usePassword');
  const bad = await signIn('/auth/password', { email: 'mdp@exemple.test', password: 'tarte aux fraises' });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.code, 'account.wrongPassword');
  assert.equal(bad.token, undefined);
  const good = await signIn('/auth/password', { email: 'MDP@exemple.test', password: 'tarte aux bleuets' });
  assert.equal(good.status, 200);
  assert.equal((await ok('GET', '/session', null, good.token)).email, 'mdp@exemple.test');
  assert.equal(
    (await api('POST', '/auth/password', { email: 'jules@exemple.test', password: 'nimporte quoi' })).body.code,
    'account.useCode',
  );
});

test('a forgotten password: a reset code and a new password, which never signs in', async () => {
  const old = (await signIn('/auth/password', { email: 'mdp@exemple.test', password: 'tarte aux bleuets' })).token;
  const sent = await ok('POST', '/auth/reset', { email: 'mdp@exemple.test' });
  assert.match(sent.devCode, /^\d{6}$/);
  assert.deepEqual(
    await ok('POST', '/auth/reset', { email: 'personne@exemple.test' }),
    { ok: true },
    'the same answer for an unknown address',
  );
  const r = await signIn('/auth/reset/finish', { email: 'mdp@exemple.test', code: sent.devCode, password: 'pouding chômeur' });
  assert.equal(r.status, 200);
  assert.equal(r.token, undefined, 'nobody is signed in');
  assert.equal((await ok('GET', '/session', null, old)).email, null, 'the account’s sessions ended');
  assert.equal(
    (await api('POST', '/auth/password', { email: 'mdp@exemple.test', password: 'tarte aux bleuets' })).body.code,
    'account.wrongPassword',
  );
  assert.ok((await signIn('/auth/password', { email: 'mdp@exemple.test', password: 'pouding chômeur' })).token);
});

test('another address: it counts once confirmed by its code; then its group’s recipes are shared with the account', async () => {
  const token = await signUp('camille.perso@exemple.test');
  const shared = (await ok('POST', '/recipes', { title: 'Cipaille', readers: [group('PG')] }, JULES)).id;
  // Camille is a member of the Tremblays by camille@exemple.test: not this account's address yet.
  assert.deepEqual((await ok('GET', '/session', null, token)).groups, []);
  const sent = await ok('POST', '/account/emails', { email: 'camille@exemple.test' }, token);
  assert.equal((await api('POST', '/account/emails', { email: 'jules@exemple.test' }, token)).body.code, 'account.emailTaken');
  assert.match(sent.devCode, /^\d{6}$/, 'locally, the code comes back with the view');
  assert.deepEqual(sent.pending, ['camille@exemple.test']);
  let view = await ok('GET', '/account', null, token);
  assert.deepEqual(view.emails, [{ email: 'camille.perso@exemple.test', primary: true }]);
  assert.deepEqual(view.pending, ['camille@exemple.test']);
  assert.equal(view.password, false);
  assert.equal(view.needsEmail, false);
  assert.equal(view.app, 'popote');
  assert.equal(view.passwordMin, 12);
  assert.deepEqual(view.images, []);
  assert.ok(!(await list(token)).some(r => r.id === shared), 'an address waiting for its code does not count');
  assert.equal((await api('GET', '/recipes/' + shared, null, token)).status, 404);
  assert.equal(
    (
      await api(
        'POST',
        '/account/emails/confirm',
        { email: 'camille@exemple.test', code: '000000' === sent.devCode ? '111111' : '000000' },
        token,
      )
    ).body.code,
    'account.wrongCode',
  );
  await ok('POST', '/account/emails/confirm', { email: 'camille@exemple.test', code: sent.devCode }, token);
  view = await ok('GET', '/account', null, token);
  assert.deepEqual(view.emails, [
    { email: 'camille.perso@exemple.test', primary: true },
    { email: 'camille@exemple.test', primary: false },
  ]);
  assert.deepEqual(view.pending, []);
  const s = await ok('GET', '/session', null, token);
  assert.deepEqual(
    s.groups.map(g => g.id),
    ['PG'],
  );
  assert.equal(s.name, 'Camille', 'the name the family gave');
  assert.ok((await list(token)).some(r => r.id === shared));
  assert.equal((await ok('GET', '/recipes/' + shared, null, token)).title, 'Cipaille');
  // The primary address stays; another one may be made primary, then the first one removed.
  assert.equal(
    (await api('POST', '/account/emails/remove', { email: 'camille.perso@exemple.test' }, token)).body.code,
    'account.primaryStays',
  );
  await ok('POST', '/account/emails/primary', { email: 'camille@exemple.test' }, token);
  await ok('POST', '/account/emails/remove', { email: 'camille.perso@exemple.test' }, token);
  assert.deepEqual((await ok('GET', '/account', null, token)).emails, [{ email: 'camille@exemple.test', primary: true }]);
  assert.equal((await ok('GET', '/session', null, token)).email, 'camille@exemple.test');
  // Signing in by code with the remaining address finds the same account.
  const again = await ok('POST', '/auth/start', { email: 'camille@exemple.test' });
  assert.equal(again.known, true);
  assert.deepEqual((await signIn('/auth/code', { email: 'camille@exemple.test', code: again.devCode })).body, { ok: true, created: false });
});

test('membership: only through a confirmed address of an active member (or an old link, for an account with no address)', async () => {
  const leo = await ok('GET', '/session', null, 't-leo');
  assert.deepEqual(
    leo.groups.map(g => g.id),
    ['PG'],
    'an old personal link still counts while the account has no address',
  );
  assert.equal(leo.signedIn, true);
  assert.equal(leo.email, null);
  assert.equal(leo.needsEmail, true, 'it is asked to add one');
  assert.equal((await ok('GET', '/account', null, 't-leo')).needsEmail, true);
  const noe = await ok('GET', '/session', null, 't-noe');
  assert.deepEqual(noe.groups, [], 'a tie by account_id to a member with another email does not count');
  assert.equal(noe.needsEmail, false);
  const nobody = await api('GET', '/account');
  assert.equal(nobody.status, 401);
  assert.equal(nobody.body.code, 'account.signInRequired');
  assert.equal((await api('POST', '/account/password', { password: 'abcdefghijkl' })).status, 401);
  assert.equal((await api('POST', '/account/nothing', {}, JULES)).status, 404, 'not one of the page’s routes');
  assert.equal((await api('POST', '/auth/nothing', {})).status, 404, 'not one of the sign-in routes');
  assert.equal((await api('GET', '/auth/start')).status, 404, 'signing in is POST only');
});

/** A tiny image the server accepts: the bytes of a WebP (RIFF…WEBP), as the page sends it (a data: URL). */
const WEBP =
  'data:image/webp;base64,' +
  Buffer.concat([Buffer.from('RIFF'), Buffer.from([30, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(18, 1)]).toString('base64');

test('categories in several languages: named in English, shown by label, a label typed back is the tag, found by label', async () => {
  // A French recipe's new tags get their English names after a drain (the fake model: « [en] … »).
  const id = (
    await ok(
      'POST',
      '/recipes',
      { title: 'Galettes à la mélasse', lang: 'fr', tags: 'Biscuits de Noël, collations du midi', public: true },
      JULES,
    )
  ).id;
  const priv = (await ok('POST', '/recipes', { title: 'Secret', lang: 'fr', tags: 'recette secrète' }, JULES)).id;
  const en = await until(async () => {
    await ok('GET', '/home', null, JULES);
    const t = await ok('GET', '/tags', null, JULES, EN);
    return t.labels['biscuits de noël'] && t.labels['recette secrète'] && t;
  }, 'the English names');
  assert.equal(en.lang, 'en');
  assert.equal(en.labels['biscuits de noël'], '[en] biscuits de noël');
  assert.equal((await ok('GET', '/tags', null, JULES)).labels['biscuits de noël'], undefined, 'a French tag needs no French name');
  // The editor offers the categories of one's own recipes and of those shared with one, with their counts.
  assert.equal(en.tags['recette secrète'], 1);
  assert.equal(en.tags['biscuits de noël'], 1);
  const fanny = await ok('GET', '/tags', null, FANNY);
  assert.equal(fanny.tags['recette secrète'], undefined, "not another's private recipe's category");
  assert.equal(fanny.tags['biscuits de noël'], undefined, 'nor that of a public recipe not shared with her');
  // A visitor sees only the public recipes' categories.
  const visitor = await ok('GET', '/tags', null, null, EN);
  assert.equal(visitor.labels['biscuits de noël'], '[en] biscuits de noël');
  assert.equal(visitor.labels['recette secrète'], undefined);
  assert.equal(visitor.tags['biscuits de noël'], 1);
  assert.equal(visitor.tags['recette secrète'], undefined);
  // An English reader edits it: the labels shown come back as the tags; a new one is kept as typed.
  const r = await read(id, JULES, EN);
  await ok(
    'PUT',
    '/recipes/' + id,
    { title: r.title, lang: 'fr', tags: '[en] Biscuits de Noël, collations du midi, Molasses', public: true },
    JULES,
    EN,
  );
  assert.deepEqual((await read(id, JULES)).tags, ['biscuits de noël', 'collations du midi', 'molasses']);
  // Searching by a label finds it.
  const found = await ok('GET', '/explore?q=' + encodeURIComponent('[en] biscuits'), null, null, EN);
  assert.ok(found.recipes.some(x => x.id === id));
  await ok('DELETE', '/recipes/' + priv, null, JULES);
});

test('« Manage the group »: the session says which groups one manages; any active member reads it, only managers change it', async () => {
  const j = await ok('GET', '/session', null, JULES);
  assert.deepEqual(
    j.groups.map(g => [g.id, g.admin]),
    [
      ['AUTRE', true],
      ['PG', true],
    ],
    'Jules manages both his groups',
  );
  const f = await ok('GET', '/session', null, FANNY);
  assert.deepEqual(
    f.groups.map(g => [g.id, g.admin]),
    [['PG', false]],
    'Fanny is a member, not a manager',
  );
  const M = '/groups/PG/manage';
  // Nobody signed in, a stranger (Sam left the group), a group one is not in: refused.
  assert.equal((await api('GET', M)).status, 401);
  const stranger = await api('GET', M, null, SAM);
  assert.equal(stranger.status, 403);
  assert.equal(stranger.body.code, 'group.notMember');
  assert.equal(typeof stranger.body.error, 'string', 'answered like Popote’s other refusals: { error, code }');
  assert.equal((await api('POST', M + '/name', { name: 'Volé' }, SAM)).status, 403);
  assert.equal((await api('GET', '/groups/AUTRE/manage', null, FANNY)).status, 403);
  // A member reads the view, but changes nothing.
  const seen = await ok('GET', M, null, FANNY);
  assert.equal(seen.name, 'Famille Tremblay');
  assert.equal(seen.admin, false);
  assert.ok(
    seen.members.every(m => m.email === undefined || m.email === null),
    'a member sees no addresses',
  );
  for (const [path, body] of [
    ['/name', { name: 'Volé' }],
    ['/members', { name: 'Intrus' }],
    ['/members/m-lea', { name: 'X' }],
    ['/members/m-lea/remove', {}],
    ['/families', { families: [] }],
  ]) {
    const r = await api('POST', M + path, body, FANNY);
    assert.equal(r.status, 403, path);
    assert.equal(r.body.code, 'group.adminOnly', path);
  }
  // The manager renames the group, adds a member and removes them; then puts the name back.
  await ok('POST', M + '/name', { name: 'Les Tremblay' }, JULES);
  assert.deepEqual(
    (await ok('GET', '/session', null, FANNY)).groups.map(g => g.name),
    ['Les Tremblay'],
  );
  const added = await ok('POST', M + '/members', { name: 'Gabriel' }, JULES);
  assert.ok(added.added);
  assert.ok(added.members.some(m => m.id === added.added && m.name === 'Gabriel'));
  const gone = await ok('POST', M + '/members/' + added.added + '/remove', {}, JULES);
  assert.ok(!gone.members.some(m => m.id === added.added && m.active));
  await ok('POST', M + '/name', { name: 'Famille Tremblay' }, JULES);
  // Not its routes: 404.
  assert.equal((await api('GET', M + '/nope', null, JULES)).status, 404);
});

test('« My account »’s images: added, shown in the session (Popote’s top bar), served without a session', async () => {
  const token = await signUp('photo@exemple.test');
  assert.equal((await ok('GET', '/session', null, token)).image, null, 'no image yet');
  const view = await ok('POST', '/account/images', { data: WEBP }, token);
  assert.equal(view.images.length, 1);
  const [im] = view.images;
  assert.equal(view.default, im.id, 'the first image is the default');
  assert.equal(view.used, im.id);
  assert.equal(im.url, '/api/account/images/' + encodeURIComponent(im.id));
  assert.equal((await ok('GET', '/session', null, token)).image, im.url, 'the session gives the image Popote shows');
  const r = await fetch(BASE + im.url);
  assert.equal(r.status, 200, 'an image needs no session');
  assert.equal(r.headers.get('content-type'), 'image/webp');
  assert.match(r.headers.get('cache-control'), /immutable/);
  assert.equal((await fetch(BASE + '/api/account/images/nope')).status, 404);
  assert.equal((await api('POST', '/account/images', { data: 'data:image/png;base64,AAAA' }, token)).body.code, 'account.imageType');
  // A second image, used here only: the session follows Popote's choice; removing it goes back to the default.
  const two = await ok('POST', '/account/images', { data: WEBP }, token);
  const other = two.images.find(x => x.id !== im.id);
  await ok('POST', '/account/images/here', { id: other.id }, token);
  assert.equal((await ok('GET', '/session', null, token)).image, other.url);
  await ok('POST', '/account/images/remove', { id: other.id }, token);
  assert.equal((await ok('GET', '/session', null, token)).image, im.url);
});

test('« Sign out of all my devices »: every session of the account ends', async () => {
  const token = await signUp('partout@exemple.test');
  const again = await ok('POST', '/auth/start', { email: 'partout@exemple.test' });
  const second = (await signIn('/auth/code', { email: 'partout@exemple.test', code: again.devCode })).token;
  const out = await signIn('/account/signout-everywhere', {}, token);
  assert.equal(out.status, 200);
  assert.equal(out.token, '', 'the cookie is removed');
  for (const t of [token, second]) assert.equal((await ok('GET', '/session', null, t)).signedIn, false);
});

test('signing out: the session row is gone and the cookie removed for descaps.ca and this host; another account then signs in', async () => {
  const first = await signIn('/auth/password', { email: 'mdp@exemple.test', password: 'pouding chômeur' }, null, 'popote.descaps.ca');
  assert.ok(first.token);
  assert.ok(
    first.cookies.some(c => /Domain=descaps\.ca/.test(c)),
    'on descaps.ca, the session cookie is for the whole domain',
  );
  const rows = () =>
    JSON.parse(
      wrangler(
        'd1',
        'execute',
        'PL',
        '--json',
        '--command',
        `SELECT count(*) n FROM sessions WHERE hash='${hash(first.token)}'`,
      ).toString(),
    )[0].results[0].n;
  assert.equal(rows(), 1);
  const out = await signIn('/auth/signout', {}, first.token, 'popote.descaps.ca');
  assert.equal(out.status, 200);
  assert.deepEqual(out.body, { ok: true });
  const domain = out.cookies.find(c => /Domain=descaps\.ca/.test(c)),
    host = out.cookies.find(c => !/Domain=/.test(c));
  assert.match(domain, /^pl_session=;.*Max-Age=0/, 'removed for the whole domain: every app of descaps.ca');
  assert.match(host, /^pl_session=;.*Max-Age=0/, 'and for this host');
  assert.equal(rows(), 0, 'the session row is deleted');
  assert.equal((await ok('GET', '/session', null, first.token)).signedIn, false);
  // Signing out with no session still answers ok and removes the cookie.
  assert.equal((await signIn('/auth/signout', {})).token, '');
  // Another account signs in on the same browser.
  const start = await ok('POST', '/auth/start', { email: 'nouveau@exemple.test' });
  assert.deepEqual(start, { method: 'password' });
  const other = await signIn(
    '/auth/password',
    { email: 'nouveau@exemple.test', password: 'une soupe aux pois' },
    null,
    'popote.descaps.ca',
  );
  assert.equal(other.status, 200);
  assert.equal((await ok('GET', '/session', null, other.token)).email, 'nouveau@exemple.test');
});

test('several recipes at once: public, private, shared, categories; each one checked, refusals reported', async () => {
  const mk = (body, who = JULES) => ok('POST', '/recipes', body, who).then(r => r.id);
  const a = await mk({ title: 'Lot A', tags: 'lot' });
  const b = await mk({ title: 'Lot B', sourceUrl: 'https://exemple.test/b' });
  const fan = await mk({ title: 'Lot de Fanny', readers: [group('PG')], editors: [person('m-jules')] }, FANNY);
  const sam = await mk({ title: 'Lot de Sam' }, SAM);
  const bulk = (body, who = JULES) => ok('POST', '/recipes/bulk', body, who);
  assert.equal((await api('POST', '/recipes/bulk', { ids: [a], action: 'public' })).status, 401);
  for (const body of [
    { ids: [], action: 'public' },
    { ids: [a], action: 'delete' },
    { ids: a, action: 'public' },
    { ids: [a, 3], action: 'public' },
    { ids: Array.from({ length: 101 }, (_, i) => 'x' + i), action: 'public' },
  ]) {
    const r = await api('POST', '/recipes/bulk', body, JULES);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.body.code, 'bulk.bad');
  }
  // The list says which ones Jules may change (his, and Fanny's as her editor) and which come from the web.
  const shown = await list(JULES, 'sort=recent&limit=20');
  assert.deepEqual(
    [a, b, fan].map(id => shown.find(r => r.id === id)).map(r => [r.canEdit, r.web]),
    [
      [true, false],
      [true, true],
      [true, false],
    ],
  );
  assert.equal((await list(LEA, 'q=lot')).find(r => r.id === fan).canEdit, false, 'a reader');

  // Public: only his own; Fanny's is hers to publish; Sam's he cannot even see.
  const pub = await bulk({ ids: [a, b, fan, sam], action: 'public' });
  assert.deepEqual(pub.done, [a, b]);
  assert.deepEqual(
    pub.failed.map(f => [f.id, f.code]),
    [
      [fan, 'recipe.ownerOnly'],
      [sam, 'recipe.notFound'],
    ],
  );
  assert.match(pub.failed[0].error, /\S/, 'with the reason, in the request’s language');
  assert.equal((await ok('GET', '/recipes/' + b)).public, true, 'read by anyone');
  assert.equal((await ok('GET', '/recipes/' + fan, null, FANNY)).public, false);
  // Private again: its content and date are not touched.
  const before = (await ok('GET', '/recipes/' + a, null, JULES)).updated;
  assert.deepEqual((await bulk({ ids: [a, b], action: 'private' })).done, [a, b]);
  assert.equal((await api('GET', '/recipes/' + a)).status, 404);
  assert.equal((await ok('GET', '/recipes/' + a, null, JULES)).updated, before);

  // Shared with more: added to whom each one is already shared with.
  await ok('PUT', `/recipes/${b}/sharing`, { readers: [person('m-fan')] }, JULES);
  const sh = await bulk({ ids: [a, b, fan], action: 'share', readers: [family('f-gagnon')] });
  assert.deepEqual([sh.done, sh.failed.map(f => f.code)], [[a, b], ['recipe.ownerOnly']]);
  assert.deepEqual(
    (await ok('GET', '/recipes/' + b, null, JULES)).readers.map(s => s.id),
    ['f-gagnon', 'm-fan'],
  );
  assert.equal((await ok('GET', '/recipes/' + a, null, LEA)).title, 'Lot A', 'Léa is in Les Gagnon');
  assert.equal((await api('POST', '/recipes/bulk', { ids: [a], action: 'share', readers: [] }, JULES)).body.code, 'recipe.badShare');
  assert.equal(
    (await api('POST', '/recipes/bulk', { ids: [fan], action: 'share', readers: [group('AUTRE')] }, FANNY)).body.code,
    'recipe.badGroup',
    'only one’s own groups',
  );

  // Categories: by whoever may edit each one; a label is the tag it names, one already there is not doubled.
  const tg = await bulk({ ids: [a, b, fan], action: 'tag', tags: ['Lot', 'Brunch'] });
  assert.deepEqual([tg.done, tg.failed], [[a, b, fan], []]);
  for (const id of [a, b, fan]) assert.deepEqual((await ok('GET', '/recipes/' + id, null, JULES)).tags, ['lot', 'brunch']);
  assert.ok(
    (await list(JULES, 'tag=brunch')).some(r => r.id === fan),
    'in the category’s list',
  );
  assert.equal((await ok('POST', '/recipes/bulk', { ids: [fan], action: 'tag', tags: ['x'] }, LEA)).failed[0].code, 'recipe.cannotEdit');
  assert.equal((await api('POST', '/recipes/bulk', { ids: [a], action: 'tag', tags: [' '] }, JULES)).status, 400);
  const full = await mk({ title: 'Pleine', tags: Array.from({ length: 12 }, (_, i) => 't' + i).join(',') });
  assert.equal((await bulk({ ids: [full], action: 'tag', tags: ['nouveau'] })).failed[0].code, 'bulk.tooManyTags');
  assert.deepEqual((await bulk({ ids: [full], action: 'tag', tags: ['t3'] })).done, [full], 'already there');

  for (const [id, who] of [
    [a, JULES],
    [b, JULES],
    [full, JULES],
    [fan, FANNY],
    [sam, SAM],
  ])
    await ok('DELETE', '/recipes/' + id, null, who);
});

test('« Review categories »: the recipes one may edit; dismissed for good; all the sure ones; a category removed', async () => {
  const mk = (body, who = SAM) => ok('POST', '/recipes', { lang: 'fr', ...body }, who).then(r => r.id);
  const bulk = (body, who = SAM) => ok('POST', '/recipes/bulk', body, who);
  const review = async (who = SAM) => {
    const all = [];
    for (let cursor = ''; cursor !== null; ) {
      const v = await ok('GET', '/categories/review?cursor=' + cursor, null, who);
      all.push(...v.recipes);
      cursor = v.next;
    }
    return Object.fromEntries(all.map(r => [r.id, r]));
  };
  const tagsOf = async (id, who = SAM) => (await read(id, who)).tags;
  const chicken = ['1 kg de poulet', '1 oignon', '8 tranches de bacon'];
  assert.equal((await api('GET', '/categories/review')).status, 401);
  assert.equal((await api('POST', '/recipes/bulk', { ids: ['x'], action: 'sure' })).status, 401);

  const cats = await mk({ title: 'Mes catégories', tags: 'poulet, porc, végétariens, desserts, plats principaux' });
  const a = await mk({ title: 'Poulet du mardi', ingredients: chicken });
  const b = await mk({
    title: 'Mijoté de lentilles',
    ingredients: ['2 tasses de lentilles', '1 oignon', '1 l de bouillon de légumes'],
    tags: 'plats principaux',
  });
  const plain = await mk({ title: 'Riz', ingredients: ['1 tasse de riz'] });
  const full = await mk({ title: 'Poulet garni', ingredients: chicken, tags: 'a1, a2, a3, a4, a5' });
  const done = await mk({ title: 'Poulet rangé', ingredients: ['1 kg de poulet'], tags: 'poulet, plats principaux' });
  // Another's recipe, public: Sam reads it, and may not edit it.
  const jules = await mk({ title: 'Poulet de Jules', ingredients: chicken, public: true }, JULES);
  const v = await review();
  assert.deepEqual(v[a], { id: a, title: 'Poulet du mardi', tags: [], apply: ['poulet', 'plats principaux'], suggest: ['porc'] });
  assert.deepEqual([v[b].apply, v[b].suggest], [[], ['végétariens']]);
  assert.deepEqual(
    [v[plain].tags, v[plain].apply, v[plain].suggest],
    [[], [], []],
    'without any category, listed even with nothing to suggest',
  );
  assert.equal(v[done], undefined, 'nothing to review');
  assert.equal(v[jules], undefined, 'not his');

  // Dismissed: it comes back neither in the view nor in the editor, whoever may edit the recipe.
  assert.deepEqual(await bulk({ ids: [a], action: 'dismiss', tags: ['porc'] }), { done: [a], failed: [] });
  assert.deepEqual((await review())[a].suggest, []);
  assert.deepEqual((await read(a, SAM, undefined, 'original')).dismissed, ['porc']);
  assert.equal('dismissed' in (await read(jules, SAM, undefined, 'original')), false, 'not to a reader');
  assert.deepEqual(await tagsOf(a), [], 'its categories stay as they are');
  for (const action of ['dismiss', 'sure', 'untag']) {
    const r = await bulk({ ids: [jules, 'absente'], action, tags: ['poulet'] });
    assert.deepEqual([r.done, r.failed.map(f => f.code)], [[], ['recipe.cannotEdit', 'recipe.notFound']], action);
  }
  for (const action of ['dismiss', 'untag'])
    assert.equal((await api('POST', '/recipes/bulk', { ids: [a], action, tags: [] }, SAM)).body.code, 'bulk.bad');

  // All the sure ones: never « vegetarian » nor what is only suggested, 6 categories at most; the server works them out.
  assert.deepEqual((await bulk({ ids: [a, b, full, jules], action: 'sure', tags: ['desserts'] })).done, [a, b, full]);
  assert.deepEqual(await tagsOf(a), ['poulet', 'plats principaux']);
  assert.deepEqual(await tagsOf(b), ['plats principaux']);
  assert.deepEqual(await tagsOf(full), ['a1', 'a2', 'a3', 'a4', 'a5', 'poulet']);
  assert.deepEqual(await tagsOf(jules), []);
  assert.equal((await review())[a], undefined);
  // One by one.
  await bulk({ ids: [b], action: 'tag', tags: ['végétariens'] });
  assert.equal((await review())[b], undefined);

  // Removed: from those that have it, the others as they are; not offered again, but it may be chosen again by hand.
  assert.deepEqual((await bulk({ ids: [a, b, plain], action: 'untag', tags: ['poulet'] })).done, [a, b, plain]);
  assert.deepEqual(
    [await tagsOf(a), await tagsOf(b), await tagsOf(plain)],
    [['plats principaux'], ['plats principaux', 'végétariens'], []],
  );
  assert.equal((await review())[a], undefined);
  await bulk({ ids: [a], action: 'sure' });
  assert.deepEqual(await tagsOf(a), ['plats principaux'], '« all the sure ones » does not undo it');
  await bulk({ ids: [a], action: 'tag', tags: ['poulet'] });
  assert.deepEqual(await tagsOf(a), ['plats principaux', 'poulet']);
  // Taken off in the editor: the same.
  const whole = await read(done, SAM, undefined, 'original');
  await ok('PUT', '/recipes/' + done, { ...whole, tags: ['plats principaux'] }, SAM);
  assert.equal((await review())[done], undefined);
  assert.deepEqual((await read(done, SAM, undefined, 'original')).dismissed, ['poulet']);

  // Someone else's recipe one may edit is there too, not one only read.
  const shared = await mk({ title: 'Poulet partagé', ingredients: chicken, readers: [group('PG')], editors: [person('m-lea')] }, JULES);
  const catsLea = await mk({ title: 'Catégories de Léa', tags: 'poulet' }, LEA);
  assert.deepEqual((await review(LEA))[shared].apply, ['poulet']);
  assert.equal((await review(FANNY))[shared], undefined, 'a reader');
  assert.deepEqual((await bulk({ ids: [shared], action: 'sure' }, LEA)).done, [shared]);
  assert.equal((await bulk({ ids: [shared], action: 'untag', tags: ['poulet'] }, FANNY)).failed[0].code, 'recipe.cannotEdit');
  assert.deepEqual(await tagsOf(shared, JULES), ['poulet']);

  for (const id of [cats, a, b, plain, full, done]) await ok('DELETE', '/recipes/' + id, null, SAM);
  for (const id of [jules, shared]) await ok('DELETE', '/recipes/' + id, null, JULES);
  await ok('DELETE', '/recipes/' + catsLea, null, LEA);
});

test('changing only categories leaves a translation up to date', async () => {
  const id = (await ok('POST', '/recipes', { title: 'Poulet traduit', lang: 'fr', ingredients: ['1 kg de poulet'], tags: 'poulet' }, SAM))
    .id;
  const english = () =>
    until(async () => {
      const { version } = await read(id, SAM, EN, 'en');
      return version.lang === 'en' && version;
    }, 'the English version');
  assert.equal((await english()).stale, false);
  for (const body of [
    { action: 'untag', tags: ['poulet'] },
    { action: 'tag', tags: ['lot'] },
    { action: 'dismiss', tags: ['porc'] },
    { action: 'sure' },
  ]) {
    await ok('POST', '/recipes/bulk', { ids: [id], ...body }, SAM);
    const v = await english();
    assert.deepEqual([v.stale, v.review, v.pending], [false, false, []], body.action);
  }
  await ok('DELETE', '/recipes/' + id, null, SAM);
});

test("the cooking progress: on all the devices of an account, and nobody else's", async () => {
  const id = (await ok('POST', '/recipes', { title: 'Pain', lang: 'fr', ingredients: ['farine', 'sel'], steps: ['Cuire.'] }, SAM)).id;
  const path = `/recipes/${id}/progress`;
  const as = who => ({ 'popote-account': 'acc-' + who.slice(2) });
  const get = (since = 0, who = SAM, headers = as(who)) => api('GET', `${path}?since=${since}`, null, who, headers);
  const put = (since, progress, who = SAM, headers = as(who)) => api('PUT', path, { since, progress }, who, headers);
  const sql = q => JSON.parse(wrangler('d1', 'execute', 'DB', '--json', '--command', q))[0].results;
  const at = Date.now();
  const p = (marks, over = {}) => ({
    lang: 'fr',
    rev: '2026-12-01T10:00:00.000Z',
    size: [2, 1],
    ings: marks.map(n => [n, 'abc' + n, at, 1]),
    steps: [],
    servings: null,
    servingsAt: null,
    cleared: null,
    ...over,
  });
  assert.equal((await ok('GET', '/session', null, SAM)).account, 'acc-sam');
  assert.equal((await ok('GET', '/session')).account, null);

  assert.deepEqual([(await get()).body.version, 'progress' in (await get()).body], [0, false]);
  const first = (await put(0, { ...p([0]), title: 'Pain' })).body;
  assert.ok(first.version > 0 && !('progress' in first) && Math.abs(first.now - Date.now()) < 5000);
  assert.deepEqual((await get()).body.progress, p([0]), 'rebuilt: nothing else is kept');
  assert.ok(!('progress' in (await get(first.version)).body), 'nothing new');

  // Two devices from the same version: the second one gets the first one's, and nothing is lost.
  const second = (await put(first.version, p([0, 1]))).body;
  assert.ok(second.version > first.version);
  const late = (await put(first.version, p([], { servings: 4, servingsAt: at }))).body;
  assert.deepEqual([late.version, late.progress], [second.version, p([0, 1])]);
  assert.deepEqual((await put(0, p([1]))).body.progress, p([0, 1]), 'a device that knew of none');
  assert.deepEqual((await get()).body.progress, p([0, 1]));

  // How many times a recipe without servings is made: in the same row, no column of its own.
  const twice = p([0, 1], { factor: 2, servingsAt: at });
  assert.ok((await put(second.version, twice)).body.version);
  assert.deepEqual((await get()).body.progress, twice);
  const back = (await put((await get()).body.version, p([0, 1]))).body;

  // A date far in the future is brought back.
  const ahead = (await put(back.version, p([], { ings: [[0, 'abc0', at + 9e9, 1]] }))).body;
  assert.ok((await get()).body.progress.ings[0][2] <= ahead.now);

  // Not a progress.
  for (const bad of [undefined, 'x', p([], { size: [9999, 1] }), p([], { ings: [[0, 'Farine blanche', at, 1]] })])
    assert.equal((await put(ahead.version, bad)).status, 400);

  // Signed out, or no longer the account of the page.
  assert.equal((await get(0, null, as(SAM))).status, 401);
  assert.equal((await get(0, SAM, {})).status, 401);
  assert.equal((await put(0, p([0]), FANNY, as(SAM))).status, 401);
  // Who may not read the recipe; then who may, but sees their own only.
  assert.equal((await put(0, p([0]), FANNY)).status, 404);
  const v = await read(id, SAM);
  await ok('PUT', '/recipes/' + id, { ...v, public: true }, SAM);
  assert.equal((await get(0, FANNY)).body.version, 0);
  assert.equal((await put(0, p([1]), FANNY)).status, 200);
  assert.deepEqual((await get(0, FANNY)).body.progress, p([1]));
  assert.equal((await get()).body.version, ahead.version);
  // No longer shared: their progress is not read either.
  await ok('PUT', '/recipes/' + id, { ...v, public: false }, SAM);
  assert.equal((await get(0, FANNY)).status, 404);

  // Two days later: forgotten, and cleaned up when someone starts a recipe.
  sql(`UPDATE cooking_progress SET changed=changed-${48 * 3600_000 + 1000} WHERE recipe_id='${id}'`);
  assert.equal((await get()).body.version, 0);
  assert.ok(!('progress' in (await put(0, p([0]))).body), 'an expired one is not in the way');
  assert.deepEqual(
    sql('SELECT account FROM cooking_progress').map(r => r.account),
    ['acc-sam'],
  );
  assert.equal((await put(0, p([0], { ings: [[0, 'abc0', at - 49 * 3600_000, 1]] }))).body.version, 0, 'too old to be kept');

  await ok('DELETE', '/recipes/' + id, null, SAM);
  assert.deepEqual(sql('SELECT account FROM cooking_progress'), []);
  assert.equal((await put(0, p([0]))).status, 404);
});

test('passkeys: the app’s router lets their routes through, signing in without a session and adding only with one', async () => {
  // Passkeys work on localhost, not on an IP address.
  const post = (path, body = {}) =>
    fetch(BASE.replace('127.0.0.1', 'localhost') + '/api/' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const start = await post('auth/passkey-start');
  assert.equal(start.status, 200);
  const asked = await start.json();
  assert.deepEqual([asked.rpId, asked.allowCredentials, asked.userVerification], ['localhost', [], 'required']);
  assert.equal((await post('auth/passkey', { response: {} })).status, 400);
  assert.equal((await post('account/passkeys/options')).status, 401);
});
