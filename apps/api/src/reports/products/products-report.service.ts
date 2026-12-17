import { Injectable, ForbiddenException } from '@nestjs/common';
import type { PaginatedResult } from '@saas-inventory/types';
import { withTenantTransaction } from '../../database/tenant-context';
import type { StockReader } from '../../common/context/stock-reader';
import { LocationAuthorizationService } from '../../inventory/location-authorization.service';
import { locationsScope } from '../../inventory/stock-scope';
import type { ProductCatalogQueryDto } from './dto/product-catalog-query.dto';
import type { ProductCatalogRowDto } from './dto/product-catalog-response.dto';
import type { ProductCatalogRow } from './products-report.repository';
import { ProductsReportRepository } from './products-report.repository';

function toRowDto(row: ProductCatalogRow): ProductCatalogRowDto {
  return {
    productId: row.productId,
    productName: row.productName,
    ...(row.categoryId ? { categoryId: row.categoryId } : {}),
    variantId: row.variantId,
    sku: row.sku,
    status: row.status,
    maxPrice: Number(row.maxPrice),
    basePrice: Number(row.basePrice),
    availableQuantity: Number(row.availableQuantity),
    ...(row.attributes && Object.keys(row.attributes).length > 0 ? { attributes: row.attributes } : {}),
    ...(row.imageId ? { thumbnailUrl: `/api/v1/products/${row.productId}/images/${row.imageId}` } : {}),
  };
}

/**
 * `GET /reports/product-catalog` (OUI-004) — the operational product list, variant-grain, with a
 * live stock rollup. `COUNT(*) OVER()` rides on every returned row (`ProductsReportRepository`); a
 * 0-row page carries no such row, so `total` falls back to `0` explicitly rather than reading
 * `undefined`.
 */
@Injectable()
export class ProductsReportService {
  constructor(
    private readonly productsReportRepository: ProductsReportRepository,
    private readonly locationAuthorizationService: LocationAuthorizationService,
  ) {}

  /**
   * WSR-H6-D1 surfaces 8 and 10. With `inventory.view`: the stock is summed over the reader's scope (explicit `locationId` outside
   * it → uniform 403, P4). Without it (D-U3B-1): every quantity is 0 — empty scope — and an explicit `locationId` is a uniform 403.
   * The catalog's rows and `meta.total` never depend on hidden stock.
   */
  async listCatalog(
    tenantId: string,
    reader: StockReader,
    permissions: readonly string[],
    query: ProductCatalogQueryDto,
  ): Promise<PaginatedResult<ProductCatalogRowDto>> {
    const canViewInventory = permissions.includes('inventory.view');
    if (!canViewInventory && query.locationId) {
      throw new ForbiddenException('You are not authorized to view data of this location.');
    }
    const baseFilters = {
      q: query.q?.trim() || undefined,
      categoryId: query.categoryId,
      status: query.status,
      productStatus: query.productStatus,
      variantId: query.variantId,
      locationId: query.locationId,
      stock: query.stock,
    };

    return withTenantTransaction(tenantId, async (tx) => {
      const scope = canViewInventory ? await this.locationAuthorizationService.resolveStockScope(tx, tenantId, reader, query.locationId) : locationsScope([]);
      const filters = { ...baseFilters, scope };
      const rows = await this.productsReportRepository.list(tx, tenantId, filters, query.page, query.pageSize);
      const total = rows.length > 0 ? Number(rows[0]!.totalCount) : 0;

      return {
        data: rows.map(toRowDto),
        meta: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
        },
      };
    });
  }
}
