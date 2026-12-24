// The recipes: an account's book, what its groups share, public ones, and each recipe.
//
// Who reads and who edits a recipe is in sharing.ts: its owner; anyone when it is public; the groups, families and
// people it is shared with; and those the owner lets edit it. Anyone who reads it may make their own version (a
// variant): a private copy in their book, which keeps a link to the original (parent). A recipe the reader may not see
// answers 404, as if it did not exist.
import type { Created, ExploreView, Recipe, RecipeCard, RecipeInput, RecipeLink } from '../shared/api.ts';
import { LIMITS, cleanIngredients, cleanSteps, cleanTags } from '../shared/recipe.ts';
import { accountLang, isLang, type Lang } from 'descaps-common';
import { guessLang } from '../shared/units.ts';
import { servingsOf } from '../shared/quantity.ts';
import { json, fail, now, rid, clip, safeUrl, num, parseList } from './util.ts';
import { account, needAccount, displayName, type Account } from './account.ts';
import {
  reach,
  readable,
  readRecipe,
  editableRecipe,
  ownRecipe,
  shareRows,
  chosenShares,
  shareStmts,
  shareViews,
  type ShareRow,
} from './sharing.ts';
import { copyPhotos, fetchPhoto, missingPhotos, photoAddress, photoAddresses } from './photos.ts';
import { afterSave, readingLangs, versionFor } from './translate.ts';
import { CARD_JOIN, TITLE, TITLED, titlesFor } from './titles.ts';
import { canonicalTags } from './tags.ts';
import { dismissStmt, dismissedTags } from './review.ts';
import { drainLater, type Ctx } from './translations.ts';
import type { Body, Env, RecipeRow } from './types.ts';

/** Recipes per account: plenty for a family's recipes, a bound for the database. */
export const MAX_RECIPES = 3000;
/** A card's columns, its title and summary in the reader's language when there is one: the queries that use them join CARD_JOIN (titles.ts). */
export const CARD_COLUMNS = `r.id, r.owner, r.author, ${TITLE} title, COALESCE(tr.summary, r.summary) summary, r.tags, r.public, r.photo, r.prep, r.cook, r.source_url, r.updated, ${TITLED}`;
/**
 * A search: by title, tag, author or ingredient, in the recipe's language or any of its translations, titles translated
 * alone included (a tag by any of its labels). Its values are the pattern, once per ? (search(q).binds).
 */
export const search = (q: string): { where: string; binds: string[] } => {
  const like = '%' + q.replace(/[\\%_]/g, c => '\\' + c) + '%';
  return {
    where: `(lower(r.title) LIKE ? ESCAPE '\\' OR lower(r.tags) LIKE ? ESCAPE '\\' OR lower(r.author) LIKE ? ESCAPE '\\' OR lower(r.ingredients) LIKE ? ESCAPE '\\'
      OR r.id IN (SELECT t.recipe_id FROM recipe_translations t WHERE lower(t.title) LIKE ? ESCAPE '\\' OR lower(t.ingredients) LIKE ? ESCAPE '\\')
      OR EXISTS (SELECT 1 FROM title_translations x WHERE x.recipe_id=r.id AND x.source=r.title AND x.source_lang=r.lang AND lower(x.title) LIKE ? ESCAPE '\\')
      OR r.id IN (SELECT rt.recipe_id FROM recipe_tags rt JOIN tag_labels tl ON tl.tag=rt.tag WHERE lower(tl.label) LIKE ? ESCAPE '\\'))`,
    binds: Array(8).fill(like),
  };
};
export type CardRow = Pick<
  RecipeRow,
  'id' | 'owner' | 'author' | 'title' | 'summary' | 'tags' | 'public' | 'photo' | 'prep' | 'cook' | 'source_url' | 'updated'
> & { shared?: number; titled?: number };

