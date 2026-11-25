import { integrationTestsEnabled, resetAndMigrate } from './helpers';
import { assertDestructiveResetAllowed, assertTestDatabaseTargets } from './target-guard';

/**
 * Vitest globalSetup — runs exactly ONCE for the whole `test:integration` run, before any test
 * file's own beforeAll hooks, in a separate process/context from the test files themselves.
 *
 * Each of the 3 integration test files previously called resetAndMigrate() in its own beforeAll
 * — meaning a single `test:integration` run dropped and recreated the entire database schema AND
 * all 5 Postgres roles three separate times. Beyond being wasteful, this created a real race: one
 * file's teardown (DROP ROLE app_tenant) could interleave with another file's already-open
 * app_tenant connection, surfacing as "role app_tenant does not exist" — confirmed by running the
 * full suite for real against a live PostgreSQL instance (PROMPT 03-A). Resetting once, here,
 * before any file runs, removes that race entirely: every test file now runs against the same
 * already-migrated database and only touches tenant-scoped rows it creates itself.
 */
export default async function setup(): Promise<void> {
  // FASE 19: this global setup RESETS the database (resetAndMigrate), so it is never run for the F19 server: the f19 profile (what
  // vitest.integration.f19.config.ts / f19.serial.config.ts and `test:integration:f19*` force), a URL on the F19 port and the f19_admin
  // login are all refused here, before any other statement and before any connection (target-guard.ts). The non-destructive F19 runs
  // use global-setup-noreset.ts instead.
  assertDestructiveResetAllowed();
  // FASE 19: first statement of the destination check, even when the suite would be skipped — a requested TEST_DB_PROFILE with a missing or wrong URL must
  // fail, not silently skip. Refuses any destination other than the authorized disposable one (target-guard.ts).
  assertTestDatabaseTargets();
  if (!integrationTestsEnabled) {
    return;
  }
  await resetAndMigrate();
}
