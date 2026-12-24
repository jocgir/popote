// Popote: the API (Cloudflare Pages Functions + D1)
//
// Accounts are descaps.ca's shared accounts (descaps-common): Popote serves sign-up and sign-in itself (server/auth.ts),
// with one session for every app of the domain. Recipes are shared with the descaps groups, their sub-groups and their
// people (server/sharing.ts). Public recipes are read without an account.
//
// The code lives in server/ (one module per area) and shared/ (rules shared with the page). This file only routes requests.
// Errors are { error, code }: `error` in the request's language (server/i18n.ts, locales/server/, or descaps-common's
// catalogs for a Refusal of the accounts code), `code` the message key.

import { json, fail, HttpError } from '../../server/util.ts';
import { pickLang, Refusal } from 'descaps-common';
import { t } from '../../server/i18n.ts';
import type { ErrorResponse } from '../../shared/api.ts';
import { sessionView, saveLang, saveMeasures, needAccount } from '../../server/account.ts';
import { authRoute, accountRoute, manageRoute } from '../../server/auth.ts';
import { shareOptions } from '../../server/sharing.ts';
import { homeView, listView } from '../../server/lists.ts';
import { tagLabels } from '../../server/tags.ts';
import { exploreView, recipeView, createRecipe, updateRecipe, shareRecipe, deleteRecipe, copyRecipe } from '../../server/recipes.ts';
import { bulkRecipes } from '../../server/bulk.ts';
import { reviewView } from '../../server/review.ts';
import { progressView, saveProgress } from '../../server/progress.ts';
import { getPhoto, putPhoto, takePhoto, arrangePhotos } from '../../server/photos.ts';
import { importRecipe, importLinks, importOne, importSent } from '../../server/importer.ts';
import { dismissSource, readSource, sourcesView } from '../../server/sources.ts';
import {
  askTranslation,
  translationForm,
  saveCorrection,
  translateMine,
  waitingTranslations,
  retryTranslations,
  getReadingLangs,
  putReadingLangs,
  openRecipe,
  waitingTitles,
  type Ctx,
} from '../../server/translations.ts';
import type { Env, Body } from '../../server/types.ts';
import type { Lang } from 'descaps-common';

type Handler = (env: Env, req: Request, body: Body, params: Record<string, string>, lang: Lang, ctx: Ctx) => Promise<Response>;
const routes: { method: string; re: RegExp; fn: Handler; raw?: boolean }[] = [];
/** A route. `raw`: the handler reads the body itself (a photo's bytes). */
const on = (method: string, pattern: string, fn: Handler, raw = false): void => {
  routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn, raw });
};

on('GET', '/session', (env, req, b, p, lang) => sessionView(env, req, lang));
on('PUT', '/lang', (env, req, b) => saveLang(env, req, b));
// Signing up, in and out (descaps-common): any path under /auth, its handler answers its own routes (404 otherwise).
const auth: Handler = (env, req, b, p, lang) => authRoute(env, req, new URL(req.url).pathname.replace(/^\/api\/auth/, ''), b, lang);
on('POST', '/auth(?:/.*)?', auth);
// « My account » (descaps-common): any path under /account, its handler answers its own routes (404 otherwise).
const myAccount: Handler = (env, req, b, p, lang) =>
  accountRoute(env, req, new URL(req.url).pathname.replace(/^\/api\/account/, ''), b, lang);
for (const m of ['GET', 'POST', 'PUT']) on(m, '/account(?:/.*)?', myAccount);
// « Manage the group » (descaps-common): the same route in every app; its handler answers its own routes (404 otherwise).
const manage: Handler = (env, req, b, { gid }) =>
  manageRoute(env, req, gid, new URL(req.url).pathname.replace(/^\/api\/groups\/[^/]+\/manage/, ''), b);
for (const m of ['GET', 'POST']) on(m, '/groups/:gid/manage(?:/.*)?', manage);