const total = (r: Pick<RecipeRow, 'prep' | 'cook'>): number | null => (r.prep || r.cook ? (r.prep || 0) + (r.cook || 0) : null);
/** A card; `editable`, in a list: the ids of those the reader edits without owning them (editableIds). */
export const card = (r: CardRow, me: Account | null, editable?: Set<string>): RecipeCard => ({
  id: r.id,
  title: r.title,
  summary: r.summary,
  author: r.author,
  tags: parseList(r.tags),
  photo: photoAddress(r),
  time: total(r),
  public: !!r.public,
  shared: !!r.shared,
  mine: !!me && r.owner === me.id,
  ...(editable ? { canEdit: !!me && (r.owner === me.id || editable.has(r.id)) } : {}),
  web: !!r.source_url,
  updated: r.updated,
});

/** GET /api/explore?q=…: the public recipes, the latest first, found by title, tag, author or ingredient (in any of their languages). */
export async function exploreView(env: Env, req: Request, lang: Lang, ctx?: Ctx): Promise<Response> {
  const me = await account(env, req);
  const q = (new URL(req.url).searchParams.get('q') || '').trim().slice(0, 60).toLocaleLowerCase();
  const found = q ? search(q) : { where: '1', binds: [] };
  const rows = (
    await env.DB.prepare(`SELECT ${CARD_COLUMNS} FROM recipes r ${CARD_JOIN} WHERE r.public=1 AND ${found.where}
    ORDER BY r.updated DESC LIMIT 60`)
      .bind(lang, ...found.binds)
      .all<CardRow>()
  ).results;
  const titles = await titlesFor(env, me, rows, lang);
  if (titles && !titles.tomorrow) drainLater(env, ctx);
  return json({ recipes: rows.map(r => card(r, me)), titles } satisfies ExploreView);
}

const link = (r: Pick<RecipeRow, 'id' | 'title' | 'author'>): RecipeLink => ({ id: r.id, title: r.title, author: r.author });

/**
 * GET /api/recipes/:id[?v=<lang>|original]: in the reader's language when it is translated into it (or in one of their
 * reading languages), else as written; ?v= asks for one version (« See the original »).
 */
export async function recipeView(env: Env, req: Request, id: string, lang: Lang, ctx?: Ctx): Promise<Response> {
  const me = await account(env, req);
  const at = await reach(env, me);
  const r = await readRecipe(env, id, me, at);
  const mine = !!me && r.owner === me.id;
  const shares = await shareRows(env, r.id);
  const canEdit = mine || (!!me && shares.some(s => s.role === 'edit' && at.targets.includes(s.target)));
  const { readers, editors } = await shareViews(env, shares, mine, at.groups, lang);
  const { where, binds } = readable(me, at);
  const parent = r.parent
    ? await env.DB.prepare(`SELECT r.id, r.title, r.author FROM recipes r WHERE r.id=? AND ${where}`)
        .bind(r.parent, ...binds)
        .first<RecipeLink>()
    : null;
  const variants = (
    await env.DB.prepare(`SELECT r.id, r.title, r.author FROM recipes r WHERE r.parent=? AND ${where} ORDER BY r.created LIMIT 50`)
      .bind(r.id, ...binds)
      .all<RecipeLink>()
  ).results;
  const v = new URL(req.url).searchParams.get('v');
  const shown = await versionFor(
    env,
    r,
    lang,
    await readingLangs(env, me?.id ?? null),
    v === 'original' ? 'original' : isLang(v) ? v : null,
    !!me,
  );
  if (shown.view.pending.length) drainLater(env, ctx);
  const t = shown.text;
  const out: Recipe = {
    ...card({ ...r, title: t.title, summary: t.summary, shared: shares.length }, me),
    photos: await photoAddresses(env, r),
    servings: r.servings,
    yield: t.yield,
    prep: r.prep,
    cook: r.cook,
    ingredients: t.ingredients,
    steps: t.steps,
    notes: t.notes,
    lang: shown.lang,
    version: shown.view,
    source: r.source,
    sourceUrl: r.source_url,
    readers,
    editors,
    canEdit,
    ...(canEdit && v === 'original' ? { dismissed: (await dismissedTags(env, [r.id])).get(r.id) ?? [] } : {}),
    parent: parent ? link(parent) : null,
    variants: variants.map(link),
    created: r.created,
  };
  return json(out);
}

