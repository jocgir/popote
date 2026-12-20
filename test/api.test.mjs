// API tests: start the app with wrangler on throwaway local databases (Popote's migrations/, and Potluck's real
// schema from descaps-common for the accounts, sessions and groups), then use it the way the browser does.
// Run: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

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
  // Léa, Max and Zoé are in the Tremblay group too: Léa in its Gagnon family, Max and Zoé in no family (yet).
  const people = [['jules', 'jules'], ['fan', 'fan'], ['sam', 'sam'], ['lea', 'lea'], ['max', 'max'], ['zoe', 'zoe']];
  wrangler('d1', 'execute', 'PL', '--command', `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',${C},'acc-jules'), ('AUTRE','Bureau',${C},NULL);
    INSERT INTO accounts (id,email,created) VALUES ${people.map(([a, e]) => `('acc-${a}','${e}@exemple.test',${C})`).join(', ')};
    INSERT INTO sessions (hash,account_id,created,seen,agent) VALUES ${people.map(([a]) => `('${hash('t-' + a)}','acc-${a}',${C},${C},NULL)`).join(', ')};
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test','acc-jules',1,1,0,${C}), ('m-fan','PG','Fanny','fan@exemple.test',NULL,0,1,0,${C}),
      ('m-ailleurs','AUTRE','Jules','jules@exemple.test',NULL,1,1,0,${C}), ('m-parti','PG','Sam','sam@exemple.test',NULL,0,0,0,${C}),
      ('m-lea','PG','Léa','lea@exemple.test',NULL,0,1,0,${C}), ('m-max','PG','Max','max@exemple.test',NULL,0,1,0,${C}),
      ('m-zoe','PG','Zoé','zoe@exemple.test',NULL,0,1,0,${C}), ('m-bob','AUTRE','Bob',NULL,NULL,0,1,0,${C});
    INSERT INTO families (id,group_id,name,pos) VALUES ('f-gagnon','PG','Les Gagnon',1), ('f-roy','PG','Les Roy',2), ('f-bureau','AUTRE','Équipe',1);
    INSERT INTO member_families (member_id,family_id) VALUES ('m-lea','f-gagnon'), ('m-jules','f-roy'), ('m-bob','f-bureau');`);
  server = spawn('npx', ['wrangler', 'pages', 'dev', 'public', '--ip', '127.0.0.1', '--port', String(PORT), '--persist-to', DIR,
    '--show-interactive-dev-session=false'], { stdio: 'ignore', detached: true });
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(BASE + '/')).ok) return; } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('Test server did not start');
});
after(() => {
  try { process.kill(-server.pid); } catch {}
  rmSync(DIR, { recursive: true, force: true });
});

