/**
 * Platform-admin (SuperAdmin) bootstrap — ADR-0032. `platform_admins` has no self-service
 * registration endpoint by design (multi-tenancy.md's "narrow, explicit" SuperAdmin posture — a
 * public endpoint that could mint a SuperAdmin account would itself be the P0 privilege-escalation
 * risk threat-model.md names). This is the out-of-band provisioning path instead: an explicit,
 * opt-in script an operator runs once per environment, never wired into `db:seed`'s default run
 * (unlike the demo tenant, a platform admin is not demo data and must never be created as a side
 * effect of routine seeding).
 *
 * Idempotent — re-running with the same PLATFORM_ADMIN_EMAIL changes the existing row's password/name
 * rather than erroring on the unique constraint, so rotating a lost credential is the same command as the
 * initial bootstrap. FASE 19 B1b (ADR-0032 addendum 2026-12-15): a password change is NEVER silent — in one
 * transaction it bumps the credentials epoch, revokes every live refresh token, ends every active support
 * session and writes an audit row (actor 'system'), so a stolen session does not survive the rotation.
 * It also NEVER re-enables a `disabled` admin by itself: that needs the explicit, deliberate
 * PLATFORM_ADMIN_REENABLE=true (and, like any enable, still requires a brand-new login). To disable or
 * re-enable WITHOUT touching the password use `platform-admin-lifecycle.ts`.
 *
 * Usage:
 *   PLATFORM_ADMIN_EMAIL=root@example.com PLATFORM_ADMIN_PASSWORD=... \
 *     APP_PLATFORM_DATABASE_URL=... pnpm --filter @saas-inventory/database seed:platform-admin
 *   (add PLATFORM_ADMIN_REENABLE=true to deliberately re-enable an admin that is disabled)
 */
import * as argon2 from 'argon2';
import { getOptionalEnvVar, getRequiredEnvVar } from '@saas-inventory/config';
import { generateId } from '@saas-inventory/shared';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
// Direct file import, not the schema barrel — see demo-tenant.ts's header comment for why an ESM
// consumer across the apps/api (CommonJS) package boundary must import numbered schema files
// directly rather than through schema/index.ts's `export *` chain.
import { assertDestructiveResetAllowed } from '../../apps/api/src/database/f19-reset-veto';
import { changePlatformAdminPasswordInTx, enablePlatformAdminInTx } from '../../apps/api/src/auth/platform-admin-lifecycle/platform-admin-lifecycle.core';
import { platformAdmins } from '../../apps/api/src/database/schema/01-platform';

async function seedPlatformAdmin(): Promise<void> {
  // F19-RESET-GUARD (U4): this seed INSERTs a SuperAdmin or, when the email already exists, overwrites its password hash and reactivates
  // it, so it must never run against the isolated FASE 19 server. The veto reads the environment only and runs BEFORE any configuration
  // lookup, the Argon2 hash and the connection. It refuses an environment that NAMES the F19 port (or the `f19` profile); it does not see
  // tunnels, PG* variables or the identity of a live connection.
  assertDestructiveResetAllowed(process.env);

  const email = getRequiredEnvVar('PLATFORM_ADMIN_EMAIL').trim().toLowerCase();
  const password = getRequiredEnvVar('PLATFORM_ADMIN_PASSWORD');
  const fullName = getOptionalEnvVar('PLATFORM_ADMIN_FULL_NAME', 'Platform Administrator');

  if (password.length < 12) {
    throw new Error('PLATFORM_ADMIN_PASSWORD must be at least 12 characters — refusing to seed a weak SuperAdmin credential.');
  }

  const passwordHash = await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: Number(getOptionalEnvVar('ARGON2_MEMORY_COST_KIB', '19456')),
    timeCost: Number(getOptionalEnvVar('ARGON2_TIME_COST', '2')),
    parallelism: Number(getOptionalEnvVar('ARGON2_PARALLELISM', '1')),
  });

  // app_platform (not app_migrator) — this is an ordinary application-data write to a table
  // app_platform already owns operationally, not a schema/DDL operation. Mirrors
  // TenantsPlatformRepository's own connection choice for the equivalent `tenants` writes.
  const client = postgres(getRequiredEnvVar('APP_PLATFORM_DATABASE_URL'), { max: 1 });
  try {
    const db = drizzle(client);
    const [existing] = await db.select({ id: platformAdmins.id, status: platformAdmins.status }).from(platformAdmins).where(eq(platformAdmins.email, email));

    if (existing) {
      const reenable = getOptionalEnvVar('PLATFORM_ADMIN_REENABLE', '') === 'true';
      if (existing.status !== 'active' && !reenable) {
        // B1b: the script used to reactivate silently. Nothing is changed (no password, no status, no revocation).
        throw new Error(`Platform admin "${email}" is ${existing.status}: refusing to change it. Set PLATFORM_ADMIN_REENABLE=true to re-enable it deliberately.`);
      }
      // One transaction: (optional) enable + password change + epoch bump + revocations + audit. Any failure rolls everything back.
      const outcome = await db.transaction(async (tx) => {
        const enabled = existing.status !== 'active' ? await enablePlatformAdminInTx(tx, { adminId: existing.id }) : undefined;
        const changed = await changePlatformAdminPasswordInTx(tx, { adminId: existing.id, passwordHash, fullName });
        return { enabled, changed };
      });
      console.log(
        `Platform admin "${email}" already existed — password/name updated${outcome.enabled?.changed ? ', re-enabled' : ''}; ` +
          `closed ${outcome.changed.revokedRefreshTokens} refresh token(s) and ${outcome.changed.endedSupportSessions} support session(s). A new login is required.`,
      );
      return;
    }

    await db.insert(platformAdmins).values({ id: generateId(), email, passwordHash, fullName });
    console.log(`Platform admin "${email}" created.`);
  } finally {
    await client.end();
  }
}

seedPlatformAdmin().catch((error: unknown) => {
  console.error('Seeding platform admin failed:', error);
  process.exitCode = 1;
});
