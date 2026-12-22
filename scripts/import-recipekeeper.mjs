// Imports a Recipe Keeper export (the zip of recipes.html and images/) into one account's book.
//
// Usage:
//   node scripts/import-recipekeeper.mjs <export.zip> --email you@example.com [--remote] [--share private|groups|public] [--dry-run]
//
// --email   the account the recipes go to (found by one of its confirmed addresses in the shared database, binding PL)
// --remote  write to the online databases; without it, the local ones (npm run dev)
// --share   private (the default), groups (every group of the account), or public
// --dry-run read and check everything, write the SQL file and say what would be imported, change nothing
//
// The recipes keep their tags (courses and categories, near-duplicates merged: server/recipekeeper.ts), times,
// yields, notes, sources and their photos (at most LIMITS.photos). Each recipe remembers its origin
// (recipekeeper:<its Recipe Keeper id>), so running the import again, here or with the app's « Import from Recipe
// Keeper » button, updates the recipes instead of doubling them (an update keeps how each one is shared, and adds the photos it does not have yet). Real recipes and photos never go in git: keep the zip out of the repository.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { keeperRecipes } from '../server/recipekeeper.ts';
import { imageType } from '../server/photos.ts';
import { LIMITS, cleanIngredients } from '../shared/recipe.ts';
import { guessLang } from '../shared/units.ts';
import { isLang, MINE } from 'descaps-common';

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    email: { type: 'string' },
    remote: { type: 'boolean', default: false },
    share: { type: 'string', default: 'private' },
    'dry-run': { type: 'boolean', default: false },
  },
});
const zip = positionals[0];
if (!zip || !o.email || !['private', 'groups', 'public'].includes(o.share)) {
  console.error(
    'Usage: node scripts/import-recipekeeper.mjs <export.zip> --email you@example.com [--remote] [--share private|groups|public] [--dry-run]',
  );
  process.exit(1);
}
const where = o.remote ? '--remote' : '--local';
/** D1 refuses a statement over 100 KB: a photo (in hex, twice its size) must stay under this, else it is shrunk. */
const MAX_PHOTO = 45_000;
const q = s => (s == null ? 'NULL' : `'${String(s).replace(/'/g, "''")}'`);
const d1 = (db, sql) =>
  JSON.parse(
    execFileSync('npx', ['wrangler', 'd1', 'execute', db, where, '--json', '--command', sql], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    }),
  )[0].results;

// The account and its groups, in the shared database: membership through a confirmed address, as in the app.
const email = o.email.trim().toLowerCase();
const account = d1('PL', `SELECT a.id, a.lang FROM account_emails e JOIN accounts a ON a.id=e.account_id WHERE e.email=${q(email)}`)[0];
if (!account) {
  console.error(`No account with the confirmed address ${email} (${o.remote ? 'online' : 'local'} database).`);
  process.exit(1);
}
const members = d1('PL', `SELECT m.group_id, m.name FROM members m WHERE m.active=1 AND ${MINE.replaceAll('?1', q(account.id))}`);
const groups = [...new Set(members.map(m => m.group_id))];
const names = new Map();
for (const m of members) names.set(m.name, (names.get(m.name) || 0) + 1);
const author = [...names].sort((a, b) => b[1] - a[1])[0]?.[0] || email.split('@')[0];
if (o.share === 'groups' && !groups.length) {
  console.error('This account is a member of no group: use --share private or public.');
  process.exit(1);
}

