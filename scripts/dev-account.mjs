// Locally (npm run dev), there is no Potluck to log in through. This makes a made-up account in the local Potluck
// database, with a family group and a session, then says how to use it in the browser.
// Usage: npm run db:local, then npm run dev:account
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const token = 'dev-session';
const hash = createHash('sha256').update(token).digest('hex');
const t = `'${new Date().toISOString()}'`;
execFileSync('npx', ['wrangler', 'd1', 'execute', 'PL', '--local', '--command', `
  INSERT OR IGNORE INTO groups (id,name,created,created_by) VALUES ('dev-group','Famille Test',${t},'dev-account');
  INSERT OR IGNORE INTO accounts (id,email,created) VALUES ('dev-account','cook@example.test',${t});
  INSERT OR IGNORE INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES ('dev-member','dev-group','Alex','cook@example.test','dev-account',1,1,0,${t});
  INSERT OR REPLACE INTO sessions (hash,account_id,created,seen,agent) VALUES ('${hash}','dev-account',${t},${t},NULL);`], { stdio: 'inherit' });
console.log(`\nLocal account ready. In the browser's console on http://localhost:8790, run:\n  document.cookie = 'pl_session=${token}; path=/'\nthen reload the page.`);
