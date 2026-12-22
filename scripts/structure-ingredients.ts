// Converting the recipes written before measured lines: each text ingredient line that starts with a quantity is read
// (shared/units.ts, in the recipe's language) into { q, u, t }, the others stay text; recipes without a language get
// the one their text is clearly in (French or English), else the one given. Writes a report first; changes nothing without --apply. The report and the database's contents are
// the family's recipes: keep the report out of the repository.
//
//   node scripts/structure-ingredients.ts --local|--remote --report <file> [--lang fr] [--apply]
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isLang, type Lang } from 'descaps-common';
import { LIMITS, cleanIngredients, isAlternative, isHeading } from '../shared/recipe.ts';
import { formatIngredient, guessLang, parseIngredient, type Ingredient } from '../shared/units.ts';

const args = process.argv.slice(2);
const where = args.includes('--remote') ? '--remote' : args.includes('--local') ? '--local' : null;
const reportFile = args[args.indexOf('--report') + 1];
const fallback = args.includes('--lang') ? args[args.indexOf('--lang') + 1] : 'fr';
if (!where || !args.includes('--report') || !reportFile || !isLang(fallback)) {
  console.error('Usage: node scripts/structure-ingredients.ts --local|--remote --report <file> [--lang fr] [--apply]');
  process.exit(1);
}
const wrangler = (...a: string[]): string =>
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', where, ...a], { encoding: 'utf8', maxBuffer: 1 << 28 });

type Row = { id: string; title: string; ingredients: string; steps: string; lang: string | null };
const rows: Row[] = JSON.parse(wrangler('--json', '--command', 'SELECT id, title, ingredients, steps, lang FROM recipes ORDER BY title'))[0]
  .results;

const report: string[] = [];
const sql: string[] = [];
let measured = 0,
  unread = 0,
  rewritten = 0,
  changed = 0;
const quote = (s: string): string => `'${s.replace(/'/g, "''")}'`;
for (const r of rows) {
  let old: Ingredient[] = [],
    steps: string[] = [];
  try {
    old = JSON.parse(r.ingredients || '[]');
    steps = JSON.parse(r.steps || '[]');
  } catch {
    /* left as it is */
  }
  // Its language: the one it has, else the one its text is clearly in, else the one given.
  const lang: Lang = isLang(r.lang) ? r.lang : (guessLang([...old.filter(x => typeof x === 'string'), ...steps].map(String)) ?? fallback);
  const next = cleanIngredients(old, lang, LIMITS.ingredients, LIMITS.line);
  // Each text line next to what it becomes: a measured line written back, or the text kept.
  const lines: string[] = [];
  for (const x of old) {
    if (typeof x !== 'string' || !x.trim() || isHeading(x) || isAlternative(x)) continue;
    const m = parseIngredient(x.replace(/\s+/g, ' ').trim(), lang);
    if (!m) {
      if (/^\s*[\d½¼¾⅓⅔⅛]/.test(x)) {
        unread++;
        lines.push(`  ?  ${x}   (kept as text)`);
      }
      continue;
    }
    measured++;
    const after = formatIngredient(m, 1, lang);
    if (after !== x.trim()) {
      rewritten++;
      lines.push(`  ~  ${x.trim()}\n     → ${after}   ${JSON.stringify(m)}`);
    }
  }
  // Text lines that become headings (a group's name written without its colon).
  const before = new Set(old.filter((x): x is string => typeof x === 'string' && isHeading(x)).map(x => x.trim()));
  for (const x of next) if (typeof x === 'string' && isHeading(x) && !before.has(x.trim())) lines.push(`  #  ${x}   (heading)`);
  const json = JSON.stringify(next);
  if (json !== JSON.stringify(old) || r.lang !== lang) {
    changed++;
    sql.push(
      `UPDATE recipes SET ingredients=${quote(json)}, lang=${quote(lang)} WHERE id=${quote(r.id)} AND ingredients=${quote(r.ingredients)};`,
    );
  }
  if (lines.length) report.push(`${r.title} (${lang})\n${lines.join('\n')}`);
}
report.unshift(
  `${rows.length} recipes, ${changed} to change. ${measured} lines measured (${rewritten} written differently, shown with ~), ${unread} lines with a number kept as text (?); new headings shown with #.\n`,
);
writeFileSync(reportFile, report.join('\n\n') + '\n');
console.log(report[0].trim(), `\nReport: ${reportFile}`);

if (args.includes('--apply') && sql.length) {
  const file = join(mkdtempSync(join(tmpdir(), 'popote-')), 'structure.sql');
  writeFileSync(file, sql.join('\n') + '\n');
  wrangler('--file', file, '--yes');
  console.log(`${sql.length} recipes changed.`);
}
