// One login for every app of the domain: Popote reads Potluck's session (cookie pl_session, set for the whole
// domain) in Potluck's database (binding PL). A recipe belongs to an account; a group (a family) is a Potluck
// group, and its active members read the recipes shared with it. Popote writes nothing in Potluck's database but
// the account's chosen language (descaps-common's setAccountLang).
import type { MyGroup, SessionView } from '../shared/api.ts';
import { accountLang, isLang, locale, setAccountLang, type Lang } from 'descaps-common';
import { json, fail, placeholders } from './util.ts';
import type { Body, Env } from './types.ts';

const COOKIE = 'pl_session', SESSION_DAYS = 180;

async function sha256(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}
/** Every pl_session value of the request (a browser may send two, one per domain level). */
function sessionTokens(req: Request): string[] {
  return (req.headers.get('cookie') || '').split(';').map(p => p.trim()).filter(p => p.startsWith(COOKIE + '='))
    .map(p => { try { return decodeURIComponent(p.slice(COOKIE.length + 1)); } catch { return ''; } }).filter(Boolean);
}

export interface Account { id: string; email: string | null }
/** The Potluck account of this browser, or null. */
export async function account(env: Env, req: Request): Promise<Account | null> {
  if (!env.PL) return null;
  try {
    for (const t of sessionTokens(req)) {
      const s = await env.PL.prepare('SELECT account_id, seen FROM sessions WHERE hash=?').bind(await sha256(t)).first<{ account_id: string; seen: string }>();
      if (!s || Date.parse(s.seen) < Date.now() - SESSION_DAYS * 86400000) continue;
      const a = await env.PL.prepare('SELECT id, email FROM accounts WHERE id=?').bind(s.account_id).first<Account>();
      if (a) return a;
    }
  } catch (e) { console.log('Potluck:', (e as Error).message); }
  return null;
}
/** The logged-in account, or 401. */
export async function needAccount(env: Env, req: Request): Promise<Account> {
  return await account(env, req) || fail(401, 'account.loginRequired');
}

interface Membership { group_id: string; name: string }
/** The account's active memberships: by its link (account_id) or its confirmed email, like Potluck does. */
async function memberships(env: Env, a: Account): Promise<Membership[]> {
  if (!env.PL) return [];
  return (await env.PL.prepare('SELECT group_id, name FROM members WHERE active=1 AND (account_id=?1 OR (email IS NOT NULL AND email=?2))')
    .bind(a.id, a.email).all<Membership>()).results;
}
/** The ids of the account's groups. */
export async function groupIds(env: Env, a: Account | null): Promise<string[]> {
  return a ? [...new Set((await memberships(env, a)).map(m => m.group_id))] : [];
}
/** The account's groups with their names, sorted. */
export async function myGroups(env: Env, a: Account, lang: Lang): Promise<MyGroup[]> {
  const ids = await groupIds(env, a);
  if (!ids.length || !env.PL) return [];
  return (await env.PL.prepare(`SELECT id, name FROM groups WHERE id IN (${placeholders(ids.length)})`).bind(...ids).all<MyGroup>()).results
    .sort((x, y) => x.name.localeCompare(y.name, locale(lang)));
}
/** The names of some groups, by id. */
export async function groupNames(env: Env, ids: string[]): Promise<Record<string, string>> {
  if (!ids.length || !env.PL) return {};
  const r = await env.PL.prepare(`SELECT id, name FROM groups WHERE id IN (${placeholders(ids.length)})`).bind(...ids).all<MyGroup>();
  return Object.fromEntries(r.results.map(g => [g.id, g.name]));
}
/** The name new recipes are signed with: the account's name in its groups (the most used), else its email's start. */
export async function displayName(env: Env, a: Account): Promise<string> {
  const counts = new Map<string, number>();
  for (const m of await memberships(env, a)) if (m.name?.trim()) counts.set(m.name.trim(), (counts.get(m.name.trim()) || 0) + 1);
  const best = [...counts].sort((x, y) => y[1] - x[1])[0]?.[0];
  return best || (a.email ? a.email.split('@')[0] : '') || '?';
}

/** GET /api/session */
export async function sessionView(env: Env, req: Request, lang: Lang): Promise<Response> {
  const out: SessionView = { enabled: !!env.PL, login: env.POTLUCK_URL || null, site: env.POPOTE_URL || null, email: null, name: null, lang: null, groups: [] };
  const a = await account(env, req);
  if (!a || !env.PL) return json(out);
  out.email = a.email;
  out.name = await displayName(env, a);
  out.lang = await accountLang(env.PL, a.id).catch(() => null);
  out.groups = await myGroups(env, a, lang);
  return json(out);
}
/** PUT /api/lang: keeps the language chosen on the account, so it follows the person to their other devices and apps. */
export async function saveLang(env: Env, req: Request, b: Body): Promise<Response> {
  const a = await needAccount(env, req);
  if (!isLang(b.lang)) fail(400, 'request.badLang');
  if (env.PL) await setAccountLang(env.PL, a.id, b.lang);
  return json({ ok: true });
}
