import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

/**
 * Separate from vitest.config.ts (unit tests, `src/**\/*.spec.ts`) on purpose — these tests need
 * a real, reachable PostgreSQL instance (see test/database/helpers.ts) and destructively reset
 * a dedicated test database's schema, so they must never run as part of the default `test` task
 * that CI/every contributor runs unconditionally. Run explicitly via `pnpm test:integration`
 * once TEST_MIGRATOR_DATABASE_URL / TEST_APP_TENANT_DATABASE_URL are set (see that file) —
 * typically against the docker-compose.dev.yml Postgres instance.
 *
 * Transformed with SWC (unplugin-swc), not Vitest's default esbuild — unlike vitest.config.ts's
 * unit suite (mocked DI, no real Nest container), this suite calls the real buildApp() (src/
 * main.ts), which boots an actual Nest DI container and generates the real Swagger document.
 * Both depend on `emitDecoratorMetadata` (design:type/design:paramtypes) being correct for every
 * constructor-injected class and every @ApiProperty()-decorated DTO field. esbuild's decorator-
 * metadata support is a syntax-level approximation, not the real type checker, and was found
 * (Prompt 05-B, running this suite for real for the first time) to silently emit `undefined` for
 * several such properties — surfacing as `SchemaObjectFactory`'s "circular dependency" error at
 * Swagger-doc-generation time, and as `TypeError: Cannot read properties of undefined (reading
 * 'getAllAndOverride')` at guard-execution time (this.reflector undefined — the same class of
 * broken DI as the `import type` bug fixed in Prompt 05-A, but from the transpiler this time, not
 * the source). SWC's decorator-metadata emission matches tsc's (it's what `@nestjs/cli --builder
 * swc` uses in production), so it doesn't have this gap.
 */
/**
 * Suites that only make sense under the `f19` destination profile (H-1 of the 2026-11-13 review). They are excluded from discovery under the baseline profile
 * — pg-verify, CI, a plain `pnpm test:integration` — for one of three different reasons:
 *  1. `rls-update-check` / `rls-select-delete-check` stop in `beforeAll` unless the migrator connection is literally the superuser `f19_admin` (they use
 *     `session_replication_role = replica` / `SET LOCAL ROLE`), and the baseline profile connects as `postgres`.
 *  2. `f5-identity-membership` is a characterization suite: its F5-4 scenario expects `POST /auth/register` to answer 404, but that route stays public until
 *     RP-1.P1 (retirement approved as design, implementation not authorized), and F5-1..F5-3 provision their tenants through `registerTenant`, which calls that
 *     same route (RP-1.P2). Under the baseline profile it would turn the mandatory pg-verify job red. Its expectations are NOT changed. F5 may be
 *     brought back into the baseline profile only after RP-1.P1/RP-1.P2 are implemented and verified, through an explicit review and edit of this configuration.
 *  3. `register-abuse-characterization` (B1-03) is a characterization of the CURRENT behaviour of the public `POST /auth/register` (20 registrations with
 *     distinct emails from one IP are all accepted, each creating a tenant). It stops holding when RP-1.P1 retires the route, so it is not part of the
 *     mandatory baseline. It stays in the `f19` profile, where it still runs while the route exists, and it must be removed or replaced in the same change
 *     that retires the route (U4), because after that change it would fail in the `f19` profile too.
 * They run under the `f19` profile only: through `test:integration:f19` (this config merged by vitest.integration.f19.config.ts, whole parallel phase) or
 * through their own dedicated configs `vitest.integration.f19.noreset.rls-update.config.ts` / `…rls-select-delete.config.ts` / `…noreset.config.ts` (F5 only).
 * The guards inside the suites are unchanged. Basename patterns: each name is unique in the repository, so nothing else can be excluded by them.
 */
const F19_ONLY_SUITES = [
  '**/rls-update-check.integration.test.ts',
  '**/rls-select-delete-check.integration.test.ts',
  '**/f5-identity-membership.integration.test.ts',
  '**/register-abuse-characterization.integration.test.ts',
];
const BASE_EXCLUDE = ['**/node_modules/**', '**/dist/**', '**/*.serial.integration.test.ts'];

/** Same variable and value as test/database/target-guard.ts (TEST_DB_PROFILE = 'f19'); read lazily, see `exclude` below. */
const isF19Profile = (): boolean => process.env['TEST_DB_PROFILE'] === 'f19';

export default defineConfig({
  plugins: [swc.vite()],
  test: {
    environment: 'node',
    include: ['test/**/*.integration.test.ts'],
    // Files that replay migration SQL over the WHOLE shared database (an INSERT … SELECT over every
    // user, DDL on hot tables) deadlock with the parallel files that register users / confirm orders
    // at the same time (seen as random 500s in unrelated tests). They are named
    // *.serial.integration.test.ts and run afterwards, one file at a time, by
    // vitest.integration.serial.config.ts (`pnpm test:integration:serial`).
    // A getter on purpose: every `vitest.integration.f19*.config.ts` calls `forceF19Profile()` AFTER importing this module (ES imports are hoisted), so the
    // profile must be read when vitest resolves the config, not when this module loads. `mergeConfig(base, {})` (f19.config.ts) keeps this very `test` object, and
    // the dedicated no-reset configs spread `...base.test` after forcing the profile — both therefore see `f19` and keep the F19-only suites. Run under the baseline
    // profile (variable unset), the F19-only suites are excluded: asking for one of them explicitly then ends with "No test files found" (exit 1), never a skip.
    get exclude(): string[] {
      return [...BASE_EXCLUDE, ...(isF19Profile() ? [] : F19_ONLY_SUITES)];
    },
    root: './',
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // The database is reset/migrated exactly once, here, before any test file runs — see
    // global-setup.ts for why per-file reset was a real (not just wasteful) bug.
    globalSetup: ['test/database/global-setup.ts'],
    // FASE 19: the destination check, repeated inside every worker (test/database/setup-guard.ts).
    setupFiles: ['test/database/setup-guard.ts'],
    // All test files now run against the same already-migrated database — no schema-level
    // mutation happens per file, only tenant-scoped row inserts each file creates and scopes to
    // its own generated ids, so parallel files no longer contend on the same DDL/role state.
    fileParallelism: true,
  },
});
