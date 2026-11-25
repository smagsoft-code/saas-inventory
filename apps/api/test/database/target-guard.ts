/**
 * Destination guard for the real-PostgreSQL integration suite (FASE 19, PG-VERIFY-FULL-RUN).
 *
 * `resetAndMigrate()` (helpers.ts) runs `DROP SCHEMA public CASCADE`, `DROP SCHEMA drizzle CASCADE` and
 * `DROP ROLE app_*` — roles are CLUSTER-wide — against whatever `TEST_MIGRATOR_DATABASE_URL` names. Nothing
 * upstream checked that destination. This module is that check: pure (no I/O, no connection), fail-closed, and
 * called by `helpers.ts` before EVERY connection the suite opens and by `global-setup.ts` before anything else,
 * so it still holds if `resetAndMigrate()` is called from elsewhere.
 *
 * Two profiles, chosen by `TEST_DB_PROFILE`:
 *
 *  - `f19` — the isolated FASE 19 server. EXACTLY 127.0.0.1:55460 / database `saas_inventory_f19_test`, and each of the six
 *    `TEST_*` URLs must name its own role (f19_admin, app_tenant, app_platform, app_public_resolver, app_import_worker,
 *    app_event_processor). All six are required; 5432, 55432, 55433, 55440, 55450 and 55470 are refused explicitly. Any
 *    inherited connection variable (`DATABASE_URL`, `APP_*_DATABASE_URL`, `MIGRATOR_*`, `PG*`) that is set must also
 *    point at that same destination, so nothing can steer a connection elsewhere.
 *  - unset — the pre-existing behaviour for the disposable `tools/pg-verify` / CI servers, tightened: only the
 *    `TEST_*` variables that are set are checked (unset = suite skipped, as before); they must be loopback, share ONE
 *    host:port:database, have no query string, use a database named `saas_inventory_(verify|test)*`, and not use a
 *    protected development port (5432, 55432, 55433, 55440, 55460, 55470; 55460 is the F19 server itself, which only the
 *    `f19` profile may name). Port 55450 stays allowed here only because it is pg-verify's own default disposable port;
 *    the `f19` profile refuses it.
 *
 * The F19 server is never a reset target: `assertDestructiveResetAllowed()` (below) refuses the destructive path
 * (`resetAndMigrate()` and everything it runs) for the `f19` profile, for any URL on the F19 port, and for the `f19_admin`
 * login — whatever the profile says. `helpers.ts` and `global-setup.ts` call it; the `f19` profile is for the noreset configs only.
 *
 * Any other `TEST_DB_PROFILE` value is refused. URLs are parsed with the WHATWG `URL` parser; nothing here ever puts a
 * URL, host, user, password or parameter value into an error message — only the variable NAME and the rule that failed.
 *
 * Unit tests: `target-guard.spec.ts` (behaviour) and `target-guard-wiring.spec.ts` (where the guard is called from), run with `pnpm --filter @saas-inventory/api test`;
 * they are written so that no database connection is opened. They do not show how the guard behaves against the real F19 server.
 */

export const TEST_DB_PROFILE_VARIABLE = 'TEST_DB_PROFILE';

export const F19_TARGET = { host: '127.0.0.1', port: '55460', database: 'saas_inventory_f19_test' } as const;

/** The six `TEST_*` URLs and the one role each must authenticate as in the f19 profile. */
export const F19_TEST_URL_ROLES: Readonly<Record<string, string>> = {
  TEST_MIGRATOR_DATABASE_URL: 'f19_admin',
  TEST_APP_TENANT_DATABASE_URL: 'app_tenant',
  TEST_APP_PLATFORM_DATABASE_URL: 'app_platform',
  TEST_APP_PUBLIC_RESOLVER_DATABASE_URL: 'app_public_resolver',
  TEST_APP_IMPORT_WORKER_DATABASE_URL: 'app_import_worker',
  TEST_APP_EVENT_PROCESSOR_DATABASE_URL: 'app_event_processor',
};

/** Inherited connection variables. If set (non-empty) in the f19 profile they must name the same destination;
 * `undefined` = any role. The suites overwrite most of them from `TEST_*` in `beforeAll`, so a stale value is the risk. */
