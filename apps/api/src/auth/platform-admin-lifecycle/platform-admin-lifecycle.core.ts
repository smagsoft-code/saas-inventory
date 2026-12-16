import { generateId } from '@saas-inventory/shared';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT, PgTransaction } from 'drizzle-orm/pg-core';
import type { ExtractTablesWithRelations } from 'drizzle-orm';
import type { PlatformDatabase } from '../../database/platform-client';
// Direct numbered-file imports, not the schema barrel: this module is also loaded by the operator scripts under database/seeds
// (ESM, run with tsx) — see demo-tenant.ts / platform-admin.ts for why they cannot go through schema/index.ts.
import { platformAdmins } from '../../database/schema/01-platform';
import { auditLog } from '../../database/schema/02-core';
import { platformAdminRefreshTokens } from '../../database/schema/13-administration';
import { platformSupportSessions, tenantAdminInvitations } from '../../database/schema/15-platform-support';

/**
 * FASE 19 B1b (ADR-0032 addendum 2026-12-15) — the transactional core of the platform-admin lifecycle: disable, re-enable and password change.
 *
 * Framework-free ON PURPOSE (no Nest decorators, no repositories): the operator scripts in `database/seeds` import it directly and run it on their own
 * `app_platform` connection, and the Nest `PlatformAdminLifecycleService` wraps the very same functions. There is no HTTP endpoint (owner decision).
 *
 * Guarantees, all inside ONE `app_platform` transaction per operation:
 *  - The admin row is locked `FOR UPDATE` (together with every ACTIVE admin row, in id order, so "the last active admin" is race-free). Refresh, login and support
 *    `start` take `FOR SHARE` on the same row, so they either finish before the lock is granted (and their rows are revoked below) or wait and then see the new state.
 *  - The credentials epoch (`platform_admins.credentials_valid_since`) is bumped in the same statement that changes the status or the password. A credential issued
 *    under an older epoch is never valid again, whatever the status is later.
 *  - Effects are idempotent and preserve chronology: only rows still live are touched (`revoked_at IS NULL`, `status = 'active'`), never re-stamped.
 *  - Any failure rolls the whole operation back (status, epoch, revocations, audit rows).
 */

// Structural on purpose (any schema generic): the Nest side runs on a schema-typed `PlatformDatabase`, the operator scripts on a plain `drizzle(client)`. Both are
// PostgreSQL drivers over the same `app_platform` role; everything here only uses the table objects it imports.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySchema = Record<string, any>;
export type PlatformTransaction = PgTransaction<PgQueryResultHKT, AnySchema, ExtractTablesWithRelations<AnySchema>>;
export type PlatformExecutor = PgDatabase<PgQueryResultHKT, AnySchema>;

export type PlatformAdminLifecycleErrorCode = 'not_found' | 'self_disable' | 'last_active_admin';

export class PlatformAdminLifecycleError extends Error {
  constructor(
    readonly code: PlatformAdminLifecycleErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'PlatformAdminLifecycleError';
  }
}

/** `credentials_valid_since` as the integer carried in the access-token claim `cv` (ms since the Unix epoch). The column has millisecond precision by construction. */
export function credentialsVersionOf(epoch: Date): number {
  return epoch.getTime();
}

/** The epoch a credential was issued under still IS the admin's current epoch. A NULL / missing / different value is never valid. */
export function epochMatches(issuedUnder: Date | null | undefined, current: Date): boolean {
  return issuedUnder instanceof Date && current instanceof Date && issuedUnder.getTime() === current.getTime();
}

/**
 * The new epoch: the database clock truncated to the millisecond, and never less than the previous value + 1 ms, so two bumps can never share a value
 * (the `cv` claim and the stored epochs are compared by equality at millisecond precision — see the addendum for why `iat` ordering is not used).
 */
const BUMPED_EPOCH = sql`GREATEST(date_trunc('milliseconds', clock_timestamp()), ${platformAdmins.credentialsValidSince} + interval '1 millisecond')`;

export interface LockedPlatformAdmin {
  id: string;
  status: string;
  credentialsValidSince: Date;
}

/** `SELECT … FOR SHARE`: login, refresh and support `start` hold it while they check the status and insert their rows, so a disable cannot interleave. */
export async function lockAdminForShare(x: PlatformExecutor, adminId: string): Promise<typeof platformAdmins.$inferSelect | undefined> {
  const [row] = await x.select().from(platformAdmins).where(eq(platformAdmins.id, adminId)).for('share');
  return row;
}

async function lockAdminForUpdate(x: PlatformExecutor, adminId: string): Promise<LockedPlatformAdmin | undefined> {
  const [row] = await x
    .select({ id: platformAdmins.id, status: platformAdmins.status, credentialsValidSince: platformAdmins.credentialsValidSince })
    .from(platformAdmins)
    .where(eq(platformAdmins.id, adminId))
    .for('update');
  return row;
}

