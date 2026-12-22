// An optional scheduled Worker that drains the translation queue when nobody is using the app. Pages Functions have no
// cron: without it, the queue drains only as people visit (one translation per recipe shown or home page loaded), so a
// batch (« all my recipes ») or a day's work left for tomorrow waits for visits. This Worker runs the same code
// (server/translate.ts) once an hour, on the same database and Workers AI, within the same daily budget.
// Deploy: cp workers/translate-cron/wrangler.example.toml workers/translate-cron/wrangler.toml (fill in the database id),
// then npx wrangler deploy -c workers/translate-cron/wrangler.toml
import { drain } from '../../server/translate.ts';
import type { Env } from '../../server/types.ts';

/** Translations per run (about 5 seconds each): at most 144 a day, within the same daily budget anyway. */
const PER_RUN = 6;

export default {
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      drain(env, PER_RUN).then(out => {
        if (out.length) console.log('Translations:', out.join(' '));
      }),
    );
  },
};
