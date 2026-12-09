import { Injectable } from '@nestjs/common';
import { and, count, eq, sql } from 'drizzle-orm';
import { inventoryBalances } from '../../database/schema';
import type { TenantTransaction } from '../../database/tenant-context';
import { scopeToSql, type StockScope } from '../stock-scope';

export interface InventoryBalanceRow {
  id: string;
  tenantId: string;
  productVariantId: string;
  locationId: string;
  quantityPhysical: string;
  quantityReserved: string;
  quantityCommitted: string;
  quantityAvailable: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Read-only access to `inventory_balances` — database.md#inventory-warehouses-locations-balance-ledger's
 * MATERIALIZED READ MODEL. All writes go through StockLedgerService's locking convoy, never through
 * this repository, same "repository doesn't do business logic" posture as every other repository in
 * this codebase.
 */
@Injectable()
export class InventoryBalancesRepository {
  /**
   * WSR-H6 / ADR-0044: a read by id. `scope` is resolved once per request by the service and applied
   * INSIDE this query, so a balance outside the caller's locations is indistinguishable from one that
   * does not exist (the caller answers 404 for both). It is required so a caller cannot forget it.
   */
  async findById(tx: TenantTransaction, tenantId: string, id: string, scope: StockScope): Promise<InventoryBalanceRow | undefined> {
    const conditions = [eq(inventoryBalances.tenantId, tenantId), eq(inventoryBalances.id, id)];
    const scopePredicate = scopeToSql(inventoryBalances.locationId, scope);
    if (scopePredicate.kind === 'restricted') {
      conditions.push(scopePredicate.sql);
    }
    const [row] = await tx
      .select()
      .from(inventoryBalances)
      .where(and(...conditions));
    return row;
  }

  async findByVariantAndLocation(
    tx: TenantTransaction,
    tenantId: string,
    productVariantId: string,
    locationId: string,
  ): Promise<InventoryBalanceRow | undefined> {
    const [row] = await tx
      .select()
      .from(inventoryBalances)
      .where(
        and(
          eq(inventoryBalances.tenantId, tenantId),
          eq(inventoryBalances.productVariantId, productVariantId),
          eq(inventoryBalances.locationId, locationId),
        ),
      );
    return row;
  }

  async listByTenant(
    tx: TenantTransaction,
    tenantId: string,
    params: {
      /** WSR-H6 / ADR-0044: required, resolved once per request. Shared by the count and the page query
       * through `where`, so `total`, `totalPages` and the rows only reflect visible balances. */
      scope: StockScope;
      page: number;
      pageSize: number;
      productVariantId?: string | undefined;
      locationId?: string | undefined;
    },
  ): Promise<{ rows: InventoryBalanceRow[]; total: number }> {
    const conditions = [eq(inventoryBalances.tenantId, tenantId)];
    const scopePredicate = scopeToSql(inventoryBalances.locationId, params.scope);
    if (scopePredicate.kind === 'restricted') {
      conditions.push(scopePredicate.sql);
    }
    if (params.productVariantId) {
      conditions.push(eq(inventoryBalances.productVariantId, params.productVariantId));
    }
    if (params.locationId) {
      conditions.push(eq(inventoryBalances.locationId, params.locationId));
    }
    const where = and(...conditions);

    const [totalRow] = await tx.select({ total: count() }).from(inventoryBalances).where(where);

    const rows = await tx
      .select()
      .from(inventoryBalances)
      .where(where)
      .orderBy(inventoryBalances.updatedAt)
      .limit(params.pageSize)
      .offset((params.page - 1) * params.pageSize);

    return { rows, total: totalRow?.total ?? 0 };
  }

  /** Sum of `quantity_physical` across every location for one variant — a DB-side aggregate, not a
   * fetch-all-then-sum, so it stays correct regardless of how many locations the variant has a
   * balance row at (unlike every paginated list here, this one is never bounded to a page size). */
  async sumPhysicalStockByVariant(tx: TenantTransaction, tenantId: string, productVariantId: string): Promise<number> {
    const [row] = await tx
      .select({ total: sql<string>`coalesce(sum(${inventoryBalances.quantityPhysical}), 0)` })
      .from(inventoryBalances)
      .where(and(eq(inventoryBalances.tenantId, tenantId), eq(inventoryBalances.productVariantId, productVariantId)));
    return Number(row?.total ?? 0);
  }
}
