import { defineConfig } from 'vitest/config';
import { forceF19Profile } from './test/database/target-guard';
import base from './vitest.integration.config';

/**
 * FASE 19 — F6 dynamic validation (H1, H2), WITHOUT the destructive reset. Identical in structure and guarantees to
 * vitest.integration.f19.noreset.config.ts (reviewed for F5): the `f19` profile is forced while this config loads; `globalSetup` is
 * REPLACED (not merged) by test/database/global-setup-noreset.ts, which only validates the destination; the per-worker
 * `test/database/setup-guard.ts` is inherited unchanged; and `include` is limited to the two F6 test files, so no other suite can run
 * through this config. The target database must already be migrated; nothing here creates, drops or migrates anything.
 */
forceF19Profile();

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: [
      'test/security/f6-h1-approval-location-scope.integration.test.ts',
      'test/security/f6-h2-approval-totals-concurrency.integration.test.ts',
    ],
    globalSetup: ['test/database/global-setup-noreset.ts'],
  },
});
