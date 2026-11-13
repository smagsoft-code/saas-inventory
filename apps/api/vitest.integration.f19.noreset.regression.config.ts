import { defineConfig } from 'vitest/config';
import { forceF19Profile } from './test/database/target-guard';
import base from './vitest.integration.config';

/**
 * FASE 19 — F6 regression of the suites affected by the location-scope change of the price approvals, WITHOUT the destructive reset.
 * Same structure and guarantees as vitest.integration.f19.noreset.config.ts (F5) and vitest.integration.f19.noreset.f6.config.ts (H1/H2),
 * both reviewed:
 *  - the `f19` profile is forced while this config loads (a different `TEST_DB_PROFILE` is refused, never overwritten);
 *  - `globalSetup` is REPLACED (not merged — mergeConfig would concatenate the arrays and keep the reset) by
 *    test/database/global-setup-noreset.ts, which only validates the destination (exactly 127.0.0.1:55460 / saas_inventory_f19_test,
 *    each of the six TEST_* URLs with its own role) and does not even import the module that holds the schema-dropping reset;
 *  - `setupFiles` (test/database/setup-guard.ts) is inherited unchanged: the destination is re-validated inside every worker and the
 *    connection-URL verifier is registered before any application client can connect;
 *  - `include` is limited to the five affected suites, so no other suite can run through this config.
 * The target database must already be migrated; nothing here creates, drops, migrates or seeds anything. Every suite only adds rows of its
 * own, under unique synthetic names.
 */
forceF19Profile();

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: [
      'test/sales/sales-exceptional-pricing.integration.test.ts',
      'test/events/sales-events.integration.test.ts',
      'test/reports/sales-summary-exceptional.integration.test.ts',
      'test/sales/sales-transition-concurrency.integration.test.ts',
      'test/reports/approvals-summary.integration.test.ts',
    ],
    globalSetup: ['test/database/global-setup-noreset.ts'],
  },
});
