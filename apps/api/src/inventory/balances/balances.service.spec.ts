import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createStockReadTrace } from '../../common/context/stock-read-trace';
import { platformSupportReader, tenantUserReader } from '../../common/context/stock-reader';
import { ALL_LOCATIONS_SCOPE, locationsScope } from '../stock-scope';
import { BalancesService } from './balances.service';

vi.mock('../../database/tenant-context', () => ({
  withTenantTransaction: vi.fn(async (_tenantId: string, fn: (tx: unknown) => unknown) => fn({})),
}));

const TENANT_ID = 'tenant-1';
// WSR-H6 U-R1: the service receives the discriminated reader built by TenantGuard, not a bare id.
const READER = tenantUserReader(TENANT_ID, 'user-1');
const SUPPORT_READER = platformSupportReader(TENANT_ID, 'admin-1', 'session-1');
const BALANCE_ID = 'balance-1';

const EXISTING_BALANCE = {
  id: BALANCE_ID,
  tenantId: TENANT_ID,
  productVariantId: 'variant-1',
  locationId: 'location-1',
  quantityPhysical: '10',
  quantityReserved: '2',
  quantityCommitted: '1',
  quantityAvailable: '7',
  version: 3,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
};

// Mock-based unit tests: they check how the service resolves and propagates the scope. They are NOT
// evidence of how PostgreSQL executes the predicate (see inventory-balances.repository.spec.ts for the
// SQL that is built, and note that no integration/RLS run backs this unit).
function buildService() {
  const balancesRepository = { findById: vi.fn(), listByTenant: vi.fn() };
  const locationAuthorizationService = { resolveStockScope: vi.fn(), canAccess: vi.fn(), resolveReadScope: vi.fn() };
  locationAuthorizationService.resolveStockScope.mockResolvedValue(ALL_LOCATIONS_SCOPE);
  const service = new BalancesService(balancesRepository as never, locationAuthorizationService as never);
  return { service, balancesRepository, locationAuthorizationService };
}

