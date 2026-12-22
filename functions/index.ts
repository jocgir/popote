// « / »: the page, with the installable app's name in the request's language (server/pwa-lang.ts): the manifest link,
// the iOS home-screen title and <title>, which browsers read before app.js runs.
import { langPageInfo, byLanguage, type PwaEnv } from '../server/pwa-lang.ts';

export const onRequestGet: PagesFunction<PwaEnv> = async ({ request, env }) => {
  const page = await env.ASSETS.fetch(request);
  if (!page.ok || !(page.headers.get('Content-Type') || '').includes('text/html')) return page;
  const { lang, manifest, name } = await langPageInfo(env, request);
  const rewritten = new HTMLRewriter()
    .on('link[rel="manifest"]', {
      element: e => {
        e.setAttribute('href', manifest);
      },
    })
    .on('meta[name="apple-mobile-web-app-title"]', {
      element: e => {
        if (name) e.setAttribute('content', name);
      },
    })
    .on('title', {
      element: e => {
        if (name) e.setInnerContent(name);
      },
    })
    .on('html', {
      element: e => {
        e.setAttribute('lang', lang);
      },
    })
    .transform(page);
  // Kept by the service worker as the shell: revalidated, never private (server/pwa-lang.ts).
  return byLanguage(rewritten, undefined, true);
};
