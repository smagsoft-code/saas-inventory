import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { allowedNames, postgresBinaryEnv, withPostgresProcessEnv } from './child-env';

/** Static check of the launchers (B4.11.5.18): no process, real or not, is started here. */
const read = (file: string): string => readFileSync(new URL(file, import.meta.url), 'utf8');
/** Source without comments, so a sentence that mentions a call cannot satisfy or break a check. */
// ONE left-to-right pass: a whole-line `//` comment is consumed first, so a `/*` inside it (a path such as `test/auth/*`) is never taken as the start of a block comment (UA-10).
const code = (file: string): string => read(file).replace(/^[ \t]*\/\/.*$|\/\*[\s\S]*?\*\//gm, '');
const LAUNCHERS = ['dev-init.ts', 'verify-real-postgres.ts', '_dev-start-postgres-only.mjs', 'qa-readonly-role.embedded.test.ts', 'dev-init.embedded.test.ts'];

describe('every launcher of embedded-postgres goes through the PostgreSQL allow-list (B4.11.5.18)', () => {
  for (const file of LAUNCHERS) {
    it(`${file}: imports child-env and has no un-wrapped initialise/start/stop`, () => {
      const source = code(file);
      assert.match(source, /from '\.\/child-env(\.ts)?'/);
      // every call of the library's process-launching methods sits inside withPostgresProcessEnv(...) on the same statement or the block it opens
      const lines = source.split('\n');
      // UA-10: in verify-real-postgres.ts `pg` is NOT the library object: it is the `{ stop }` that startAttached/startEmbedded/startExternal return (`const pg = … await startX()`), so `pg.stop()` is not a
      // library call. The library object there is `embedded`, which stays checked below, and the returned embedded `stop` must itself be wrapped (asserted next). In every other file `pg` is the library and stays checked.
      const pgBinding = /\bconst pg\s*=([^;]*);/.exec(source)?.[1] ?? '';
      const pgIsLauncherResult = ['startAttached', 'startEmbedded', 'startExternal'].every((launcher) => pgBinding.includes(`await ${launcher}(`));
      if (pgIsLauncherResult) assert.match(source, /return \{ stop: \(\) => withPostgresProcessEnv\(stop\) \};/, `${file}: the stop returned by startEmbedded is not wrapped`);
      const libraryCall = pgIsLauncherResult
        ? /\b(?:embedded|manual|server|cluster\.pg|first\.pg|second\.pg|done\.pg|adopted\.pg)\??\.(initialise|start|stop)\(/
        : /\b(?:pg|embedded|manual|server|cluster\.pg|first\.pg|second\.pg|done\.pg|adopted\.pg)\??\.(initialise|start|stop)\(/;
      lines.forEach((line, i) => {
        if (!libraryCall.test(line)) return;
        const context = lines.slice(Math.max(0, i - 3), i + 1).join('\n');
        assert.match(context, /withPostgresProcessEnv\(/, `${file}:${String(i + 1)} starts/stops a server outside the wrapper: ${line.trim()}`);
      });
    });
  }

  it("verify-real-postgres.ts: the library's createDatabase / dropDatabase are gone, and the node-postgres client (in THIS process, which reads PGOPTIONS from process.env) is created inside withPostgresProcessEnv, on 127.0.0.1", () => {
    const source = code('verify-real-postgres.ts');
    assert.ok(!/\.(createDatabase|dropDatabase)\(/.test(source), 'the library methods connect to `localhost` and create before the identity is known (A2)');
    const lines = source.split('\n');
    const clientLines = lines.map((line, index) => ({ line, index })).filter(({ line }) => /\.getPgClient\(/.test(line));
    assert.equal(clientLines.length, 1, 'exactly one client is created');
    for (const { line, index } of clientLines) {
      assert.match(line, /getPgClient\('postgres', '127\.0\.0\.1'\)/, `not an explicit loopback client: ${line.trim()}`);
      const before = lines.slice(Math.max(0, index - 4), index + 1).join('\n');
      assert.match(before, /withPostgresProcessEnv\(async \(\) => \{/, `the client is created outside the wrapper: ${line.trim()}`);
    }
  });

  it('verify-real-postgres.ts startEmbedded (G-1): the means to clean up exist before initdb, the whole start sequence is inside the protected block, and the original error is rethrown after the cleanup', () => {
    const source = code('verify-real-postgres.ts');
    const body = source.slice(source.indexOf('async function startEmbedded'), source.indexOf('async function startExternal'));
    assert.ok(body.length > 0);
    const at = (pattern: RegExp): number => body.search(pattern);
    const found = {
      lifecycle: at(/const lifecycle = new EmbeddedLifecycle\(/),
      stopDefined: at(/const stop = \(\): Promise<void> => lifecycle\.stop\(\);/),
      claim: at(/lifecycle\.claimDirectory\(\);/),
      tryOpen: at(/try \{\s*await withPostgresProcessEnv\(async \(\) => \{\s*await embedded\.initialise\(\);/),
      initialise: at(/embedded\.initialise\(\)/),
      start: at(/embedded\.start\(\)/),
      pid: at(/const rootPid = library\.process\?\.pid;/),
      noPid: at(/if \(rootPid === undefined\) throw new Error\(/),
      identify: at(/await lifecycle\.identifyRoot\(rootPid\);/),
      create: at(/createDatabaseOnVerifiedServer\(client/),
      catchAt: at(/\} catch \(error\) \{\s*await stopReportingFailure\(\(\) => withPostgresProcessEnv\(stop\),/),
      returned: at(/return \{ stop: \(\) => withPostgresProcessEnv\(stop\) \};/),
    };
    for (const [name, index] of Object.entries(found)) assert.ok(index !== -1, `startEmbedded: ${name} not found`);
    const f = found;
    // `stop` exists, and the directory is claimed OUTSIDE the protected block (an existing directory is never cleaned up), before initdb; initialise, start, the PID check, the identification of the
    // root and the creation of the database are all inside the block that the single catch guards; the handle is returned only after it
    assert.ok(f.lifecycle < f.stopDefined && f.stopDefined < f.claim && f.claim < f.tryOpen && f.tryOpen < f.initialise && f.initialise < f.start && f.start < f.pid);
    assert.ok(f.pid < f.noPid && f.noPid < f.identify && f.identify < f.create && f.create < f.catchAt && f.catchAt < f.returned);
    // the catch stops through the lifecycle, records a failing cleanup WITH the recovery hint (never as a success) and rethrows the original error
    const catchBlock = body.slice(f.catchAt, f.returned);
    assert.match(catchBlock, /recordFailure\('CLEANUP', 'stopping PostgreSQL after a failed start', detail\);[\s\S]*?\}\);\s*throw error;\s*\}/);
    assert.match(catchBlock, /lifecycle\.recoveryHint\(\)/);
    // the decisions live in the lifecycle module: no second shutdown procedure and no second deletion here, and the library handle is only ever forgotten by the lifecycle's accessor
    assert.ok(!/shutdownAndRemove\(/.test(body));
    assert.equal([...body.matchAll(/removeDisposableDir\(/g)].length, 1);
    assert.ok(body.indexOf('removeDisposableDir(') < f.lifecycle, 'the only deletion is the guarded one that the lifecycle calls through shutdownOs');
    assert.equal([...body.matchAll(/library\.process = undefined/g)].length, 1);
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

describe("verify-real-postgres.ts run(): the pnpm steps get the 'pg-verify-step' allow-list, not the shell (UA-10)", () => {
  const source = code('verify-real-postgres.ts');
  const runBody = ((): string => {
    const start = source.indexOf('function run(');
    const end = source.indexOf('async function main(');
    assert.ok(start > -1 && end > start, 'run() and main() found, in that order');
    return source.slice(start, end);
  })();

  it("run() builds its environment with buildChildEnv('pg-verify-step', systemBaselineOnly(process.env), env) and spreads no environment", () => {
    assert.match(runBody, /env:\s*buildChildEnv\('pg-verify-step',\s*systemBaselineOnly\(process\.env\),\s*env\)/);
    assert.ok(!/\.\.\.\s*process\.env/.test(runBody), 'run() spreads process.env');
    assert.equal((runBody.match(/process\.env/g) ?? []).length, 1, 'process.env appears once in run(): as the argument of systemBaselineOnly');
    assert.equal((runBody.match(/\brunStep\(/g) ?? []).length, 1, 'run() starts the pnpm steps once, through runStep');
  });

  it('no spawn of the verifier takes the whole environment: none spreads process.env or omits `env`', () => {
    assert.ok(!/\.\.\.\s*process\.env/.test(source), 'a spread of process.env remains in verify-real-postgres.ts');
    const spawns = [...source.matchAll(/\b(?:spawnSync|runStep)\(([^;]*?)\);/gs)].map((m) => m[1] ?? '');
    assert.equal(spawns.length, 3, 'run() (pnpm steps, runStep), startExternal call() (initdb/pg_ctl), startExternal stopServer() (pg_ctl stop)');
    for (const body of spawns) assert.match(body, /env:\s*(clean|buildChildEnv\()/, `a spawn without an explicit allow-listed env: ${body.slice(0, 80)}`);
    assert.ok(!/\b(?:spawn|exec|execFile|execSync|execFileSync|fork)\(/.test(source), 'no other way of starting a process in the verifier');
  });

  // The embedded server writes its log into a pipe that only this process drains: a step that blocks the event loop stops the draining (the behaviour is proven in step-runner.process.test.ts).
  it('run() does not block the event loop: it is async, it has no synchronous child call, and EVERY call is awaited (an un-awaited one would overlap two steps)', () => {
    assert.match(source, /async function run\(label: string, args: string\[\], env: Record<string, string>, [^\n]*\): Promise<void> \{/);
    assert.ok(!/spawnSync|execSync|execFileSync/.test(runBody), 'a synchronous child call in run()');
    assert.match(runBody, /const result = await runStep\('pnpm', args, \{/);
    const calls = [...source.matchAll(/\brun\('/g)];
    const awaited = [...source.matchAll(/\bawait run\('/g)];
    assert.equal(calls.length, 8);
    assert.equal(awaited.length, calls.length, 'a run() call is not awaited');
    assert.match(source, /from '\.\/step-runner';/);
  });

  it('step-runner.ts keeps the guarantees: it never reads process.env, has no synchronous child call, and cannot create an undrained pipe for a step', () => {
    const runner = code('step-runner.ts');
    assert.ok(!/process\.env/.test(runner), 'the runner takes the environment it is given, nothing else');
    assert.ok(!/spawnSync|execSync|execFileSync/.test(runner), 'a synchronous child call in the runner');
    assert.match(runner, /readonly stdio: 'inherit' \| 'ignore';/);
    assert.ok(!/'pipe'|'overlapped'/.test(runner));
    const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts;
    assert.match(scripts['test'] ?? '', /step-runner\.process\.test\.ts/);
  });

  it('exactly eight run() calls remain, each with its explicit overrides', () => {
    const calls = [...source.matchAll(/\brun\('([^']+)',\s*\[[^\]]*\](?:\s*,\s*(\{|[A-Za-z_]+))/g)];
    assert.equal(calls.length, 8);
    const labels = calls.map((m) => m[1]);
    assert.deepEqual(labels, ['db:migrate (bootstrap, from empty)', 'db:migrate (bootstrap, second run)', 'db:migrate (incremental, as the limited login)', 'db:bootstrap-dev-roles', 'db:seed', 'db:reset-demo', 'test:integration', 'test:integration:serial']);
    assert.match(source, /run\('db:migrate \(bootstrap, from empty\)', \['run', 'db:migrate'\], WRAPPER_BOOTSTRAP_ENV\)/);
    assert.match(source, /run\('db:migrate \(bootstrap, second run\)', \['run', 'db:migrate'\], WRAPPER_BOOTSTRAP_ENV\)/);
    assert.match(source, /run\('db:migrate \(incremental, as the limited login\)', \['run', 'db:migrate'\], WRAPPER_INCREMENTAL_ENV\)/);
    assert.match(source, /run\('test:integration', [^\n]*integrationEnv, INTEGRATION_TIMEOUT_MINUTES\)/);
    assert.match(source, /run\('test:integration:serial', [^\n]*integrationEnv, INTEGRATION_TIMEOUT_MINUTES\)/);
    for (const label of ['db:bootstrap-dev-roles', 'db:seed', 'db:reset-demo']) assert.match(source, new RegExp(`run\\('${label}', \\['run', '${label}'\\], \\{`));
  });

  it("every name the eight calls override is on the profile's list (an override outside it would throw at run time)", () => {
    const allowed = new Set(allowedNames('pg-verify-step'));
    const names = new Set<string>();
    for (const [, block] of source.matchAll(/(?:Object\.assign\(WRAPPER_(?:BOOTSTRAP|INCREMENTAL)_ENV,|\brun\('db:[a-z-]+',[^{]*|const integrationEnv =)\s*\{([^}]*)\}/g)) {
      for (const m of (block ?? '').matchAll(/^\s*([A-Z][A-Z0-9_]+)\b/gm)) names.add(m[1] ?? '');
    }
    assert.ok(names.size >= 15, `only ${String(names.size)} override names found; the pattern no longer matches the source`);
    for (const name of names) assert.ok(allowed.has(name), `${name} is overridden by a step but not on the list`);
  });

  it('the earlier isolation stays: scrub before any step, PGOPTIONS client inside the PostgreSQL allow-list, and the verifier never mentions the F19 profile variable', () => {
    assert.ok(source.indexOf('scrubParentOnlyVariables();') > -1 && source.indexOf('scrubParentOnlyVariables();') < source.indexOf("run('db:migrate (bootstrap, from empty)'"));
    assert.match(source, /withPostgresProcessEnv\(async \(\) => \{\s*const client = embedded\.getPgClient\('postgres', '127\.0\.0\.1'\)/);
    assert.ok(!source.includes('TEST_DB_PROFILE'));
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
