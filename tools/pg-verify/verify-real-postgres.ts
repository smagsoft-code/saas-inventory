/**
 * PROMPT 03-A verification harness — starts a REAL, local, Docker-free PostgreSQL instance (the
 * `embedded-postgres` package's actual PostgreSQL server binary — never a mock or SQLite
 * substitute) and runs the complete Prompt 03 verification against it: migrations from an empty
 * database, idempotent re-migration, role/privilege audits, RLS/policy catalog checks, tenant
 * context pooling-leakage checks, the permissions catalog, the demo seed + reset scripts, and
 * finally the full apps/api integration test suite (real cross-tenant SELECT/INSERT/UPDATE/DELETE
 * against real RLS).
 *
 * This package is verification-only, not part of the application's runtime or its deployment
 * infrastructure — docker-compose.dev.yml remains the source of truth for local dev / production-
 * shaped setups. It deliberately has no dependency on drizzle-orm (only raw SQL via the `postgres`
 * driver, plus shelling out to the project's own pnpm scripts) so it never shares dependency
 * resolution with apps/api's or database's Drizzle schema — embedded-postgres pulls in `pg`,
 * which previously caused a cross-package drizzle-orm peer-variant mismatch when colocated with
 * schema-importing code (see git history / PROMPT 03-A investigation notes).
 *
 * TESTING environment (D-8E.24): disposable by design. Its data directory is `tools/pg-verify/.verify-pgdata` (anchored to this
 * file, not to the working directory), its database `saas_inventory_verify`, its default port 55450. It is wiped on every run
 * (`persistent: false`), and only through `env-guard.ts`, which refuses anything that is not provably this disposable target —
 * never the development database (`scratchpad/.dev-pgdata`, port 55432). `pnpm test:db:reset` rebuilds it explicitly.
 *
 * Usage: pnpm --filter @saas-inventory/pg-verify verify
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import postgres from 'postgres';
import { buildChildEnv, postgresBinaryEnv, scrubParentOnlyVariables, systemBaselineOnly, withPostgresProcessEnv } from './child-env';
import { describeError, runVerifier, stopReportingFailure } from './exit-code';
import { FailureLog, runWithSummary, sectionIdOf, type FailureKind } from './failure-log';
import { EmbeddedLifecycle, type ProcessHandleLike } from './embedded-lifecycle';
import { DEFAULT_TIMINGS } from './embedded-shutdown';
import { createRealShutdownOs, resolveEmbeddedPgCtl, snapshotKeys, windowsGracefulStop } from './embedded-shutdown-os';
import { checkRls, isPlatformTable, PLATFORM_TABLE_NAMES, PLATFORM_TABLES, splitCatalog, type CatalogRow } from './table-classification';
import {
  assertLoopbackPortsFree,
  assertNoPreexistingTestingDir,
  assertServerDataDirectory,
  assertTestingTarget,
  DEFAULT_TESTING_PORT,
  PROTECTED_PORTS,
  removeDisposableDir,
  resolveDevDataDir,
} from './env-guard';
import { createDatabaseOnVerifiedServer, type PgClientLike } from './server-identity';
import { runStep } from './step-runner';

// The disposable instance's port. Default 55450 (DEFAULT_TESTING_PORT); 55432 belongs to the persistent development database and is
// refused by env-guard.ts, as are the other protected ports. Set PG_VERIFY_PORT to use another free, unprotected port.
// D-8E: PG_VERIFY_SERVER_URL attaches to a server somebody else started for THIS run (CI: a postgres:16.15@sha256:… container on
// 127.0.0.1 with a random password). Then host/port/user/password come from that URL, nothing is started, stopped or deleted here, and
// the server must be fresh (see startAttached).
const SERVER_URL = process.env['PG_VERIFY_SERVER_URL'] ?? '';
const ATTACHED = SERVER_URL !== '';
const attachedUrl = ATTACHED ? new URL(SERVER_URL) : undefined;
const PORT = attachedUrl !== undefined ? Number(attachedUrl.port === '' ? 5432 : attachedUrl.port) : Number(process.env['PG_VERIFY_PORT'] ?? DEFAULT_TESTING_PORT);
// Optional space-separated vitest file filters (e.g. "test/http test/sales/sales-customers") so one
// area can be verified without the whole suite. Unset = the complete suite (the default).
const TEST_FILTER = (process.env['PG_VERIFY_TEST_FILTER'] ?? '').split(/\s+/).filter(Boolean);
const SUPERUSER = attachedUrl !== undefined ? decodeURIComponent(attachedUrl.username) : 'postgres';
const SUPERUSER_PASSWORD = attachedUrl !== undefined ? decodeURIComponent(attachedUrl.password) : 'verify-only-ephemeral-instance';
const DB_NAME = 'saas_inventory_verify';
// ADR-0041: the migration wrapper runs here exactly as it would elsewhere — bootstrap first (it also
// creates this limited login), then an incremental run as that login.
const INCREMENTAL_LOGIN = 'pgverify_migrator';
const INCREMENTAL_PASSWORD = 'verify-incremental-ephemeral-instance';
// Optional: the `bin` directory of a PostgreSQL install (initdb/pg_ctl). When set, the disposable server is
// built from it in a NEW temp directory (e.g. the 16.15 reference) instead of the embedded 18.x beta. PG_VERIFY_PORT
// is then mandatory and must not be a protected port.
const EXTERNAL_PG_BIN = process.env['PG_VERIFY_PG_BIN'] ?? '';
const APP_TENANT_PASSWORD = 'verify-app-tenant-ephemeral';
const APP_PLATFORM_PASSWORD = 'verify-app-platform-ephemeral';
const APP_PUBLIC_RESOLVER_PASSWORD = 'verify-app-public-resolver-ephemeral';
// PROMPT 011-B: previously left to a separate, manual throwaway run (FASE 10's final report) —
// now bootstrapped here too so the standard verify pass actually exercises
// test/import/import-worker.integration.test.ts's real-PostgreSQL claim-query suite, including
// this prompt's new suspended-tenant claim/reclaim cases, every time this script runs.
const APP_IMPORT_WORKER_PASSWORD = 'verify-app-import-worker-ephemeral';
// FASE 14: the Event Processor's own claiming role (migrations 0000/0010). Bootstrapped here so
// test/events/event-processor.integration.test.ts's real-PostgreSQL claim/retry/stale suite runs
// as part of the standard verify pass (0 skipped, §127/§177), never a separate manual run.
const APP_EVENT_PROCESSOR_PASSWORD = 'verify-app-event-processor-ephemeral';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../..');
const DATA_DIR = path.resolve(HERE, '.verify-pgdata');
const DEV_DATA_DIR = resolveDevDataDir(REPO_ROOT, process.env);
const API_DIR = path.resolve(REPO_ROOT, 'apps/api');

const WRAPPER_BOOTSTRAP_ENV = {} as Record<string, string>; // filled below, after MIGRATOR_URL exists
const WRAPPER_INCREMENTAL_ENV = {} as Record<string, string>;
const MIGRATOR_URL = `postgresql://${encodeURIComponent(SUPERUSER)}:${encodeURIComponent(SUPERUSER_PASSWORD)}@127.0.0.1:${PORT}/${DB_NAME}`;
const INCREMENTAL_URL = `postgresql://${INCREMENTAL_LOGIN}:${INCREMENTAL_PASSWORD}@127.0.0.1:${PORT}/${DB_NAME}`;
const APP_TENANT_URL = `postgresql://app_tenant:${APP_TENANT_PASSWORD}@127.0.0.1:${PORT}/${DB_NAME}`;
const APP_PLATFORM_URL = `postgresql://app_platform:${APP_PLATFORM_PASSWORD}@127.0.0.1:${PORT}/${DB_NAME}`;
const APP_PUBLIC_RESOLVER_URL = `postgresql://app_public_resolver:${APP_PUBLIC_RESOLVER_PASSWORD}@127.0.0.1:${PORT}/${DB_NAME}`;
const APP_IMPORT_WORKER_URL = `postgresql://app_import_worker:${APP_IMPORT_WORKER_PASSWORD}@127.0.0.1:${PORT}/${DB_NAME}`;
const APP_EVENT_PROCESSOR_URL = `postgresql://app_event_processor:${APP_EVENT_PROCESSOR_PASSWORD}@127.0.0.1:${PORT}/${DB_NAME}`;

Object.assign(WRAPPER_BOOTSTRAP_ENV, {
  MIGRATOR_BOOTSTRAP_DATABASE_URL: MIGRATOR_URL,
  MIGRATOR_EXPECTED_DATABASE: DB_NAME,
  MIGRATOR_INCREMENTAL_LOGIN: INCREMENTAL_LOGIN,
  MIGRATOR_INCREMENTAL_PASSWORD: INCREMENTAL_PASSWORD,
});
Object.assign(WRAPPER_INCREMENTAL_ENV, {
  MIGRATOR_INCREMENTAL_DATABASE_URL: INCREMENTAL_URL,
  MIGRATOR_INCREMENTAL_LOGIN: INCREMENTAL_LOGIN,
  MIGRATOR_EXPECTED_DATABASE: DB_NAME,
});

interface DisposableServer {
  stop(): Promise<void>;
}

async function startEmbedded(): Promise<DisposableServer> {
  // FASE 19, block 5.3 (F19-B5-01): the library's own stop() on Windows launches `taskkill /T /F` without waiting for it, resolves when the postmaster dies and then deletes the
  // directory; a child created during that window survives and keeps the directory (EBUSY). So the library is told `persistent: true` (it deletes nothing) and the shutdown and the
  // deletion are done by embedded-shutdown.ts, which identifies the server's processes, waits for them, checks the port and the directory and only then removes it.
  const helperEnv = postgresBinaryEnv();
  const baselineOs = createRealShutdownOs({ env: helperEnv, gracefulStop: async () => ({ attempted: false, detail: 'baseline' }), removeDirectory: () => undefined });
  const baseline = await snapshotKeys(baselineOs); // every process that exists BEFORE the server: never ours
  const embedded = new EmbeddedPostgres({
    databaseDir: DATA_DIR,
    port: PORT,
    user: SUPERUSER,
    password: SUPERUSER_PASSWORD,
    persistent: true,
  });
  const library = embedded as unknown as { process?: ProcessHandleLike | undefined };
  const shutdownOs = createRealShutdownOs({
    env: helperEnv,
    gracefulStop:
      process.platform === 'win32'
        ? windowsGracefulStop({ pgCtl: (await resolveEmbeddedPgCtl()) ?? '', dataDir: DATA_DIR, timeoutSeconds: DEFAULT_TIMINGS.gracefulTimeoutMs / 1000, env: helperEnv })
        : async () => {
            await withPostgresProcessEnv(() => embedded.stop()); // SIGINT = fast shutdown; persistent: true, so the library deletes nothing
            return { attempted: true, detail: 'library stop (SIGINT, fast shutdown)' };
          },
    removeDirectory: (dir) => {
      removeDisposableDir(dir, DEV_DATA_DIR); // the guarded deletion: exact name, no overlap with the dev directory, no .persistent, no dev markers
    },
  });
  // G-1: the decisions of the shutdown (what is ours, when the handle is forgotten, when the directory may go) live in embedded-lifecycle.ts. `stop` exists BEFORE initdb runs and reads the
  // postmaster's PID lazily, so a failure at any point of the start sequence below has the means to clean up.
  const lifecycle = new EmbeddedLifecycle({ ...DEFAULT_TIMINGS, dataDir: DATA_DIR, port: PORT, baseline, processName: 'postgres' }, shutdownOs, {
    read: () => library.process,
    clear: () => {
      library.process = undefined;
    },
  });
  const stop = (): Promise<void> => lifecycle.stop();
  // Outside the protected sequence on purpose: the claim CREATES the data directory (a single non-recursive mkdir, UA-03) and throws if the path is already occupied, so (assuming the OS makes mkdir exclusive — not proven) a run that did not create
  // it never reaches a cleanup that could stop another run's server or remove its directory. A1 (main()) is the early, friendlier refusal of the same condition; this is the check at the moment of use.
  lifecycle.claimDirectory();
  try {
    // B4.11.5.18: initdb and postgres start with the operating-system essentials only (embedded-postgres offers no environment option).
    await withPostgresProcessEnv(async () => {
      await embedded.initialise();
      await embedded.start();
    });
    const rootPid = library.process?.pid;
    if (rootPid === undefined) throw new Error('embedded-postgres did not expose the postmaster process; refusing to continue without being able to stop it safely.');
    await lifecycle.identifyRoot(rootPid);
    // The node-postgres client lives INSIDE this process (no child process): `pg` completes its connection parameters from process.env, so a PGOPTIONS left in the shell (e.g.
    // `-c default_transaction_read_only=on`) would reach this session and make CREATE DATABASE fail. Same allow-list as initialise/start, from the creation of the client to its end().
    // The client connects to 127.0.0.1 EXPLICITLY (the library's createDatabase uses `localhost`) and the identity of the server is verified on that same connection before anything is created.
    await withPostgresProcessEnv(async () => {
      const client = embedded.getPgClient('postgres', '127.0.0.1') as unknown as PgClientLike;
      await createDatabaseOnVerifiedServer(client, { dataDir: DATA_DIR, port: PORT, superuser: SUPERUSER }, DB_NAME, (closeError) => {
        // secondary information: the main error is rethrown below; this failure is only recorded
        const description = describeError(closeError);
        recordFailure('CLEANUP', 'closing the identity-check client', description);
        console.log(`  [FAIL] closing the identity-check client failed — ${description}`);
      });
    });
  } catch (error) {
    // initdb, start or the creation of the database failed: stop whatever this run started and remove the directory ONLY if every verification of the shutdown holds, before the original error
    // propagates (a failing cleanup is reported with what to check, never allowed to replace the original; a kept directory is never described as removed)
    await stopReportingFailure(() => withPostgresProcessEnv(stop), (description) => {
      const detail = `${description} — ${lifecycle.recoveryHint()}`;
      recordFailure('CLEANUP', 'stopping PostgreSQL after a failed start', detail);
      console.log(`  [FAIL] stopping PostgreSQL after a failed start also failed — ${detail}`);
    });
    throw error;
  }
  return { stop: () => withPostgresProcessEnv(stop) };
}

/** initdb/pg_ctl from a named PostgreSQL install, in a new temp directory; stops and deletes only that (also when the start fails midway). */
async function startExternal(bin: string): Promise<DisposableServer> {
  if (process.env['PG_VERIFY_PORT'] === undefined || PROTECTED_PORTS.includes(PORT)) {
    throw new Error('PG_VERIFY_PG_BIN needs PG_VERIFY_PORT set to a free port that is not 5432, 55432, 55433 or 55440.');
  }
  const exe = (name: string) => path.join(bin, `${name}${process.platform === 'win32' ? '.exe' : ''}`);
  // B4.11.5.18: an allow-list (operating-system essentials), not "everything except PG*".
  const clean = postgresBinaryEnv();
  const call = (name: string, args: string[]) => {
    // pg_ctl start leaves the server holding inherited pipes: ignore stdio there (the server logs to -l).
    const r = spawnSync(exe(name), args, { env: clean, encoding: 'utf8', windowsHide: true, ...(name === 'pg_ctl' ? { stdio: 'ignore' as const } : {}) });
    if (r.status !== 0) throw new Error(`${name} failed: ${`${r.stdout ?? ''}${r.stderr ?? ''}`.slice(-400)}`);
  };
  const root = mkdtempSync(path.join(tmpdir(), 'saas-pgverify-'));
  const data = path.join(root, 'data');
  const pwFile = path.join(root, 'su.pw');
  // The means to clean up exist from the moment `root` does. Only `root` (created just above, unique, inside the temp directory) is ever removed here.
  const stopServer = (): void => {
    spawnSync(exe('pg_ctl'), ['-D', data, '-m', 'immediate', '-w', '-t', '60', 'stop'], { env: clean, windowsHide: true });
  };
  const removeRoot = (): void => {
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  };
  // The normal shutdown, exactly as before: stop the server, then delete the temporary directory.
  const stop = async (): Promise<void> => {
    stopServer();
    removeRoot();
  };
  // A failed start: stop the server only if one may exist (set just before the attempt to start it), and delete the directory in every case, even if stopping throws.
  let serverMayBeRunning = false;
  const cleanupAfterFailedStart = async (): Promise<void> => {
    try {
      if (serverMayBeRunning) stopServer();
    } finally {
      removeRoot();
    }
  };
  try {
    writeFileSync(pwFile, SUPERUSER_PASSWORD);
    try {
      call('initdb', ['-D', data, '-U', SUPERUSER, '-A', 'scram-sha-256', `--pwfile=${pwFile}`, '-E', 'UTF8', '--locale=C', '--no-sync']);
    } finally {
      rmSync(pwFile, { force: true });
    }
    serverMayBeRunning = true; // from here a postmaster may exist even if pg_ctl reports a failure (for instance `-w` timing out)
    call('pg_ctl', ['-D', data, '-o', `-p ${PORT} -c listen_addresses=127.0.0.1 -c fsync=off -c max_connections=100`, '-l', path.join(root, 'server.log'), '-w', '-t', '60', 'start']);
    const admin = postgres(`postgresql://${SUPERUSER}:${SUPERUSER_PASSWORD}@127.0.0.1:${PORT}/postgres`, { max: 1 });
    try {
      await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    } catch (error) {
      // the creation failed: closing the client is secondary information and must never replace this error
      await stopReportingFailure(() => admin.end(), (description) => {
        recordFailure('CLEANUP', 'closing the external admin client after a failed start', description);
        console.log(`  [FAIL] closing the external admin client after a failed start also failed — ${description}`);
      });
      throw error;
    }
    await admin.end();
  } catch (error) {
    // nothing has been handed to main() yet, so its finally cannot clean up: do it here, and let the ORIGINAL error propagate (a failing cleanup is reported, never allowed to replace it)
    await stopReportingFailure(cleanupAfterFailedStart, (description) => {
      recordFailure('CLEANUP', 'cleaning up after a failed external start', description);
      console.log(`  [FAIL] cleaning up after a failed external start also failed — ${description}`);
    });
    throw error;
  }
  return { stop };
}

