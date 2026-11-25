import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { allowedNames, postgresBinaryEnv, withPostgresProcessEnv } from './child-env';

/** Static check of the launchers (B4.11.5.18): no process, real or not, is started here. */
const read = (file: string): string => readFileSync(new URL(file, import.meta.url), 'utf8');
/** Source without comments, so a sentence that mentions a call cannot satisfy or break a check. */
const code = (file: string): string => read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const LAUNCHERS = ['dev-init.ts', 'verify-real-postgres.ts', '_dev-start-postgres-only.mjs', 'qa-readonly-role.embedded.test.ts', 'dev-init.embedded.test.ts'];

describe('every launcher of embedded-postgres goes through the PostgreSQL allow-list (B4.11.5.18)', () => {
  for (const file of LAUNCHERS) {
    it(`${file}: imports child-env and has no un-wrapped initialise/start/stop`, () => {
      const source = code(file);
      assert.match(source, /from '\.\/child-env(\.ts)?'/);
      // every call of the library's process-launching methods sits inside withPostgresProcessEnv(...) on the same statement or the block it opens
      const lines = source.split('\n');
      lines.forEach((line, i) => {
        if (!/\b(?:pg|embedded|manual|server|cluster\.pg|first\.pg|second\.pg|done\.pg|adopted\.pg)\??\.(initialise|start|stop)\(/.test(line)) return;
        const context = lines.slice(Math.max(0, i - 3), i + 1).join('\n');
        assert.match(context, /withPostgresProcessEnv\(/, `${file}:${String(i + 1)} starts/stops a server outside the wrapper: ${line.trim()}`);
      });
    });
  }

  it('verify-real-postgres.ts: createDatabase / dropDatabase / getPgClient (a node-postgres client in THIS process, which reads PGOPTIONS from process.env) sit inside withPostgresProcessEnv', () => {
    const lines = code('verify-real-postgres.ts').split('\n');
    const calls = lines.filter((line) => /\.(createDatabase|dropDatabase|getPgClient)\(/.test(line));
    assert.ok(calls.length > 0, 'expected at least one createDatabase call to check');
    for (const line of calls) {
      assert.match(line, /withPostgresProcessEnv\(\s*\(\)\s*=>\s*\w+\.(createDatabase|dropDatabase|getPgClient)\(/, `outside the wrapper: ${line.trim()}`);
    }
  });

  it('no launcher builds a child environment by exclusion ("everything except PG*") or spreads process.env into a spawn', () => {
    for (const file of LAUNCHERS) {
      const source = code(file);
      assert.ok(!/Object\.entries\(process\.env\)[^;]*startsWith\('PG'\)/.test(source), `${file}: exclusion-based environment`);
      assert.ok(!/spawnSync\((?:exe|binExe)\([^)]*\)[^)]*env:\s*\{\s*\.\.\.process\.env/.test(source), `${file}: whole-environment spawn of a PostgreSQL binary (initdb / pg_ctl)`);
    }
  });

  it('the verifier drops the parent-only variables before it spawns anything, and the dev:db script loads the TypeScript module', () => {
    const verify = code('verify-real-postgres.ts');
    assert.ok(verify.indexOf('scrubParentOnlyVariables();') > verify.indexOf('assertTestingTarget({') && verify.indexOf('scrubParentOnlyVariables();') < verify.lastIndexOf('startEmbedded()'));
    assert.match(code('_dev-start-postgres-only.mjs'), /scrubParentOnlyVariables\(\);\s*await withPostgresProcessEnv\(\(\) => pg\.start\(\)\)/);
    const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts;
    assert.match(scripts['dev:db'] ?? '', /--import tsx/);
    assert.match(scripts['test'] ?? '', /launcher-isolation\.test\.ts/);
    assert.match(scripts['test:embedded'] ?? '', /launcher-env\.embedded\.test\.ts/);
  });
});

describe('the helpers', () => {
  it('postgresBinaryEnv is the PostgreSQL profile: essentials only, in either letter case, nothing sensitive', () => {
    const env = postgresBinaryEnv({ Path: '/bin', HOME: '/h', QA_ADMIN_PASSWORD: 'x', DATABASE_URL: 'y', JWT_SECRET: 'z', PGPASSWORD: 'w', UNKNOWN: 'u', systemroot: 'C:/Windows' });
    assert.deepEqual(Object.keys(env).sort(), ['HOME', 'Path', 'systemroot']);
    assert.ok(allowedNames('postgres').every((n) => !/PASSWORD|SECRET|TOKEN|URL/.test(n)));
  });

  it('withPostgresProcessEnv narrows the holder only while the work runs, restores it when the work fails, and a failure message carries no value', async () => {
    const secret = 'fake-secret-value';
    const holder = { env: { PATH: '/bin', QA_ADMIN_PASSWORD: secret, JWT_SECRET: secret } as NodeJS.ProcessEnv };
    const original = holder.env;
    let inside: NodeJS.ProcessEnv = {};
    await assert.rejects(
      withPostgresProcessEnv(async () => {
        inside = { ...holder.env };
        throw new Error('start failed');
      }, holder),
      (e: unknown) => e instanceof Error && e.message === 'start failed' && !e.message.includes(secret),
    );
    assert.deepEqual(inside, { PATH: '/bin' });
    assert.equal(holder.env, original);
    assert.equal(holder.env['QA_ADMIN_PASSWORD'], secret);
  });

  it('a PGOPTIONS (or any PG*) in the shell is not visible inside the wrapper, and is back afterwards', async () => {
    const holder = { env: { PATH: '/bin', PGOPTIONS: '-c default_transaction_read_only=on', PGHOST: 'elsewhere' } as NodeJS.ProcessEnv };
    const original = holder.env;
    let seen: string[] = [];
    await withPostgresProcessEnv(async () => {
      seen = Object.keys(holder.env);
    }, holder);
    assert.deepEqual(seen, ['PATH']);
    assert.equal(holder.env, original);
    assert.equal(holder.env['PGOPTIONS'], '-c default_transaction_read_only=on');
  });

  it('nested use (dev-server.ts already wraps the whole preparation) restores each level in turn', async () => {
    const holder = { env: { PATH: '/bin', HOME: '/h', JWT_SECRET: 'x' } as NodeJS.ProcessEnv };
    const original = holder.env;
    await withPostgresProcessEnv(async () => {
      const outer = holder.env;
      assert.deepEqual(Object.keys(outer).sort(), ['HOME', 'PATH']);
      await withPostgresProcessEnv(async () => {
        assert.deepEqual(Object.keys(holder.env).sort(), ['HOME', 'PATH']);
      }, holder);
      assert.equal(holder.env, outer);
    }, holder);
    assert.equal(holder.env, original);
  });
});
