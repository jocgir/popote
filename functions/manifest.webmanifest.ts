// /manifest.webmanifest: the manifest of the request's language (server/pwa-lang.ts), for a browser that reads it
// before app.js points the page at /manifest.<lang>.webmanifest.
import { langManifest, byLanguage, type PwaEnv } from '../server/pwa-lang.ts';

export const onRequestGet: PagesFunction<PwaEnv> = async ({ request, env }) => {
  const { res } = await langManifest(env, request);
  return byLanguage(res, 'application/manifest+json');
};
