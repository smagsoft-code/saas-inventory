import { defineConfig } from 'vitest/config';
import { forceF19Profile } from './test/database/target-guard';
import base from './vitest.integration.config';

/**
 * FASE 19 — B1-03 (register-abuse-characterization), WITHOUT the destructive reset. Same structure as
 * vitest.integration.f19.noreset.config.ts (F5) and the other dedicated no-reset configs:
 *  - the `f19` profile is forced while this config loads and BEFORE `base.test` is spread (the base `exclude` is a getter read at spread time,
 *    so the F19-only suite is not excluded); a different `TEST_DB_PROFILE` makes `forceF19Profile()` throw, it is never overwritten;
 *  - `globalSetup` is REPLACED, not merged (mergeConfig would concatenate the arrays and keep the reset): it is only
 *    test/database/global-setup-noreset.ts, which validates the destination and nothing else (it does not import ./helpers);
 *  - `setupFiles` (test/database/setup-guard.ts) is inherited unchanged: the destination is re-validated inside every worker and the
 *    connection-URL verifier is registered there;
 *  - `include` is the one literal file, so no unrelated suite can run through this config;
 *  - `exclude` is explicit so this config does not depend on the getter of the base config. It repeats the base exclusions
 *    (node_modules, dist, *.serial.integration.test.ts) and omits only the F19-only list, which must not apply here.
 *
 * Preconditions and limits:
 *  - The target database must already be migrated (roles, permission catalog); nothing here creates, drops or migrates anything.
 *  - Every run leaves 20 tenants (with users, roles, identities and memberships) persisted in the target database; there is no HTTP cleanup
 *    and no reset, so they accumulate across runs.
 *  - This config does NOT verify the real identity of the PostgreSQL server that answers on the validated host:port and does NOT replace
 *    verifying the destination beforehand: the guard only validates the configured URLs, with no I/O.
 *  - It must be removed together with the suite in the same change that retires `POST /auth/register` (U4).
 * Run only with cwd = apps/api and no CLI --include/--exclude/--workspace, with the six TEST_*_DATABASE_URL variables defined in the shell:
 * `pnpm exec vitest run --config vitest.integration.f19.noreset.register-abuse.config.ts --reporter=verbose`.
 * Expected result: 1 file, 2 tests passed, 0 skipped, 0 failed.
 */
forceF19Profile();

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ['test/auth/register-abuse-characterization.integration.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/*.serial.integration.test.ts'],
    globalSetup: ['test/database/global-setup-noreset.ts'],
  },
});
