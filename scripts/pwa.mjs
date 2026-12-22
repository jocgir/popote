// What makes Popote installable (« Add to Home Screen »), read by scripts/build.mjs and by the icon script:
//   node node_modules/descaps-common/scripts/pwa-icons.mjs scripts/pwa.mjs public/icons
// The icon is the page's logo (index.html's favicon): a steaming pot on Popote's terracotta.
// The name follows the language, as on the page (layout.appName): Popote in French, Pie in the other languages.
import { textsFromCatalogs } from 'descaps-common/pwa/build';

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
