import { generateId } from '@saas-inventory/shared';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TENANT_TABLE_NAMES } from '../../src/database/tenant-tables';
import {
  appPlatformIntegrationTestsEnabled,
  getAppPublicResolverDatabaseUrl,
  getAppTenantClient,
  getMigratorDb,
  integrationTestsEnabled,
  withTenantSql,
} from './helpers';
import { seedTenant, type Seeded } from './rls-fixtures';

/**
 * GAP-F19-RLS-IDOR-DEPTH — RLS sweep over the tenant-owned tables that `multi-tenancy-rls.integration.test.ts` does NOT cover
 * (the 36 below; that file keeps warehouses, categories, brands, customers, users, tenant_settings, tenant_logos and
 * auth_refresh_tokens, and event-processor.integration.test.ts keeps event_outbox).
 *
 * Real PostgreSQL, real `app_tenant` role (RLS applies, FORCE ROW LEVEL SECURITY), two twin tenants A and B seeded with SQL through
 * the migrator (no HTTP, no services). For every table, in both directions:
 *   - CONTROL        both tenants have seeded rows, so nothing below can pass on an empty table;
 *   - NO CONTEXT     without `app.tenant_id` the table shows no rows;
 *   - READ           a tenant sees all of its own rows and none of any other tenant's;
 *   - UPDATE         where app_tenant has UPDATE, an UPDATE aimed at the other tenant's rows changes nothing;
 *   - TRIGGER        where app_tenant can UPDATE the table, moving its own rows to the other tenant is stopped by the BEFORE UPDATE trigger
 *                    prevent_tenant_id_change (SQLSTATE P0001), which fires before RLS WITH CHECK: NOT RLS WITH CHECK evidence;
 *   - DELETE         where app_tenant has DELETE, a DELETE aimed at the other tenant's rows changes nothing.
 * After EVERY mutation attempt the other tenant's rows are read back through the migrator and compared with a fingerprint taken
 * before. Titles say what each result proves: `[RLS]` vs `[GRANT only]`. A refusal with SQLSTATE 42501 on a table where app_tenant has
 * no UPDATE/DELETE privilege is evidence of the GRANT model (migrations), NOT of row-level security, and is labelled so; the RLS
 * evidence for those tables is the READ test (and the UPDATE test where granted).
 *
 * Not generalised here (needs one valid foreign-tenant row per table): INSERT with another tenant's `tenant_id`, which
 * multi-tenancy-rls.integration.test.ts proves for warehouses and rls-insert-check.integration.test.ts covers for all 45 tables
 * (its fixtures live in rls-fixtures.ts, shared with this file). The privilege matrix below is itself checked against the catalog, so a
 * grant change makes the matrix test fail instead of silently changing what the other tests prove.
 *
 * `app_public_resolver` is a different role with different policies and is verified in its own block at the end — it is
 * intentionally NOT tenant-isolated (the QR code is the capability) and is never mixed with the app_tenant results.
 *
 * Seeding assumptions are self-checked: before the first INSERT into a table the fixture compares its columns with the NOT NULL,
 * default-less, non-generated columns in information_schema and fails with the table and column names if the schema moved on.
 * Written against migrations 0000-0052; NOT executed when it was added.
 */

/** Covered elsewhere — the exhaustiveness test requires COVERED ∪ SWEEP = TENANT_TABLE_NAMES. */
const COVERED_ELSEWHERE = ['warehouses', 'categories', 'brands', 'customers', 'users', 'tenant_settings', 'tenant_logos', 'auth_refresh_tokens', 'event_outbox'] as const;

/**
 * What app_tenant may do with each remaining table (migrations cited; verified against the catalog by the matrix test).
 *  update: 'table'  = UPDATE on the whole table;  'column' = UPDATE on some columns only (probe = a granted column);  'denied' = no UPDATE.
 *  probe : a real column for the no-op `set probe = probe` (role_permissions, user_roles, user_location_assignments and
 *          category_attributes have no `id` column).
 */