const INHERITED_URL_ROLES: Readonly<Record<string, string | undefined>> = {
  DATABASE_URL: 'app_tenant',
  APP_TENANT_DATABASE_URL: 'app_tenant',
  APP_PLATFORM_DATABASE_URL: 'app_platform',
  APP_PUBLIC_RESOLVER_DATABASE_URL: 'app_public_resolver',
  APP_IMPORT_WORKER_DATABASE_URL: 'app_import_worker',
  APP_EVENT_PROCESSOR_DATABASE_URL: 'app_event_processor',
  MIGRATOR_DATABASE_URL: 'f19_admin',
  MIGRATOR_BOOTSTRAP_DATABASE_URL: 'f19_admin',
  MIGRATOR_INCREMENTAL_DATABASE_URL: undefined,
};

/** libpq variables that can redirect a connection that omits a field. Must be absent or equal to the target. */
const LIBPQ_DESTINATION_VARIABLES: Readonly<Record<string, string>> = {
  PGHOST: F19_TARGET.host,
  PGHOSTADDR: F19_TARGET.host,
  PGPORT: F19_TARGET.port,
  PGDATABASE: F19_TARGET.database,
};
const LIBPQ_FORBIDDEN_VARIABLES = ['PGSERVICE', 'PGSERVICEFILE'] as const;

const F19_PROHIBITED_PORTS: ReadonlySet<string> = new Set(['5432', '55432', '55433', '55440', '55450', '55470']);
const BASELINE_PROHIBITED_PORTS: ReadonlySet<string> = new Set(['5432', '55432', '55433', '55440', '55460', '55470']);
const BASELINE_DATABASE_NAME = /^saas_inventory_(verify|test)[a-z0-9_]*$/;
const BASELINE_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost']);

export type TargetProfile = 'f19' | 'baseline';
export type TargetEnvironment = Readonly<Record<string, string | undefined>>;

export class TargetGuardError extends Error {
  readonly variable: string;
  readonly rule: string;
  constructor(variable: string, rule: string) {
    super(`Refusing to touch the test database: ${variable} — ${rule}. Nothing was connected, dropped or migrated.`);
    this.name = 'TargetGuardError';
    this.variable = variable;
    this.rule = rule;
  }
}

interface ParsedTarget {
  readonly host: string;
  readonly port: string;
  readonly database: string;
  readonly username: string;
}

/** Strict structural parse. Returns the reason it refused (never the value) instead of throwing, so callers pick the variable name. */
function parseTarget(raw: string): ParsedTarget | { readonly refused: string } {
  if (raw === '' || raw !== raw.trim()) return { refused: 'is empty or has surrounding whitespace' };
  if (raw.includes('?') || raw.includes('#')) return { refused: 'carries connection parameters or a fragment, which are not allowed' };
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { refused: 'is not a parseable URL' };
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') return { refused: 'is not a postgres:// URL' };
  if (url.search !== '' || url.hash !== '') return { refused: 'carries connection parameters or a fragment, which are not allowed' };
  if (url.hostname === '') return { refused: 'has no host' };
  if (url.port === '') return { refused: 'has no explicit port' };
  if (!/^\/[^/%]+$/.test(url.pathname)) return { refused: 'does not name exactly one plain database' };
  if (url.username === '' || url.username.includes('%')) return { refused: 'has no plain user name' };
  return { host: url.hostname, port: url.port, database: url.pathname.slice(1), username: url.username };
}

function isParsed(value: ParsedTarget | { readonly refused: string }): value is ParsedTarget {
  return !('refused' in value);
}

function assertF19Url(name: string, raw: string, expectedUser: string | undefined, prohibited: ReadonlySet<string>): void {
  const parsed = parseTarget(raw);
  if (!isParsed(parsed)) throw new TargetGuardError(name, parsed.refused);
  if (prohibited.has(parsed.port)) throw new TargetGuardError(name, 'uses a protected port');
  if (parsed.host !== F19_TARGET.host) throw new TargetGuardError(name, 'host is not the authorized one');
  if (parsed.port !== F19_TARGET.port) throw new TargetGuardError(name, 'port is not the authorized one');
  if (parsed.database !== F19_TARGET.database) throw new TargetGuardError(name, 'database is not the authorized one');
  if (expectedUser !== undefined && parsed.username !== expectedUser) throw new TargetGuardError(name, 'user is not the role expected for this variable');
}

