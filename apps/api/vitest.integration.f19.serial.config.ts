import { mergeConfig } from 'vitest/config';
import { forceF19Profile } from './test/database/target-guard';
import base from './vitest.integration.serial.config';

/** The serial phase of PG-VERIFY-FULL-RUN — see vitest.integration.f19.config.ts. Run with `pnpm test:integration:f19:serial`. */
forceF19Profile();

export default mergeConfig(base, {});
