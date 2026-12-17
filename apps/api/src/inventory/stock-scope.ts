import { inArray, sql, type AnyColumn, type SQL } from 'drizzle-orm';

/**
 * WSR-H6 / ADR-0044: the location scope a stock *read* is evaluated under, resolved ONCE per request
 * (see `LocationAuthorizationService.resolveStockScope`) and passed explicitly to every query and label
 * builder of that request.
 *
 * Two valid states, discriminated by `kind` — never by the length of a list:
 *  - `all`: the caller is unrestricted (the founding Administrador, ADR-0035); no location predicate.
 *  - `locations`: the caller may see only `ids`. `ids: []` is a valid, explicit state meaning "nothing
 *    is visible" (ADR-0044 P4); it is NOT "no filter".
 *
 * An *unresolved* scope (`undefined`/`null`, a scope built by a caller that skipped resolution, or any
 * value that is not one of the two states above) is deliberately not part of this type: `scopeToSql`
 * rejects it at runtime with `StockScopeUnresolvedError`, so forgetting to resolve fails closed instead
 * of silently reading tenant-wide.
 */
export type StockScope = { readonly kind: 'all' } | { readonly kind: 'locations'; readonly ids: readonly string[] };

/** The predicate a scope contributes to a query. Explicit on both branches so a caller cannot confuse
 * "no restriction" with "scope not resolved" (a bare `undefined` would be ambiguous). */
export type ScopePredicate = { readonly kind: 'unrestricted' } | { readonly kind: 'restricted'; readonly sql: SQL };

/** Thrown when a query is asked to apply a scope that was never resolved or is malformed. */
export class StockScopeUnresolvedError extends Error {
  constructor() {
    super('Stock scope was not resolved; refusing to run a stock read without a location scope.');
    this.name = 'StockScopeUnresolvedError';
  }
}

export const ALL_LOCATIONS_SCOPE: StockScope = Object.freeze({ kind: 'all' });

/** A scope restricted to `ids`. `[]` stays `[]` (nothing visible). */
export function locationsScope(ids: readonly string[]): StockScope {
  return Object.freeze({ kind: 'locations', ids: Object.freeze([...ids]) });
}

/**
 * Converts a resolved scope into the predicate to place INSIDE the query that produces the data
 * (CTE, subquery, rollup) — not only in the outer `WHERE` (ADR-0044 P2).
 *
 *  - `all`                → `{ kind: 'unrestricted' }` (add nothing).
 *  - `locations`, `[]`    → `sql\`false\`` (never `inArray(col, [])`, whose behaviour is not relied on).
 *  - `locations`, ids     → `col IN (...)`, every id a bound parameter.
 *
 * The branch is decided by `kind` and by the array's *presence*; the length is only used to pick the
 * SQL for the restricted case, never to decide whether the caller is restricted.
 */
export function scopeToSql(column: AnyColumn, scope: StockScope): ScopePredicate {
  if (scope === null || typeof scope !== 'object') {
    throw new StockScopeUnresolvedError();
  }
  if (scope.kind === 'all') {
    return { kind: 'unrestricted' };
  }
  if (scope.kind === 'locations' && Array.isArray(scope.ids)) {
    return scope.ids.length === 0 ? { kind: 'restricted', sql: sql`false` } : { kind: 'restricted', sql: inArray(column, [...scope.ids]) };
  }
  throw new StockScopeUnresolvedError();
}

/**
 * The same rule as `scopeToSql`, for raw `sql` queries (CTEs, aggregate subqueries) where `column` is a SQL fragment such as
 * `sql\`ib.location_id\``: `all` → `true`, `locations []` → `false`, otherwise `column IN (...)` with every id bound. An unresolved or
 * malformed scope throws `StockScopeUnresolvedError` (fail closed).
 */
export function rawScopePredicate(column: SQL, scope: StockScope): SQL {
  if (scope === null || typeof scope !== 'object') {
    throw new StockScopeUnresolvedError();
  }
  if (scope.kind === 'all') {
    return sql`true`;
  }
  if (scope.kind === 'locations' && Array.isArray(scope.ids)) {
    return scope.ids.length === 0 ? sql`false` : sql`${column} IN (${sql.join(scope.ids.map((id) => sql`${id}`), sql`, `)})`;
  }
  throw new StockScopeUnresolvedError();
}
