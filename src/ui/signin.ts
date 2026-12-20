// Signing in and signing up (#signin[&back=…]), in Popote itself, with descaps.ca's shared accounts:
//   1. an email address;
//   2. its password, when the account has one; else a 6-digit code sent to it (a new address: the code creates the
//      account, which may choose a password at that step);
//   « Forgot password »: a reset code and a new password, then signing in with it.
// Once signed in, the page goes back to where it was (back=…). Locally, without a mail key, the code is shown.
import type { CodeSent, SessionView, SignedIn, SignInStart } from '../../shared/api.ts';
import { $, app, esc, toast, val } from './dom.ts';
import { api } from './api.ts';
import { top, footer, fatal } from './layout.ts';
import { getSession, navLinks, forget } from './session.ts';
import { go } from './nav.ts';
import { h, tx } from './lang.ts';

type Step = { kind: 'email' } | { kind: 'password' } | { kind: 'code'; known: boolean; devCode?: string } | { kind: 'reset'; devCode?: string };
/** The address being signed in, kept while the steps change (and across a change of language): a new visit to the
 *  page starts again at the address step (the address stays, editable), and signing in forgets it. */
let email = '';
let step: Step = { kind: 'email' };
/** When the step was set: a code step left for longer than a code lives starts over. */
let stepAt = 0;
const CODE_MS = 10 * 60000;

const back = (): string => new URLSearchParams(location.hash.slice(1)).get('back') || '';
const devHint = (code?: string): string => code ? `<p class="hint dev">${h('signin.devCode', { code })}</p>` : '';
const pw = (id: string, label: Parameters<typeof h>[0], auto: string, hint = ''): string =>
  `<label class="f" for="${id}">${h(label)}</label><input id="${id}" type="password" autocomplete="${auto}" minlength="8" maxlength="200">${hint}`;
const codeInput = (): string => `<label class="f" for="code">${h('signin.code')}</label>
  <input id="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="7" pattern="[0-9 ]*" required>`;

/**
 * A form's submit: the button waits, the error (in the page's language) shows under the form.
 * Enter submits too.
 */
export function onSubmit(form: HTMLFormElement, fn: () => Promise<void>): void {
  form.onsubmit = async e => {
    e.preventDefault();
    const btn = form.querySelector<HTMLButtonElement>('button[type=submit]'), err = form.querySelector('.err');
    if (btn) btn.disabled = true;
    if (err) err.textContent = '';
    try { await fn(); } catch (x) { if (err) err.textContent = (x as Error).message; } finally { if (btn) btn.disabled = false; }
  };
}

/** Signed in: the session is read again, and the page goes back to where it was. */
async function done(created: boolean): Promise<void> {
  forget();
  email = ''; step = { kind: 'email' };
  if (created) toast(tx('signin.welcome'));
  go(back());
}

function draw(s: SessionView): void {
  stepAt = Date.now();
  let body = '';
  if (step.kind === 'email') {
    body = `<p class="hint">${h('signin.intro')}</p>
      <label class="f" for="email">${h('signin.email')}</label><input id="email" type="email" autocomplete="email" required value="${esc(email)}">
      <button class="btn big mt" type="submit">${h('signin.continue')}</button>`;
  } else if (step.kind === 'password') {
    body = `<p class="hint"><b>${esc(email)}</b></p>${pw('password', 'signin.password', 'current-password')}
      <button class="btn big mt" type="submit">${h('signin.submit')}</button>
      <p class="row mt"><button class="link" type="button" id="forgot">${h('signin.forgot')}</button></p>`;
  } else if (step.kind === 'code') {
    body = `<p class="hint">${h('signin.codeSent', { email })}</p>${devHint(step.devCode)}${codeInput()}
      ${step.known ? '' : `<p class="hint mt">${h('signin.newAccount')}</p>${pw('password', 'signin.choosePassword', 'new-password', `<p class="hint">${h('signin.choosePasswordHint')}</p>`)}`}
      <button class="btn big mt" type="submit">${h(step.known ? 'signin.submit' : 'signin.create')}</button>
      <p class="row mt"><button class="link" type="button" id="resend">${h('signin.resend')}</button></p>`;
  } else {
    body = `<p class="hint">${h('signin.resetSent', { email })}</p>${devHint(step.devCode)}${codeInput()}
      ${pw('password', 'signin.newPassword', 'new-password', `<p class="hint">${h('signin.choosePasswordHint')}</p>`)}
      <button class="btn big mt" type="submit">${h('signin.resetSubmit')}</button>`;
  }
  const title = step.kind === 'reset' ? 'signin.resetTitle' : 'signin.title';
  document.title = `${tx(title)} · ${tx('layout.appName')}`;
  app.innerHTML = top(navLinks(s)) + `<main class="wrap narrow"><form class="card auth" id="auth" novalidate><h1>${h(title)}</h1>${body}
    <p class="err" role="alert"></p>
    ${step.kind === 'email' ? '' : `<p class="row mt"><button class="link" type="button" id="other">${h('signin.otherEmail')}</button></p>`}</form></main>${footer()}`;
  const form = $<HTMLFormElement>('#auth'), again = () => draw(s);
  $<HTMLInputElement>('#email, #code, #password', form)?.focus();
  const other = $('#other', form);
  if (other) other.onclick = () => { step = { kind: 'email' }; again(); };

  if (step.kind === 'email') onSubmit(form, async () => {
    email = val('#email').trim().toLowerCase();
    const r = await api<SignInStart>('POST', '/auth/start', { email });
    step = r.method === 'password' ? { kind: 'password' } : { kind: 'code', known: r.known, devCode: r.devCode };
    again();
  });
  else if (step.kind === 'password') {
    onSubmit(form, async () => { await api<SignedIn>('POST', '/auth/password', { email, password: val('#password') }); await done(false); });
    $('#forgot', form).onclick = async () => {
      const err = $('.err', form);
      try { const r = await api<CodeSent>('POST', '/auth/reset', { email }); step = { kind: 'reset', devCode: r.devCode }; again(); }
      catch (x) { err.textContent = (x as Error).message; }
    };
  } else if (step.kind === 'code') {
    const known = step.known;
    onSubmit(form, async () => {
      const password = known ? '' : val('#password');
      const r = await api<SignedIn>('POST', '/auth/code', { email, code: val('#code'), ...(password ? { password } : {}) });
      await done(r.created);
    });
    $('#resend', form).onclick = async () => {
      const err = $('.err', form);
      try {
        const r = await api<SignInStart>('POST', '/auth/start', { email });
        step = r.method === 'password' ? { kind: 'password' } : { kind: 'code', known: r.known, devCode: r.devCode };
        again(); toast(tx('signin.resent'));
      } catch (x) { err.textContent = (x as Error).message; }
    };
  } else onSubmit(form, async () => {
    await api('POST', '/auth/reset/finish', { email, code: val('#code'), password: val('#password') });
    step = { kind: 'password' }; again(); toast(tx('signin.resetDone'), 4000);
  });
}

export async function viewSignIn(): Promise<void> {
  const s = await getSession();
  if (s === 'away') return;
  if (s === 'down') { fatal(tx('common.serverDown')); return; }
  if (s.signedIn) { go(back()); return; }
  if (!s.enabled) { fatal(tx('home.noLogin'), navLinks(s)); return; }
  // The steps go on only while the form is on screen (e.g. a change of language draws it again): coming back to the
  // page, after signing out or leaving it, starts at the address, which can then be changed.
  if (!document.getElementById('auth') || Date.now() - stepAt > CODE_MS) step = { kind: 'email' };
  draw(s);
}
