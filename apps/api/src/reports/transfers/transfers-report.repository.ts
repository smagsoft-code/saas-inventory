import { Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import type { TenantTransaction } from '../../database/tenant-context';
import { rawScopePredicate, type StockScope } from '../../inventory/stock-scope';

/** Key and label of the single bucket that collapses every destination the reader cannot see (ADR-0044, groupBy=destination). */
export const HIDDEN_DESTINATION_KEY = 'hidden';
export const HIDDEN_DESTINATION_LABEL = 'Destino no visible';

/** ADR-0044 V-B: a transfer is visible when at least one of its ends is in the reader's scope. `alias` is the transfers alias. */
function visibleTransfer(alias: string, scope: StockScope): SQL {
  return sql`(${rawScopePredicate(sql.raw(`${alias}.source_location_id`), scope)} OR ${rawScopePredicate(sql.raw(`${alias}.destination_location_id`), scope)})`;
}

/** Plain type aliases (not `interface`) — `Database['execute']`'s generic bound requires
 * `Record<string, unknown>`, which only a type literal is structurally assignable to (same reason
 * `InventoryReportRepository` inlines its row shapes). */
export type TransfersStatusBucketRow = {
  key: string;
  transferCount: string;
};

export type TransfersDestinationBucketRow = {
  key: string;
  destinationName: string;
  inTransitQuantity: string;
  openTransferCount: string;
};

export type TransfersVariantBucketRow = {
  key: string;
  sku: string;
  productName: string;
  inTransitQuantity: string;
};

export type TransfersTotalsRow = {
  inTransitQuantity: string;
  openTransferCount: string;
};

/**
 * `reports/transfers` read-side (F18-08, mirrors `reports/inventory`'s F18-03 precedent — a live
 * snapshot, no `from`/`to`). Never the transactional `InventoryTransfersRepository` /
 * `InventoryTransferItemsRepository` — modules.md's "reporting is a separate read-side" rule, the
 * same as every other `reports/<domain>/` module.
 *
 * Two grains, never mixed in one query:
 * - **`inventory_transfers` alone** — `COUNT(*) GROUP BY status`. One row is one transfer, so the
 *   count is exact; no item join, no fan-out.
 * - **`inventory_transfer_items` joined to its parent `inventory_transfers`** — a strict
 *   parent→child read (`t.id = ti.transfer_id`, 1:1 from the item's side), used only to filter items
 *   to open transfers and to reach `destination_location_id`. `SUM(dispatched − received)` is at the
 *   natural item grain; `COUNT(DISTINCT t.id)` dedupes the header so a 3-line transfer counts once.
 *
 * "Open" / "in transit" = `status IN ('dispatched', 'partially_received')` — the fixed set that
 * carries derived in-transit stock (ADR-0020; `metrics.md` `TRF-INTRANSIT-QTY` / `KPI-INV-INTRANSIT`).
 * Bounded by `inventory_transfers_tenant_status_created_idx (tenant_id, status, created_at)` on the
 * header side and `inventory_transfer_items_tenant_transfer_idx` on the join — no new index.
 *
 * Location scope (2026-12-16, WSR-H6-D1 surface 11): every query counts only transfers with a visible end (V-B); hidden destinations
 * collapse into one `Destino no visible` bucket; `totals` and the destination buckets come from the same visible set (D-U3B-2). The
 * next paragraph is HISTORICAL.
 *
 * Tenant scope: **tenant-wide** — matching `GET /inventory/transfers` / `GET /inventory/balances` /
 * `GET /inventory/movements`, none of which is restricted by `user_location_assignments` (ADR-0024's
 * guard only ever gates a write-path action). Raw parameterized `sql` (never string-interpolated),
 * the same precedent as `InventoryReportRepository` / `EventClaimRepository`.
 */
@Injectable()
export class TransfersReportRepository {
  async statusBuckets(tx: TenantTransaction, tenantId: string, scope: StockScope): Promise<TransfersStatusBucketRow[]> {
    return tx.execute<TransfersStatusBucketRow>(sql`
      SELECT it.status AS key, COUNT(*) AS "transferCount"
      FROM inventory_transfers it
      WHERE it.tenant_id = ${tenantId}
        AND ${visibleTransfer('it', scope)}
      GROUP BY it.status
      ORDER BY it.status
    `);
  }

  async destinationBuckets(tx: TenantTransaction, tenantId: string, scope: StockScope): Promise<TransfersDestinationBucketRow[]> {
    const destinationVisible = rawScopePredicate(sql`t.destination_location_id`, scope);
    return tx.execute<TransfersDestinationBucketRow>(sql`
      SELECT
        CASE WHEN ${destinationVisible} THEN t.destination_location_id::text ELSE ${HIDDEN_DESTINATION_KEY} END AS key,
        CASE WHEN ${destinationVisible} THEN l.name ELSE ${HIDDEN_DESTINATION_LABEL} END AS "destinationName",
        COALESCE(SUM(ti.quantity_dispatched - ti.quantity_received), 0) AS "inTransitQuantity",
        COUNT(DISTINCT t.id) AS "openTransferCount"
      FROM inventory_transfer_items ti
      JOIN inventory_transfers t ON t.tenant_id = ti.tenant_id AND t.id = ti.transfer_id
      JOIN locations l ON l.tenant_id = t.tenant_id AND l.id = t.destination_location_id
      WHERE ti.tenant_id = ${tenantId}
        AND t.status IN ('dispatched', 'partially_received')
        AND ${visibleTransfer('t', scope)}
      GROUP BY 1, 2
      ORDER BY 2
    `);
  }

  async variantBuckets(tx: TenantTransaction, tenantId: string, scope: StockScope): Promise<TransfersVariantBucketRow[]> {
    return tx.execute<TransfersVariantBucketRow>(sql`
      SELECT
        ti.product_variant_id AS key,
        pv.sku AS sku,
        p.name AS "productName",
        COALESCE(SUM(ti.quantity_dispatched - ti.quantity_received), 0) AS "inTransitQuantity"
      FROM inventory_transfer_items ti
      JOIN inventory_transfers t ON t.tenant_id = ti.tenant_id AND t.id = ti.transfer_id
      JOIN product_variants pv ON pv.tenant_id = ti.tenant_id AND pv.id = ti.product_variant_id
      JOIN products p ON p.tenant_id = pv.tenant_id AND p.id = pv.product_id
      WHERE ti.tenant_id = ${tenantId}
        AND t.status IN ('dispatched', 'partially_received')
        AND ${visibleTransfer('t', scope)}
      GROUP BY ti.product_variant_id, pv.sku, p.name
      ORDER BY pv.sku
    `);
  }

  /** `groupBy`-independent, always run. `inTransitQuantity` is the tenant-wide Σ; `openTransferCount`
   * counts the header rows (never the item rows). */
  async totals(tx: TenantTransaction, tenantId: string, scope: StockScope): Promise<TransfersTotalsRow> {
    const rows = await tx.execute<TransfersTotalsRow>(sql`
      WITH open_transfers AS (
        SELECT id
        FROM inventory_transfers ot
        WHERE ot.tenant_id = ${tenantId}
          AND ot.status IN ('dispatched', 'partially_received')
          AND ${visibleTransfer('ot', scope)}
      )
      SELECT
        COALESCE((
          SELECT SUM(ti.quantity_dispatched - ti.quantity_received)
          FROM inventory_transfer_items ti
          WHERE ti.tenant_id = ${tenantId}
            AND ti.transfer_id IN (SELECT id FROM open_transfers)
        ), 0) AS "inTransitQuantity",
        (SELECT COUNT(*) FROM open_transfers) AS "openTransferCount"
    `);
    return rows[0] ?? { inTransitQuantity: '0', openTransferCount: '0' };
  }
}
