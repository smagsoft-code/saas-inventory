import { assertTestDatabaseTargets } from './target-guard';

/**
 * Vitest globalSetup of vitest.integration.f19.noreset.config.ts — the NON-DESTRUCTIVE counterpart of global-setup.ts.
 *
 * It does exactly one thing: validate the destination in the main process, strictly, with the `f19` profile (EXACTLY
 * 127.0.0.1:55460 / saas_inventory_f19_test, each of the six TEST_* URLs with its own role, no protected port, no connection
 * parameters; an unset URL is an error in this profile, never a silent skip). It deliberately does NOT import `./helpers`, so the
 * schema-dropping reset (and the role drops) is not even reachable from this module: the database is used exactly as it is,
 * already migrated, and the suites only add rows of their own.
 */
export default function setup(): void {
  const profile = assertTestDatabaseTargets();
  if (profile !== 'f19') {
    throw new Error('vitest.integration.f19.noreset.config.ts must run with the f19 destination profile.');
  }
}
