// Who reads and who edits a recipe.
//
// A recipe is read by its owner, by anyone when it is public, and by those it is shared with: any mix of whole
// Potluck groups, families of a group (Potluck's sub-groups) and people of a group (Potluck members). Separately, the
// owner chooses who may also edit it, with the same choices; editing implies reading. Editors change its content
// only: the owner alone deletes it, changes whom it is shared with or who edits it, or makes it public.
//
// Popote keeps only the ids it is shared with (recipe_shares). Who is in a group or a family is read in Potluck's
// database (binding PL, never written here) at each request, so someone who leaves a group or a family loses access,
// and a newcomer to a shared family gains it, without touching the recipes.
import type { ShareGroup, ShareKind, ShareTarget, ShareView } from '../shared/api.ts';
import { MINE, locale, type Lang } from 'descaps-common';
import { fail } from './util.ts';
import { groupNames, type Account } from './account.ts';
import type { Env, RecipeRow } from './types.ts';

export type Role = 'read' | 'edit';
const KINDS: readonly ShareKind[] = ['group', 'family', 'member'];
/** Shares per role and recipe: a group's families and a few people, with room to spare. */
export const MAX_SHARES = 100;

/** A row of recipe_shares. */
export interface ShareRow {
  role: Role;
  kind: ShareKind;
  target: string;
  group_id: string;
}

/**
 * Where the reader stands in Potluck: their groups, their member rows (one per group), and every id a share may name
 * for them (those groups, the families of those member rows, those member rows). Active members only.
 */
export interface Reach {
  groups: string[];
  members: string[];
  targets: string[];
}
const NOBODY: Reach = { groups: [], members: [], targets: [] };
const uniq = (xs: string[]): string[] => [...new Set(xs)];
/** `IN (…)` with one bound value, a JSON array: no limit on how many ids, unlike one `?` per id. */
const inJson = 'IN (SELECT value FROM json_each(?))';

export async function reach(env: Env, me: Account | null): Promise<Reach> {
  if (!me || !env.PL) return NOBODY;
  // The same membership as account.ts (by personal link or confirmed address, descaps-common), with the member rows' ids.
  const ms = (
    await env.PL.prepare(`SELECT m.id, m.group_id FROM members m WHERE m.active=1 AND ${MINE}`)
      .bind(me.id)
      .all<{ id: string; group_id: string }>()
  ).results;
  if (!ms.length) return NOBODY;
  const members = ms.map(m => m.id),
    groups = uniq(ms.map(m => m.group_id));
  const families = (
    await env.PL.prepare(`SELECT family_id FROM member_families WHERE member_id ${inJson}`)
      .bind(JSON.stringify(members))
      .all<{ family_id: string }>()
  ).results.map(f => f.family_id);
  return { groups, members, targets: uniq([...groups, ...families, ...members]) };
}

/** The SQL condition « the reader may read r », and its values: owner, public, or shared with them (either role). */
export function readable(me: Account | null, at: Reach): { where: string; binds: string[] } {
  const parts = ['r.public=1'],
    binds: string[] = [];
  if (me) {
    parts.push('r.owner=?');
    binds.push(me.id);
  }
  if (at.targets.length) {
    parts.push(`r.id IN (SELECT recipe_id FROM recipe_shares WHERE target ${inJson})`);
    binds.push(JSON.stringify(at.targets));
  }
  return { where: `(${parts.join(' OR ')})`, binds };
}
/** A recipe the reader may read, or 404 (as if it did not exist). */
export async function readRecipe(env: Env, id: string, me: Account | null, at: Reach): Promise<RecipeRow> {
  const { where, binds } = readable(me, at);
  return (
    (await env.DB.prepare(`SELECT r.* FROM recipes r WHERE r.id=? AND ${where}`)
      .bind(id, ...binds)
      .first<RecipeRow>()) || fail(404, 'recipe.notFound')
  );
}
/** The reader may edit this recipe: its owner, or someone it names as an editor. */
export async function mayEdit(env: Env, r: Pick<RecipeRow, 'id' | 'owner'>, me: Account | null, at: Reach): Promise<boolean> {
  if (!me) return false;
  if (r.owner === me.id) return true;
  return (
    !!at.targets.length &&
    !!(await env.DB.prepare(`SELECT 1 FROM recipe_shares WHERE recipe_id=? AND role='edit' AND target ${inJson}`)
      .bind(r.id, JSON.stringify(at.targets))
      .first())
  );
}
/** Of these recipes, those the reader may edit through a share (as an editor; owning one is apart): for a list's cards. */
export async function editableIds(env: Env, ids: string[], at: Reach): Promise<Set<string>> {
  if (!ids.length || !at.targets.length) return new Set();
  return new Set(
    (
      await env.DB.prepare(`SELECT DISTINCT recipe_id FROM recipe_shares WHERE role='edit' AND recipe_id ${inJson} AND target ${inJson}`)
        .bind(JSON.stringify(ids), JSON.stringify(at.targets))
        .all<{ recipe_id: string }>()
    ).results.map(x => x.recipe_id),
  );
}
/**
 * Of all that someone's own recipes are shared with, the ids that still reach someone: a group, a sub-group or an active
 * person. A share with one gone from Potluck stays in recipe_shares, but reaches nobody (as in shareViews).
 */
