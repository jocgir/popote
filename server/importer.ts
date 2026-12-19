// POST /api/import { url }: fetches a recipe page and reads its recipe (server/extract.ts), for the editor to show
// before anything is saved. The photo is fetched only when the recipe is saved (photoUrl).
import { json, fail, safeUrl, HttpError } from './util.ts';
import { needAccount } from './account.ts';
import { recipeFromHtml } from './extract.ts';
import type { Body, Env } from './types.ts';

const MAX_PAGE = 4_000_000;

export async function importRecipe(env: Env, req: Request, b: Body): Promise<Response> {
  await needAccount(env, req);
  const url = safeUrl(b.url) || fail(400, 'import.badUrl');
  let html: string;
  try {
    const r = await fetch(url, {
      headers: { accept: 'text/html,application/xhtml+xml', 'accept-language': req.headers.get('accept-language') || 'fr,en;q=0.8',
        'user-agent': 'Mozilla/5.0 (compatible; Popote; +https://popote.descaps.ca)' },
      redirect: 'follow', signal: AbortSignal.timeout(12000)
    });
    if (!r.ok) fail(422, 'import.unreachable', { status: r.status });
    html = (await r.text()).slice(0, MAX_PAGE);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    fail(422, 'import.unreachable', { status: 0 });
  }
  return json(recipeFromHtml(html, url) || fail(422, 'import.noRecipe'));
}
