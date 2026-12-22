// Builds dist/ for deployment: bundles the UI into public/app.js (scripts/build-ui.mjs), then makes a copy of public/ where index.html points to app.js and style.css
// with a content hash (/app.js?v=…). index.html is never cached, so each deploy loads the new files
// right away, whatever the domain's browser cache setting is.
// Then the installable app (descaps-common's buildPwa, scripts/pwa.mjs): the manifests, the offline page and the
// service worker, versioned by the content of the shell it keeps.
// Usage: node scripts/build.mjs (run by npm run deploy)
import { cpSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildPwa } from 'descaps-common/pwa/build';
import { buildUi } from './build-ui.mjs';
import { app } from './pwa.mjs';

await buildUi();

const src = new URL('../public/', import.meta.url);
const out = new URL('../dist/', import.meta.url);
rmSync(out, { recursive: true, force: true });
cpSync(src, out, { recursive: true });

const hash = file =>
  createHash('sha256')
    .update(readFileSync(new URL(file, src)))
    .digest('hex')
    .slice(0, 10);
let html = readFileSync(new URL('index.html', out), 'utf8');
for (const file of ['app.js', 'style.css']) {
  const ref = `"/${file}"`;
  if (html.split(ref).length !== 2) throw new Error(`index.html should reference ${ref} exactly once`);
  html = html.replace(ref, `"/${file}?v=${hash(file)}"`);
}
writeFileSync(new URL('index.html', out), html);
const { version } = buildPwa(out, app);
console.log(`dist/ ready (service worker ${version})`);
