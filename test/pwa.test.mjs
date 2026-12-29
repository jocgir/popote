// The installable app: what scripts/build.mjs adds to dist/ (descaps-common's buildPwa with scripts/pwa.mjs), then its
// service worker run against a fake network. Above all: no /api response is ever cached, nor answered by the worker.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LANGS } from 'descaps-common/pwa/build';
import { distFetch, loadServiceWorker } from 'descaps-common/pwa/testing';
import { buildInstallable } from '../scripts/pwa.mjs';
import { sharedHash } from '../shared/address.ts';

const ORIGIN = 'https://pie.descaps.ca';
const pngSize = file => {
  const b = readFileSync(file);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};

/** A dist/ made from public/ (app.js stubbed when the UI is not built), with the PWA files. */
function built() {
  const dir = mkdtempSync(join(tmpdir(), 'popote-pwa-'));
  cpSync(new URL('../public/', import.meta.url), dir, { recursive: true });
  if (!existsSync(join(dir, 'app.js'))) writeFileSync(join(dir, 'app.js'), '');
  return { dir, ...buildInstallable(dir) };
}

test("the icons: 192 and 512 px, maskable, Apple's 180 px", () => {
  const icons = new URL('../public/icons/', import.meta.url).pathname;
  assert.deepEqual(pngSize(join(icons, 'icon-192.png')), [192, 192]);
  assert.deepEqual(pngSize(join(icons, 'icon-512.png')), [512, 512]);
  assert.deepEqual(pngSize(join(icons, 'maskable-512.png')), [512, 512]);
  assert.deepEqual(pngSize(join(icons, 'apple-touch-icon.png')), [180, 180]);
});

test('the build writes a manifest per language, the offline page and the worker', () => {
  const { dir, shell } = built();
  for (const l of ['', ...LANGS.map(l => `.${l}`)]) {
    const m = JSON.parse(readFileSync(join(dir, `manifest${l}.webmanifest`), 'utf8'));
    assert.equal(m.name, l === '.fr' ? 'Popote' : 'Pie', `${l}: Popote in French, Pie otherwise`);
    assert.equal(m.display, 'standalone');
    assert.equal(m.start_url, '/');
    assert.equal(m.theme_color, '#b8461f');
    assert.deepEqual(m.share_target, {
      action: '/',
      method: 'GET',
      enctype: 'application/x-www-form-urlencoded',
      params: { url: 'share_url', text: 'share_text', title: 'share_title' },
    });
    assert.ok(m.description.length > 20, `${l}: ${m.description}`);
  }
  assert.match(JSON.parse(readFileSync(join(dir, 'manifest.fr.webmanifest'), 'utf8')).description, /recettes/);
  assert.ok(shell.includes('/') && shell.includes('/app.js') && shell.includes('/style.css') && shell.includes('/offline'));
  assert.ok(!shell.some(u => u.startsWith('/api')));
  rmSync(dir, { recursive: true });
});

test('no /api response is ever cached or answered by the worker', async t => {
  const { dir } = built();
  t.after(() => rmSync(dir, { recursive: true }));
  const source = readFileSync(join(dir, 'sw.js'), 'utf8');
  const page = readFileSync(join(dir, 'index.html'), 'utf8');
  const files = distFetch(dir);
  // The network answers with the build's own files (the worker refuses any other), and like the API: JSON, the session
  // cookie, sometimes cacheable headers (the worker must not care).
  const sw = loadServiceWorker(source, {
    origin: ORIGIN,
    fetch: req =>
      new URL(req.url).pathname.startsWith('/api')
        ? new Response('{"signedIn":true}', { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' } })
        : files(req),
  });
  await sw.install();
  await sw.activate();
  const kept = sw.puts.length;
  for (const [path, init] of [
    ['/api/session'],
    ['/api/account'],
    ['/api/account/images/3'],
    ['/api/recipes'],
    ['/api/recipes/abc'],
    ['/api/photos/abc'],
    ['/api/recipes/abc', { mode: 'navigate' }],
    ['/api/session', { method: 'POST', body: '{}' }],
    ['/api/lang', { method: 'PUT', body: '{}' }],
    ['/api/recipes', { method: 'POST', body: '{}' }],
    ['/api/session', { method: 'DELETE' }],
  ]) {
    const { handled } = await sw.fetch(path, { ...init, headers: { Cookie: 'pl_session=secret' } });
    assert.equal(handled, false, `${init?.method || 'GET'} ${path}: the network, untouched`);
  }
  assert.equal(sw.puts.length, kept, 'nothing was added to a cache');
  assert.ok(!sw.puts.some(u => new URL(u).pathname.startsWith('/api')));
  assert.ok(
    sw.requests.every(r => !new URL(r.url).pathname.startsWith('/api')),
    'the worker itself never calls the API',
  );
  // A page of the app (hash routes) opens from the kept shell.
  const { handled, response } = await sw.fetch('/', { mode: 'navigate' });
  assert.ok(handled);
  assert.equal(await response.text(), page);
  // So does what the share menu sends: the kept page, never cached under that address, which the page then reads.
  const search = '?share_title=Soupe&share_text=' + encodeURIComponent('Une soupe https://example.com/soupe') + '&share_url=';
  const shared = await sw.fetch('/' + search, { mode: 'navigate' });
  assert.ok(shared.handled);
  assert.equal(await shared.response.text(), page);
  assert.equal(sw.puts.length, kept);
  assert.equal(sharedHash(search), 'import&url=https%3A%2F%2Fexample.com%2Fsoupe');
});
