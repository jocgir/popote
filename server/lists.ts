// The signed-in home page and the lists: which recipes a filter shows, their categories (tags), and one page at a time.
//
// A filter is all (the account's own recipes and those shared with it), mine, public (anyone's public recipes, the only
// one without an account), g:<group> (shared in one of the account's groups: with it, a sub-group of it or one of its
// people) or s:<sub-group> (shared with a sub-group of one of its groups, what Potluck calls a family). A list may also
// show what is not shared, among the account's own recipes only (sharing=…, notShared below). Every filter keeps to
// what the reader may read (sharing.ts). Filtering, counting and paging are done in SQL, indexed: nothing loads every
// recipe at once.
import type { Category, FilterGroup, HomeView, ListNames, ListView, RecipeFilter, RecipeSharing } from '../shared/api.ts';
import { locale, type Lang } from 'descaps-common';
import { json, fail } from './util.ts';
import { account, groupNames, type Account } from './account.ts';
import { reach, readable, editableIds, liveTargets, partlyShared, type Reach } from './sharing.ts';
import { CARD_COLUMNS, card, search, type CardRow } from './recipes.ts';
import { CARD_JOIN, TITLE, titlesFor } from './titles.ts';
import { drainLater, type Ctx } from './translations.ts';
import { photoAddress } from './photos.ts';
import type { Env } from './types.ts';

/**
 * Recipes per page of a list, by default and at most; names alone (names=1); the home page's recent row; the photos its
 * category tiles take turns showing.
 */
export const PAGE = 48,
  MAX_PAGE = 100,
  MAX_NAMES = 1000,
  RECENT = 8,
  TILE_PHOTOS = 5;
const inJson = 'IN (SELECT value FROM json_each(?))';
const SHARED = '(SELECT COUNT(*) FROM recipe_shares s WHERE s.recipe_id=r.id) shared';

/** The SQL condition of a filter, and its values. 401 without an account (but public), 400 for a filter not one's own. */
async function scope(env: Env, me: Account | null, at: Reach, raw: string | null): Promise<{ where: string; binds: string[] }> {
  const f = (raw || 'all') as RecipeFilter;
  if (f === 'public') return { where: 'r.public=1', binds: [] };
  if (!me) fail(401, 'account.loginRequired');
  if (f === 'mine') return { where: 'r.owner=?', binds: [me.id] };
  // Mine or shared with me: what I read but the public recipes of others.
  const parts = ['r.owner=?'],
    binds: string[] = [me.id];
  if (at.targets.length) {
    parts.push(`r.id IN (SELECT recipe_id FROM recipe_shares WHERE target ${inJson})`);
    binds.push(JSON.stringify(at.targets));
  }
  const base = { where: `(${parts.join(' OR ')})`, binds };
  if (f === 'all') return base;
  if (f.startsWith('g:') && at.groups.includes(f.slice(2)))
    return {
      where: `${base.where} AND r.id IN (SELECT recipe_id FROM recipe_shares WHERE group_id=?)`,
      binds: [...base.binds, f.slice(2)],
    };
  if (f.startsWith('s:') && env.PL) {
    const g = await env.PL.prepare('SELECT group_id FROM families WHERE id=?').bind(f.slice(2)).first<{ group_id: string }>();
    if (g && at.groups.includes(g.group_id))
      return {
        where: `${base.where} AND r.id IN (SELECT recipe_id FROM recipe_shares WHERE kind='family' AND target=?)`,
        binds: [...base.binds, f.slice(2)],
      };
  }
  return fail(400, 'list.badFilter');
}

/** What a « Sharing » choice shows: its condition and values, the targets that count, and the group of no:<group>. */
interface NotShared {
  where: string;
  binds: string[];
  live: string[];
  group?: string;
}
/**
 * The SQL condition of a « Sharing » choice (RecipeSharing): the reader's own recipes that are not shared, never a word
 * on others'. It goes with the filters all and mine, and means mine. 401 without an account; 400 for another filter, an
 * unknown choice or a group that is not the reader's. A share for editing counts: editors read.
 */
async function notShared(env: Env, me: Account | null, at: Reach, raw: string, filter: string | null): Promise<NotShared> {
  if (!me) fail(401, 'account.loginRequired');
  const s = raw as RecipeSharing;
  if (filter && filter !== 'all' && filter !== 'mine') fail(400, 'list.badFilter');
  if (s === 'private') return { where: 'r.owner=? AND r.public=0', binds: [me.id], live: [] };
  if (s === 'none') {
    const live = await liveTargets(env, me);
    return {
      where: `r.owner=? AND r.public=0 AND NOT EXISTS (SELECT 1 FROM recipe_shares s WHERE s.recipe_id=r.id AND s.target ${inJson})`,
      binds: [me.id, JSON.stringify(live)],
      live,
    };
  }
  const group = s.startsWith('no:') ? s.slice(3) : '';
  if (!at.groups.includes(group)) fail(400, 'list.badFilter');
  return {
    where: "r.owner=? AND NOT EXISTS (SELECT 1 FROM recipe_shares s WHERE s.recipe_id=r.id AND s.kind='group' AND s.target=?)",
    binds: [me.id, group],
    live: await liveTargets(env, me),
    group,
  };
}