/** An already-running server, accepted only if it is loopback, not a protected port, a superuser login and completely fresh. */
async function startAttached(): Promise<DisposableServer> {
  if (attachedUrl === undefined) throw new Error('PG_VERIFY_SERVER_URL is not set.');
  if (!['postgres:', 'postgresql:'].includes(attachedUrl.protocol) || !['127.0.0.1', 'localhost'].includes(attachedUrl.hostname)) {
    throw new Error('PG_VERIFY_SERVER_URL must be a postgres:// URL on 127.0.0.1/localhost.');
  }
  if (!Number.isInteger(PORT) || PROTECTED_PORTS.includes(PORT)) throw new Error('PG_VERIFY_SERVER_URL uses a protected or invalid port; refusing.');
  if (SUPERUSER === '' || SUPERUSER_PASSWORD === '') throw new Error('PG_VERIFY_SERVER_URL needs a user and a password.');
  const admin = postgres(`postgresql://${encodeURIComponent(SUPERUSER)}:${encodeURIComponent(SUPERUSER_PASSWORD)}@127.0.0.1:${PORT}/postgres`, { max: 1 });
  try {
    const su = await admin.unsafe<{ rolsuper: boolean }[]>('SELECT rolsuper FROM pg_roles WHERE rolname = current_user');
    const dbs = await admin.unsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM pg_database WHERE NOT datistemplate AND datname <> 'postgres'`);
    const roles = await admin.unsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM pg_roles WHERE rolname !~ '^pg_' AND rolname <> current_user`);
    const tables = await admin.unsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema')`);
    if (su[0]?.rolsuper !== true) throw new Error('The attached server login must be a superuser.');
    if ((dbs[0]?.n ?? 1) !== 0 || (roles[0]?.n ?? 1) !== 0 || (tables[0]?.n ?? 1) !== 0) {
      throw new Error('Refusing to run: the attached server is not fresh (it already has databases, roles or tables). pg-verify drops and creates databases and roles.');
    }
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
  } finally {
    await admin.end();
  }
  return { stop: async () => undefined };
}

