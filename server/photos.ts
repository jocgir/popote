// A recipe's photos, at most LIMITS.photos, kept in D1 apart from the recipe so the lists stay light: the main one in
// `photos` (the lists, categories and previews show it), the others in `extra_photos`, in order.
// The page shrinks a photo before sending it (at most 1600 px, JPEG); an imported photo is fetched from its site as is,
// and skipped when too big. The type is read from the bytes, never from what the sender says.
// A photo's address changes when its bytes do, so it is cached long; it is also how the page names a photo.
import type { PhotoAdded, PhotosArranged } from '../shared/api.ts';
import { LIMITS } from '../shared/recipe.ts';
import { json, fail, safeUrl } from './util.ts';
import { account, needAccount } from './account.ts';
import { editableRecipe, reach, readRecipe } from './sharing.ts';
import type { Body, Env, RecipeRow } from './types.ts';

/** The photo's address (its version makes a new photo a new address), or null. */
export const photoAddress = (r: Pick<RecipeRow, 'id' | 'photo'>): string | null =>
  r.photo ? `/api/recipes/${encodeURIComponent(r.id)}/photo?v=${r.photo}` : null;
const extraAddress = (id: string, n: number): string => `/api/recipes/${encodeURIComponent(id)}/photos/${n}`;
const extraIds = async (env: Env, id: string): Promise<number[]> =>
  (await env.DB.prepare('SELECT id FROM extra_photos WHERE recipe_id=? ORDER BY pos, id').bind(id).all<{ id: number }>()).results.map(
    x => x.id,
  );
/** The addresses of all its photos, the main one first. */
export const photoAddresses = async (env: Env, r: Pick<RecipeRow, 'id' | 'photo'>): Promise<string[]> => {
  const main = photoAddress(r);
  return [...(main ? [main] : []), ...(await extraIds(env, r.id)).map(n => extraAddress(r.id, n))];
};
/** A new version for the main photo: never one it had before, whose address a browser may still keep. Bound to Date.now(). */
const NEXT = 'MAX(photo+1, ?)';