function assertF19(env: TargetEnvironment): void {
  for (const [name, user] of Object.entries(F19_TEST_URL_ROLES)) {
    const raw = env[name];
    if (raw === undefined || raw === '') throw new TargetGuardError(name, 'is required in the f19 profile and is not set');
    assertF19Url(name, raw, user, F19_PROHIBITED_PORTS);
  }
  for (const [name, user] of Object.entries(INHERITED_URL_ROLES)) {
    const raw = env[name];
    if (raw === undefined || raw === '') continue;
    assertF19Url(name, raw, user, F19_PROHIBITED_PORTS);
  }
  for (const [name, expected] of Object.entries(LIBPQ_DESTINATION_VARIABLES)) {
    const raw = env[name];
    if (raw !== undefined && raw !== '' && raw !== expected) throw new TargetGuardError(name, 'would redirect a connection away from the authorized destination');
  }
  for (const name of LIBPQ_FORBIDDEN_VARIABLES) {
    const raw = env[name];
    if (raw !== undefined && raw !== '') throw new TargetGuardError(name, 'must not be set in the f19 profile');
  }
}

function assertBaseline(env: TargetEnvironment): void {
  let destination: string | undefined;
  for (const name of Object.keys(F19_TEST_URL_ROLES)) {
    const raw = env[name];
    if (raw === undefined || raw === '') continue; // unset = that suite is skipped, exactly as before
    const parsed = parseTarget(raw);
    if (!isParsed(parsed)) throw new TargetGuardError(name, parsed.refused);
    if (BASELINE_PROHIBITED_PORTS.has(parsed.port)) throw new TargetGuardError(name, 'uses a protected port');
    if (!BASELINE_HOSTS.has(parsed.host)) throw new TargetGuardError(name, 'host is not loopback');
    if (!BASELINE_DATABASE_NAME.test(parsed.database)) throw new TargetGuardError(name, 'database name is not a disposable saas_inventory_verify* / saas_inventory_test* name');
    const here = `${parsed.host === 'localhost' ? '127.0.0.1' : parsed.host}:${parsed.port}/${parsed.database}`;
    if (destination !== undefined && destination !== here) throw new TargetGuardError(name, 'does not point at the same destination as the other TEST_* URLs');
    destination = here;
  }
}

/**
 * Throws `TargetGuardError` unless every database URL this suite will use names an allowed destination.
 * Returns the profile that was applied. Pure: reads `env` only.
 */
export function assertTestDatabaseTargets(env: TargetEnvironment = process.env): TargetProfile {
  const profile = env[TEST_DB_PROFILE_VARIABLE];
  if (profile === undefined || profile === '') {
    assertBaseline(env);
    return 'baseline';
  }
  if (profile !== 'f19') throw new TargetGuardError(TEST_DB_PROFILE_VARIABLE, 'is not a known profile (only "f19" or unset)');
  assertF19(env);
  return 'f19';
}

/** The F19 superuser login. A reset never runs with it (see `assertDestructiveResetAllowed`). */
const F19_ADMIN_USER = 'f19_admin';

/**
 * Veto for the DESTRUCTIVE path only (`DROP SCHEMA`, `DROP OWNED`, `DROP ROLE`, the direct migration and `ALTER ROLE ... PASSWORD` of
 * `resetAndMigrate()`). Pure: reads `env` only, no I/O. Throws `TargetGuardError` — before any connection — when any of these holds:
 *
 *  1. `TEST_DB_PROFILE` is `f19`: that profile exists for the non-destructive `vitest.integration.f19.noreset*.config.ts` runs and never
 *     authorizes a reset (the historical `test:integration:f19*` scripts therefore fail closed in the global setup).
 *  2. Any `TEST_*` URL, or any inherited connection URL that can be parsed, names the F19 port — whatever host, alias or database name it
 *     carries, with or without the `f19` profile. A `TEST_*` URL that cannot be parsed is refused too: its destination cannot be ruled out.
 *  3. Any `TEST_*` URL authenticates as `f19_admin` (percent-encoding is decoded first).
 *
 * It does not replace `assertTestDatabaseTargets()`; callers run both. It cannot see through a tunnel or a port forward that reaches the
 * F19 server from another port: only a live identity check after connecting can (not part of this guard).
 * Errors name the variable and the rule, never a value.
 */
