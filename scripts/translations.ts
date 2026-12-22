// Translating the recipes outside the app: the one-time backfill of the existing recipes (each one in French and in
// English), and comparing Workers AI models. The recipes are the family's: everything this script writes goes to
// export/ (git-ignored) or a folder you name outside the repository. Never commit it.
//
//   node scripts/translations.ts export  --local|--remote --out <dir> [--to fr,en] [--limit n] [--sample n]
//       One job per recipe and missing language (<id>.<lang>.job.json): its texts (shared/translation.ts, segments),
//       their hash, and the prompt the app sends. Recipes without a language get the one their text is in (else
//       French), written back only with --apply-lang.
//   node scripts/translations.ts compare --in <dir> --models <model,model> [--limit n]
//       Runs each job on each Workers AI model (REST API, with Wrangler's login), writes <id>.<lang>.<model>.out.json
//       and compare.md: each text side by side, tokens, neurons, cost, time, failures.
//   node scripts/translations.ts report  --in <dir> --label <name>
//       The review report of the translations made outside Workers AI (<id>.<lang>.<name>.out.json, {"t": [...]},
//       for instance by a Claude model): report-<name>.md.
//   node scripts/translations.ts apply   --local|--remote --in <dir> --label <name> [--yes]
//       Stores them as machine translations (model <name>), skipping a recipe changed since its job and any
//       translation already there. Without --yes, only writes the SQL (apply-<name>.sql) and says what it would do.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { isLang, type Lang } from 'descaps-common';
import { applySegments, segments, sourceHash, AUTO_LANGS, type Segment, type Translatable } from '../shared/translation.ts';
import { guessLang } from '../shared/units.ts';
import { MODELS, neurons, prompt, readAnswer, request } from '../server/translate.ts';

const args = process.argv.slice(2);
const cmd = args[0];
const opt = (name: string): string | undefined => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const where = args.includes('--remote') ? '--remote' : args.includes('--local') ? '--local' : null;
const die = (msg: string): never => {
  console.error(msg);
  process.exit(1);
};
const d1 = (...a: string[]): string =>
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', where ?? die('--local or --remote'), ...a], {
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  });
const query = <T>(sql: string): T[] => JSON.parse(d1('--json', '--command', sql))[0].results as T[];
const quote = (s: string | null): string => (s === null ? 'NULL' : `'${s.replace(/'/g, "''")}'`);

