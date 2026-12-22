// A recipe's photo: one per recipe, kept in D1 (table photos), apart from the recipe so the lists stay light.
// The page shrinks a photo before sending it (at most 1600 px, JPEG); an imported photo is fetched from its site as is,
// and skipped when too big. The type is read from the bytes, never from what the sender says.
import { LIMITS } from '../shared/recipe.ts';
import { json, fail, safeUrl } from './util.ts';
import { account, needAccount } from './account.ts';
import { editableRecipe, reach, readRecipe } from './sharing.ts';
import type { Body, Env, RecipeRow } from './types.ts';

/** The photo's address (its version makes a new photo a new address), or null. */
export const photoAddress = (r: Pick<RecipeRow, 'id' | 'photo'>): string | null =>
  r.photo ? `/api/recipes/${encodeURIComponent(r.id)}/photo?v=${r.photo}` : null;

/** The image type of some bytes: JPEG, PNG, WebP or GIF, else null. */
export function imageType(b: Uint8Array): string | null {
  const s = (i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (s(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') return 'image/webp';
  if (s(0, 4) === 'GIF8') return 'image/gif';
  return null;
}
async function store(env: Env, id: string, bytes: Uint8Array): Promise<void> {
  if (!bytes.length) fail(400, 'photo.empty');
  if (bytes.length > LIMITS.photoBytes) fail(413, 'photo.tooBig');
  const type = imageType(bytes) || fail(415, 'photo.badType');
  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO photos (recipe_id, type, data) VALUES (?,?,?) ON CONFLICT(recipe_id) DO UPDATE SET type=excluded.type, data=excluded.data',
    ).bind(id, type, bytes),
    env.DB.prepare('UPDATE recipes SET photo=photo+1 WHERE id=?').bind(id),
  ]);
}
/** The photo is part of the content: its owner and its editors change it. */
async function editable(env: Env, req: Request, id: string): Promise<void> {
  await editableRecipe(env, id, await needAccount(env, req));
}

/** PUT /api/recipes/:id/photo: the image's bytes as the body. */
export async function putPhoto(env: Env, req: Request, id: string): Promise<Response> {
  await editable(env, req, id);
  const size = Number(req.headers.get('content-length') || 0);
  if (size > LIMITS.photoBytes) fail(413, 'photo.tooBig');
  await store(env, id, new Uint8Array(await req.arrayBuffer()));
  return json({ ok: true });
}
/** DELETE /api/recipes/:id/photo */
export async function deletePhoto(env: Env, req: Request, id: string): Promise<Response> {
  await editable(env, req, id);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM photos WHERE recipe_id=?').bind(id),
    env.DB.prepare('UPDATE recipes SET photo=0 WHERE id=?').bind(id),
  ]);
  return json({ ok: true });
}
/** GET /api/recipes/:id/photo: for whoever may read the recipe. Its address changes with it, so it is cached long. */
export async function getPhoto(env: Env, req: Request, id: string): Promise<Response> {
  const r =
    (await env.DB.prepare('SELECT public FROM recipes WHERE id=?').bind(id).first<Pick<RecipeRow, 'public'>>()) ||
    fail(404, 'recipe.notFound');
  if (!r.public) {
    const me = await account(env, req);
    await readRecipe(env, id, me, await reach(env, me));
  }
  const p =
    (await env.DB.prepare('SELECT type, data FROM photos WHERE recipe_id=?')
      .bind(id)
      .first<{ type: string; data: ArrayBuffer | number[] }>()) || fail(404, 'photo.none');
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
/** Fetches a photo from the web for a recipe (an import). False when it cannot: the recipe is saved without it. */
export async function fetchPhoto(env: Env, id: string, raw: unknown): Promise<boolean> {
  const bytes = await webPhoto(raw);
  if (!bytes) return false;
  try {
    await store(env, id, bytes);
    return true;
  } catch (e) {
    console.log('photo:', (e as Error).message);
    return false;
  }
}
/** POST /api/recipes/:id/photo { url }: the photo of its source, taken. Only the photo changes: nothing to translate. */
export async function takePhoto(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  await editable(env, req, id);
  if (!(await fetchPhoto(env, id, b.url))) fail(422, 'photo.notFetched');
  return json({ ok: true });
}
