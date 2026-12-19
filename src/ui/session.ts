// Who is logged in: the Potluck session, read once per page load (GET /api/session), and the top bar's links.
// Logging in goes through Potluck, which comes back here (with ?pl=0 when nobody is logged in). On a first visit,
// one silent check: already logged in to Potluck? The person comes back logged in without seeing anything.
import type { SessionView } from '../../shared/api.ts';
import { api } from './api.ts';
import { esc } from './dom.ts';
import { h, lang, choose, useLang } from './lang.ts';

let session: SessionView | null = null;
/** Potluck's address to log in and come back to this page; silent: only check, without a login page. */
export const loginUrl = (s: SessionView, silent = false): string =>
  `${s.login}/api/auth/share?return=${encodeURIComponent(location.origin + '/' + location.hash)}${silent ? '&silent=1' : ''}`;
/** Potluck's cookie only reaches Popote on the same domain (both on descaps.ca): elsewhere (pages.dev, localhost) no login through it. */
const sameDomain = (url: string): boolean => {
  const tail = (x: string) => x.split('.').slice(-2).join('.');
  try { return tail(new URL(url).hostname) === tail(location.hostname); } catch { return false; }
};
/** Locally (npm run dev), a session made by `npm run dev:account` is used as is: there is no Potluck to log in through. */
const local = (): boolean => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

/**
 * The session: 'down' when the API does not answer, 'away' when the page is leaving (to Potluck or to Popote's own
 * address), else the session (its `email` is null when nobody is logged in).
 */
export async function getSession(): Promise<SessionView | 'down' | 'away'> {
  if (session) return session;
  const s = await api<SessionView>('GET', '/session').catch(() => null);
  if (!s) return 'down';
  // On another address (pages.dev…), Potluck's login does not work: go to Popote's address on its domain.
  if (s.enabled && s.login && !sameDomain(s.login) && !local() && s.site && new URL(s.site).origin !== location.origin) {
    location.replace(s.site + '/' + location.hash); return 'away';
  }
  if (!(s.login && sameDomain(s.login)) && !(local() && s.email)) s.enabled = false;
  const back = new URLSearchParams(location.search);
  if (back.has('pl')) history.replaceState(null, '', location.pathname + location.hash); // back from Potluck without a session
  else if (s.enabled && s.login && !s.email && !sessionStorage.getItem('popote-pl')) {
    sessionStorage.setItem('popote-pl', '1'); location.replace(loginUrl(s, true)); return 'away';
  }
  // Logged in: without a lang cookie, the language chosen on the account (on another device) wins over the browser's.
  if (s.email && choose(s.lang) !== lang()) await useLang(choose(s.lang));
  session = s;
  return s;
}
/** The session already read, if any. */
export const known = (): SessionView | null => session;

/** The top bar's links: the book, the family's recipes, Explore and a new recipe; or Explore and logging in. */
export function navLinks(s: SessionView | null, here: 'mine' | 'family' | 'explore' | '' = ''): string {
  const a = (href: string, key: Parameters<typeof h>[0], on: boolean) => `<a class="l${on ? ' on' : ''}" href="${href}"${on ? ' aria-current="page"' : ''}>${h(key)}</a>`;
  if (s?.email) return a('#', 'nav.mine', here === 'mine') + (s.groups.length ? a('#family', 'nav.family', here === 'family') : '')
    + a('#explore', 'nav.explore', here === 'explore') + `<a class="btn sm gold" href="#new">${h('nav.new')}</a>`;
  return a('#explore', 'nav.explore', here === 'explore') + (s?.enabled && s.login ? `<a class="btn sm gold" href="${esc(loginUrl(s))}">${h('nav.login')}</a>` : '');
}
