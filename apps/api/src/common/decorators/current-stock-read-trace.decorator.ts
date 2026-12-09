import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { createStockReadTrace, type StockReadTrace } from '../context/stock-read-trace';

/**
 * The request's stock-read trace: created by the SERVER on first use and kept on the request, so the controller hands the
 * same collector to the service and `SupportReadAuditInterceptor` reads it afterwards. Pure so it can be tested without
 * NestJS internals. Nothing from the client (headers, query, body) is read or stored.
 */
export function getStockReadTrace(request: Pick<FastifyRequest, 'stockReadTrace'>): StockReadTrace {
  request.stockReadTrace ??= createStockReadTrace();
  return request.stockReadTrace;
}

/** WSR-H6 U-R2: injects the per-request `StockReadTrace` for stock READ routes that resolve their scope. */
export const CurrentStockReadTrace = createParamDecorator((_data: unknown, ctx: ExecutionContext): StockReadTrace =>
  getStockReadTrace(ctx.switchToHttp().getRequest<FastifyRequest>()),
);