/** The image type of some bytes: JPEG, PNG, WebP or GIF, else null. */
export function imageType(b: Uint8Array): string | null {
  const s = (i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (s(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') return 'image/webp';
  if (s(0, 4) === 'GIF8') return 'image/gif';
  return null;
}
/** The photo of a recipe with these very bytes, if any: its address. */
async function samePhoto(env: Env, id: string, bytes: Uint8Array): Promise<string | null> {
  const x = await env.DB.prepare(`SELECT 0 n, r.photo v FROM photos p JOIN recipes r ON r.id=p.recipe_id WHERE p.recipe_id=?1 AND p.data=?2
    UNION ALL SELECT id, 0 FROM extra_photos WHERE recipe_id=?1 AND data=?2 LIMIT 1`)
    .bind(id, bytes)
    .first<{ n: number; v: number }>();
  return x && (x.n ? extraAddress(id, x.n) : photoAddress({ id, photo: x.v }));
}
/** Whether a recipe already has this photo (its source's). */
export const hasPhoto = async (env: Env, id: string, bytes: Uint8Array): Promise<boolean> => !!(await samePhoto(env, id, bytes));

/** Adds a photo after the others (the main one when there is none), once: its address. */
async function store(env: Env, id: string, bytes: Uint8Array, origin: string | null = null): Promise<string> {
  if (!bytes.length) fail(400, 'photo.empty');
  if (bytes.length > LIMITS.photoBytes) fail(413, 'photo.tooBig');
  const type = imageType(bytes) || fail(415, 'photo.badType');
  const same = await samePhoto(env, id, bytes);
  if (same) return same;
  if (!(await env.DB.prepare('SELECT 1 FROM photos WHERE recipe_id=?').bind(id).first())) {
    const v = Date.now();
    const [added] = await env.DB.batch([
      env.DB.prepare('INSERT INTO photos (recipe_id, type, data, origin) VALUES (?,?,?,?) ON CONFLICT(recipe_id) DO NOTHING').bind(
        id,
        type,
        bytes,
        origin,
      ),
      env.DB.prepare(`UPDATE recipes SET photo=${NEXT} WHERE id=? AND photo=0`).bind(v, id),
    ]);
    if (added.meta.changes) return photoAddress({ id, photo: v })!;
  }
  const x =
    (await env.DB.prepare(`INSERT INTO extra_photos (recipe_id, pos, type, data, origin)
    SELECT ?1, COALESCE(MAX(pos), 0) + 1, ?2, ?3, ?4 FROM extra_photos WHERE recipe_id=?1 HAVING COUNT(*) < ?5 RETURNING id`)
      .bind(id, type, bytes, origin, LIMITS.photos - 1)
      .first<{ id: number }>()) || fail(400, 'photo.tooMany', { max: LIMITS.photos });
  return extraAddress(id, x.id);
}
/** The photos are part of the content: a recipe's owner and its editors change them. Nothing to translate. */
async function editable(env: Env, req: Request, id: string): Promise<RecipeRow> {
  return (await editableRecipe(env, id, await needAccount(env, req))).r;
}

/** A Recipe Keeper photo, by the SHA-256 of its file. */
const isHash = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
/** PUT /api/recipes/:id/photo[?origin=<hash>]: the image's bytes as the body, added to the recipe's photos. */
export async function putPhoto(env: Env, req: Request, id: string): Promise<Response> {
  await editable(env, req, id);
  const size = Number(req.headers.get('content-length') || 0);
  if (size > LIMITS.photoBytes) fail(413, 'photo.tooBig');
  const origin = new URL(req.url).searchParams.get('origin');
  return json({
    photo: await store(env, id, new Uint8Array(await req.arrayBuffer()), isHash(origin) ? origin : null),
  } satisfies PhotoAdded);
}
/**
 * PUT /api/recipes/:id/photos { order, remove }: the photos named by their addresses, put in this order and removed; the
 * first becomes the main one. One not named (added meanwhile by someone else) stays, after the others.
 */
export async function arrangePhotos(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const r = await editable(env, req, id);
  const all = await photoAddresses(env, r);
  const named = (x: unknown): string[] => (Array.isArray(x) ? [...new Set(x)].filter((a): a is string => all.includes(a as string)) : []);
  const remove = named(b.remove),
    left = all.filter(a => !remove.includes(a));
  const first = named(b.order).filter(a => left.includes(a)),
    order = [...first, ...left.filter(a => !first.includes(a))];
  const main = photoAddress(r),
    n = (a: string): number => Number(a.split('/').pop());
  const place = (a: string, pos: number): D1PreparedStatement =>
    env.DB.prepare('UPDATE extra_photos SET pos=? WHERE id=? AND recipe_id=?').bind(pos, n(a), id);
  const stmts = remove
    .filter(a => a !== main)
    .map(a => env.DB.prepare('DELETE FROM extra_photos WHERE id=? AND recipe_id=?').bind(n(a), id));
  if (!order.length) {
    if (main)
      stmts.push(
        env.DB.prepare('DELETE FROM photos WHERE recipe_id=?').bind(id),
        env.DB.prepare('UPDATE recipes SET photo=0 WHERE id=?').bind(id),
      );
  } else {
    order.forEach((a, i) => {
      if (i && a !== main) stmts.push(place(a, i));
    });
    if (order[0] !== main) {
      // The new main one changes places with the old one, which keeps its rank among the others, unless removed.
      const pos = main ? order.indexOf(main) : -1;
      if (pos > 0)
        stmts.push(
          env.DB.prepare(
            'INSERT INTO extra_photos (recipe_id, pos, type, data, origin) SELECT recipe_id, ?, type, data, origin FROM photos WHERE recipe_id=?',
          ).bind(pos, id),
        );
      stmts.push(
        env.DB.prepare(`INSERT INTO photos (recipe_id, type, data, origin) SELECT recipe_id, type, data, origin FROM extra_photos WHERE id=? AND recipe_id=?
          ON CONFLICT(recipe_id) DO UPDATE SET type=excluded.type, data=excluded.data, origin=excluded.origin`).bind(n(order[0]), id),
        env.DB.prepare('DELETE FROM extra_photos WHERE id=? AND recipe_id=?').bind(n(order[0]), id),
        env.DB.prepare(`UPDATE recipes SET photo=${NEXT} WHERE id=?`).bind(Date.now(), id),
      );
    }
  }
  if (stmts.length) await env.DB.batch(stmts);
  const now = await env.DB.prepare('SELECT id, photo FROM recipes WHERE id=?').bind(id).first<Pick<RecipeRow, 'id' | 'photo'>>();
  return json({ photos: now ? await photoAddresses(env, now) : [] } satisfies PhotosArranged);
}
/** What copies a recipe's photos to another, new one (whose `photo` is copied with its row). */
export const copyPhotos = (env: Env, from: string, to: string): D1PreparedStatement[] => [
  env.DB.prepare('INSERT INTO photos (recipe_id, type, data, origin) SELECT ?, type, data, origin FROM photos WHERE recipe_id=?').bind(
    to,
    from,
  ),
  env.DB.prepare(
    'INSERT INTO extra_photos (recipe_id, pos, type, data, origin) SELECT ?, pos, type, data, origin FROM extra_photos WHERE recipe_id=? ORDER BY pos, id',
  ).bind(to, from),
];
/**
 * Importing from Recipe Keeper: which of a recipe's exported photos (their hashes, in order) it does not have, within
 * the limit. A photo imported before they were remembered is the first of those not found: only the main one was.
 */
export async function missingPhotos(env: Env, id: string, raw: unknown): Promise<string[]> {
  const wanted = Array.isArray(raw) ? [...new Set(raw.filter(isHash))].slice(0, LIMITS.photos) : [];
  const have = (
    await env.DB.prepare(
      'SELECT origin, 1 main FROM photos WHERE recipe_id=?1 UNION ALL SELECT origin, 0 FROM extra_photos WHERE recipe_id=?1',
    )
      .bind(id)
      .all<{ origin: string | null; main: number }>()
  ).results;
  const missing = wanted.filter(h => !have.some(x => x.origin === h));
  if (missing.length && have.some(x => x.main && !x.origin)) {
    await env.DB.prepare('UPDATE photos SET origin=? WHERE recipe_id=? AND origin IS NULL').bind(missing.shift(), id).run();
  }
  return missing.slice(0, Math.max(0, LIMITS.photos - have.length));
}
/**
 * GET /api/recipes/:id/photo (the main one) and /api/recipes/:id/photos/:n: for whoever may read the recipe. An address
 * changes with its photo, so it is cached long.
 */
export async function getPhoto(env: Env, req: Request, id: string, n?: string): Promise<Response> {
  const r =
    (await env.DB.prepare('SELECT public FROM recipes WHERE id=?').bind(id).first<Pick<RecipeRow, 'public'>>()) ||
    fail(404, 'recipe.notFound');
  if (!r.public) {
    const me = await account(env, req);
    await readRecipe(env, id, me, await reach(env, me));
  }
  const p =
    (await (n === undefined
      ? env.DB.prepare('SELECT type, data FROM photos WHERE recipe_id=?').bind(id)
      : env.DB.prepare('SELECT type, data FROM extra_photos WHERE recipe_id=? AND id=?').bind(id, Number(n))
    ).first<{ type: string; data: ArrayBuffer | number[] }>()) || fail(404, 'photo.none');
  const body = p.data instanceof ArrayBuffer ? p.data : new Uint8Array(p.data);
  return new Response(body, {
    headers: {
      'content-type': p.type,
      'cache-control': `${r.public ? 'public' : 'private'}, max-age=31536000, immutable`,
      'x-content-type-options': 'nosniff',
    },
  });
}

/** A photo's bytes from the web, or null: no answer, too big, or not a photo. */
export async function webPhoto(raw: unknown): Promise<Uint8Array | null> {
  const url = safeUrl(raw);
  if (!url) return null;
  try {
    const r = await fetch(url, {
      headers: { accept: 'image/*', 'user-agent': 'Mozilla/5.0 (compatible; Popote; +https://popote.descaps.ca)' },
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok || Number(r.headers.get('content-length') || 0) > LIMITS.photoBytes) return null;
    const bytes = new Uint8Array(await r.arrayBuffer());
    return bytes.length <= LIMITS.photoBytes && imageType(bytes) ? bytes : null;
  } catch (e) {
    console.log('photo:', (e as Error).message);
    return null;
  }
}
/** Fetches a photo from the web for a new recipe (an import). False when it cannot: the recipe is saved without it. */
export async function fetchPhoto(env: Env, id: string, raw: unknown): Promise<boolean> {
  const bytes = await webPhoto(raw);
  if (!bytes) return false;
  try {
    await store(env, id, bytes, safeUrl(raw));
    return true;
  } catch (e) {
    console.log('photo:', (e as Error).message);
    return false;
  }
}
/** POST /api/recipes/:id/photo { url }: a photo from the web (its source's, one dropped from a page), added to the others. */
export async function takePhoto(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  await editable(env, req, id);
  const bytes = (await webPhoto(b.url)) || fail(422, 'photo.notFetched');
  return json({ photo: await store(env, id, bytes, safeUrl(b.url)) } satisfies PhotoAdded);
}
