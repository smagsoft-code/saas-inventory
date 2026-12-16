/**
 * Platform-admin lifecycle — operator script (FASE 19 B1b, ADR-0032 addendum 2026-12-15). Disables or re-enables a platform admin; there is NO HTTP endpoint for
 * this (owner decision) and no self-service. The authorization of the operator is the possession of the `APP_PLATFORM_DATABASE_URL` credential; there is no
 * authenticated operator identity, so the audit rows carry `actor_type = 'system'`.
 *
 *   disable: status -> disabled, credentials epoch bumped, every live refresh token revoked, every active support session ended (write mode included),
 *            every pending/sent invitation issued by the admin revoked, audit written — ONE transaction. Refused for the last active admin and for a self-disable.
 *   enable:  status -> active, credentials epoch bumped, the same closure re-asserted, audit written — ONE transaction. NOTHING from before is restored: the admin
 *            needs a brand-new login. An enable of an admin that is already active is a no-op (it must not log it out).
 *   Both are idempotent and never re-stamp a `revoked_at` that is already set.
 *
 * Usage (never prints secrets or tokens):
 *   PLATFORM_ADMIN_EMAIL=who@example.com PLATFORM_ADMIN_OPERATOR_EMAIL=operator@example.com \
 *     APP_PLATFORM_DATABASE_URL=... pnpm --filter @saas-inventory/database platform-admin:lifecycle -- disable|enable
 *
 * PLATFORM_ADMIN_OPERATOR_EMAIL is REQUIRED for disable (optional for enable) and only a DECLARATION ("I am this platform admin"): when it names the same admin as the target, a disable is refused
 * (no self-disable). It is not an authentication and is never used as the audit actor.
 */
import { getRequiredEnvVar, getOptionalEnvVar } from '@saas-inventory/config';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { assertDestructiveResetAllowed } from '../../apps/api/src/database/f19-reset-veto';
import {
  disablePlatformAdminInTx,
  enablePlatformAdminInTx,
  PlatformAdminLifecycleError,
} from '../../apps/api/src/auth/platform-admin-lifecycle/platform-admin-lifecycle.core';
import { platformAdmins } from '../../apps/api/src/database/schema/01-platform';

async function runLifecycle(action: string | undefined): Promise<void> {
  // Same veto as seed:platform-admin: this writes SuperAdmin state, so it must never run against the isolated FASE 19 server.
  assertDestructiveResetAllowed(process.env);

  if (action !== 'disable' && action !== 'enable') {
    throw new Error('Usage: platform-admin:lifecycle -- disable|enable');
  }
  const email = getRequiredEnvVar('PLATFORM_ADMIN_EMAIL').trim().toLowerCase();
  const operatorEmail = getOptionalEnvVar('PLATFORM_ADMIN_OPERATOR_EMAIL', '').trim().toLowerCase();

  const client = postgres(getRequiredEnvVar('APP_PLATFORM_DATABASE_URL'), { max: 1 });
  try {
    const db = drizzle(client);
    const [target] = await db.select({ id: platformAdmins.id }).from(platformAdmins).where(eq(platformAdmins.email, email));
    if (!target) {
      throw new PlatformAdminLifecycleError('not_found', `Platform admin "${email}" not found.`);
    }
    let declaredOperatorAdminId: string | undefined;
    if (action === 'disable' && operatorEmail === '') {
      // The refusal of a self-disable needs an identity and a script has none: the operator must DECLARE who they are, so the control cannot be skipped by omission.
      throw new Error('PLATFORM_ADMIN_OPERATOR_EMAIL is required for disable (the platform admin you are acting as; used only to refuse a self-disable).');
    }
    if (operatorEmail !== '') {
      const [operator] = await db.select({ id: platformAdmins.id }).from(platformAdmins).where(eq(platformAdmins.email, operatorEmail));
      if (!operator) {
        // A declared identity that matches nobody must not silently switch the self-disable refusal off (a typo would do exactly that).
        throw new PlatformAdminLifecycleError('not_found', 'PLATFORM_ADMIN_OPERATOR_EMAIL does not match any platform admin; refusing to continue without the self-disable check.');
      }
      declaredOperatorAdminId = operator.id;
    }

    const result = await db.transaction((tx) =>
      action === 'disable' ? disablePlatformAdminInTx(tx, { adminId: target.id, declaredOperatorAdminId }) : enablePlatformAdminInTx(tx, { adminId: target.id }),
    );
    console.log(
      `Platform admin "${email}" ${action}d: ${result.changed ? 'changed' : 'nothing to change'}; ` +
        `refresh tokens closed ${result.revokedRefreshTokens}, support sessions ended ${result.endedSupportSessions}, invitations revoked ${result.revokedInvitations}.` +
        (action === 'enable' && result.changed ? ' A new login is required.' : ''),
    );
  } finally {
    await client.end();
  }
}

runLifecycle(process.argv.slice(2).find((arg) => arg !== '--')).catch((error: unknown) => {
  console.error('Platform admin lifecycle failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
