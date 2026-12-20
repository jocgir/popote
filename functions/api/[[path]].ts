// Popote: the API (Cloudflare Pages Functions + D1)
//
// No passwords of its own: Popote uses the Potluck account of the browser (its session cookie, for the whole domain),
// and Potluck's groups, their families and their people as whom recipes are shared with (server/sharing.ts). Public
// recipes are read without an account.
//
// The code lives in server/ (one module per area) and shared/ (rules shared with the page). This file only routes requests.
// Errors are { error, code }: `error` in the request's language (server/i18n.ts, locales/server/), `code` the message key.

import { json, fail, HttpError } from '../../server/util.ts';
import { pickLang } from 'descaps-common';
import { t } from '../../server/i18n.ts';
import type { ErrorResponse } from '../../shared/api.ts';
import { sessionView, saveLang, needAccount } from '../../server/account.ts';
import { shareOptions } from '../../server/sharing.ts';
import { homeView, listView } from '../../server/lists.ts';
import { exploreView, recipeView, createRecipe, updateRecipe, deleteRecipe, copyRecipe } from '../../server/recipes.ts';
import { getPhoto, putPhoto, deletePhoto } from '../../server/photos.ts';
import { importRecipe } from '../../server/importer.ts';
import type { Env, Body } from '../../server/types.ts';
import type { Lang } from 'descaps-common';

type Handler = (env: Env, req: Request, body: Body, params: Record<string, string>, lang: Lang) => Promise<Response>;
const routes: { method: string; re: RegExp; fn: Handler; raw?: boolean }[] = [];
/** A route. `raw`: the handler reads the body itself (a photo's bytes). */
const on = (method: string, pattern: string, fn: Handler, raw = false): void => {
  routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn, raw });
};

on('GET', '/session', (env, req, b, p, lang) => sessionView(env, req, lang));
on('PUT', '/lang', (env, req, b) => saveLang(env, req, b));

on('GET', '/home', (env, req, b, p, lang) => homeView(env, req, lang));
on('GET', '/recipes', (env, req, b, p, lang) => listView(env, req, lang));
on('GET', '/explore', (env, req) => exploreView(env, req));
on('GET', '/share-options', async (env, req, b, p, lang) => json(await shareOptions(env, await needAccount(env, req), lang)));
on('POST', '/recipes', (env, req, b, p, lang) => createRecipe(env, req, b, lang));
on('GET', '/recipes/:id', (env, req, b, { id }, lang) => recipeView(env, req, id, lang));
on('PUT', '/recipes/:id', (env, req, b, { id }, lang) => updateRecipe(env, req, id, b, lang));
on('DELETE', '/recipes/:id', (env, req, b, { id }) => deleteRecipe(env, req, id));
on('POST', '/recipes/:id/copy', (env, req, b, { id }) => copyRecipe(env, req, id));
on('GET', '/recipes/:id/photo', (env, req, b, { id }) => getPhoto(env, req, id));
on('PUT', '/recipes/:id/photo', (env, req, b, { id }) => putPhoto(env, req, id), true);
on('DELETE', '/recipes/:id/photo', (env, req, b, { id }) => deletePhoto(env, req, id));
on('POST', '/import', (env, req, b) => importRecipe(env, req, b));

/** A JSON body: a recipe with long steps stays well under this. */
const MAX_JSON = 200_000;

export async function onRequest({ request, env, params }: EventContext<Env, 'path', unknown>): Promise<Response> {
  const path = '/' + ([] as string[]).concat(params.path || []).join('/');
  const lang = pickLang(request);
  try {
    for (const r of routes) {
      if (r.method !== request.method) continue;
      const m = path.match(r.re);
      if (!m) continue;
      // Untrusted JSON: each handler reads the fields it needs and checks them.
      let body: Body = {};
      if (!r.raw && request.method !== 'GET' && request.method !== 'DELETE') {
        const text = await request.text();
        if (text.length > MAX_JSON) fail(413, 'request.tooBig');
        try { body = text ? JSON.parse(text) : {}; } catch { fail(400, 'request.badJson'); }
        if (!body || typeof body !== 'object' || Array.isArray(body)) body = {};
      }
      const groups = Object.fromEntries(Object.entries(m.groups || {}).map(([k, v]) => [k, decodeURIComponent(v)]));
      return await r.fn(env, request, body, groups, lang);
    }
    fail(404, 'request.notFound');
  } catch (e) {
    if (e instanceof HttpError) return json({ error: t(lang, e.key, e.params), code: e.key } satisfies ErrorResponse, e.status);
    console.error(e);
    return json({ error: t(lang, 'request.serverError'), code: 'request.serverError' } satisfies ErrorResponse, 500);
  }
}
