import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { createStockReadTrace } from '../../common/context/stock-read-trace';
import { platformSupportReader, tenantUserReader } from '../../common/context/stock-reader';
import { MovementsReportService } from './movements-report.service';
import type { MovementsSummaryQueryDto } from './dto/movements-summary-query.dto';

/** Same convention as the other reports service specs (F18-02..06): mock withTenantTransaction to
 * just invoke its callback with a stub `tx` — no database, no Nest DI container. Real-PostgreSQL
 * coverage is test/reports/movements-summary.integration.test.ts. */
vi.mock('../../database/tenant-context', () => ({
  withTenantTransaction: vi.fn(async (_tenantId: string, fn: (tx: unknown) => unknown) => fn({})),
}));

// WSR-H6 U-R1: the service receives the discriminated reader built by TenantGuard, not a bare id.
const READER = tenantUserReader('t1', 'u1');
const SUPPORT_READER = platformSupportReader('t1', 'admin-1', 'session-1');

function buildService() {
  const movementsReportRepository = {
    summaryByPeriod: vi.fn().mockResolvedValue([]),
    summaryByType: vi.fn().mockResolvedValue([]),
  };
  const tenantSettingsRepository = { find: vi.fn().mockResolvedValue(undefined) };
  const locationAuthorizationService = { resolveStockScope: vi.fn().mockResolvedValue({ kind: 'all' }) };
  const service = new MovementsReportService(
    movementsReportRepository as never,
    tenantSettingsRepository as never,
    locationAuthorizationService as never,
  );
  return { service, movementsReportRepository, tenantSettingsRepository, locationAuthorizationService };
}

interface QueryOverrides {
  from?: string | undefined;
  to?: string | undefined;
  groupBy?: MovementsSummaryQueryDto['groupBy'] | undefined;
  movementType?: MovementsSummaryQueryDto['movementType'] | undefined;
  locationId?: string | undefined;
  productVariantId?: string | undefined;
}

function query(overrides: QueryOverrides = {}): MovementsSummaryQueryDto {
  return {
    from: '2026-09-01T00:00:00.000Z',
    to: '2026-09-02T00:00:00.000Z',
    groupBy: 'day',
    ...overrides,
  } as MovementsSummaryQueryDto;
}

describe('MovementsReportService.getMovementsSummary', () => {
  it('rejects when `from` is missing', async () => {
    const { service } = buildService();
    await expect(service.getMovementsSummary('t1', READER, query({ from: undefined }))).rejects.toThrow(BadRequestException);
  });

  it('rejects when `to` is missing', async () => {
    const { service } = buildService();
    await expect(service.getMovementsSummary('t1', READER, query({ to: undefined }))).rejects.toThrow(BadRequestException);
  });

  it('rejects when `from` is not strictly before `to`', async () => {
    const { service } = buildService();
    await expect(
      service.getMovementsSummary('t1', READER, query({ from: '2026-09-02T00:00:00.000Z', to: '2026-09-02T00:00:00.000Z' })),
    ).rejects.toThrow(BadRequestException);
  });

  it('dispatches groupBy=day/week/month to summaryByPeriod with the matching date_trunc unit', async () => {
    const { service, movementsReportRepository } = buildService();
    for (const groupBy of ['day', 'week', 'month'] as const) {
      movementsReportRepository.summaryByPeriod.mockClear();
      await service.getMovementsSummary('t1', READER, query({ groupBy }));
      expect(movementsReportRepository.summaryByPeriod).toHaveBeenCalledWith(
        expect.anything(),
        't1',
        expect.objectContaining({ unit: groupBy }),
      );
      expect(movementsReportRepository.summaryByType).not.toHaveBeenCalled();
    }
  });

  it('dispatches groupBy=type to summaryByType only', async () => {
    const { service, movementsReportRepository } = buildService();
    await service.getMovementsSummary('t1', READER, query({ groupBy: 'type' }));
    expect(movementsReportRepository.summaryByType).toHaveBeenCalledTimes(1);
    expect(movementsReportRepository.summaryByPeriod).not.toHaveBeenCalled();
  });

  it('passes movementType/locationId/productVariantId filters straight through to the repository', async () => {
    const { service, movementsReportRepository } = buildService();
    await service.getMovementsSummary(
      't1',
      READER,
      query({ movementType: 'RECEIPT', locationId: 'loc-1', productVariantId: 'var-1' }),
    );
    expect(movementsReportRepository.summaryByPeriod).toHaveBeenCalledWith(
      expect.anything(),
      't1',
      expect.objectContaining({ movementType: 'RECEIPT', locationId: 'loc-1', productVariantId: 'var-1' }),
    );
  });

  it('echoes the resolved tenant timezone, defaulting to UTC with no tenant_settings row', async () => {
    const { service, tenantSettingsRepository } = buildService();
    tenantSettingsRepository.find.mockResolvedValue(undefined);
    const result = await service.getMovementsSummary('t1', READER, query());
    expect(result.timezone).toBe('UTC');
  });

  it('echoes the real tenant_settings.timezone when a row exists', async () => {
    const { service, tenantSettingsRepository } = buildService();
    tenantSettingsRepository.find.mockResolvedValue({ timezone: 'America/Bogota' });
    const result = await service.getMovementsSummary('t1', READER, query());
    expect(result.timezone).toBe('America/Bogota');
  });

  it('converts numeric-string count/quantity to numbers and preserves the signed sum', async () => {
    const { service, movementsReportRepository } = buildService();
    movementsReportRepository.summaryByType.mockResolvedValue([
      { key: 'RECEIPT', movementCount: '4', totalQuantity: '120' },
      { key: 'SALE', movementCount: '2', totalQuantity: '-15' },
    ]);
    const result = await service.getMovementsSummary('t1', READER, query({ groupBy: 'type' }));
    expect(result.buckets).toEqual([
      { key: 'RECEIPT', movementCount: 4, totalQuantity: 120 },
      { key: 'SALE', movementCount: 2, totalQuantity: -15 },
    ]);
  });

  it('returns an empty buckets array (not an error) when nothing matches the range', async () => {
    const { service } = buildService();
    const result = await service.getMovementsSummary('t1', READER, query());
    expect(result.buckets).toEqual([]);
    expect(result.from).toBe('2026-09-01T00:00:00.000Z');
    expect(result.to).toBe('2026-09-02T00:00:00.000Z');
    expect(result.groupBy).toBe('day');
    expect(result).not.toHaveProperty('currency');
  });
});

