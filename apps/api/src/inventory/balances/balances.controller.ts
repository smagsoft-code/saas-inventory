import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { PaginatedResult } from '@saas-inventory/types';
import type { StockReadTrace } from '../../common/context/stock-read-trace';
import type { StockReader } from '../../common/context/stock-reader';
import { CurrentStockReader } from '../../common/decorators/current-stock-reader.decorator';
import { CurrentStockReadTrace } from '../../common/decorators/current-stock-read-trace.decorator';
import { CurrentTenant } from '../../common/decorators/current-tenant.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { BalancesService } from './balances.service';
import { BalanceResponseDto } from './dto/balance-response.dto';
import { ListBalancesQueryDto } from './dto/list-balances-query.dto';

/**
 * Read-only inventory balances within the caller's own tenant only — `tenantId` always comes from
 * CurrentTenant, never client input. WSR-H6 / ADR-0044: both reads are narrowed to the reader's
 * assigned locations (founding Administrador: tenant-wide; zero assignments: nothing; an explicit
 * `locationId` outside the assignments: 403; a balance by id out of scope: 404). No write route here: every stock-affecting operation lives
 * under /inventory/adjustments or /inventory/transfers, each with its own auditable movement.
 */
@ApiTags('inventory-balances')
@Controller('inventory/balances')
export class BalancesController {
  constructor(private readonly balancesService: BalancesService) {}

  @Get()
  @RequirePermissions('inventory.view')
  @ApiOkResponse({ type: BalanceResponseDto, isArray: true })
  async list(
    @CurrentTenant() tenantId: string,
    @CurrentStockReader() reader: StockReader,
    @Query() query: ListBalancesQueryDto,
    @CurrentStockReadTrace() trace: StockReadTrace,
  ): Promise<PaginatedResult<BalanceResponseDto>> {
    return this.balancesService.list(tenantId, reader, query, trace);
  }

  @Get(':id')
  @RequirePermissions('inventory.view')
  @ApiOkResponse({ type: BalanceResponseDto })
  async getById(
    @CurrentTenant() tenantId: string,
    @CurrentStockReader() reader: StockReader,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentStockReadTrace() trace: StockReadTrace,
  ): Promise<BalanceResponseDto> {
    return this.balancesService.getById(tenantId, reader, id, trace);
  }
}