export async function liveTargets(env: Env, me: Account): Promise<string[]> {
  if (!env.PL) return [];
  const used = (
    await env.DB.prepare('SELECT DISTINCT s.target FROM recipe_shares s JOIN recipes r ON r.id=s.recipe_id WHERE r.owner=?')
      .bind(me.id)
      .all<{ target: string }>()
  ).results.map(s => s.target);
  if (!used.length) return [];
  const among = 'IN (SELECT value FROM json_each(?1))';
  return (
    await env.PL.prepare(`SELECT id FROM groups WHERE id ${among} UNION SELECT id FROM families WHERE id ${among}
    UNION SELECT id FROM members WHERE active=1 AND id ${among}`)
      .bind(JSON.stringify(used))
      .all<{ id: string }>()
  ).results.map(x => x.id);
}
/** Of these recipes, those shared with a sub-group or a person of this group, among the targets given (liveTargets). */
export async function partlyShared(env: Env, ids: string[], group: string, live: string[]): Promise<Set<string>> {
  if (!ids.length || !live.length) return new Set();
  return new Set(
    (
      await env.DB.prepare(`SELECT DISTINCT recipe_id FROM recipe_shares WHERE recipe_id ${inJson} AND group_id=? AND kind<>'group'
      AND target ${inJson}`)
        .bind(JSON.stringify(ids), group, JSON.stringify(live))
        .all<{ recipe_id: string }>()
    ).results.map(x => x.recipe_id),
  );
}
/** A recipe I may edit, or a refusal: 404 if I may not even read it, else 403. */
export async function editableRecipe(env: Env, id: string, me: Account): Promise<{ r: RecipeRow; owner: boolean; at: Reach }> {
  const at = await reach(env, me);
  const r = await readRecipe(env, id, me, at);
  if (!(await mayEdit(env, r, me, at))) fail(403, 'recipe.cannotEdit');
  return { r, owner: r.owner === me.id, at };
}
/** A recipe I own, or a refusal: 404 if I may not even read it, else 403 (an editor may not delete it). */
export async function ownRecipe(env: Env, id: string, me: Account): Promise<RecipeRow> {
  const r = await readRecipe(env, id, me, await reach(env, me));
  if (r.owner !== me.id) fail(403, 'recipe.ownerOnly');
  return r;
}

/** A recipe's shares, both roles. */
export const shareRows = async (env: Env, id: string): Promise<ShareRow[]> =>
  (await env.DB.prepare('SELECT role, kind, target, group_id FROM recipe_shares WHERE recipe_id=?').bind(id).all<ShareRow>()).results;

/**
 * The shares the owner chose for one role, checked: each a group they belong to, or a family or an active person of
 * such a group. Anything in a group that is not theirs is refused; a family or a person no longer in Potluck (deleted,
 * gone from the group) is dropped, so a recipe shared with someone who left can still be saved.
 */
