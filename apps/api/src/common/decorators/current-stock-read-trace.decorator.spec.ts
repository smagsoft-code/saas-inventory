import { describe, expect, it } from 'vitest';
import { createStockReadTrace } from '../context/stock-read-trace';
import { getStockReadTrace } from './current-stock-read-trace.decorator';

// Tests the pure function the decorator wraps: no NestJS internals.
describe('getStockReadTrace', () => {
  it('creates an empty, server-made trace on first use and stores it on the request', () => {
    const request: Parameters<typeof getStockReadTrace>[0] = {};
    const trace = getStockReadTrace(request);
    expect(trace.applied).toBeUndefined();
    expect(request.stockReadTrace).toBe(trace);
  });

  it('returns the SAME collector for the whole request, so what the resolver records is what the interceptor reads', () => {
    const request: Parameters<typeof getStockReadTrace>[0] = {};
    getStockReadTrace(request).record('all');
    expect(getStockReadTrace(request).applied).toBe('all');
    expect(request.stockReadTrace?.applied).toBe('all');
  });

  it('keeps an existing trace and never reads anything from the client (headers, query, body)', () => {
    const existing = createStockReadTrace();
    const request = { stockReadTrace: existing, headers: { 'x-scope': 'all' }, query: { scope: 'all' }, body: { scope: 'all' } } as Parameters<typeof getStockReadTrace>[0];
    expect(getStockReadTrace(request)).toBe(existing);
    expect(existing.applied).toBeUndefined();
  });

  it('two requests never share a trace', () => {
    const a: Parameters<typeof getStockReadTrace>[0] = {};
    const b: Parameters<typeof getStockReadTrace>[0] = {};
    getStockReadTrace(a).record('location');
    expect(getStockReadTrace(b).applied).toBeUndefined();
  });
});
