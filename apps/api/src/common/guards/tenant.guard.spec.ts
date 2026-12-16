import type { ExecutionContext } from '@nestjs/common';
import { ForbiddenException } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withTenantTransaction } from '../../database/tenant-context';
import { loadEffectivePermissions } from '../permissions/load-effective-permissions';
import { TenantGuard } from './tenant.guard';

/**
 * 016-C / ADR-0033: TenantGuard now runs ONE live cross-tenant check per request —
 * `TenantMembershipsRepository.findActiveForIdentityAndTenant(identityId, tenantId)` — which
 * returns a row only when the `(identityId, tenantId)` membership is `active` AND `tenants.status`
 * / `identities.status` / `users.status` are all `active` and the user is not soft-deleted. This
 * folds in PROMPT 011-A (tenant status) + 011-B (user status) and extends the same
 * revoke-without-waiting-for-JWT-expiry guarantee to identity + membership status. The full
 * HTTP-level proofs against real PostgreSQL live in test/auth/identity-auth.integration.test.ts
 * and test/administration/{tenant-suspension,user-status}.integration.test.ts.
 */
vi.mock('../../database/tenant-context', () => ({
  withTenantTransaction: vi.fn(async (_tenantId: string, fn: (tx: unknown) => unknown) => fn({})),
}));
vi.mock('../permissions/load-effective-permissions', () => ({
  loadEffectivePermissions: vi.fn().mockResolvedValue(['products.view']),
}));

const HANDLER = Symbol('handler');
const CLASS = Symbol('class');

function contextFor(
  request: Record<string, unknown>,
  flags: {
    isPublic?: boolean;
    isPlatformOnly?: boolean;
    /** `@AllowInactivePlatformAdmin()` present on the handler. */
    allowInactiveOnHandler?: boolean;
    /** The same marker present on the controller class only — it must be IGNORED (handler-only read). */
    allowInactiveOnClass?: boolean;
  } = {},
): { context: ExecutionContext; reflector: Reflector } {
  const reflector = {
    getAllAndOverride: (key: string, targets: unknown[] = []) => {
      if (key === 'isPublic') return flags.isPublic ?? false;
      if (key === 'isPlatformOnly') return flags.isPlatformOnly ?? false;
      if (key === 'allowInactivePlatformAdmin') {
        // Faithful to Reflect metadata lookup: the marker is only "seen" on the targets the guard actually asks for.
        const seenOnHandler = flags.allowInactiveOnHandler === true && targets.includes(HANDLER);
        const seenOnClass = flags.allowInactiveOnClass === true && targets.includes(CLASS);
        return seenOnHandler || seenOnClass ? true : undefined;
      }
      return undefined;
    },
  } as unknown as Reflector;
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => HANDLER,
    getClass: () => CLASS,
  } as unknown as ExecutionContext;
  return { context, reflector };
}

const PRINCIPAL = { userId: 'user-1', identityId: 'identity-1', tenantId: 'tenant-1', tenantSlug: 'acme' };
const ACTIVE_MEMBERSHIP = {
  membershipId: 'm-1',
  identityId: 'identity-1',
  tenantId: 'tenant-1',
  tenantName: 'Acme',
  tenantSlug: 'acme',
  userId: 'user-1',
};

// B1b: the admin's credentials epoch and the `cv` claim a valid token carries (equal), shared by every fixture below.
const EPOCH = new Date('2026-12-15T12:00:00.123Z');
const EPOCH_MS = EPOCH.getTime();

