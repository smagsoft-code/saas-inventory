import { ForbiddenException } from '@nestjs/common';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { platformSupportReader, tenantUserReader } from '../common/context/stock-reader';
import { createStockReadTrace } from '../common/context/stock-read-trace';
import { inventoryBalances, locations } from '../database/schema';
import { LocationAuthorizationService } from './location-authorization.service';
import { ALL_LOCATIONS_SCOPE, locationsScope, scopeToSql, StockScopeUnresolvedError, type StockScope } from './stock-scope';

// Pure unit tests with mocks: they say nothing about real PostgreSQL behaviour (that stays with the
// integration suites, which this unit does not touch).
const dialect = new PgDialect();
const render = (query: SQL) => dialect.sqlToQuery(query);
const column = inventoryBalances.locationId;

function restrictedSql(scope: StockScope): SQL {
  const predicate = scopeToSql(column, scope);
  if (predicate.kind !== 'restricted') throw new Error('expected a restricted predicate');
  return predicate.sql;
}

describe('scopeToSql', () => {
  it('all: contributes no location predicate', () => {
    expect(scopeToSql(column, ALL_LOCATIONS_SCOPE)).toEqual({ kind: 'unrestricted' });
  });

  it('locations with ids: []: SQL false, never "no filter"', () => {
    const predicate = scopeToSql(column, locationsScope([]));
    expect(predicate.kind).toBe('restricted');
    const { sql, params } = render(restrictedSql(locationsScope([])));
    expect(sql).toBe('false');
    expect(params).toEqual([]);
  });

  it('locations with ids: a parameterised IN, ids never inlined', () => {
    const { sql, params } = render(restrictedSql(locationsScope(['loc-a', "loc-b'; drop table x;--"])));
    expect(sql).toMatch(/"location_id" in \(\$1, \$2\)/i);
    expect(sql).not.toContain('loc-a');
    expect(sql).not.toContain('drop table');
    expect(params).toEqual(['loc-a', "loc-b'; drop table x;--"]);
  });

  it('presence of ids is told apart from its length: [] is restricted, a missing list is rejected', () => {
    expect(scopeToSql(column, locationsScope([])).kind).toBe('restricted');
    const noIds = { kind: 'locations' } as unknown as StockScope;
    expect(() => scopeToSql(column, noIds)).toThrow(StockScopeUnresolvedError);
  });

  it('an unresolved or malformed scope is rejected, never treated as all', () => {
    for (const bad of [undefined, null, {}, { kind: 'unresolved' }, { kind: 'locations', ids: 'a' }, 'all']) {
      expect(() => scopeToSql(column, bad as unknown as StockScope)).toThrow(StockScopeUnresolvedError);
    }
  });

  it('a built scope is frozen so ids cannot be widened after resolution', () => {
    const ids = ['a'];
    const scope = locationsScope(ids);
    ids.push('b');
    expect(scope.kind === 'locations' && scope.ids).toEqual(['a']);
    expect(Object.isFrozen(scope)).toBe(true);
  });
});

/** Fake tx for `getOperatingScope`: the founder lookup is the `select().from().innerJoin().where()`
 * chain, the assignments lookup is `select().from().where()`. Every `where` argument is captured so the
 * real predicate can be inspected. */
function fakeTx(options: { founderRows?: unknown[]; assignmentRows?: unknown[]; fail?: Error }) {
  const founderWheres: SQL[] = [];
  const tx = {
    select: () => ({
      from: () => ({
        innerJoin: () => ({
          where: async (condition: SQL) => {
            founderWheres.push(condition);
            if (options.fail) throw options.fail;
            return options.founderRows ?? [];
          },
        }),
        where: async () => {
          if (options.fail) throw options.fail;
          return options.assignmentRows ?? [];
        },
      }),
    }),
  };
  return { tx: tx as never, founderWheres };
}

/** Fake tx for the support location lookup (`select().from().where().limit()`); every `where` argument is captured. */
function locationsTx(rows: unknown[], fail?: Error) {
  const wheres: SQL[] = [];
  const tx = {
    select: () => ({
      from: () => ({
        where: (condition: SQL) => {
          wheres.push(condition);
          return {
            limit: async () => {
              if (fail) throw fail;
              return rows;
            },
          };
        },
      }),
    }),
  };
  return { tx: tx as never, wheres };
}