export function assertDestructiveResetAllowed(env: TargetEnvironment = process.env): void {
  if (env[TEST_DB_PROFILE_VARIABLE] === 'f19') {
    throw new TargetGuardError(
      TEST_DB_PROFILE_VARIABLE,
      'the f19 profile never authorizes a reset (DROP SCHEMA / DROP ROLE / ALTER ROLE PASSWORD); use a vitest.integration.f19.noreset*.config.ts',
    );
  }
  const testVariables = new Set(Object.keys(F19_TEST_URL_ROLES));
  for (const name of [...testVariables, ...Object.keys(INHERITED_URL_ROLES)]) {
    const raw = env[name];
    if (raw === undefined || raw === '') continue;
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      if (testVariables.has(name)) throw new TargetGuardError(name, 'is not a parseable URL, so a reset cannot rule out the F19 server');
      continue;
    }
    if (url.port === F19_TARGET.port) throw new TargetGuardError(name, 'names the F19 server port, which is never a reset target');
    if (testVariables.has(name)) {
      let user = url.username;
      try {
        user = decodeURIComponent(user);
      } catch {
        throw new TargetGuardError(name, 'has a user name that cannot be decoded, so a reset cannot rule out the F19 superuser');
      }
      if (user === F19_ADMIN_USER) throw new TargetGuardError(name, 'authenticates as the F19 superuser, which is never used for a reset');
    }
  }
}

/**
 * Used by the dedicated FASE 19 vitest configs (`vitest.integration.f19*.config.ts`, scripts `test:integration:f19*`): makes the
 * `f19` profile unavoidable for a run started through them. An unset profile is set to `f19`; a profile that is already set to
 * anything else is refused instead of being overwritten, so a stale shell variable cannot silently downgrade the run to the
 * more permissive baseline rules. Called while the config is loaded, i.e. before the global setup and before any worker starts.
 */
export function forceF19Profile(env: Record<string, string | undefined> = process.env): void {
  const current = env[TEST_DB_PROFILE_VARIABLE];
  if (current !== undefined && current !== '' && current !== 'f19') {
    throw new TargetGuardError(TEST_DB_PROFILE_VARIABLE, 'is set to a profile other than "f19" but this run must use the f19 profile');
  }
  env[TEST_DB_PROFILE_VARIABLE] = 'f19';
}

/** Which validated `TEST_*` URL each application connection variable must equal when a client of `src/database/` is created. */
export const CONNECTION_VARIABLE_TO_TEST_VARIABLE: Readonly<Record<string, string>> = {
  DATABASE_URL: 'TEST_APP_TENANT_DATABASE_URL',
  APP_PLATFORM_DATABASE_URL: 'TEST_APP_PLATFORM_DATABASE_URL',
  APP_PUBLIC_RESOLVER_DATABASE_URL: 'TEST_APP_PUBLIC_RESOLVER_DATABASE_URL',
  APP_IMPORT_WORKER_DATABASE_URL: 'TEST_APP_IMPORT_WORKER_DATABASE_URL',
  APP_EVENT_PROCESSOR_DATABASE_URL: 'TEST_APP_EVENT_PROCESSOR_DATABASE_URL',
};

/**
 * Builds the verifier registered with `src/database/connection-url-verifier.ts` by `setup-guard.ts`. It first validates the
 * destination (throws immediately if it is not authorized), then remembers the `TEST_*` URLs it validated. Every time the application
 * is about to open a client it is asked about `(variable, url)` and refuses unless the URL is EXACTLY the validated one for that
 * variable — so a `process.env` mutated after the guard ran (a suite, a harness, a stray assignment) cannot steer the connection — and
 * it re-validates the live environment (the inherited variables) as well. Errors name the variable and the rule, never the URL.
 */
export function createConnectionUrlVerifier(
  env: TargetEnvironment = process.env,
  live: TargetEnvironment = process.env,
): (variableName: string, url: string) => void {
  assertTestDatabaseTargets(env);
  const validated = new Map<string, string>();
  for (const testVariable of Object.values(CONNECTION_VARIABLE_TO_TEST_VARIABLE)) {
    const value = env[testVariable];
    if (value !== undefined && value !== '') validated.set(testVariable, value);
  }
  return (variableName, url) => {
    const testVariable = CONNECTION_VARIABLE_TO_TEST_VARIABLE[variableName];
    if (testVariable === undefined) throw new TargetGuardError(variableName, 'is not a database connection variable known to the guard');
    const expected = validated.get(testVariable);
    if (expected === undefined) throw new TargetGuardError(variableName, 'has no validated TEST_* counterpart, so the connection is refused');
    if (url !== expected) throw new TargetGuardError(variableName, 'differs from the URL validated at the start of the run');
    assertTestDatabaseTargets(live);
  };
}