describe('TenantGuard', () => {
  let membershipsRepository: { findActiveForIdentityAndTenant: ReturnType<typeof vi.fn> };
  let supportSessionsRepository: { findActiveForAdmin: ReturnType<typeof vi.fn> };
  let tenantsPlatformRepository: { findById: ReturnType<typeof vi.fn> };
  let platformAdminsRepository: { findById: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    platformAdminsRepository = { findById: vi.fn().mockResolvedValue({ id: 'admin-1', credentialsValidSince: EPOCH, status: 'active' }) };
    membershipsRepository = { findActiveForIdentityAndTenant: vi.fn().mockResolvedValue(ACTIVE_MEMBERSHIP) };
    supportSessionsRepository = { findActiveForAdmin: vi.fn().mockResolvedValue(undefined) };
    tenantsPlatformRepository = { findById: vi.fn().mockResolvedValue(undefined) };
  });

  function buildGuard(reflector: Reflector): TenantGuard {
    return new TenantGuard(
      reflector,
      membershipsRepository as never,
      supportSessionsRepository as never,
      tenantsPlatformRepository as never,
      platformAdminsRepository as never,
    );
  }

  describe('WSR-H6 U1 — live platform-admin status on support read-through requests', () => {
    const SESSION = {
      credentialsValidSince: EPOCH,
      id: 'session-1',
      platformAdminId: 'admin-1',
      tenantId: 'tenant-1',
      mode: 'read',
      reason: 'r',
      startedAt: new Date('2026-01-01T00:00:00Z'),
      expiresAt: new Date('2026-01-01T00:30:00Z'),
    };
    const TENANT = { id: 'tenant-1', slug: 'acme', status: 'active' };
    const NOT_ACTIVE_MESSAGE = 'Platform admin access is not active.';
    const supportGet = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
      platformPrincipal: { adminId: 'admin-1', credentialsVersion: EPOCH_MS },
      method: 'GET',
      ...extra,
    });

    beforeEach(() => {
      vi.mocked(withTenantTransaction).mockClear();
      vi.mocked(loadEffectivePermissions).mockClear();
      supportSessionsRepository.findActiveForAdmin.mockResolvedValue(SESSION);
      tenantsPlatformRepository.findById.mockResolvedValue(TENANT);
    });

    /** Nothing downstream of the status check may have run: no tenant-user/RBAC resolution, no session or tenant read, no support context. */
    function expectNothingResolved(request: Record<string, unknown>): void {
      expect(membershipsRepository.findActiveForIdentityAndTenant).not.toHaveBeenCalled();
      expect(loadEffectivePermissions).not.toHaveBeenCalled();
      expect(withTenantTransaction).not.toHaveBeenCalled();
      expect(supportSessionsRepository.findActiveForAdmin).not.toHaveBeenCalled();
      expect(tenantsPlatformRepository.findById).not.toHaveBeenCalled();
      expect(request['supportSession']).toBeUndefined();
      expect(request['tenantContext']).toBeUndefined();
    }

    it('active admin + valid session: continues; the status is read once, by admin id, BEFORE the session', async () => {
      const request = supportGet();
      const { context, reflector } = contextFor(request);

      await expect(buildGuard(reflector).canActivate(context)).resolves.toBe(true);

      expect(platformAdminsRepository.findById.mock.calls).toEqual([['admin-1']]);
      expect(platformAdminsRepository.findById.mock.invocationCallOrder[0]).toBeLessThan(
        supportSessionsRepository.findActiveForAdmin.mock.invocationCallOrder[0]!,
      );
      expect(request['supportSession']).toMatchObject({ supportSessionId: 'session-1', tenantId: 'tenant-1', mode: 'read' });
      expect(request['tenantContext']).toMatchObject({ tenantId: 'tenant-1', tenantSlug: 'acme', permissions: [] });
    });

    const DENIED: Array<[string, (repo: { findById: ReturnType<typeof vi.fn> }) => void]> = [
      ['disabled', (repo) => repo.findById.mockResolvedValue({ id: 'admin-1', credentialsValidSince: EPOCH, status: 'disabled' })],
      ['missing', (repo) => repo.findById.mockResolvedValue(undefined)],
      ['unexpected status "suspended"', (repo) => repo.findById.mockResolvedValue({ id: 'admin-1', credentialsValidSince: EPOCH, status: 'suspended' })],
      ['empty status', (repo) => repo.findById.mockResolvedValue({ id: 'admin-1', credentialsValidSince: EPOCH, status: '' })],
      ['status lookup error (fail closed)', (repo) => repo.findById.mockRejectedValue(new Error('db down: secret-host'))],
    ];

    it.each(DENIED)('admin %s: 403 and nothing downstream runs (no membership, RBAC, transaction, session or tenant read)', async (_label, arrange) => {
      arrange(platformAdminsRepository);
      const request = supportGet();
      const { context, reflector } = contextFor(request);

      const error = await buildGuard(reflector).canActivate(context).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).message).toBe(NOT_ACTIVE_MESSAGE);
      expect(platformAdminsRepository.findById).toHaveBeenCalledTimes(1);
      expectNothingResolved(request);
    });

    it('a lookup error is never echoed back to the caller', async () => {
      platformAdminsRepository.findById.mockRejectedValue(new Error('db down: secret-host'));
      const { context, reflector } = contextFor(supportGet());
      const error = await buildGuard(reflector).canActivate(context).catch((e: unknown) => e);
      expect(JSON.stringify((error as ForbiddenException).getResponse())).not.toContain('secret-host');
    });

    it('re-reads the status on successive requests: disabling between two requests blocks the second', async () => {
      platformAdminsRepository.findById
        .mockResolvedValueOnce({ id: 'admin-1', credentialsValidSince: EPOCH, status: 'active' })
        .mockResolvedValueOnce({ id: 'admin-1', credentialsValidSince: EPOCH, status: 'disabled' });
      const guard = buildGuard(contextFor({}).reflector);

      await expect(guard.canActivate(contextFor(supportGet()).context)).resolves.toBe(true);
      const second = supportGet();
      await expect(guard.canActivate(contextFor(second).context)).rejects.toBeInstanceOf(ForbiddenException);

      expect(platformAdminsRepository.findById).toHaveBeenCalledTimes(2);
      expect(supportSessionsRepository.findActiveForAdmin).toHaveBeenCalledTimes(1); // only the first request got past the check
      expect(second['supportSession']).toBeUndefined();
    });

    it('identity separation: the admin id goes to platform_admins (and keys the support session), never to a tenant user/membership/RBAC lookup', async () => {
      const request = supportGet();
      const { context, reflector } = contextFor(request);

      await buildGuard(reflector).canActivate(context);

      expect(platformAdminsRepository.findById.mock.calls).toEqual([['admin-1']]);
      expect(supportSessionsRepository.findActiveForAdmin.mock.calls).toEqual([['admin-1']]);
      // Tenant-side lookups, which take a users.id / identities.id, are never reached with it.
      expect(membershipsRepository.findActiveForIdentityAndTenant).not.toHaveBeenCalled();
      expect(loadEffectivePermissions).not.toHaveBeenCalled();
      expect(withTenantTransaction).not.toHaveBeenCalled();
      // Current behaviour, pinned as-is and NOT as a desirable contract: the support context carries the admin id as a sentinel and no permissions.
      expect(request['tenantContext']).toMatchObject({ userId: 'admin-1', identityId: 'admin-1', permissions: [] });
    });

    it('ignores any client-supplied tenant id: the guard never reads params/query/headers, so the check and the tenant come from the verified principal and the session', async () => {
      const spoof = { params: { tenantId: 'not-a-uuid' }, query: { tenantId: 'other-tenant' }, headers: { 'x-tenant-id': 'other-tenant' } };

      platformAdminsRepository.findById.mockResolvedValue({ id: 'admin-1', credentialsValidSince: EPOCH, status: 'disabled' });
      const denied = supportGet(spoof);
      await expect(buildGuard(contextFor(denied).reflector).canActivate(contextFor(denied).context)).rejects.toBeInstanceOf(ForbiddenException);
      expectNothingResolved(denied);

      platformAdminsRepository.findById.mockResolvedValue({ id: 'admin-1', credentialsValidSince: EPOCH, status: 'active' });
      const allowed = supportGet(spoof);
      await expect(buildGuard(contextFor(allowed).reflector).canActivate(contextFor(allowed).context)).resolves.toBe(true);
      expect(allowed['tenantContext']).toMatchObject({ tenantId: 'tenant-1' }); // the session's tenant, not the spoofed one
      expect(tenantsPlatformRepository.findById).toHaveBeenCalledWith('tenant-1');
    });

    it('a non-GET platform request is refused as before, without reading the admin or the session', async () => {
      const request: Record<string, unknown> = { platformPrincipal: { adminId: 'admin-1', credentialsVersion: EPOCH_MS }, method: 'DELETE' };
      const { context, reflector } = contextFor(request);

      await expect(buildGuard(reflector).canActivate(context)).rejects.toThrow('No resolvable tenant context.');

      expect(platformAdminsRepository.findById).not.toHaveBeenCalled();
      expectNothingResolved(request);
    });

    it('a platform request that is not a support session still ends in the generic refusal (the admin check does not replace it)', async () => {
      supportSessionsRepository.findActiveForAdmin.mockResolvedValue(undefined);
      const { context, reflector } = contextFor(supportGet());

      await expect(buildGuard(reflector).canActivate(context)).rejects.toThrow('No resolvable tenant context.');
      expect(platformAdminsRepository.findById).toHaveBeenCalledTimes(1);
    });

    it('ordinary tenant requests (tenant JWT) keep their flow and never touch platform_admins', async () => {
      const request: Record<string, unknown> = { authPrincipal: PRINCIPAL, method: 'GET' };
      const { context, reflector } = contextFor(request);

      await expect(buildGuard(reflector).canActivate(context)).resolves.toBe(true);

      expect(platformAdminsRepository.findById).not.toHaveBeenCalled();
      expect(membershipsRepository.findActiveForIdentityAndTenant).toHaveBeenCalledWith('identity-1', 'tenant-1');
      expect(loadEffectivePermissions).toHaveBeenCalledWith(expect.anything(), 'user-1');
      expect(request['tenantContext']).toMatchObject({ userId: 'user-1', tenantId: 'tenant-1', permissions: ['products.view'] });
      expect(request['supportSession']).toBeUndefined();
    });

    it('@Public routes are untouched', async () => {
      const { context, reflector } = contextFor({ platformPrincipal: { adminId: 'admin-1', credentialsVersion: EPOCH_MS }, method: 'GET' }, { isPublic: true });

      await expect(buildGuard(reflector).canActivate(context)).resolves.toBe(true);

      expect(platformAdminsRepository.findById).not.toHaveBeenCalled();
      expect(supportSessionsRepository.findActiveForAdmin).not.toHaveBeenCalled();
    });
  });


  describe('ADR-0036 extension — Platform Admin support-session read access to ordinary tenant routes', () => {
    const ACTIVE_SESSION = {
      credentialsValidSince: EPOCH,
      id: 'session-1',
      platformAdminId: 'admin-1',
      tenantId: 'tenant-1',
      mode: 'read',
      reason: 'checking a ticket',
      status: 'active',
      startedAt: new Date('2026-01-01T00:00:00Z'),
      expiresAt: new Date('2026-01-01T00:30:00Z'),
    };
    const ACTIVE_TENANT = { id: 'tenant-1', name: 'Acme', slug: 'acme', status: 'active', isDemo: false, createdAt: new Date() };

    it('resolves tenantContext/supportSession from the active session on a GET with no tenant JWT', async () => {
      supportSessionsRepository.findActiveForAdmin.mockResolvedValue(ACTIVE_SESSION);
      tenantsPlatformRepository.findById.mockResolvedValue(ACTIVE_TENANT);
      const request: Record<string, unknown> = { platformPrincipal: { adminId: 'admin-1', credentialsVersion: EPOCH_MS }, method: 'GET' };
      const { context, reflector } = contextFor(request);

      await expect(buildGuard(reflector).canActivate(context)).resolves.toBe(true);
      expect(supportSessionsRepository.findActiveForAdmin).toHaveBeenCalledWith('admin-1');
      expect(request['supportSession']).toEqual({
        supportSessionId: 'session-1',
        tenantId: 'tenant-1',
        mode: 'read',
        reason: 'checking a ticket',
        startedAt: ACTIVE_SESSION.startedAt,
        expiresAt: ACTIVE_SESSION.expiresAt,
      });
      expect(request['tenantContext']).toMatchObject({ tenantId: 'tenant-1', tenantSlug: 'acme' });
      // Never a real users/identities row — membership lookup is never reached for this branch.
      expect(membershipsRepository.findActiveForIdentityAndTenant).not.toHaveBeenCalled();
    });

    it('never resolves a support session for a non-GET request — the curated support controller is the only write surface', async () => {
      const request: Record<string, unknown> = { platformPrincipal: { adminId: 'admin-1', credentialsVersion: EPOCH_MS }, method: 'POST' };
      const { context, reflector } = contextFor(request);

      await expect(buildGuard(reflector).canActivate(context)).rejects.toThrow('No resolvable tenant context.');
      expect(supportSessionsRepository.findActiveForAdmin).not.toHaveBeenCalled();
    });

    it('rejects when the platform admin has no active support session', async () => {
      supportSessionsRepository.findActiveForAdmin.mockResolvedValue(undefined);
      const request: Record<string, unknown> = { platformPrincipal: { adminId: 'admin-1', credentialsVersion: EPOCH_MS }, method: 'GET' };
      const { context, reflector } = contextFor(request);

      await expect(buildGuard(reflector).canActivate(context)).rejects.toThrow('No resolvable tenant context.');
    });

    it('rejects when the session\'s tenant is not active (suspended mid-session)', async () => {
      supportSessionsRepository.findActiveForAdmin.mockResolvedValue(ACTIVE_SESSION);
      tenantsPlatformRepository.findById.mockResolvedValue({ ...ACTIVE_TENANT, status: 'suspended' });
      const request: Record<string, unknown> = { platformPrincipal: { adminId: 'admin-1', credentialsVersion: EPOCH_MS }, method: 'GET' };
      const { context, reflector } = contextFor(request);

      await expect(buildGuard(reflector).canActivate(context)).rejects.toThrow('No resolvable tenant context.');
    });
  });

  describe('WSR-H6 U-R1 — request.stockReader (option A: built here, once per request)', () => {
    const SESSION = {
      credentialsValidSince: EPOCH,
      id: 'session-1',
      platformAdminId: 'admin-1',
      tenantId: 'tenant-9',
      mode: 'read',
      reason: 'r',
      status: 'active',
      startedAt: new Date('2026-01-01T00:00:00Z'),
      expiresAt: new Date('2026-01-01T00:30:00Z'),
    };
    const TENANT = { id: 'tenant-9', slug: 'globex', status: 'active' };

    beforeEach(() => {
      vi.mocked(withTenantTransaction).mockClear();
      vi.mocked(loadEffectivePermissions).mockClear();
      supportSessionsRepository.findActiveForAdmin.mockResolvedValue(SESSION);
      tenantsPlatformRepository.findById.mockResolvedValue(TENANT);
    });

    /** Nothing may be half-assigned after a refusal. */
    function expectNoAssignment(request: Record<string, unknown>): void {
      expect(request['stockReader']).toBeUndefined();
      expect(request['tenantContext']).toBeUndefined();
      expect(request['supportSession']).toBeUndefined();
    }

    it('tenant user: builds a tenant-user reader from the verified principal (real user id and tenant), with no scope', async () => {
      const request: Record<string, unknown> = { authPrincipal: PRINCIPAL, method: 'GET' };
      const { context, reflector } = contextFor(request);

      await expect(buildGuard(reflector).canActivate(context)).resolves.toBe(true);

      expect(request['stockReader']).toEqual({ kind: 'tenant-user', tenantId: 'tenant-1', userId: 'user-1' });
      expect(request['stockReader']).not.toHaveProperty('scope');
      expect(Object.isFrozen(request['stockReader'])).toBe(true);
    });

    it('a tenant user of any role gets the same tenant-user reader: the founding Administrador is decided later, by resolveStockScope', async () => {
      vi.mocked(loadEffectivePermissions).mockResolvedValueOnce(['inventory.view', 'inventory.adjust']);
      const request: Record<string, unknown> = { authPrincipal: PRINCIPAL, method: 'GET' };
      await buildGuard(contextFor(request).reflector).canActivate(contextFor(request).context);
      expect(request['stockReader']).toMatchObject({ kind: 'tenant-user' });
      expect(request['stockReader']).not.toHaveProperty('unrestricted');
    });

    it('support: builds a platform-support reader with the SESSION tenant, the admin id and the session id', async () => {
      const request: Record<string, unknown> = { platformPrincipal: { adminId: 'admin-1', credentialsVersion: EPOCH_MS }, method: 'GET' };
      const { context, reflector } = contextFor(request);

      await expect(buildGuard(reflector).canActivate(context)).resolves.toBe(true);

      expect(request['stockReader']).toEqual({ kind: 'platform-support', tenantId: 'tenant-9', adminId: 'admin-1', supportSessionId: 'session-1' });
      expect(request['stockReader']).not.toHaveProperty('scope');
    });

    it('support: the admin id is never placed in a users.id field, and the reader does not come from the tenantContext sentinels', async () => {
      const request: Record<string, unknown> = { platformPrincipal: { adminId: 'admin-1', credentialsVersion: EPOCH_MS }, method: 'GET' };
      await buildGuard(contextFor(request).reflector).canActivate(contextFor(request).context);

      const reader = request['stockReader'] as Record<string, unknown>;
      expect(reader).not.toHaveProperty('userId');
      expect(reader).not.toHaveProperty('identityId');
      expect(reader['adminId']).toBe('admin-1');
      // The existing sentinel behaviour of tenantContext is unchanged (pinned elsewhere); the reader is independent of it.
      expect(request['tenantContext']).toMatchObject({ userId: 'admin-1', identityId: 'admin-1', tenantId: 'tenant-9' });
      expect(membershipsRepository.findActiveForIdentityAndTenant).not.toHaveBeenCalled();
    });

    it('support: a session row that does not belong to this admin is refused and nothing is assigned', async () => {
      supportSessionsRepository.findActiveForAdmin.mockResolvedValue({ ...SESSION, platformAdminId: 'admin-2' });
      const request: Record<string, unknown> = { platformPrincipal: { adminId: 'admin-1', credentialsVersion: EPOCH_MS }, method: 'GET' };

      await expect(buildGuard(contextFor(request).reflector).canActivate(contextFor(request).context)).rejects.toThrow('No resolvable tenant context.');
      expectNoAssignment(request);
    });

    it('support: a session row without a tenant or an id is refused by the factory and nothing is half-assigned', async () => {
      for (const broken of [{ ...SESSION, id: '' }, { ...SESSION, tenantId: '' }]) {
        supportSessionsRepository.findActiveForAdmin.mockResolvedValue(broken);
        tenantsPlatformRepository.findById.mockResolvedValue(TENANT);
        const request: Record<string, unknown> = { platformPrincipal: { adminId: 'admin-1', credentialsVersion: EPOCH_MS }, method: 'GET' };

        await expect(buildGuard(contextFor(request).reflector).canActivate(contextFor(request).context)).rejects.toBeInstanceOf(ForbiddenException);
        expectNoAssignment(request);
      }
    });

    it('both a tenant principal and a platform principal: refused (fail closed), no lookup and no assignment', async () => {
      for (const method of ['GET', 'POST']) {
        const request: Record<string, unknown> = { authPrincipal: PRINCIPAL, platformPrincipal: { adminId: 'admin-1', credentialsVersion: EPOCH_MS }, method };

        await expect(buildGuard(contextFor(request).reflector).canActivate(contextFor(request).context)).rejects.toThrow('No resolvable tenant context.');

        expectNoAssignment(request);
      }
      expect(membershipsRepository.findActiveForIdentityAndTenant).not.toHaveBeenCalled();
      expect(platformAdminsRepository.findById).not.toHaveBeenCalled();
      expect(supportSessionsRepository.findActiveForAdmin).not.toHaveBeenCalled();
    });

    it('an incomplete tenant principal next to a platform principal does not fall into the support branch', async () => {
      const request: Record<string, unknown> = {
        authPrincipal: { userId: 'user-1', identityId: '', tenantId: 'tenant-1', tenantSlug: 'acme' },
        platformPrincipal: { adminId: 'admin-1', credentialsVersion: EPOCH_MS },
        method: 'GET',
      };

      await expect(buildGuard(contextFor(request).reflector).canActivate(contextFor(request).context)).rejects.toThrow('No resolvable tenant context.');
      expect(platformAdminsRepository.findById).not.toHaveBeenCalled();
      expectNoAssignment(request);
    });

    it('a tenant user whose membership no longer matches gets no reader', async () => {
      membershipsRepository.findActiveForIdentityAndTenant.mockResolvedValue({ ...ACTIVE_MEMBERSHIP, userId: 'someone-else' });
      const request: Record<string, unknown> = { authPrincipal: PRINCIPAL, method: 'GET' };

      await expect(buildGuard(contextFor(request).reflector).canActivate(contextFor(request).context)).rejects.toThrow('Tenant access is not active.');
      expectNoAssignment(request);
    });

    it('no reader without any principal, for a non-GET platform request, or for an inactive support tenant', async () => {
      const none: Record<string, unknown> = { method: 'GET' };
      await expect(buildGuard(contextFor(none).reflector).canActivate(contextFor(none).context)).rejects.toThrow('No resolvable tenant context.');
      expectNoAssignment(none);

      const post: Record<string, unknown> = { platformPrincipal: { adminId: 'admin-1', credentialsVersion: EPOCH_MS }, method: 'POST' };
      await expect(buildGuard(contextFor(post).reflector).canActivate(contextFor(post).context)).rejects.toThrow('No resolvable tenant context.');
      expectNoAssignment(post);

      tenantsPlatformRepository.findById.mockResolvedValue({ ...TENANT, status: 'suspended' });
      const suspended: Record<string, unknown> = { platformPrincipal: { adminId: 'admin-1', credentialsVersion: EPOCH_MS }, method: 'GET' };
      await expect(buildGuard(contextFor(suspended).reflector).canActivate(contextFor(suspended).context)).rejects.toThrow('No resolvable tenant context.');
      expectNoAssignment(suspended);
    });

    it('@Public and @PlatformOnly routes never receive a reader', async () => {
      const publicRequest: Record<string, unknown> = { authPrincipal: PRINCIPAL, method: 'GET' };
      await expect(buildGuard(contextFor(publicRequest, { isPublic: true }).reflector).canActivate(contextFor(publicRequest, { isPublic: true }).context)).resolves.toBe(true);
      expect(publicRequest['stockReader']).toBeUndefined();

      const platformOnly: Record<string, unknown> = { platformPrincipal: { adminId: 'admin-1', credentialsVersion: EPOCH_MS }, method: 'GET' };
      await expect(
        buildGuard(contextFor(platformOnly, { isPlatformOnly: true }).reflector).canActivate(contextFor(platformOnly, { isPlatformOnly: true }).context),
      ).resolves.toBe(true);
      // ADR-0032 addendum 2026-12-15: the branch no longer "returns immediately" — it reads the admin status first.
      expect(platformAdminsRepository.findById.mock.calls).toEqual([['admin-1']]);
      expect(platformOnly['stockReader']).toBeUndefined();
      expect(platformOnly['tenantContext']).toBeUndefined();
    });
  });

  describe('ADR-0032 addendum 2026-12-15 — live platform-admin status on @PlatformOnly routes (F19-PLATFORM-ADMIN-STATUS, B1a)', () => {
    function platformRequest(method = 'GET'): Record<string, unknown> {
      return { platformPrincipal: { adminId: 'admin-1', credentialsVersion: EPOCH_MS }, method };
    }

    function expectNothingCreated(request: Record<string, unknown>): void {
      expect(request['tenantContext']).toBeUndefined();
      expect(request['supportSession']).toBeUndefined();
      expect(request['stockReader']).toBeUndefined();
      expect(request['authPrincipal']).toBeUndefined();
    }

    it('an ACTIVE admin continues, and the status is read once, by admin id, before the guard answers', async () => {
      const request = platformRequest();
      const { context, reflector } = contextFor(request, { isPlatformOnly: true });

      await expect(buildGuard(reflector).canActivate(context)).resolves.toBe(true);

      expect(platformAdminsRepository.findById.mock.calls).toEqual([['admin-1']]);
      expectNothingCreated(request);
    });

    it.each(['disabled', 'suspended', 'inactive', 'pending', ''])('status %j -> 403, nothing created', async (status) => {
      platformAdminsRepository.findById.mockResolvedValue({ id: 'admin-1', credentialsValidSince: EPOCH, status });
      const request = platformRequest('POST');
      const { context, reflector } = contextFor(request, { isPlatformOnly: true });

      await expect(buildGuard(reflector).canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);

      expect(platformAdminsRepository.findById).toHaveBeenCalledTimes(1);
      expectNothingCreated(request);
    });

    it('an admin that no longer exists -> 403, nothing created', async () => {
      platformAdminsRepository.findById.mockResolvedValue(undefined);
      const request = platformRequest();
      const { context, reflector } = contextFor(request, { isPlatformOnly: true });

      await expect(buildGuard(reflector).canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);

      expectNothingCreated(request);
    });

    it('a read error fails CLOSED with the same generic 403 and never leaks the cause', async () => {
      platformAdminsRepository.findById.mockRejectedValue(new Error('db down: secret-host'));
      const request = platformRequest();
      const { context, reflector } = contextFor(request, { isPlatformOnly: true });

      const outcome = buildGuard(reflector).canActivate(context);

      await expect(outcome).rejects.toBeInstanceOf(ForbiddenException);
      await expect(outcome).rejects.toThrow('Platform admin access is not active.');
      await expect(outcome).rejects.not.toThrow('secret-host');
      expectNothingCreated(request);
    });

    it('the status is read FRESH on every request (a disabled admin loses access on the very next call)', async () => {
      platformAdminsRepository.findById
        .mockResolvedValueOnce({ id: 'admin-1', credentialsValidSince: EPOCH, status: 'active' })
        .mockResolvedValueOnce({ id: 'admin-1', credentialsValidSince: EPOCH, status: 'disabled' });
      const first = contextFor(platformRequest(), { isPlatformOnly: true });
      const second = contextFor(platformRequest(), { isPlatformOnly: true });

      await expect(buildGuard(first.reflector).canActivate(first.context)).resolves.toBe(true);
      await expect(buildGuard(second.reflector).canActivate(second.context)).rejects.toBeInstanceOf(ForbiddenException);

      expect(platformAdminsRepository.findById).toHaveBeenCalledTimes(2);
    });

    it('a request without a platform principal is refused as before and the admin is not read', async () => {
      const request: Record<string, unknown> = { method: 'GET' };
      const { context, reflector } = contextFor(request, { isPlatformOnly: true });

      await expect(buildGuard(reflector).canActivate(context)).rejects.toThrow('Platform admin context required.');

      expect(platformAdminsRepository.findById).not.toHaveBeenCalled();
    });

    describe('the explicit handler-level marker @AllowInactivePlatformAdmin() (POST support-sessions/current/end only)', () => {
      it('on the HANDLER: a non-active admin whose token epoch still matches is allowed through (status waived, epoch and existence still checked)', async () => {
        platformAdminsRepository.findById.mockResolvedValue({ id: 'admin-1', credentialsValidSince: EPOCH, status: 'disabled' });
        const request = platformRequest('POST');
        const { context, reflector } = contextFor(request, { isPlatformOnly: true, allowInactiveOnHandler: true });

        await expect(buildGuard(reflector).canActivate(context)).resolves.toBe(true);

        expect(platformAdminsRepository.findById).toHaveBeenCalledTimes(1);
        expectNothingCreated(request);
      });

      it('the marker waives ONLY the status check: no platform principal is still refused', async () => {
        const request: Record<string, unknown> = { method: 'POST' };
        const { context, reflector } = contextFor(request, { isPlatformOnly: true, allowInactiveOnHandler: true });

        await expect(buildGuard(reflector).canActivate(context)).rejects.toThrow('Platform admin context required.');
      });

      it('on the CLASS only: IGNORED, the status check still applies (a class marker can never open every route)', async () => {
        platformAdminsRepository.findById.mockResolvedValue({ id: 'admin-1', credentialsValidSince: EPOCH, status: 'disabled' });
        const request = platformRequest('POST');
        const { context, reflector } = contextFor(request, { isPlatformOnly: true, allowInactiveOnClass: true });

        await expect(buildGuard(reflector).canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);

        expect(platformAdminsRepository.findById).toHaveBeenCalledTimes(1);
      });

      it('without the marker, the same non-active admin on the same route is refused (control for the waiver)', async () => {
        platformAdminsRepository.findById.mockResolvedValue({ id: 'admin-1', credentialsValidSince: EPOCH, status: 'disabled' });
        const { context, reflector } = contextFor(platformRequest('POST'), { isPlatformOnly: true });

        await expect(buildGuard(reflector).canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);
      });
    });

    describe('where the marker is used (static, database-free)', () => {
      const SRC_ROOT = join(__dirname, '..', '..');

      function sourceFiles(dir: string): string[] {
        return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
          const full = join(dir, entry.name);
          if (entry.isDirectory()) return sourceFiles(full);
          return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [full] : [];
        });
      }

      it('is applied as a decorator in exactly ONE place: the handler of POST support-sessions/current/end', () => {
        const users = sourceFiles(SRC_ROOT).filter((file) => readFileSync(file, 'utf8').includes('@AllowInactivePlatformAdmin('));
        expect(users.map((file) => relative(SRC_ROOT, file).replaceAll('\\', '/'))).toEqual([
          'administration/platform-support/platform-support-sessions.controller.ts',
        ]);

        const source = readFileSync(users[0] as string, 'utf8');
        expect(source.match(/@AllowInactivePlatformAdmin\(\)/g)).toHaveLength(1);
        // Directly above the end handler, never above `start`, `current` or the class.
        expect(source).toMatch(/@AllowInactivePlatformAdmin\(\)\s*\n\s*@Post\('support-sessions\/current\/end'\)/);
      });

      it('is read from the handler only, never from the class', () => {
        const guardSource = readFileSync(join(SRC_ROOT, 'common', 'guards', 'tenant.guard.ts'), 'utf8');
        expect(guardSource).toMatch(/ALLOW_INACTIVE_PLATFORM_ADMIN_KEY,\s*\[\s*context\.getHandler\(\)\s*,?\s*\]/);
        expect(guardSource).not.toMatch(/ALLOW_INACTIVE_PLATFORM_ADMIN_KEY,\s*\[[^\]]*getClass/);
      });
    });
  });

  describe('B1b — the credentials epoch (`cv`) on @PlatformOnly routes and on the support read-through', () => {
    const platformRequest = (credentialsVersion: number | undefined, method = 'GET'): Record<string, unknown> => ({
      platformPrincipal: { adminId: 'admin-1', credentialsVersion },
      method,
    });

    it.each([
      ['older than the epoch (issued before a disable / re-enable / password change)', EPOCH_MS - 1],
      ['one millisecond newer than the stored epoch', EPOCH_MS + 1],
      ['absent (a token issued before B1b)', undefined],
    ])('a @PlatformOnly request whose token epoch is %s -> 403 even though the admin is ACTIVE', async (_label, cv) => {
      const request = platformRequest(cv, 'POST');
      const { context, reflector } = contextFor(request, { isPlatformOnly: true });
      await expect(buildGuard(reflector).canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);
      expect(request['tenantContext']).toBeUndefined();
      expect(request['supportSession']).toBeUndefined();
    });

    it('the waiver of the marked handler waives ONLY the status: a token of an older epoch (stolen before a disable / password change) is refused even there', async () => {
      platformAdminsRepository.findById.mockResolvedValue({ id: 'admin-1', credentialsValidSince: EPOCH, status: 'disabled' });
      const { context, reflector } = contextFor(platformRequest(EPOCH_MS - 5000, 'POST'), { isPlatformOnly: true, allowInactiveOnHandler: true });
      await expect(buildGuard(reflector).canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('the waiver still refuses a missing admin row and a token without cv', async () => {
      platformAdminsRepository.findById.mockResolvedValue(undefined);
      const gone = contextFor(platformRequest(EPOCH_MS, 'POST'), { isPlatformOnly: true, allowInactiveOnHandler: true });
      await expect(buildGuard(gone.reflector).canActivate(gone.context)).rejects.toBeInstanceOf(ForbiddenException);
      platformAdminsRepository.findById.mockResolvedValue({ id: 'admin-1', credentialsValidSince: EPOCH, status: 'disabled' });
      const noCv = contextFor(platformRequest(undefined, 'POST'), { isPlatformOnly: true, allowInactiveOnHandler: true });
      await expect(buildGuard(noCv.reflector).canActivate(noCv.context)).rejects.toBeInstanceOf(ForbiddenException);
    });

    const SESSION_ROW = {
      id: 'session-1',
      platformAdminId: 'admin-1',
      tenantId: 'tenant-1',
      mode: 'read',
      reason: 'r',
      status: 'active',
      startedAt: new Date('2026-01-01T00:00:00Z'),
      expiresAt: new Date('2026-01-01T00:30:00Z'),
    };

    it.each([
      ['an older epoch (the session survived a disable / re-enable)', new Date(EPOCH_MS - 1)],
      ['NULL (a row from before B1b)', null],
    ])('a support read-through whose session has %s -> No resolvable tenant context, nothing created', async (_label, sessionEpoch) => {
      supportSessionsRepository.findActiveForAdmin.mockResolvedValue({ ...SESSION_ROW, credentialsValidSince: sessionEpoch });
      tenantsPlatformRepository.findById.mockResolvedValue({ id: 'tenant-1', name: 'Acme', slug: 'acme', status: 'active', isDemo: false, createdAt: new Date() });
      const request = platformRequest(EPOCH_MS);
      const { context, reflector } = contextFor(request);
      await expect(buildGuard(reflector).canActivate(context)).rejects.toThrow('No resolvable tenant context.');
      expect(request['tenantContext']).toBeUndefined();
      expect(request['supportSession']).toBeUndefined();
      expect(request['stockReader']).toBeUndefined();
    });

    it('a support read-through with a stale TOKEN epoch is refused before any session is read', async () => {
      const request = platformRequest(EPOCH_MS - 1);
      const { context, reflector } = contextFor(request);
      await expect(buildGuard(reflector).canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);
      expect(supportSessionsRepository.findActiveForAdmin).not.toHaveBeenCalled();
    });
  });
});