interface SweepTable {
  name: string;
  update: 'table' | 'column' | 'denied';
  probe: string;
  deletable: boolean;
}
const SWEEP: readonly SweepTable[] = [
  { name: 'roles', update: 'table', probe: 'id', deletable: false }, // 0002:109
  { name: 'role_permissions', update: 'denied', probe: 'granted_at', deletable: true }, // 0002:107
  { name: 'user_roles', update: 'denied', probe: 'assigned_at', deletable: true }, // 0002:111
  { name: 'audit_log', update: 'denied', probe: 'created_at', deletable: false }, // 0002:105 (append-only)
  { name: 'locations', update: 'table', probe: 'id', deletable: false }, // 0005:116
  { name: 'user_location_assignments', update: 'denied', probe: 'assigned_at', deletable: true }, // 0006:21
  { name: 'attribute_definitions', update: 'table', probe: 'id', deletable: false }, // 0003:313
  { name: 'attribute_options', update: 'table', probe: 'id', deletable: false }, // 0003:315
  { name: 'category_attributes', update: 'table', probe: 'display_order', deletable: true }, // 0003:321
  { name: 'suppliers', update: 'table', probe: 'id', deletable: false }, // 0003:335
  { name: 'tenant_price_policies', update: 'table', probe: 'id', deletable: false }, // 0003:337
  { name: 'products', update: 'table', probe: 'id', deletable: false }, // 0003:333
  { name: 'product_variants', update: 'table', probe: 'id', deletable: false }, // 0003:331
  { name: 'product_images', update: 'table', probe: 'id', deletable: true }, // 0003:323
  { name: 'product_serials', update: 'table', probe: 'id', deletable: false }, // 0003:329
  { name: 'product_lots', update: 'denied', probe: 'id', deletable: false }, // 0003:325
  { name: 'product_price_history', update: 'table', probe: 'id', deletable: false }, // 0003:327
  { name: 'qr_codes', update: 'table', probe: 'id', deletable: false }, // 0004:27
  { name: 'inventory_balances', update: 'table', probe: 'id', deletable: false }, // 0005:110
  { name: 'inventory_movements', update: 'denied', probe: 'id', deletable: false }, // 0005:114 (append-only ledger)
  { name: 'inventory_transfers', update: 'table', probe: 'id', deletable: false }, // 0007:112
  { name: 'inventory_transfer_items', update: 'table', probe: 'id', deletable: true }, // 0007:104
  { name: 'inventory_transfer_receipts', update: 'denied', probe: 'id', deletable: false }, // 0007:109
  { name: 'inventory_transfer_receipt_items', update: 'denied', probe: 'id', deletable: false }, // 0007:107
  { name: 'import_mapping_templates', update: 'table', probe: 'id', deletable: true }, // 0008:90
  { name: 'import_jobs', update: 'table', probe: 'id', deletable: false }, // 0008:86
  { name: 'import_job_rows', update: 'table', probe: 'id', deletable: false }, // 0008:84
  { name: 'carts', update: 'table', probe: 'id', deletable: true }, // 0009:243
  { name: 'cart_items', update: 'table', probe: 'id', deletable: true }, // 0009:241
  { name: 'orders', update: 'table', probe: 'id', deletable: false }, // 0009:251
  { name: 'order_items', update: 'column', probe: 'unit_price_snapshot', deletable: true }, // 0009:249 + 0040:14 (UPDATE on 4 columns only)
  { name: 'order_payments', update: 'denied', probe: 'id', deletable: false }, // 0039:31
  { name: 'price_approvals', update: 'table', probe: 'id', deletable: false }, // 0009:253
  { name: 'sales_returns', update: 'table', probe: 'id', deletable: false }, // 0009:260
  { name: 'sales_return_items', update: 'table', probe: 'id', deletable: false }, // 0009:258
  { name: 'idempotency_keys', update: 'denied', probe: 'id', deletable: true }, // 0011:24
];

// ---- helpers ---------------------------------------------------------------------------------------------------------------------

async function attempt<T>(work: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; code: string | undefined }> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    return { ok: false, code: (error as { code?: string }).code };
  }
}