export interface Job {
  id: string;
  title: string;
  from: Lang;
  to: Lang;
  hash: string;
  text: Translatable;
  segments: Segment[];
  setLang: boolean;
}
type Row = {
  id: string;
  title: string;
  summary: string | null;
  yield: string | null;
  notes: string | null;
  ingredients: string;
  steps: string;
  lang: string | null;
  have: string | null;
};
const list = (s: string): unknown[] => {
  try {
    const v = JSON.parse(s || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const jobFile = (dir: string, j: Pick<Job, 'id' | 'to'>, suffix: string): string => join(dir, `${j.id}.${j.to}.${suffix}`);
const jobs = (dir: string): Job[] =>
  readdirSync(dir)
    .filter(f => f.endsWith('.job.json'))
    .sort()
    .map(f => JSON.parse(readFileSync(join(dir, f), 'utf8')));

async function exportJobs(): Promise<void> {
  const out = opt('--out') ?? die('--out <dir>');
  const to = (opt('--to') ?? AUTO_LANGS.join(',')).split(',').filter(isLang);
  mkdirSync(out, { recursive: true });
  // Before migration 0006 there is no translation yet.
  const has = query<{ n: number }>("SELECT COUNT(*) n FROM sqlite_master WHERE name='recipe_translations'")[0].n > 0;
  const rows = query<Row>(`SELECT r.id, r.title, r.summary, r.yield, r.notes, r.ingredients, r.steps, r.lang,
    ${has ? '(SELECT group_concat(lang) FROM recipe_translations t WHERE t.recipe_id=r.id)' : 'NULL'} have FROM recipes r ORDER BY r.created`);
  let picked = rows;
  // A sample spread over the book (every k-th recipe), so the report shows the whole range of recipes.
  const sample = Number(opt('--sample')) || 0;
  if (sample && rows.length > sample) picked = rows.filter((_, k) => k % Math.floor(rows.length / sample) === 0).slice(0, sample);
  const limit = Number(opt('--limit')) || Infinity;
  let n = 0,
    langs = 0;
  for (const r of picked) {
    const text: Translatable = {
      title: r.title,
      summary: r.summary,
      yield: r.yield,
      notes: r.notes,
      ingredients: list(r.ingredients) as Translatable['ingredients'],
      steps: list(r.steps).map(String),
    };
    const setLang = !isLang(r.lang);
    const from: Lang = isLang(r.lang)
      ? r.lang
      : (guessLang([r.title, ...text.ingredients.map(x => (typeof x === 'string' ? x : x.t)), ...text.steps]) ?? 'fr');
    if (setLang) langs++;
    const have = (r.have ?? '').split(',');
    for (const l of to) {
      if (l === from || have.includes(l) || n >= limit) continue;
      const job: Job = {
        id: r.id,
        title: r.title,
        from,
        to: l,
        hash: await sourceHash(text, from),
        text,
        segments: segments(text),
        setLang,
      };
      writeFileSync(jobFile(out, job, 'job.json'), JSON.stringify(job, null, 1));
      n++;
    }
  }
  console.log(`${rows.length} recipes, ${picked.length} picked, ${langs} without a language; ${n} jobs in ${out}`);
  if (args.includes('--apply-lang') && langs) {
    const sql = jobs(out)
      .filter(j => j.setLang)
      .map(j => `UPDATE recipes SET lang=${quote(j.from)} WHERE id=${quote(j.id)} AND lang IS NULL;`);
    writeFileSync(join(out, 'lang.sql'), [...new Set(sql)].join('\n') + '\n');
    d1('--file', join(out, 'lang.sql'), '--yes');
    console.log(`${new Set(sql).size} languages written.`);
  }
}

/** Workers AI over its REST API, with Wrangler's login (or CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID). */
function cloudflare(): { account: string; token: string } {
  const token =
    process.env.CLOUDFLARE_API_TOKEN ||
    execFileSync('npx', ['wrangler', 'auth', 'token'], { encoding: 'utf8' }).trim().split('\n').at(-1)!.trim();
  const account =
    process.env.CLOUDFLARE_ACCOUNT_ID ||
    (execFileSync('npx', ['wrangler', 'whoami'], { encoding: 'utf8' }).match(/\b[0-9a-f]{32}\b/)?.[0] ?? die('CLOUDFLARE_ACCOUNT_ID'));
  return { account, token };
}
async function run(
  cf: { account: string; token: string },
  model: string,
  j: Job,
): Promise<{ texts: unknown[] | null; input: number; output: number; ms: number; raw: string; error?: string }> {
  const t0 = Date.now();
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${cf.account}/ai/run/${model}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${cf.token}`, 'content-type': 'application/json' },
    body: JSON.stringify(request(model, prompt(j.segments, j.from, j.to))),
  });
  const body = (await res.json()) as {
    success?: boolean;
    errors?: { message: string }[];
    result?: {
      response?: unknown;
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
  };
  const ms = Date.now() - t0;
  if (!res.ok || !body.result)
    return {
      texts: null,
      input: 0,
      output: 0,
      ms,
      raw: JSON.stringify(body).slice(0, 2000),
      error: body.errors?.map(e => e.message).join('; ') || String(res.status),
    };
  const answer = body.result.response ?? body.result.choices?.[0]?.message?.content ?? '';
  return {
    texts: readAnswer(answer),
    input: body.result.usage?.prompt_tokens ?? 0,
    output: body.result.usage?.completion_tokens ?? 0,
    ms,
    raw: typeof answer === 'string' ? answer : JSON.stringify(answer),
  };
}
const short = (m: string): string => m.replace(/^@cf\//, '').replace(/[^\w.-]+/g, '_');

async function compare(): Promise<void> {
  const dir = opt('--in') ?? die('--in <dir>');
  const models = (opt('--models') ?? Object.keys(MODELS).join(',')).split(',');
  const limit = Number(opt('--limit')) || Infinity;
  const cf = cloudflare();
  const all = jobs(dir).slice(0, limit);
  const totals = Object.fromEntries(models.map(m => [m, { n: 0, ok: 0, input: 0, output: 0, neurons: 0, ms: 0 }]));
  const md: string[] = [`# Workers AI models on ${all.length} recipe translations\n`];
  for (const j of all) {
    md.push(`## ${j.title} (${j.from} → ${j.to}, ${j.segments.length} texts)\n`);
    const outs: Record<string, unknown[] | null> = {};
    for (const m of models) {
      const r = await run(cf, m, j);
      const fits = r.texts ? applySegments(j.text, r.texts, j.to) : null;
      const t = totals[m];
      t.n++;
      t.ms += r.ms;
      t.input += r.input;
      t.output += r.output;
      t.neurons += neurons(m, r.input, r.output);
      if (fits) t.ok++;
      outs[m] = fits ? r.texts : null;
      writeFileSync(
        join(dir, `${j.id}.${j.to}.${short(m)}.out.json`),
        JSON.stringify({ t: r.texts, input: r.input, output: r.output, ms: r.ms, error: r.error, raw: fits ? undefined : r.raw }, null, 1),
      );
      md.push(
        `- **${short(m)}**: ${fits ? 'ok' : `FAILED (${r.error ?? 'answer did not fit'})`}, ${r.input} in / ${r.output} out tokens, ${neurons(m, r.input, r.output).toFixed(1)} neurons, ${(r.ms / 1000).toFixed(1)} s`,
      );
      console.log(`${j.id} ${j.to} ${short(m)}: ${fits ? 'ok' : 'FAILED'} ${(r.ms / 1000).toFixed(1)}s`);
    }
    md.push('', `| kind | original | ${models.map(short).join(' | ')} |`, `|---|---|${models.map(() => '---').join('|')}|`);
    j.segments.forEach((s, k) =>
      md.push(`| ${s.kind} | ${cell(s.text)} | ${models.map(m => cell(String(outs[m]?.[k] ?? '—'))).join(' | ')} |`),
    );
    md.push('');
  }
  md.splice(
    1,
    0,
    '| model | fit | tokens in / out | neurons | per translation | $ per translation (beyond the free quota) | translations per free day (8,000 neurons) | mean time |',
    '|---|---|---|---|---|---|---|---|',
    ...models.map(m => {
      const t = totals[m],
        per = t.neurons / Math.max(t.n, 1);
      return `| ${short(m)} | ${t.ok}/${t.n} | ${t.input} / ${t.output} | ${t.neurons.toFixed(0)} | ${per.toFixed(1)} | $${((per * 0.011) / 1000).toFixed(5)} | ${Math.floor(8000 / Math.max(per, 0.01))} | ${(t.ms / Math.max(t.n, 1) / 1000).toFixed(1)} s |`;
    }),
    '',
  );
  writeFileSync(join(dir, 'compare.md'), md.join('\n'));
  console.log(`Report: ${join(dir, 'compare.md')}`);
}
const cell = (s: string): string => s.replace(/\|/g, '\\|').replace(/\n/g, '<br>');

function report(): void {
  const dir = opt('--in') ?? die('--in <dir>');
  const label = opt('--label') ?? die('--label <name>');
  const md: string[] = [];
  let ok = 0,
    bad = 0,
    missing = 0;
  const flagged: string[] = [];
  for (const j of jobs(dir)) {
    const f = jobFile(dir, j, `${label}.out.json`);
    if (!existsSync(f)) {
      missing++;
      continue;
    }
    const texts = readAnswer(readFileSync(f, 'utf8'));
    const fits = texts ? applySegments(j.text, texts, j.to) : null;
    if (fits) ok++;
    else bad++;
    // An ingredient whose name still starts with a unit the app did not recognise (« t. de farine »): the quantity is
    // measured, the unit is not, and no translation can get it right. Fix the recipe rather than the translation.
    const odd = j.segments.filter(s => s.kind === 'ingredient' && /^\p{L}{1,5}\.\s/u.test(s.text)).map(s => s.text);
    if (odd.length) flagged.push(`- ${j.title}: ${odd.join(' · ')}`);
    md.push(
      `## ${j.title} (${j.from} → ${j.to})${fits ? '' : ' — DOES NOT FIT, not applied'}\n`,
      `| kind | original | ${label} |`,
      '|---|---|---|',
    );
    j.segments.forEach((s, k) => md.push(`| ${s.kind} | ${cell(s.text)} | ${cell(String(texts?.[k] ?? '—'))} |`));
    md.push('');
  }
  if (flagged.length) md.unshift('## Ingredient names starting with an unrecognised unit (fix the recipe first)\n', ...flagged, '');
  md.unshift(`# Backfill by ${label}: ${ok} translations fit, ${bad} do not, ${missing} not made yet\n`);
  writeFileSync(join(dir, `report-${label}.md`), md.join('\n'));
  console.log(md[0].trim(), `\nReport: ${join(dir, `report-${label}.md`)}`);
}

async function apply(): Promise<void> {
  const dir = opt('--in') ?? die('--in <dir>');
  const label = opt('--label') ?? die('--label <name>');
  const now = new Date().toISOString();
  const sql: string[] = [];
  for (const j of jobs(dir)) {
    const f = jobFile(dir, j, `${label}.out.json`);
    if (!existsSync(f)) continue;
    const t = applySegments(j.text, readAnswer(readFileSync(f, 'utf8')) ?? [], j.to);
    if (!t) continue;
    if (j.setLang) sql.push(`UPDATE recipes SET lang=${quote(j.from)} WHERE id=${quote(j.id)} AND lang IS NULL;`);
    // Never over a translation already there. Made from an older text, the app sees it by its hash and translates again.
    sql.push(`INSERT OR IGNORE INTO recipe_translations (recipe_id, lang, title, summary, yield, notes, ingredients, steps, origin, review, source_hash, model, created, updated)
  SELECT ${[j.id, j.to, t.title, t.summary, t.yield, t.notes, JSON.stringify(t.ingredients), JSON.stringify(t.steps)].map(quote).join(', ')}, 'machine', 0, ${quote(j.hash)}, ${quote(label)}, ${quote(now)}, ${quote(now)}
  WHERE EXISTS (SELECT 1 FROM recipes WHERE id=${quote(j.id)});`);
  }
  const file = join(dir, `apply-${label}.sql`);
  writeFileSync(file, [...new Set(sql)].join('\n') + '\n');
  const n = sql.filter(s => s.startsWith('INSERT')).length;
  if (!args.includes('--yes')) {
    console.log(`${n} translations ready in ${file}. Nothing written: add --yes to write them (${where}).`);
    return;
  }
  d1('--file', file, '--yes');
  console.log(`${n} translations written (${where}). The app checks each one's hash: a recipe changed since is translated again.`);
}

if (cmd === 'export') await exportJobs();
else if (cmd === 'compare') await compare();
else if (cmd === 'report') report();
else if (cmd === 'apply') await apply();
else die('Usage: node scripts/translations.ts export|compare|report|apply … (see the top of the file)');