describe('MovementsReportService — WSR-H6 location scope', () => {
  it('resolves the scope once per request, with the reader id and the requested location, then hands it to the aggregate', async () => {
    const { service, movementsReportRepository, locationAuthorizationService } = buildService();
    const scope = { kind: 'locations', ids: ['loc-1'] };
    locationAuthorizationService.resolveStockScope.mockResolvedValue(scope);

    await service.getMovementsSummary('t1', READER, query({ groupBy: 'type', locationId: 'loc-1' }));

    expect(locationAuthorizationService.resolveStockScope).toHaveBeenCalledTimes(1);
    expect(locationAuthorizationService.resolveStockScope).toHaveBeenCalledWith(expect.anything(), 't1', READER, 'loc-1', undefined);
    expect(movementsReportRepository.summaryByType).toHaveBeenCalledWith(expect.anything(), 't1', expect.objectContaining({ scope }));
  });

  it('U-R1: hands the same reader and the service transaction to the resolver, whichever reader kind arrives', async () => {
    const { service, movementsReportRepository, locationAuthorizationService } = buildService();

    await service.getMovementsSummary('t1', SUPPORT_READER, query({ groupBy: 'type' }));

    const call = locationAuthorizationService.resolveStockScope.mock.calls[0]!;
    expect(call[1]).toBe('t1');
    expect(call[2]).toBe(SUPPORT_READER);
    expect(call[0]).toBe(movementsReportRepository.summaryByType.mock.calls[0]![0]);
  });

  it('U-R2: hands the request trace (same object) to the resolver; it is optional', async () => {
    const { service, locationAuthorizationService } = buildService();
    const trace = createStockReadTrace();

    await service.getMovementsSummary('t1', SUPPORT_READER, query({ groupBy: 'type', locationId: 'loc-1' }), trace);
    await service.getMovementsSummary('t1', SUPPORT_READER, query({ groupBy: 'type' }));

    const calls = locationAuthorizationService.resolveStockScope.mock.calls;
    expect(calls[0]![3]).toBe('loc-1');
    expect(calls[0]![4]).toBe(trace);
    expect(calls[1]![4]).toBeUndefined();
  });

  it('passes the same resolved scope to summaryByPeriod', async () => {
    const { service, movementsReportRepository, locationAuthorizationService } = buildService();
    const scope = { kind: 'locations', ids: [] };
    locationAuthorizationService.resolveStockScope.mockResolvedValue(scope);

    await service.getMovementsSummary('t1', READER, query({ groupBy: 'week' }));

    expect(locationAuthorizationService.resolveStockScope).toHaveBeenCalledTimes(1);
    expect(movementsReportRepository.summaryByPeriod).toHaveBeenCalledWith(expect.anything(), 't1', expect.objectContaining({ scope }));
  });

  it('an explicit location outside the caller scope is a 403 and no aggregate runs', async () => {
    const { service, movementsReportRepository, locationAuthorizationService } = buildService();
    locationAuthorizationService.resolveStockScope.mockRejectedValue(new ForbiddenException());

    await expect(service.getMovementsSummary('t1', READER, query({ locationId: 'other' }))).rejects.toThrow(ForbiddenException);
    expect(movementsReportRepository.summaryByPeriod).not.toHaveBeenCalled();
    expect(movementsReportRepository.summaryByType).not.toHaveBeenCalled();
  });

  it('a scope-resolution failure never degrades to an unscoped read', async () => {
    const { service, movementsReportRepository, locationAuthorizationService } = buildService();
    locationAuthorizationService.resolveStockScope.mockRejectedValue(new Error('db down'));

    await expect(service.getMovementsSummary('t1', READER, query())).rejects.toThrow('db down');
    expect(movementsReportRepository.summaryByPeriod).not.toHaveBeenCalled();
  });

  it('input validation still runs before any scope lookup', async () => {
    const { service, locationAuthorizationService } = buildService();
    await expect(service.getMovementsSummary('t1', READER, query({ from: undefined }))).rejects.toThrow(BadRequestException);
    expect(locationAuthorizationService.resolveStockScope).not.toHaveBeenCalled();
  });
});
