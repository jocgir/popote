// The other apps of descaps.ca that share sign-in (descaps-common/apps): listed in the account menu when signed in,
// and discreetly in the footer when signed out. Their names, addresses and descriptions follow the page's language;
// their icons are inline SVG from descaps-common, safe as HTML. Links open in the same tab.
import { descapsApps } from 'descaps-common/apps';
import { langOf } from 'descaps-common/i18n';
import { esc } from './dom.ts';
import { h, lang } from './lang.ts';

/** The other apps, as a list of links: `menu` in the account menu (with their descriptions), else the footer's line. */
export function appList(menu: boolean): string {
  const items = descapsApps(langOf(lang()), 'popote').map(a => `<li><a href="${esc(a.url)}">${a.icon}<span><b>${esc(a.name)}</b>${menu ? `<small>${esc(a.description)}</small>` : ''}</span></a></li>`).join('');
  return `<div class="${menu ? 'apps' : 'apps foot'}"><p class="apps-h">${h('apps.others')}</p><ul>${items}</ul></div>`;
}
