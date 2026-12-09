import { Injectable, NotFoundException } from '@nestjs/common';
import type { PaginatedResult } from '@saas-inventory/types';
import type { StockReadTrace } from '../../common/context/stock-read-trace';
import type { StockReader } from '../../common/context/stock-reader';
import { withTenantTransaction } from '../../database/tenant-context';
import type { InventoryBalanceRow } from '../repositories/inventory-balances.repository';
import { LocationAuthorizationService } from '../location-authorization.service';
import { InventoryBalancesRepository } from '../repositories/inventory-balances.repository';
import type { BalanceResponseDto } from './dto/balance-response.dto';
import type { ListBalancesQueryDto } from './dto/list-balances-query.dto';

function toResponse(balance: InventoryBalanceRow): BalanceResponseDto {
  return {
    id: balance.id,
    productVariantId: balance.productVariantId,
    locationId: balance.locationId,
    quantityPhysical: Number(balance.quantityPhysical),
    quantityReserved: Number(balance.quantityReserved),
    quantityCommitted: Number(balance.quantityCommitted),
    quantityAvailable: Number(balance.quantityAvailable ?? 0),
    version: balance.version,
    updatedAt: balance.updatedAt.toISOString(),
  };
}

/**
 * Read-only access to `inventory_balances` within the caller's own tenant — the MATERIALIZED READ
 * MODEL side of database.md#inventory-warehouses-locations-balance-ledger. Every write to a balance
 * happens exclusively through StockLedgerService (adjustments/transfers), never here.
 */
@Injectable()
export class BalancesService {
  constructor(
    private readonly balancesRepository: InventoryBalancesRepository,
    private readonly locationAuthorizationService: LocationAuthorizationService,
  ) {}

  async list(tenantId: string, reader: StockReader, query: ListBalancesQueryDto, trace?: StockReadTrace): Promise<PaginatedResult<BalanceResponseDto>> {
    return withTenantTransaction(tenantId, async (tx) => {
      // WSR-H6 / ADR-0044: resolved ONCE per request. An explicit `locationId` outside a restricted
      // caller's assignments is a 403; zero assignments yields an empty page, never a tenant-wide one.
      const scope = await this.locationAuthorizationService.resolveStockScope(tx, tenantId, reader, query.locationId, trace);
      const { rows, total } = await this.balancesRepository.listByTenant(tx, tenantId, {
        scope,
        page: query.page,
        pageSize: query.pageSize,
        productVariantId: query.productVariantId,
        locationId: query.locationId,
      });
      return {
        data: rows.map(toResponse),
        meta: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
        },
      };
    });
  }

  async getById(tenantId: string, reader: StockReader, balanceId: string, trace?: StockReadTrace): Promise<BalanceResponseDto> {
    return withTenantTransaction(tenantId, async (tx) => {
      // WSR-H6 / ADR-0044: the scope predicate runs inside the lookup, so a balance of a location the
      // caller cannot see answers the same 404 as one that does not exist (or belongs to another tenant).
      const scope = await this.locationAuthorizationService.resolveStockScope(tx, tenantId, reader, undefined, trace);
      const balance = await this.balancesRepository.findById(tx, tenantId, balanceId, scope);
      if (!balance) {
        throw new NotFoundException('Balance not found.');
      }
      return toResponse(balance);
    });
  }
}
