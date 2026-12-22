// Bundles the UI (src/ui/main.ts and what it imports) into public/app.js, an ES module. French, the UI's source
// language and fallback, is in app.js; each other language's catalog (locales/ui/<lang>.json) becomes its own chunk in
// public/chunks/, named by its content's hash, which the page loads only when it uses that language.
// public/app.js and public/chunks/ are generated: they are git-ignored. npm run dev and npm run deploy build them first.
// Usage: node scripts/build-ui.mjs [--watch]
import * as esbuild from 'esbuild';
import { rmSync } from 'node:fs';

const options = {
  entryPoints: { app: new URL('../src/ui/main.ts', import.meta.url).pathname },
  outdir: new URL('../public/', import.meta.url).pathname,
  chunkNames: 'chunks/[name]-[hash]',
  bundle: true,
  splitting: true,
  format: 'esm',
  target: 'es2022',
  charset: 'utf8',
  logLevel: 'warning',
};

export async function buildUi() {
  rmSync(new URL('../public/chunks/', import.meta.url), { recursive: true, force: true });
  await esbuild.build(options);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes('--watch')) {
    const ctx = await esbuild.context({ ...options, logLevel: 'info' });
    await ctx.watch();
    console.log('Watching src/ui/ → public/app.js');
  } else {
    await buildUi();
    console.log('public/app.js ready');
  }
}
