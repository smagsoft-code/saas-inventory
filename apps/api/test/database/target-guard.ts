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
 *    the `f19` profile refuses it. Each of the five application-role URLs must name its own role. The migrator URL may
 *    name any bootstrap / superuser login (`postgres` under pg-verify, or that of an attached server), but none of those
 *    five application roles. This checks the user NAME written in the URL only: it does not show who the session
 *    actually is on the server (that is asserted inside the suites that do so).
 *
 * The F19 server is never a reset target: `assertDestructiveResetAllowed()` (src/database/f19-reset-veto.ts, re-exported here) refuses the destructive path
 * (`resetAndMigrate()` and everything it runs) for the `f19` profile, for any URL on the F19 port, and for the `f19_admin`
 * login — whatever the profile says. `helpers.ts` and `global-setup.ts` call it; the `f19` profile is for the noreset configs only.
 *
 * Any other `TEST_DB_PROFILE` value is refused. URLs are parsed with the WHATWG `URL` parser; nothing here ever puts a
 * URL, host, user, password or parameter value into an error message — only the variable NAME and the rule that failed.
 *
 * Unit tests: `target-guard.spec.ts` (behaviour) and `target-guard-wiring.spec.ts` (where the guard is called from), run with `pnpm --filter @saas-inventory/api test`;
 * they are written so that no database connection is opened. They do not show how the guard behaves against the real F19 server.
 */

// F19-RESET-GUARD U1: the destination constants, `TargetGuardError` and `assertDestructiveResetAllowed()` live in the neutral module
// `src/database/f19-reset-veto.ts` (no import from `test/`, so scripts outside the test tree can use it). They are re-exported here
// unchanged — same references — so every existing import of this file keeps working. The profile logic below stays here.
import {
  F19_TARGET,
  F19_TEST_URL_ROLES,
  INHERITED_URL_ROLES,
  TEST_DB_PROFILE_VARIABLE,
  TargetGuardError,
  type TargetEnvironment,
} from '../../src/database/f19-reset-veto';

export { assertDestructiveResetAllowed, F19_TARGET, F19_TEST_URL_ROLES, TEST_DB_PROFILE_VARIABLE, TargetGuardError } from '../../src/database/f19-reset-veto';
export type { TargetEnvironment } from '../../src/database/f19-reset-veto';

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
const MIGRATOR_TEST_VARIABLE = 'TEST_MIGRATOR_DATABASE_URL';
/** The five application roles: every `TEST_*` URL role except the migrator's. */
const APPLICATION_ROLES: ReadonlySet<string> = new Set(
  Object.entries(F19_TEST_URL_ROLES)
    .filter(([name]) => name !== MIGRATOR_TEST_VARIABLE)
    .map(([, role]) => role),
);

export type TargetProfile = 'f19' | 'baseline';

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
  for (const [name, role] of Object.entries(F19_TEST_URL_ROLES)) {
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
    // The migrator's bootstrap login has no fixed name here, so it is only forbidden from being an application role.
    if (name === MIGRATOR_TEST_VARIABLE) {
      if (APPLICATION_ROLES.has(parsed.username)) throw new TargetGuardError(name, 'user is an application role, not a bootstrap login');
    } else if (parsed.username !== role) {
      throw new TargetGuardError(name, 'user is not the role expected for this variable');
    }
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
