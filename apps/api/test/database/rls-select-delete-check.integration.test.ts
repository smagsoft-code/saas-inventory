import { generateId } from '@saas-inventory/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TENANT_TABLE_NAMES } from '../../src/database/tenant-tables';
import { collectAppTenantRoleProblems } from './app-tenant-role-guard';
import { getMigratorDb, integrationTestsEnabled } from './helpers';
import { insertRow, seedSpares, seedTenant, type Seeded, type Tx } from './rls-fixtures';

/**
 * GAP-F19-RLS-IDOR-DEPTH — RLS on SELECT and DELETE: the holes left by the static audit of the 45 tenant-owned tables.
 *
 *   A/B  mixed-scope tables `event_outbox` and `audit_log` (tenant_id is nullable): a tenant sees exactly ITS rows — never the other tenant's and never
 *        the global (tenant_id NULL) ones — and sees at least one (the previous event_outbox test used `every()`, which is true on an empty array);
 *        with no tenant context it sees nothing although rows exist.
 *   C    SELECT with no tenant context on categories, brands, customers, users, tenant_settings, tenant_logos, event_outbox: 0 rows although the
 *        preparation role sees rows of both tenants; with a context the tenant sees its own rows (positive control) and no foreign one.
 *   D    DELETE on auth_refresh_tokens and event_outbox: app_tenant holds no DELETE. SQLSTATE 42501 here is the GRANT model —
 *        PROTECTION BY GRANT, NOT DYNAMIC RLS EVIDENCE — and the rows are shown to be intact.
 *   E    DELETE on the 12 tables on which app_tenant holds DELETE (checked against the catalog, both ways): A's own row is deleted (count 1), B's row is
 *        not (count 0, by key and by tenant_id) and still exists. The DELETE privilege is a precondition, so a 42501 can never pass as an RLS result.
 *        The 33 tables without DELETE are NOT covered here (no invented coverage).
 *
 * Mechanism (nothing is committed except the two twin tenants of the setup, as in the INSERT / UPDATE suites): every case runs in ONE transaction on the
 * migrator connection (`f19_admin`, a superuser — checked, the suite stops otherwise). Auxiliary rows are inserted as the superuser, the statement under
 * test runs after `SET LOCAL ROLE app_tenant` (+ `set_config('app.tenant_id', …, true)`), `RESET ROLE` returns to the superuser to read back, and a sentinel
 * throw makes the transaction ALWAYS roll back. No `session_replication_role`, no DDL, no trigger / policy / grant change: the auxiliary rows are valid and
 * childless, so no constraint is disabled. Tenants A and B are snapshotted (count + md5, all 45 tables) before and after, and rows with tenant_id NULL (not
 * covered by a tenant snapshot) are counted by marker at the end.
 * Written against migrations 0000-0052; NOT executed when it was added.
 */

type Row = Record<string, unknown>;

/** Tables on which `app_tenant` holds DELETE (migrations 0002-0011, 0048), compared with the live catalog in both directions by the first guard. */
const EXPECTED_DELETABLE: readonly string[] = [
  'category_attributes',
  'cart_items',
  'carts',
  'idempotency_keys',
  'import_mapping_templates',
  'inventory_transfer_items',
  'order_items',
  'product_images',
  'role_permissions',
  'tenant_logos',
  'user_location_assignments',
  'user_roles',
];

const NO_CONTEXT_TABLES = ['categories', 'brands', 'customers', 'users', 'tenant_settings', 'tenant_logos', 'event_outbox'] as const;
const GRANT_ONLY_DELETE_TABLES = ['auth_refresh_tokens', 'event_outbox'] as const;
const MARKER_PREFIX = 'rls.seldel.';

/** Rows for the tables `seedTenant` does not populate (same shapes as the INSERT / UPDATE suites, which accepted them). */
const EXTRA_ROWS: Readonly<Record<string, (tenantId: string, userId: string, u: string) => Row>> = {
  brands: (tenantId, _user, u) => ({ id: generateId(), tenant_id: tenantId, name: `SelDel brand ${u}` }),
  customers: (tenantId, _user, u) => ({ id: generateId(), tenant_id: tenantId, type: 'pasaporte', first_name: 'SelDel', last_name: `Customer ${u}` }),
  auth_refresh_tokens: (tenantId, userId, u) => ({
    id: generateId(), tenant_id: tenantId, user_id: userId, token_hash: `seldel-hash-${u}`, expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  }),
  event_outbox: (tenantId, _user, u) => ({
    id: generateId(), tenant_id: tenantId, aggregate_type: 'rls.seldel', aggregate_id: generateId(), event_type: `${MARKER_PREFIX}extra.${u}`, payload: {},
  }),
  tenant_settings: (tenantId) => ({ id: generateId(), tenant_id: tenantId }),
  tenant_logos: (tenantId, _user, u) => ({ id: generateId(), tenant_id: tenantId, storage_key: `seldel/${tenantId}/${u}.png`, mime_type: 'image/png' }),
};