describe('LocationAuthorizationService.resolveStockScope', () => {
  const service = new LocationAuthorizationService();

  it('founding Administrador keeps the global scope', async () => {
    const { tx } = fakeTx({ founderRows: [{ roleId: 'r1' }] });
    expect(await service.resolveStockScope(tx, 't', 'u')).toEqual({ kind: 'all' });
  });

  it('founding Administrador asking for one location is narrowed to it', async () => {
    const { tx } = fakeTx({ founderRows: [{ roleId: 'r1' }] });
    expect(await service.resolveStockScope(tx, 't', 'u', 'loc-1')).toEqual({ kind: 'locations', ids: ['loc-1'] });
  });

  it('the founder lookup requires name = Administrador AND is_system_default = true', async () => {
    const { tx, founderWheres } = fakeTx({ founderRows: [] });
    await service.resolveStockScope(tx, 't', 'u');
    const { sql, params } = render(founderWheres[0]!);
    expect(sql).toContain('"roles"."name" = $');
    expect(sql).toContain('"roles"."is_system_default" = $');
    expect(params).toContain('Administrador');
    expect(params).toContain(true);
  });

  it('a custom role named "Administrador" (not a system default) stays restricted', async () => {
    // The DB-side predicate (asserted above) excludes it, so the lookup finds no founder row.
    const { tx } = fakeTx({ founderRows: [], assignmentRows: [{ locationId: 'a' }] });
    expect(await service.resolveStockScope(tx, 't', 'u')).toEqual({ kind: 'locations', ids: ['a'] });
  });

  it('restricted caller without assignments: explicit locations [], not all', async () => {
    const { tx } = fakeTx({});
    const scope = await service.resolveStockScope(tx, 't', 'u');
    expect(scope).toEqual({ kind: 'locations', ids: [] });
    expect(scopeToSql(column, scope).kind).toBe('restricted');
  });

  it('restricted caller: requested location outside the assignments is 403, inside is narrowed to it', async () => {
    const { tx } = fakeTx({ assignmentRows: [{ locationId: 'a' }] });
    await expect(service.resolveStockScope(tx, 't', 'u', 'zzz')).rejects.toThrow(ForbiddenException);
    expect(await service.resolveStockScope(tx, 't', 'u', 'a')).toEqual({ kind: 'locations', ids: ['a'] });
  });

  it('a lookup failure rejects; it never degrades to the global scope', async () => {
    const { tx } = fakeTx({ fail: new Error('db down') });
    await expect(service.resolveStockScope(tx, 't', 'u')).rejects.toThrow('db down');
  });
});

