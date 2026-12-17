import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { StockReader } from '../../common/context/stock-reader';
import { CurrentStockReader } from '../../common/decorators/current-stock-reader.decorator';
import { CurrentTenant } from '../../common/decorators/current-tenant.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { withTenantTransaction } from '../../database/tenant-context';
import { LocationAuthorizationService } from '../location-authorization.service';
import { ProductsInStockRepository } from '../repositories/products-in-stock.repository';
import { ListProductsInStockQueryDto } from './dto/list-products-in-stock-query.dto';
import { ProductInStockResponseDto } from './dto/product-in-stock-response.dto';
import { SearchVariantsInStockQueryDto } from './dto/search-variants-in-stock-query.dto';
import { VariantInStockResponseDto } from './dto/variant-in-stock-response.dto';

/**
 * Which products have available stock (`quantity_available > 0`) at one location — backs
 * "Producto" on the New Transfer form (F17-TRANSFERS-AUDIT): the picker must only offer products
 * that can actually be transferred from the chosen source, not the tenant's whole catalog.
 *
 * WSR-H6-D1 surface 2 (ADR-0044 P4): the location is mandatory and must be inside the reader's scope — resolved by
 * `resolveStockScope` inside the same transaction; a location outside it (unassigned, unknown or of another tenant) is a
 * uniform 403, before any stock is read.
 */
@ApiTags('inventory-products-in-stock')
@Controller('inventory/products-in-stock')
export class ProductsInStockController {
  constructor(
    private readonly productsInStockRepository: ProductsInStockRepository,
    private readonly locationAuthorizationService: LocationAuthorizationService,
  ) {}

  /** Variant-grain search by product name or code — the New Transfer form's product search box. */
  @Get('variants')
  @RequirePermissions('inventory.view')
  @ApiOkResponse({ type: VariantInStockResponseDto, isArray: true })
  async searchVariants(
    @CurrentTenant() tenantId: string,
    @CurrentStockReader() reader: StockReader,
    @Query() query: SearchVariantsInStockQueryDto,
  ): Promise<VariantInStockResponseDto[]> {
    const rows = await withTenantTransaction(tenantId, async (tx) => {
      await this.locationAuthorizationService.resolveStockScope(tx, tenantId, reader, query.locationId);
      return this.productsInStockRepository.searchVariantsByLocation(tx, tenantId, query.locationId, query.q);
    });
    return rows.map((row) => ({ ...row, quantityAvailable: Number(row.quantityAvailable) }));
  }

  @Get()
  @RequirePermissions('inventory.view')
  @ApiOkResponse({ type: ProductInStockResponseDto, isArray: true })
  async list(
    @CurrentTenant() tenantId: string,
    @CurrentStockReader() reader: StockReader,
    @Query() query: ListProductsInStockQueryDto,
  ): Promise<ProductInStockResponseDto[]> {
    return withTenantTransaction(tenantId, async (tx) => {
      await this.locationAuthorizationService.resolveStockScope(tx, tenantId, reader, query.locationId);
      return this.productsInStockRepository.listByLocation(tx, tenantId, query.locationId);
    });
  }
}
