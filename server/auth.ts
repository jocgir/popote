// Sign-up and sign-in, served by Popote itself, and « My account », with descaps-common's shared accounts: the same
// accounts, sessions and codes as every app of descaps.ca, in Popote's own pages and emails.
//
// - An address entered: an account with a password signs in with it; any other address (known or new) gets a 6-digit
//   code by email, and entering it signs in, or creates the account (which may choose a password at that step).
// - A forgotten password: a reset code and a new password. It never signs in: the person then signs in with it.
// - « My account » is descaps-common's page and handler, the same in every app: addresses, password, language,
//   images and « Sign out of all my devices ». Popote only mounts it under /api/account and emails its codes.
// Locally (DEV=1) without a saved mail key, nothing is emailed: the code comes back as `devCode`, shown on the page.
import {
  accountApi, accountsConfig, accountMail, finishReset, finishSignIn, openSession, passwordSignIn, sendAccountMail, sessionCookies,
  signOut, startReset, startSignIn, type AccountsConfig, type CodePurpose, type Lang
} from 'descaps-common';
import type { CodeSent, SignedIn, SignInStart } from '../shared/api.ts';
import { t } from './i18n.ts';
import { json, fail } from './util.ts';
import type { Body, Env } from './types.ts';

const config = (env: Env): AccountsConfig => accountsConfig(env.PL, env.ACCOUNTS_SECRET, env.DEV === '1');
const ip = (req: Request): string | null => req.headers.get('cf-connecting-ip');
const withCookies = (r: Response, cookies: string[]): Response => { for (const c of cookies) r.headers.append('set-cookie', c); return r; };

const esc = (s: string): string => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** Emails a code in Popote's frame (its name in the person's language, its colours). Locally, without a mail key,
 *  nothing is sent and the code is returned to show on the page. */
async function mailCode(cfg: AccountsConfig, req: Request, lang: Lang, purpose: CodePurpose, to: string, code: string): Promise<CodeSent> {
  const app = t(lang, 'mail.appName'), host = new URL(req.url).host;
  const mail = accountMail(purpose, { code, app, host }, lang);
  const html = `<div style="background:#fffaf3;padding:24px 12px;font-family:'Nunito Sans',system-ui,sans-serif;color:#2e1a0f">`
    + `<div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #efdccb;border-radius:18px;overflow:hidden">`
    + `<div style="background:#b8461f;color:#fff;padding:16px 22px;font:700 24px Fredoka,'Nunito Sans',sans-serif">${esc(app)}</div>`
    + `<div style="padding:8px 22px 18px;font-size:16px;line-height:1.5">${mail.html}</div></div>`
    + `<p style="text-align:center;color:#7d6252;font-size:13px;margin:14px 0 0">${esc(host)}</p></div>`;
  const sent = await sendAccountMail(cfg, to, { ...mail, html }, app);
  return sent.simulated ? { ok: true, devCode: code } : { ok: true };
}
/** Signs this browser in to an account: a new session, its cookie (for the whole domain on descaps.ca). */
async function startSession(env: Env, req: Request, cfg: AccountsConfig, accountId: string, body: object): Promise<Response> {
  const s = await openSession(cfg.db, req, accountId);
  await s.stmt.run();
  return withCookies(json(body), sessionCookies(req, s.token, env.COOKIE_DOMAIN));
}

/** POST /api/auth/start { email }: a password to enter, or a code emailed (sign-in or sign-up). */
export async function authStart(env: Env, req: Request, b: Body, lang: Lang): Promise<Response> {
  const cfg = config(env);
  const r = await startSignIn(cfg, { email: b.email, ip: ip(req) });
  if (r.method === 'password') return json({ method: 'password' } satisfies SignInStart);
  const sent = await mailCode(cfg, req, lang, 'signin', r.email, r.code);
  return json({ method: 'code', known: r.known, ...(sent.devCode ? { devCode: sent.devCode } : {}) } satisfies SignInStart);
}
/** POST /api/auth/code { email, code, password? }: signs in, or creates the account (with a password if one is chosen). */
export async function authCode(env: Env, req: Request, b: Body): Promise<Response> {
  const cfg = config(env);
  const r = await finishSignIn(cfg, { email: b.email, code: b.code, password: b.password || undefined });
  return startSession(env, req, cfg, r.accountId, { ok: true, created: r.created } satisfies SignedIn);
}
/** POST /api/auth/password { email, password } */
export async function authPassword(env: Env, req: Request, b: Body): Promise<Response> {
  const cfg = config(env);
  const r = await passwordSignIn(cfg, { email: b.email, password: b.password, ip: ip(req) });
  return startSession(env, req, cfg, r.accountId, { ok: true, created: false } satisfies SignedIn);
}
/** POST /api/auth/reset { email }: a reset code, for an account with a password. The answer is the same either way,
 *  so that nobody learns which addresses have an account. */
export async function authReset(env: Env, req: Request, b: Body, lang: Lang): Promise<Response> {
  const cfg = config(env);
  const r = await startReset(cfg, { email: b.email, ip: ip(req) });
  return json(r ? await mailCode(cfg, req, lang, 'reset', r.email, r.code) : { ok: true } satisfies CodeSent);
}
/** POST /api/auth/reset/finish { email, code, password }: the new password. Nobody is signed in, and every session
 *  of the account ends. */
export async function authResetFinish(env: Env, req: Request, b: Body): Promise<Response> {
  await finishReset(config(env), { email: b.email, code: b.code, password: b.password });
  return json({ ok: true });
}
/** POST /api/auth/signout: descaps-common's handler. It deletes this browser's sessions and removes the cookie for the
 *  whole domain and for this host, so the person is signed out of every app of descaps.ca. */
export function authSignOut(env: Env, req: Request): Promise<Response> {
  return signOut(env.PL, req, env.COOKIE_DOMAIN);
}

/** Where « My account »'s images are served (accountApi's GET /images/:id). */
export const IMAGE_BASE = '/api/account/images';

/** /api/account…: « My account », descaps-common's handler (addresses, password, language, images, signing out of
 *  every device). `path` is what follows /api/account; codes are emailed in Popote's frame, in the request's language. */
export async function accountRoute(env: Env, req: Request, path: string, body: Body, lang: Lang): Promise<Response> {
  const cfg = config(env);
  const r = await accountApi(cfg, req, {
    app: 'popote', path, body, domain: env.COOKIE_DOMAIN ?? null, imageBase: IMAGE_BASE, ip: ip(req),
    sendCode: async (purpose, to, code) => {
      const sent = await mailCode(cfg, req, lang, purpose, to, code);
      return sent.devCode ? { devCode: sent.devCode } : {};
    }
  });
  return r ?? fail(404, 'request.notFound');
}