/** Every ACTIVE admin, locked in a fixed (id) order: serializes concurrent disables so two of them cannot each see "another active admin" and leave none. */
async function lockActiveAdmins(x: PlatformExecutor): Promise<string[]> {
  const rows = await x.select({ id: platformAdmins.id }).from(platformAdmins).where(eq(platformAdmins.status, 'active')).orderBy(asc(platformAdmins.id)).for('update');
  return rows.map((row) => row.id);
}

export async function revokeAllRefreshTokensForAdmin(x: PlatformExecutor, adminId: string): Promise<number> {
  const rows = await x
    .update(platformAdminRefreshTokens)
    .set({ revokedAt: sql`now()` })
    .where(and(eq(platformAdminRefreshTokens.platformAdminId, adminId), isNull(platformAdminRefreshTokens.revokedAt)))
    .returning({ id: platformAdminRefreshTokens.id });
  return rows.length;
}

export async function endActiveSupportSessionsForAdmin(x: PlatformExecutor, adminId: string): Promise<Array<{ id: string; tenantId: string; mode: string }>> {
  return x
    .update(platformSupportSessions)
    .set({ status: 'ended', endedAt: sql`now()` })
    .where(and(eq(platformSupportSessions.platformAdminId, adminId), eq(platformSupportSessions.status, 'active')))
    .returning({ id: platformSupportSessions.id, tenantId: platformSupportSessions.tenantId, mode: platformSupportSessions.mode });
}

/** Only invitations still redeemable (`pending` / `sent`); `accepted`, `expired` and `revoked` are history and are never touched. */
export async function revokePendingInvitationsIssuedBy(x: PlatformExecutor, adminId: string): Promise<number> {
  const rows = await x
    .update(tenantAdminInvitations)
    .set({ status: 'revoked', revokedAt: sql`now()` })
    .where(and(eq(tenantAdminInvitations.createdBy, adminId), inArray(tenantAdminInvitations.status, ['pending', 'sent'])))
    .returning({ id: tenantAdminInvitations.id });
  return rows.length;
}

export interface SystemAuditInput {
  tenantId?: string | undefined;
  actionCode: string;
  entityType: string;
  entityId: string;
  beforeState?: Record<string, unknown> | undefined;
  afterState?: Record<string, unknown> | undefined;
}

/** Written INSIDE the operation's transaction (atomic with the change). `actor_type = 'system'`, `actor_id = NULL`: an operator script has no authenticated identity. */
export async function writeSystemAudit(x: PlatformExecutor, entry: SystemAuditInput): Promise<void> {
  await x.insert(auditLog).values({
    id: generateId(),
    tenantId: entry.tenantId ?? null,
    actorType: 'system',
    actorId: null,
    actionCode: entry.actionCode,
    entityType: entry.entityType,
    entityId: entry.entityId,
    beforeState: entry.beforeState ?? null,
    afterState: entry.afterState ?? null,
  });
}

export interface LifecycleEffects {
  revokedRefreshTokens: number;
  endedSupportSessions: number;
  revokedInvitations: number;
}

/**
 * The closures every lifecycle operation applies in its own transaction: refresh tokens, active support sessions AND the pending invitations the admin issued
 * (owner decision 2026-12-16: a password change revokes them exactly like a disable; accepted invitations are history and are never touched). The revocation
 * takes the same invitation row locks an accept needs, after the admin row lock, so it serialises with accept (A1) and issuance (A2) in the same lock order.
 */
async function applyCredentialEffects(tx: PlatformTransaction, adminId: string, reason: string): Promise<LifecycleEffects> {
  const revokedRefreshTokens = await revokeAllRefreshTokensForAdmin(tx, adminId);
  const ended = await endActiveSupportSessionsForAdmin(tx, adminId);
  for (const session of ended) {
    await writeSystemAudit(tx, {
      tenantId: session.tenantId,
      actionCode: 'support_session.ended',
      entityType: 'support_session',
      entityId: session.id,
      beforeState: { status: 'active', mode: session.mode },
      afterState: { status: 'ended', reason },
    });
  }
  const revokedInvitations = await revokePendingInvitationsIssuedBy(tx, adminId);
  return { revokedRefreshTokens, endedSupportSessions: ended.length, revokedInvitations };
}

export interface LifecycleResult extends LifecycleEffects {
  adminId: string;
  /** False when the call changed nothing observable (already in the requested state and no live credential left to close). */
  changed: boolean;
}

export interface DisableOptions {
  adminId: string;
  /** A platform admin the operator DECLARES to be (not an authenticated identity): used only to refuse a self-disable. */
  declaredOperatorAdminId?: string | undefined;
}