// The export.
const dir = mkdtempSync(join(tmpdir(), 'popote-rk-'));
try {
  execFileSync('unzip', ['-q', '-o', resolve(zip), '-d', dir]);
  const html = join(dir, 'recipes.html');
  if (!existsSync(html)) throw new Error('No recipes.html in this zip: is it a Recipe Keeper export?');
  const recipes = keeperRecipes(readFileSync(html, 'utf8'));
  const id = r =>
    createHash('sha256')
      .update(account.id + '|' + r.keeperId)
      .digest('base64url')
      .slice(0, 16);

  /** A photo's bytes, shrunk (macOS sips) when too big for one statement, and the hash of its file; null when it cannot be read. */
  const photo = p => {
    let file = join(dir, p);
    if (!existsSync(file)) return null;
    const hash = createHash('sha256').update(readFileSync(file)).digest('hex');
    if (statSync(file).size > MAX_PHOTO) {
      const small = join(dir, 'small-' + p.replace(/\W/g, '_') + '.jpg');
      for (const size of [1000, 800, 640, 500]) {
        try {
          execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', 'low', '-Z', String(size), file, '--out', small], {
            stdio: 'ignore',
          });
        } catch {
          break;
        }
        if (statSync(small).size <= MAX_PHOTO) {
          file = small;
          break;
        }
      }
      if (statSync(file).size > MAX_PHOTO) return null;
    }
    const bytes = readFileSync(file),
      type = imageType(bytes);
    return type && { bytes, type, hash };
  };

  const now = new Date().toISOString();
  const lines = [],
    report = { photos: 0, noPhoto: [] };
  for (const r of recipes) {
    const read = r.photos.map(photo),
      photos = [...new Map(read.filter(Boolean).map(p => [p.hash, p])).values()].slice(0, LIMITS.photos),
      origin = 'recipekeeper:' + r.keeperId;
    // Its language: the one its text is clearly in, else the account's, else French; its lines with a quantity are read in it.
    const lang = guessLang([...r.ingredients, ...r.steps]) ?? (isLang(account.lang) ? account.lang : 'fr');
    const cols = {
      author,
      title: r.title,
      summary: null,
      servings: r.servings ?? null,
      yield: r.yield,
      prep: r.prep,
      cook: r.cook,
      ingredients: JSON.stringify(cleanIngredients(r.ingredients, lang, LIMITS.ingredients, LIMITS.line)),
      lang,
      steps: JSON.stringify(r.steps),
      notes: r.notes,
      source: r.source,
      source_url: r.sourceUrl,
      tags: JSON.stringify(r.tags),
    };
    const v = k => (typeof cols[k] === 'number' ? String(cols[k]) : q(cols[k]));
    const keys = Object.keys(cols);
    // The recipe is found by its owner and origin, whichever way it was imported (this script or the app's button).
    const mine = `owner=${q(account.id)} AND origin=${q(origin)}`;
    // Already imported: its content is updated; its sharing stays. New: inserted, shared as asked.
    lines.push(`UPDATE recipes SET ${keys.map(k => `${k}=${v(k)}`).join(', ')}, updated=${q(now)} WHERE ${mine};`);
    lines.push(`INSERT INTO recipes (id, owner, ${keys.join(', ')}, public, photo, origin, created, updated) SELECT ${q(id(r))}, ${q(account.id)}, ${keys.map(v).join(', ')}, ${o.share === 'public' ? 1 : 0}, 0, ${q(origin)}, ${q(now)}, ${q(now)}
      WHERE NOT EXISTS (SELECT 1 FROM recipes WHERE ${mine});`);
    // Shared with the groups only when new (its created is this run's).
    if (o.share === 'groups')
      for (const g of groups)
        lines.push(
          `INSERT OR IGNORE INTO recipe_shares (recipe_id, role, kind, target, group_id) SELECT id, 'read', 'group', ${q(g)}, ${q(g)} FROM recipes WHERE ${mine} AND created=${q(now)};`,
        );
    // Its photos, those it does not have yet (server/photos.ts does the same for the app's button): the main one when it
    // has none, else after the others. One imported before their hashes were kept is the first of those not found.
    const has = h =>
      `EXISTS (SELECT 1 FROM photos p WHERE p.recipe_id=r.id AND p.origin=${q(h)}) OR EXISTS (SELECT 1 FROM extra_photos x WHERE x.recipe_id=r.id AND x.origin=${q(h)})`;
    const its = `recipe_id IN (SELECT id FROM recipes WHERE ${mine})`;
    if (photos.length)
      lines.push(
        `UPDATE photos SET origin=CASE ${photos.map(p => `WHEN NOT EXISTS (SELECT 1 FROM extra_photos x WHERE x.recipe_id=photos.recipe_id AND x.origin=${q(p.hash)}) THEN ${q(p.hash)}`).join(' ')} END WHERE origin IS NULL AND ${its};`,
      );
    photos.forEach((p, i) => {
      const data = `${q(p.type)}, X'${p.bytes.toString('hex')}', ${q(p.hash)}`;
      lines.push(`INSERT INTO extra_photos (recipe_id, pos, type, data, origin) SELECT r.id, (SELECT COALESCE(MAX(pos), 0) + 1 FROM extra_photos WHERE recipe_id=r.id), ${data} FROM recipes r
        WHERE ${mine} AND EXISTS (SELECT 1 FROM photos WHERE recipe_id=r.id) AND NOT (${has(p.hash)}) AND (SELECT COUNT(*) FROM extra_photos WHERE recipe_id=r.id) < ${LIMITS.photos - 1};`);
      if (!i)
        lines.push(
          `INSERT INTO photos (recipe_id, type, data, origin) SELECT r.id, ${data} FROM recipes r WHERE ${mine} AND NOT EXISTS (SELECT 1 FROM photos WHERE recipe_id=r.id);`,
          `UPDATE recipes SET photo=${Date.now()} WHERE ${mine} AND photo=0 AND EXISTS (SELECT 1 FROM photos WHERE recipe_id=recipes.id);`,
        );
    });
    if (photos.length) report.photos++;
    if (read.includes(null)) report.noPhoto.push(r.title);
  }
  const out = join(dir, 'import.sql');
  writeFileSync(out, lines.join('\n') + '\n');

  console.log(
    `${recipes.length} recipes for ${email} (signed « ${author} »), ${report.photos} with a photo, shared: ${o.share}${o.share === 'groups' ? ` (${groups.length} group(s))` : ''}.`,
  );
  if (report.noPhoto.length) console.log(`A photo too big or unreadable, left out: ${report.noPhoto.join(', ')}`);
  const tags = {};
  for (const r of recipes) for (const t of r.tags) tags[t] = (tags[t] || 0) + 1;
  console.log(
    'Tags:',
    Object.entries(tags)
      .sort((a, b) => b[1] - a[1])
      .map(([t, n]) => `${t} (${n})`)
      .join(', '),
  );
  if (o['dry-run']) {
    const keep = join(process.cwd(), 'export', 'recipekeeper-import.sql');
    execFileSync('mkdir', ['-p', join(process.cwd(), 'export')]);
    writeFileSync(keep, lines.join('\n') + '\n');
    console.log(`Dry run: nothing written to the database. The SQL is in ${keep} (export/ is git-ignored).`);
  } else {
    execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', where, '--file', out], { stdio: ['ignore', 'inherit', 'inherit'] });
    console.log(`Imported into the ${o.remote ? 'online' : 'local'} database.`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
