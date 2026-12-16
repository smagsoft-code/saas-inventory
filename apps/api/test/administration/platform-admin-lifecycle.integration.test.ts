import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { generateId } from '@saas-inventory/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PlatformAdminLifecycleError,
  changePlatformAdminPassword,
  disablePlatformAdmin,
  disablePlatformAdminInTx,
  enablePlatformAdmin,
} from '../../src/auth/platform-admin-lifecycle/platform-admin-lifecycle.core';
import * as schema from '../../src/database/schema';
import { appPlatformIntegrationTestsEnabled, getAppPlatformDatabaseUrl, getMigratorDb } from '../database/helpers';
import { PASSWORD, buildHarness, hashPassword, type Harness, type Session } from './platform-admin-lifecycle.harness';

/**
 * FASE 19 B1b (ADR-0032 addendum 2026-12-15, second part) — platform-admin lifecycle against PostgreSQL through the real HTTP app.
 * The lifecycle itself has NO HTTP surface (owner decision): it is driven through the same core the operator script uses, on an `app_platform` connection.
 * Every admin here is created by the test; counts are scoped to it because other integration files run in parallel on the same database.
 */
describe.skipIf(!appPlatformIntegrationTestsEnabled)('platform admin lifecycle (integration, ADR-0032 addendum B1b)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await buildHarness();
  }, 60_000);
  afterAll(async () => {
    if (h) await h.close();
  });

  /** A peer admin that stays active, so the "last active admin" invariant never interferes with the scenario under test. */
  const peer = (): Promise<unknown> => h.seedAdmin();

  async function state(adminId: string) {
    const { client, db } = getMigratorDb();
    try {
      const [admin] = await db.select().from(schema.platformAdmins).where(eq(schema.platformAdmins.id, adminId));
      const refresh = await db.select().from(schema.platformAdminRefreshTokens).where(eq(schema.platformAdminRefreshTokens.platformAdminId, adminId));
      const sessions = await db.select().from(schema.platformSupportSessions).where(eq(schema.platformSupportSessions.platformAdminId, adminId));
      const invitations = await db.select().from(schema.tenantAdminInvitations).where(eq(schema.tenantAdminInvitations.createdBy, adminId));
      const audit = await db
        .select()
        .from(schema.auditLog)
        .where(and(eq(schema.auditLog.actorType, 'system'), inArray(schema.auditLog.entityType, ['platform_admin', 'support_session'])));
      const sessionIds = new Set(sessions.map((s) => s.id));
      return {
        admin: admin!,
        refresh,
        sessions,
        invitations,
        audit: audit.filter((a) => a.entityId === adminId || (a.entityId !== null && sessionIds.has(a.entityId))),
        liveRefresh: refresh.filter((r) => r.revokedAt === null),
        activeSessions: sessions.filter((s) => s.status === 'active'),
      };
    } finally {
      await client.end();
    }
  }

  async function startOneSession(s: Session, mode: 'read' | 'write') {
    const created = await h.createTenant(s, `Lifecycle Co ${generateId()}`);
    expect(created.statusCode, created.body).toBe(201);
    const tenantId = (JSON.parse(created.body) as { tenant: { id: string } }).tenant.id;
    const started = await h.startSupport(s, tenantId, mode);
    expect(started.statusCode, started.body).toBe(201);
    return { tenantId, sessionId: (JSON.parse(started.body) as { id: string }).id };
  }

  const expectAccessRejected = async (s: Session): Promise<void> => {
    for (const url of ['/api/v1/platform/tenants', '/api/v1/platform/summary', '/api/v1/platform/auth/me', '/api/v1/platform/support-sessions/current']) {
      const response = await h.inject({ method: 'GET', url, headers: h.readHeaders(s) });
      expect(response.statusCode, `${url}: ${response.body}`).toBe(403);
    }
  };

  describe('disable', () => {
    it('login + refresh + write support session + pending invitation, then disable: no credential of the admin stays live', async () => {
      await peer();
      const s = await h.seedAndLogin();
      const refreshed = await h.refresh(s);
      expect(refreshed.statusCode, refreshed.body).toBe(200);
      const rotated = h.sessionFromLogin(s.adminId, s.email, refreshed);
      const { sessionId } = await startOneSession(rotated, 'write'); // also creates a tenant + a pending/sent invitation issued by this admin
      const before = await state(s.adminId);
      expect(before.invitations.length).toBeGreaterThan(0);
      expect(before.invitations.every((i) => i.status === 'pending' || i.status === 'sent')).toBe(true);
      expect(before.activeSessions).toHaveLength(1);

      const result = await disablePlatformAdmin(h.pdb as never, { adminId: s.adminId });
      expect(result.changed).toBe(true);

      const after = await state(s.adminId);
      expect(after.admin.status).toBe('disabled');
      expect(after.admin.credentialsValidSince.getTime()).toBeGreaterThan(before.admin.credentialsValidSince.getTime());
      expect(after.liveRefresh).toHaveLength(0);
      expect(after.activeSessions).toHaveLength(0);
      expect(after.sessions.find((x) => x.id === sessionId)).toMatchObject({ status: 'ended', mode: 'write' });
      expect(after.sessions.find((x) => x.id === sessionId)?.endedAt).toBeInstanceOf(Date);
      expect(after.invitations.every((i) => i.status === 'revoked' && i.revokedAt instanceof Date)).toBe(true);

      // Over HTTP: both generations of access token and every refresh token are dead.
      await expectAccessRejected(s);
      await expectAccessRejected(rotated);
      expect((await h.refresh(s)).statusCode).toBe(401);
      expect((await h.refresh(rotated)).statusCode).toBe(401);
      expect((await h.login(s.email)).statusCode).toBe(401);

      // Audit: actor system, no actor id, reason and the ended write session.
      const disabledAudit = after.audit.find((a) => a.actionCode === 'platform_admin.disabled');
      expect(disabledAudit).toMatchObject({ actorType: 'system', actorId: null, entityId: s.adminId });
      expect(after.audit.find((a) => a.actionCode === 'support_session.ended')).toMatchObject({ entityId: sessionId, actorType: 'system', actorId: null, afterState: { reason: 'admin_disabled' } });
    });

    it('is idempotent: a second disable changes no timestamp and writes no audit; revoked_at / epoch keep their first value', async () => {
      await peer();
      const s = await h.seedAndLogin();
      await startOneSession(s, 'read');
      await disablePlatformAdmin(h.pdb as never, { adminId: s.adminId });
      const first = await state(s.adminId);
      const second = await disablePlatformAdmin(h.pdb as never, { adminId: s.adminId });
      expect(second.changed).toBe(false);
      const after = await state(s.adminId);
      expect(after.admin.credentialsValidSince.getTime()).toBe(first.admin.credentialsValidSince.getTime());
      expect(after.refresh.map((r) => r.revokedAt?.getTime())).toEqual(first.refresh.map((r) => r.revokedAt?.getTime()));
      expect(after.sessions.map((x) => x.endedAt?.getTime())).toEqual(first.sessions.map((x) => x.endedAt?.getTime()));
      expect(after.invitations.map((i) => i.revokedAt?.getTime())).toEqual(first.invitations.map((i) => i.revokedAt?.getTime()));
      expect(after.audit.length).toBe(first.audit.length);
    });

    it('only pending/sent invitations are revoked: accepted, expired and already-revoked ones keep status and timestamps; other admins invitations are untouched', async () => {
      await peer();
      const s = await h.seedAndLogin();
      const other = await h.seedAndLogin();
      for (const x of [s, s, s, s]) expect((await h.createTenant(x, `Inv Co ${generateId()}`)).statusCode).toBe(201);
      expect((await h.createTenant(other, `Other Inv Co ${generateId()}`)).statusCode).toBe(201);
      const mine = (await state(s.adminId)).invitations;
      expect(mine).toHaveLength(4);
      const stamp = new Date('2026-01-02T03:04:05.000Z');
      const { client, db } = getMigratorDb();
      try {
        await db.update(schema.tenantAdminInvitations).set({ status: 'accepted', acceptedAt: stamp }).where(eq(schema.tenantAdminInvitations.id, mine[0]!.id));
        await db.update(schema.tenantAdminInvitations).set({ status: 'expired' }).where(eq(schema.tenantAdminInvitations.id, mine[1]!.id));
        await db.update(schema.tenantAdminInvitations).set({ status: 'revoked', revokedAt: stamp }).where(eq(schema.tenantAdminInvitations.id, mine[2]!.id));
      } finally {
        await client.end();
      }
      await disablePlatformAdmin(h.pdb as never, { adminId: s.adminId });
      const after = (await state(s.adminId)).invitations;
      const by = (id: string) => after.find((i) => i.id === id)!;
      expect(by(mine[0]!.id)).toMatchObject({ status: 'accepted', revokedAt: null });
      expect(by(mine[0]!.id).acceptedAt?.getTime()).toBe(stamp.getTime());
      expect(by(mine[1]!.id)).toMatchObject({ status: 'expired', revokedAt: null });
      expect(by(mine[2]!.id).status).toBe('revoked');
      expect(by(mine[2]!.id).revokedAt?.getTime()).toBe(stamp.getTime()); // never re-stamped
      expect(by(mine[3]!.id).status).toBe('revoked');
      expect((await state(other.adminId)).invitations.every((i) => i.status === 'pending' || i.status === 'sent')).toBe(true);
    });
  });

  describe('re-enable', () => {
    it('does not revive anything: old access and refresh tokens and the old session stay rejected; a NEW login works and the old tokens still fail after it', async () => {
      await peer();
      const s = await h.seedAndLogin();
      const { sessionId } = await startOneSession(s, 'write');
      await disablePlatformAdmin(h.pdb as never, { adminId: s.adminId });
      const disabled = await state(s.adminId);
      const enabled = await enablePlatformAdmin(h.pdb as never, { adminId: s.adminId });
      expect(enabled.changed).toBe(true);
      const after = await state(s.adminId);
      expect(after.admin.status).toBe('active');
      expect(after.admin.credentialsValidSince.getTime()).toBeGreaterThan(disabled.admin.credentialsValidSince.getTime());
      // Nothing was un-revoked.
      expect(after.liveRefresh).toHaveLength(0);
      expect(after.activeSessions).toHaveLength(0);
      expect(after.sessions.find((x) => x.id === sessionId)?.status).toBe('ended');
      expect(after.refresh.map((r) => r.revokedAt?.getTime())).toEqual(disabled.refresh.map((r) => r.revokedAt?.getTime()));
      expect(after.audit.find((a) => a.actionCode === 'platform_admin.enabled')).toMatchObject({ actorType: 'system', actorId: null, afterState: { newLoginRequired: true } });

      // The ADMIN IS ACTIVE AGAIN, and still every old credential is dead.
      await expectAccessRejected(s);
      expect((await h.refresh(s)).statusCode).toBe(401);

      const fresh = await h.login(s.email);
      expect(fresh.statusCode, fresh.body).toBe(200);
      const freshSession = h.sessionFromLogin(s.adminId, s.email, fresh);
      expect((await h.inject({ method: 'GET', url: '/api/v1/platform/summary', headers: h.readHeaders(freshSession) })).statusCode).toBe(200);
      expect((await h.refresh(freshSession)).statusCode).toBe(200);
      await expectAccessRejected(s); // still, after the new login
    });

    it('a support session row that is still "active" under an OLD epoch (simulated out-of-band) is refused even though the admin is active again', async () => {
      await peer();
      const s = await h.seedAndLogin();
      const { sessionId, tenantId } = await startOneSession(s, 'write');
      const supportUsers = (x: Session) => h.inject({ method: 'GET', url: `/api/v1/platform/tenants/${tenantId}/support/users`, headers: h.readHeaders(x) });
      expect((await supportUsers(s)).statusCode).toBe(200); // control: the session is usable before the disable
      await disablePlatformAdmin(h.pdb as never, { adminId: s.adminId });
      await enablePlatformAdmin(h.pdb as never, { adminId: s.adminId });
      const { client, db } = getMigratorDb();
      try {
        // Worst case: someone un-ends the session row by hand. The epoch it was issued under is the OLD one.
        await db.update(schema.platformSupportSessions).set({ status: 'active', endedAt: null }).where(eq(schema.platformSupportSessions.id, sessionId));
      } finally {
        await client.end();
      }
      const fresh = h.sessionFromLogin(s.adminId, s.email, await h.login(s.email));
      const viaOldSession = await supportUsers(fresh);
      expect(viaOldSession.statusCode, viaOldSession.body).toBe(403); // the resurrected row is of an OLD epoch: neither SupportSessionGuard nor the read-through accepts it
    });

    it('enable -> disable -> enable: the epoch rises strictly each time and only the credentials of the last login work', async () => {
      await peer();
      const s = await h.seedAndLogin();
      const epochs = [(await state(s.adminId)).admin.credentialsValidSince.getTime()];
      await disablePlatformAdmin(h.pdb as never, { adminId: s.adminId });
      epochs.push((await state(s.adminId)).admin.credentialsValidSince.getTime());
      await enablePlatformAdmin(h.pdb as never, { adminId: s.adminId });
      epochs.push((await state(s.adminId)).admin.credentialsValidSince.getTime());
      const second = h.sessionFromLogin(s.adminId, s.email, await h.login(s.email));
      await disablePlatformAdmin(h.pdb as never, { adminId: s.adminId });
      epochs.push((await state(s.adminId)).admin.credentialsValidSince.getTime());
      await enablePlatformAdmin(h.pdb as never, { adminId: s.adminId });
      epochs.push((await state(s.adminId)).admin.credentialsValidSince.getTime());
      for (let i = 1; i < epochs.length; i += 1) expect(epochs[i]!, `epoch ${i}`).toBeGreaterThan(epochs[i - 1]!);

      await expectAccessRejected(s);
      await expectAccessRejected(second);
      expect((await h.refresh(second)).statusCode).toBe(401);
      const third = h.sessionFromLogin(s.adminId, s.email, await h.login(s.email));
      expect((await h.inject({ method: 'GET', url: '/api/v1/platform/summary', headers: h.readHeaders(third) })).statusCode).toBe(200);
    });

    it('enabling an already active admin is a no-op that does not log it out', async () => {
      await peer();
      const s = await h.seedAndLogin();
      const result = await enablePlatformAdmin(h.pdb as never, { adminId: s.adminId });
      expect(result.changed).toBe(false);
      expect((await h.inject({ method: 'GET', url: '/api/v1/platform/summary', headers: h.readHeaders(s) })).statusCode).toBe(200);
    });
  });

  describe('password change', () => {
    it('invalidates the earlier access token, refresh token and sessions and revokes the pending invitation (R1); the old password stops working and the new one does', async () => {
      await peer();
      const s = await h.seedAndLogin();
      const { sessionId } = await startOneSession(s, 'write');
      const before = await state(s.adminId);
      const NEW_PASSWORD = 'another-very-long-platform-password';
      const result = await changePlatformAdminPassword(h.pdb as never, { adminId: s.adminId, passwordHash: await hashPassword(NEW_PASSWORD) });
      expect(result.revokedInvitations).toBe(1);
      const after = await state(s.adminId);
      expect(after.admin.status).toBe('active');
      expect(after.admin.credentialsValidSince.getTime()).toBeGreaterThan(before.admin.credentialsValidSince.getTime());
      expect(after.liveRefresh).toHaveLength(0);
      expect(after.sessions.find((x) => x.id === sessionId)?.status).toBe('ended');
      expect(before.invitations.map((i) => i.status)).toEqual(['sent']);
      expect(after.invitations.map((i) => i.status)).toEqual(['revoked']);
      expect(after.audit.find((a) => a.actionCode === 'platform_admin.password_changed')).toMatchObject({ actorType: 'system', actorId: null });
      expect(JSON.stringify(after.audit)).not.toContain('argon2');

      await expectAccessRejected(s); // the admin is ACTIVE: only the epoch rejects this token
      expect((await h.refresh(s)).statusCode).toBe(401);
      expect((await h.login(s.email, PASSWORD)).statusCode).toBe(401);
      const fresh = await h.login(s.email, NEW_PASSWORD);
      expect(fresh.statusCode, fresh.body).toBe(200);

      // The one route waived from the STATUS check (POST current/end) must not accept the stolen, older-epoch token: it would close the legitimate new session.
      const freshSession = h.sessionFromLogin(s.adminId, s.email, fresh);
      await startOneSession(freshSession, 'read');
      const staleEnd = await h.inject({ method: 'POST', url: '/api/v1/platform/support-sessions/current/end', headers: h.writeHeaders(s) });
      expect(staleEnd.statusCode, staleEnd.body).toBe(403);
      expect((await state(s.adminId)).activeSessions).toHaveLength(1);
      const freshEnd = await h.inject({ method: 'POST', url: '/api/v1/platform/support-sessions/current/end', headers: h.writeHeaders(freshSession) });
      expect(freshEnd.statusCode, freshEnd.body).toBe(200);
    });
  });

  describe('atomicity', () => {
    it('a REAL database error on the last statement (the audit INSERT, via a temporary trigger) rolls the whole disable back: nothing partial is left', async () => {
      await peer();
      const s = await h.seedAndLogin();
      await startOneSession(s, 'write');
      const before = await state(s.adminId);
      const fn = `b1b_fail_${generateId().replace(/-/g, '')}`;
      const { client } = getMigratorDb();
      try {
        await client.unsafe(
          `create function ${fn}() returns trigger language plpgsql as $$ begin if new.action_code = 'platform_admin.disabled' and new.entity_id = '${s.adminId}' then raise exception 'b1b injected failure'; end if; return new; end $$`,
        );
        await client.unsafe(`create trigger ${fn} before insert on audit_log for each row execute function ${fn}()`);
        try {
          const failure = await disablePlatformAdmin(h.pdb as never, { adminId: s.adminId }).then(
            () => undefined,
            (error: unknown) => error as Error & { cause?: Error },
          );
          expect(failure, 'the disable must fail').toBeDefined();
          expect(`${failure?.message} ${failure?.cause?.message}`).toContain('b1b injected failure');
        } finally {
          await client.unsafe(`drop trigger if exists ${fn} on audit_log`);
          await client.unsafe(`drop function if exists ${fn}()`);
        }
      } finally {
        await client.end();
      }
      const after = await state(s.adminId);
      expect(after.admin.status).toBe('active');
      expect(after.admin.credentialsValidSince.getTime()).toBe(before.admin.credentialsValidSince.getTime());
      expect(after.liveRefresh).toHaveLength(before.liveRefresh.length);
      expect(after.activeSessions).toHaveLength(1);
      expect(after.invitations.map((i) => i.status)).toEqual(before.invitations.map((i) => i.status));
      expect(after.audit.length).toBe(before.audit.length);
      // And the admin keeps working with the credentials it had.
      expect((await h.inject({ method: 'GET', url: '/api/v1/platform/summary', headers: h.readHeaders(s) })).statusCode).toBe(200);
      expect((await h.refresh(s)).statusCode).toBe(200);
    });

    it('an exception after every effect (thrown inside the transaction) rolls everything back as well', async () => {
      await peer();
      const s = await h.seedAndLogin();
      await startOneSession(s, 'read');
      const before = await state(s.adminId);
      await expect(
        h.pdb.transaction(async (tx) => {
          await disablePlatformAdminInTx(tx as never, { adminId: s.adminId });
          throw new Error('late failure');
        }),
      ).rejects.toThrow('late failure');
      const after = await state(s.adminId);
      expect(after.admin.status).toBe('active');
      expect(after.liveRefresh).toHaveLength(before.liveRefresh.length);
      expect(after.activeSessions).toHaveLength(1);
      expect(after.audit.length).toBe(before.audit.length);
    });
  });

  describe('invariants', () => {
    it('refuses to disable the LAST active admin, and a self-disable, leaving no trace (the last-admin scenario runs in a transaction that is rolled back)', async () => {
      const target = await h.seedAdmin();
      class Rollback extends Error {}
      let refused: unknown;
      await expect(
        h.pdb.transaction(async (tx) => {
          // Block concurrent inserts/updates from the parallel integration files for this short transaction, then make `target` the only active admin.
          await tx.execute(sql`lock table platform_admins in share row exclusive mode`);
          await tx.update(schema.platformAdmins).set({ status: 'disabled' }).where(sql`${schema.platformAdmins.id} <> ${target.adminId}`);
          try {
            await disablePlatformAdminInTx(tx as never, { adminId: target.adminId });
          } catch (error) {
            refused = error;
          }
          throw new Rollback();
        }),
      ).rejects.toBeInstanceOf(Rollback);
      expect(refused).toBeInstanceOf(PlatformAdminLifecycleError);
      expect((refused as PlatformAdminLifecycleError).code).toBe('last_active_admin');
      expect((await state(target.adminId)).admin.status).toBe('active');
      const stillActive = await h.login(target.email);
      expect(stillActive.statusCode).toBe(200);

      await peer();
      await expect(disablePlatformAdmin(h.pdb as never, { adminId: target.adminId, declaredOperatorAdminId: target.adminId })).rejects.toMatchObject({ code: 'self_disable' });
      expect((await state(target.adminId)).admin.status).toBe('active');
    });
  });

  describe('operator scripts', () => {
    const databaseDir = path.resolve(__dirname, '../../../../database');
    const tsxCli = createRequire(path.join(databaseDir, 'package.json')).resolve('tsx/cli');
    const run = (script: string, args: string[], env: Record<string, string>): { code: number; output: string } => {
      try {
        const output = execFileSync(process.execPath, [tsxCli, path.join('seeds', script), ...args], {
          cwd: databaseDir,
          env: { PATH: process.env['PATH'] ?? '', ...env },
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: 120_000,
        });
        return { code: 0, output };
      } catch (error) {
        const e = error as { status?: number; stdout?: string; stderr?: string };
        return { code: e.status ?? 1, output: `${e.stdout ?? ''}${e.stderr ?? ''}` };
      }
    };
    const baseEnv = (email: string, password: string): Record<string, string> => ({
      APP_PLATFORM_DATABASE_URL: getAppPlatformDatabaseUrl(),
      PLATFORM_ADMIN_EMAIL: email,
      PLATFORM_ADMIN_PASSWORD: password,
      ARGON2_MEMORY_COST_KIB: '8192',
    });

    it('seed:platform-admin on an ACTIVE admin changes the password and revokes credentials and sessions (and prints no secret)', async () => {
      await peer();
      const s = await h.seedAndLogin();
      await startOneSession(s, 'write');
      const NEW_PASSWORD = 'seed-rotated-very-long-password';
      const result = run('platform-admin.ts', [], baseEnv(s.email, NEW_PASSWORD));
      expect(result.code, result.output).toBe(0);
      expect(result.output).not.toContain(NEW_PASSWORD);
      expect(result.output).not.toContain('argon2');
      expect(result.output).not.toContain(getAppPlatformDatabaseUrl());
      const after = await state(s.adminId);
      expect(after.liveRefresh).toHaveLength(0);
      expect(after.activeSessions).toHaveLength(0);
      expect(after.audit.find((a) => a.actionCode === 'platform_admin.password_changed')).toMatchObject({ actorType: 'system' });
      await expectAccessRejected(s);
      expect((await h.login(s.email, NEW_PASSWORD)).statusCode).toBe(200);
    });

    it('seed:platform-admin on a DISABLED admin refuses (no silent reactivation); with PLATFORM_ADMIN_REENABLE=true it re-enables, changes the password and still demands a new login', async () => {
      await peer();
      const s = await h.seedAndLogin();
      await disablePlatformAdmin(h.pdb as never, { adminId: s.adminId });
      const before = await state(s.adminId);
      const NEW_PASSWORD = 'seed-reenable-very-long-password';

      const refused = run('platform-admin.ts', [], baseEnv(s.email, NEW_PASSWORD));
      expect(refused.code).toBe(1);
      expect(refused.output).toContain('PLATFORM_ADMIN_REENABLE=true');
      const unchanged = await state(s.adminId);
      expect(unchanged.admin.status).toBe('disabled');
      expect(unchanged.admin.passwordHash).toBe(before.admin.passwordHash);
      expect(unchanged.admin.credentialsValidSince.getTime()).toBe(before.admin.credentialsValidSince.getTime());
      expect((await h.login(s.email, NEW_PASSWORD)).statusCode).toBe(401);

      const allowed = run('platform-admin.ts', [], { ...baseEnv(s.email, NEW_PASSWORD), PLATFORM_ADMIN_REENABLE: 'true' });
      expect(allowed.code, allowed.output).toBe(0);
      expect(allowed.output).not.toContain(NEW_PASSWORD);
      const after = await state(s.adminId);
      expect(after.admin.status).toBe('active');
      expect(after.audit.map((a) => a.actionCode)).toEqual(expect.arrayContaining(['platform_admin.disabled', 'platform_admin.enabled', 'platform_admin.password_changed']));
      await expectAccessRejected(s);
      expect((await h.refresh(s)).statusCode).toBe(401);
      expect((await h.login(s.email, NEW_PASSWORD)).statusCode).toBe(200);
    });

    it('platform-admin-lifecycle.ts disable / enable, with the self-disable refusal for a declared operator', async () => {
      await peer();
      const s = await h.seedAndLogin();
      const env = { APP_PLATFORM_DATABASE_URL: getAppPlatformDatabaseUrl(), PLATFORM_ADMIN_EMAIL: s.email };
      const self = run('platform-admin-lifecycle.ts', ['disable'], { ...env, PLATFORM_ADMIN_OPERATOR_EMAIL: s.email });
      expect(self.code).toBe(1);
      expect((await state(s.adminId)).admin.status).toBe('active');
      const noOperator = run('platform-admin-lifecycle.ts', ['disable'], env);
      expect(noOperator.code).toBe(1); // the self-disable control cannot be skipped by omitting the declaration
      expect(noOperator.output).toContain('PLATFORM_ADMIN_OPERATOR_EMAIL');
      const typo = run('platform-admin-lifecycle.ts', ['disable'], { ...env, PLATFORM_ADMIN_OPERATOR_EMAIL: `nobody-${generateId()}@example.com` });
      expect(typo.code).toBe(1); // a mistyped declaration does not silently turn the control off
      expect((await state(s.adminId)).admin.status).toBe('active');
      const operator = await h.seedAdmin();
      const disabled = run('platform-admin-lifecycle.ts', ['disable'], { ...env, PLATFORM_ADMIN_OPERATOR_EMAIL: operator.email });
      expect(disabled.code, disabled.output).toBe(0);
      expect((await state(s.adminId)).admin.status).toBe('disabled');
      expect((await h.login(s.email)).statusCode).toBe(401);
      const enabled = run('platform-admin-lifecycle.ts', ['enable'], env);
      expect(enabled.code, enabled.output).toBe(0);
      expect((await state(s.adminId)).admin.status).toBe('active');
      await expectAccessRejected(s);
      expect((await h.login(s.email)).statusCode).toBe(200);
    });
  });
});