export async function disablePlatformAdminInTx(tx: PlatformTransaction, options: DisableOptions): Promise<LifecycleResult> {
  const activeIds = await lockActiveAdmins(tx);
  const target = await lockAdminForUpdate(tx, options.adminId);
  if (!target) {
    throw new PlatformAdminLifecycleError('not_found', 'Platform admin not found.');
  }
  if (options.declaredOperatorAdminId !== undefined && options.declaredOperatorAdminId.toLowerCase() === target.id.toLowerCase()) {
    throw new PlatformAdminLifecycleError('self_disable', 'A platform admin cannot disable itself.');
  }

  const wasActive = target.status === 'active';
  if (wasActive) {
    if (activeIds.filter((id) => id !== target.id).length === 0) {
      throw new PlatformAdminLifecycleError('last_active_admin', 'The last active platform admin cannot be disabled.');
    }
    await tx.update(platformAdmins).set({ status: 'disabled', credentialsValidSince: BUMPED_EPOCH }).where(eq(platformAdmins.id, target.id));
  }

  // Always (idempotent): closes whatever is still live, e.g. after an out-of-band status change. Zero rows when there is nothing left.
  const effects = await applyCredentialEffects(tx, target.id, 'admin_disabled');
  const changed = wasActive || effects.revokedRefreshTokens + effects.endedSupportSessions + effects.revokedInvitations > 0;
  if (changed) {
    await writeSystemAudit(tx, {
      actionCode: 'platform_admin.disabled',
      entityType: 'platform_admin',
      entityId: target.id,
      beforeState: { status: target.status },
      afterState: { status: 'disabled', reason: 'admin_disabled', ...effects, ...(options.declaredOperatorAdminId ? { declaredOperatorAdminId: options.declaredOperatorAdminId } : {}) },
    });
  }
  return { adminId: target.id, changed, ...effects };
}

export interface EnableOptions {
  adminId: string;
}

/** Re-enabling NEVER restores anything: it bumps the epoch, re-asserts the closure of every credential and requires a brand-new login. */
export async function enablePlatformAdminInTx(tx: PlatformTransaction, options: EnableOptions): Promise<LifecycleResult> {
  await lockActiveAdmins(tx); // same lock order as `disable`
  const target = await lockAdminForUpdate(tx, options.adminId);
  if (!target) {
    throw new PlatformAdminLifecycleError('not_found', 'Platform admin not found.');
  }
  if (target.status === 'active') {
    // Idempotent no-op: an enable of an already-active admin must not log it out.
    return { adminId: target.id, changed: false, revokedRefreshTokens: 0, endedSupportSessions: 0, revokedInvitations: 0 };
  }

  await tx.update(platformAdmins).set({ status: 'active', credentialsValidSince: BUMPED_EPOCH }).where(eq(platformAdmins.id, target.id));
  const effects = await applyCredentialEffects(tx, target.id, 'admin_enabled');
  await writeSystemAudit(tx, {
    actionCode: 'platform_admin.enabled',
    entityType: 'platform_admin',
    entityId: target.id,
    beforeState: { status: target.status },
    afterState: { status: 'active', reason: 'admin_enabled', ...effects, newLoginRequired: true },
  });
  return { adminId: target.id, changed: true, ...effects };
}

export interface ChangePasswordOptions {
  adminId: string;
  /** An already-computed Argon2id hash — the plain password never reaches this module and is never logged. */
  passwordHash: string;
  fullName?: string | undefined;
}

export async function changePlatformAdminPasswordInTx(tx: PlatformTransaction, options: ChangePasswordOptions): Promise<LifecycleResult> {
  const target = await lockAdminForUpdate(tx, options.adminId);
  if (!target) {
    throw new PlatformAdminLifecycleError('not_found', 'Platform admin not found.');
  }
  await tx
    .update(platformAdmins)
    .set({ passwordHash: options.passwordHash, ...(options.fullName !== undefined ? { fullName: options.fullName } : {}), credentialsValidSince: BUMPED_EPOCH })
    .where(eq(platformAdmins.id, target.id));
  const effects = await applyCredentialEffects(tx, target.id, 'password_changed');
  await writeSystemAudit(tx, {
    actionCode: 'platform_admin.password_changed',
    entityType: 'platform_admin',
    entityId: target.id,
    afterState: { status: target.status, reason: 'password_changed', ...effects },
  });
  return { adminId: target.id, changed: true, ...effects };
}

export const disablePlatformAdmin = (db: PlatformDatabase, options: DisableOptions): Promise<LifecycleResult> =>
  db.transaction((tx) => disablePlatformAdminInTx(tx, options));
export const enablePlatformAdmin = (db: PlatformDatabase, options: EnableOptions): Promise<LifecycleResult> =>
  db.transaction((tx) => enablePlatformAdminInTx(tx, options));
export const changePlatformAdminPassword = (db: PlatformDatabase, options: ChangePasswordOptions): Promise<LifecycleResult> =>
  db.transaction((tx) => changePlatformAdminPasswordInTx(tx, options));