// The ONE record of what failed in this run (failure-log.ts). The number of failures is its length: there is no parallel counter. A fatal exception is not a record: it is reported
// as the reason of an aborted run (mainWithSummary), so a timeout (recorded by run(), then thrown) is counted exactly once.
const failureLog = new FailureLog();
let currentSection = '0';

function recordFailure(kind: FailureKind, label: string, detail = ''): void {
  failureLog.recordFailure(kind, currentSection, label, detail);
}

/** noUncheckedIndexedAccess widens array-destructured elements to `T | undefined` — this project's
 * base tsconfig enables it, so every "exactly one row expected" query goes through this instead
 * of a bare `const [row] = await sql...`. */
function firstRowOrThrow<T>(rows: T[], context: string): T {
  const row = rows[0];
  if (row === undefined) {
    throw new Error(`Expected at least one row for: ${context}`);
  }
  return row;
}

function section(title: string): void {
  currentSection = sectionIdOf(title);
  console.log(`\n${'='.repeat(78)}\n${title}\n${'='.repeat(78)}`);
}

function check(label: string, condition: boolean, detail?: string): void {
  if (condition) {
    console.log(`  [PASS] ${label}`);
  } else {
    recordFailure('CHECK', label, detail ?? '');
    console.log(`  [FAIL] ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

/** A step that does not return within its time budget is a FAILURE that aborts the run (D-8E.14). Without it a hung child (seen in CI
 * after `db:reset-demo` printed its last line) stalls the whole job until the CI timeout cancels it, and cancelled jobs skip the
 * failure-only diagnostics. Override the default with PG_VERIFY_STEP_TIMEOUT_MINUTES. */
const STEP_TIMEOUT_MINUTES = Number(process.env['PG_VERIFY_STEP_TIMEOUT_MINUTES'] ?? '15');
const INTEGRATION_TIMEOUT_MINUTES = Number(process.env['PG_VERIFY_INTEGRATION_TIMEOUT_MINUTES'] ?? '60');

/** Must be awaited, one step at a time. ASYNCHRONOUS on purpose: while a step runs the event loop has to keep reading the embedded server's log pipe (step-runner.ts). */
async function run(label: string, args: string[], env: Record<string, string>, timeoutMinutes: number = STEP_TIMEOUT_MINUTES): Promise<void> {
  console.log(`\n--- ${label} ---`);
  const result = await runStep('pnpm', args, {
    cwd: API_DIR,
    stdio: 'inherit',
    // UA-10: an allow-list, not the whole shell: operating-system essentials from the shell plus this step's explicit overrides (child-env.ts, profile 'pg-verify-step').
    env: buildChildEnv('pg-verify-step', systemBaselineOnly(process.env), env),
    shell: true,
    timeoutMs: timeoutMinutes * 60_000,
    killSignal: 'SIGKILL',
  });
  // Only the error CODE is kept (never the message, which can carry the command line): a spawn error is described by it, a timeout by ETIMEDOUT.
  const errorCode = result.errorCode;
  const timedOut = errorCode === 'ETIMEDOUT';
  if (timedOut) {
    // recorded exactly once, HERE, before the throw: the exception that follows is only the reason of the abort, never a second record
    recordFailure('STEP', label, `did not finish within ${String(timeoutMinutes)} minutes and was killed`);
    console.log(`  [FAIL] "${label}" did not finish within ${String(timeoutMinutes)} minutes and was killed (the step hangs; later steps are skipped)`);
    throw new Error(`Step "${label}" timed out after ${String(timeoutMinutes)} minutes.`);
  }
  if (result.status !== 0) {
    recordFailure('STEP', label, `exited with status ${String(result.status)}${result.signal === null ? '' : ` (signal ${result.signal})`}${typeof errorCode === 'string' ? ` (error code ${errorCode})` : ''}`);
    console.log(`  [FAIL] "${label}" exited with status ${String(result.status)}`);
  } else {
    console.log(`  [PASS] "${label}" exited 0`);
  }
}

async function main(): Promise<void> {
  // The testing target must be provably disposable before anything is created or deleted (D-8E.24).
  assertTestingTarget({ port: PORT, dataDir: DATA_DIR, dbName: DB_NAME }, DEV_DATA_DIR);
  // This verifier never uses the QA administrator password; the pnpm steps it spawns below must not inherit it from the shell either.
  scrubParentOnlyVariables();
  if (!ATTACHED) {
    if (EXTERNAL_PG_BIN === '') {
      // EMBEDDED mode (A1): an existing data directory is never deleted, reused or "recovered" here, and both loopback families of the port must be free, before anything is started.
      assertNoPreexistingTestingDir(DATA_DIR);
      await assertLoopbackPortsFree(PORT);
    }
    // EXTERNAL mode (D-1): it does not own DATA_DIR (it works in its own mkdtemp directory, see startExternal), so it neither deletes nor inspects it here.
  }

  section(ATTACHED ? '1. Attaching to a REAL PostgreSQL server started for this run (fresh, loopback only)' : '1. Starting a REAL PostgreSQL instance (embedded-postgres, no Docker/mocks)');
  const pg = ATTACHED ? await startAttached() : EXTERNAL_PG_BIN === '' ? await startEmbedded() : await startExternal(EXTERNAL_PG_BIN);

  try {
    {
      const sql = postgres(MIGRATOR_URL, { max: 1 });
      const { version } = firstRowOrThrow(await sql<{ version: string }[]>`select version()`, 'select version()');
      const { current_database: db } = firstRowOrThrow(
        await sql<{ current_database: string }[]>`select current_database()`,
        'select current_database()',
      );
      const { current_user: user } = firstRowOrThrow(
        await sql<{ current_user: string }[]>`select current_user`,
        'select current_user',
      );
      console.log(`  version:          ${version}`);
      console.log(`  current_database: ${db}`);
      console.log(`  current_user:     ${user}`);
      check('version() responded', version.includes('PostgreSQL'));
      // D-8E: the exact version comes from the server itself (CI sets PG_VERIFY_EXPECTED_SERVER_VERSION_NUM=160015 for 16.15).
      const expectedNum = process.env['PG_VERIFY_EXPECTED_SERVER_VERSION_NUM'];
      if (expectedNum !== undefined && expectedNum !== '') {
        const { server_version_num: num } = firstRowOrThrow(await sql<{ server_version_num: string }[]>`select current_setting('server_version_num') as server_version_num`, 'server_version_num');
        console.log(`  server_version_num: ${num}`);
        check(`server_version_num is exactly ${expectedNum}`, num === expectedNum);
      }
      check('current_database() matches target db', db === DB_NAME);
      // D-8E.25: the REAL destination, not just the declared one — the embedded server that answered must own the disposable data directory.
      if (!ATTACHED && EXTERNAL_PG_BIN === '') {
        const { d: dataDirectory } = firstRowOrThrow(await sql<{ d: string }[]>`select current_setting('data_directory') as d`, 'data_directory');
        assertServerDataDirectory(dataDirectory, DATA_DIR);
        check('the server that answered owns the disposable testing data directory', true);
      }
      check('current_user is the bootstrap superuser', user === SUPERUSER);
      await sql.end();
    }

    section('2. Migrations from an EMPTY database');
    // Bootstrap run: a new database; also creates the incremental login and narrows the Drizzle grants.
    await run('db:migrate (bootstrap, from empty)', ['run', 'db:migrate'], WRAPPER_BOOTSTRAP_ENV);

    section('3. Re-running migrations (must be a safe no-op, not corrupt/duplicate anything)');
    await run('db:migrate (bootstrap, second run)', ['run', 'db:migrate'], WRAPPER_BOOTSTRAP_ENV);
    await run('db:migrate (incremental, as the limited login)', ['run', 'db:migrate'], WRAPPER_INCREMENTAL_ENV);

    section('4. Bootstrapping app_tenant / app_platform / app_public_resolver / app_import_worker / app_event_processor role passwords');
    await run('db:bootstrap-dev-roles', ['run', 'db:bootstrap-dev-roles'], {
      MIGRATOR_BOOTSTRAP_DATABASE_URL: MIGRATOR_URL,
      APP_TENANT_PASSWORD,
      APP_PLATFORM_PASSWORD,
      APP_PUBLIC_RESOLVER_PASSWORD,
      APP_IMPORT_WORKER_PASSWORD,
      APP_EVENT_PROCESSOR_PASSWORD,
    });

    await verifySchema();
    await verifyRoles();
    await verifyRls();
    await verifyPoolingLeakage();
    await verifyPermissionsCatalog();

    section('9. Running the demo seed against the real database (exercises app_tenant + RLS end to end)');
    await run('db:seed', ['run', 'db:seed'], {
      MIGRATOR_BOOTSTRAP_DATABASE_URL: MIGRATOR_URL,
      DATABASE_URL: APP_TENANT_URL,
      // Diagnostic (MIG-CI-PGVERIFY-HANG): the same as for db:reset-demo below.
      SEED_DEBUG_ACTIVE_RESOURCES: '1',
    });
    await verifySeedResult();

    section('10. Resetting and re-seeding the demo tenant (exercises the RLS-scoped DELETE path)');
    await run('db:reset-demo', ['run', 'db:reset-demo'], {
      MIGRATOR_BOOTSTRAP_DATABASE_URL: MIGRATOR_URL,
      DATABASE_URL: APP_TENANT_URL,
      // Diagnostic (D-8E.14): if the script is still alive after it finished, it prints Node's active resources.
      RESET_DEMO_DEBUG_ACTIVE_RESOURCES: '1',
    });
    await verifySeedResult();

    section(
      '11. Full apps/api integration test suite (real cross-tenant SELECT/INSERT/UPDATE/DELETE, real RLS, ' +
        'real auth/tenant/RBAC HTTP flow)',
    );
    // TEST_APP_PLATFORM_DATABASE_URL / TEST_APP_PUBLIC_RESOLVER_DATABASE_URL gate every suite that
    // calls buildApp() (test/auth/*, test/catalog/*, test/core/*, test/inventory/*, test/qr/*) —
    // see apps/api/test/database/helpers.ts's appPlatformIntegrationTestsEnabled, which as of
    // Prompt 09 requires both. Without them those files' describe.skipIf() silently skips every
    // test in them, even with a real Postgres running — this ran unnoticed until Prompt 05-B
    // because this harness predates Prompt 04.
    const integrationEnv = {
      TEST_MIGRATOR_DATABASE_URL: MIGRATOR_URL,
      TEST_APP_TENANT_DATABASE_URL: APP_TENANT_URL,
      TEST_APP_PLATFORM_DATABASE_URL: APP_PLATFORM_URL,
      TEST_APP_PUBLIC_RESOLVER_DATABASE_URL: APP_PUBLIC_RESOLVER_URL,
      // PROMPT 011-B: enables importWorkerIntegrationTestsEnabled (test/database/helpers.ts), so
      // test/import/import-worker.integration.test.ts's real app_import_worker claim-query suite
      // now runs as part of the standard pass instead of a separate manual run.
      TEST_APP_IMPORT_WORKER_DATABASE_URL: APP_IMPORT_WORKER_URL,
      // FASE 14: enables eventProcessorIntegrationTestsEnabled, so test/events/*.integration.test.ts
      // (transactional outbox atomicity, SALES event exactly-once, and the Event Processor
      // claim/retry/stale/crash-window suite) all run here — 0 skipped (§127/§177).
      TEST_APP_EVENT_PROCESSOR_DATABASE_URL: APP_EVENT_PROCESSOR_URL,
    };
    // Phase 1: every file except *.serial.* in parallel. Phase 2: the *.serial.* files (they replay
    // migration SQL over the whole shared database and deadlock with parallel files) one at a time.
    // With a filter, a phase with no matching file is not an error.
    const noTests = TEST_FILTER.length > 0 ? ['--passWithNoTests'] : [];
    await run('test:integration', ['run', 'test:integration', ...TEST_FILTER, ...noTests], integrationEnv, INTEGRATION_TIMEOUT_MINUTES);
    await run('test:integration:serial', ['run', 'test:integration:serial', ...TEST_FILTER, ...noTests], integrationEnv, INTEGRATION_TIMEOUT_MINUTES);
  } finally {
    section('Stopping PostgreSQL (data directory is wiped — persistent: false)');
    // A failing stop never replaces an error already in flight and is counted as a failed check (FASE 19, block 3).
    await stopReportingFailure(() => pg.stop(), (description) => {
      recordFailure('CLEANUP', 'stopping PostgreSQL', description);
      console.log(`  [FAIL] stopping PostgreSQL failed — ${description}`);
    });
  }
}

/** main() plus the SUMMARY, printed whether main completed or was aborted by an exception (which is rethrown as the same value: runVerifier still decides the exit code). */
async function mainWithSummary(): Promise<void> {
  await runWithSummary(main, failureLog, {
    print: (lines) => {
      section('SUMMARY');
      for (const line of lines) console.log(line);
    },
    describe: (error) => describeError(error), // no stack: runVerifier writes the crash report itself
  });
  if (failureLog.count > 0) process.exitCode = 1; // as before: only a COMPLETED run with failures sets it here; an aborted one never gets this far
}

async function verifySchema(): Promise<void> {
  section('5. Schema verification against pg_catalog (not just reading migration files)');
  const sql = postgres(MIGRATOR_URL, { max: 1 });
  try {
    const tables = await sql<{ table_name: string }[]>`
      select table_name from information_schema.tables
      where table_schema = 'public' and table_type = 'BASE TABLE'`;
    // 52, not 48 — identities + tenant_memberships (016-B, migration 0028, ADR-0033) took it to 50,
    // then tenant_admin_invitations + platform_support_sessions (migration 0033, ADR-0036) took it
    // to 52; this check was not updated at either point (same class of drift this comment already
    // documents — see the 45->46->48->50 history).
    // 54: order_payments (migration 0039, split payments) + tenant_logos (migration 0048) took it to 54.
    // 55: qa_readonly_tenant_config (migration 0052, ADR-0042) — a platform-scoped privileged-configuration table, no RLS, no grants for any role.
    // This is the PHYSICAL count of every base table in `public`; the tenant-owned subset (45) is checked separately in verifyRls(). The static spec
    // tools/pg-verify/table-inventory.test.ts ties these numbers to the inventory lists, so they cannot drift again without a failing unit test.
    check('55 tables exist', tables.length === 55, `found ${tables.length}`);

    const fks = await sql<{ count: number }[]>`
      select count(*)::int as count from information_schema.table_constraints
      where constraint_schema = 'public' and constraint_type = 'FOREIGN KEY'`;
    // Threshold, not an exact count — 83 real FKs were counted on the first successful run;
    // >50 is a sanity floor against "the migration silently created zero FKs", not a precise spec.
    check('foreign keys exist', (fks[0]?.count ?? 0) > 50, `found ${fks[0]?.count}`);

    const checks = await sql<{ count: number }[]>`
      select count(*)::int as count from information_schema.table_constraints
      where constraint_schema = 'public' and constraint_type = 'CHECK'
        and constraint_name not like '%_not_null'`;
    check('check constraints exist', (checks[0]?.count ?? 0) > 40, `found ${checks[0]?.count}`);

    const indexes = await sql<{ count: number }[]>`
      select count(*)::int as count from pg_indexes where schemaname = 'public'`;
    check('indexes exist', (indexes[0]?.count ?? 0) > 100, `found ${indexes[0]?.count}`);

    const functions = await sql<{ proname: string; prosecdef: boolean }[]>`
      select proname, prosecdef from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'`;
    check(
      'set_updated_at and prevent_tenant_id_change functions exist',
      functions.some((f) => f.proname === 'set_updated_at') && functions.some((f) => f.proname === 'prevent_tenant_id_change'),
    );

    const triggers = await sql<{ count: number }[]>`
      select count(*)::int as count from information_schema.triggers where trigger_schema = 'public'`;
    check('triggers exist', (triggers[0]?.count ?? 0) > 60, `found ${triggers[0]?.count}`);

    section('6. SECURITY DEFINER audit');
    const definerFunctions = functions.filter((f) => f.prosecdef);
    check('no SECURITY DEFINER functions exist in this schema', definerFunctions.length === 0, JSON.stringify(definerFunctions));

    section('7. search_path check');
    const { search_path: searchPath } = firstRowOrThrow(
      await sql<{ search_path: string }[]>`show search_path`,
      'show search_path',
    );
    console.log(`  search_path (migrator connection): ${searchPath}`);
    check('search_path has no untrusted schema shadowing risk (no SECURITY DEFINER functions to protect)', definerFunctions.length === 0);
  } finally {
    await sql.end();
  }
}

async function verifyRoles(): Promise<void> {
  section('8. Role / privilege audit (migrator vs. app_tenant separation, SUPERUSER, BYPASSRLS)');
  const sql = postgres(MIGRATOR_URL, { max: 1 });
  try {
    const roles = await sql<
      { rolname: string; rolsuper: boolean; rolcreaterole: boolean; rolcreatedb: boolean; rolbypassrls: boolean }[]
    >`select rolname, rolsuper, rolcreaterole, rolcreatedb, rolbypassrls from pg_roles
      where rolname in ('app_migrator', 'app_tenant', 'app_platform', 'app_event_processor', 'app_public_resolver')
      order by rolname`;
    for (const r of roles) {
      console.log(`  ${r.rolname}: super=${r.rolsuper} createrole=${r.rolcreaterole} createdb=${r.rolcreatedb} bypassrls=${r.rolbypassrls}`);
    }
    // .every() on an empty array is vacuously true — assert the expected count explicitly first,
    // so a role silently failing to be created (as happened during PROMPT 03-A's first real run)
    // is caught here instead of masquerading as every attribute check passing.
    check('all 5 application roles exist', roles.length === 5, `found ${roles.length}: ${roles.map((r) => r.rolname).join(', ')}`);
    check('no application role has SUPERUSER', roles.length > 0 && roles.every((r) => !r.rolsuper));
    check('no application role has CREATEROLE', roles.length > 0 && roles.every((r) => !r.rolcreaterole));
    check('no application role has CREATEDB', roles.length > 0 && roles.every((r) => !r.rolcreatedb));
    const appTenant = roles.find((r) => r.rolname === 'app_tenant');
    check('app_tenant does NOT have BYPASSRLS', appTenant?.rolbypassrls === false);
    const appPlatform = roles.find((r) => r.rolname === 'app_platform');
    check('app_platform DOES have BYPASSRLS (by design, for SuperAdmin cross-tenant reads)', appPlatform?.rolbypassrls === true);

    const { tableowner } = firstRowOrThrow(
      await sql<{ tableowner: string }[]>`
        select tableowner from pg_tables where schemaname = 'public' and tablename = 'tenants'`,
      'select tableowner ... tenants',
    );
    console.log(`  tenants table owner: ${tableowner}`);
    check(
      'tables are owned by app_migrator (not the bootstrap superuser) — proves SET ROLE worked structurally',
      tableowner === 'app_migrator',
    );
  } finally {
    await sql.end();
  }

  section('8b. app_tenant real capabilities (connecting AS app_tenant, not assuming from its name)');
  const asAppTenant = postgres(APP_TENANT_URL, { max: 1 });
  try {
    await asAppTenant`select 1`;
    check('app_tenant can connect and SELECT', true);

    let ddlRejected = false;
    try {
      await asAppTenant`create table app_tenant_should_not_be_able_to_create_this (id uuid)`;
    } catch {
      ddlRejected = true;
    }
    check('app_tenant CANNOT CREATE TABLE', ddlRejected);

    let alterRejected = false;
    try {
      await asAppTenant`alter table warehouses disable row level security`;
    } catch {
      alterRejected = true;
    }
    check('app_tenant CANNOT disable RLS on a table', alterRejected);

    let dropPolicyRejected = false;
    try {
      await asAppTenant`drop policy warehouses_tenant_isolation on warehouses`;
    } catch {
      dropPolicyRejected = true;
    }
    check('app_tenant CANNOT drop an RLS policy', dropPolicyRejected);

    let grantRejected = false;
    try {
      await asAppTenant`grant app_platform to app_tenant`;
    } catch {
      grantRejected = true;
    }
    check('app_tenant CANNOT grant itself another role (no privilege escalation)', grantRejected);
  } finally {
    await asAppTenant.end();
  }

  section('8c. app_event_processor real capabilities (FASE 14 — least privilege, blast radius = event_outbox only)');
  const asEventProcessor = postgres(APP_EVENT_PROCESSOR_URL, { max: 1 });
  try {
    const outboxSelect = await asEventProcessor`select count(*)::int as c from event_outbox`;
    check('app_event_processor CAN SELECT event_outbox (cross-tenant, no app.tenant_id set)', outboxSelect.length === 1);

    let updateOk = true;
    try {
      // affects 0 rows on an empty table — we only care that UPDATE is granted, not that a row changed
      await asEventProcessor`update event_outbox set claimed_by = 'verify' where false`;
    } catch {
      updateOk = false;
    }
    check('app_event_processor CAN UPDATE event_outbox', updateOk);

    for (const table of ['orders', 'customers', 'order_items', 'inventory_balances', 'product_variants', 'users']) {
      let denied = false;
      try {
        await asEventProcessor.unsafe(`select 1 from ${table} limit 1`);
      } catch {
        denied = true;
      }
      check(`app_event_processor CANNOT read ${table} (no grant — §44/§164)`, denied);
    }

    let insertDenied = false;
    try {
      await asEventProcessor`insert into event_outbox (id, aggregate_type, aggregate_id, event_type, payload) values (gen_random_uuid(), 'x', gen_random_uuid(), 'x', '{}'::jsonb)`;
    } catch {
      insertDenied = true;
    }
    check('app_event_processor CANNOT INSERT into event_outbox (producers do that as app_tenant)', insertDenied);

    let setRoleDenied = false;
    try {
      await asEventProcessor`set role app_platform`;
    } catch {
      setRoleDenied = true;
    }
    check('app_event_processor CANNOT `SET ROLE app_platform` (§43)', setRoleDenied);
  } finally {
    await asEventProcessor.end();
  }
}

async function verifyRls(): Promise<void> {
  section('12. RLS catalog verification (ENABLE + FORCE + policies, read from pg_catalog)');
  const sql = postgres(MIGRATOR_URL, { max: 1 });
  try {
    // CLASSIFICATION IS DECLARED, NOT INFERRED (table-classification.ts): the 10 platform-scoped / technical tables are named there, one by one, with the evidence for each; every
    // other physical table is tenant-owned. It is NOT inferred from a `tenant_id` column (tenant_memberships, tenant_admin_invitations and platform_support_sessions carry one only as
    // a foreign key; qa_readonly_tenant_config calls its column `authorized_tenant_id`). The state checked below is the REAL catalog (pg_class, pg_policies), per table.
    // This tool has no drizzle-orm dependency, so it cannot import TENANT_TABLE_NAMES; table-inventory.test.ts ties that list to the declaration.
    const catalog = await sql<CatalogRow[]>`
      select c.relname, c.relrowsecurity, c.relforcerowsecurity,
        (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname)::int as policy_count
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'`;
    const { platform, tenantOwned, missingPlatform } = splitCatalog(catalog);
    // Filtering an empty list is vacuously "zero without RLS" — assert the expected counts explicitly first (same class of false-positive this file already got burned by in §8).
    // 55 total tables - 10 declared platform-scoped / technical = 45 tenant-owned tables
    // (see the 55-tables comment above for why this isn't 43/42/41 any more).
    check('45 tenant-owned tables were found to check', tenantOwned.length === 45, `found ${tenantOwned.length}`);
    check(`all ${PLATFORM_TABLE_NAMES.length} declared platform-scoped / technical tables exist`, missingPlatform.length === 0 && platform.length === PLATFORM_TABLE_NAMES.length, JSON.stringify(missingPlatform));
    const tenantViolations = tenantOwned.map((r) => ({ name: r.relname, violations: checkRls(r, 'enforced') }));
    const withoutRls = tenantViolations.filter((t) => t.violations.includes('rls-off'));
    const withoutForce = tenantViolations.filter((t) => t.violations.includes('force-off'));
    const withoutPolicy = tenantViolations.filter((t) => t.violations.includes('no-policy'));
    check(
      'every tenant-owned table has RLS enabled',
      tenantOwned.length > 0 && withoutRls.length === 0,
      JSON.stringify(withoutRls.map((t) => t.name)),
    );
    check(
      'every tenant-owned table has FORCE ROW LEVEL SECURITY',
      tenantOwned.length > 0 && withoutForce.length === 0,
      JSON.stringify(withoutForce.map((t) => t.name)),
    );
    check(
      'every tenant-owned table has at least one policy',
      tenantOwned.length > 0 && withoutPolicy.length === 0,
      JSON.stringify(withoutPolicy.map((t) => t.name)),
    );
    console.log(`  ${tenantOwned.length} tenant-owned tables checked, all with RLS+FORCE+policy.`);

    const policies = await sql<{ tablename: string; policyname: string; qual: string; with_check: string; roles: string[] }[]>`
      select tablename, policyname, qual, with_check, roles from pg_policies
      where schemaname = 'public' order by tablename, policyname`;
    console.log(`  ${policies.length} total policies. Sample (products):`);
    for (const p of policies.filter((p) => p.tablename === 'products')) {
      console.log(`    ${p.policyname} roles=${JSON.stringify(p.roles)} USING=${p.qual} WITH CHECK=${p.with_check}`);
    }

    // The platform-scoped / technical tables, ONE CHECK EACH (the previous check covered 7 of the 10 and stopped at relrowsecurity): no RLS, no FORCE, no policy — read from the catalog.
    for (const name of PLATFORM_TABLE_NAMES) {
      const row = platform.find((r) => r.relname === name);
      const violations = checkRls(row, 'absent');
      const kind = isPlatformTable(name) ? PLATFORM_TABLES[name].kind : 'undeclared';
      check(`${kind} table ${name} has NO RLS (no ENABLE, no FORCE, no policy — by design)`, violations.length === 0, violations.join(', '));
    }
  } finally {
    await sql.end();
  }
}

async function verifyPoolingLeakage(): Promise<void> {
  section('13. Connection-pooling tenant-context leakage test (SET LOCAL across a REUSED connection)');
  // max: 1 forces postgres.js to reuse the exact same physical connection for both transactions
  // below — the adversarial case for SET LOCAL leakage. This test exercises the REAL security
  // property end to end (does a real RLS-protected table leak rows), not just what
  // current_setting() reports in isolation — see _policies.ts's NULLIF comment for why a raw
  // current_setting probe on its own is not a reliable leakage signal (a reused connection's
  // reset value is empty string, not NULL, which is expected Postgres behavior, not a leak).
  const tenantA = '11111111-1111-7111-8111-111111111111';
  {
    const migrator = postgres(MIGRATOR_URL, { max: 1 });
    try {
      await migrator`insert into tenants (id, name, slug) values (${tenantA}, 'Pooling Test Tenant', 'pooling-leakage-test') on conflict (id) do nothing`;
      await migrator`insert into warehouses (id, tenant_id, name, code) values (gen_random_uuid(), ${tenantA}, 'Pooling WH', 'POOLING-WH') on conflict do nothing`;
    } finally {
      await migrator.end();
    }
  }

  const pooled = postgres(APP_TENANT_URL, { max: 1 });
  try {
    await pooled.begin(async (tx) => {
      await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantA]);
      const rows = await tx`select * from warehouses`;
      check('tenant A transaction sees its own row via the real RLS policy', rows.length === 1, `found ${rows.length}`);
    });

    // Same pooled connection (max: 1), a NEW transaction, tenant context never re-set for it —
    // simulates application code that (incorrectly) reached the database without calling
    // withTenantTransaction(). This must return zero rows, cleanly, not throw and not leak.
    await pooled.begin(async (tx) => {
      const rows = await tx`select * from warehouses`;
      check(
        "a new transaction on the SAME reused connection sees ZERO rows (no leaked tenant A context, and NULLIF keeps this a clean empty result rather than a thrown cast error)",
        rows.length === 0,
        `found ${rows.length} row(s) — this would be a CRITICAL cross-tenant leak if > 0`,
      );
    });
  } finally {
    await pooled.end();
  }
}

