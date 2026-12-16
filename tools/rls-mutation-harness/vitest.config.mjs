// Vitest configuration OWNED BY THE RLS MUTATION HARNESS (B6-C4). A plain object (no imports) so it resolves without installing anything.
// It runs the EXISTING baseline-profile RLS suites, unmodified, against a database that the harness prepared and mutated: no globalSetup reset
// (the project's global-setup.ts DROPs the schema and would erase the mutation) — see global-setup.mjs. The suites still call the project's own
// destination guard (test/database/target-guard.ts, baseline profile) on every connection; this file only omits the worker `setupFiles` registration.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export default {
  test: {
    environment: 'node',
    root: path.resolve(here, '../../apps/api'),
    include: [
      'test/database/rls-sweep.integration.test.ts',
      'test/database/multi-tenancy-rls.integration.test.ts',
      'test/database/rls-own-row-direct.integration.test.ts',
      'test/database/rls-insert-check.integration.test.ts',
      'test/database/rls-ownership-catalog.integration.test.ts',
    ],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    globalSetup: [path.join(here, 'global-setup.mjs')],
    fileParallelism: false,
  },
};
