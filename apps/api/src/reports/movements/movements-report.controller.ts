import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { StockReadTrace } from '../../common/context/stock-read-trace';
import type { StockReader } from '../../common/context/stock-reader';
import { CurrentStockReader } from '../../common/decorators/current-stock-reader.decorator';
import { CurrentStockReadTrace } from '../../common/decorators/current-stock-read-trace.decorator';
import { CurrentTenant } from '../../common/decorators/current-tenant.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { MovementsSummaryQueryDto } from './dto/movements-summary-query.dto';
import { MovementsSummaryResponseDto } from './dto/movements-summary-response.dto';
import { MovementsReportService } from './movements-report.service';

/**
 * FASE 18 read-side (F18-07). Reuses `inventory.view` as-is — F18-01's ratified decision: no
 * `reports.*`/`analytics.*` permission family, a report gates on the `*.view` permission of the
 * domain it reports on, exactly like `GET /inventory/movements`, `GET /reports/inventory-summary`
 * and `metrics.md`'s `KPI-INV-MOVEMENTS` / `MOV-*` rows already name.
 *
 * WSR-H6 / ADR-0044: scoped to the reader's assigned locations (the founding Administrador stays
 * tenant-wide; zero assignments sees nothing; an explicit `locationId` outside the assignments is a
 * 403). The scope is resolved once per request in the service. (This report used to be tenant-wide;
 * `GET /inventory/movements` and the other stock reads still are until their own WSR-H6 units.)
 */
@ApiTags('reports')
@Controller('reports')
export class MovementsReportController {
  constructor(private readonly movementsReportService: MovementsReportService) {}

  @Get('movements-summary')
  @RequirePermissions('inventory.view')
  @ApiOkResponse({ type: MovementsSummaryResponseDto })
  async movementsSummary(
    @CurrentTenant() tenantId: string,
    @CurrentStockReader() reader: StockReader,
    @Query() query: MovementsSummaryQueryDto,
    @CurrentStockReadTrace() trace: StockReadTrace,
  ): Promise<MovementsSummaryResponseDto> {
    return this.movementsReportService.getMovementsSummary(tenantId, reader, query, trace);
  }
}