/** My groups as filters, each with its sub-groups that something I read is shared with, sorted. */
async function filters(env: Env, me: Account, at: Reach, lang: Lang): Promise<FilterGroup[]> {
  if (!at.groups.length || !env.PL) return [];
  const { where, binds } = readable(me, at);
  const used = (
    await env.DB.prepare(`SELECT DISTINCT s.target, s.group_id FROM recipe_shares s JOIN recipes r ON r.id=s.recipe_id
    WHERE s.kind='family' AND s.group_id ${inJson} AND ${where}`)
      .bind(JSON.stringify(at.groups), ...binds)
      .all<{ target: string; group_id: string }>()
  ).results;
  const subs = used.length
    ? (
        await env.PL.prepare(`SELECT id, group_id, name FROM families WHERE id ${inJson} ORDER BY pos, name`)
          .bind(JSON.stringify(used.map(u => u.target)))
          .all<{ id: string; group_id: string; name: string }>()
      ).results
    : [];
  const names = await groupNames(env, at.groups),
    cmp = new Intl.Collator(locale(lang)).compare;
  return at.groups
    .filter(g => names[g])
    .map(g => ({ id: g, name: names[g], subgroups: subs.filter(s => s.group_id === g).map(s => ({ id: s.id, name: s.name })) }))
    .sort((a, b) => cmp(a.name, b.name));
}

/** GET /api/home?filter=…: the categories of what the filter shows, each with a count and a few photos, and the latest. */
export async function homeView(env: Env, req: Request, lang: Lang, ctx?: Ctx): Promise<Response> {
  const me = await account(env, req);
  const at = await reach(env, me);
  const filter = new URL(req.url).searchParams.get('filter');
  const { where, binds } = await scope(env, me, at, filter);
  // Per tag (and '' for no tag): how many, the latest changed recipe that has a photo (else the latest; i=1), and a few
  // of those that have one, at random (j), so the tiles differ from one visit to the next.
  const cats = (
    await env.DB.prepare(`WITH s AS (SELECT r.id, r.photo, r.updated FROM recipes r WHERE ${where}),
    t AS (SELECT COALESCE(rt.tag, '') tag, s.id, s.photo, s.updated FROM s LEFT JOIN recipe_tags rt ON rt.recipe_id=s.id),
    k AS (SELECT tag, id, photo, COUNT(*) OVER (PARTITION BY tag) n, ROW_NUMBER() OVER (PARTITION BY tag ORDER BY photo>0 DESC, updated DESC, id) i,
      ROW_NUMBER() OVER (PARTITION BY tag ORDER BY photo>0 DESC, random()) j FROM t)
    SELECT tag, n, id, photo, i, j FROM k WHERE i=1 OR (photo>0 AND j<=${TILE_PHOTOS}) ORDER BY j`)
      .bind(...binds)
      .all<{ tag: string; n: number; id: string; photo: number; i: number; j: number }>()
  ).results;
  const cmp = new Intl.Collator(locale(lang)).compare;
  const categories: Category[] = cats
    .filter(c => c.i === 1)
    .map(c => ({
      tag: c.tag,
      count: c.n,
      photo: photoAddress(c),
      photos: cats.filter(x => x.tag === c.tag && x.photo && x.j <= TILE_PHOTOS).map(x => photoAddress(x)!),
    }))
    .sort((a, b) => (a.tag ? 0 : 1) - (b.tag ? 0 : 1) || cmp(a.tag, b.tag));
  const total =
    (
      await env.DB.prepare(`SELECT COUNT(*) n FROM recipes r WHERE ${where}`)
        .bind(...binds)
        .first<{ n: number }>()
    )?.n || 0;
  const recent = (
    await env.DB.prepare(
      `SELECT ${CARD_COLUMNS}, ${SHARED} FROM recipes r ${CARD_JOIN} WHERE ${where} ORDER BY r.updated DESC, r.id DESC LIMIT ${RECENT}`,
    )
      .bind(lang, ...binds)
      .all<CardRow>()
  ).results;
  const editable = await editableIds(
    env,
    recent.map(r => r.id),
    at,
  );
  const titles = await titlesFor(env, me, recent, lang);
  drainLater(env, ctx);
  return json({
    titles,
    filters: me ? await filters(env, me, at, lang) : [],
    categories,
    recent: recent.map(r => card(r, me, editable)),
    total,
  } satisfies HomeView);
}

/** A page's place in a list: the last row's sort key and id, opaque to the page. */
const encode = (k: (string | null)[]): string => btoa(encodeURIComponent(JSON.stringify(k)));
function decode(c: string): [string, string] {
  try {
    const v = JSON.parse(decodeURIComponent(atob(c)));
    if (Array.isArray(v) && v.length === 2 && v.every(x => typeof x === 'string')) return v as [string, string];
  } catch {
    /* below */
  }
  return fail(400, 'list.badCursor');
}

