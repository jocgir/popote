// What makes Popote installable (« Add to Home Screen »), read by scripts/build.mjs and by the icon script:
//   node node_modules/descaps-common/scripts/pwa-icons.mjs scripts/pwa.mjs public/icons
// The icon is the page's logo (index.html's favicon): a steaming pot on Popote's terracotta.
// The name follows the language, as on the page (layout.appName): Popote in French, Pie in the other languages.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { buildPwa, textsFromCatalogs } from 'descaps-common/pwa/build';
import { SHARE_PARAMS } from '../shared/address.ts';

export const icon = {
  background: '#b8461f',
  glyph:
    '<path d="M24 22c-4-5 4-8 0-13M33 20c-4-5 4-8 0-13M42 22c-4-5 4-8 0-13" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round"/>' +
    '<path d="M14 30h36v12c0 7-6 11-13 11H27c-7 0-13-4-13-11z" fill="#f2b33d"/><rect x="10" y="27" width="44" height="7" rx="3.5" fill="#ffd27a"/>',
};

export const app = {
  id: 'popote',
  // The accent (style.css: --acc, also index.html's theme-color) and the page's background (--bg).
  themeColor: '#b8461f',
  backgroundColor: '#fffaf3',
  texts: textsFromCatalogs(new URL('../locales/ui/', import.meta.url), { name: 'layout.appName', description: 'layout.description' }),
};

/**
 * The installed app in the system's share menu (Android; Chrome and Edge on some computers): a shared page opens
 * /?share_url=…&share_text=…, which src/ui/main.ts turns into #import&url=…. A GET to « / », so the service worker answers
 * it with the kept page like any other opening of the app, and nothing is sent to a route of its own.
 */
export const shareTarget = { action: '/', method: 'GET', enctype: 'application/x-www-form-urlencoded', params: SHARE_PARAMS };

/** buildPwa's files in dist/, with share_target in every language's manifest (descaps-common's manifests have none). */
export function buildInstallable(dist) {
  const dir = dist instanceof URL ? fileURLToPath(dist) : dist,
    built = buildPwa(dir, app);
  for (const name of readdirSync(dir).filter(n => n.endsWith('.webmanifest'))) {
    const file = join(dir, name);
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), share_target: shareTarget }, null, 2) + '\n');
  }
  return built;
}
