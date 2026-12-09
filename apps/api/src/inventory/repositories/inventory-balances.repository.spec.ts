import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { ALL_LOCATIONS_SCOPE, locationsScope, StockScopeUnresolvedError, type StockScope } from '../stock-scope';
import { InventoryBalancesRepository } from './inventory-balances.repository';

// Mock-tx unit tests: they inspect the SQL the repository builds. They are NOT evidence of how
// PostgreSQL executes it, and no integration/RLS run backs them.
const dialect = new PgDialect();

function fakeTx() {
  const wheres: SQL[] = [];
  const tx = {
    select: () => ({
      from: () => ({
        where: (condition: SQL) => {
          wheres.push(condition);
          // Awaiting `where(...)` directly (count query, findById) or continuing the chain (page query).
          const chain = {
            orderBy: () => chain,
            limit: () => chain,
            offset: async () => [],
            then: (resolve: (rows: unknown[]) => unknown) => resolve([]),
          };
          return chain;
        },
      }),
    }),
  };
  return { tx: tx as never, wheres };
}

const list = (scope: StockScope, extra: { productVariantId?: string; locationId?: string } = {}) => (repo: InventoryBalancesRepository, tx: never) =>
  repo.listByTenant(tx, 't1', { scope, page: 2, pageSize: 10, ...extra });
const byId = (scope: StockScope) => (repo: InventoryBalancesRepository, tx: never) => repo.findById(tx, 't1', 'balance-1', scope);

async function renderedWheres(run: (repo: InventoryBalancesRepository, tx: never) => Promise<unknown>) {
  const { tx, wheres } = fakeTx();
  await run(new InventoryBalancesRepository(), tx);
  return wheres.map((w) => dialect.sqlToQuery(w));
}

describe('InventoryBalancesRepository.listByTenant — WSR-H6 scope in the WHERE', () => {
  it('applies the SAME scoped WHERE to the count and to the page query, so total and rows only see visible balances', async () => {
    const [count, page] = await renderedWheres(list(locationsScope(['loc-a', 'loc-b'])));
    expect(count).toBeDefined();
    expect(page).toBeDefined();
    expect(count!.sql).toMatch(/"inventory_balances"\."location_id" in \(\$\d+, \$\d+\)/i);
    expect(page!.sql).toBe(count!.sql);
    expect(page!.params).toEqual(count!.params);
    expect(count!.params).toEqual(expect.arrayContaining(['t1', 'loc-a', 'loc-b']));
  });

  it('keeps the scope ANDed with the tenant and the existing filters (a filter cannot widen it)', async () => {
    const [count] = await renderedWheres(list(locationsScope(['loc-a']), { productVariantId: 'v1', locationId: 'loc-a' }));
    expect(count!.sql).toMatch(/"inventory_balances"\."tenant_id" = \$1/);
    expect(count!.sql).toMatch(/"product_variant_id" = \$/);
    expect(count!.sql).toMatch(/"location_id" in \(\$\d+\)/i);
    expect(count!.sql).not.toMatch(/\bor\b/i);
  });

  it('locations []: SQL false in both queries, so nothing can match (never "no filter")', async () => {
    const [count, page] = await renderedWheres(list(locationsScope([])));
    for (const q of [count!, page!]) {
      expect(q.sql).toMatch(/and false\b/i);
      expect(q.sql).not.toMatch(/location_id" in/i);
    }
  });

  it('all: adds no location predicate', async () => {
    const [count] = await renderedWheres(list(ALL_LOCATIONS_SCOPE));
    expect(count!.sql).not.toContain('location_id');
    expect(count!.sql).not.toContain('false');
    expect(count!.sql).toMatch(/"inventory_balances"\."tenant_id" = \$1/);
  });

  it('an unresolved scope is rejected instead of reading tenant-wide', async () => {
    const { tx } = fakeTx();
    await expect(list(undefined as unknown as StockScope)(new InventoryBalancesRepository(), tx)).rejects.toThrow(StockScopeUnresolvedError);
  });
});

describe('InventoryBalancesRepository.findById — WSR-H6 scope inside the lookup', () => {
  it('puts tenant, id and the location predicate in ONE query (no fetch-then-check)', async () => {
    const wheres = await renderedWheres(byId(locationsScope(['loc-a'])));
    expect(wheres).toHaveLength(1);
    expect(wheres[0]!.sql).toMatch(/"inventory_balances"\."tenant_id" = \$1/);
    expect(wheres[0]!.sql).toMatch(/"inventory_balances"\."id" = \$2/);
    expect(wheres[0]!.sql).toMatch(/"inventory_balances"\."location_id" in \(\$\d+\)/i);
    expect(wheres[0]!.params).toEqual(expect.arrayContaining(['t1', 'balance-1', 'loc-a']));
  });

  it('locations []: SQL false, so no balance can be returned', async () => {
    const wheres = await renderedWheres(byId(locationsScope([])));
    expect(wheres).toHaveLength(1);
    expect(wheres[0]!.sql).toMatch(/and false\b/i);
  });

  it('all: tenant and id only', async () => {
    const wheres = await renderedWheres(byId(ALL_LOCATIONS_SCOPE));
    expect(wheres[0]!.sql).not.toContain('location_id');
    expect(wheres[0]!.sql).toMatch(/"inventory_balances"\."id" = \$2/);
  });

  it('an unresolved scope is rejected instead of reading tenant-wide', async () => {
    const { tx } = fakeTx();
    await expect(byId(undefined as unknown as StockScope)(new InventoryBalancesRepository(), tx)).rejects.toThrow(StockScopeUnresolvedError);
  });
});
