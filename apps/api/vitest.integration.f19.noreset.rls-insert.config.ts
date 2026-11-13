import { defineConfig } from 'vitest/config';
import { forceF19Profile } from './test/database/target-guard';
import base from './vitest.integration.config';

/**
 * FASE 19 — RLS INSERT WITH CHECK suite (test/database/rls-insert-check.integration.test.ts), WITHOUT the destructive reset. Same structure and
 * guarantees as vitest.integration.f19.noreset.config.ts, vitest.integration.f19.noreset.f6.config.ts and
 * vitest.integration.f19.noreset.regression.config.ts (all reviewed):
 *  - the `f19` profile is forced while this config loads (a different `TEST_DB_PROFILE` is refused, never overwritten);
 *  - `globalSetup` is REPLACED, not merged (mergeConfig would concatenate the arrays and keep the reset), by test/database/global-setup-noreset.ts, which
 *    only validates the destination — exactly 127.0.0.1:55460 / saas_inventory_f19_test, each of the six TEST_* URLs with its own role — and does not
 *    import the module that holds the schema-dropping reset;
 *  - `setupFiles` (test/database/setup-guard.ts) is inherited unchanged: the destination is re-validated inside every worker and the connection-URL
 *    verifier is registered before any client can connect (the suite opens clients only through helpers.ts, which asserts the destination first);
 *  - `include` is limited to the one suite, so nothing else can run through this config.
 * The target database must already be migrated; nothing here creates, drops, migrates or seeds anything. The suite adds only rows of its own twin
 * tenants (committed by its setup, with unique synthetic names); every INSERT it exercises is rolled back.
 * Run (NOT run when this was written), from apps/api, with TEST_DB_PROFILE=f19 and the six TEST_*_DATABASE_URL variables in the shell:
 *   npx.cmd vitest run --config vitest.integration.f19.noreset.rls-insert.config.ts
 */
forceF19Profile();

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ['test/database/rls-insert-check.integration.test.ts'],
    globalSetup: ['test/database/global-setup-noreset.ts'],
  },
});
