// API tests: start the app with wrangler on throwaway local databases (Popote's migrations/, and the shared database's
// real schema from descaps-common for the accounts, sessions and groups), then use it the way the browser does.
// The app runs as a local run (DEV=1) with no mail key: codes are not emailed but returned as devCode.
// Run: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { request } from 'node:http';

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
  // Their addresses are confirmed (account_emails): membership goes through a confirmed address only.
  // Léo's account is an old one made by a personal link: no address, tied to his member by account_id, which still
  // counts. Max is tied by account_id to a member whose email is not his: that does not count.
  // Camille's address (the Tremblays have her as a member) is on no account yet: someone confirms it in a test below.
  wrangler('d1', 'execute', 'PL', '--command', `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',${C},'acc-jules'), ('AUTRE','Bureau',${C},NULL);
    INSERT INTO accounts (id,email,created) VALUES ('acc-jules','jules@exemple.test',${C}), ('acc-fan','fan@exemple.test',${C}), ('acc-sam','sam@exemple.test',${C}),
      ('acc-leo',NULL,${C}), ('acc-max','max@exemple.test',${C});
    INSERT INTO account_emails (email,account_id,confirmed) VALUES ('jules@exemple.test','acc-jules',${C}), ('fan@exemple.test','acc-fan',${C}),
      ('sam@exemple.test','acc-sam',${C}), ('max@exemple.test','acc-max',${C});
    INSERT INTO sessions (hash,account_id,created,seen,agent) VALUES ('${hash('t-jules')}','acc-jules',${C},${C},NULL), ('${hash('t-fan')}','acc-fan',${C},${C},NULL), ('${hash('t-sam')}','acc-sam',${C},${C},NULL),
      ('${hash('t-leo')}','acc-leo',${C},${C},NULL), ('${hash('t-max')}','acc-max',${C},${C},NULL);
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test','acc-jules',1,1,0,${C}), ('m-fan','PG','Fanny','fan@exemple.test',NULL,0,1,0,${C}),
      ('m-ailleurs','AUTRE','Jules','jules@exemple.test',NULL,1,1,0,${C}), ('m-parti','PG','Sam','sam@exemple.test',NULL,0,0,0,${C}),
      ('m-leo','PG','Léo',NULL,'acc-leo',0,1,0,${C}), ('m-autre','PG','Max','pas-max@exemple.test','acc-max',0,1,0,${C}),
      ('m-camille','PG','Camille','camille@exemple.test',NULL,0,1,0,${C});`);
  server = spawn('npx', ['wrangler', 'pages', 'dev', 'public', '--ip', '127.0.0.1', '--port', String(PORT), '--persist-to', DIR,
    '--binding', 'DEV=1', '--binding', 'ACCOUNTS_SECRET=test-secret', '--show-interactive-dev-session=false'], { stdio: 'ignore', detached: true });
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

const JULES = 't-jules', FANNY = 't-fan', SAM = 't-sam';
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
  assert.equal(none.signedIn, false);
  assert.equal(none.enabled, true);
  assert.equal(none.login, '#signin', 'Popote serves sign-in itself');
  const j = await ok('GET', '/session', null, JULES);
  assert.equal(j.email, 'jules@exemple.test');
  assert.equal(j.name, 'Jules');
  assert.equal(j.password, false);
  assert.equal(j.needsEmail, false);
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
  assert.deepEqual((await ok('GET', '/recipes', null, JULES)).mine.map(r => r.title), ['Tarte au sucre']);
  assert.deepEqual((await ok('GET', '/recipes', null, FANNY)).family, []);
  assert.equal((await api('GET', '/recipes')).status, 401);
});

test('shared with a group: its active members read it, only the owner changes it', async () => {
  const v = await ok('GET', '/recipes/' + R.tarte, null, JULES);
  await ok('PUT', '/recipes/' + R.tarte, { ...v, groups: ['PG'] }, JULES);
  const f = await ok('GET', '/recipes', null, FANNY);
  assert.deepEqual(f.family.map(r => [r.title, r.author, r.shared, r.mine]), [['Tarte au sucre', 'Jules', true, false]]);
  const seen = await ok('GET', '/recipes/' + R.tarte, null, FANNY);
  assert.deepEqual(seen.groupNames, ['Famille Tremblay']);
  assert.deepEqual(seen.groups, [], 'the group ids are the owner’s business');
  assert.equal((await api('PUT', '/recipes/' + R.tarte, { title: 'Volée' }, FANNY)).status, 403);
  assert.equal((await api('DELETE', '/recipes/' + R.tarte, null, FANNY)).status, 403);
  assert.equal((await api('GET', '/recipes/' + R.tarte, null, SAM)).status, 404, 'a former member no longer sees it');
  assert.equal((await api('PUT', '/recipes/' + R.tarte, { title: 'X' }, SAM)).status, 404, 'nor learns it exists');
});

