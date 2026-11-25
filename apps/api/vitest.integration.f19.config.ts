import { mergeConfig } from 'vitest/config';
import { forceF19Profile } from './test/database/target-guard';
import base from './vitest.integration.config';

/**
 * PG-VERIFY-FULL-RUN (FASE 19) — the parallel integration phase, bound to the isolated F19 server. Identical to
 * vitest.integration.config.ts except that the `f19` destination profile is forced while the config loads (before the global
 * setup and before any worker): all six TEST_* URLs must then name 127.0.0.1:55460 / saas_inventory_f19_test with their own role
 * (test/database/target-guard.ts).
 * HISTORICAL — this configuration currently FAILS CLOSED and is NOT an operational way to run anything against F19: it uses the destructive global setup
 * (test/database/global-setup.ts), whose first statement (`assertDestructiveResetAllowed`) refuses the `f19` profile before any connection is opened. Do not present
 * `pnpm test:integration:f19` as a way to run the suite. For a non-destructive run use one of the `vitest.integration.f19.noreset*.config.ts` files, and never run the
 * F19 database through the plain scripts.
 */
forceF19Profile();

export default mergeConfig(base, {});
