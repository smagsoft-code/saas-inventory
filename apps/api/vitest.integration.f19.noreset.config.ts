import { defineConfig } from 'vitest/config';
import { forceF19Profile } from './test/database/target-guard';
import base from './vitest.integration.config';

/**
 * FASE 19 — F5 dynamic validation, WITHOUT the destructive reset. Same F19 destination guard as vitest.integration.f19.config.ts
 * (the `f19` profile is forced while this config loads; the per-worker setup file `test/database/setup-guard.ts` is inherited
 * unchanged and keeps validating the destination and the connection URLs inside every worker), but:
 *  - `globalSetup` is REPLACED, not merged (mergeConfig would concatenate the arrays and keep the reset): it is only
 *    test/database/global-setup-noreset.ts, which validates the destination and nothing else;
 *  - `include` is limited to the F5 file, so no unrelated suite can run through this config.
 * The target database must already be migrated; nothing here creates, drops or migrates anything.
 * Run: `npx vitest run --config vitest.integration.f19.noreset.config.ts` with TEST_DB_PROFILE=f19 and the six TEST_*_DATABASE_URL
 * variables defined in the shell.
 */
forceF19Profile();

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ['test/security/f5-identity-membership.integration.test.ts'],
    globalSetup: ['test/database/global-setup-noreset.ts'],
  },
});