describe.skipIf(!integrationTestsEnabled)('RLS sweep — tenant-owned tables not covered by multi-tenancy-rls (app_tenant), and the app_public_resolver role', () => {
  let migrator: ReturnType<typeof getMigratorDb>['client'];
  let appTenant: ReturnType<typeof getAppTenantClient>;
  let A: Seeded;
  let B: Seeded;

  /** How many rows a tenant has, and a fingerprint of their full content, read through the migrator (RLS does not apply to it). */
  async function snapshot(table: string, tenantId: string): Promise<{ n: number; fingerprint: string }> {
    if (!/^[a-z_]+$/.test(table)) throw new Error(`unsafe table name ${table}`);
    const [row] = await migrator.unsafe(
      `select count(*)::int as n, md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as fingerprint from ${table} x where x.tenant_id = $1`,
      [tenantId] as never[],
    );
    return { n: Number(row?.['n']), fingerprint: String(row?.['fingerprint']) };
  }

  beforeAll(async () => {
    migrator = getMigratorDb().client;
    appTenant = getAppTenantClient();
    const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    // a real permission code (the permissions table is platform data seeded by the migrations)
    const [permission] = await migrator`select code from permissions order by code limit 1`;
    if (permission === undefined) throw new Error('the permissions catalog is empty: the migrations seed it');
    const permissionCode = String(permission['code']);
    await migrator.begin(async (tx) => {
      A = await seedTenant(tx, 'a', stamp, permissionCode);
      B = await seedTenant(tx, 'b', stamp, permissionCode);
    });
  }, 120_000);

  afterAll(async () => {
    await appTenant?.end();
    await migrator?.end();
  });

  /**
   * `withTenantSql` on the app_tenant connection that first asks PostgreSQL, inside the same transaction that then runs the statement
   * under test, who the session is. This is a direct login with no `SET ROLE`: the effective role (`current_user`) and the login role
   * (`session_user`) are asserted separately, and neither is inferred from the connection URL.
   */
  function asAppTenant<T>(tenantId: string | undefined, fn: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
    return withTenantSql(appTenant, tenantId, async (tx) => {
      const [identity] = await tx.unsafe(`select current_user::text as current_user_name, session_user::text as session_user_name`);
      expect(identity?.['current_user_name'], 'current_user (effective role) of the transaction under test').toBe('app_tenant');
      expect(identity?.['session_user_name'], 'session_user (login role) of the transaction under test').toBe('app_tenant');
      return fn(tx);
    });
  }

  // ---- registry ---------------------------------------------------------------------------------------------------------------------
  describe('exhaustiveness and privilege matrix', () => {
    it('every tenant-owned table is either covered elsewhere or in this sweep — exactly once', () => {
      const sweepNames = SWEEP.map((s) => s.name);
      expect(new Set(sweepNames).size, 'duplicate table in SWEEP').toBe(sweepNames.length);
      for (const name of COVERED_ELSEWHERE) expect(sweepNames, `${name} is covered elsewhere`).not.toContain(name);
      expect([...COVERED_ELSEWHERE, ...sweepNames].sort()).toEqual([...TENANT_TABLE_NAMES].sort());
    });

    it.each(SWEEP.map((s) => [s.name, s] as const))('%s: the UPDATE/DELETE privilege matrix of this file matches the catalog for app_tenant', async (_name, spec) => {
      const [row] = await migrator.unsafe(
        `select has_table_privilege('app_tenant', $1, 'UPDATE') as upd_table,
                has_any_column_privilege('app_tenant', $1, 'UPDATE') as upd_any,
                has_column_privilege('app_tenant', $1, $2, 'UPDATE') as upd_probe,
                has_table_privilege('app_tenant', $1, 'DELETE') as del`,
        [`public.${spec.name}`, spec.probe] as never[],
      );
      expect({ upd_table: row?.['upd_table'], upd_any: row?.['upd_any'], upd_probe: row?.['upd_probe'], del: row?.['del'] }).toEqual({
        upd_table: spec.update === 'table',
        upd_any: spec.update !== 'denied',
        upd_probe: spec.update !== 'denied',
        del: spec.deletable,
      });
    });
  });

  // ---- the sweep ---------------------------------------------------------------------------------------------------------------------
  for (const spec of SWEEP) {
    describe(spec.name, () => {
      const t = spec.name;

      it('CONTROL — both twin tenants have rows in this table (otherwise nothing below proves anything)', async () => {
        const a = await snapshot(t, A.tenantId);
        const b = await snapshot(t, B.tenantId);
        expect(a.n, `${t}: tenant A has no seeded row`).toBeGreaterThan(0);
        expect(b.n, `${t}: tenant B has no seeded row`).toBeGreaterThan(0);
      });

      it('[RLS] without tenant context the table shows no rows', async () => {
        expect((await snapshot(t, A.tenantId)).n).toBeGreaterThan(0); // not vacuous
        const rows = await asAppTenant(undefined, (tx) => tx.unsafe(`select count(*)::int as n from ${t}`));
        expect(rows[0]?.['n']).toBe(0);
      });

      it('[RLS] each tenant reads all of its own rows and none of the other tenant’s', async () => {
        for (const [me, other] of [[A, B], [B, A]] as const) {
          const own = await snapshot(t, me.tenantId);
          const seen = await asAppTenant(me.tenantId, (tx) =>
            tx.unsafe(
              `select count(*) filter (where tenant_id = $1)::int as own,
                      count(*) filter (where tenant_id is distinct from $1)::int as foreign_rows,
                      count(*) filter (where tenant_id = $2)::int as other_tenant
               from ${t}`,
              [me.tenantId, other.tenantId] as never[],
            ),
          );
          expect(seen[0]?.['own'], `${t}: a tenant must see its own rows`).toBe(own.n);
          expect(seen[0]?.['foreign_rows'], `${t}: rows of OTHER tenants visible`).toBe(0);
          expect(seen[0]?.['other_tenant'], `${t}: rows of the twin tenant visible`).toBe(0);
        }
      });

      if (spec.update === 'denied') {
        it('[GRANT only — not RLS evidence] UPDATE is refused with SQLSTATE 42501 (no UPDATE privilege) and the other tenant’s rows are unchanged', async () => {
          const before = await snapshot(t, B.tenantId);
          const outcome = await attempt(() =>
            asAppTenant(A.tenantId, (tx) => tx.unsafe(`update ${t} set ${spec.probe} = ${spec.probe} where tenant_id = $1`, [B.tenantId] as never[])),
          );
          expect(outcome.ok, `${t}: app_tenant must not be able to UPDATE`).toBe(false);
          expect(!outcome.ok && outcome.code).toBe('42501');
          expect(await snapshot(t, B.tenantId)).toEqual(before);
        });
      } else {
        it(`[RLS] UPDATE aimed at the other tenant’s rows affects 0 rows and leaves them unchanged${spec.update === 'column' ? ' (column-level privilege)' : ''}`, async () => {
          const before = await snapshot(t, B.tenantId);
          expect(before.n).toBeGreaterThan(0);
          const result = await asAppTenant(A.tenantId, (tx) => tx.unsafe(`update ${t} set ${spec.probe} = ${spec.probe} where tenant_id = $1`, [B.tenantId] as never[]));
          expect(result.count, `${t}: a cross-tenant UPDATE must match no row`).toBe(0);
          expect(await snapshot(t, B.tenantId)).toEqual(before);
        });
      }

      if (spec.update === 'table') {
        it('[TRIGGER prevent_tenant_id_change — not RLS WITH CHECK evidence] a tenant cannot move its own rows to the other tenant (SQLSTATE P0001) and neither tenant’s rows change', async () => {
          const beforeA = await snapshot(t, A.tenantId);
          const beforeB = await snapshot(t, B.tenantId);
          const outcome = await attempt(() =>
            asAppTenant(A.tenantId, (tx) => tx.unsafe(`update ${t} set tenant_id = $1 where tenant_id = $2`, [B.tenantId, A.tenantId] as never[])),
          );
          expect(outcome.ok, `${t}: moving rows to another tenant must be rejected`).toBe(false);
          // BEFORE UPDATE trigger prevent_tenant_id_change (RAISE EXCEPTION, default SQLSTATE P0001) fires before RLS WITH CHECK is evaluated.
          expect(!outcome.ok && outcome.code, 'prevent_tenant_id_change trigger exception').toBe('P0001');
          expect(await snapshot(t, A.tenantId)).toEqual(beforeA);
          expect(await snapshot(t, B.tenantId)).toEqual(beforeB);
        });
      }

      if (spec.deletable) {
        it('[RLS] DELETE aimed at the other tenant’s rows affects 0 rows and leaves them in place', async () => {
          const before = await snapshot(t, B.tenantId);
          expect(before.n).toBeGreaterThan(0);
          const result = await asAppTenant(A.tenantId, (tx) => tx.unsafe(`delete from ${t} where tenant_id = $1`, [B.tenantId] as never[]));
          expect(result.count, `${t}: a cross-tenant DELETE must match no row`).toBe(0);
          expect(await snapshot(t, B.tenantId)).toEqual(before);
        });
      } else {
        it('[GRANT only — not RLS evidence] DELETE is refused with SQLSTATE 42501 (no DELETE privilege) and the other tenant’s rows are unchanged', async () => {
          const before = await snapshot(t, B.tenantId);
          const outcome = await attempt(() => asAppTenant(A.tenantId, (tx) => tx.unsafe(`delete from ${t} where tenant_id = $1`, [B.tenantId] as never[])));
          expect(outcome.ok, `${t}: app_tenant must not be able to DELETE`).toBe(false);
          expect(!outcome.ok && outcome.code).toBe('42501');
          expect(await snapshot(t, B.tenantId)).toEqual(before);
        });
      }
    });
  }

  // ---- app_public_resolver -----------------------------------------------------------------------------------------------------------
  /**
   * A DIFFERENT role with DIFFERENT rules (migrations 0003, 0004, 0018): it has no tenant context at all and is deliberately NOT
   * tenant-isolated — the unguessable QR code is the capability (api.md#public-endpoints). What is proven here is that it exposes only
   * what its policies and grants allow: active, unexpired QR codes; non-deleted products, variants and locations; only the granted
   * columns; no writes; nothing else. None of this is evidence about app_tenant.
   */
  describe.skipIf(!appPlatformIntegrationTestsEnabled)('app_public_resolver (separate role, separate policies — not tenant-isolated by design)', () => {
    let resolver: postgres.Sql;

    beforeAll(() => {
      resolver = postgres(getAppPublicResolverDatabaseUrl(), { max: 1 });
    });

    afterAll(async () => {
      await resolver?.end();
    });

    const allCodes = (): string[] => [A.qrActive, A.qrRevoked, A.qrExpired, B.qrActive, B.qrRevoked, B.qrExpired];

    it('qr_codes: only ACTIVE, UNEXPIRED codes are visible — of both tenants, since the role has no tenant context — never revoked or expired ones', async () => {
      const rows = await resolver.unsafe('select code from qr_codes where code = any($1)', [allCodes()] as never[]);
      expect(rows.map((r) => String(r['code'])).sort()).toEqual([A.qrActive, B.qrActive].sort());
    });

    it('the role ignores app.tenant_id: setting it to tenant A changes nothing (documents that it is capability-based, not tenant-isolated)', async () => {
      const rows = await resolver.begin(async (tx) => {
        await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [A.tenantId] as never[]);
        return tx.unsafe('select code from qr_codes where code = any($1)', [allCodes()] as never[]);
      });
      expect(rows.map((r) => String(r['code'])).sort()).toEqual([A.qrActive, B.qrActive].sort());
    });

    it('products: soft-deleted products are invisible; only (id, name) may be read', async () => {
      const ids = [A.ids['product'], A.ids['productDeleted'], B.ids['product'], B.ids['productDeleted']];
      const rows = await resolver.unsafe('select id, name from products where id = any($1)', [ids] as never[]);
      expect(rows.map((r) => String(r['id'])).sort()).toEqual([A.ids['product'], B.ids['product']].sort());
      const denied = await attempt(() => resolver.unsafe('select description from products limit 1'));
      expect(!denied.ok && denied.code).toBe('42501');
    });

    it('product_variants: soft-deleted variants are invisible; price tiers below max_price and cost are not readable', async () => {
      const ids = [A.ids['variant'], A.ids['variantDeleted'], B.ids['variant'], B.ids['variantDeleted']];
      const rows = await resolver.unsafe('select id, tenant_id, product_id, max_price, status from product_variants where id = any($1)', [ids] as never[]);
      expect(rows.map((r) => String(r['id'])).sort()).toEqual([A.ids['variant'], B.ids['variant']].sort());
      for (const column of ['base_price', 'min_price', 'cost', 'sku']) {
        const denied = await attempt(() => resolver.unsafe(`select ${column} from product_variants limit 1`));
        expect(!denied.ok && denied.code, `${column} must not be readable`).toBe('42501');
      }
    });

    it('locations: soft-deleted locations are invisible; only (id, tenant_id, name, code, status) may be read', async () => {
      const ids = [A.ids['loc1'], A.ids['locDeleted'], B.ids['loc1'], B.ids['locDeleted']];
      const rows = await resolver.unsafe('select id, tenant_id, name, code, status from locations where id = any($1)', [ids] as never[]);
      expect(rows.map((r) => String(r['id'])).sort()).toEqual([A.ids['loc1'], B.ids['loc1']].sort());
      const denied = await attempt(() => resolver.unsafe('select warehouse_id from locations limit 1'));
      expect(!denied.ok && denied.code).toBe('42501');
    });

    it('it cannot write anything (SQLSTATE 42501) and the rows are unchanged afterwards', async () => {
      const beforeQr = await snapshot('qr_codes', A.tenantId);
      const beforeProducts = await snapshot('products', A.tenantId);
      const beforeVariants = await snapshot('product_variants', A.tenantId);
      const beforeLocations = await snapshot('locations', A.tenantId);
      const statements: Array<[string, unknown[]]> = [
        ['update qr_codes set status = $1 where id = $2', ['revoked', A.ids['qrA']]],
        ['delete from qr_codes where id = $1', [A.ids['qrA']]],
        ['insert into qr_codes (id, tenant_id, code, target_type, target_id) values ($1, $2, $3, $4, $5)', [generateId(), A.tenantId, `resolver-${generateId()}`, 'product_variant', A.ids['variant']]],
        ['update products set name = name where id = $1', [A.ids['product']]],
        ['delete from products where id = $1', [A.ids['product']]],
        ['update product_variants set status = status where id = $1', [A.ids['variant']]],
        ['update locations set name = name where id = $1', [A.ids['loc1']]],
        ['delete from locations where id = $1', [A.ids['loc1']]],
      ];
      for (const [statement, params] of statements) {
        const outcome = await attempt(() => resolver.unsafe(statement, params as never[]));
        expect(outcome.ok, `must be refused: ${statement}`).toBe(false);
        expect(!outcome.ok && outcome.code, statement).toBe('42501');
      }
      expect(await snapshot('qr_codes', A.tenantId)).toEqual(beforeQr);
      expect(await snapshot('products', A.tenantId)).toEqual(beforeProducts);
      expect(await snapshot('product_variants', A.tenantId)).toEqual(beforeVariants);
      expect(await snapshot('locations', A.tenantId)).toEqual(beforeLocations);
    });

    it('it has no privilege at all on business data (users, roles, customers, orders, inventory, audit)', async () => {
      for (const table of ['users', 'roles', 'customers', 'orders', 'order_items', 'inventory_balances', 'audit_log']) {
        const denied = await attempt(() => resolver.unsafe(`select 1 from ${table} limit 1`));
        expect(!denied.ok && denied.code, `${table} must not be readable`).toBe('42501');
      }
    });
  });
});
