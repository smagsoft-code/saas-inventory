// SECOND group of the harness (iteration 2): the two suites that the baseline config excludes (rls-update-check, rls-select-delete-check), UNMODIFIED, run on the
// disposable clone with the migrator login literally named `f19_admin` (a superuser created by harness.mjs in its OWN cluster only for this group, because those
// suites stop unless the migrator connection is that superuser). No F19 profile, no port 55460. Same global-setup (validates, never resets).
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
      'test/database/rls-update-check.integration.test.ts',
      'test/database/rls-select-delete-check.integration.test.ts',
    ],
    testTimeout: 60_000,
    hookTimeout: 200_000,
    globalSetup: [path.join(here, 'global-setup.mjs')],
    fileParallelism: false,
  },
};
