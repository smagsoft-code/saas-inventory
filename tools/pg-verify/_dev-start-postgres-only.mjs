/* global URL, console, setInterval */
// Starts the EXISTING dev Postgres data dir (scratchpad/.dev-pgdata) WITHOUT wiping it, and idles.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
// B4.11.5.18: the server is started with the operating-system essentials only (run through `node --import tsx`, see the dev:db script, so the .ts module loads).
import { scrubParentOnlyVariables, withPostgresProcessEnv } from './child-env.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const env = {};
for (const line of readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
  const t = line.trim();
  if (!t || t.startsWith('#')) continue;
  const i = t.indexOf('=');
  if (i > 0) env[t.slice(0, i).trim()] = t.slice(i + 1).trim();
}
if (env.MIGRATOR_BOOTSTRAP_DATABASE_URL && env.MIGRATOR_DATABASE_URL) throw new Error('Set MIGRATOR_BOOTSTRAP_DATABASE_URL or the deprecated MIGRATOR_DATABASE_URL, not both.');
const u = new URL(env.MIGRATOR_BOOTSTRAP_DATABASE_URL || env.MIGRATOR_DATABASE_URL);
const pg = new EmbeddedPostgres({
  databaseDir: path.join(ROOT, 'scratchpad', '.dev-pgdata'),
  port: Number(u.port),
  user: decodeURIComponent(u.username),
  password: decodeURIComponent(u.password),
  persistent: true,
});
// Nothing this script needs comes from process.env (the .env is parsed into the local object above), so the parent-only variables can go before anything is started.
scrubParentOnlyVariables();
await withPostgresProcessEnv(() => pg.start());
console.log('postgres up on', u.port);
setInterval(() => {}, 1 << 30);
