import { backendsBlockedBy, buildHarness, holdTransaction, waitFor, type Harness, type Session } from './platform-admin-lifecycle.harness';
import { generateId } from '@saas-inventory/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  disablePlatformAdmin,
  disablePlatformAdminInTx,
  enablePlatformAdmin,
  enablePlatformAdminInTx,
  lockAdminForShare,
} from '../../src/auth/platform-admin-lifecycle/platform-admin-lifecycle.core';
import * as schema from '../../src/database/schema';
import { appPlatformIntegrationTestsEnabled, getMigratorDb } from '../database/helpers';

/**
 * FASE 19 B1b — concurrency of the lifecycle operations against REAL PostgreSQL locks.
 *
 * Method (no fixed sleeps, no mocks): one side is a REAL open transaction on its own `app_platform` connection that holds the row locks; the other side is a
 * real HTTP request (or a second real connection) that must queue behind it. The test then OBSERVES the queue in `pg_stat_activity` / `pg_blocking_pids`
 * (the waiter's backend is blocked by the holder's pid) before releasing the holder, so the interleaving is verified, not assumed.
 *
 * What this proves is exactly the interleavings listed in each test — NOT that no other interleaving can misbehave. Statement-level interleavings inside
 * a single request that these holders do not reach (e.g. between the statements of the unlocked reads that precede the locked section) are covered
 * only by reasoning (those reads are re-checked under the lock) and by the unit suites.
 */
