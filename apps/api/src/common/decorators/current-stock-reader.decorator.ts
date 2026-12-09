import { createParamDecorator, type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import type { StockReader } from '../context/stock-reader';

/**
 * The stock reader `TenantGuard` built for this request. Pure so it can be tested without NestJS
 * internals. It reads ONLY `request.stockReader`: it never derives a reader from `authPrincipal`,
 * `platformPrincipal` or the sentinels of `tenantContext`.
 */
export function getStockReader(request: Pick<FastifyRequest, 'stockReader'>): StockReader {
  const reader = request.stockReader;
  if (!reader || (reader.kind !== 'tenant-user' && reader.kind !== 'platform-support')) {
    throw new UnauthorizedException('Authentication required.');
  }
  return reader;
}

/**
 * WSR-H6 U-R1: injects the discriminated `StockReader` for stock READ routes (ADR-0044). Reads only;
 * writes keep `@CurrentUser()`. `@CurrentReaderId()` stays for the seller-scope surfaces.
 */
export const CurrentStockReader = createParamDecorator((_data: unknown, ctx: ExecutionContext): StockReader =>
  getStockReader(ctx.switchToHttp().getRequest<FastifyRequest>()),
);
