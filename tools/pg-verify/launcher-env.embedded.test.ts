import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { after, describe, it } from 'node:test';
import EmbeddedPostgres from 'embedded-postgres';
import postgres from 'postgres';
import { OS_BASELINE, withChildProcessEnv, withPostgresProcessEnv } from './child-env';
import { prepareDevCluster, type DevClusterOptions } from './dev-init';

/**
 * Opt-in (`pnpm test:embedded`, B4.11.5.18): starts ONE real embedded PostgreSQL server through `prepareDevCluster` (the path every launcher now takes), in a temporary directory,
 * on a free port it picks itself (55460-55499, never a protected one, never 55470), with a random password. Fictitious "secrets" are put in this process's environment first;
 * the server is then asked, with `COPY ... FROM PROGRAM`, which variables ITS process has. It cannot touch the development database: every directory, port and credential is created here.
 */

const PROTECTED = new Set([5432, 55432, 55433, 55440, 55450, 55460, 55470]); // 55460 = the isolated FASE 19 server (env-guard.ts F19_ISOLATED_SERVER_PORT)
const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pgv-launcher-env-')));
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }));

const portIsFree = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.once('listening', () => s.close(() => resolve(true)));
    s.listen(port, '127.0.0.1');
  });
async function freePort(): Promise<number> {
  for (let i = 0; i < 60; i += 1) {
    const port = 55460 + Math.floor(Math.random() * 40);
    if (!PROTECTED.has(port) && (await portIsFree(port))) return port;
  }
  throw new Error('no free port');
}
const fingerprint = (): string => createHash('sha256').update(JSON.stringify(Object.entries(process.env).sort(([a], [b]) => (a < b ? -1 : 1)))).digest('hex');

const DECOYS = ['QA_ADMIN_PASSWORD', 'PGPASSWORD', 'PGUSER', 'JWT_SECRET', 'JWT_REFRESH_SECRET', 'DATABASE_URL', 'UNKNOWN_FUTURE_SETTING', 'APP_TENANT_PASSWORD', 'NPM_TOKEN'] as const;
/** PostgreSQL exports these itself while it starts (cluster locale, its own directories); a POSIX shell adds the last four to what it launches. */
const SET_BY_THE_SERVER = ['LC_COLLATE', 'LC_MONETARY', 'LC_NUMERIC', 'LC_TIME', 'PGLOCALEDIR', 'PGSYSCONFDIR', 'PWD', 'OLDPWD', 'SHLVL', '_'];
const WINDOWS = process.platform === 'win32';

/** Asks the SERVER process (COPY ... FROM PROGRAM runs a child of it) which variables it has. Names only. */
async function serverEnvironmentNames(sql: postgres.Sql): Promise<string[]> {
  await sql`create temp table envdump (line text)`;
  await sql.unsafe(`copy envdump from program '${WINDOWS ? 'set' : 'env'}' with (format csv, quote E'\x01', delimiter E'\x02'${WINDOWS ? ", encoding 'win1252'" : ''})`);
  const lines = (await sql<{ line: string }[]>`select line from envdump`).map((r) => r.line);
  return [...new Set(lines.filter((l) => l.includes('=') && !l.startsWith('=')).map((l) => l.slice(0, l.indexOf('=')).toUpperCase()))].sort();
}