describe.skipIf(!appPlatformIntegrationTestsEnabled)('platform admin lifecycle — concurrency against real locks (integration, ADR-0032 addendum B1b)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await buildHarness();
  }, 60_000);
  afterAll(async () => {
    if (h) await h.close();
  });

  async function rows(adminId: string) {
    const { client, db } = getMigratorDb();
    try {
      return {
        admin: (await db.select().from(schema.platformAdmins).where(eq(schema.platformAdmins.id, adminId)))[0]!,
        refresh: await db.select().from(schema.platformAdminRefreshTokens).where(eq(schema.platformAdminRefreshTokens.platformAdminId, adminId)),
        sessions: await db.select().from(schema.platformSupportSessions).where(eq(schema.platformSupportSessions.platformAdminId, adminId)),
      };
    } finally {
      await client.end();
    }
  }

  const waitUntilBlocked = (pid: number, atLeast: number, what: string) =>
    waitFor(async () => (await backendsBlockedBy(pid)).length >= atLeast, `${atLeast} backend(s) blocked by the holder: ${what}`);

  /** Every credential the admin could present must be dead: no live refresh row, no active session. */
  async function expectNothingLive(s: Session): Promise<void> {
    const r = await rows(s.adminId);
    expect(r.refresh.filter((x) => x.revokedAt === null)).toHaveLength(0);
    expect(r.sessions.filter((x) => x.status === 'active')).toHaveLength(0);
  }

  async function seedWithPeer(): Promise<Session> {
    await h.seedAdmin(); // keeps at least one other active admin around, so the last-admin invariant is not what is being tested here
    return h.seedAndLogin();
  }

  describe('a request waits behind a disable that already holds the locks (disable first, then the request)', () => {
    it('REFRESH vs disable: the refresh queues on FOR SHARE, then fails; it creates no token and, after re-enable, nothing from it is valid', async () => {
      const s = await seedWithPeer();
      const before = await rows(s.adminId);
      const held = await holdTransaction(h, async (tx) => void (await disablePlatformAdminInTx(tx as never, { adminId: s.adminId })));
      const pending = h.refresh(s);
      await waitUntilBlocked(held.pid, 1, 'refresh -> lockForShare');
      held.release();
      await held.done;
      const response = await pending;
      expect(response.statusCode, response.body).toBe(401);
      const after = await rows(s.adminId);
      expect(after.refresh).toHaveLength(before.refresh.length); // no row was created by the losing refresh
      await expectNothingLive(s);
      await enablePlatformAdmin(h.pdb as never, { adminId: s.adminId });
      expect((await h.refresh(s)).statusCode).toBe(401);
      expect((await rows(s.adminId)).refresh).toHaveLength(before.refresh.length);
    });

    it('LOGIN vs disable: the login queues on FOR SHARE, then fails with no token', async () => {
      const s = await seedWithPeer();
      const before = await rows(s.adminId);
      const held = await holdTransaction(h, async (tx) => void (await disablePlatformAdminInTx(tx as never, { adminId: s.adminId })));
      const pending = h.login(s.email);
      await waitUntilBlocked(held.pid, 1, 'login -> lockForShare');
      held.release();
      await held.done;
      expect((await pending).statusCode).toBe(401);
      expect((await rows(s.adminId)).refresh).toHaveLength(before.refresh.length);
      await expectNothingLive(s);
    });

    it('SUPPORT START vs disable: the start queues on FOR SHARE, then is refused; no session row is created', async () => {
      const s = await seedWithPeer();
      const created = await h.createTenant(s, `Concurrency Co ${generateId()}`);
      expect(created.statusCode, created.body).toBe(201);
      const tenantId = (JSON.parse(created.body) as { tenant: { id: string } }).tenant.id;
      const held = await holdTransaction(h, async (tx) => void (await disablePlatformAdminInTx(tx as never, { adminId: s.adminId })));
      const pending = h.startSupport(s, tenantId, 'write');
      await waitUntilBlocked(held.pid, 1, 'support start -> lockForShare');
      held.release();
      await held.done;
      const response = await pending;
      expect(response.statusCode, response.body).toBe(403);
      expect((await rows(s.adminId)).sessions).toHaveLength(0);
    });
  });

  describe('a disable waits behind a request that already holds FOR SHARE (request first, then the disable)', () => {
    it('a login that is mid-transaction (share lock held, refresh row inserted) is revoked by the disable that queued behind it', async () => {
      const s = await seedWithPeer();
      const held = await holdTransaction(h, async (tx) => {
        const admin = await lockAdminForShare(tx as never, s.adminId);
        await tx.insert(schema.platformAdminRefreshTokens).values({
          id: generateId(),
          platformAdminId: s.adminId,
          tokenHash: `inflight-${generateId()}`,
          expiresAt: new Date(Date.now() + 3_600_000),
          credentialsValidSince: admin!.credentialsValidSince,
        });
      });
      const disabling = disablePlatformAdmin(h.pdb as never, { adminId: s.adminId });
      await waitUntilBlocked(held.pid, 1, 'disable -> FOR UPDATE behind the in-flight FOR SHARE');
      held.release();
      await held.done;
      const result = await disabling;
      expect(result.revokedRefreshTokens).toBeGreaterThanOrEqual(2); // the original login token AND the in-flight one
      await expectNothingLive(s);
    });

    it('a support start that is mid-transaction (share lock held, ACTIVE write session inserted) is ended by the disable that queued behind it', async () => {
      const s = await seedWithPeer();
      const created = await h.createTenant(s, `Concurrency Start Co ${generateId()}`);
      const tenantId = (JSON.parse(created.body) as { tenant: { id: string } }).tenant.id;
      const held = await holdTransaction(h, async (tx) => {
        const admin = await lockAdminForShare(tx as never, s.adminId);
        await tx.insert(schema.platformSupportSessions).values({
          id: generateId(),
          platformAdminId: s.adminId,
          tenantId,
          mode: 'write',
          reason: 'in-flight start',
          status: 'active',
          expiresAt: new Date(Date.now() + 1_800_000),
          credentialsValidSince: admin!.credentialsValidSince,
        });
      });
      const disabling = disablePlatformAdmin(h.pdb as never, { adminId: s.adminId });
      await waitUntilBlocked(held.pid, 1, 'disable -> FOR UPDATE behind the in-flight start');
      held.release();
      await held.done;
      expect((await disabling).endedSupportSessions).toBe(1);
      await expectNothingLive(s);
    });
  });

  describe('two operations racing for the same refresh token', () => {
    it('two concurrent refreshes with the SAME token: exactly one rotation wins, the loser is treated as reuse (no second live chain)', async () => {
      const s = await seedWithPeer();
      const original = (await rows(s.adminId)).refresh[0]!;
      const held = await holdTransaction(h, async (tx) => {
        await tx.select().from(schema.platformAdminRefreshTokens).where(eq(schema.platformAdminRefreshTokens.id, original.id)).for('update');
      });
      const first = h.refresh(s);
      const second = h.refresh(s);
      await waitUntilBlocked(held.pid, 2, 'both refreshes -> conditional UPDATE of the same row');
      held.release();
      await held.done;
      const firstStatus = (await first).statusCode;
      const secondStatus = (await second).statusCode;
      const statuses = [firstStatus, secondStatus].sort();
      expect(statuses).toEqual([200, 401]);
      const after = await rows(s.adminId);
      const children = after.refresh.filter((x) => x.rotatedFromId === original.id);
      expect(children).toHaveLength(1); // only one rotation was ever created from the token
      expect(after.refresh.find((x) => x.id === original.id)?.revokedAt).toBeInstanceOf(Date);
      // The losing request is a reuse signal: the whole family is closed, so there is no live chain at all.
      expect(after.refresh.filter((x) => x.revokedAt === null)).toHaveLength(0);
    });
  });

  describe('disable AND re-enable while a request is queued: the request must not turn the re-enable into a revival', () => {
    async function disableThenEnableHeld(adminId: string) {
      return holdTransaction(h, async (tx) => {
        await disablePlatformAdminInTx(tx as never, { adminId });
        await enablePlatformAdminInTx(tx as never, { adminId });
      });
    }

    it('REFRESH queued across disable+enable: the admin is ACTIVE again when it resumes, but its token has the old epoch -> 401, nothing created', async () => {
      const s = await seedWithPeer();
      const before = await rows(s.adminId);
      const held = await disableThenEnableHeld(s.adminId);
      const pending = h.refresh(s);
      await waitUntilBlocked(held.pid, 1, 'refresh -> lockForShare');
      held.release();
      await held.done;
      expect((await rows(s.adminId)).admin.status).toBe('active');
      expect((await pending).statusCode).toBe(401);
      const after = await rows(s.adminId);
      expect(after.refresh).toHaveLength(before.refresh.length);
      await expectNothingLive(s);
    });

    it('LOGIN queued across disable+enable: the password check ran against the OLD state; once it resumes the epoch moved, so no session is issued from it', async () => {
      const s = await seedWithPeer();
      const before = await rows(s.adminId);
      const held = await disableThenEnableHeld(s.adminId);
      const pending = h.login(s.email);
      await waitUntilBlocked(held.pid, 1, 'login -> lockForShare');
      held.release();
      await held.done;
      expect((await pending).statusCode).toBe(401);
      expect((await rows(s.adminId)).refresh).toHaveLength(before.refresh.length);
      // A NEW attempt after the re-enable works: the refusal is not sticky.
      const fresh = await h.login(s.email);
      expect(fresh.statusCode, fresh.body).toBe(200);
      // and the token of the first session is still dead
      expect((await h.refresh(s)).statusCode).toBe(401);
    });

    it('SUPPORT START queued across disable+enable: the token of the old login is refused (epoch) even though the admin is active again; no session row', async () => {
      const s = await seedWithPeer();
      const created = await h.createTenant(s, `Concurrency Epoch Co ${generateId()}`);
      const tenantId = (JSON.parse(created.body) as { tenant: { id: string } }).tenant.id;
      const held = await disableThenEnableHeld(s.adminId);
      const pending = h.startSupport(s, tenantId, 'write');
      await waitUntilBlocked(held.pid, 1, 'support start -> lockForShare');
      held.release();
      await held.done;
      expect((await pending).statusCode).toBe(403);
      expect((await rows(s.adminId)).sessions).toHaveLength(0);
    });
  });
});
