import { getTableName } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  PlatformAdminLifecycleError,
  changePlatformAdminPasswordInTx,
  disablePlatformAdmin,
  disablePlatformAdminInTx,
  enablePlatformAdminInTx,
  epochMatches,
  lockAdminForShare,
  credentialsVersionOf,
  type PlatformTransaction,
} from './platform-admin-lifecycle.core';

/**
 * Unit spec of the lifecycle core with a SCRIPTED fake transaction: it records every statement (kind, table, lock mode, SET values) in order and answers
 * from a per-statement script. It proves ORDER, lock modes, which statements are issued and the audit shape; it does NOT prove SQL semantics or locking
 * (that is the PostgreSQL integration + concurrency suites in apps/api/test/administration).
 */
interface Op {
  kind: 'select' | 'update' | 'insert';
  table: string;
  lock?: string | undefined;
  set?: Record<string, unknown> | undefined;
  values?: Record<string, unknown> | undefined;
  where?: boolean;
}

function fakeTx(script: (op: Op, index: number) => unknown): { tx: PlatformTransaction; ops: Op[] } {
  const ops: Op[] = [];
  const run = (op: Op): Promise<unknown> => {
    const index = ops.push(op) - 1;
    const result = script(op, index);
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  };
  const chain = (op: Op): unknown => {
    const api: Record<string, unknown> = {
      from: (table: object) => ((op.table = getTableName(table as never)), api),
      where: () => ((op.where = true), api),
      orderBy: () => api,
      for: (mode: string) => ((op.lock = mode), api),
      set: (set: Record<string, unknown>) => ((op.set = set), api),
      returning: () => api,
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => run(op).then(resolve, reject),
    };
    return api;
  };
  const tx = {
    select: () => chain({ kind: 'select', table: '' }),
    update: (table: object) => chain({ kind: 'update', table: getTableName(table as never) }),
    insert: (table: object) => ({
      values: (values: Record<string, unknown>) => run({ kind: 'insert', table: getTableName(table as never), values }),
    }),
  };
  return { tx: tx as unknown as PlatformTransaction, ops };
}

const EPOCH = new Date('2026-12-15T10:00:00.123Z');
const ADMIN = 'admin-a';
const OTHER = 'admin-b';

interface World {
  admins?: Array<{ id: string; status: string }>;
  refresh?: number;
  sessions?: Array<{ id: string; tenantId: string; mode: string }>;
  invitations?: number;
  failOn?: (op: Op) => boolean;
}

/** A tx whose answers are decided by statement SHAPE (table + kind + lock), which is stable for this module. */
function build(w: World): { tx: PlatformTransaction; ops: Op[] } {
  const admins = w.admins ?? [
    { id: ADMIN, status: 'active' },
    { id: OTHER, status: 'active' },
  ];
  let selectIndex = 0;
  return fakeTx((op) => {
    if (w.failOn?.(op)) return new Error('placeholder db failure');
    if (op.kind === 'select' && op.table === 'platform_admins') {
      // The first locking select is "all active admins" (ids), the second is the target row.
      selectIndex += 1;
      if (selectIndex === 1) return admins.filter((a) => a.status === 'active').map((a) => ({ id: a.id }));
      return admins.filter((a) => a.id === targetId).map((a) => ({ ...a, credentialsValidSince: EPOCH }));
    }
    if (op.kind === 'update' && op.table === 'platform_admin_refresh_tokens') return Array.from({ length: w.refresh ?? 0 }, (_, i) => ({ id: `r${i}` }));
    if (op.kind === 'update' && op.table === 'platform_support_sessions') return w.sessions ?? [];
    if (op.kind === 'update' && op.table === 'tenant_admin_invitations') return Array.from({ length: w.invitations ?? 0 }, (_, i) => ({ id: `i${i}` }));
    return [];
  });
}
let targetId = ADMIN;

const kinds = (ops: Op[]): string[] => ops.map((o) => `${o.kind}:${o.table}${o.lock ? `:${o.lock}` : ''}`);
const audits = (ops: Op[]): Array<Record<string, unknown>> => ops.filter((o) => o.kind === 'insert' && o.table === 'audit_log').map((o) => o.values ?? {});

