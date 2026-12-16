import { and, eq, inArray, ne } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { disablePlatformAdmin, disablePlatformAdminInTx, enablePlatformAdmin } from '../../src/auth/platform-admin-lifecycle/platform-admin-lifecycle.core';
import * as schema from '../../src/database/schema';
import { appPlatformIntegrationTestsEnabled, getMigratorDb } from '../database/helpers';
import { backendsBlockedBy, buildHarness, holdTransaction, waitFor, type Harness } from './platform-admin-lifecycle.harness';

/**
 * FASE 19 B1b — two concurrent DISABLES must not leave the platform with zero active admins ("last active admin" under concurrency).
 *
 * SERIAL on purpose (`*.serial.integration.test.ts`, run by vitest.integration.serial.config.ts): to make exactly two admins the only active ones it has to
 * change the status of every other admin of the database for the duration of the test, which would break the parallel files. Every admin it touches is
 * restored in `finally`.
 *
 * Interleaving tested (observed in pg_stat_activity, not assumed): disable(X) is a real open transaction holding the locks on every active admin row;
 * disable(Y) starts on another connection and queues behind it; when disable(X) commits, disable(Y) resumes, re-reads the active set under the lock, sees that X is
 * gone and is refused as the last active admin. Other interleavings are not enumerated.
 */
describe.skipIf(!appPlatformIntegrationTestsEnabled)('platform admin lifecycle — last active admin under concurrent disables (integration, serial, ADR-0032 addendum B1b)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await buildHarness();
  }, 60_000);
  afterAll(async () => {
    if (h) await h.close();
  });

  it('two disables racing for the last two active admins: exactly one is applied, the other is refused, and one admin stays active', async () => {
    const x = await h.seedAdmin();
    const y = await h.seedAdmin();
    const { client, db } = getMigratorDb();
    const others = (await db.select({ id: schema.platformAdmins.id }).from(schema.platformAdmins).where(and(eq(schema.platformAdmins.status, 'active'), ne(schema.platformAdmins.id, x.adminId), ne(schema.platformAdmins.id, y.adminId)))).map((r) => r.id);
    try {
      if (others.length > 0) await db.update(schema.platformAdmins).set({ status: 'disabled' }).where(inArray(schema.platformAdmins.id, others));

      const held = await holdTransaction(h, async (tx) => void (await disablePlatformAdminInTx(tx as never, { adminId: x.adminId })));
      const second = disablePlatformAdmin(h.pdb as never, { adminId: y.adminId }).then(
        () => ({ ok: true as const }),
        (error: { code?: string }) => ({ ok: false as const, code: error.code }),
      );
      await waitFor(async () => (await backendsBlockedBy(held.pid)).length >= 1, 'disable(Y) queued behind disable(X)');
      held.release();
      await held.done;
      const outcome = await second;
      expect(outcome).toEqual({ ok: false, code: 'last_active_admin' });

      const states = await db.select({ id: schema.platformAdmins.id, status: schema.platformAdmins.status }).from(schema.platformAdmins).where(inArray(schema.platformAdmins.id, [x.adminId, y.adminId]));
      expect(states.filter((s) => s.status === 'active').map((s) => s.id)).toEqual([y.adminId]);
      expect(states.filter((s) => s.status === 'disabled').map((s) => s.id)).toEqual([x.adminId]);

      // The invariant is also what lets the operator recover: re-enabling X is allowed and leaves two active admins.
      await enablePlatformAdmin(h.pdb as never, { adminId: x.adminId });
    } finally {
      if (others.length > 0) await db.update(schema.platformAdmins).set({ status: 'active' }).where(inArray(schema.platformAdmins.id, others));
      await client.end();
    }
  });
});
