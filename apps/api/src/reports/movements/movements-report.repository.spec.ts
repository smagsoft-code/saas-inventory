import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { ALL_LOCATIONS_SCOPE, locationsScope, StockScopeUnresolvedError, type StockScope } from '../../inventory/stock-scope';
import { MovementsReportRepository } from './movements-report.repository';

// Mock-tx unit tests: they inspect the SQL the repository builds. They are NOT evidence of how
// PostgreSQL executes it (that belongs to test/reports/movements-summary.integration.test.ts).
const dialect = new PgDialect();

function fakeTx() {
  const wheres: SQL[] = [];
  const tx = {
    select: () => ({
      from: () => ({
        where: (condition: SQL) => {
          wheres.push(condition);
          const chain = { groupBy: () => chain, orderBy: async () => [] };
          return chain;
        },
      }),
    }),
  };
  return { tx: tx as never, wheres };
}

const range = { gte: new Date('2026-09-01T00:00:00Z'), lt: new Date('2026-09-02T00:00:00Z') };

async function renderedWhere(run: (repo: MovementsReportRepository, tx: never) => Promise<unknown>) {
  const { tx, wheres } = fakeTx();
  await run(new MovementsReportRepository(), tx);
  expect(wheres).toHaveLength(1);
  return dialect.sqlToQuery(wheres[0]!);
}

const byPeriod = (scope: StockScope) => (repo: MovementsReportRepository, tx: never) =>
  repo.summaryByPeriod(tx, 't1', { scope, ...range, unit: 'day', timezone: 'UTC' });
const byType = (scope: StockScope) => (repo: MovementsReportRepository, tx: never) => repo.summaryByType(tx, 't1', { scope, ...range });

describe.each([
  ['summaryByPeriod', byPeriod],
  ['summaryByType', byType],
])('MovementsReportRepository.%s — WSR-H6 scope in the WHERE', (_name, build) => {
  it('all: no location predicate is added', async () => {
    const { sql, params } = await renderedWhere(build(ALL_LOCATIONS_SCOPE));
    expect(sql).not.toContain('location_id');
    expect(sql).not.toContain('false');
    expect(params).not.toContain('loc-a');
  });

  it('locations []: SQL false, so no movement can match', async () => {
    const { sql } = await renderedWhere(build(locationsScope([])));
    expect(sql).toMatch(/and false\b/i);
    expect(sql).not.toMatch(/location_id" in/i);
  });

  it('locations [a, b]: a parameterised IN on inventory_movements.location_id, ANDed with the tenant and date range', async () => {
    const { sql, params } = await renderedWhere(build(locationsScope(['loc-a', 'loc-b'])));
    expect(sql).toMatch(/"inventory_movements"\."tenant_id" = \$1/);
    expect(sql).toMatch(/"inventory_movements"\."location_id" in \(\$\d+, \$\d+\)/i);
    expect(sql).not.toContain('loc-a');
    expect(params).toEqual(expect.arrayContaining(['t1', 'loc-a', 'loc-b']));
  });

  it('an unresolved scope is rejected instead of reading tenant-wide', async () => {
    const { tx } = fakeTx();
    await expect(build(undefined as unknown as StockScope)(new MovementsReportRepository(), tx)).rejects.toThrow(StockScopeUnresolvedError);
  });
});
