import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RolesService } from './roles.service';

/**
 * Unit tests of ADR-0034's self-escalation guard with mocked dependencies. The repository mock resolves a role id
 * case-insensitively and answers with the canonical (lower case) id, which is what PostgreSQL's `uuid` type does. The real
 * behaviour over HTTP and a real database is covered by test/security/isolation-self-modification-uuid-case.integration.test.ts.
 */
vi.mock('../../database/tenant-context', () => ({
  withTenantTransaction: vi.fn(async (_tenantId: string, fn: (tx: unknown) => unknown) => fn({})),
}));

const TENANT_ID = 'tenant-1';
const ACTOR_ID = 'actor-1';
const OWN_ROLE_ID = '0192aaaa-bbbb-7ccc-8ddd-eeeeffff0001';
const OTHER_ROLE_ID = '0192aaaa-bbbb-7ccc-8ddd-eeeeffff0002';
const META = { correlationId: undefined, ipAddress: undefined };

function buildService() {
  const rolesRepository = {
    findByIdWithPermissions: vi.fn(async (_tx: unknown, _tenantId: string, roleId: string) => {
      const id = [OWN_ROLE_ID, OTHER_ROLE_ID].find((candidate) => candidate === roleId.toLowerCase());
      return id ? { id, name: 'Some role', description: null, isSystemDefault: false, permissionCodes: [] } : undefined;
    }),
    roleIdsForUser: vi.fn().mockResolvedValue([OWN_ROLE_ID]),
    findUnknownPermissionCodes: vi.fn().mockResolvedValue([]),
    replacePermissions: vi.fn(),
  };
  const auditLogService = { record: vi.fn() };
  const service = new RolesService(rolesRepository as never, auditLogService as never);
  return { service, rolesRepository, auditLogService };
}

describe('RolesService.setPermissions — own-role guard (ADR-0034)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ['lower case', OWN_ROLE_ID],
    ['upper case', OWN_ROLE_ID.toUpperCase()],
  ])('rejects the caller’s own role sent in %s and writes nothing', async (_label, requestedId) => {
    const { service, rolesRepository, auditLogService } = buildService();

    const attempt = service.setPermissions(TENANT_ID, ACTOR_ID, requestedId, { permissionCodes: ['core.roles.manage'] }, META);

    await expect(attempt).rejects.toThrow(ForbiddenException);
    await expect(attempt).rejects.toMatchObject({ response: { code: 'ROLE_SELF_PERMISSION_ESCALATION' } });
    expect(rolesRepository.replacePermissions).not.toHaveBeenCalled();
    expect(auditLogService.record).not.toHaveBeenCalled();
  });

  it.each([
    ['lower case', OTHER_ROLE_ID],
    ['upper case', OTHER_ROLE_ID.toUpperCase()],
  ])('still replaces the permissions of another role sent in %s', async (_label, requestedId) => {
    const { service, rolesRepository } = buildService();

    const result = await service.setPermissions(TENANT_ID, ACTOR_ID, requestedId, { permissionCodes: ['sales.orders.view'] }, META);

    expect(result.permissionCodes).toEqual(['sales.orders.view']);
    expect(rolesRepository.replacePermissions).toHaveBeenCalledTimes(1);
  });

  it('answers 404 for a role that does not resolve in the tenant, whatever the case', async () => {
    const { service, rolesRepository } = buildService();

    await expect(
      service.setPermissions(TENANT_ID, ACTOR_ID, '0192AAAA-BBBB-7CCC-8DDD-EEEEFFFF0009', { permissionCodes: [] }, META),
    ).rejects.toThrow(NotFoundException);
    expect(rolesRepository.replacePermissions).not.toHaveBeenCalled();
  });
});
