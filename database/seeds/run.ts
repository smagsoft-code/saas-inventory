/**
 * Seed entrypoint — run after migrations, per database/seeds/README.md. Only the demo tenant is
 * seeded here; `permissions`/`measurement_units` are migration-managed data (see migrations
 * 0001/0003), not seeds — database.md#seed-and-demo-tenant.
 */
import { closeTenantClient } from '../../apps/api/src/database/tenant-context';
import { seedDemoTenant } from './demo-tenant';

// withTenantTransaction() (called by seedDemoTenant) lazily opens a pooled connection via
// apps/api's client.ts singleton and never closes it on its own — postgres.js keeps idle
// connections open by default, so without this explicit close the process never exits on its
// own once the seed finishes, even on success. Discovered by running this for real against a
// live PostgreSQL instance (PROMPT 03-A): the script printed "Demo tenant ready" and then hung
// indefinitely instead of returning control to its caller. The close goes through tenant-context.ts
// so that it reaches the same instance of client.ts the seed used (see closeTenantClient()).
seedDemoTenant()
  .catch((error: unknown) => {
    console.error('Seeding failed:', error);
    process.exitCode = 1;
  })
  .finally(() => {
    // Diagnostic (MIG-CI-PGVERIFY-HANG, set by tools/pg-verify only): in CI this process stayed alive after printing its last line.
    // The timer is unref'd, so it fires only if something else is still keeping the process alive; the first line proves whether
    // closeTenantClient() was reached and the "returned" line whether it came back.
    if (process.env['SEED_DEBUG_ACTIVE_RESOURCES'] === '1') {
      console.error('[debug] seed: closing the app_tenant client');
      setTimeout(() => console.error('[debug] seed: still alive 15 s later; active resources:', process.getActiveResourcesInfo()), 15_000).unref();
      return closeTenantClient().then(() => console.error('[debug] seed: closeTenantClient() returned'));
    }
    return closeTenantClient();
  });
