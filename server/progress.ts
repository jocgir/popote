// How far an account is in the recipes it is cooking, so that a recipe started on one device goes on on another. Only
// the account itself reads or writes it, never the people the recipe is shared with, and only for a recipe it may read.
//
// The server merges nothing: it does not have the lines as each device shows them (another language). It keeps one row
// per recipe and account, with a version. A device sends its copy with the version it started from; when another device
// came first, it gets that copy back, merges (shared/progress.ts, mergeProgress) and sends again.
import { ACCOUNT_HEADER, type ProgressView } from '../shared/api.ts';
import { KEEP, cleanProgress, lastChange, type Progress } from '../shared/progress.ts';
import { fail, json } from './util.ts';
import { needAccount, type Account } from './account.ts';
import { reach, readRecipe } from './sharing.ts';
import type { Body, Env } from './types.ts';

interface Row {
  version: number;
  data: string;
}

/**
 * The account the page is signed in to, as it says itself (ACCOUNT_HEADER). The session's cookie may have changed since the page was
 * drawn (signed out and in again in another tab, or another app): the ticks of one must not go to the other.
 */
async function sameAccount(env: Env, req: Request): Promise<Account> {
  const me = await needAccount(env, req);
  return me.id === req.headers.get(ACCOUNT_HEADER) ? me : fail(401, 'account.loginRequired');
}
const kept = (env: Env, id: string, me: Account, now: number): Promise<Row | null> =>
  env.DB.prepare('SELECT version, data FROM cooking_progress WHERE recipe_id=? AND account=? AND changed>?')
    .bind(id, me.id, now - KEEP)
    .first<Row>();
const view = (now: number, row: Row | null): ProgressView => ({
  now,
  version: row?.version ?? 0,
  progress: row ? (JSON.parse(row.data) as Progress) : null,
});

/**
 * GET /api/recipes/:id/progress?since=<version>: what the account has ticked on its devices. Asked every few
 * seconds while cooking: nothing new since that version is told at once, without looking up who may read the recipe.
 */
export async function progressView(env: Env, req: Request, id: string): Promise<Response> {
  const me = await sameAccount(env, req);
  const now = Date.now(),
    row = await kept(env, id, me, now);
  if (!row || String(row.version) === new URL(req.url).searchParams.get('since'))
    return json({ now, version: row?.version ?? 0 } satisfies ProgressView);
  await readRecipe(env, id, me, await reach(env, me));
  return json(view(now, row));
}

/**
 * PUT /api/recipes/:id/progress { since, progress }: keeps it if `since` is still the version kept; else the
 * answer has the other device's copy (`progress`), and nothing was changed.
 */
export async function saveProgress(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const me = await sameAccount(env, req);
  const now = Date.now(),
    since = Number.isSafeInteger(b.since) ? (b.since as number) : 0,
    p = cleanProgress(b.progress, now) ?? fail(400, 'request.badJson');
  await readRecipe(env, id, me, await reach(env, me));
  const old = now - KEEP,
    changed = lastChange(p);
  // Sent late, by a device offline for two days: already forgotten.
  if (changed <= old) return json({ now, version: 0 } satisfies ProgressView);
  const version = Math.max(now, since + 1);
  const save = env.DB.prepare(`INSERT INTO cooking_progress (recipe_id, account, version, changed, data) VALUES (?1,?2,?3,?4,?5)
    ON CONFLICT(recipe_id, account) DO UPDATE SET version=excluded.version, changed=excluded.changed, data=excluded.data
    WHERE cooking_progress.version=?6 OR cooking_progress.changed<=?7`).bind(id, me.id, version, changed, JSON.stringify(p), since, old);
  // A recipe being started: the time to forget everybody's old ones. The table only has the last two days' in it.
  const [saved] = await env.DB.batch([save, ...(since ? [] : [env.DB.prepare('DELETE FROM cooking_progress WHERE changed<=?').bind(old)])]);
  return json(saved.meta.changes ? ({ now, version } satisfies ProgressView) : view(now, await kept(env, id, me, now)));
}
