// Run before the automatic deploy (.github/workflows/tests.yml): it stops when a migration in migrations/ is not applied
// to the online database, as the new code would read tables that do not exist yet. It only reads.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';

const table = readFileSync('wrangler.toml', 'utf8').match(/^migrations_table\s*=\s*"(\w+)"/m)?.[1];
if (!table) throw new Error('wrangler.toml has no migrations_table');

const args = ['wrangler', 'd1', 'execute', 'DB', '--remote', '--json', '--command', `SELECT name FROM ${table}`];
const answer = JSON.parse(execFileSync('npx', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }));
const applied = new Set(answer[0].results.map(row => row.name));
const pending = readdirSync('migrations').filter(file => file.endsWith('.sql') && !applied.has(file));

if (pending.length) {
  console.error(`Not deploying, migrations to apply first (npm run db:remote): ${pending.join(', ')}`);
  process.exit(1);
}
console.log(`Every migration is applied (${applied.size}).`);
