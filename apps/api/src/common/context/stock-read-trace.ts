/**
 * WSR-H6 U-R2 — the scope a support stock READ was actually evaluated under, traced from `resolveStockScope`
 * to `SupportReadAuditInterceptor` (resolver -> controller -> interceptor). It exists so `support.tenant_read` can
 * say what was applied instead of guessing it from the route.
 *
 * Deliberately tiny and server-made:
 *  - one collector per request, created by the server (`@CurrentStockReadTrace()`), never from client data;
 *  - WRITE-ONCE: the resolver records the applied kind once; repeating the same kind is harmless, a different one throws;
 *  - it carries a KIND only ('all' | 'location'). Never location ids, never query values (ADR-0036/0044 privacy rule).
 * A request whose resolver never ran leaves it empty, and the audit then says 'unresolved' — never a made-up `all`.
 */
export type StockReadScopeKind = 'all' | 'location';

export interface StockReadTrace {
  /** What the resolver applied, or `undefined` while nothing was resolved. */
  readonly applied: StockReadScopeKind | undefined;
  /** Called by the resolver with the scope it really resolved. */
  record(kind: StockReadScopeKind): void;
}

export function createStockReadTrace(): StockReadTrace {
  let applied: StockReadScopeKind | undefined;
  return {
    get applied() {
      return applied;
    },
    record(kind: StockReadScopeKind): void {
      if (kind !== 'all' && kind !== 'location') {
        throw new Error('Invalid stock read scope kind.');
      }
      if (applied !== undefined && applied !== kind) {
        throw new Error('The stock read scope was already recorded for this request.');
      }
      applied = kind;
    },
  };
}

/** The audit markers for a (possibly empty) trace: `scope` and `locationFiltered`. */
export function auditMarkersFor(trace: Pick<StockReadTrace, 'applied'> | undefined): {
  scope: 'all' | 'location' | 'unresolved';
  locationFiltered: boolean | null;
} {
  switch (trace?.applied) {
    case 'all':
      return { scope: 'all', locationFiltered: false };
    case 'location':
      return { scope: 'location', locationFiltered: true };
    default:
      return { scope: 'unresolved', locationFiltered: null };
  }
}
