/**
 * The F19 reset veto, extracted from `test/database/target-guard.ts` (F19-RESET-GUARD, unit U1) so that code outside the integration
 * test tree can call it without importing anything from `test/`.
 *
 * Pure: it reads the environment it is given and nothing else — no connection, no I/O, no `.env`, no mutation of `process.env` or of the
 * object it receives, and no dependency on any other module (so it cannot form an import cycle). Fail-closed. Errors name the variable and
 * the rule that failed, never a URL, host, user, password or parameter value.
 *
 * What it is NOT: it does not see through a tunnel or a port forward that reaches the F19 server from another port, it does not read
 * `PGHOST` / `PGPORT` / `PGDATABASE`, and it does not verify the identity of a live connection. It refuses an environment that NAMES the
 * F19 port (or, for the `TEST_*` variables, the F19 superuser login or the `f19` profile); nothing more is claimed.
 *
 * `test/database/target-guard.ts` imports these names and re-exports them, so every existing import keeps working and
 * `TargetGuardError` / `assertDestructiveResetAllowed` are the same references from both paths.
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
export const INHERITED_URL_ROLES: Readonly<Record<string, string | undefined>> = {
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

/** The F19 superuser login. A reset never runs with it (see `assertDestructiveResetAllowed`). */
export const F19_ADMIN_USER = 'f19_admin';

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
