import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PlatformSupportSessionsService } from './platform-support-sessions.service';

/**
 * WSR-H6 U1c / ADR-0036 addendum — `start` must refuse an inactive platform admin BEFORE doing anything.
 * Mock-based unit tests of the ordering and the decision only: they are NOT evidence of how PostgreSQL
 * behaves, and no HTTP/DI-level run backs them.
 */
const ACTOR = '0190a2c4-7b1e-7c3a-9f10-2d4e5f607183';
const TENANT = '0190a2c4-7b1e-7c3a-9f10-2d4e5f607182';
const NOT_ACTIVE_MESSAGE = 'Platform admin access is not active.';
const META = { actorId: ACTOR, correlationId: 'corr-1', ipAddress: '203.0.113.7' };

const SESSION = {
  id: 'session-new',
  platformAdminId: ACTOR,
  tenantId: TENANT,
  mode: 'write',
  reason: 'checking a ticket',
  status: 'active',
  startedAt: new Date('2026-01-01T00:00:00Z'),
  expiresAt: new Date('2026-01-01T00:30:00Z'),
  endedAt: null,
};
const PREVIOUS = { ...SESSION, id: 'session-old', tenantId: 'other-tenant', status: 'ended' };

function build() {
  const sessionsRepository = {
    endActiveForAdmin: vi.fn().mockResolvedValue(PREVIOUS),
    create: vi.fn().mockResolvedValue(SESSION),
    findActiveForAdmin: vi.fn().mockResolvedValue(SESSION),
    markExpiredIfStale: vi.fn().mockResolvedValue(undefined),
  };
  const tenantsPlatformRepository = { findById: vi.fn().mockResolvedValue({ id: TENANT, status: 'active' }) };
  const platformAuditLogService = { record: vi.fn().mockResolvedValue(undefined) };
  const platformAdminsRepository = { findById: vi.fn().mockResolvedValue({ id: ACTOR, status: 'active' }) };
  const service = new PlatformSupportSessionsService(
    sessionsRepository as never,
    tenantsPlatformRepository as never,
    platformAuditLogService as never,
    platformAdminsRepository as never,
    { supportSessionTtlSeconds: 1800 } as never,
  );
  return { service, sessionsRepository, tenantsPlatformRepository, platformAuditLogService, platformAdminsRepository };
}