describe('the credentials epoch helpers', () => {
  it('credentialsVersionOf is the epoch in whole milliseconds', () => {
    expect(credentialsVersionOf(EPOCH)).toBe(EPOCH.getTime());
  });
  it.each([
    [new Date(EPOCH.getTime()), true],
    [new Date(EPOCH.getTime() - 1), false],
    [new Date(EPOCH.getTime() + 1), false],
    [null, false],
    [undefined, false],
  ])('epochMatches(%s) -> %s (equality at millisecond precision, NULL never valid)', (issued, expected) => {
    expect(epochMatches(issued as Date | null | undefined, EPOCH)).toBe(expected);
  });
});

describe('lockAdminForShare', () => {
  it('reads the admin row with FOR SHARE (the lock login, refresh and support start rely on)', async () => {
    targetId = ADMIN;
    const { tx, ops } = build({});
    await lockAdminForShare(tx, ADMIN);
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ kind: 'select', table: 'platform_admins', lock: 'share' });
  });
});

describe('disablePlatformAdminInTx', () => {
  it('locks ALL active admins FOR UPDATE first, then the target, then bumps status+epoch, then revokes, ends sessions, revokes invitations, audits', async () => {
    targetId = ADMIN;
    const { tx, ops } = build({ refresh: 2, sessions: [{ id: 's1', tenantId: 't1', mode: 'write' }], invitations: 3 });
    const result = await disablePlatformAdminInTx(tx, { adminId: ADMIN });
    expect(kinds(ops)).toEqual([
      'select:platform_admins:update',
      'select:platform_admins:update',
      'update:platform_admins',
      'update:platform_admin_refresh_tokens',
      'update:platform_support_sessions',
      'insert:audit_log',
      'update:tenant_admin_invitations',
      'insert:audit_log',
    ]);
    expect(ops[2]?.set).toMatchObject({ status: 'disabled' });
    expect(ops[2]?.set?.['credentialsValidSince']).toBeDefined();
    expect(result).toEqual({ adminId: ADMIN, changed: true, revokedRefreshTokens: 2, endedSupportSessions: 1, revokedInvitations: 3 });
  });

  it('audits with actor system and no actor id: one row per ended session (write mode included) with the reason, and one for the disable', async () => {
    targetId = ADMIN;
    const { tx, ops } = build({ sessions: [{ id: 's1', tenantId: 't1', mode: 'write' }] });
    await disablePlatformAdminInTx(tx, { adminId: ADMIN });
    const rows = audits(ops);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row['actorType']).toBe('system');
      expect(row['actorId']).toBeNull();
    }
    expect(rows[0]).toMatchObject({ actionCode: 'support_session.ended', tenantId: 't1', entityId: 's1', beforeState: { status: 'active', mode: 'write' }, afterState: { status: 'ended', reason: 'admin_disabled' } });
    expect(rows[1]).toMatchObject({ actionCode: 'platform_admin.disabled', entityId: ADMIN, tenantId: null });
  });

  it('refuses to disable the LAST active admin (nothing is written)', async () => {
    targetId = ADMIN;
    const { tx, ops } = build({ admins: [{ id: ADMIN, status: 'active' }, { id: OTHER, status: 'disabled' }] });
    await expect(disablePlatformAdminInTx(tx, { adminId: ADMIN })).rejects.toMatchObject({ code: 'last_active_admin' });
    expect(ops.every((o) => o.kind === 'select')).toBe(true);
  });

  it.each([ADMIN, ADMIN.toUpperCase()])('refuses a self-disable (declared operator %s, case-insensitive) before any write', async (declared) => {
    targetId = ADMIN;
    const { tx, ops } = build({});
    await expect(disablePlatformAdminInTx(tx, { adminId: ADMIN, declaredOperatorAdminId: declared })).rejects.toMatchObject({ code: 'self_disable' });
    expect(ops.every((o) => o.kind === 'select')).toBe(true);
  });

  it('a declared operator that is a DIFFERENT admin does not block the disable, and is recorded only as a declaration in the audit', async () => {
    targetId = ADMIN;
    const { tx, ops } = build({});
    await disablePlatformAdminInTx(tx, { adminId: ADMIN, declaredOperatorAdminId: OTHER });
    const last = audits(ops).at(-1);
    expect(last?.['actorType']).toBe('system');
    expect(last?.['afterState']).toMatchObject({ declaredOperatorAdminId: OTHER });
  });

  it('an unknown admin is not_found', async () => {
    targetId = 'nobody';
    const { tx } = build({});
    await expect(disablePlatformAdminInTx(tx, { adminId: 'nobody' })).rejects.toBeInstanceOf(PlatformAdminLifecycleError);
  });

  it('is idempotent: disabling an already disabled admin does NOT bump the epoch or re-stamp, and with nothing live left writes no audit', async () => {
    targetId = OTHER;
    const { tx, ops } = build({ admins: [{ id: ADMIN, status: 'active' }, { id: OTHER, status: 'disabled' }] });
    const result = await disablePlatformAdminInTx(tx, { adminId: OTHER });
    expect(ops.some((o) => o.kind === 'update' && o.table === 'platform_admins')).toBe(false);
    expect(audits(ops)).toHaveLength(0);
    expect(result.changed).toBe(false);
  });

  it('a second disable still closes anything left live (out-of-band status change) and audits that, without touching status or epoch', async () => {
    targetId = OTHER;
    const { tx, ops } = build({ admins: [{ id: ADMIN, status: 'active' }, { id: OTHER, status: 'disabled' }], refresh: 1 });
    const result = await disablePlatformAdminInTx(tx, { adminId: OTHER });
    expect(ops.some((o) => o.kind === 'update' && o.table === 'platform_admins')).toBe(false);
    expect(result).toMatchObject({ changed: true, revokedRefreshTokens: 1 });
    expect(audits(ops).at(-1)).toMatchObject({ actionCode: 'platform_admin.disabled' });
  });

  it('the revocation statements only touch live rows (a WHERE is present) and never set revoked_at back to NULL', async () => {
    targetId = ADMIN;
    const { tx, ops } = build({ refresh: 1, invitations: 1 });
    await disablePlatformAdminInTx(tx, { adminId: ADMIN });
    for (const table of ['platform_admin_refresh_tokens', 'platform_support_sessions', 'tenant_admin_invitations']) {
      const op = ops.find((o) => o.kind === 'update' && o.table === table);
      expect(op?.where, table).toBe(true);
      expect(JSON.stringify(op?.set ?? {}), table).not.toMatch(/null/i);
    }
  });
});

