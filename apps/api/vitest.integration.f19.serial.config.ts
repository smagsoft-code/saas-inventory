import { mergeConfig } from 'vitest/config';
import { forceF19Profile } from './test/database/target-guard';
import base from './vitest.integration.serial.config';

/**
 * The serial phase of PG-VERIFY-FULL-RUN — see vitest.integration.f19.config.ts.
 * HISTORICAL — like that configuration, this one currently FAILS CLOSED (the destructive global setup refuses the `f19` profile before any connection) and `pnpm test:integration:f19:serial`
 * is NOT an operational way to run anything against F19. For a non-destructive run use one of the `vitest.integration.f19.noreset*.config.ts` files.
 */
forceF19Profile();

export default mergeConfig(base, {});
