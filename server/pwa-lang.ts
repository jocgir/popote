// The installable app's name in the page's language, decided by the server: browsers read the manifest and the iOS
// home-screen title from the page as served, before app.js can switch them (descaps-common's startPwa does, after a
// language change). The language is the request's (pickLang: the `lang` cookie, then Accept-Language, else English),
// as the page will pick it: « Popote » in French, « Pie » otherwise, as the build's manifests say.
import { pickLang, type Lang } from 'descaps-common';

type Assets = { fetch: (req: Request | string) => Promise<Response> };
export type PwaEnv = { ASSETS: Assets };

/** The address of a language's manifest (as descaps-common's buildPwa writes them). */
export const manifestPath = (lang: Lang): string => `/manifest.${lang}.webmanifest`;

/** The request's language's manifest, else the default one. */
export async function langManifest(env: PwaEnv, req: Request): Promise<{ lang: Lang; res: Response }> {
  const lang = pickLang(req);
  const res = await env.ASSETS.fetch(new URL(manifestPath(lang), req.url).toString());
  return { lang, res: res.ok ? res : await env.ASSETS.fetch(new URL('/manifest.webmanifest', req.url).toString()) };
}

/**
 * Headers for an answer that depends on the language: revalidated each time. The manifest is also private and varies
 * on Cookie and Accept-Language, so no shared cache mixes languages. The page (`page`) is neither: the service worker
 * keeps it as the app's shell, and it refuses a private answer (a new version would then never install), and it looks
 * it up under '/' without those headers, which a Vary would make miss (the app would stop opening offline). Its
 * language-dependent bits (title, manifest link) are set again by app.js in the page's language anyway.
 */
export function byLanguage(res: Response, type?: string, page = false): Response {
  const out = new Response(res.body, res);
  if (!page) out.headers.set('Vary', 'Cookie, Accept-Language');
  out.headers.set('Cache-Control', page ? 'no-cache' : 'private, no-cache');
  if (type) out.headers.set('Content-Type', type);
  return out;
}

/** What the page says in the request's language: the manifest to link and the app's name, read from that manifest. */
export async function langPageInfo(env: PwaEnv, req: Request): Promise<{ lang: Lang; manifest: string; name: string }> {
  const { lang, res } = await langManifest(env, req);
  const name = res.ok ? String(((await res.json().catch(() => ({}))) as { name?: string }).name || '') : '';
  return { lang, manifest: manifestPath(lang), name };
}