export async function chosenShares(env: Env, mine: string[], role: Role, raw: unknown): Promise<ShareRow[]> {
  if (!Array.isArray(raw)) return [];
  const wanted = new Map<string, ShareKind>();
  for (const x of raw) {
    const t = x as Partial<ShareTarget> | null;
    if (!t || typeof t.id !== 'string' || !t.id || !KINDS.includes(t.kind as ShareKind)) fail(400, 'recipe.badShare');
    wanted.set(t.id, t.kind as ShareKind);
  }
  if (wanted.size > MAX_SHARES) fail(400, 'recipe.badShare');
  const ids = (k: ShareKind) => [...wanted].filter(([, kind]) => kind === k).map(([id]) => id);
  const out: ShareRow[] = [];
  for (const g of ids('group')) {
    if (!mine.includes(g)) fail(403, 'recipe.badGroup');
    out.push({ role, kind: 'group', target: g, group_id: g });
  }
  const inPotluck = async (kind: 'family' | 'member', list: string[]): Promise<void> => {
    if (!list.length) return;
    if (!env.PL) fail(403, 'recipe.badGroup');
    const sql =
      kind === 'family'
        ? `SELECT id, group_id FROM families WHERE id ${inJson}`
        : `SELECT id, group_id FROM members WHERE active=1 AND in_memory=0 AND id ${inJson}`;
    const found = new Map(
      (await env.PL.prepare(sql).bind(JSON.stringify(list)).all<{ id: string; group_id: string }>()).results.map(x => [x.id, x.group_id]),
    );
    for (const id of list) {
      const g = found.get(id);
      if (g === undefined) continue;
      if (!mine.includes(g)) fail(403, 'recipe.badGroup');
      out.push({ role, kind, target: id, group_id: g });
    }
  };
  await inPotluck('family', ids('family'));
  await inPotluck('member', ids('member'));
  return out;
}
/** The statements that make a recipe's shares of these roles exactly these rows. */
export const shareStmts = (env: Env, id: string, roles: Role[], rows: ShareRow[]): D1PreparedStatement[] => [
  ...roles.map(role => env.DB.prepare('DELETE FROM recipe_shares WHERE recipe_id=? AND role=?').bind(id, role)),
  ...rows
    .filter(s => roles.includes(s.role))
    .map(s =>
      env.DB.prepare('INSERT OR IGNORE INTO recipe_shares (recipe_id, role, kind, target, group_id) VALUES (?,?,?,?,?)').bind(
        id,
        s.role,
        s.kind,
        s.target,
        s.group_id,
      ),
    ),
];

/**
 * Shares as the page shows them, with their names: every share for the owner, else only those in the reader's groups
 * (one does not learn the names of a group one is not in). The ids go to the owner only, for the editor's picker. A
 * family or a person no longer in Potluck (or no longer active) is left out: it reaches nobody.
 */
export async function shareViews(
  env: Env,
  rows: ShareRow[],
  owner: boolean,
  readerGroups: string[],
  lang: Lang,
): Promise<{ readers: ShareView[]; editors: ShareView[] }> {
  const seen = owner ? rows : rows.filter(s => readerGroups.includes(s.group_id));
  const groups = await groupNames(env, uniq(seen.map(s => s.group_id)));
  const names = async (kind: 'family' | 'member'): Promise<Record<string, string>> => {
    const list = uniq(seen.filter(s => s.kind === kind).map(s => s.target));
    if (!list.length || !env.PL) return {};
    const sql =
      kind === 'family'
        ? `SELECT id, name FROM families WHERE id ${inJson}`
        : `SELECT id, name FROM members WHERE active=1 AND id ${inJson}`;
    return Object.fromEntries(
      (await env.PL.prepare(sql).bind(JSON.stringify(list)).all<{ id: string; name: string }>()).results.map(x => [x.id, x.name]),
    );
  };
  const named: Record<ShareKind, Record<string, string>> = { group: groups, family: await names('family'), member: await names('member') };
  const cmp = new Intl.Collator(locale(lang)).compare;
  const views = (role: Role): ShareView[] =>
    seen
      .filter(s => s.role === role && named[s.kind][s.target] && groups[s.group_id])
      .map(s => ({ kind: s.kind, name: named[s.kind][s.target], group: groups[s.group_id], ...(owner ? { id: s.target } : {}) }))
      .sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || cmp(a.group, b.group) || cmp(a.name, b.name));
  return { readers: views('read'), editors: views('edit') };
}

/** GET /api/share-options: my groups, each with its families and its active people (me apart), for the picker. */
export async function shareOptions(env: Env, me: Account, lang: Lang): Promise<ShareGroup[]> {
  const at = await reach(env, me);
  if (!at.groups.length || !env.PL) return [];
  const gs = JSON.stringify(at.groups),
    cmp = new Intl.Collator(locale(lang)).compare;
  const names = await groupNames(env, at.groups);
  const families = (
    await env.PL.prepare(`SELECT id, group_id, name FROM families WHERE group_id ${inJson} ORDER BY pos, name`)
      .bind(gs)
      .all<{ id: string; group_id: string; name: string }>()
  ).results;
  const people = (
    await env.PL.prepare(`SELECT id, group_id, name FROM members WHERE active=1 AND in_memory=0 AND group_id ${inJson}`)
      .bind(gs)
      .all<{ id: string; group_id: string; name: string }>()
  ).results.filter(p => !at.members.includes(p.id));
  return at.groups
    .filter(g => names[g])
    .map(g => ({
      id: g,
      name: names[g],
      families: families.filter(f => f.group_id === g).map(f => ({ id: f.id, name: f.name })),
      members: people
        .filter(p => p.group_id === g)
        .map(p => ({ id: p.id, name: p.name }))
        .sort((a, b) => cmp(a.name, b.name)),
    }))
    .sort((a, b) => cmp(a.name, b.name));
}