async function verifyPermissionsCatalog(): Promise<void> {
  section('14. permissions catalog — exact match against database.md (Prompt 02-A/02-B/02-D + Prompt 05-A core admin + Prompt 06 catalog admin + Prompt 07 warehouses/locations admin + Prompt 08 inventory balances/movements admin + FASE 11 administration codes + FASE 12 sales codes + FASE 13 sales-returns codes)');
  const expected = [
    'catalog.attributes.manage',
    'catalog.qr.manage',
    'pricing.policy.manage',
    'pricing.floor.view',
    'pricing.cost.view',
    'pricing.discount.request',
    'pricing.discount.approve',
    'inventory.transfers.request',
    'inventory.transfers.approve',
    'inventory.transfers.dispatch',
    'inventory.transfers.receive',
    'inventory.returns.manage',
    'import.execute',
    'import.inventory',
    'core.users.locations.manage',
    // Prompt 05-A (migration 0014) — tenant/user/role administration, see ADR-0031.
    'core.tenant.update',
    'core.users.read',
    'core.users.create',
    'core.users.update',
    'core.roles.read',
    'core.roles.assign',
    // Prompt 06 (migration 0015) — catalog administration; database.md named 'products.view' as an
    // already-established example twice, but no migration had ever actually inserted it.
    'products.view',
    'products.manage',
    'categories.view',
    'categories.manage',
    // Prompt 07 (migration 0016) — warehouses/locations administration, roadmap.md FASE 7 scope
    // only (balances/movements/adjustments/transfers remain FASE 8). core.users.locations.manage
    // already existed (migration 0001) and is reused as-is for the user<->location assignment
    // endpoints, no new code needed for that action.
    'warehouses.view',
    'warehouses.manage',
    'locations.view',
    'locations.manage',
    // Prompt 08 (migration 0017) — inventory_balances/inventory_movements read + manual-adjustment
    // write, roadmap.md FASE 8 scope. database.md named 'inventory.adjust' as an already-established
    // example (alongside 'products.view') since Prompt 02-D, but no migration had ever actually
    // inserted it — same gap-filling precedent as migrations 0015/0016.
    // inventory.transfers.*/inventory.returns.manage above already existed since migration 0001 and
    // are reused as-is for FASE 8's transfer endpoints, no new codes needed for those.
    'inventory.view',
    'inventory.adjust',
    // FASE 11 (migration 0023) — tenant configuration administration (administration/tenant-settings).
    'administration.settings.view',
    'administration.settings.manage',
    // FASE 12 (migration 0026) — SALES (customers, carts, orders). `module.resource.action`
    // pattern, no ADR needed for the catalog rows (same precedent as 0014-0017/0023).
    // pricing.floor.view/pricing.discount.request already existed since migration 0001 and are
    // reused by SALES as-is — no new pricing codes.
    'sales.customers.view',
    'sales.customers.manage',
    'sales.carts.manage',
    'sales.orders.view',
    'sales.orders.create',
    'sales.orders.cancel',
    // FASE 13 (migration 0027) — SALES sales-returns lifecycle. Only the two SALES-owned
    // administrative return actions are new; inspect/resolve reuse `inventory.returns.manage` and
    // the exceptional-pricing workflow reuses `pricing.discount.request`/`.approve` (all from
    // migration 0001). Same `module.resource.action` pattern, no ADR needed for the catalog rows.
    'sales.returns.view',
    'sales.returns.create',
    // ROLES/PERMISSIONS block (migration 0032) — custom role/permission CRUD, see ADR-0034.
    'core.roles.manage',
    // Migration 0044 — see every seller's orders, not just your own (database.md#sales.orders.view_all).
    'sales.orders.view_all',
  ].sort();

  const sql = postgres(MIGRATOR_URL, { max: 1 });
  try {
    const rows = await sql<{ code: string }[]>`select code from permissions order by code`;
    const actual = rows.map((r) => r.code).sort();
    check('permissions catalog has exactly 43 rows', actual.length === 43, `found ${actual.length}`);
    check('permissions catalog matches database.md exactly, no narrative examples added', JSON.stringify(actual) === JSON.stringify(expected));
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      console.log('  expected:', expected);
      console.log('  actual:  ', actual);
    }
  } finally {
    await sql.end();
  }
}

