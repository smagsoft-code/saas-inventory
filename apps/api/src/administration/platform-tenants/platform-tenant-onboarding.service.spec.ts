import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PlatformTenantOnboardingService } from './platform-tenant-onboarding.service';

/**
 * FASE 19 B1b A2 — unit tests with every dependency mocked. They pin the ORDER and the WIRING of the controls (early check before provisioning, FOR SHARE + status/epoch
 * re-check inside ONE transaction, supersede + create on that same executor, compensation when the locked check refuses). That the lock really serialises against a
 * concurrent disable is proven against real PostgreSQL in test/administration/platform-admin-lifecycle.residuals.integration.test.ts, never here.
 */
vi.mock('../../database/tenant-context', () => ({
  withTenantTransaction: vi.fn(async (_tenantId: string, fn: (tx: unknown) => unknown) => fn({})),
}));

const EPOCH = new Date('2026-12-15T12:00:00.123Z');
const ACTIVE_ADMIN = { id: 'admin-1', email: 'root@example.com', passwordHash: 'x', fullName: 'Root', status: 'active', credentialsValidSince: EPOCH, createdAt: new Date() };
const META = { actorId: 'admin-1', correlationId: 'corr', ipAddress: '127.0.0.1', credentialsVersion: EPOCH.getTime() };
const DTO = { companyName: 'Acme', adminEmail: 'owner@example.com', adminFullName: 'Owner' };
const TENANT = { id: 'tenant-1', name: 'Acme', slug: 'acme', status: 'active' };

function build() {
  const tx = { marker: 'tx' };
  const order: string[] = [];
  const tenantProvisioningService = { provision: vi.fn(async () => (order.push('provision'), { tenantId: 'tenant-1', userId: 'user-1' })) };
  const identityProvisioningService = {
    resolveOrCreatePendingIdentity: vi.fn().mockResolvedValue({ identityId: 'identity-1', status: 'pending_credential' }),
    linkMembership: vi.fn().mockResolvedValue(undefined),
  };
  const invitationsRepository = {
    findLatestForTenant: vi.fn(),
    revoke: vi.fn(async () => (order.push('revoke'), { id: 'inv-old' })),
    create: vi.fn(async () => (order.push('create'), { id: 'inv-new' })),
  };
  const invitationTokenService = { generate: vi.fn().mockReturnValue({ token: 'raw', tokenHash: 'hash', expiresAt: new Date(Date.now() + 1000) }) };
  const tenantsPlatformRepository = { findById: vi.fn().mockResolvedValue(TENANT), markSuspended: vi.fn(async () => (order.push('compensate'), undefined)) };
  const usersRepository = { softDelete: vi.fn().mockResolvedValue(undefined) };
  const platformAuditLogService = { record: vi.fn().mockResolvedValue(undefined) };
  const platformAdminsRepository = {
    findById: vi.fn(async () => (order.push('early-check'), ACTIVE_ADMIN as typeof ACTIVE_ADMIN | undefined)),
    lockForShare: vi.fn(async () => (order.push('lock'), ACTIVE_ADMIN as typeof ACTIVE_ADMIN | undefined)),
  };
  const state = { committed: 0, rolledBack: 0 };
  const platformDb = {
    transaction: vi.fn(async (fn: (t: unknown) => Promise<unknown>) => {
      try {
        const result = await fn(tx);
        state.committed += 1;
        return result;
      } catch (error) {
        state.rolledBack += 1;
        throw error;
      }
    }),
  };
  const service = new PlatformTenantOnboardingService(
    tenantProvisioningService as never,
    identityProvisioningService as never,
    invitationsRepository as never,
    invitationTokenService as never,
    tenantsPlatformRepository as never,
    usersRepository as never,
    platformAuditLogService as never,
    platformAdminsRepository as never,
    platformDb as never,
  );
  return { service, tx, order, state, tenantProvisioningService, identityProvisioningService, invitationsRepository, tenantsPlatformRepository, usersRepository, platformAdminsRepository, platformDb };
}