describe('BalancesService', () => {
  beforeEach(() => vi.clearAllMocks());

  describe('getById', () => {
    it('throws NotFoundException rather than leaking whether a foreign-tenant balance exists', async () => {
      const { service, balancesRepository } = buildService();
      balancesRepository.findById.mockResolvedValue(undefined);
      await expect(service.getById(TENANT_ID, READER, 'other-tenants-balance')).rejects.toThrow(NotFoundException);
    });

    it('converts numeric string columns to numbers in the response', async () => {
      const { service, balancesRepository } = buildService();
      balancesRepository.findById.mockResolvedValue(EXISTING_BALANCE);
      const result = await service.getById(TENANT_ID, READER, BALANCE_ID);
      expect(result).toEqual(
        expect.objectContaining({ quantityPhysical: 10, quantityReserved: 2, quantityCommitted: 1, quantityAvailable: 7, version: 3 }),
      );
    });

    it('resolves the scope once and hands it to the lookup, so the predicate runs inside the query (WSR-H6)', async () => {
      const { service, balancesRepository, locationAuthorizationService } = buildService();
      const scope = locationsScope(['location-1']);
      locationAuthorizationService.resolveStockScope.mockResolvedValue(scope);
      balancesRepository.findById.mockResolvedValue(EXISTING_BALANCE);

      await service.getById(TENANT_ID, READER, BALANCE_ID);

      expect(locationAuthorizationService.resolveStockScope).toHaveBeenCalledTimes(1);
      expect(locationAuthorizationService.resolveStockScope).toHaveBeenCalledWith(expect.anything(), TENANT_ID, READER, undefined, undefined);
      expect(balancesRepository.findById).toHaveBeenCalledTimes(1);
      expect(balancesRepository.findById).toHaveBeenCalledWith(expect.anything(), TENANT_ID, BALANCE_ID, scope);
    });

    it('answers the same 404 for a balance out of the reader scope as for a missing one, without a second lookup', async () => {
      const { service, balancesRepository, locationAuthorizationService } = buildService();
      locationAuthorizationService.resolveStockScope.mockResolvedValue(locationsScope([]));
      // The repository applies the scope inside the query, so an out-of-scope row simply is not returned.
      balancesRepository.findById.mockResolvedValue(undefined);

      const outOfScope = await service.getById(TENANT_ID, READER, BALANCE_ID).catch((e: unknown) => e);
      const missing = await service.getById(TENANT_ID, READER, 'missing').catch((e: unknown) => e);

      expect(outOfScope).toBeInstanceOf(NotFoundException);
      expect((outOfScope as NotFoundException).message).toBe((missing as NotFoundException).message);
      expect(balancesRepository.findById).toHaveBeenCalledTimes(2);
      expect(locationAuthorizationService.canAccess).not.toHaveBeenCalled();
    });

    it('never degrades to a tenant-wide read when the scope cannot be resolved', async () => {
      const { service, balancesRepository, locationAuthorizationService } = buildService();
      locationAuthorizationService.resolveStockScope.mockRejectedValue(new Error('lookup failed'));

      await expect(service.getById(TENANT_ID, READER, BALANCE_ID)).rejects.toThrow('lookup failed');
      expect(balancesRepository.findById).not.toHaveBeenCalled();
    });
  });

  describe('list', () => {
    it('passes filters through to the repository and paginates the response', async () => {
      const { service, balancesRepository } = buildService();
      balancesRepository.listByTenant.mockResolvedValue({ rows: [EXISTING_BALANCE], total: 1 });

      const result = await service.list(TENANT_ID, READER, { page: 1, pageSize: 20, productVariantId: 'variant-1' });

      expect(balancesRepository.listByTenant).toHaveBeenCalledWith(
        expect.anything(),
        TENANT_ID,
        expect.objectContaining({ page: 1, pageSize: 20, productVariantId: 'variant-1' }),
      );
      expect(result.data).toHaveLength(1);
      expect(result.meta.total).toBe(1);
    });

    it('resolves the scope once per request and passes it to the repository (founding Administrador: all)', async () => {
      const { service, balancesRepository, locationAuthorizationService } = buildService();
      balancesRepository.listByTenant.mockResolvedValue({ rows: [], total: 0 });

      await service.list(TENANT_ID, READER, { page: 1, pageSize: 20 });

      expect(locationAuthorizationService.resolveStockScope).toHaveBeenCalledTimes(1);
      expect(locationAuthorizationService.resolveStockScope).toHaveBeenCalledWith(expect.anything(), TENANT_ID, READER, undefined, undefined);
      expect(balancesRepository.listByTenant).toHaveBeenCalledTimes(1);
      expect(balancesRepository.listByTenant).toHaveBeenCalledWith(expect.anything(), TENANT_ID, expect.objectContaining({ scope: ALL_LOCATIONS_SCOPE }));
      expect(locationAuthorizationService.canAccess).not.toHaveBeenCalled();
    });

    it('a restricted reader with assignments is queried with exactly its assigned locations', async () => {
      const { service, balancesRepository, locationAuthorizationService } = buildService();
      const scope = locationsScope(['location-1', 'location-2']);
      locationAuthorizationService.resolveStockScope.mockResolvedValue(scope);
      balancesRepository.listByTenant.mockResolvedValue({ rows: [EXISTING_BALANCE], total: 1 });

      await service.list(TENANT_ID, READER, { page: 1, pageSize: 20 });

      expect(balancesRepository.listByTenant).toHaveBeenCalledWith(expect.anything(), TENANT_ID, expect.objectContaining({ scope }));
    });

    it('a reader with no assignments gets an empty page whose meta counts only visible rows (total 0, totalPages 1)', async () => {
      const { service, balancesRepository, locationAuthorizationService } = buildService();
      const scope = locationsScope([]);
      locationAuthorizationService.resolveStockScope.mockResolvedValue(scope);
      balancesRepository.listByTenant.mockResolvedValue({ rows: [], total: 0 });

      const result = await service.list(TENANT_ID, READER, { page: 1, pageSize: 20 });

      expect(balancesRepository.listByTenant).toHaveBeenCalledWith(expect.anything(), TENANT_ID, expect.objectContaining({ scope }));
      expect(result.data).toEqual([]);
      expect(result.meta).toEqual({ page: 1, pageSize: 20, total: 0, totalPages: 1 });
    });

    it('forwards an explicit locationId to the resolver, and a 403 there stops the read (no empty page to hide it)', async () => {
      const { service, balancesRepository, locationAuthorizationService } = buildService();
      locationAuthorizationService.resolveStockScope.mockRejectedValue(new ForbiddenException('not yours'));

      await expect(service.list(TENANT_ID, READER, { page: 1, pageSize: 20, locationId: 'location-9' })).rejects.toThrow(ForbiddenException);

      expect(locationAuthorizationService.resolveStockScope).toHaveBeenCalledWith(expect.anything(), TENANT_ID, READER, 'location-9', undefined);
      expect(balancesRepository.listByTenant).not.toHaveBeenCalled();
    });

    it('takes total and totalPages from the scoped repository count, not from the rows of the page', async () => {
      const { service, balancesRepository } = buildService();
      balancesRepository.listByTenant.mockResolvedValue({ rows: [EXISTING_BALANCE], total: 41 });

      const result = await service.list(TENANT_ID, READER, { page: 1, pageSize: 20 });

      expect(result.meta).toEqual({ page: 1, pageSize: 20, total: 41, totalPages: 3 });
    });
  });

  describe('reader propagation (WSR-H6 U-R1)', () => {
    it('hands the SAME reader object, and the transaction of the service, to the resolver — list and getById', async () => {
      const { service, balancesRepository, locationAuthorizationService } = buildService();
      balancesRepository.listByTenant.mockResolvedValue({ rows: [], total: 0 });
      balancesRepository.findById.mockResolvedValue(EXISTING_BALANCE);

      await service.list(TENANT_ID, SUPPORT_READER, { page: 1, pageSize: 20, locationId: 'location-1' });
      await service.getById(TENANT_ID, SUPPORT_READER, BALANCE_ID);

      const calls = locationAuthorizationService.resolveStockScope.mock.calls;
      expect(calls).toHaveLength(2);
      expect(calls[0]![1]).toBe(TENANT_ID);
      expect(calls[0]![2]).toBe(SUPPORT_READER);
      expect(calls[0]![3]).toBe('location-1');
      expect(calls[1]![2]).toBe(SUPPORT_READER);
      // The transaction handed to the resolver is the one the repository then runs in.
      expect(calls[0]![0]).toBe(balancesRepository.listByTenant.mock.calls[0]![0]);
      expect(calls[1]![0]).toBe(balancesRepository.findById.mock.calls[0]![0]);
    });

    it('U-R2: hands the request trace (same object) to the resolver in list and getById; it is optional', async () => {
      const { service, balancesRepository, locationAuthorizationService } = buildService();
      balancesRepository.listByTenant.mockResolvedValue({ rows: [], total: 0 });
      balancesRepository.findById.mockResolvedValue(EXISTING_BALANCE);
      const trace = createStockReadTrace();

      await service.list(TENANT_ID, SUPPORT_READER, { page: 1, pageSize: 20, locationId: 'location-1' }, trace);
      await service.getById(TENANT_ID, SUPPORT_READER, BALANCE_ID, trace);
      await service.getById(TENANT_ID, SUPPORT_READER, BALANCE_ID);

      const calls = locationAuthorizationService.resolveStockScope.mock.calls;
      expect(calls[0]![4]).toBe(trace);
      expect(calls[1]![3]).toBeUndefined();
      expect(calls[1]![4]).toBe(trace);
      expect(calls[2]![4]).toBeUndefined();
    });

    it('a support reader whose scope is empty yields an empty page, and a 404 by id (a resolver answer, not all)', async () => {
      const { service, balancesRepository, locationAuthorizationService } = buildService();
      locationAuthorizationService.resolveStockScope.mockResolvedValue(locationsScope([]));
      balancesRepository.listByTenant.mockResolvedValue({ rows: [], total: 0 });
      balancesRepository.findById.mockResolvedValue(undefined);

      const page = await service.list(TENANT_ID, SUPPORT_READER, { page: 1, pageSize: 20 });
      expect(page.data).toEqual([]);
      await expect(service.getById(TENANT_ID, SUPPORT_READER, BALANCE_ID)).rejects.toThrow(NotFoundException);
      expect(balancesRepository.listByTenant).toHaveBeenCalledWith(expect.anything(), TENANT_ID, expect.objectContaining({ scope: locationsScope([]) }));
    });
  });
});
