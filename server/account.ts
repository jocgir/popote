// Who is signed in, and their families. The accounts are descaps.ca's shared accounts (descaps-common), kept in the
// shared database (Potluck's, binding PL); the session cookie (pl_session) is for the whole domain, so one sign-in is
// valid in every app. Popote serves sign-up and sign-in itself (server/auth.ts). A recipe belongs to an account; a
// group (a family) is a descaps group, and its active members read the recipes shared with it. An account belongs to
// a group only through a confirmed address that is an active member's email (descaps-common's accountMembers).
// Popote never changes the shared database's schema: descaps-common's migrations do, applied from Potluck.
import type { MeasuresChoice, MyGroup, SessionView } from '../shared/api.ts';
import {
  accountGroupIds,
  accountMembers,
  myGroups as memberGroups,
  appImageIds,
  imageUrl,
  isLang,
  locale,
  needsEmail,
  sessionAccount,
  sessionCookies,
  setAccountLang,
  type Lang,
  type SessionAccount,
} from 'descaps-common';
import { json, fail, now, placeholders } from './util.ts';
import { IMAGE_BASE } from './auth.ts';
import { isMeasures, type Measures } from '../shared/measures.ts';
import { readingLangs } from './translate.ts';
import type { Body, Env } from './types.ts';

export interface Account {
  id: string;
  email: string | null;
}

/** The session of this browser, with what sign-in and the account page need (its token's hash, its password), or null. */
export async function signedIn(env: Env, req: Request): Promise<SessionAccount | null> {
  if (!env.PL) return null;
  try {
    return await sessionAccount(env.PL, req);
  } catch (e) {
    console.log('Accounts:', (e as Error).message);
    return null;
  }
}
/** The account of this browser, or null. */
export async function account(env: Env, req: Request): Promise<Account | null> {
  const s = await signedIn(env, req);
  return s && { id: s.id, email: s.email };
}
/** The signed-in account, or 401. */
export async function needAccount(env: Env, req: Request): Promise<Account> {
  return (await account(env, req)) || fail(401, 'account.loginRequired');
}

/** The ids of the account's groups. */
export async function groupIds(env: Env, a: Account | null): Promise<string[]> {
  return a && env.PL ? accountGroupIds(env.PL, a.id) : [];
}
/** The account's groups (where one of its confirmed addresses is an active member) with their names, sorted, and
 *  whether it manages each one (descaps-common's myGroups). */
export async function myGroups(env: Env, a: Account, lang: Lang): Promise<MyGroup[]> {
  if (!env.PL) return [];
  return (await memberGroups(env.PL, a))
    .map(g => ({ id: g.id, name: g.name, admin: g.admin }))
    .sort((x, y) => x.name.localeCompare(y.name, locale(lang)));
}
/** The names of some groups, by id. */
export async function groupNames(env: Env, ids: string[]): Promise<Record<string, string>> {
  if (!ids.length || !env.PL) return {};
  const r = await env.PL.prepare(`SELECT id, name FROM groups WHERE id IN (${placeholders(ids.length)})`)
    .bind(...ids)
    .all<MyGroup>();
  return Object.fromEntries(r.results.map(g => [g.id, g.name]));
}
/** The name new recipes are signed with: the account's name in its groups (the most used), else its email's start. */
export async function displayName(env: Env, a: Account): Promise<string> {
  const counts = new Map<string, number>();
  for (const m of env.PL ? await accountMembers(env.PL, a.id) : [])
    if (m.name?.trim()) counts.set(m.name.trim(), (counts.get(m.name.trim()) || 0) + 1);
  const best = [...counts].sort((x, y) => y[1] - x[1])[0]?.[0];
  return best || (a.email ? a.email.split('@')[0] : '') || '?';
}

/** Sign-up and sign-in are offered: the shared database is bound and the accounts' secret is set. */
export const accountsOn = (env: Env): boolean => !!(env.PL && env.ACCOUNTS_SECRET);

/** GET /api/session */
export async function sessionView(env: Env, req: Request, lang: Lang): Promise<Response> {
  const out: SessionView = {
    enabled: accountsOn(env),
    login: accountsOn(env) ? '#signin' : null,
    site: env.POPOTE_URL || null,
    signedIn: false,
    account: null,
    email: null,
    name: null,
    lang: null,
    password: false,
    needsEmail: false,
    image: null,
    groups: [],
    reading: [],
    measures: 'recipe',
  };
  const a = await signedIn(env, req);
  if (!a || !env.PL) return json(out);
  out.signedIn = true;
  out.account = a.id;
  out.email = a.email;
  out.name = await displayName(env, a);
  out.lang = a.lang;
  out.password = a.password;
  out.needsEmail = await needsEmail(env.PL, a.id);
  out.groups = await myGroups(env, a, lang);
  out.reading = await readingLangs(env, a.id);
  out.measures = await measuresOf(env, a.id);
  const image = (await appImageIds(env.PL, [a.id], 'popote'))[a.id];
  out.image = image ? imageUrl(IMAGE_BASE, image) : null;
  const r = json(out);
  // The session was just extended (once a day): its cookie is set again for as long.
  if (a.refresh) for (const c of sessionCookies(req, a.token, env.COOKIE_DOMAIN)) r.headers.append('set-cookie', c);
  return r;
}
/** PUT /api/lang: keeps the language chosen on the account, so it follows the person to their other devices and apps. */
export async function saveLang(env: Env, req: Request, b: Body): Promise<Response> {
  const a = await needAccount(env, req);
  if (!isLang(b.lang)) fail(400, 'request.badLang');
  if (env.PL) await setAccountLang(env.PL, a.id, b.lang);
  return json({ ok: true });
}

/** The measures an account wants to see recipes in; as written until it chooses. */
async function measuresOf(env: Env, accountId: string): Promise<Measures> {
  const r = await env.DB.prepare('SELECT measures FROM preferences WHERE account_id=?').bind(accountId).first<{ measures: string }>();
  return isMeasures(r?.measures) ? r.measures : 'recipe';
}
/** PUT /api/measures { measures }: « My measures », on the account page. */
export async function saveMeasures(env: Env, req: Request, b: Body): Promise<Response> {
  const a = await needAccount(env, req);
  if (!isMeasures(b.measures)) return fail(400, 'request.badMeasures');
  await env.DB.prepare(`INSERT INTO preferences (account_id, measures, updated) VALUES (?,?,?)
    ON CONFLICT (account_id) DO UPDATE SET measures=excluded.measures, updated=excluded.updated`)
    .bind(a.id, b.measures, now())
    .run();
  return json({ measures: b.measures } satisfies MeasuresChoice);
}