async function verifySeedResult(): Promise<void> {
  const sql = postgres(MIGRATOR_URL, { max: 1 });
  try {
    const [tenant] = await sql<{ id: string }[]>`select id from tenants where slug = 'demo'`;
    check('demo tenant exists after seed/reset', tenant !== undefined);
    if (!tenant) return;

    const rolePermRows = await sql<{ role_name: string; permission_code: string }[]>`
      select r.name as role_name, rp.permission_code from role_permissions rp
      join roles r on r.id = rp.role_id and r.tenant_id = rp.tenant_id
      where rp.tenant_id = ${tenant.id}`;
    check(
      'demo tenant role_permissions were inserted (proves every default-role-templates.ts code satisfies the live FK to permissions)',
      rolePermRows.length > 0,
      `found ${rolePermRows.length} rows`,
    );

    const [movement] = await sql<{ movement_type: string }[]>`
      select movement_type from inventory_movements where tenant_id = ${tenant.id} limit 1`;
    check('initial stock was written as an INITIAL_STOCK ledger row (never a bare balance insert)', movement?.movement_type === 'INITIAL_STOCK');

    const [balance] = await sql<{ quantity_physical: string }[]>`
      select quantity_physical from inventory_balances where tenant_id = ${tenant.id} limit 1`;
    check('inventory_balances reflects the ledger', balance !== undefined);
  } finally {
    await sql.end();
  }
}

// FASE 19, block 3: importing embedded-postgres registers an async-exit-hook whose beforeExit handler calls process.exit(0) and would erase a pending process.exitCode. The process is
// therefore ended explicitly, with the code the real outcome calls for, after stdout/stderr are flushed (see exit-code.ts).
void runVerifier(mainWithSummary, () => failureLog.count);