const JULES = 't-jules', FANNY = 't-fan', SAM = 't-sam', LEA = 't-lea', MAX = 't-max', ZOE = 't-zoe';
/** Changes Potluck's database while the app runs: someone joins or leaves a group or a family. */
const potluck = sql => wrangler('d1', 'execute', 'PL', '--command', sql);
/** One page of a list (GET /api/recipes), for someone, with a query string. */
const list = async (who, qs = '') => (await ok('GET', '/recipes' + (qs ? '?' + qs : ''), null, who)).recipes;
const group = id => ({ kind: 'group', id }), family = id => ({ kind: 'family', id }), person = id => ({ kind: 'member', id });
async function api(method, path, body, who, extra = {}) {
  const headers = { 'content-type': 'application/json', 'accept-language': 'fr', ...extra };
  if (who) headers.cookie = `pl_session=${who}`;
  const r = await fetch(BASE + '/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}
const ok = async (...args) => { const r = await api(...args); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const R = {};

test('the session: nobody, then a logged-in account with its groups and its name', async () => {
  const none = await ok('GET', '/session');
  assert.equal(none.email, null);
  assert.equal(none.enabled, true);
  assert.equal(none.login, 'https://potluck.descaps.ca');
  const j = await ok('GET', '/session', null, JULES);
  assert.equal(j.email, 'jules@exemple.test');
  assert.equal(j.name, 'Jules');
  assert.deepEqual(j.groups.map(g => g.id), ['AUTRE', 'PG']);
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
  R.tarte = (await ok('POST', '/recipes', { title: 'Tarte au sucre', servings: '8', prep: '20', cook: 45.4,
    ingredients: '1 abaisse\n\n  1 tasse de cassonade  \nGarniture :\n1/2 tasse de crème', steps: ['Mélanger.', 'Cuire.'], tags: 'Dessert, Noël, dessert',
    sourceUrl: 'javascript:alert(1)' }, JULES)).id;
  const v = await ok('GET', '/recipes/' + R.tarte, null, JULES);
  assert.equal(v.author, 'Jules');
  assert.equal(v.servings, 8);
  assert.equal(v.cook, 45);
  assert.equal(v.time, 65);
  assert.deepEqual(v.ingredients, [{ q: 1, t: 'abaisse' }, '', { q: 1, u: 'cup', t: 'cassonade' }, 'Garniture :', { q: 0.5, u: 'cup', t: 'crème' }]);
  assert.deepEqual(v.tags, ['dessert', 'noël']);
  assert.equal(v.sourceUrl, null);
  assert.equal(v.mine, true);
  assert.equal(v.public, false);
});

test('a private recipe: only its owner sees it', async () => {
  for (const who of [undefined, FANNY, SAM]) assert.equal((await api('GET', '/recipes/' + R.tarte, null, who)).status, 404);
  assert.deepEqual((await list(JULES, 'filter=mine')).map(r => r.title), ['Tarte au sucre']);
  assert.deepEqual(await list(FANNY), []);
  assert.equal((await api('GET', '/recipes')).status, 401);
});

test('shared with a group: its active members read it, only the owner changes it', async () => {
  const v = await ok('GET', '/recipes/' + R.tarte, null, JULES);
  await ok('PUT', '/recipes/' + R.tarte, { ...v, readers: [group('PG')] }, JULES);
  assert.deepEqual((await list(FANNY)).map(r => [r.title, r.author, r.shared, r.mine]), [['Tarte au sucre', 'Jules', true, false]]);
  const seen = await ok('GET', '/recipes/' + R.tarte, null, FANNY);
  assert.deepEqual(seen.readers, [{ kind: 'group', name: 'Famille Tremblay', group: 'Famille Tremblay' }], 'the ids are the owner’s business');
  assert.deepEqual(seen.editors, []);
  assert.equal(seen.canEdit, false);
  assert.deepEqual((await ok('GET', '/recipes/' + R.tarte, null, JULES)).readers, [{ kind: 'group', name: 'Famille Tremblay', group: 'Famille Tremblay', id: 'PG' }]);
  const put = await api('PUT', '/recipes/' + R.tarte, { title: 'Volée' }, FANNY);
  assert.equal(put.status, 403);
  assert.equal(put.body.code, 'recipe.cannotEdit');
  assert.equal((await api('DELETE', '/recipes/' + R.tarte, null, FANNY)).status, 403);
  assert.equal((await api('GET', '/recipes/' + R.tarte, null, SAM)).status, 404, 'a former member no longer sees it');
  assert.equal((await api('PUT', '/recipes/' + R.tarte, { title: 'X' }, SAM)).status, 404, 'nor learns it exists');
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
  assert.equal((await api('PUT', '/recipes/' + id, { title: 'Soupe', readers: [{ kind: 'everyone', id: 'PG' }] }, FANNY)).body.code, 'recipe.badShare');
  assert.equal((await api('PUT', '/recipes/' + id, { title: 'Soupe', readers: [{ kind: 'group' }] }, FANNY)).body.code, 'recipe.badShare');
  // A family or a person no longer in Potluck (deleted, gone) is dropped, not refused.
  await ok('PUT', '/recipes/' + id, { title: 'Soupe', readers: [family('f-gone'), person('m-parti'), person('m-lea')] }, FANNY);
  assert.deepEqual((await ok('GET', '/recipes/' + id, null, FANNY)).readers.map(s => s.id), ['m-lea']);
  await ok('DELETE', '/recipes/' + id, null, FANNY);
});

test('public: read by anyone, listed and searched in Explore', async () => {
  R.chili = (await ok('POST', '/recipes', { title: 'Chili du dimanche', public: true, ingredients: ['1 kg de bœuf haché', '2 boîtes de haricots'] }, SAM)).id;
  const anon = await ok('GET', '/recipes/' + R.chili);
  assert.equal(anon.mine, false);
  assert.deepEqual([anon.readers, anon.editors, anon.canEdit], [[], [], false]);
  assert.deepEqual((await ok('GET', '/explore')).recipes.map(r => r.title), ['Chili du dimanche']);
  assert.deepEqual((await ok('GET', '/explore?q=HARICOTS')).recipes.map(r => r.id), [R.chili], 'found by an ingredient');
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
  assert.deepEqual(v.ingredients, [{ q: 1, t: 'abaisse' }, '', { q: 1, u: 'cup', t: 'cassonade' }, 'Garniture :', { q: 0.5, u: 'cup', t: 'crème' }]);
  assert.deepEqual((await ok('GET', '/recipes/' + R.tarte, null, JULES)).variants, [], 'a private variant stays private');
  await ok('PUT', '/recipes/' + c.id, { ...v, title: 'Tarte au sucre de Fanny', readers: [group('PG')] }, FANNY);
  assert.deepEqual((await ok('GET', '/recipes/' + R.tarte, null, JULES)).variants, [{ id: c.id, title: 'Tarte au sucre de Fanny', author: 'Fanny' }]);
  assert.equal((await api('POST', `/recipes/${R.tarte}/copy`, null, SAM)).status, 404, 'only what one may see');
});

test('shared with a family: its members read it; a newcomer to the family gains access, one who leaves loses it', async () => {
  const id = (await ok('POST', '/recipes', { title: 'Pâté chinois', readers: [family('f-gagnon')] }, JULES)).id;
  const lea = await ok('GET', '/recipes/' + id, null, LEA);
  assert.deepEqual(lea.readers, [{ kind: 'family', name: 'Les Gagnon', group: 'Famille Tremblay' }]);
  const inBook = async who => (await list(who)).some(r => r.id === id);
  assert.ok(await inBook(LEA), 'in her book, with what the family shares');
  for (const who of [FANNY, MAX, ZOE, SAM]) assert.equal((await api('GET', '/recipes/' + id, null, who)).status, 404, 'the rest of the group does not');
  potluck(`INSERT INTO member_families (member_id,family_id) VALUES ('m-zoe','f-gagnon')`);
  assert.equal((await api('GET', '/recipes/' + id, null, ZOE)).status, 200, 'a newcomer to the family');
  potluck(`DELETE FROM member_families WHERE member_id='m-lea'`);
  assert.equal((await api('GET', '/recipes/' + id, null, LEA)).status, 404, 'one who left the family');
  assert.ok(!await inBook(LEA));
  potluck(`INSERT INTO member_families (member_id,family_id) VALUES ('m-lea','f-gagnon'); DELETE FROM member_families WHERE member_id='m-zoe'`);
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
  assert.deepEqual((await ok('GET', '/recipes/' + id, null, MAX)).readers.map(s => [s.kind, s.name]), [['member', 'Max'], ['member', 'Zoé']]);
  potluck(`UPDATE members SET active=0 WHERE id='m-max'`);
  assert.equal((await api('GET', '/recipes/' + id, null, MAX)).status, 404);
  assert.deepEqual((await ok('GET', '/recipes/' + id, null, JULES)).readers.map(s => s.id), ['m-zoe'], 'a former member is not listed');
  potluck(`UPDATE members SET active=1 WHERE id='m-max'`);
  // A mix: a group, a family of another group and a person; a reader sees only the names of their own groups.
  await ok('PUT', '/recipes/' + id, { title: 'Galettes', readers: [group('AUTRE'), family('f-gagnon'), person('m-max')] }, JULES);
  assert.deepEqual((await ok('GET', '/recipes/' + id, null, JULES)).readers.map(s => s.id), ['AUTRE', 'f-gagnon', 'm-max']);
  assert.deepEqual((await ok('GET', '/recipes/' + id, null, LEA)).readers.map(s => s.name), ['Les Gagnon', 'Max'], 'not the Bureau, not her group');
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
  await ok('PUT', '/recipes/' + id, { ...f, title: 'Sucre à la crème de grand-maman', steps: ['Bouillir.'], author: 'Fanny', public: true, readers: [], editors: [person('m-lea')] }, FANNY);
  const after = await ok('GET', '/recipes/' + id, null, JULES);
  assert.equal(after.title, 'Sucre à la crème de grand-maman');
  assert.deepEqual(after.steps, ['Bouillir.']);
  assert.equal(after.author, 'Jules');
  assert.equal(after.public, false);
  assert.deepEqual(after.readers.map(s => s.id), ['PG']);
  assert.deepEqual(after.editors.map(s => s.id), ['m-fan']);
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
  assert.ok((await list(LEA)).some(r => r.id === id && r.title === 'Par Léa'), 'in her recipes');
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
  assert.deepEqual(j.map(g => [g.id, g.name, g.families.map(f => f.name), g.members.map(m => m.name)]), [
    ['AUTRE', 'Bureau', ['Équipe'], ['Bob']],
    ['PG', 'Famille Tremblay', ['Les Gagnon', 'Les Roy'], ['Fanny', 'Léa', 'Max', 'Zoé']]
  ]);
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
    pain: await mk({ title: 'Pain' })
  };
  assert.equal((await putPhoto(z.flan, ZOE, PNG)).status, 200);
  const home = await ok('GET', '/home?filter=mine', null, ZOE);
  assert.equal(home.total, 5);
  assert.equal((await ok('GET', '/home', null, ZOE)).total, 7, 'all: hers and the two shared with her group');
  assert.deepEqual(home.categories.map(c => [c.tag, c.count, c.photo && c.photo.split('?')[0]]), [
    ['dessert', 3, `/api/recipes/${z.flan}/photo`], ['été', 1, `/api/recipes/${z.flan}/photo`], ['soupe', 1, null], ['', 1, null]]);
  const latestFirst = list => list.every((r, i) => !i || list[i - 1].updated >= r.updated);
  assert.equal(home.recent.length, 5);
  assert.ok(latestFirst(home.recent), 'the latest changed first');
  assert.deepEqual(home.filters, [{ id: 'PG', name: 'Famille Tremblay', subgroups: [{ id: 'f-gagnon', name: 'Les Gagnon' }] }]);

  // A list: one category, by title, a page at a time.
  const p1 = await ok('GET', '/recipes?filter=mine&tag=dessert&limit=2', null, ZOE);
  assert.deepEqual(p1.recipes.map(r => r.title), ['Brownies', 'crêpes'], 'by title, case aside');
  assert.ok(p1.filters, 'the first page has the filters');
  const p2 = await ok('GET', `/recipes?filter=mine&tag=dessert&limit=2&cursor=${encodeURIComponent(p1.next)}`, null, ZOE);
  assert.deepEqual([p2.recipes.map(r => r.title), p2.next, p2.filters], [['Flan'], null, undefined]);
  assert.deepEqual((await list(ZOE, 'filter=mine&tag=')).map(r => r.title), ['Pain'], 'no tag');
  assert.deepEqual((await list(ZOE, 'q=POIS')).map(r => r.title), ['Soupe aux pois']);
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
  assert.deepEqual((await ok('GET', '/home?filter=s:f-gagnon', null, LEA)).categories.map(c => c.tag), ['dessert'], 'the filter narrows the categories');
  for (const f of ['g:AUTRE', 's:f-bureau', 's:nope', 'everything']) assert.equal((await api('GET', '/recipes?filter=' + f, null, LEA)).body.code, 'list.badFilter', f);
  assert.equal((await api('GET', '/home')).status, 401);
  assert.ok((await ok('GET', '/recipes?filter=public')).recipes.some(r => r.id === z.flan), 'public needs no account');

  // A recipe's tags change its categories.
  await ok('PUT', '/recipes/' + z.soupe, { title: 'Soupe aux pois', tags: 'dessert' }, ZOE);
  assert.deepEqual((await ok('GET', '/home?filter=mine', null, ZOE)).categories.map(c => [c.tag, c.count]), [['dessert', 4], ['été', 1], ['', 1]]);
  for (const id of Object.values(z)) await ok('DELETE', '/recipes/' + id, null, ZOE);
  assert.equal((await ok('GET', '/home?filter=mine', null, ZOE)).total, 0);
});

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201e2b5b1a20000000049454e44ae426082', 'hex');
const putPhoto = (id, who, bytes, type = 'image/png') => fetch(`${BASE}/api/recipes/${id}/photo`, { method: 'PUT', headers: { 'content-type': type, cookie: `pl_session=${who}` }, body: bytes });

test('a photo: set by the owner, read by whoever reads the recipe, copied with a variant', async () => {
  assert.equal((await putPhoto(R.chili, SAM, Buffer.from('not an image'))).status, 415);
  assert.equal((await putPhoto(R.chili, JULES, PNG)).status, 403);
  assert.equal((await putPhoto(R.chili, SAM, PNG)).status, 200);
  const card = (await ok('GET', '/explore')).recipes[0];
  assert.match(card.photo, new RegExp(`^/api/recipes/${R.chili}/photo\\?v=1$`));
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
  await ok('DELETE', `/recipes/${copy.id}/photo`, null, JULES);
  assert.equal((await ok('GET', '/recipes/' + copy.id, null, JULES)).photo, null);
});

test('deleting a recipe: its owner only; the variants stay, without their link', async () => {
  await ok('DELETE', '/recipes/' + R.tarte, null, JULES);
  assert.equal((await api('GET', '/recipes/' + R.tarte, null, JULES)).status, 404);
  const v = await ok('GET', '/recipes/' + R.copy, null, FANNY);
  assert.equal(v.parent, null);
  assert.equal(v.title, 'Tarte au sucre de Fanny');
});

test('a recipe has a language: chosen, else guessed from an import, else the account’s; its text lines are read in it', async () => {
  const en = await ok('POST', '/recipes', { title: 'Pancakes', lang: 'en', public: true, ingredients: ['2 cups flour', { q: 2, t: 'egg', p: 'eggs' }, 'Salt'] }, JULES);
  let v = await ok('GET', '/recipes/' + en.id, null, JULES);
  assert.equal(v.lang, 'en');
  assert.deepEqual(v.ingredients, [{ q: 2, u: 'cup', t: 'flour' }, { q: 2, t: 'egg', p: 'eggs' }, 'Salt']);
  await ok('PUT', '/recipes/' + en.id, { ...v, lang: undefined, ingredients: [...v.ingredients, '1 tbsp sugar'] }, JULES);
  v = await ok('GET', '/recipes/' + en.id, null, JULES);
  assert.equal(v.lang, 'en', 'kept when not sent');
  assert.deepEqual(v.ingredients.at(-1), { q: 1, u: 'tbsp', t: 'sugar' });
  const copy = await ok('POST', `/recipes/${en.id}/copy`, null, FANNY);
  assert.equal((await ok('GET', '/recipes/' + copy.id, null, FANNY)).lang, 'en');
  // An import without a language: its text says English.
  const imp = await ok('POST', '/recipes', { title: 'Bread', ingredients: ['3 cups of flour', '1 tsp salt'], steps: ['Mix the flour and the salt.'], origin: 'recipekeeper:bread-1' }, JULES);
  assert.equal((await ok('GET', '/recipes/' + imp.id, null, JULES)).lang, 'en');
  // A bad measured line is cleaned, not refused.
  const odd = await ok('POST', '/recipes', { title: 'Odd', lang: 'fr', ingredients: [{ q: 'two', u: 'spoonful', t: ' sel ' }, { q: 3 }] }, JULES);
  assert.deepEqual((await ok('GET', '/recipes/' + odd.id, null, JULES)).ingredients, [{ t: 'sel' }]);
});

test('the language chosen is kept on the account; errors follow the language', async () => {
  assert.equal((await api('PUT', '/lang', { lang: 'xx' }, FANNY)).status, 400);
  await ok('PUT', '/lang', { lang: 'de' }, FANNY);
  assert.equal((await ok('GET', '/session', null, FANNY)).lang, 'de');
  const r = await api('GET', '/recipes/nope', null, null, { cookie: 'lang=en' });
  assert.equal(r.body.error, 'This recipe does not exist, or it is not shared with you.');
});

test('importing needs an account and a web address', async () => {
  assert.equal((await api('POST', '/import', { url: 'https://x.example' })).status, 401);
  assert.equal((await api('POST', '/import', { url: 'javascript:alert(1)' }, JULES)).body.code, 'import.badUrl');
  assert.equal((await api('POST', '/nothing', {}, JULES)).status, 404);
});

test('an imported recipe remembers its origin: importing it again finds it instead of doubling it', async () => {
  const body = { title: 'Pouding chômeur', ingredients: ['1 tasse de sirop'], origin: 'recipekeeper:aaaa-1111' };
  const first = await ok('POST', '/recipes', body, JULES);
  assert.ok(!first.existing);
  // Untouched since: it takes the contents of the new import (not its sharing), and says so only when they differ.
  const again = await ok('POST', '/recipes', { ...body, ingredients: ['1 tasse de sirop', '', 'ou', '1 tasse de fruits'], public: true }, JULES);
  assert.deepEqual(again, { id: first.id, existing: true, refreshed: true });
  const fresh = await ok('GET', `/recipes/${first.id}`, null, JULES);
  assert.deepEqual(fresh.ingredients, [{ q: 1, u: 'cup', t: 'sirop' }, '', 'ou', { q: 1, u: 'cup', t: 'fruits' }]);
  assert.equal(fresh.public, false);
  assert.deepEqual(await ok('POST', '/recipes', { ...body, ingredients: fresh.ingredients }, JULES), { id: first.id, existing: true, refreshed: false });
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
  const v1 = await ok('POST', `/recipes/${first.id}/copy`, null, JULES), v2 = await ok('POST', `/recipes/${first.id}/copy`, null, JULES);
  assert.notEqual(v1.id, v2.id);
});