describe('PlatformTenantOnboardingService — B1b A2 (invitation issuance vs the issuing admin)', () => {
  let m: ReturnType<typeof build>;
  beforeEach(() => {
    m = build();
  });

  describe('createTenant', () => {
    it('checks the issuer BEFORE provisioning anything, then locks FOR SHARE and inserts on the SAME transaction', async () => {
      const result = await m.service.createTenant(DTO as never, META);
      expect(result.invitation?.rawToken).toBe('raw');
      expect(m.order).toEqual(['early-check', 'provision', 'lock', 'create']);
      expect(m.platformAdminsRepository.lockForShare).toHaveBeenCalledWith(m.tx, 'admin-1');
      expect(m.invitationsRepository.create).toHaveBeenCalledWith(expect.objectContaining({ createdBy: 'admin-1', tenantId: 'tenant-1' }), m.tx);
    });

    it.each([
      ['a disabled issuer', { ...ACTIVE_ADMIN, status: 'disabled' }],
      ['a missing issuer', undefined],
      ['an issuer whose epoch moved (disable/enable/password change)', { ...ACTIVE_ADMIN, credentialsValidSince: new Date(EPOCH.getTime() + 1) }],
    ])('early check refuses %s: 403, NOTHING is provisioned, nothing to compensate', async (_l, row) => {
      m.platformAdminsRepository.findById.mockResolvedValue(row);
      await expect(m.service.createTenant(DTO as never, META)).rejects.toBeInstanceOf(ForbiddenException);
      expect(m.tenantProvisioningService.provision).not.toHaveBeenCalled();
      expect(m.tenantsPlatformRepository.markSuspended).not.toHaveBeenCalled();
      expect(m.invitationsRepository.create).not.toHaveBeenCalled();
    });

    it('a request without a credentials epoch is refused before provisioning (fail closed)', async () => {
      await expect(m.service.createTenant(DTO as never, { ...META, credentialsVersion: undefined })).rejects.toBeInstanceOf(ForbiddenException);
      expect(m.tenantProvisioningService.provision).not.toHaveBeenCalled();
    });

    it.each([
      ['disabled between the early check and the lock', { ...ACTIVE_ADMIN, status: 'disabled' }],
      ['gone', undefined],
      ['epoch moved between the early check and the lock', { ...ACTIVE_ADMIN, credentialsValidSince: new Date(EPOCH.getTime() + 1) }],
    ])('the LOCKED check refuses an issuer %s: 403, no invitation row, the existing compensation runs (tenant suspended, user soft-deleted), transaction rolled back', async (_l, row) => {
      m.platformAdminsRepository.lockForShare.mockResolvedValue(row);
      await expect(m.service.createTenant(DTO as never, META)).rejects.toBeInstanceOf(ForbiddenException);
      expect(m.invitationsRepository.create).not.toHaveBeenCalled();
      expect(m.tenantsPlatformRepository.markSuspended).toHaveBeenCalledTimes(1);
      expect(m.tenantsPlatformRepository.markSuspended).toHaveBeenCalledWith('tenant-1');
      expect(m.usersRepository.softDelete).toHaveBeenCalledTimes(1);
      expect(m.state).toEqual({ committed: 0, rolledBack: 1 });
    });

    it('an already-active identity needs no invitation: no lock, no insert (unchanged behaviour)', async () => {
      m.identityProvisioningService.resolveOrCreatePendingIdentity.mockResolvedValue({ identityId: 'identity-1', status: 'active' });
      const result = await m.service.createTenant(DTO as never, META);
      expect(result.identityReused).toBe(true);
      expect(m.platformAdminsRepository.lockForShare).not.toHaveBeenCalled();
      expect(m.invitationsRepository.create).not.toHaveBeenCalled();
    });

    it('a disabled identity still compensates and conflicts (unchanged behaviour)', async () => {
      m.identityProvisioningService.resolveOrCreatePendingIdentity.mockResolvedValue({ identityId: 'identity-1', status: 'disabled' });
      await expect(m.service.createTenant(DTO as never, META)).rejects.toBeInstanceOf(ConflictException);
      expect(m.tenantsPlatformRepository.markSuspended).toHaveBeenCalledTimes(1);
    });
  });

  describe('resendInvitation', () => {
    const LATEST = { id: 'inv-old', status: 'sent', identityId: 'identity-1', userId: 'user-1' };

    it('locks FOR SHARE, then supersedes the live invitation AND creates the new one on the SAME transaction, in that order', async () => {
      m.invitationsRepository.findLatestForTenant.mockResolvedValue(LATEST);
      await m.service.resendInvitation('tenant-1', META);
      expect(m.order).toEqual(['lock', 'revoke', 'create']);
      expect(m.platformDb.transaction).toHaveBeenCalledTimes(1);
      expect(m.invitationsRepository.revoke).toHaveBeenCalledWith('inv-old', m.tx);
      expect(m.invitationsRepository.create).toHaveBeenCalledWith(expect.anything(), m.tx);
      expect(m.state).toEqual({ committed: 1, rolledBack: 0 });
    });

    it.each([
      ['disabled', { ...ACTIVE_ADMIN, status: 'disabled' }],
      ['gone', undefined],
      ['stale epoch', { ...ACTIVE_ADMIN, credentialsValidSince: new Date(EPOCH.getTime() + 1) }],
    ])('an issuer that is %s: 403 BEFORE any write — the previous invitation is not revoked and no new one is created', async (_l, row) => {
      m.invitationsRepository.findLatestForTenant.mockResolvedValue(LATEST);
      m.platformAdminsRepository.lockForShare.mockResolvedValue(row);
      await expect(m.service.resendInvitation('tenant-1', META)).rejects.toBeInstanceOf(ForbiddenException);
      expect(m.invitationsRepository.revoke).not.toHaveBeenCalled();
      expect(m.invitationsRepository.create).not.toHaveBeenCalled();
      expect(m.state).toEqual({ committed: 0, rolledBack: 1 });
    });

    it('without a credentials epoch the resend is refused (fail closed)', async () => {
      m.invitationsRepository.findLatestForTenant.mockResolvedValue(LATEST);
      await expect(m.service.resendInvitation('tenant-1', { ...META, credentialsVersion: undefined })).rejects.toBeInstanceOf(ForbiddenException);
      expect(m.invitationsRepository.create).not.toHaveBeenCalled();
    });

    it('resending after an already-expired / revoked invitation creates one without superseding anything', async () => {
      m.invitationsRepository.findLatestForTenant.mockResolvedValue({ ...LATEST, status: 'revoked' });
      await m.service.resendInvitation('tenant-1', META);
      expect(m.invitationsRepository.revoke).not.toHaveBeenCalled();
      expect(m.invitationsRepository.create).toHaveBeenCalledTimes(1);
    });

    it('keeps the existing refusals: no invitation (404), already accepted (409)', async () => {
      m.invitationsRepository.findLatestForTenant.mockResolvedValue(undefined);
      await expect(m.service.resendInvitation('tenant-1', META)).rejects.toBeInstanceOf(NotFoundException);
      m.invitationsRepository.findLatestForTenant.mockResolvedValue({ ...LATEST, status: 'accepted' });
      await expect(m.service.resendInvitation('tenant-1', META)).rejects.toBeInstanceOf(ConflictException);
      expect(m.platformDb.transaction).not.toHaveBeenCalled();
    });
  });
});
