// The account page (#account): the account's addresses (add one and confirm it by its code, make one primary, remove
// one) and its password (choose one, or change it), and signing out. An address counts for the families only once
// confirmed. An old account without any address is sent here first, to add one.
import type { AccountView } from '../../shared/api.ts';
import { $, $$, app, esc, toast, val } from './dom.ts';
import { api } from './api.ts';
import { top, footer, fatal } from './layout.ts';
import { getSession, navLinks, forget, loginUrl } from './session.ts';
import { go, redraw } from './nav.ts';
import { onSubmit } from './signin.ts';
import { h, tx } from './lang.ts';

/** Locally, without a mail key, the codes of the addresses being added (not emailed). */
const devCodes = new Map<string, string>();

/** After a change: the session is read again (primary address, groups), and the page drawn again. */
const refresh = (): void => { forget(); redraw(); };

export async function viewAccount(): Promise<void> {
  const s = await getSession();
  if (s === 'away') return;
  if (s === 'down') { fatal(tx('common.serverDown')); return; }
  if (!s.signedIn) { go(loginUrl(s).slice(1)); return; }
  let v: AccountView;
  try { v = await api<AccountView>('GET', '/account'); } catch (e) { fatal((e as Error).message, navLinks(s)); return; }
  document.title = `${tx('account.title')} · ${tx('layout.appName')}`;

  const emails = v.emails.map(e => `<li><span class="addr">${esc(e.email)}</span>${e.primary ? `<span class="tag fam">${h('account.primary')}</span>`
    : `<button class="btn sm ghost" type="button" data-primary="${esc(e.email)}">${h('account.makePrimary')}</button>
       <button class="btn sm ghost" type="button" data-remove="${esc(e.email)}">${h('account.remove')}</button>`}</li>`).join('');
  const pending = v.pending.map(p => `<li><span class="addr">${esc(p)}</span><span class="tag">${h('account.pending')}</span>
    ${devCodes.has(p) ? `<p class="hint dev" style="flex-basis:100%">${h('signin.devCode', { code: devCodes.get(p)! })}</p>` : ''}
    <form data-confirm="${esc(p)}"><input type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="7" aria-label="${h('signin.code')}" placeholder="${h('signin.code')}" required>
    <button class="btn sm" type="submit">${h('account.confirm')}</button></form><p class="err" role="alert" style="flex-basis:100%"></p></li>`).join('');

  app.innerHTML = top(navLinks(s, 'account')) + `<main class="wrap narrow"><h1>${h('account.title')}</h1>
    ${v.needsEmail ? `<p class="notice mt" role="status">${h('account.needsEmail')}</p>` : ''}
    <section class="card mt"><h2>${h('account.emails')}</h2><p class="hint">${h('account.emailsHint')}</p>
      <ul class="emails">${emails}${pending}</ul><p class="err" id="emailsErr" role="alert"></p>
      <form id="add" class="mt" novalidate><label class="f" for="newEmail">${h('account.add')}</label>
        <div class="copy"><input id="newEmail" type="email" autocomplete="email" required><button class="btn" type="submit">${h('account.addButton')}</button></div>
        <p class="err" role="alert"></p></form></section>
    <section class="card mt"><h2>${h('account.password')}</h2><p class="hint">${h(v.password ? 'account.passwordOn' : 'account.passwordOff')}</p>
      <form id="pw" novalidate>
        ${v.password ? `<label class="f" for="current">${h('account.current')}</label><input id="current" type="password" autocomplete="current-password">` : ''}
        <label class="f" for="newPw">${h('account.newPassword')}</label><input id="newPw" type="password" autocomplete="new-password" minlength="8" maxlength="200">
        <p class="hint">${h('account.passwordHint')}</p>
        <button class="btn mt" type="submit">${h(v.password ? 'account.changePassword' : 'account.setPassword')}</button><p class="err" role="alert"></p></form></section>
    <p class="mt center"><button class="btn ghost" type="button" id="signout">${h('account.signOut')}</button></p></main>${footer()}`;

  onSubmit($<HTMLFormElement>('#add'), async () => {
    const email = val('#newEmail').trim().toLowerCase();
    const r = await api<{ devCode?: string }>('POST', '/account/emails', { email });
    if (r.devCode) devCodes.set(email, r.devCode);
    toast(tx('account.codeSent', { email }), 4000);
    refresh();
  });
  for (const f of $$<HTMLFormElement>('form[data-confirm]')) onSubmit(f, async () => {
    const email = f.dataset.confirm!;
    await api('POST', '/account/emails/confirm', { email, code: $<HTMLInputElement>('input', f).value });
    devCodes.delete(email);
    toast(tx('account.confirmed'));
    refresh();
  });
  const act = async (fn: () => Promise<unknown>): Promise<void> => {
    try { await fn(); refresh(); } catch (e) { $('#emailsErr').textContent = (e as Error).message; }
  };
  for (const b of $$<HTMLButtonElement>('[data-primary]')) b.onclick = () => act(() => api('PUT', `/account/emails/${encodeURIComponent(b.dataset.primary!)}/primary`));
  for (const b of $$<HTMLButtonElement>('[data-remove]')) b.onclick = () => {
    if (confirm(tx('account.removeConfirm', { email: b.dataset.remove! }))) act(() => api('DELETE', `/account/emails/${encodeURIComponent(b.dataset.remove!)}`));
  };
  onSubmit($<HTMLFormElement>('#pw'), async () => {
    await api('PUT', '/account/password', { current: v.password ? val('#current') : undefined, password: val('#newPw') });
    toast(tx('account.passwordSaved'), 4000);
    refresh();
  });
  $('#signout').onclick = async () => {
    await api('POST', '/auth/signout').catch(() => {});
    forget();
    go('');
  };
}