/**
 * GET /api/recipes?filter=…&sharing=…&tag=…&q=…&sort=title|recent&cursor=…&limit=…: one page of the recipes a filter
 * shows (with sharing, one's own that are not shared: notShared), in a
 * category (tag; an empty tag: those without one) or found by title, tag, author or ingredient (q, in any of their
 * languages). Sorted by title,
 * or the latest changed first; the next page starts after the last row (keyset), so a page costs the same anywhere.
 * With names=1, ids and titles only, in much larger pages (MAX_NAMES unless limit says less): the whole of a list in
 * one request, for going to its last recipe. ahead=1: a page nobody sees yet, whose titles are not translated.
 */
export async function listView(env: Env, req: Request, lang: Lang, ctx?: Ctx): Promise<Response> {
  const me = await account(env, req);
  const at = await reach(env, me);
  const p = new URL(req.url).searchParams;
  const sharing = p.get('sharing');
  const unshared = sharing ? await notShared(env, me, at, sharing, p.get('filter')) : null;
  const { where, binds } = unshared ?? (await scope(env, me, at, p.get('filter')));
  const conds = [where],
    vals: (string | number)[] = [...binds];
  if (p.has('tag')) {
    const tag = p.get('tag') || '';
    if (tag) {
      conds.push('r.id IN (SELECT recipe_id FROM recipe_tags WHERE tag=?)');
      vals.push(tag);
    } else conds.push('NOT EXISTS (SELECT 1 FROM recipe_tags t WHERE t.recipe_id=r.id)');
  }
  const q = (p.get('q') || '').trim().slice(0, 60).toLocaleLowerCase();
  if (q) {
    const found = search(q);
    conds.push(found.where);
    vals.push(...found.binds);
  }
  const recent = p.get('sort') === 'recent';
  const cursor = p.get('cursor');
  if (cursor) {
    const [k, id] = decode(cursor);
    if (recent) {
      conds.push('(r.updated < ? OR (r.updated = ? AND r.id < ?))');
      vals.push(k, k, id);
    } else {
      conds.push(`(${TITLE} > ? COLLATE NOCASE OR (${TITLE} = ? COLLATE NOCASE AND r.id > ?))`);
      vals.push(k, k, id);
    }
  }
  const names = p.get('names') === '1',
    most = names ? MAX_NAMES : MAX_PAGE;
  const limit = Math.min(Math.max(Number(p.get('limit')) || (names ? MAX_NAMES : PAGE), 1), most);
  // By title in the reader's language: a translated recipe sorts by its translated title.
  const order = recent ? 'r.updated DESC, r.id DESC' : `${TITLE} COLLATE NOCASE, r.id`;
  const read = async <T extends Pick<CardRow, 'id' | 'title' | 'updated'>>(
    columns: string,
  ): Promise<{ page: T[]; next: string | null }> => {
    const rows = (
      await env.DB.prepare(`SELECT ${columns} FROM recipes r ${CARD_JOIN} WHERE ${conds.join(' AND ')} ORDER BY ${order} LIMIT ?`)
        .bind(lang, ...vals, limit + 1)
        .all<T>()
    ).results;
    const page = rows.slice(0, limit),
      last = page.at(-1);
    return { page, next: rows.length > limit && last ? encode([recent ? last.updated : last.title, last.id]) : null };
  };
  if (names) {
    const { page, next } = await read(`r.id, ${TITLE} title, r.updated`);
    return json({ recipes: page.map(r => ({ id: r.id, title: r.title })), next } satisfies ListNames);
  }
  const { page, next } = await read<CardRow>(`${CARD_COLUMNS}, ${SHARED}`);
  // Which ones the reader may change, for the list's selection (src/ui/select.ts).
  const editable = await editableIds(
    env,
    page.map(r => r.id),
    at,
  );
  // « Not shared with <group> »: those a part of it has received. « Only visible to me »: a share that reaches nobody
  // anymore is not one.
  const partly = unshared?.group
    ? await partlyShared(
        env,
        page.map(r => r.id),
        unshared.group,
        unshared.live,
      )
    : null;
  const recipes = page.map(r => ({
    ...card(r, me, editable),
    ...(partly?.has(r.id) ? { partly: true as const } : {}),
    ...(sharing === 'none' ? { shared: false } : {}),
  }));
  // Read ahead, for the recipe after the last one loaded (src/ui/browse.ts): nobody sees these titles yet.
  const titles = p.get('ahead') === '1' ? undefined : await titlesFor(env, me, page, lang);
  if (titles && !titles.tomorrow) drainLater(env, ctx);
  const out: ListView = { recipes, next, titles };
  if (!cursor && me) out.filters = await filters(env, me, at, lang);
  return json(out);
}