describe('LocationAuthorizationService.resolveStockScope — StockReader (WSR-H6 U-R1)', () => {
  const service = new LocationAuthorizationService();
  /** A transaction that fails the test if anything touches it: proves "no tenant-side lookup". */
  const untouchedTx = new Proxy({}, { get: () => { throw new Error('the transaction must not be used for this reader'); } }) as never;
  const userReader = tenantUserReader('t', 'user-1');
  const supportReader = platformSupportReader('t', 'admin-1', 'session-1');

  it('tenant-user: delegates with the real user id — founding Administrador keeps the global scope', async () => {
    const { tx } = fakeTx({ founderRows: [{ roleId: 'r1' }] });
    expect(await service.resolveStockScope(tx, 't', userReader)).toEqual({ kind: 'all' });
    expect(await service.resolveStockScope(tx, 't', userReader, 'loc-1')).toEqual({ kind: 'locations', ids: ['loc-1'] });
  });

  it('tenant-user: a restricted reader keeps its assignments, an empty set stays explicit, an outside location is 403', async () => {
    const { tx } = fakeTx({ assignmentRows: [{ locationId: 'a' }] });
    expect(await service.resolveStockScope(tx, 't', userReader)).toEqual({ kind: 'locations', ids: ['a'] });
    expect(await service.resolveStockScope(tx, 't', userReader, 'a')).toEqual({ kind: 'locations', ids: ['a'] });
    await expect(service.resolveStockScope(tx, 't', userReader, 'zzz')).rejects.toThrow(ForbiddenException);

    const { tx: emptyTx } = fakeTx({});
    expect(await service.resolveStockScope(emptyTx, 't', userReader)).toEqual({ kind: 'locations', ids: [] });
  });

  it('tenant-user: a lookup failure rejects; it never degrades to the global scope', async () => {
    const { tx } = fakeTx({ fail: new Error('db down') });
    await expect(service.resolveStockScope(tx, 't', userReader)).rejects.toThrow('db down');
  });

  it('platform-support (U-R2): without a locationId the scope is all, with no tenant-side query and no use of the admin id', async () => {
    const scope = await service.resolveStockScope(untouchedTx, 't', supportReader);
    expect(scope).toEqual({ kind: 'all' });
    expect(scopeToSql(column, scope).kind).toBe('unrestricted');
  });

  it('platform-support: an explicit location of THIS tenant narrows to it; the lookup is by tenant, id and not-deleted only', async () => {
    const { tx, wheres } = locationsTx([{ id: 'loc-1' }]);
    expect(await service.resolveStockScope(tx, 't', supportReader, 'loc-1')).toEqual({ kind: 'locations', ids: ['loc-1'] });
    const { sql, params } = render(wheres[0]!);
    expect(sql).toContain('"locations"."tenant_id" = $');
    expect(sql).toContain('"locations"."id" = $');
    expect(sql).toMatch(/"locations"."deleted_at" is null/i);
    expect(params).toEqual(['t', 'loc-1']);
    expect(JSON.stringify(params)).not.toContain('admin-1');
  });

  it('platform-support: an inactive (not deleted) location is accepted — the lookup does not filter on status', async () => {
    const { tx, wheres } = locationsTx([{ id: 'loc-inactive' }]);
    expect(await service.resolveStockScope(tx, 't', supportReader, 'loc-inactive')).toEqual({ kind: 'locations', ids: ['loc-inactive'] });
    expect(render(wheres[0]!).sql).not.toContain('"status"');
  });

  it('platform-support: a foreign, unknown or deleted location is the SAME 403 (the lookup finds no row), never a hint of existence', async () => {
    const errors: unknown[] = [];
    for (const id of ['loc-of-another-tenant', 'loc-unknown', 'loc-deleted']) {
      const { tx } = locationsTx([]);
      errors.push(await service.resolveStockScope(tx, 't', supportReader, id).catch((e: unknown) => e));
    }
    for (const error of errors) {
      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).message).toBe('You are not authorized to view data of this location.');
    }
    expect(new Set(errors.map((e) => JSON.stringify((e as ForbiddenException).getResponse()))).size).toBe(1);
  });

  it('platform-support: a failing location lookup rejects; it never degrades to all', async () => {
    const { tx } = locationsTx([], new Error('db down'));
    await expect(service.resolveStockScope(tx, 't', supportReader, 'loc-1')).rejects.toThrow('db down');
  });

  it('platform-support: never queries users, roles or assignments (the admin id is not a users.id) — only the locations table is read', async () => {
    const tables: unknown[] = [];
    const tx = {
      select: () => ({
        from: (table: unknown) => {
          tables.push(table);
          return { where: () => ({ limit: async () => [{ id: 'loc-1' }] }) };
        },
      }),
    };
    await service.resolveStockScope(tx as never, 't', supportReader, 'loc-1');
    expect(tables).toEqual([locations]);
  });

  it('platform-support: the trace receives the scope really applied, and nothing when the resolution is refused', async () => {
    const all = createStockReadTrace();
    await service.resolveStockScope(untouchedTx, 't', supportReader, undefined, all);
    expect(all.applied).toBe('all');

    const one = createStockReadTrace();
    await service.resolveStockScope(locationsTx([{ id: 'loc-1' }]).tx, 't', supportReader, 'loc-1', one);
    expect(one.applied).toBe('location');

    const refused = createStockReadTrace();
    await service.resolveStockScope(locationsTx([]).tx, 't', supportReader, 'loc-x', refused).catch(() => undefined);
    expect(refused.applied).toBeUndefined();
  });

  it('tenant-user: the trace is left untouched (only support is traced) and behaviour is unchanged', async () => {
    const trace = createStockReadTrace();
    const { tx } = fakeTx({ founderRows: [{ roleId: 'r1' }] });
    expect(await service.resolveStockScope(tx, 't', userReader, undefined, trace)).toEqual({ kind: 'all' });
    expect(trace.applied).toBeUndefined();
  });

  it('a reader of another tenant is refused for both variants, before any lookup', async () => {
    await expect(service.resolveStockScope(untouchedTx, 'other-tenant', userReader)).rejects.toThrow(ForbiddenException);
    await expect(service.resolveStockScope(untouchedTx, 'other-tenant', supportReader)).rejects.toThrow(ForbiddenException);
  });

  it('a malformed reader is refused (fail closed), never treated as unrestricted', async () => {
    for (const bad of [null, undefined, {}, { kind: 'all', tenantId: 't' }, { kind: 'tenant-user', tenantId: 't' }, { kind: 'tenant-user', tenantId: 't', userId: '' }]) {
      await expect(service.resolveStockScope(untouchedTx, 't', bad as never)).rejects.toThrow(ForbiddenException);
    }
  });
});

describe('resolveReadScope compatibility', () => {
  it('keeps its own contract (`{}` for unrestricted) unchanged by resolveStockScope', async () => {
    const { tx } = fakeTx({ founderRows: [{ roleId: 'r1' }] });
    const service = new LocationAuthorizationService();
    expect(await service.resolveReadScope(tx, 't', 'u')).toEqual({});
    expect(await service.resolveStockScope(tx, 't', 'u')).toEqual({ kind: 'all' });
  });
});
