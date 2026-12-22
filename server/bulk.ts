// One action on several recipes at once: a list's selection (src/ui/select.ts) made public or private, shared with
// more groups, families or people, or given more categories or one less; and the answers of « Review categories »
// (src/ui/review.ts): suggestions accepted, dismissed for good, or all the sure ones accepted. Each recipe is checked as if it were changed alone
// (sharing.ts): making it public or private and sharing it is for its owner, its categories for whoever may edit
// it. What may be done is done, in one batch; the others are reported with the reason, so a mixed selection changes
// what it can.
import type { BulkAction, BulkResult } from '../shared/api.ts';
import { LIMITS, cleanTags } from '../shared/recipe.ts';
import type { Lang } from 'descaps-common';
import { json, fail, now, parseList } from './util.ts';
import { t, type MessageKey, type Params } from './i18n.ts';
import { needAccount } from './account.ts';
import { reach, readable, editableIds, chosenShares, MAX_SHARES, type ShareRow } from './sharing.ts';
import { sureTags } from '../shared/tagrules.ts';
import { canonicalTags, knownTags } from './tags.ts';
import { dismissStmt, dismissedTags, suggestions } from './review.ts';
import type { Body, Env, RecipeRow } from './types.ts';

/** Recipes per request: the page sends a larger selection in several requests. */
export const MAX_BULK = 100;
const ACTIONS: readonly BulkAction[] = ['public', 'private', 'share', 'tag', 'untag', 'dismiss', 'sure'];
/** Those on categories: for whoever may edit the recipe. */
const TAGGING: readonly BulkAction[] = ['tag', 'untag', 'dismiss', 'sure'];
const inJson = 'IN (SELECT value FROM json_each(?))';

/** POST /api/recipes/bulk { ids, action, readers?, tags? } (shared/api.ts BulkRequest): what became of each one. */
export async function bulkRecipes(env: Env, req: Request, b: Body, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req);
  const action = b.action as BulkAction;
  const raw = Array.isArray(b.ids) ? b.ids : [];
  const ids = [...new Set(raw.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 64))];
  if (!ACTIONS.includes(action) || !ids.length || ids.length !== raw.length || ids.length > MAX_BULK)
    fail(400, 'bulk.bad', { max: MAX_BULK });

  // What is asked, checked once for all: the shares (in my own groups) and the categories (as kept).
  const at = await reach(env, me);
  let readers: ShareRow[] = [],
    tags: string[] = [];
  if (action === 'share') {
    readers = await chosenShares(env, at.groups, 'read', b.readers);
    if (!readers.length) fail(400, 'recipe.badShare');
  }
  if (action === 'tag') {
    tags = cleanTags(JSON.parse(await canonicalTags(env, JSON.stringify(cleanTags(b.tags)))));
    if (!tags.length) fail(400, 'bulk.bad', { max: MAX_BULK });
  }
  if (action === 'untag' || action === 'dismiss') {
    // As they are kept: the page sends tags it was given.
    tags = Array.isArray(b.tags) ? b.tags.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 100) : [];
    if (!tags.length || tags.length > LIMITS.tags) fail(400, 'bulk.bad', { max: MAX_BULK });
  }

  // The recipes I may read among those (the others answer « not found », as alone), and those I edit through a share.
  const { where, binds } = readable(me, at);
  const rows = new Map(
    (
      await env.DB.prepare(
        `SELECT r.id, r.owner, r.tags, r.public${action === 'sure' ? ', r.title, r.ingredients, r.lang' : ''} FROM recipes r WHERE r.id ${inJson} AND ${where}`,
      )
        .bind(JSON.stringify(ids), ...binds)
        .all<Pick<RecipeRow, 'id' | 'owner' | 'tags' | 'public' | 'title' | 'ingredients' | 'lang'>>()
    ).results.map(r => [r.id, r]),
  );
  const tagging = TAGGING.includes(action);
  const editable = tagging ? await editableIds(env, ids, at) : new Set<string>();
  // The sure ones are worked out again here, not taken from the page.
  const [known, dismissed] =
    action === 'sure' ? await Promise.all([knownTags(env, me), dismissedTags(env, [...rows.keys()])]) : [[], new Map<string, string[]>()];
  const shared = new Map<string, Set<string>>();
  if (action === 'share') {
    for (const s of (
      await env.DB.prepare(`SELECT recipe_id, target FROM recipe_shares WHERE role='read' AND recipe_id ${inJson}`)
        .bind(JSON.stringify(ids))
        .all<{ recipe_id: string; target: string }>()
    ).results) {
      shared.set(s.recipe_id, (shared.get(s.recipe_id) ?? new Set()).add(s.target));
    }
  }

  const out: BulkResult = { done: [], failed: [] };
  const refuse = (id: string, code: MessageKey, params?: Params): void => {
    out.failed.push({ id, code, error: t(lang, code, params) });
  };
  const stmts: D1PreparedStatement[] = [],
    stamp = now();
  for (const id of ids) {
    const r = rows.get(id);
    if (!r) {
      refuse(id, 'recipe.notFound');
      continue;
    }
    const owner = r.owner === me.id;
    if (tagging) {
      if (!owner && !editable.has(id)) {
        refuse(id, 'recipe.cannotEdit');
        continue;
      }
      const cur = parseList(r.tags);
      const add =
        action === 'tag'
          ? tags.filter(x => !cur.includes(x))
          : action === 'sure'
            ? sureTags({ tags: cur, ...suggestions(r, known, dismissed.get(id)) })
            : [];
      const left = action === 'untag' ? cur.filter(x => !tags.includes(x)) : cur;
      if (add.length && cur.length + add.length > LIMITS.tags) {
        refuse(id, 'bulk.tooManyTags', { max: LIMITS.tags });
        continue;
      }
      // A change of its content, like the editor's: dated (an import no longer replaces it). recipe_tags follows (trigger).
      if (add.length || left.length < cur.length)
        stmts.push(env.DB.prepare('UPDATE recipes SET tags=?, updated=? WHERE id=?').bind(JSON.stringify([...left, ...add]), stamp, id));
      // One removed is dismissed too: else « Review categories » would offer it again at once.
      const gone = action === 'dismiss' ? tags : cur.filter(x => !left.includes(x));
      if (gone.length) stmts.push(dismissStmt(env, id, gone));
    } else {
      if (!owner) {
        refuse(id, 'recipe.ownerOnly');
        continue;
      }
      if (action === 'share') {
        const have = shared.get(id) ?? new Set<string>(),
          add = readers.filter(s => !have.has(s.target));
        if (have.size + add.length > MAX_SHARES) {
          refuse(id, 'recipe.badShare');
          continue;
        }
        stmts.push(
          ...add.map(s =>
            env.DB.prepare('INSERT OR IGNORE INTO recipe_shares (recipe_id, role, kind, target, group_id) VALUES (?,?,?,?,?)').bind(
              id,
              s.role,
              s.kind,
              s.target,
              s.group_id,
            ),
          ),
        );
      } else {
        // Like « Share » on the recipe page: its content and date are not touched.
        const pub = action === 'public' ? 1 : 0;
        if (r.public !== pub) stmts.push(env.DB.prepare('UPDATE recipes SET public=? WHERE id=?').bind(pub, id));
      }
    }
    out.done.push(id);
  }
  if (stmts.length) await env.DB.batch(stmts);
  return json(out);
}