/** The recipe's fields from an editor's body, checked and clipped; text ingredient lines are read in its language. */
function fields(b: Body & Partial<RecipeInput>, lang: Lang) {
  const title = clip(b.title, LIMITS.title) || fail(400, 'recipe.titleRequired');
  const yieldText = clip(b.yield, LIMITS.yield);
  return {
    title,
    summary: clip(b.summary, LIMITS.summary),
    servings: num(b.servings, LIMITS.servings) ?? (yieldText ? servingsOf(yieldText) : null),
    yield: yieldText,
    prep: num(b.prep, LIMITS.minutes, true),
    cook: num(b.cook, LIMITS.minutes, true),
    ingredients: JSON.stringify(cleanIngredients(b.ingredients, lang, LIMITS.ingredients, LIMITS.line)),
    lang,
    steps: JSON.stringify(cleanSteps(b.steps, LIMITS.steps, LIMITS.step)),
    notes: clip(b.notes, LIMITS.notes),
    source: clip(b.source, LIMITS.source),
    source_url: safeUrl(b.sourceUrl),
    tags: JSON.stringify(cleanTags(b.tags)),
    public: b.public === true ? 1 : 0,
  };
}
/** The sharing the owner sent, checked: readers and editors, each only when sent (else null: they stay as they are). */
async function chosenSharing(env: Env, me: Account, b: Body): Promise<{ roles: ('read' | 'edit')[]; rows: ShareRow[] }> {
  const roles: ('read' | 'edit')[] = [],
    rows: ShareRow[] = [];
  if (!Array.isArray(b.readers) && !Array.isArray(b.editors)) return { roles, rows };
  const mine = (await reach(env, me)).groups;
  if (Array.isArray(b.readers)) {
    roles.push('read');
    rows.push(...(await chosenShares(env, mine, 'read', b.readers)));
  }
  if (Array.isArray(b.editors)) {
    roles.push('edit');
    rows.push(...(await chosenShares(env, mine, 'edit', b.editors)));
  }
  return { roles, rows };
}
async function roomFor(env: Env, me: Account): Promise<void> {
  const n = (await env.DB.prepare('SELECT COUNT(*) n FROM recipes WHERE owner=?').bind(me.id).first<{ n: number }>())?.n || 0;
  if (n >= MAX_RECIPES) fail(400, 'recipe.tooMany', { max: MAX_RECIPES });
}