test('one shares only with one’s own groups', async () => {
  const id = (await ok('POST', '/recipes', { title: 'Soupe' }, FANNY)).id;
  const r = await api('PUT', '/recipes/' + id, { title: 'Soupe', groups: ['AUTRE'] }, FANNY);
  assert.equal(r.status, 403);
  assert.equal(r.body.code, 'recipe.badGroup');
  assert.equal((await api('POST', '/recipes', { title: 'Soupe', groups: ['nope'] }, FANNY)).status, 403);
  await ok('DELETE', '/recipes/' + id, null, FANNY);
});

test('public: read by anyone, listed and searched in Explore', async () => {
  R.chili = (await ok('POST', '/recipes', { title: 'Chili du dimanche', public: true, ingredients: ['1 kg de bœuf haché', '2 boîtes de haricots'] }, SAM)).id;
  const anon = await ok('GET', '/recipes/' + R.chili);
  assert.equal(anon.mine, false);
  assert.deepEqual(anon.groupNames, []);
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
  await ok('PUT', '/recipes/' + c.id, { ...v, title: 'Tarte au sucre de Fanny', groups: ['PG'] }, FANNY);
  assert.deepEqual((await ok('GET', '/recipes/' + R.tarte, null, JULES)).variants, [{ id: c.id, title: 'Tarte au sucre de Fanny', author: 'Fanny' }]);
  assert.equal((await api('POST', `/recipes/${R.tarte}/copy`, null, SAM)).status, 404, 'only what one may see');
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
  const r = host ? await hostPost(path, headers, JSON.stringify(body)) : await fetch(BASE + '/api' + path, { method: 'POST', headers, body: JSON.stringify(body) });
  const cookies = r.headers.getSetCookie().filter(c => c.startsWith('pl_session='));
  // On descaps.ca, signing in sets the domain's cookie and removes the host's: the token is the one with a value.
  const cookie = cookies.find(c => !c.startsWith('pl_session=;')) ?? cookies[0];
  return { status: r.status, cookies, body: await r.json().catch(() => null), token: cookie === undefined ? undefined : decodeURIComponent(cookie.split(';')[0].slice('pl_session='.length)) };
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
  assert.deepEqual((await ok('GET', '/recipes', null, r.token)).mine.map(x => x.id), [id]);
  assert.deepEqual((await ok('GET', '/recipes', null, r.token)).family, []);
  // Choosing a password later: from then on no code is offered, and this session stays.
  assert.equal((await api('PUT', '/account/password', { password: 'court' }, r.token)).body.code, 'account.passwordTooShort');
  await ok('PUT', '/account/password', { password: 'une soupe aux pois' }, r.token);
  assert.deepEqual(await ok('POST', '/auth/start', { email: 'nouveau@exemple.test' }), { method: 'password' });
  assert.equal((await ok('GET', '/session', null, r.token)).password, true);
  assert.equal((await api('PUT', '/account/password', { current: 'mauvais', password: 'autre chose encore' }, r.token)).body.code, 'account.wrongPassword');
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
  assert.equal((await api('POST', '/auth/password', { email: 'jules@exemple.test', password: 'nimporte quoi' })).body.code, 'account.useCode');
});

test('a forgotten password: a reset code and a new password, which never signs in', async () => {
  const old = (await signIn('/auth/password', { email: 'mdp@exemple.test', password: 'tarte aux bleuets' })).token;
  const sent = await ok('POST', '/auth/reset', { email: 'mdp@exemple.test' });
  assert.match(sent.devCode, /^\d{6}$/);
  assert.deepEqual(await ok('POST', '/auth/reset', { email: 'personne@exemple.test' }), { ok: true }, 'the same answer for an unknown address');
  const r = await signIn('/auth/reset/finish', { email: 'mdp@exemple.test', code: sent.devCode, password: 'pouding chômeur' });
  assert.equal(r.status, 200);
  assert.equal(r.token, undefined, 'nobody is signed in');
  assert.equal((await ok('GET', '/session', null, old)).email, null, 'the account’s sessions ended');
  assert.equal((await api('POST', '/auth/password', { email: 'mdp@exemple.test', password: 'tarte aux bleuets' })).body.code, 'account.wrongPassword');
  assert.ok((await signIn('/auth/password', { email: 'mdp@exemple.test', password: 'pouding chômeur' })).token);
});