describe('the server started by prepareDevCluster sees only operating-system essentials', { concurrency: false }, () => {
  it('none of the fictitious secrets in the shell reach the server process; the parent environment comes back; the port and the process are released', async () => {
    const password = randomBytes(12).toString('hex');
    const o: DevClusterOptions = { dataDir: path.join(root, 'cluster', 'pgdata'), port: await freePort(), user: 'postgres', password, dbName: 'saas_inventory_dev', flags: { finishInit: false, adopt: false } };
    const parentNames = new Set(Object.keys(process.env).map((n) => n.toUpperCase()));
    for (const name of DECOYS) process.env[name] = `decoy-${randomBytes(8).toString('hex')}`;
    const secrets = DECOYS.map((n) => String(process.env[n]));
    const envObject = process.env;
    const before = fingerprint();
    let names: string[] = [];
    try {
      const cluster = await prepareDevCluster(o);
      assert.equal(process.env, envObject, 'the original process.env object is back after the launch');
      assert.equal(fingerprint(), before, 'and with exactly the content it had');

      const sql = postgres(`postgresql://postgres:${password}@127.0.0.1:${String(o.port)}/postgres`, { max: 1, onnotice: () => undefined });
      try {
        names = await serverEnvironmentNames(sql);
      } finally {
        await sql.end({ timeout: 5 });
        await withPostgresProcessEnv(() => cluster.pg.stop());
      }
    } finally {
      for (const name of DECOYS) delete process.env[name];
    }

    const leaked = DECOYS.filter((d) => names.includes(d));
    assert.deepEqual(leaked, [], `these reached the server process: ${leaked.join(', ')}`);
    assert.ok(names.length > 0, 'the server did report its environment');
    // what the operating system adds to any process started with a custom environment: measured, not assumed
    const control = spawnSync(WINDOWS ? 'cmd /c set' : 'env', WINDOWS ? [] : [], { shell: WINDOWS, encoding: 'utf8', env: { PATH: process.env['PATH'] ?? '', ...(process.env['SystemRoot'] !== undefined ? { SystemRoot: process.env['SystemRoot'] } : {}), LC_MESSAGES: 'C' } });
    const supplied = control.stdout.split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('=')).map((l) => l.slice(0, l.indexOf('=')).toUpperCase());
    const allowed = new Set([...OS_BASELINE, 'LC_MESSAGES', ...supplied, ...SET_BY_THE_SERVER]);
    const extra = names.filter((n) => !allowed.has(n));
    assert.deepEqual(extra, [], `variables that are neither essentials nor supplied by the system: ${extra.join(', ')}`);
    assert.deepEqual(SET_BY_THE_SERVER.filter((n) => names.includes(n) && parentNames.has(n) && !['PWD', 'OLDPWD', 'SHLVL', '_'].includes(n)), [], 'the variables PostgreSQL exports itself did not exist in the parent');
    for (const essential of ['PATH', WINDOWS ? 'SYSTEMROOT' : 'HOME']) assert.ok(names.includes(essential), `${essential} reaches the server`);
    for (const secret of secrets) assert.ok(!JSON.stringify(names).includes(secret), 'no value appears in what this test reports');

    assert.equal(await portIsFree(o.port), true, 'the port is free again after the server stopped');
  });

  it('CONTROL: the same probe on a server started by the library WITHOUT the wrapper does see the fictitious secrets (so the test above can fail)', async () => {
    const password = randomBytes(12).toString('hex');
    const port = await freePort();
    const dataDir = path.join(root, 'control', 'pgdata');
    const mine = ['QA_ADMIN_PASSWORD', 'JWT_SECRET'] as const;
    for (const name of mine) process.env[name] = `decoy-${randomBytes(8).toString('hex')}`;
    const pg = new EmbeddedPostgres({ databaseDir: dataDir, port, user: 'postgres', password, persistent: true });
    let names: string[] = [];
    try {
      await pg.initialise();
      await pg.start();
      const sql = postgres(`postgresql://postgres:${password}@127.0.0.1:${String(port)}/postgres`, { max: 1, onnotice: () => undefined });
      try {
        names = await serverEnvironmentNames(sql);
      } finally {
        await sql.end({ timeout: 5 });
        await pg.stop();
      }
    } finally {
      for (const name of mine) delete process.env[name];
    }
    for (const name of mine) assert.ok(names.includes(name), `without the wrapper ${name} reaches the server (control)`);
    assert.equal(await portIsFree(port), true, 'the control server is gone too');
  });

  it('NESTED, as dev-server.ts does it: an outer withChildProcessEnv("postgres", ...) around prepareDevCluster (which wraps again) — same result, and the original comes back after the outer call', async () => {
    const password = randomBytes(12).toString('hex');
    const o: DevClusterOptions = { dataDir: path.join(root, 'nested', 'pgdata'), port: await freePort(), user: 'postgres', password, dbName: 'saas_inventory_dev', flags: { finishInit: false, adopt: false } };
    const mine = ['QA_ADMIN_PASSWORD', 'JWT_SECRET', 'DATABASE_URL'] as const;
    for (const name of mine) process.env[name] = `decoy-${randomBytes(8).toString('hex')}`;
    const envObject = process.env;
    const before = fingerprint();
    let names: string[] = [];
    let insideOuterAfterInner: string[] = [];
    try {
      const available: Record<string, string | undefined> = { ...process.env, EXTRA_FROM_DOTENV: 'x' }; // the merge dev-server.ts passes: only looked up, never passed on
      const cluster = await withChildProcessEnv('postgres', available, async () => {
        const prepared = await prepareDevCluster(o);
        insideOuterAfterInner = Object.keys(process.env).map((n) => n.toUpperCase());
        return prepared;
      });
      assert.equal(process.env, envObject, 'the original object is back after the OUTER call');
      assert.equal(fingerprint(), before);
      assert.ok(!insideOuterAfterInner.some((n) => (mine as readonly string[]).includes(n) || n === 'EXTRA_FROM_DOTENV'), 'between the inner call and the end of the outer one the environment is still the allow-list');
      const sql = postgres(`postgresql://postgres:${password}@127.0.0.1:${String(o.port)}/postgres`, { max: 1, onnotice: () => undefined });
      try {
        names = await serverEnvironmentNames(sql);
      } finally {
        await sql.end({ timeout: 5 });
        await withPostgresProcessEnv(() => cluster.pg.stop());
      }
    } finally {
      for (const name of mine) delete process.env[name];
    }
    assert.deepEqual(mine.filter((n) => names.includes(n)), [], 'none of the secrets reached the server');
    assert.ok(names.includes('PATH'));
    assert.equal(await portIsFree(o.port), true);
  });
});
