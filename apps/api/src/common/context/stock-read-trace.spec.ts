import { describe, expect, it } from 'vitest';
import { auditMarkersFor, createStockReadTrace } from './stock-read-trace';

describe('createStockReadTrace', () => {
  it('starts empty: nothing is resolved until the resolver records it', () => {
    expect(createStockReadTrace().applied).toBeUndefined();
  });

  it('records the applied kind once', () => {
    const all = createStockReadTrace();
    all.record('all');
    expect(all.applied).toBe('all');
    const one = createStockReadTrace();
    one.record('location');
    expect(one.applied).toBe('location');
  });

  it('is write-once: repeating the same kind is harmless, a different kind is refused and the first value stays', () => {
    const trace = createStockReadTrace();
    trace.record('location');
    expect(() => trace.record('location')).not.toThrow();
    expect(() => trace.record('all')).toThrow('already recorded');
    expect(trace.applied).toBe('location');
  });

  it('refuses an invalid kind and stays empty', () => {
    const trace = createStockReadTrace();
    for (const bad of ['', 'ALL', 'locations', 'unresolved', undefined, null, 1, {}]) {
      expect(() => trace.record(bad as never)).toThrow('Invalid stock read scope kind');
    }
    expect(trace.applied).toBeUndefined();
  });

  it('collectors are per request: one trace never leaks into another', () => {
    const a = createStockReadTrace();
    const b = createStockReadTrace();
    a.record('all');
    expect(b.applied).toBeUndefined();
    expect(() => b.record('location')).not.toThrow();
  });

  it('exposes no setter for `applied`: it can only be written through `record`', () => {
    const trace = createStockReadTrace();
    expect(() => {
      (trace as { applied: unknown }).applied = 'all';
    }).toThrow();
    expect(trace.applied).toBeUndefined();
  });
});

describe('auditMarkersFor', () => {
  it('maps the applied kind to the audit markers', () => {
    expect(auditMarkersFor({ applied: 'all' })).toEqual({ scope: 'all', locationFiltered: false });
    expect(auditMarkersFor({ applied: 'location' })).toEqual({ scope: 'location', locationFiltered: true });
  });

  it('an empty or missing trace is unresolved, never all', () => {
    expect(auditMarkersFor({ applied: undefined })).toEqual({ scope: 'unresolved', locationFiltered: null });
    expect(auditMarkersFor(undefined)).toEqual({ scope: 'unresolved', locationFiltered: null });
  });

  it('carries no location ids and no query values — only the two markers', () => {
    expect(Object.keys(auditMarkersFor({ applied: 'location' })).sort()).toEqual(['locationFiltered', 'scope']);
  });
});