describe('enablePlatformAdminInTx', () => {
  it('re-enables: status active + epoch bump, re-asserts every revocation, audits newLoginRequired, and NEVER sets a revocation back to NULL', async () => {
    targetId = OTHER;
    const { tx, ops } = build({ admins: [{ id: ADMIN, status: 'active' }, { id: OTHER, status: 'disabled' }], refresh: 1, sessions: [{ id: 's9', tenantId: 't1', mode: 'read' }], invitations: 1 });
    const result = await enablePlatformAdminInTx(tx, { adminId: OTHER });
    const statusUpdate = ops.find((o) => o.kind === 'update' && o.table === 'platform_admins');
    expect(statusUpdate?.set).toMatchObject({ status: 'active' });
    expect(statusUpdate?.set?.['credentialsValidSince']).toBeDefined();
    for (const table of ['platform_admin_refresh_tokens', 'platform_support_sessions', 'tenant_admin_invitations']) {
      const updates = ops.filter((o) => o.kind === 'update' && o.table === table);
      expect(updates.length, table).toBeGreaterThan(0);
      // EVERY update on these tables (not just the first): none may clear a revocation / end timestamp.
      for (const op of updates) expect(JSON.stringify(op.set ?? {}), table).not.toMatch(/"(revokedAt|endedAt)":null/);
    }
    expect(ops.filter((o) => o.kind === 'update' && o.table === 'platform_admin_refresh_tokens')).toHaveLength(1);
    expect(audits(ops).at(-1)).toMatchObject({ actionCode: 'platform_admin.enabled', actorType: 'system', afterState: { status: 'active', newLoginRequired: true } });
    expect(audits(ops).find((a) => a['actionCode'] === 'support_session.ended')).toMatchObject({ afterState: { reason: 'admin_enabled' } });
    expect(result.changed).toBe(true);
  });

  it('enabling an already ACTIVE admin is a no-op: no write, no logout', async () => {
    targetId = ADMIN;
    const { tx, ops } = build({});
    const result = await enablePlatformAdminInTx(tx, { adminId: ADMIN });
    expect(result.changed).toBe(false);
    expect(ops.every((o) => o.kind === 'select')).toBe(true);
  });

  it('an unknown admin is not_found', async () => {
    targetId = 'nobody';
    const { tx } = build({});
    await expect(enablePlatformAdminInTx(tx, { adminId: 'nobody' })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('changePlatformAdminPasswordInTx', () => {
  it('updates the hash and the epoch, closes refresh tokens and sessions AND revokes the pending invitations the admin issued (R1), and audits without the hash', async () => {
    targetId = ADMIN;
    const { tx, ops } = build({ refresh: 2, sessions: [{ id: 's1', tenantId: 't1', mode: 'write' }], invitations: 5 });
    const result = await changePlatformAdminPasswordInTx(tx, { adminId: ADMIN, passwordHash: 'HASH-PLACEHOLDER', fullName: 'N' });
    const update = ops.find((o) => o.kind === 'update' && o.table === 'platform_admins');
    expect(update?.set).toMatchObject({ passwordHash: 'HASH-PLACEHOLDER', fullName: 'N' });
    expect(update?.set?.['credentialsValidSince']).toBeDefined();
    const invitationOps = ops.filter((o) => o.table === 'tenant_admin_invitations');
    expect(invitationOps).toHaveLength(1);
    expect(invitationOps[0]).toMatchObject({ kind: 'update', set: { status: 'revoked' } });
    expect(ops.indexOf(invitationOps[0]!)).toBeGreaterThan(ops.indexOf(update!)); // after the admin row is locked and updated: admin first, invitations after
    expect(result).toMatchObject({ revokedRefreshTokens: 2, endedSupportSessions: 1, revokedInvitations: 5 });
    const rows = audits(ops);
    expect(rows.at(-1)).toMatchObject({ actionCode: 'platform_admin.password_changed', actorType: 'system', actorId: null });
    expect(JSON.stringify(rows)).not.toContain('HASH-PLACEHOLDER');
    expect(rows.find((r) => r['actionCode'] === 'support_session.ended')).toMatchObject({ afterState: { reason: 'password_changed' } });
  });

  it('does not touch the name when none is given', async () => {
    targetId = ADMIN;
    const { tx, ops } = build({});
    await changePlatformAdminPasswordInTx(tx, { adminId: ADMIN, passwordHash: 'h' });
    expect(ops.find((o) => o.kind === 'update' && o.table === 'platform_admins')?.set).not.toHaveProperty('fullName');
  });
});

describe('atomicity: a database error propagates out of the transaction callback (the wrapper lets the driver roll back)', () => {
  it.each(['platform_admin_refresh_tokens', 'platform_support_sessions', 'tenant_admin_invitations', 'audit_log'])('a failure on %s rejects the whole disable', async (table) => {
    targetId = ADMIN;
    const { tx } = build({ refresh: 1, sessions: [{ id: 's1', tenantId: 't1', mode: 'read' }], invitations: 1, failOn: (op) => op.table === table });
    await expect(disablePlatformAdminInTx(tx, { adminId: ADMIN })).rejects.toThrow('placeholder db failure');
  });

  it('the wrapper runs everything inside db.transaction and re-throws, so no partial effect can be committed', async () => {
    targetId = ADMIN;
    const { tx } = build({ refresh: 1, failOn: (op) => op.table === 'audit_log' });
    let committed = false;
    const db = {
      transaction: async (fn: (t: PlatformTransaction) => Promise<unknown>) => {
        const out = await fn(tx); // would only reach here on success
        committed = true;
        return out;
      },
    };
    await expect(disablePlatformAdmin(db as never, { adminId: ADMIN })).rejects.toThrow('placeholder db failure');
    expect(committed).toBe(false);
  });
});
