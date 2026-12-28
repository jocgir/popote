// The page frame: the drawings, the top bar (with its links and the language menu), the footer, and the error page.
// The app's name follows the language (layout.appName: Popote in French, Pie elsewhere); both addresses serve it.
import { app, esc } from './dom.ts';
import { appSwitcher } from 'descaps-common/ui/apps';
import { headerEnd } from 'descaps-common/ui/header-end';
import { h, tx, lang } from './lang.ts';
import { accountOptions } from './session.ts';

/** The big drawing: a pot simmering, a wooden spoon, steam. */
export const potArt = (): string => `<svg viewBox="0 0 280 230" role="img" aria-label="${h('layout.potArt')}">
<ellipse cx="140" cy="214" rx="96" ry="10" fill="#000" opacity=".12"/>
<g class="steam" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" opacity=".75">
<path d="M104 70c-14-16 12-24 0-42"/><path d="M140 62c-14-16 12-24 0-42"/><path d="M176 70c-14-16 12-24 0-42"/></g>
<rect x="150" y="24" width="12" height="96" rx="6" transform="rotate(24 156 72)" fill="#d9a35b"/>
<ellipse cx="183" cy="22" rx="14" ry="20" transform="rotate(24 183 22)" fill="#e7b977"/>
<path d="M54 104h172v62c0 30-26 46-58 46h-56c-32 0-58-16-58-46z" fill="#f2b33d"/>
<path d="M54 104h172v18H54z" fill="#e09a1f"/>
<rect x="40" y="94" width="200" height="20" rx="10" fill="#ffd27a"/>
<path d="M54 130c-22 0-26 26-4 28M226 130c22 0 26 26 4 28" stroke="#e09a1f" stroke-width="9" fill="none" stroke-linecap="round"/>
<circle cx="104" cy="160" r="7" fill="#fff" opacity=".55"/><circle cx="126" cy="174" r="4" fill="#fff" opacity=".45"/>
<path d="M150 150c10 10 26 10 36 0" stroke="#b8461f" stroke-width="6" fill="none" stroke-linecap="round" opacity=".5"/>
<circle cx="34" cy="48" r="5" fill="#fff" opacity=".8"/><circle cx="246" cy="40" r="4" fill="#fff" opacity=".7"/><circle cx="250" cy="170" r="6" fill="#fff" opacity=".5"/>
</svg>`;
const LOGO = `<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="16" fill="#fff" opacity=".16"/>
<path d="M24 22c-4-5 4-8 0-13M33 20c-4-5 4-8 0-13M42 22c-4-5 4-8 0-13" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round"/>
<path d="M14 30h36v12c0 7-6 11-13 11H27c-7 0-13-4-13-11z" fill="#f2b33d"/><rect x="10" y="27" width="44" height="7" rx="3.5" fill="#ffd27a"/></svg>`;
/** The end of the bar (descaps-common/ui/header-end): signed in, the account menu, « My account » holding the language;
 *  signed out, the language menu (main.ts handles the choice). */
const end = (): string =>
  headerEnd({ lang: lang(), account: accountOptions(), picker: { label: tx('layout.language'), className: 'lang' } });
/** The logo, which opens the other apps of descaps.ca (descaps-common/ui/apps): Popote's home first, then the others,
 *  for everyone, signed in or not. */
const brand = (): string => appSwitcher('popote', { lang: lang(), logo: LOGO + h('layout.appName'), home: '#', className: 'brand' });
/** The top bar, with links or buttons on the right and, on the welcome page, the hero below it. */
export const top = (inner = '', hero = ''): string =>
  `<header class="top"><nav class="nav">${brand()}${inner}${end()}</nav>${hero}</header>`;
/** The footer. */
export const footer = (): string => `<footer>${h('layout.footer')}</footer>`;
export function fatal(msg: string, inner = ''): void {
  app.innerHTML =
    top(inner) +
    `<main class="wrap narrow"><div class="card center"><div style="max-width:220px;margin:0 auto">${potArt()}</div><h2>${h('layout.oops')}</h2><p>${esc(msg)}</p><a class="btn mt" href="#">${h('layout.backHome')}</a></div></main>`;
}
