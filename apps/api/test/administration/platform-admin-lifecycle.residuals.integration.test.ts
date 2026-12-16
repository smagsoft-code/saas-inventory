import { backendsBlockedBy, buildHarness, cookieValue, hashPassword, holdTransaction, waitFor, type Harness, type HeldTransaction, type Session } from './platform-admin-lifecycle.harness';
import { generateId } from '@saas-inventory/shared';
import { eq } from 'drizzle-orm';
import { Logger } from '@nestjs/common';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  changePlatformAdminPassword,
  changePlatformAdminPasswordInTx,
  disablePlatformAdmin,
  disablePlatformAdminInTx,
  enablePlatformAdmin,
  enablePlatformAdminInTx,
} from '../../src/auth/platform-admin-lifecycle/platform-admin-lifecycle.core';
import { TenantAdminInvitationsRepository } from '../../src/auth/repositories/tenant-admin-invitations.repository';
import * as schema from '../../src/database/schema';
import { appPlatformIntegrationTestsEnabled, getMigratorDb } from '../database/helpers';

/**
 * FASE 19 B1b residuals A1, A2 and D (ADR-0032 addendum, second part; ADR-0036 acceptance).
 *
 * A1: accepting an invitation must be atomic with its revocation by a disable.
 * A2: creating / re-sending an invitation must be serialised with a disable of the issuing admin (FOR SHARE + status/epoch re-check).
 * D : replaying a refresh token revoked under an OLDER credentials epoch is a plain 401 and must not close the sessions of the current epoch;
 *     replaying a token rotated within the CURRENT epoch keeps closing every live refresh token.
 *
 * The race tests use REAL PostgreSQL locks: a real open transaction (the disable) holds the row locks, the HTTP request is started, the test OBSERVES it
 * queued in pg_stat_activity (pg_blocking_pids) and only then releases the holder. They prove exactly those interleavings, not every possible one.
 */