/** Mixed-scope tables: the column that carries the per-case marker, and a row builder (tenant_id may be NULL). */
const MIXED: Readonly<Record<'event_outbox' | 'audit_log', { column: string; row: (tenantId: string | null, marker: string) => Row }>> = {
  event_outbox: {
    column: 'event_type',
    row: (tenantId, marker) => ({ id: generateId(), tenant_id: tenantId, aggregate_type: 'rls.seldel', aggregate_id: generateId(), event_type: marker, payload: {} }),
  },
  audit_log: {
    column: 'action_code',
    row: (tenantId, marker) => ({ id: generateId(), tenant_id: tenantId, actor_type: 'system', action_code: marker }),
  },
};

interface DeleteFixture {
  /** Columns that address one row (`id`, or the composite primary key of the tables without `id`). */
  keys: readonly string[];
  /** A valid, childless row for the tenant, built only from that tenant's seeded rows and spares. */
  build: (t: Seeded, u: string, permissionCode: string) => Row;
}
const id = (): string => generateId();
const ref = (t: Seeded, key: string): string => {
  const value = t.ids[key];
  if (value === undefined) throw new Error(`fixture: the tenant has no seeded row "${key}"`);
  return value;
};
const inOneDay = (): string => new Date(Date.now() + 86_400_000).toISOString();

const DELETE_FIXTURES: Readonly<Record<string, DeleteFixture>> = {
  role_permissions: { keys: ['role_id', 'permission_code'], build: (t, _u, code) => ({ tenant_id: t.tenantId, role_id: ref(t, 'roleSpare'), permission_code: code }) },
  user_roles: { keys: ['user_id', 'role_id'], build: (t) => ({ tenant_id: t.tenantId, user_id: ref(t, 'user'), role_id: ref(t, 'roleSpare') }) },
  user_location_assignments: { keys: ['user_id', 'location_id'], build: (t) => ({ tenant_id: t.tenantId, user_id: ref(t, 'user'), location_id: ref(t, 'loc2') }) },
  category_attributes: {
    keys: ['category_id', 'attribute_definition_id'],
    build: (t) => ({ tenant_id: t.tenantId, category_id: ref(t, 'categorySpare'), attribute_definition_id: ref(t, 'attrDef') }),
  },
  product_images: {
    keys: ['id'],
    build: (t, u) => ({ id: id(), tenant_id: t.tenantId, product_id: ref(t, 'product'), storage_key: `seldel/${t.tenantId}/${u}.png`, mime_type: 'image/png' }),
  },
  inventory_transfer_items: {
    keys: ['id'],
    build: (t) => ({
      id: id(), tenant_id: t.tenantId, transfer_id: ref(t, 'transferSpare2'), product_variant_id: ref(t, 'variant'), quantity_requested: '1', quantity_dispatched: '1', quantity_received: '1',
    }),
  },
  import_mapping_templates: {
    keys: ['id'],
    build: (t, u) => ({ id: id(), tenant_id: t.tenantId, name: `SelDel template ${u}`, column_mapping: {}, created_by: ref(t, 'user') }),
  },
  carts: { keys: ['id'], build: (t) => ({ id: id(), tenant_id: t.tenantId, location_id: ref(t, 'loc1'), user_id: ref(t, 'user') }) },
  cart_items: {
    keys: ['id'],
    build: (t) => ({ id: id(), tenant_id: t.tenantId, cart_id: ref(t, 'cart'), product_variant_id: ref(t, 'variantSpare'), quantity: '1' }),
  },
  order_items: {
    keys: ['id'],
    build: (t, u) => ({
      id: id(), tenant_id: t.tenantId, order_id: ref(t, 'order'), product_variant_id: ref(t, 'variantSpare'), sku_snapshot: `SELDEL-${u}`, product_name_snapshot: 'SelDel product',
      max_price_snapshot: '100', base_price_snapshot: '90', min_price_snapshot: '80', unit_price_snapshot: '90', quantity: '1', line_total: '90',
    }),
  },
  idempotency_keys: {
    keys: ['id'],
    build: (t, u) => ({
      id: id(), tenant_id: t.tenantId, scope: 'rls.seldel', idempotency_key: `key-${u}`, request_hash: 'h', response_status: 201, response_body: {}, expires_at: inOneDay(),
    }),
  },
  tenant_logos: { keys: ['id'], build: (t, u) => ({ id: id(), tenant_id: t.tenantId, storage_key: `seldel/${t.tenantId}/${u}.png`, mime_type: 'image/png' }) },
};