test('another address: it counts once confirmed by its code; then its family’s recipes are shared with the account', async () => {
  const token = await signUp('camille.perso@exemple.test');
  const shared = (await ok('POST', '/recipes', { title: 'Cipaille', groups: ['PG'] }, JULES)).id;
  // Camille is a member of the Tremblays by camille@exemple.test: not this account's address yet.
  assert.deepEqual((await ok('GET', '/session', null, token)).groups, []);
  const sent = await ok('POST', '/account/emails', { email: 'camille@exemple.test' }, token);
  assert.equal((await api('POST', '/account/emails', { email: 'jules@exemple.test' }, token)).body.code, 'account.emailTaken');
  let view = await ok('GET', '/account', null, token);
  assert.deepEqual(view, { emails: [{ email: 'camille.perso@exemple.test', primary: true }], pending: ['camille@exemple.test'], password: false, needsEmail: false });
  assert.deepEqual((await ok('GET', '/recipes', null, token)).family, [], 'an address waiting for its code does not count');
  assert.equal((await api('GET', '/recipes/' + shared, null, token)).status, 404);
  assert.equal((await api('POST', '/account/emails/confirm', { email: 'camille@exemple.test', code: '000000' === sent.devCode ? '111111' : '000000' }, token)).body.code, 'account.wrongCode');
  await ok('POST', '/account/emails/confirm', { email: 'camille@exemple.test', code: sent.devCode }, token);
  view = await ok('GET', '/account', null, token);
  assert.deepEqual(view.emails, [{ email: 'camille.perso@exemple.test', primary: true }, { email: 'camille@exemple.test', primary: false }]);
  assert.deepEqual(view.pending, []);
  const s = await ok('GET', '/session', null, token);
  assert.deepEqual(s.groups.map(g => g.id), ['PG']);
  assert.equal(s.name, 'Camille', 'the name the family gave');
  assert.ok((await ok('GET', '/recipes', null, token)).family.some(r => r.id === shared));
  assert.equal((await ok('GET', '/recipes/' + shared, null, token)).title, 'Cipaille');
  // The primary address stays; another one may be made primary, then the first one removed.
  assert.equal((await api('DELETE', '/account/emails/camille.perso%40exemple.test', null, token)).body.code, 'account.primaryStays');
  await ok('PUT', '/account/emails/camille%40exemple.test/primary', null, token);
  await ok('DELETE', '/account/emails/camille.perso%40exemple.test', null, token);
  assert.deepEqual((await ok('GET', '/account', null, token)).emails, [{ email: 'camille@exemple.test', primary: true }]);
  assert.equal((await ok('GET', '/session', null, token)).email, 'camille@exemple.test');
  // Signing in by code with the remaining address finds the same account.
  const again = await ok('POST', '/auth/start', { email: 'camille@exemple.test' });
  assert.equal(again.known, true);
  assert.deepEqual((await signIn('/auth/code', { email: 'camille@exemple.test', code: again.devCode })).body, { ok: true, created: false });
});

test('membership: only through a confirmed address of an active member (or an old link, for an account with no address)', async () => {
  const leo = await ok('GET', '/session', null, 't-leo');
  assert.deepEqual(leo.groups.map(g => g.id), ['PG'], 'an old personal link still counts while the account has no address');
  assert.equal(leo.signedIn, true);
  assert.equal(leo.email, null);
  assert.equal(leo.needsEmail, true, 'it is asked to add one');
  assert.equal((await ok('GET', '/account', null, 't-leo')).needsEmail, true);
  const max = await ok('GET', '/session', null, 't-max');
  assert.deepEqual(max.groups, [], 'a tie by account_id to a member with another email does not count');
  assert.equal(max.needsEmail, false);
  assert.equal((await api('GET', '/account')).status, 401);
  assert.equal((await api('PUT', '/account/password', { password: 'abcdefghij' })).status, 401);
});

test('signing out: the session row is gone and the cookie removed for descaps.ca and this host; another account then signs in', async () => {
  const first = await signIn('/auth/password', { email: 'mdp@exemple.test', password: 'pouding chômeur' }, null, 'popote.descaps.ca');
  assert.ok(first.token);
  assert.ok(first.cookies.some(c => /Domain=descaps\.ca/.test(c)), 'on descaps.ca, the session cookie is for the whole domain');
  const rows = () => JSON.parse(wrangler('d1', 'execute', 'PL', '--json', '--command', `SELECT count(*) n FROM sessions WHERE hash='${hash(first.token)}'`).toString())[0].results[0].n;
  assert.equal(rows(), 1);
  const out = await signIn('/auth/signout', {}, first.token, 'popote.descaps.ca');
  assert.equal(out.status, 200);
  assert.deepEqual(out.body, { ok: true });
  const domain = out.cookies.find(c => /Domain=descaps\.ca/.test(c)), host = out.cookies.find(c => !/Domain=/.test(c));
  assert.match(domain, /^pl_session=;.*Max-Age=0/, 'removed for the whole domain: every app of descaps.ca');
  assert.match(host, /^pl_session=;.*Max-Age=0/, 'and for this host');
  assert.equal(rows(), 0, 'the session row is deleted');
  assert.equal((await ok('GET', '/session', null, first.token)).signedIn, false);
  // Signing out with no session still answers ok and removes the cookie.
  assert.equal((await signIn('/auth/signout', {})).token, '');
  // Another account signs in on the same browser.
  const start = await ok('POST', '/auth/start', { email: 'nouveau@exemple.test' });
  assert.deepEqual(start, { method: 'password' });
  const other = await signIn('/auth/password', { email: 'nouveau@exemple.test', password: 'une soupe aux pois' }, null, 'popote.descaps.ca');
  assert.equal(other.status, 200);
  assert.equal((await ok('GET', '/session', null, other.token)).email, 'nouveau@exemple.test');
});