describe.skipIf(!appPlatformIntegrationTestsEnabled)('platform admin lifecycle — residuals A1, A2, D (integration, ADR-0032 addendum B1b)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await buildHarness();
  }, 60_000);
  afterAll(async () => {
    if (h) await h.close();
  });
  // Every lock holder is released and awaited even when an assertion or a wait fails, so one failing test can never leave a FOR UPDATE open and hang the next ones.
  const holders: HeldTransaction[] = [];
  afterEach(async () => {
    vi.restoreAllMocks();
    for (const held of holders.splice(0)) {
      held.release();
      await held.done.catch(() => undefined);
    }
  });

  const NEW_PASSWORD = 'a-brand-new-tenant-admin-password';

  const seedWithPeer = async (): Promise<Session> => {
    await h.seedAdmin(); // another active admin, so the last-admin invariant never interferes
    return h.seedAndLogin();
  };

  const waitUntilBlocked = (pid: number, atLeast: number, what: string) =>
    waitFor(async () => (await backendsBlockedBy(pid)).length >= atLeast, `${atLeast} backend(s) blocked by the holder: ${what}`);

  async function createTenantWithInvitation(s: Session): Promise<{ tenantId: string; adminEmail: string; token: string; companyName: string }> {
    const adminEmail = `tenant-admin-${generateId()}@example.com`;
    const companyName = `Residuals Co ${generateId()}`;
    const created = await h.inject({
      method: 'POST',
      url: '/api/v1/platform/tenants',
      headers: h.writeHeaders(s),
      payload: { companyName, adminEmail, adminFullName: 'Tenant Admin' },
    });
    expect(created.statusCode, created.body).toBe(201);
    const body = JSON.parse(created.body) as { tenant: { id: string }; invitationUrl: string };
    return { tenantId: body.tenant.id, adminEmail, token: body.invitationUrl.split('/accept-invitation/')[1]!, companyName };
  }

  const accept = (token: string) => h.inject({ method: 'POST', url: '/api/v1/auth/accept-invitation', payload: { token, password: NEW_PASSWORD } });

  async function readIdentity(email: string) {
    const { client, db } = getMigratorDb();
    try {
      return (await db.select().from(schema.identities).where(eq(schema.identities.email, email)))[0];
    } finally {
      await client.end();
    }
  }

  async function invitationsOf(adminId: string) {
    const { client, db } = getMigratorDb();
    try {
      return await db.select().from(schema.tenantAdminInvitations).where(eq(schema.tenantAdminInvitations.createdBy, adminId));
    } finally {
      await client.end();
    }
  }

  async function tenantsNamed(name: string) {
    const { client, db } = getMigratorDb();
    try {
      return await db.select().from(schema.tenants).where(eq(schema.tenants.name, name));
    } finally {
      await client.end();
    }
  }

  async function refreshRows(adminId: string) {
    const { client, db } = getMigratorDb();
    try {
      return await db.select().from(schema.platformAdminRefreshTokens).where(eq(schema.platformAdminRefreshTokens.platformAdminId, adminId));
    } finally {
      await client.end();
    }
  }

  const hold = async (work: Parameters<typeof holdTransaction>[1]) => {
    const held = await holdTransaction(h, work);
    holders.push(held);
    return held;
  };
  const holdDisable = (adminId: string) => hold(async (tx) => void (await disablePlatformAdminInTx(tx as never, { adminId })));
  const holdPasswordChange = async (adminId: string) => {
    const passwordHash = await hashPassword('held-new-platform-admin-password');
    return hold(async (tx) => void (await changePlatformAdminPasswordInTx(tx as never, { adminId, passwordHash })));
  };
  const holdDisableThenEnable = (adminId: string) =>
    hold(async (tx) => {
      await disablePlatformAdminInTx(tx as never, { adminId });
      await enablePlatformAdminInTx(tx as never, { adminId });
    });

  describe('A1 — accepting an invitation vs the disable that revokes it', () => {
    it('the disable holds the invitation row; the accept queues behind it, then is refused: 401, identity still pending_credential, no tenant session', async () => {
      const s = await seedWithPeer();
      const inv = await createTenantWithInvitation(s);
      const held = await holdDisable(s.adminId);
      const pending = accept(inv.token);
      await waitUntilBlocked(held.pid, 1, 'accept -> CAS on the invitation row');
      held.release();
      await held.done;
      const response = await pending;
      expect(response.statusCode, response.body).toBe(401);
      expect(cookieValue(response, 'access_token')).toBeUndefined();
      expect((await readIdentity(inv.adminEmail))?.status).toBe('pending_credential');
      const invs = await invitationsOf(s.adminId);
      expect(invs).toHaveLength(1);
      expect(invs.every((i) => i.status === 'revoked')).toBe(true);
    });

    it('the opposite order: an acceptance that commits first is NOT turned into a revocation by the later disable', async () => {
      const s = await seedWithPeer();
      const inv = await createTenantWithInvitation(s);
      const accepted = await accept(inv.token);
      expect(accepted.statusCode, accepted.body).toBe(200);
      expect(cookieValue(accepted, 'access_token')).toBeTruthy();
      const result = await disablePlatformAdmin(h.pdb as never, { adminId: s.adminId });
      expect(result.revokedInvitations).toBe(0);
      const rows = await invitationsOf(s.adminId);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ status: 'accepted', revokedAt: null });
      expect((await readIdentity(inv.adminEmail))?.status).toBe('active');
    });

    it('atomicity: when the identity CAS matches nothing (identity became active through another path) the invitation acceptance is ROLLED BACK — 401 and the invitation is still live', async () => {
      const s = await seedWithPeer();
      const inv = await createTenantWithInvitation(s);
      const { client, db } = getMigratorDb();
      try {
        await db.update(schema.identities).set({ status: 'active', passwordHash: await hashPassword('another-existing-password') }).where(eq(schema.identities.email, inv.adminEmail));
      } finally {
        await client.end();
      }
      const response = await accept(inv.token);
      expect(response.statusCode, response.body).toBe(401);
      expect(cookieValue(response, 'access_token')).toBeUndefined();
      const invs = await invitationsOf(s.adminId);
      expect(invs).toHaveLength(1);
      expect(invs[0]).toMatchObject({ status: 'sent', acceptedAt: null }); // not burned
    });

    it('a revoked invitation is refused, a normal acceptance still works once, and a replay is refused', async () => {
      const s = await seedWithPeer();
      const revoked = await createTenantWithInvitation(s);
      await disablePlatformAdmin(h.pdb as never, { adminId: s.adminId });
      expect((await accept(revoked.token)).statusCode).toBe(401);
      expect((await readIdentity(revoked.adminEmail))?.status).toBe('pending_credential');

      const t = await seedWithPeer();
      const ok = await createTenantWithInvitation(t);
      expect((await accept(ok.token)).statusCode).toBe(200);
      expect((await accept(ok.token)).statusCode).toBe(401);
    });
  });

  describe('A2 — creating / re-sending an invitation vs the disable of the issuing admin', () => {
    it('createTenant queued behind a disable: refused with 403, no live invitation, the tenant is compensated (suspended), nothing is issued', async () => {
      const s = await seedWithPeer();
      const companyName = `Queued Create Co ${generateId()}`;
      const held = await holdDisable(s.adminId);
      const pending = h.inject({
        method: 'POST',
        url: '/api/v1/platform/tenants',
        headers: h.writeHeaders(s),
        payload: { companyName, adminEmail: `tenant-admin-${generateId()}@example.com`, adminFullName: 'Tenant Admin' },
      });
      await waitUntilBlocked(held.pid, 1, 'createTenant -> lockForShare on the issuing admin');
      held.release();
      await held.done;
      const response = await pending;
      expect(response.statusCode, response.body).toBe(403);
      expect(response.body).not.toContain('invitationUrl');
      expect(await invitationsOf(s.adminId)).toHaveLength(0);
      const tenants = await tenantsNamed(companyName);
      expect(tenants).toHaveLength(1); // not vacuous: the tenant WAS provisioned and then compensated
      expect(tenants.every((t) => t.status === 'suspended')).toBe(true); // the existing compensation, no residue left usable
    });

    it('resend queued behind a disable: refused with 403 and the admin ends with NO live invitation', async () => {
      const s = await seedWithPeer();
      const inv = await createTenantWithInvitation(s);
      const held = await holdDisable(s.adminId);
      const pending = h.inject({ method: 'POST', url: `/api/v1/platform/tenants/${inv.tenantId}/admin-invitation/resend`, headers: h.writeHeaders(s) });
      await waitUntilBlocked(held.pid, 1, 'resend -> lockForShare on the issuing admin');
      held.release();
      await held.done;
      const response = await pending;
      expect(response.statusCode, response.body).toBe(403);
      expect(response.body).not.toContain('accept-invitation');
      const rows = await invitationsOf(s.adminId);
      expect(rows.filter((i) => i.status === 'pending' || i.status === 'sent')).toHaveLength(0);
    });

    it('create and resend queued across disable+enable: the admin is ACTIVE again but its token epoch is old -> 403, no live invitation', async () => {
      const s = await seedWithPeer();
      const inv = await createTenantWithInvitation(s);
      const held = await holdDisableThenEnable(s.adminId);
      const createPending = h.inject({
        method: 'POST',
        url: '/api/v1/platform/tenants',
        headers: h.writeHeaders(s),
        payload: { companyName: `Epoch Create Co ${generateId()}`, adminEmail: `tenant-admin-${generateId()}@example.com`, adminFullName: 'Tenant Admin' },
      });
      const resendPending = h.inject({ method: 'POST', url: `/api/v1/platform/tenants/${inv.tenantId}/admin-invitation/resend`, headers: h.writeHeaders(s) });
      await waitUntilBlocked(held.pid, 2, 'create and resend -> lockForShare');
      held.release();
      await held.done;
      expect((await createPending).statusCode).toBe(403);
      expect((await resendPending).statusCode).toBe(403);
      const rows = await invitationsOf(s.adminId);
      expect(rows.filter((i) => i.status === 'pending' || i.status === 'sent')).toHaveLength(0);
    });

    it('atomicity: a resend whose new invitation cannot be created leaves the PREVIOUS invitation live (supersede rolled back with it)', async () => {
      const s = await seedWithPeer();
      const inv = await createTenantWithInvitation(s);
      vi.spyOn(h.app.get(TenantAdminInvitationsRepository), 'create').mockRejectedValueOnce(new Error('simulated insert failure'));
      const response = await h.inject({ method: 'POST', url: `/api/v1/platform/tenants/${inv.tenantId}/admin-invitation/resend`, headers: h.writeHeaders(s) });
      expect(response.statusCode).toBe(500);
      const invs = await invitationsOf(s.adminId);
      expect(invs).toHaveLength(1);
      expect(invs[0]?.status).toBe('sent'); // still live: the revoke did not survive the failed create
      expect((await accept(inv.token)).statusCode).toBe(200);
    });

    it('control: an active admin with a current token still creates and re-sends invitations', async () => {
      const s = await seedWithPeer();
      const inv = await createTenantWithInvitation(s);
      const resent = await h.inject({ method: 'POST', url: `/api/v1/platform/tenants/${inv.tenantId}/admin-invitation/resend`, headers: h.writeHeaders(s) });
      expect(resent.statusCode, resent.body).toBe(200);
      const live = (await invitationsOf(s.adminId)).filter((i) => i.status === 'pending' || i.status === 'sent');
      expect(live).toHaveLength(1); // the previous one was superseded in the same transaction
      expect((await accept(inv.token)).statusCode).toBe(401); // the superseded token is dead
      const newToken = JSON.parse(resent.body).invitationUrl.split('/accept-invitation/')[1] as string;
      expect((await accept(newToken)).statusCode).toBe(200);
    });
  });

  describe('R1 — a platform admin PASSWORD CHANGE revokes the pending invitations that admin issued (owner decision 2026-12-16)', () => {
    const NEW_ADMIN_PASSWORD = 'rotated-platform-admin-password-2';

    async function readAdmin(adminId: string) {
      const { client, db } = getMigratorDb();
      try {
        return (await db.select().from(schema.platformAdmins).where(eq(schema.platformAdmins.id, adminId)))[0]!;
      } finally {
        await client.end();
      }
    }

    it('revokes EVERY pending/sent invitation issued by the admin, leaves accepted ones and another admin\'s invitations untouched, and a revoked link cannot be accepted', async () => {
      const s = await seedWithPeer();
      const peer = await h.seedAndLogin();
      const pendingA = await createTenantWithInvitation(s);
      const pendingB = await createTenantWithInvitation(s);
      const acceptedOne = await createTenantWithInvitation(s);
      expect((await accept(acceptedOne.token)).statusCode).toBe(200); // accepted BEFORE the password change
      const others = await createTenantWithInvitation(peer); // issued by ANOTHER admin
      const acceptedBefore = (await invitationsOf(s.adminId)).find((i) => i.status === 'accepted')!;

      const result = await changePlatformAdminPassword(h.pdb as never, { adminId: s.adminId, passwordHash: await hashPassword(NEW_ADMIN_PASSWORD) });
      expect(result.revokedInvitations).toBe(2);

      const mine = await invitationsOf(s.adminId);
      expect(mine).toHaveLength(3);
      expect(mine.filter((i) => i.status === 'revoked')).toHaveLength(2);
      const acceptedAfter = mine.find((i) => i.status === 'accepted')!;
      expect(acceptedAfter).toMatchObject({ id: acceptedBefore.id, revokedAt: null });
      expect(acceptedAfter.acceptedAt?.getTime()).toBe(acceptedBefore.acceptedAt?.getTime());
      expect((await invitationsOf(peer.adminId)).map((i) => i.status)).toEqual(['sent']);

      for (const inv of [pendingA, pendingB]) {
        const response = await accept(inv.token);
        expect(response.statusCode, response.body).toBe(401);
        expect(cookieValue(response, 'access_token')).toBeUndefined();
        expect((await readIdentity(inv.adminEmail))?.status).toBe('pending_credential');
      }
      expect((await accept(others.token)).statusCode).toBe(200); // the other admin's link still works
      // The password change also revoked live refresh tokens (the audit row content is not asserted here).
      expect(result.revokedRefreshTokens).toBeGreaterThanOrEqual(1);
    });

    it('CONCURRENCY: the password change holds the invitation row; the accept queues behind it and is then refused: 401, identity still pending_credential, no tenant session', async () => {
      const s = await seedWithPeer();
      const inv = await createTenantWithInvitation(s);
      const held = await holdPasswordChange(s.adminId);
      const pending = accept(inv.token);
      await waitUntilBlocked(held.pid, 1, 'accept -> CAS on the invitation row held by the password change');
      held.release();
      await held.done;
      const response = await pending;
      expect(response.statusCode, response.body).toBe(401);
      expect(cookieValue(response, 'access_token')).toBeUndefined();
      expect((await readIdentity(inv.adminEmail))?.status).toBe('pending_credential');
      const invs = await invitationsOf(s.adminId);
      expect(invs).toHaveLength(1);
      expect(invs[0]?.status).toBe('revoked');
    });

    it('opposite order: an acceptance that commits first is NOT turned into a revocation by the later password change', async () => {
      const s = await seedWithPeer();
      const inv = await createTenantWithInvitation(s);
      expect((await accept(inv.token)).statusCode).toBe(200);
      const result = await changePlatformAdminPassword(h.pdb as never, { adminId: s.adminId, passwordHash: await hashPassword(NEW_ADMIN_PASSWORD) });
      expect(result.revokedInvitations).toBe(0);
      const rows = await invitationsOf(s.adminId);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ status: 'accepted', revokedAt: null });
      expect((await readIdentity(inv.adminEmail))?.status).toBe('active');
    });

    it('CONCURRENCY (A2 x R1): a create and a resend queued behind a password change are refused with 403 (the epoch moved) and leave NO live invitation', async () => {
      const s = await seedWithPeer();
      const inv = await createTenantWithInvitation(s);
      const held = await holdPasswordChange(s.adminId);
      const createPending = h.inject({
        method: 'POST',
        url: '/api/v1/platform/tenants',
        headers: h.writeHeaders(s),
        payload: { companyName: `Pwd Create Co ${generateId()}`, adminEmail: `tenant-admin-${generateId()}@example.com`, adminFullName: 'Tenant Admin' },
      });
      const resendPending = h.inject({ method: 'POST', url: `/api/v1/platform/tenants/${inv.tenantId}/admin-invitation/resend`, headers: h.writeHeaders(s) });
      await waitUntilBlocked(held.pid, 2, 'create and resend -> lockForShare vs the password change FOR UPDATE');
      held.release();
      await held.done;
      expect((await createPending).statusCode).toBe(403);
      expect((await resendPending).statusCode).toBe(403);
      expect((await invitationsOf(s.adminId)).filter((i) => i.status === 'pending' || i.status === 'sent')).toHaveLength(0);
    });

    it('ROLLBACK: a REAL database error on the last statement (the audit INSERT, via a temporary trigger) rolls the whole password change back — the invitations stay live, the hash and the epoch are unchanged', async () => {
      const s = await seedWithPeer();
      const inv = await createTenantWithInvitation(s);
      const before = await readAdmin(s.adminId);
      const fn = `r1_fail_${generateId().replace(/-/g, '')}`;
      const { client } = getMigratorDb();
      try {
        await client.unsafe(
          `create function ${fn}() returns trigger language plpgsql as $$ begin if new.action_code = 'platform_admin.password_changed' and new.entity_id = '${s.adminId}' then raise exception 'r1 injected failure'; end if; return new; end $$`,
        );
        await client.unsafe(`create trigger ${fn} before insert on audit_log for each row execute function ${fn}()`);
        try {
          const failure = await changePlatformAdminPassword(h.pdb as never, { adminId: s.adminId, passwordHash: await hashPassword(NEW_ADMIN_PASSWORD) }).then(
            () => undefined,
            (error: unknown) => error as Error & { cause?: Error },
          );
          expect(failure, 'the password change must fail').toBeDefined();
          expect(`${failure?.message} ${failure?.cause?.message}`).toContain('r1 injected failure');
        } finally {
          await client.unsafe(`drop trigger if exists ${fn} on audit_log`);
          await client.unsafe(`drop function if exists ${fn}()`);
        }
      } finally {
        await client.end();
      }
      const after = await readAdmin(s.adminId);
      expect(after.passwordHash).toBe(before.passwordHash);
      expect(after.credentialsValidSince.getTime()).toBe(before.credentialsValidSince.getTime());
      const invs = await invitationsOf(s.adminId);
      expect(invs).toHaveLength(1);
      expect(invs[0]?.status).toBe('sent'); // the revocation did not survive the rollback
      expect((await refreshRows(s.adminId)).filter((r) => r.revokedAt === null)).toHaveLength(1);
      expect((await accept(inv.token)).statusCode).toBe(200); // and the link still works
    });
  });

  describe('D — replaying a refresh token revoked by the lifecycle vs a rotated one', () => {
    it('login -> disable -> enable -> NEW login: replaying the OLD refresh token is a 401 and the NEW session keeps working', async () => {
      const s = await seedWithPeer();
      await disablePlatformAdmin(h.pdb as never, { adminId: s.adminId });
      await enablePlatformAdmin(h.pdb as never, { adminId: s.adminId });
      const fresh = h.sessionFromLogin(s.adminId, s.email, await h.login(s.email));
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

      expect((await h.refresh(s)).statusCode).toBe(401); // old epoch, already revoked by the lifecycle
      expect((await refreshRows(s.adminId)).filter((r) => r.revokedAt === null)).toHaveLength(1); // the new session's token was NOT closed
      expect((await h.inject({ method: 'GET', url: '/api/v1/platform/summary', headers: h.readHeaders(fresh) })).statusCode).toBe(200);
      const rotated = await h.refresh(fresh);
      expect(rotated.statusCode, rotated.body).toBe(200);

      // Structured event, with no token and no secret.
      const logged = JSON.stringify(warn.mock.calls);
      expect(logged).toContain('platform_refresh_old_epoch_reuse');
      expect(logged).not.toContain(s.refreshToken);
      expect(logged).not.toContain(fresh.refreshToken);
      expect(logged).not.toContain(s.accessToken);
    });

    it('the same after a PASSWORD CHANGE (stale tab / stolen token replayed repeatedly cannot log the legitimate admin out)', async () => {
      const s = await seedWithPeer();
      const newPassword = 'rotated-platform-admin-password-1';
      await changePlatformAdminPassword(h.pdb as never, { adminId: s.adminId, passwordHash: await hashPassword(newPassword) });
      const fresh = h.sessionFromLogin(s.adminId, s.email, await h.login(s.email, newPassword));
      for (let i = 0; i < 3; i += 1) expect((await h.refresh(s)).statusCode).toBe(401);
      expect((await h.refresh(fresh)).statusCode).toBe(200);
    });

    it('a token ROTATED within the current epoch and replayed still closes every live refresh token of the admin', async () => {
      const s = await seedWithPeer();
      const rotated = await h.refresh(s);
      expect(rotated.statusCode, rotated.body).toBe(200);
      const next = h.sessionFromLogin(s.adminId, s.email, rotated);
      const replay = await h.refresh(s); // the OLD (rotated) token, same epoch
      expect(replay.statusCode).toBe(401);
      expect((await h.refresh(next)).statusCode).toBe(401); // the whole chain was closed
      expect((await refreshRows(s.adminId)).filter((r) => r.revokedAt === null)).toHaveLength(0);
    });

    it('an unknown refresh token is a plain 401 and closes nothing', async () => {
      const s = await seedWithPeer();
      const other = await h.seedAndLogin();
      expect((await h.refresh({ refreshToken: 'x'.repeat(40), csrfToken: s.csrfToken })).statusCode).toBe(401);
      expect((await refreshRows(other.adminId)).filter((r) => r.revokedAt === null)).toHaveLength(1);
    });
  });
});