class RollbackRequested extends Error {}

function snapshotSql(table: string): string {
  if (!/^[a-z_]+$/.test(table)) throw new Error(`unsafe table name ${table}`);
  return `select count(*)::int as n, md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as fingerprint from ${table} x where x.tenant_id = $1`;
}

describe.skipIf(!integrationTestsEnabled)('RLS SELECT / DELETE — the holes of the static audit, app_tenant (integration, FASE 19)', () => {
  let migrator: ReturnType<typeof getMigratorDb>['client'];
  let A: Seeded;
  let B: Seeded;
  let permissionCode: string;
  const baseline = new Map<string, { n: number; fingerprint: string }>();
  let counter = 0;

  const unique = (): string => `${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

  /** Count and fingerprint of a tenant's rows in a table, read as the superuser (RLS does not apply). */
  async function snapshot(table: string, tenantId: string): Promise<{ n: number; fingerprint: string }> {
    const [row] = await migrator.unsafe(snapshotSql(table), [tenantId] as never[]);
    return { n: Number(row?.['n']), fingerprint: String(row?.['fingerprint']) };
  }

  /** The same snapshot taken INSIDE a case's transaction (as the superuser), so it includes the auxiliary rows that transaction created. */
  async function snapshotIn(tx: Tx, table: string, tenantId: string): Promise<{ n: number; fingerprint: string }> {
    const [row] = await tx.unsafe(snapshotSql(table), [tenantId] as never[]);
    return { n: Number(row?.['n']), fingerprint: String(row?.['fingerprint']) };
  }

  /**
   * Runs `work` in ONE transaction that ALWAYS rolls back; errors raised by `work` propagate (they fail the test).
   * The deliberate rollback is signalled by a sentinel instance created for THIS execution only: the result is returned solely when the error that
   * comes out of `begin` is that very instance and `work` had completed. Any other error — opening the transaction, its administration, a failed
   * ROLLBACK, an error of `work` — is rethrown and fails the test. Whether postgres.js rethrows the sentinel object unchanged is an assumption of
   * this design that only a run can confirm; if it did not, every case would fail loudly (never pass by mistake).
   */
  async function inTransaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    const completed: { value?: { result: T } } = {};
    const sentinel = new RollbackRequested();
    try {
      await migrator.begin(async (tx) => {
        completed.value = { result: await work(tx) };
        throw sentinel;
      });
    } catch (error) {
      if (error === sentinel && completed.value !== undefined) return completed.value.result;
      throw error;
    }
    throw new Error('unreachable: the transaction callback always throws');
  }

  /** From here on the statements run as app_tenant, under `tenantId`'s context (or with no context at all when omitted). */
  async function actAs(tx: Tx, tenantId?: string): Promise<void> {
    await tx.unsafe('set local role app_tenant');
    if (tenantId !== undefined) await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId] as never[]);
    const [state] = await tx.unsafe(`select current_user::text as who`);
    if (state?.['who'] !== 'app_tenant') throw new Error(`PRECONDITION: expected to run as app_tenant, running as ${String(state?.['who'])}`);
  }
  const backToSuperuser = async (tx: Tx): Promise<void> => {
    await tx.unsafe('reset role');
  };

  async function count(tx: Tx, table: string, where: string, params: unknown[]): Promise<number> {
    if (!/^[a-z_]+$/.test(table)) throw new Error(`unsafe table name ${table}`);
    const [row] = await tx.unsafe(`select count(*)::int as n from ${table} where ${where}`, params as never[]);
    return Number(row?.['n']);
  }

  /** Makes sure a tenant has at least one row in `table` (extras are inserted inside the case's transaction and rolled back with it). */
  async function ensureRows(tx: Tx, table: string, tenant: Seeded): Promise<void> {
    if ((await count(tx, table, 'tenant_id = $1', [tenant.tenantId])) > 0) return;
    const extra = EXTRA_ROWS[table];
    if (extra === undefined) throw new Error(`FIXTURE: tenant has no row in ${table} and no extra row is defined for it`);
    await insertRow(tx, table, extra(tenant.tenantId, ref(tenant, 'user'), unique()));
    if ((await count(tx, table, 'tenant_id = $1', [tenant.tenantId])) === 0) throw new Error(`FIXTURE: the extra row for ${table} is not visible to the superuser`);
  }

  async function triggerRows(): Promise<{ relname: string; tgname: string; tgenabled: string; tgtype: number }[]> {
    return migrator<{ relname: string; tgname: string; tgenabled: string; tgtype: number }[]>`
      select c.relname, t.tgname, t.tgenabled::text as tgenabled, t.tgtype::int as tgtype
      from pg_trigger t join pg_class c on c.oid = t.tgrelid
      where not t.tgisinternal and c.relname = ANY(${TENANT_TABLE_NAMES})`;
  }

  beforeAll(async () => {
    migrator = getMigratorDb().client;
    const [identity] = await migrator`select current_user::text as who, (select rolsuper from pg_roles where rolname = current_user) as is_super,
                                             current_setting('session_replication_role') as mode`;
    if (identity?.['who'] !== 'f19_admin' || identity?.['is_super'] !== true) {
      throw new Error(
        `SUITE STOPPED: the migrator connection must be the superuser f19_admin (got ${String(identity?.['who'])}, superuser=${String(identity?.['is_super'])}).`,
      );
    }
    if (identity['mode'] !== 'origin') throw new Error(`SUITE STOPPED: session_replication_role is ${String(identity['mode'])}, expected origin`);

    const stamp = `sdl${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    const [permission] = await migrator`select code from permissions order by code limit 1`;
    if (permission === undefined) throw new Error('the permissions catalog is empty: the migrations seed it');
    permissionCode = String(permission['code']);
    await migrator.begin(async (tx) => {
      A = await seedTenant(tx, 'a', stamp, permissionCode);
      B = await seedTenant(tx, 'b', stamp, permissionCode);
      await seedSpares(tx, A, stamp);
      await seedSpares(tx, B, stamp);
    });
    for (const seeded of [A, B]) {
      if ((await snapshot('users', seeded.tenantId)).n === 0) {
        throw new Error('SUITE STOPPED: the migrator sees no seeded rows (users of a seeded tenant): snapshot comparisons would be vacuous');
      }
    }
    for (const table of TENANT_TABLE_NAMES) {
      for (const tenantId of [A.tenantId, B.tenantId]) baseline.set(`${table}:${tenantId}`, await snapshot(table, tenantId));
    }
  }, 180_000);

  afterAll(async () => {
    await migrator?.end();
  });

  // ---- guards ---------------------------------------------------------------------------------------------------------------------------
  describe('guards — what makes the results below attributable to RLS and not to GRANT / triggers', () => {
    it('app_tenant has exactly the expected role attributes and no role membership, direct or effective (catalog read through the f19_admin connection, before any SET ROLE)', async () => {
      expect(await collectAppTenantRoleProblems(migrator), 'app_tenant role attributes / memberships').toEqual([]);
    });

    it('the tables on which app_tenant holds DELETE are exactly the 12 expected ones (checked against the catalog in both directions)', async () => {
      const rows = await migrator<{ relname: string; allowed: boolean }[]>`
        select c.relname, has_table_privilege('app_tenant', c.oid, 'DELETE') as allowed
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and c.relname = ANY(${TENANT_TABLE_NAMES})`;
      expect(rows).toHaveLength(TENANT_TABLE_NAMES.length);
      const live = rows.filter((r) => r.allowed).map((r) => r.relname).sort();
      expect(new Set(EXPECTED_DELETABLE).size, 'duplicate table in EXPECTED_DELETABLE').toBe(EXPECTED_DELETABLE.length);
      expect(Object.keys(DELETE_FIXTURES).sort(), 'one fixture per expected table').toEqual([...EXPECTED_DELETABLE].sort());
      expect(
        {
          unexpectedlyDeletable: live.filter((t) => !EXPECTED_DELETABLE.includes(t)),
          unexpectedlyNotDeletable: EXPECTED_DELETABLE.filter((t) => !live.includes(t)),
        },
        'the set of tables with DELETE for app_tenant differs from the audited one: re-confirm the grants before trusting this run',
      ).toEqual({ unexpectedlyDeletable: [], unexpectedlyNotDeletable: [] });
      for (const table of GRANT_ONLY_DELETE_TABLES) expect(live, `${table} must have no DELETE`).not.toContain(table);
    });

    it('no tenant-owned table has a trigger that fires on DELETE, so a "0 rows deleted" cannot come from a trigger', async () => {
      const rows = await triggerRows();
      expect(rows.filter((r) => (r.tgtype & 8) === 8).map((r) => `${r.relname}.${r.tgname}`)).toEqual([]);
    });

    it('STRUCTURAL ONLY — each of the 45 tables has RLS enabled and forced and exactly one policy applying to app_tenant: FOR ALL, USING on app.tenant_id', async () => {
      const policies = await migrator<{ relname: string; polname: string; polcmd: string; applies: boolean; to_public: boolean; using_expr: string }[]>`
        select c.relname, p.polname, p.polcmd::text as polcmd,
               p.polroles @> ARRAY[(select oid from pg_roles where rolname = 'app_tenant')] as applies,
               (0::oid = any(p.polroles)) as to_public,
               coalesce(pg_get_expr(p.polqual, p.polrelid), '') as using_expr
        from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = ANY(${TENANT_TABLE_NAMES})`;
      const flags = await migrator<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }[]>`
        select c.relname, c.relrowsecurity, c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and c.relname = ANY(${TENANT_TABLE_NAMES})`;
      const problems: string[] = [];
      for (const table of TENANT_TABLE_NAMES) {
        const flag = flags.find((f) => f.relname === table);
        if (flag === undefined || !flag.relrowsecurity || !flag.relforcerowsecurity) problems.push(`${table}: RLS not enabled and forced`);
        const applying = policies.filter((p) => p.relname === table && (p.applies || p.to_public));
        if (applying.length !== 1) {
          problems.push(`${table}: ${String(applying.length)} policies apply to app_tenant`);
          continue;
        }
        const p = applying[0];
        if (p === undefined) continue;
        if (p.polcmd !== '*' || p.to_public || !p.using_expr.includes('app.tenant_id')) problems.push(`${table}.${p.polname}: not a FOR ALL policy on app.tenant_id`);
      }
      expect(problems).toEqual([]);
    });

    it('fixtures: two distinct seeded tenants visible to the migrator, with the spares the DELETE fixtures need (non-vacuity)', async () => {
      expect(A.tenantId).not.toBe(B.tenantId);
      expect((await snapshot('users', A.tenantId)).n).toBeGreaterThan(0);
      expect((await snapshot('users', B.tenantId)).n).toBeGreaterThan(0);
      for (const t of [A, B]) for (const key of ['roleSpare', 'categorySpare', 'variantSpare', 'transferSpare2']) expect(t.ids[key], key).toBeDefined();
    });
  });

  // ---- A/B: mixed-scope tables -----------------------------------------------------------------------------------------------------------
  describe.each(['event_outbox', 'audit_log'] as const)('%s — SELECT with global (tenant_id NULL) rows', (table) => {
    const spec = MIXED[table];

    /** Two rows of A, two of B and one global row, all carrying the same marker, inserted as the superuser. */
    async function seedMarked(tx: Tx): Promise<string> {
      const marker = `${MARKER_PREFIX}${unique()}`;
      for (const tenantId of [A.tenantId, A.tenantId, B.tenantId, B.tenantId, null]) await insertRow(tx, table, spec.row(tenantId, marker));
      expect(await count(tx, table, `${spec.column} = $1`, [marker]), 'the superuser sees all five marked rows').toBe(5);
      // the composition of the five rows is verified too, so a visibility result below cannot be an artefact of a wrong preparation
      expect(await count(tx, table, `${spec.column} = $1 and tenant_id = $2`, [marker, A.tenantId]), 'exactly two marked rows of A').toBe(2);
      expect(await count(tx, table, `${spec.column} = $1 and tenant_id = $2`, [marker, B.tenantId]), 'exactly two marked rows of B').toBe(2);
      expect(await count(tx, table, `${spec.column} = $1 and tenant_id is null`, [marker]), 'exactly one marked global (tenant_id NULL) row').toBe(1);
      return marker;
    }

    it.each([['A'], ['B']] as const)('tenant %s sees exactly its own two rows (count > 0) — none of the other tenant’s, none of the global ones', async (label) => {
      const me = label === 'A' ? A : B;
      const seen = await inTransaction(async (tx) => {
        const marker = await seedMarked(tx);
        await actAs(tx, me.tenantId);
        const rows = await tx.unsafe(`select tenant_id from ${table} where ${spec.column} = $1`, [marker] as never[]);
        return rows.map((r) => (r['tenant_id'] === null ? null : String(r['tenant_id'])));
      });
      expect(seen.filter((t) => t === me.tenantId).length, 'the tenant must see its own rows').toBe(2);
      expect(seen.filter((t) => t === null).length, 'global rows must be invisible').toBe(0);
      expect(seen.filter((t) => t !== null && t !== me.tenantId).length, 'the other tenant’s rows must be invisible').toBe(0);
      expect(seen).toHaveLength(2);
    });

    it('with no tenant context the tenant sees none of the five rows although the superuser sees them', async () => {
      const seen = await inTransaction(async (tx) => {
        const marker = await seedMarked(tx);
        await actAs(tx);
        const [row] = await tx.unsafe(`select count(*)::int as n from ${table} where ${spec.column} = $1`, [marker] as never[]);
        return Number(row?.['n']);
      });
      expect(seen).toBe(0);
    });
  });

  // ---- C: SELECT with no tenant context ---------------------------------------------------------------------------------------------------
  describe.each(NO_CONTEXT_TABLES)('%s — SELECT with no tenant context', (table) => {
    it('0 rows with no context although both tenants (and, where tenant_id is nullable, the global scope) have rows; with A’s context: own rows only — none of B’s, none global, none of any other tenant', async () => {
      const result = await inTransaction(async (tx) => {
        await ensureRows(tx, table, A);
        await ensureRows(tx, table, B);
        // where tenant_id is nullable (event_outbox) a global row is prepared too, so "no global row visible" is not vacuous
        const [column] = await tx.unsafe(
          `select is_nullable from information_schema.columns where table_schema = 'public' and table_name = $1 and column_name = 'tenant_id'`,
          [table] as never[],
        );
        const nullable = column?.['is_nullable'] === 'YES';
        if (nullable) {
          const mixed = MIXED[table as keyof typeof MIXED];
          if (mixed === undefined) throw new Error(`FIXTURE: ${table} has a nullable tenant_id and no global row builder`);
          await insertRow(tx, table, mixed.row(null, `${MARKER_PREFIX}c.${unique()}`));
        }
        const prepared = {
          nullable,
          rowsOfA: await count(tx, table, 'tenant_id = $1', [A.tenantId]),
          rowsOfB: await count(tx, table, 'tenant_id = $1', [B.tenantId]),
          rowsGlobal: await count(tx, table, 'tenant_id is null', []),
          rowsOfOthers: await count(tx, table, 'tenant_id is not null and tenant_id <> $1 and tenant_id <> $2', [A.tenantId, B.tenantId]),
        };
        await actAs(tx);
        const [none] = await tx.unsafe(`select count(*)::int as n from ${table}`);
        await backToSuperuser(tx);
        await actAs(tx, A.tenantId);
        const [scoped] = await tx.unsafe(
          `select count(*) filter (where tenant_id = $1)::int as own,
                  count(*) filter (where tenant_id = $2)::int as of_b,
                  count(*) filter (where tenant_id is null)::int as global_rows,
                  count(*) filter (where tenant_id is not null and tenant_id <> $1 and tenant_id <> $2)::int as of_others,
                  count(*)::int as total
           from ${table}`,
          [A.tenantId, B.tenantId] as never[],
        );
        return {
          prepared,
          none: Number(none?.['n']),
          own: Number(scoped?.['own']),
          ofB: Number(scoped?.['of_b']),
          globalRows: Number(scoped?.['global_rows']),
          ofOthers: Number(scoped?.['of_others']),
          total: Number(scoped?.['total']),
        };
      });
      expect(result.prepared.rowsOfA, 'preparation: tenant A has rows').toBeGreaterThan(0);
      expect(result.prepared.rowsOfB, 'preparation: tenant B has rows').toBeGreaterThan(0);
      if (result.prepared.nullable) expect(result.prepared.rowsGlobal, 'preparation: a global (tenant_id NULL) row exists').toBeGreaterThan(0);
      expect(result.none, 'no context: nothing visible').toBe(0);
      expect(result.own, 'with A’s context A sees all of its own rows').toBe(result.prepared.rowsOfA);
      expect(result.ofB, 'with A’s context none of B’s rows is visible').toBe(0);
      expect(result.globalRows, 'with A’s context no global (NULL) row is visible').toBe(0);
      expect(result.ofOthers, 'with A’s context no row of any other tenant is visible').toBe(0);
      expect(result.total, 'with A’s context exactly A’s rows are visible').toBe(result.own);
    });
  });

  // ---- D: DELETE without privilege -----------------------------------------------------------------------------------------------------------
  describe.each(GRANT_ONLY_DELETE_TABLES)('%s — DELETE [PROTECTION BY GRANT; NOT DYNAMIC RLS EVIDENCE]', (table) => {
    it('app_tenant holds no DELETE: the statement is refused with SQLSTATE 42501 and the rows are intact', async () => {
      const beforeA = await snapshot(table, A.tenantId);
      const beforeB = await snapshot(table, B.tenantId);
      const result = await inTransaction(async (tx) => {
        // 1. the control rows exist FIRST ...
        await ensureRows(tx, table, A);
        await ensureRows(tx, table, B);
        const [priv] = await tx.unsafe(`select has_table_privilege('app_tenant', $1, 'DELETE') as allowed`, [`public.${table}`] as never[]);
        // 2. ... and only then are the in-transaction snapshots taken, so they INCLUDE the auxiliary rows (never confused with persistent change)
        const beforeInTxA = await snapshotIn(tx, table, A.tenantId);
        const beforeInTxB = await snapshotIn(tx, table, B.tenantId);
        // the role switch (and its precondition read-back) happens OUTSIDE the try: only the DELETE itself may produce the SQLSTATE read below,
        // so a 42501 from SET ROLE can never be taken for the privilege refusal under test (a failure here propagates and fails the test)
        await actAs(tx, A.tenantId);
        // Only the error of the DELETE statement itself (`sp.unsafe(delete …)`, the one call wrapped in its own try/catch) is recorded. The savepoint is
        // always rolled back through a deliberate sentinel, so the aborted state left by a refused DELETE is cleared before `reset role`; an error of
        // creating, releasing or rolling back the savepoint is not the sentinel and propagates (it is never read as the GRANT refusal).
        const deleteResult: { outcome?: { kind: 'deleted'; count: number } | { kind: 'refused'; code: string | undefined } } = {};
        const savepointSentinel = new RollbackRequested();
        try {
          await tx.savepoint(async (sp) => {
            try {
              const deleted = await sp.unsafe(`delete from ${table} where tenant_id = $1`, [A.tenantId] as never[]);
              deleteResult.outcome = { kind: 'deleted', count: deleted.count };
            } catch (error) {
              deleteResult.outcome = { kind: 'refused', code: (error as { code?: string }).code };
            }
            throw savepointSentinel;
          });
        } catch (error) {
          if (error !== savepointSentinel || deleteResult.outcome === undefined) throw error;
        }
        const deleteOutcome = deleteResult.outcome;
        await backToSuperuser(tx);
        const afterInTxA = await snapshotIn(tx, table, A.tenantId);
        const afterInTxB = await snapshotIn(tx, table, B.tenantId);
        return {
          allowed: priv?.['allowed'],
          deleteKind: deleteOutcome?.kind,
          failureCode: deleteOutcome?.kind === 'refused' ? deleteOutcome.code : undefined,
          beforeInTxA,
          beforeInTxB,
          afterInTxA,
          afterInTxB,
        };
      });
      expect(result.allowed, 'app_tenant must not hold DELETE on this table').toBe(false);
      expect(result.failureCode, `GRANT model: insufficient_privilege — NOT an RLS result (the DELETE ended as: ${String(result.deleteKind)})`).toBe('42501');
      expect(result.beforeInTxA.n, 'preparation: control rows of A exist in the transaction').toBeGreaterThan(0);
      expect(result.beforeInTxB.n, 'preparation: control rows of B exist in the transaction').toBeGreaterThan(0);
      expect(result.afterInTxA, 'the refused DELETE left A’s rows (control rows included) unchanged').toEqual(result.beforeInTxA);
      expect(result.afterInTxB, 'the refused DELETE left B’s rows (control rows included) unchanged').toEqual(result.beforeInTxB);
      // the transaction rolled back: the committed rows are what they were (the auxiliary rows left no persistent trace)
      expect(await snapshot(table, A.tenantId)).toEqual(beforeA);
      expect(await snapshot(table, B.tenantId)).toEqual(beforeB);
    });
  });

  // ---- E: DELETE on the 12 tables with the privilege ----------------------------------------------------------------------------------------
  for (const table of EXPECTED_DELETABLE) {
    describe(`${table} — DELETE granted: RLS is the only barrier`, () => {
      const fixture = (): DeleteFixture => {
        const f = DELETE_FIXTURES[table];
        if (f === undefined) throw new Error(`no DELETE fixture for ${table}`);
        return f;
      };
      const whereKeys = (row: Row, start: number): { text: string; params: unknown[] } => ({
        text: fixture().keys.map((key, index) => `${key} = $${String(start + index)}`).join(' and '),
        params: fixture().keys.map((key) => row[key]),
      });

      /** Inserts one fresh row for A and one for B (as the superuser); returns them. */
      async function prepare(tx: Tx): Promise<{ rowA: Row; rowB: Row }> {
        const u = unique();
        const rowA = fixture().build(A, u, permissionCode);
        const rowB = fixture().build(B, u, permissionCode);
        await insertRow(tx, table, rowA);
        await insertRow(tx, table, rowB);
        return { rowA, rowB };
      }
      const rowExists = async (tx: Tx, tenantId: string, row: Row): Promise<number> => {
        const k = whereKeys(row, 2);
        return count(tx, table, `tenant_id = $1 and ${k.text}`, [tenantId, ...k.params]);
      };

      it('FOREIGN — A cannot delete B’s row (count 0, by key and by tenant_id) and B still has it; no 42501 can pass for this result', async () => {
        const beforeA = await snapshot(table, A.tenantId);
        const beforeB = await snapshot(table, B.tenantId);
        const result = await inTransaction(async (tx) => {
          const { rowA, rowB } = await prepare(tx);
          const [priv] = await tx.unsafe(`select has_table_privilege('app_tenant', $1, 'DELETE') as allowed`, [`public.${table}`] as never[]);
          const present = { a: await rowExists(tx, A.tenantId, rowA), b: await rowExists(tx, B.tenantId, rowB) };
          await actAs(tx, A.tenantId);
          const k = whereKeys(rowB, 1);
          const byKey = await tx.unsafe(`delete from ${table} where ${k.text}`, k.params as never[]);
          const byTenant = await tx.unsafe(`delete from ${table} where tenant_id = $1`, [B.tenantId] as never[]);
          await backToSuperuser(tx);
          return { allowed: priv?.['allowed'], present, byKey: byKey.count, byTenant: byTenant.count, bStill: await rowExists(tx, B.tenantId, rowB) };
        });
        expect(result.allowed, 'the DELETE privilege is a precondition: a refusal here would be GRANT, not RLS').toBe(true);
        expect(result.present, 'preparation: both fresh rows exist').toEqual({ a: 1, b: 1 });
        expect(result.byKey, 'RLS: a DELETE of B’s row by key matches nothing').toBe(0);
        expect(result.byTenant, 'RLS: a DELETE of B’s rows by tenant_id matches nothing').toBe(0);
        expect(result.bStill, 'B keeps its row').toBe(1);
        expect(await snapshot(table, A.tenantId)).toEqual(beforeA);
        expect(await snapshot(table, B.tenantId)).toEqual(beforeB);
      });

      it('OWN — A deletes its own fresh row (count 1; positive control) and B’s row is untouched', async () => {
        const result = await inTransaction(async (tx) => {
          const { rowA, rowB } = await prepare(tx);
          await actAs(tx, A.tenantId);
          const k = whereKeys(rowA, 2);
          const own = await tx.unsafe(`delete from ${table} where tenant_id = $1 and ${k.text}`, [A.tenantId, ...k.params] as never[]);
          await backToSuperuser(tx);
          return { own: own.count, aGone: await rowExists(tx, A.tenantId, rowA), bStill: await rowExists(tx, B.tenantId, rowB) };
        });
        expect(result.own, 'A can delete its own row').toBe(1);
        expect(result.aGone, 'A’s row is gone (inside the transaction)').toBe(0);
        expect(result.bStill, 'B’s row is untouched').toBe(1);
      });
    });
  }

  // ---- final state (runs last: tests of one file run in definition order) ---------------------------------------------------------------------
  describe('final state — nothing leaked out of the rolled-back transactions', () => {
    it('origin mode, superuser session, no marked global rows left, and the rows of tenants A and B match the baseline (same row count and same MD5 fingerprint of the aggregated text form of the rows) for all 45 tables', async () => {
      const [mode] = await migrator`select current_setting('session_replication_role') as mode, current_user::text as who`;
      expect(mode?.['mode']).toBe('origin');
      expect(mode?.['who']).toBe('f19_admin');
      const [events] = await migrator.unsafe(`select count(*)::int as n from event_outbox where event_type like $1`, [`${MARKER_PREFIX}%`] as never[]);
      const [audits] = await migrator.unsafe(`select count(*)::int as n from audit_log where action_code like $1`, [`${MARKER_PREFIX}%`] as never[]);
      expect({ events: events?.['n'], audits: audits?.['n'] }, 'rows with tenant_id NULL are not covered by a tenant snapshot').toEqual({ events: 0, audits: 0 });
      const changed: string[] = [];
      for (const table of TENANT_TABLE_NAMES) {
        for (const tenantId of [A.tenantId, B.tenantId]) {
          const now = await snapshot(table, tenantId);
          const was = baseline.get(`${table}:${tenantId}`);
          if (was === undefined || was.n !== now.n || was.fingerprint !== now.fingerprint) changed.push(`${table} (${tenantId === A.tenantId ? 'A' : 'B'})`);
        }
      }
      expect(changed).toEqual([]);
    });
  });
});