on('GET', '/home', (env, req, b, p, lang, ctx) => homeView(env, req, lang, ctx));
on('GET', '/recipes', (env, req, b, p, lang, ctx) => listView(env, req, lang, ctx));
on('GET', '/explore', (env, req, b, p, lang, ctx) => exploreView(env, req, lang, ctx));
// The categories' names in the page's language (server/tags.ts).
on('GET', '/tags', (env, req, b, p, lang) => tagLabels(env, req, lang));
// « Review categories » (server/review.ts); its actions are those of POST /recipes/bulk.
on('GET', '/categories/review', (env, req, b, p, lang) => reviewView(env, req, lang));
on('GET', '/share-options', async (env, req, b, p, lang) => json(await shareOptions(env, await needAccount(env, req), lang)));
on('POST', '/recipes', (env, req, b, p, lang, ctx) => createRecipe(env, req, b, lang, ctx));
// One action on a list's selection (server/bulk.ts).
on('POST', '/recipes/bulk', (env, req, b, p, lang) => bulkRecipes(env, req, b, lang));
on('GET', '/recipes/:id', (env, req, b, { id }, lang, ctx) => recipeView(env, req, id, lang, ctx));
on('PUT', '/recipes/:id', (env, req, b, { id }, lang, ctx) => updateRecipe(env, req, id, b, lang, ctx));
on('PUT', '/recipes/:id/sharing', (env, req, b, { id }) => shareRecipe(env, req, id, b));
on('DELETE', '/recipes/:id', (env, req, b, { id }) => deleteRecipe(env, req, id));
on('POST', '/recipes/:id/copy', (env, req, b, { id }) => copyRecipe(env, req, id));
// The ticks and servings of someone cooking, on all their devices (server/progress.ts).
on('GET', '/recipes/:id/progress', (env, req, b, { id }) => progressView(env, req, id));
on('PUT', '/recipes/:id/progress', (env, req, b, { id }) => saveProgress(env, req, id, b));
on('GET', '/recipes/:id/photo', (env, req, b, { id }) => getPhoto(env, req, id));
on('PUT', '/recipes/:id/photo', (env, req, b, { id }) => putPhoto(env, req, id), true);
on('POST', '/recipes/:id/photo', (env, req, b, { id }) => takePhoto(env, req, id, b));
on('GET', '/recipes/:id/photos/:n', (env, req, b, { id, n }) => getPhoto(env, req, id, n));
on('PUT', '/recipes/:id/photos', (env, req, b, { id }) => arrangePhotos(env, req, id, b));
// A recipe's source read again (server/sources.ts), and « Check the sources ».
on('GET', '/sources', (env, req, b, p, lang) => sourcesView(env, req, lang));
on('POST', '/recipes/:id/source', (env, req, b, { id }) => readSource(env, req, id, b));
on('PUT', '/recipes/:id/source/dismissed', (env, req, b, { id }) => dismissSource(env, req, id));
on('POST', '/import', (env, req, b) => importRecipe(env, req, b));
// A bulk import (#bulk): the recipes to choose from, then each one imported.
on('POST', '/import/links', (env, req, b) => importLinks(env, req, b));
on('POST', '/import/sent', (env, req, b) => importSent(env, req, b));
on('POST', '/import/one', (env, req, b, p, lang, ctx) => importOne(env, req, b, lang, ctx));
// Recipes in several languages (server/translations.ts).
on('POST', '/recipes/:id/opened', (env, req, b, { id }, lang, ctx) => openRecipe(env, req, id, lang, ctx));
on('GET', '/titles', (env, req, b, p, lang, ctx) => waitingTitles(env, req, lang, ctx));
on('POST', '/recipes/:id/translate', (env, req, b, { id }, lang, ctx) => askTranslation(env, req, id, b, ctx));
on('GET', '/recipes/:id/translations/:lang', (env, req, b, { id, lang }) => translationForm(env, req, id, lang));
on('PUT', '/recipes/:id/translations/:lang', (env, req, b, { id, lang }) => saveCorrection(env, req, id, lang, b));
on('POST', '/translations/batch', (env, req, b, p, lang, ctx) => translateMine(env, req, b, ctx));
on('GET', '/translations/waiting', (env, req, b, p, lang, ctx) => waitingTranslations(env, req, lang, ctx));
on('POST', '/translations/retry', (env, req, b, p, lang, ctx) => retryTranslations(env, req, b, lang, ctx));
on('GET', '/reading-langs', (env, req) => getReadingLangs(env, req));
on('PUT', '/reading-langs', (env, req, b) => putReadingLangs(env, req, b));
on('PUT', '/measures', (env, req, b) => saveMeasures(env, req, b));

/** A JSON body: a recipe with long steps stays well under this. */
const MAX_JSON = 200_000;

export async function onRequest(context: EventContext<Env, 'path', unknown>): Promise<Response> {
  const { request, env, params } = context;
  const ctx: Ctx = { waitUntil: p => context.waitUntil(p) };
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
        try {
          body = text ? JSON.parse(text) : {};
        } catch {
          fail(400, 'request.badJson');
        }
        if (!body || typeof body !== 'object' || Array.isArray(body)) body = {};
      }
      const groups = Object.fromEntries(Object.entries(m.groups || {}).map(([k, v]) => [k, decodeURIComponent(v)]));
      return await r.fn(env, request, body, groups, lang, ctx);
    }
    fail(404, 'request.notFound');
  } catch (e) {
    if (e instanceof HttpError) return json({ error: t(lang, e.key, e.params), code: e.key } satisfies ErrorResponse, e.status);
    if (e instanceof Refusal) return json({ error: e.text(lang), code: e.key } satisfies ErrorResponse, e.status);
    console.error(e);
    return json({ error: t(lang, 'request.serverError'), code: 'request.serverError' } satisfies ErrorResponse, 500);
  }
}
