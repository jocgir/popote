// Who is signed in: the session, read once per page load (GET /api/session), and the top bar's links.
// The accounts are descaps.ca's shared accounts: Popote serves sign-up and sign-in itself (#signin, signin.ts) and the
// account page (#account, account.ts). The session cookie is for the whole domain, so a sign-in in another app of
// descaps.ca is valid here too.
import { signOut } from 'descaps-common/ui/signin';
import type { SessionView } from '../../shared/api.ts';
import { api } from './api.ts';
import { app, esc } from './dom.ts';
import { go } from './nav.ts';
import { h, lang, choose, useLang } from './lang.ts';

let session: SessionView | null = null;
/** Popote's sign-in page, coming back to this page once signed in. */
export const loginUrl = (s?: SessionView | null): string => {
  const here = location.hash.slice(1);
  return (s?.login || '#signin') + (here && !/^(signin|account)\b/.test(here) ? '&back=' + encodeURIComponent(here) : '');
};
/** The session's cookie is for the shared domain (descaps.ca): on another address (pages.dev), go to Popote's own. */
const sameDomain = (url: string): boolean => {
  const tail = (x: string) => x.split('.').slice(-2).join('.');
  try { return tail(new URL(url).hostname) === tail(location.hostname); } catch { return false; }
};
/** Locally (npm run dev), the page stays where it is. */
const local = (): boolean => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

/**
 * The session: 'down' when the API does not answer, 'away' when the page is leaving (to Popote's own address, or to
 * the account page), else the session (its `email` is null when nobody is signed in).
 */
export async function getSession(): Promise<SessionView | 'down' | 'away'> {
  if (session) return session;
  const s = await api<SessionView>('GET', '/session').catch(() => null);
  if (!s) return 'down';
  if (s.site && !local() && !sameDomain(s.site) && new URL(s.site).origin !== location.origin) {
    location.replace(s.site + '/' + location.hash); return 'away';
  }
  // Signed in: without a lang cookie, the language chosen on the account (on another device) wins over the browser's.
  if (s.signedIn && choose(s.lang) !== lang()) await useLang(choose(s.lang));
  session = s;
  // An old account without a confirmed address: first, add one (the account page says why).
  if (s.signedIn && s.needsEmail && !/^#(account|signin)\b/.test(location.hash)) { location.hash = 'account'; return 'away'; }
  return s;
}
/** The session already read, if any. */
export const known = (): SessionView | null => session;
/** Forgets the session read: the next getSession() asks again (after signing in or out, or a change on the account). */
export const forget = (): void => { session = null; };

/** Signs out of every app of descaps.ca (the server removes the cookie for the whole domain and this host), then home. */
export async function signOutNow(): Promise<void> {
  await signOut('/api/auth');
  session = null;
  go('');
}
// Every « Sign out » (the account menu's, the account page's): one handler.
// The account menu closes on a click elsewhere.
app.addEventListener('click', e => {
  const t = e.target as Element;
  for (const m of document.querySelectorAll<HTMLDetailsElement>('details.menu[open]')) if (!m.contains(t)) m.open = false;
  if (!t.closest('[data-signout]')) return;
  e.preventDefault();
  signOutNow();
});

/** « Manage the group », for each group the account manages (its other groups get no link). */
const managed = (s: SessionView): string => s.groups.filter(g => g.admin)
  .map(g => `\n    <a class="mi" href="#manage=${encodeURIComponent(g.id)}">${h('nav.manageGroup', { name: g.name })}</a>`).join('');

/** The account menu of the top bar: the account's image for Popote (if any), who is signed in, My account, « Waiting
 *  translations », « Review categories », « Manage the group » for each group it manages, Sign out. */
function accountMenu(s: SessionView, on: boolean): string {
  const face = s.image ? `<img class="face" src="${esc(s.image)}" alt="" width="28" height="28">` : '';
  return `<details class="menu"><summary class="l${on ? ' on' : ''}${face ? ' has-face' : ''}" aria-label="${h('nav.accountMenu')}">${face}${h('nav.account')}</summary>
    <div class="pop">${s.email ? `<p class="who">${esc(s.email)}</p>` : ''}
    <a class="mi" href="#account"${on && /^#account\b/.test(location.hash) ? ' aria-current="page"' : ''}>${h('nav.account')}</a>
    <a class="mi" href="#translations">${h('queue.title')}</a>
    <a class="mi" href="#review">${h('review.title')}</a>${managed(s)}
    <button class="mi" type="button" data-signout>${h('nav.signOut')}</button></div></details>`;
}

/** The top bar's links: the recipes, Explore, a new recipe and the account menu; or Explore and signing in. */
export function navLinks(s: SessionView | null, here: 'recipes' | 'explore' | 'account' | '' = ''): string {
  const a = (href: string, key: Parameters<typeof h>[0], on: boolean) => `<a class="l${on ? ' on' : ''}" href="${href}"${on ? ' aria-current="page"' : ''}>${h(key)}</a>`;
  if (s?.email) return a('#', 'nav.recipes', here === 'recipes') + a('#explore', 'nav.explore', here === 'explore')
    + `<a class="btn sm gold" href="#new">${h('nav.new')}</a>` + accountMenu(s, here === 'account');
  if (s?.signedIn) return a('#explore', 'nav.explore', here === 'explore') + accountMenu(s, here === 'account');
  return a('#explore', 'nav.explore', here === 'explore') + (s?.enabled ? `<a class="btn sm gold" href="${esc(loginUrl(s))}">${h('nav.login')}</a>` : '');
}