/** POST /api/recipes: a new recipe in my book. With photoUrl (an import), its photo is fetched from the web. */
export async function createRecipe(env: Env, req: Request, b: Body, uiLang: Lang, ctx?: Ctx): Promise<Response> {
  const me = await needAccount(env, req);
  // Its language: the one chosen, else the one it had, else the one its text is clearly in (an import), else the
  // account's, else the page's.
  const texts = [
    b.title,
    ...(Array.isArray(b.ingredients) ? b.ingredients : [b.ingredients]),
    ...(Array.isArray(b.steps) ? b.steps : [b.steps]),
  ].filter((x): x is string => typeof x === 'string');
  const lang = async (known?: string | null): Promise<Lang> =>
    isLang(b.lang)
      ? b.lang
      : isLang(known)
        ? known
        : (guessLang(texts) ?? (env.PL ? await accountLang(env.PL, me.id).catch(() => null) : null) ?? uiLang);
  // An import: a recipe already brought in from the same place is not created again (importing again adds only the new
  // ones). Untouched since then (updated is still its creation time), its contents follow the import, which may read
  // the source better than before, and the photos it does not have yet are asked for (missing); its author, sharing and
  // photos stay. Edited here, it stays as it is.
  const origin = typeof b.origin === 'string' && /^[a-z]+:[\w.-]{1,100}$/.test(b.origin) ? b.origin : null;
  if (origin) {
    const known = await env.DB.prepare('SELECT id, created, updated, lang FROM recipes WHERE owner=? AND origin=?')
      .bind(me.id, origin)
      .first<{ id: string; created: string; updated: string; lang: string | null }>();
    if (known && known.updated === known.created) {
      const f = fields(b, await lang(known.lang));
      f.tags = await canonicalTags(env, f.tags);
      const res =
        await env.DB.prepare(`UPDATE recipes SET title=?, summary=?, servings=?, yield=?, prep=?, cook=?, ingredients=?, steps=?, notes=?, source=?,
        source_url=?, tags=?, lang=? WHERE id=? AND (title, summary, servings, yield, prep, cook, ingredients, steps, notes, source, source_url, tags, lang)
        IS NOT (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .bind(
            f.title,
            f.summary,
            f.servings,
            f.yield,
            f.prep,
            f.cook,
            f.ingredients,
            f.steps,
            f.notes,
            f.source,
            f.source_url,
            f.tags,
            f.lang,
            known.id,
            f.title,
            f.summary,
            f.servings,
            f.yield,
            f.prep,
            f.cook,
            f.ingredients,
            f.steps,
            f.notes,
            f.source,
            f.source_url,
            f.tags,
            f.lang,
          )
          .run();
      if (res.meta.changes > 0) {
        await afterSave(env, known.id);
        drainLater(env, ctx);
      }
      return json({
        id: known.id,
        existing: true,
        refreshed: res.meta.changes > 0,
        ...(b.photoHashes ? { missing: await missingPhotos(env, known.id, b.photoHashes) } : {}),
      } satisfies Created);
    }
    if (known) return json({ id: known.id, existing: true } satisfies Created);
  }
  await roomFor(env, me);
  const f = fields(b, await lang()),
    sharing = await chosenSharing(env, me, b);
  f.tags = await canonicalTags(env, f.tags);
  const id = rid(),
    t = now();
  const author = clip(b.author, LIMITS.author) || (await displayName(env, me));
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO recipes (id, owner, author, title, summary, servings, yield, prep, cook, ingredients, steps, notes, source, source_url, tags, public, origin, lang, created, updated)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(
      id,
      me.id,
      author,
      f.title,
      f.summary,
      f.servings,
      f.yield,
      f.prep,
      f.cook,
      f.ingredients,
      f.steps,
      f.notes,
      f.source,
      f.source_url,
      f.tags,
      f.public,
      origin,
      f.lang,
      t,
      t,
    ),
    ...shareStmts(env, id, sharing.roles, sharing.rows),
  ]);
  await afterSave(env, id);
  drainLater(env, ctx);
  const out: Created = { id };
  if (b.photoUrl) out.photo = await fetchPhoto(env, id, b.photoUrl);
  if (b.photoHashes) out.missing = await missingPhotos(env, id, b.photoHashes);
  return json(out);
}

/**
 * PUT /api/recipes/:id: by its owner or one of its editors. An editor changes its content only: what they send for its
 * author, public, readers and editors is ignored. The owner's readers and editors are changed only when sent.
 */
export async function updateRecipe(env: Env, req: Request, id: string, b: Body, uiLang: Lang, ctx?: Ctx): Promise<Response> {
  const me = await needAccount(env, req);
  const { r, owner } = await editableRecipe(env, id, me);
  const f = fields(b, isLang(b.lang) ? b.lang : isLang(r.lang) ? r.lang : uiLang);
  f.tags = await canonicalTags(env, f.tags);
  const sharing = owner ? await chosenSharing(env, me, b) : { roles: [], rows: [] };
  const author = owner ? clip(b.author, LIMITS.author) || r.author : r.author;
  // A category taken off is not suggested again (« Accept all the sure ones » would put it back).
  const kept = parseList(f.tags),
    removed = parseList(r.tags).filter(x => !kept.includes(x));
  await env.DB.batch([
    env.DB.prepare(`UPDATE recipes SET author=?, title=?, summary=?, servings=?, yield=?, prep=?, cook=?, ingredients=?, steps=?, notes=?, source=?, source_url=?,
      tags=?, public=?, lang=?, updated=? WHERE id=?`).bind(
      author,
      f.title,
      f.summary,
      f.servings,
      f.yield,
      f.prep,
      f.cook,
      f.ingredients,
      f.steps,
      f.notes,
      f.source,
      f.source_url,
      f.tags,
      owner ? f.public : r.public,
      f.lang,
      now(),
      id,
    ),
    ...(removed.length ? [dismissStmt(env, id, removed)] : []),
    ...shareStmts(env, id, sharing.roles, sharing.rows),
  ]);
  // Its machine translations are made again from the new text; a human one is marked to review.
  await afterSave(env, id);
  drainLater(env, ctx);
  return json({ ok: true });
}

/**
 * PUT /api/recipes/:id/sharing { public?, readers?, editors? }: its owner changes whom it is shared with, from the
 * recipe page, without touching its content (nor its date: it was not changed). What is not sent stays as it is.
 */
export async function shareRecipe(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const me = await needAccount(env, req);
  await ownRecipe(env, id, me);
  const sharing = await chosenSharing(env, me, b);
  const stmts = [
    ...(typeof b.public === 'boolean' ? [env.DB.prepare('UPDATE recipes SET public=? WHERE id=?').bind(b.public ? 1 : 0, id)] : []),
    ...shareStmts(env, id, sharing.roles, sharing.rows),
  ];
  if (stmts.length) await env.DB.batch(stmts);
  return json({ ok: true });
}

/** DELETE /api/recipes/:id: its owner only (not its editors). Its variants stay, in their owners' books. */
export async function deleteRecipe(env: Env, req: Request, id: string): Promise<Response> {
  const me = await needAccount(env, req);
  await ownRecipe(env, id, me);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM recipe_shares WHERE recipe_id=?').bind(id),
    env.DB.prepare('DELETE FROM photos WHERE recipe_id=?').bind(id),
    env.DB.prepare('DELETE FROM extra_photos WHERE recipe_id=?').bind(id),
    env.DB.prepare('DELETE FROM recipe_translations WHERE recipe_id=?').bind(id),
    env.DB.prepare('DELETE FROM translation_requests WHERE recipe_id=?').bind(id),
    env.DB.prepare('DELETE FROM title_translations WHERE recipe_id=?').bind(id),
    env.DB.prepare('DELETE FROM cooking_progress WHERE recipe_id=?').bind(id),
    env.DB.prepare('DELETE FROM recipes WHERE id=?').bind(id),
  ]);
  return json({ ok: true });
}

/** POST /api/recipes/:id/copy: my own version of a recipe I may see, private, in my book, signed with my name. */
export async function copyRecipe(env: Env, req: Request, id: string): Promise<Response> {
  const me = await needAccount(env, req);
  const r = await readRecipe(env, id, me, await reach(env, me));
  await roomFor(env, me);
  const nid = rid(),
    t = now();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO recipes (id, owner, author, title, summary, servings, yield, prep, cook, ingredients, steps, notes, source, source_url, tags, public, parent, photo, lang, created, updated)
      SELECT ?, ?, ?, title, summary, servings, yield, prep, cook, ingredients, steps, notes, COALESCE(source, ?), source_url, tags, 0, id, photo, lang, ?, ? FROM recipes WHERE id=?`).bind(
      nid,
      me.id,
      await displayName(env, me),
      r.author,
      t,
      t,
      id,
    ),
    ...copyPhotos(env, id, nid),
    // Its translations come along, as they are: made from the same text, they stay up to date until it changes.
    env.DB.prepare(`INSERT INTO recipe_translations (recipe_id, lang, title, summary, yield, notes, ingredients, steps, origin, review, source_hash, model, edited_by, created, updated)
      SELECT ?, lang, title, summary, yield, notes, ingredients, steps, origin, review, source_hash, model, edited_by, created, updated FROM recipe_translations WHERE recipe_id=?`).bind(
      nid,
      id,
    ),
    env.DB.prepare(`INSERT INTO title_translations (recipe_id, lang, source, source_lang, title, status, model, updated)
      SELECT ?, lang, source, source_lang, title, status, model, updated FROM title_translations WHERE recipe_id=? AND status='done'`).bind(
      nid,
      id,
    ),
  ]);
  return json({ id: nid } satisfies Created);
}