describe('PlatformSupportSessionsService.start — WSR-H6 U1c live admin status', () => {
  let m: ReturnType<typeof build>;
  beforeEach(() => {
    m = build();
  });

  function expectNothingDone(): void {
    expect(m.tenantsPlatformRepository.findById).not.toHaveBeenCalled();
    expect(m.sessionsRepository.endActiveForAdmin).not.toHaveBeenCalled();
    expect(m.sessionsRepository.create).not.toHaveBeenCalled();
    expect(m.platformAuditLogService.record).not.toHaveBeenCalled();
  }

  it('active admin: ends the previous session, creates the new one and audits both, in that order', async () => {
    const result = await m.service.start(TENANT, 'write', 'checking a ticket', META);

    expect(result).toBe(SESSION);
    expect(m.sessionsRepository.endActiveForAdmin.mock.calls).toEqual([[ACTOR]]);
    expect(m.sessionsRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ platformAdminId: ACTOR, tenantId: TENANT, mode: 'write', reason: 'checking a ticket' }),
    );
    expect(m.platformAuditLogService.record.mock.calls.map(([e]) => (e as { actionCode: string }).actionCode)).toEqual([
      'support_session.ended',
      'support_session.started',
    ]);
    expect(m.platformAuditLogService.record).toHaveBeenCalledWith(expect.objectContaining({ actorId: ACTOR, tenantId: TENANT, entityId: SESSION.id }));
  });

  it('the status lookup receives exactly meta.actorId (a platform_admins id, never reinterpreted)', async () => {
    await m.service.start(TENANT, 'read', 'r', META);
    expect(m.platformAdminsRepository.findById.mock.calls).toEqual([[ACTOR]]);
  });

  it('the status check is the first thing start does: it precedes the tenant lookup and every mutation', async () => {
    await m.service.start(TENANT, 'write', 'r', META);
    const statusAt = m.platformAdminsRepository.findById.mock.invocationCallOrder[0]!;
    for (const later of [
      m.tenantsPlatformRepository.findById,
      m.sessionsRepository.endActiveForAdmin,
      m.sessionsRepository.create,
      m.platformAuditLogService.record,
    ]) {
      expect(statusAt).toBeLessThan(later.mock.invocationCallOrder[0]!);
    }
  });

  const INACTIVE: Array<[string, (repo: { findById: ReturnType<typeof vi.fn> }) => void]> = [
    ['disabled', (repo) => repo.findById.mockResolvedValue({ id: ACTOR, status: 'disabled' })],
    ['missing', (repo) => repo.findById.mockResolvedValue(undefined)],
    ['unexpected status "suspended"', (repo) => repo.findById.mockResolvedValue({ id: ACTOR, status: 'suspended' })],
    ['empty status', (repo) => repo.findById.mockResolvedValue({ id: ACTOR, status: '' })],
    ['status lookup error (fail closed)', (repo) => repo.findById.mockRejectedValue(new Error('db down: secret-host'))],
  ];

  it.each(INACTIVE)('admin %s: the same 403, and no tenant lookup, no session ended or created, no audit', async (_label, arrange) => {
    arrange(m.platformAdminsRepository);

    const error = await m.service.start(TENANT, 'write', 'r', META).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as ForbiddenException).message).toBe(NOT_ACTIVE_MESSAGE);
    expect(m.platformAdminsRepository.findById.mock.calls).toEqual([[ACTOR]]);
    expectNothingDone();
  });

  it('a lookup error is never echoed back to the caller', async () => {
    m.platformAdminsRepository.findById.mockRejectedValue(new Error('db down: secret-host'));
    const error = await m.service.start(TENANT, 'write', 'r', META).catch((e: unknown) => e);
    expect(JSON.stringify((error as ForbiddenException).getResponse())).not.toContain('secret-host');
  });

  it('inactive admin + nonexistent tenant: the admin 403 wins and the tenant is not even looked up (no 404)', async () => {
    m.platformAdminsRepository.findById.mockResolvedValue({ id: ACTOR, status: 'disabled' });
    m.tenantsPlatformRepository.findById.mockResolvedValue(undefined);

    const error = await m.service.start(TENANT, 'write', 'r', META).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ForbiddenException);
    expect(error).not.toBeInstanceOf(NotFoundException);
    expectNothingDone();
  });

  it('active admin + nonexistent tenant: still the existing 404, before any mutation (behaviour unchanged)', async () => {
    m.tenantsPlatformRepository.findById.mockResolvedValue(undefined);

    await expect(m.service.start(TENANT, 'write', 'r', META)).rejects.toBeInstanceOf(NotFoundException);

    expect(m.sessionsRepository.endActiveForAdmin).not.toHaveBeenCalled();
    expect(m.sessionsRepository.create).not.toHaveBeenCalled();
  });

  it('re-reads the status on every start: disabling between two starts blocks the second', async () => {
    m.platformAdminsRepository.findById
      .mockResolvedValueOnce({ id: ACTOR, status: 'active' })
      .mockResolvedValueOnce({ id: ACTOR, status: 'disabled' });

    await expect(m.service.start(TENANT, 'read', 'r', META)).resolves.toBe(SESSION);
    await expect(m.service.start(TENANT, 'read', 'r', META)).rejects.toBeInstanceOf(ForbiddenException);

    expect(m.platformAdminsRepository.findById).toHaveBeenCalledTimes(2);
    expect(m.sessionsRepository.create).toHaveBeenCalledTimes(1);
  });
});

describe('PlatformSupportSessionsService.current / end — still allowed for a disabled admin (owner decision D3)', () => {
  let m: ReturnType<typeof build>;
  beforeEach(() => {
    m = build();
    m.platformAdminsRepository.findById.mockResolvedValue({ id: ACTOR, status: 'disabled' });
  });

  it('endCurrent closes the admin\'s own session and audits it, without reading the admin status', async () => {
    const ended = await m.service.endCurrent(META);

    expect(ended).toBe(PREVIOUS);
    expect(m.sessionsRepository.endActiveForAdmin.mock.calls).toEqual([[ACTOR]]);
    expect(m.platformAuditLogService.record).toHaveBeenCalledWith(
      expect.objectContaining({ actionCode: 'support_session.ended', actorId: ACTOR, afterState: expect.objectContaining({ reason: 'admin_exit' }) }),
    );
    expect(m.platformAdminsRepository.findById).not.toHaveBeenCalled();
  });

  it('endCurrent with no active session is a quiet no-op', async () => {
    m.sessionsRepository.endActiveForAdmin.mockResolvedValue(undefined);
    await expect(m.service.endCurrent(META)).resolves.toBeUndefined();
    expect(m.platformAuditLogService.record).not.toHaveBeenCalled();
    expect(m.platformAdminsRepository.findById).not.toHaveBeenCalled();
  });

  it('getCurrent returns the admin\'s own session (after converging stale rows), without reading the admin status', async () => {
    const current = await m.service.getCurrent(ACTOR);

    expect(current).toBe(SESSION);
    expect(m.sessionsRepository.markExpiredIfStale.mock.calls).toEqual([[ACTOR]]);
    expect(m.sessionsRepository.findActiveForAdmin.mock.calls).toEqual([[ACTOR]]);
    expect(m.platformAdminsRepository.findById).not.toHaveBeenCalled();
  });
});
