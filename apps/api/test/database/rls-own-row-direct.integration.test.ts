import { generateId } from '@saas-inventory/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TENANT_TABLE_NAMES } from '../../src/database/tenant-tables';
import { collectAppTenantRoleProblems } from './app-tenant-role-guard';
import { getAppTenantClient, getMigratorDb, integrationTestsEnabled } from './helpers';
import { insertRow, seedSpares, seedTenant, type Seeded, type Tx } from './rls-fixtures';

/**
 * GAP-F19-RLS-IDOR-DEPTH — UPDATE and DELETE of a tenant's OWN rows, and UPDATE / DELETE with NO tenant context, through a DIRECT `app_tenant`
 * connection (TEST_APP_TENANT_DATABASE_URL). No HTTP, no services, no `SET ROLE`: `current_user` AND `session_user` are asserted to be `app_tenant`
 * inside every transaction that runs a statement under test.
 *
 *   OWN UPDATE   under A's context, an UPDATE with NO `WHERE` that assigns a constant: exactly A's rows are rewritten with that value, nothing else in them
 *                changes (apart from `updated_at`, kept by the trigger set_updated_at), and B's rows are identical. The statement reads no column, so
 *                the row filter that is exercised is the one PostgreSQL applies to UPDATE, not one borrowed from a `WHERE` clause.
 *   OWN DELETE   under A's context, a DELETE by key of a dedicated, childless row of A: 1 row, it is gone, A's other rows and all of B's are identical.
 *   NO CONTEXT   UPDATE and DELETE with NO `WHERE`, in both states a session can be in: `app.tenant_id` NULL (a connection that never set it) and ''
 *                (a connection reused after a transaction that set it, see migration 0012). Both states are asserted before the statement. 0 rows, and
 *                A's and B's rows are read back inside the same transaction.
 *
 * What cannot pass for RLS here: no error is caught, so a missing GRANT (42501) or a trigger exception (P0001) FAILS the case; the effective privilege is
 * asserted before each statement; a catalog guard shows that no other trigger fires on UPDATE or DELETE (a trigger could otherwise explain "0 rows");
 * every table is shown to hold rows of both tenants, and app_tenant is shown to see all of them under the owner's context.
 *
 * State and rollback: the twin tenants and their fixtures are COMMITTED once through the migrator (a direct app_tenant connection could not otherwise see
 * them), under fresh ids. Every statement under test runs in a transaction that ALWAYS rolls back, and its effect is verified INSIDE that transaction. The
 * final migrator snapshot only checks that the rollbacks held; it is not evidence that any statement was blocked.
 *
 * Limits: the DELETE of an own row addresses it with a `WHERE` on its key, so the SELECT policy applies to that statement too. Tables on which app_tenant
 * has no UPDATE / DELETE are not covered (nothing is invented for them). UPDATE assigns one column per table, not every granted column.
 */

type Row = Record<string, unknown>;

interface UpdateTarget {
  /** The column the UPDATE assigns: `created_at` where the table has it; the exceptions are noted at their entry. */
  column: string;
  /** A fictitious constant no fixture uses, so rows carrying it are exactly the rows this UPDATE rewrote. */
  value: string;
  cast: 'timestamptz' | 'numeric';
}

const PAST = '2001-02-03T04:05:06.000Z';
const createdAt: UpdateTarget = { column: 'created_at', value: PAST, cast: 'timestamptz' };

/**
 * The 34 tables on which app_tenant holds UPDATE on at least one column (GRANT statements of migrations 0002-0013, 0022, 0040, 0048), compared with the
 * live catalog in both directions by a guard.
 */
const UPDATE_TARGETS: Readonly<Record<string, UpdateTarget>> = {
  attribute_definitions: createdAt,
  attribute_options: createdAt,
  auth_refresh_tokens: createdAt,
  brands: createdAt,
  cart_items: createdAt,
  carts: createdAt,
  categories: createdAt,
  category_attributes: createdAt,
  customers: createdAt,
  import_job_rows: createdAt,
  import_jobs: createdAt,
  import_mapping_templates: createdAt,
  inventory_balances: createdAt,
  inventory_transfer_items: createdAt,
  inventory_transfers: createdAt,
  locations: createdAt,
  // column-level grant only (0040): unit_price_snapshot, line_total, discount_amount, is_exceptional_discount
  order_items: { column: 'unit_price_snapshot', value: '12345.67', cast: 'numeric' },
  orders: createdAt,
  // no created_at column
  price_approvals: { column: 'requested_at', value: PAST, cast: 'timestamptz' },
  product_images: createdAt,
  product_price_history: createdAt,
  product_serials: createdAt,
  product_variants: createdAt,
  products: createdAt,
  qr_codes: createdAt,
  roles: createdAt,
  sales_return_items: createdAt,
  sales_returns: createdAt,
  suppliers: createdAt,
  tenant_logos: createdAt,
  tenant_price_policies: createdAt,
  tenant_settings: createdAt,
  users: createdAt,
  warehouses: createdAt,
};

interface DeleteTarget {
  /** Columns that address one row (`id`, or the composite primary key of the tables without `id`). */
  keys: readonly string[];
  /** A valid row without children, built only from the tenant's seeded rows and spares. */
  build: (t: Seeded, u: string, permissionCode: string) => Row;
}

const ref = (t: Seeded, key: string): string => {
  const value = t.ids[key];
  if (value === undefined) throw new Error(`fixture: the tenant has no seeded row "${key}"`);
  return value;
};
const inOneDay = (): string => new Date(Date.now() + 86_400_000).toISOString();

/** The 12 tables on which app_tenant holds DELETE (migrations 0002-0011, 0048), compared with the live catalog in both directions by a guard. */
const DELETE_TARGETS: Readonly<Record<string, DeleteTarget>> = {
  cart_items: {
    keys: ['id'],
    build: (t) => ({ id: generateId(), tenant_id: t.tenantId, cart_id: ref(t, 'cart'), product_variant_id: ref(t, 'variantSpare'), quantity: '1' }),
  },
  carts: { keys: ['id'], build: (t) => ({ id: generateId(), tenant_id: t.tenantId, location_id: ref(t, 'loc1'), user_id: ref(t, 'user') }) },
  category_attributes: {
    keys: ['category_id', 'attribute_definition_id'],
    build: (t) => ({ tenant_id: t.tenantId, category_id: ref(t, 'categorySpare'), attribute_definition_id: ref(t, 'attrDef') }),
  },
  idempotency_keys: {
    keys: ['id'],
    build: (t, u) => ({
      id: generateId(), tenant_id: t.tenantId, scope: 'rls.own', idempotency_key: `key-${u}`, request_hash: 'h', response_status: 201, response_body: {}, expires_at: inOneDay(),
    }),
  },
  import_mapping_templates: {
    keys: ['id'],
    build: (t, u) => ({ id: generateId(), tenant_id: t.tenantId, name: `Own template ${u}`, column_mapping: {}, created_by: ref(t, 'user') }),
  },
  inventory_transfer_items: {
    keys: ['id'],
    build: (t) => ({
      id: generateId(), tenant_id: t.tenantId, transfer_id: ref(t, 'transferSpare2'), product_variant_id: ref(t, 'variant'), quantity_requested: '1', quantity_dispatched: '1',
      quantity_received: '1',
    }),
  },
  order_items: {
    keys: ['id'],
    build: (t, u) => ({
      id: generateId(), tenant_id: t.tenantId, order_id: ref(t, 'order'), product_variant_id: ref(t, 'variantSpare'), sku_snapshot: `OWN-${u}`, product_name_snapshot: 'Own product',
      max_price_snapshot: '100', base_price_snapshot: '90', min_price_snapshot: '80', unit_price_snapshot: '90', quantity: '1', line_total: '90',
    }),
  },
  product_images: {
    keys: ['id'],
    build: (t, u) => ({ id: generateId(), tenant_id: t.tenantId, product_id: ref(t, 'product'), storage_key: `own/${t.tenantId}/${u}.png`, mime_type: 'image/png' }),
  },
  role_permissions: { keys: ['role_id', 'permission_code'], build: (t, _u, code) => ({ tenant_id: t.tenantId, role_id: ref(t, 'roleSpare'), permission_code: code }) },
  // singleton per tenant (unique(tenant_id)): this is the tenant's only logo, and the row the UPDATE cases of tenant_logos act on
  tenant_logos: { keys: ['id'], build: (t, u) => ({ id: generateId(), tenant_id: t.tenantId, storage_key: `own/${t.tenantId}/${u}.png`, mime_type: 'image/png' }) },
  user_location_assignments: { keys: ['user_id', 'location_id'], build: (t) => ({ tenant_id: t.tenantId, user_id: ref(t, 'user'), location_id: ref(t, 'loc2') }) },
  user_roles: { keys: ['user_id', 'role_id'], build: (t) => ({ tenant_id: t.tenantId, user_id: ref(t, 'user'), role_id: ref(t, 'roleSpare') }) },
};

/** Rows for the UPDATE tables that neither `seedTenant` nor `DELETE_TARGETS` populates. */
const EXTRA_ROWS: Readonly<Record<string, (t: Seeded, u: string) => Row>> = {
  auth_refresh_tokens: (t, u) => ({ id: generateId(), tenant_id: t.tenantId, user_id: ref(t, 'user'), token_hash: `own-hash-${u}`, expires_at: inOneDay() }),
  brands: (t, u) => ({ id: generateId(), tenant_id: t.tenantId, name: `Own brand ${u}` }),
  customers: (t, u) => ({ id: generateId(), tenant_id: t.tenantId, type: 'pasaporte', first_name: 'Own', last_name: `Customer ${u}` }),
  tenant_settings: (t) => ({ id: generateId(), tenant_id: t.tenantId }),
};

const ALL_TARGET_TABLES: readonly string[] = [...new Set([...Object.keys(UPDATE_TARGETS), ...Object.keys(DELETE_TARGETS)])].sort();

interface TableState {
  n: number;
  fingerprint: string;
}

/** Identifiers are constants of this file; checked anyway before they are spliced into SQL. */
function ident(name: string): string {
  if (!/^[a-z_]+$/.test(name)) throw new Error(`unsafe identifier ${name}`);
  return name;
}

/**
 * Count and content fingerprint of ONE tenant's rows of a table, as whatever the connection is allowed to see. `omit` removes columns from the content
 * (the assigned column and updated_at); `except` removes one row, addressed by its key.
 */
async function tableState(
  sql: Tx,
  table: string,
  tenantId: string,
  options: { omit?: readonly string[]; except?: Row } = {},
): Promise<TableState> {
  const params: unknown[] = [tenantId];
  const omitted = (options.omit ?? []).map((column) => ` - '${ident(column)}'::text`).join('');
  let exclusion = '';
  if (options.except !== undefined) {
    const conditions = Object.entries(options.except).map(([column, value]) => {
      params.push(value);
      return `x.${ident(column)} = $${String(params.length)}`;
    });
    exclusion = ` and not (${conditions.join(' and ')})`;
  }
  const [row] = await sql.unsafe(
    `select count(*)::int as n, md5(coalesce(string_agg(r, '|' order by r), '')) as fingerprint
     from (select (to_jsonb(x)${omitted})::text as r from ${ident(table)} x where x.tenant_id = $1${exclusion}) s`,
    params as never[],
  );
  return { n: Number(row?.['n']), fingerprint: String(row?.['fingerprint']) };
}

async function setContext(tx: Tx, tenantId: string): Promise<void> {
  await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId] as never[]);
}

interface SessionState {
  currentUser: string;
  sessionUser: string;
  context: string | null;
  pid: number;
}

/** Reading a setting that was never defined, with missing_ok, returns NULL and does not define it. */
async function sessionState(tx: Tx): Promise<SessionState> {
  const [row] = await tx.unsafe(
    `select current_user::text as current_user_name, session_user::text as session_user_name, current_setting('app.tenant_id', true) as context, pg_backend_pid() as pid`,
  );
  const context = row?.['context'] as string | null | undefined;
  if (context === undefined) throw new Error('the session state query returned no row');
  return { currentUser: String(row?.['current_user_name']), sessionUser: String(row?.['session_user_name']), context, pid: Number(row?.['pid']) };
}

class RollbackRequested extends Error {}

describe.skipIf(!integrationTestsEnabled)('RLS own-row UPDATE / DELETE and no-context UPDATE / DELETE — direct app_tenant connection (integration, FASE 19)', () => {
  let migrator: ReturnType<typeof getMigratorDb>['client'];
  let appTenant: ReturnType<typeof getAppTenantClient>;
  let A: Seeded;
  let B: Seeded;
  /** The committed DELETE target of each tenant, per table: only its key columns. */
  const deleteKeys = new Map<string, Row>();
  const committed = new Map<string, TableState>();
  let counter = 0;

  const unique = (): string => `${(counter++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;

  /**
   * Runs `work` in ONE transaction on `client` that ALWAYS rolls back, also when an assertion or a statement inside it fails (that error propagates and
   * fails the test). Returns only when `work` completed and the error coming out of `begin` is the sentinel of this very execution.
   */
  async function rolledBack(client: ReturnType<typeof getAppTenantClient>, work: (tx: Tx) => Promise<void>): Promise<void> {
    const sentinel = new RollbackRequested();
    let completed = false;
    try {
      await client.begin(async (tx) => {
        await work(tx);
        completed = true;
        throw sentinel;
      });
    } catch (error) {
      if (error === sentinel && completed) return;
      throw error;
    }
    throw new Error('unreachable: the transaction callback always throws');
  }

  async function assertDirectAppTenant(tx: Tx): Promise<SessionState> {
    const state = await sessionState(tx);
    expect({ currentUser: state.currentUser, sessionUser: state.sessionUser }).toEqual({ currentUser: 'app_tenant', sessionUser: 'app_tenant' });
    return state;
  }

  /** Effective privileges of THIS session, asserted before a statement so that its outcome can be read as row filtering. */
  async function assertMayUpdate(tx: Tx, table: string, column: string): Promise<void> {
    const [row] = await tx.unsafe(
      `select has_column_privilege(current_user, $1, $2, 'UPDATE') as upd, has_table_privilege(current_user, $1, 'SELECT') as sel`,
      [`public.${table}`, column] as never[],
    );
    expect({ update: row?.['upd'], select: row?.['sel'] }, `${table}.${column}: PRECONDITION privileges`).toEqual({ update: true, select: true });
  }

  async function assertMayDelete(tx: Tx, table: string): Promise<void> {
    const [row] = await tx.unsafe(
      `select has_table_privilege(current_user, $1, 'DELETE') as del, has_table_privilege(current_user, $1, 'SELECT') as sel`,
      [`public.${table}`] as never[],
    );
    expect({ delete: row?.['del'], select: row?.['sel'] }, `${table}: PRECONDITION privileges`).toEqual({ delete: true, select: true });
  }

  /** How many visible rows of the tenant carry the constant the UPDATE assigns. */
  async function rowsCarrying(tx: Tx, table: string, target: UpdateTarget, tenantId: string): Promise<number> {
    const [row] = await tx.unsafe(
      `select count(*)::int as n from ${ident(table)} where tenant_id = $1 and ${ident(target.column)} = $2::${target.cast}`,
      [tenantId, target.value] as never[],
    );
    return Number(row?.['n']);
  }

  async function rowsWithKey(tx: Tx, table: string, key: Row): Promise<number> {
    const entries = Object.entries(key);
    const where = entries.map(([column], index) => `${ident(column)} = $${String(index + 1)}`).join(' and ');
    const [row] = await tx.unsafe(`select count(*)::int as n from ${ident(table)} where ${where}`, entries.map(([, value]) => value) as never[]);
    return Number(row?.['n']);
  }

  function updateTarget(table: string): UpdateTarget {
    const target = UPDATE_TARGETS[table];
    if (target === undefined) throw new Error(`no UPDATE target for ${table}`);
    return target;
  }

  function deleteKey(table: string, tenant: Seeded): Row {
    const key = deleteKeys.get(`${table}:${tenant.tenantId}`);
    if (key === undefined) throw new Error(`FIXTURE: no DELETE target for ${table}`);
    return key;
  }

  /** Both tenants' rows as app_tenant sees each of them under its own context, in a transaction of its own (rolled back). Never vacuous. */
  async function observeBoth(client: ReturnType<typeof getAppTenantClient>, table: string): Promise<{ a: TableState; b: TableState }> {
    const seen: { a?: TableState; b?: TableState } = {};
    await rolledBack(client, async (tx) => {
      await assertDirectAppTenant(tx);
      await setContext(tx, A.tenantId);
      seen.a = await tableState(tx, table, A.tenantId);
      await setContext(tx, B.tenantId);
      seen.b = await tableState(tx, table, B.tenantId);
    });
    const { a, b } = seen;
    if (a === undefined || b === undefined) throw new Error(`could not observe ${table}`);
    expect(a.n, `${table}: tenant A has no row`).toBeGreaterThan(0);
    expect(b.n, `${table}: tenant B has no row`).toBeGreaterThan(0);
    return { a, b };
  }

  /** Inside the case's transaction, after the statement: each tenant's rows, read under its own context, are what they were. */
  async function expectUnchanged(tx: Tx, table: string, before: { a: TableState; b: TableState }): Promise<void> {
    await setContext(tx, A.tenantId);
    expect(await tableState(tx, table, A.tenantId), `${table}: tenant A's rows`).toEqual(before.a);
    await setContext(tx, B.tenantId);
    expect(await tableState(tx, table, B.tenantId), `${table}: tenant B's rows`).toEqual(before.b);
  }

  /** A statement with no tenant context, on a connection whose `app.tenant_id` is first asserted to be `expectedContext`. */
  async function runWithoutContext(
    client: ReturnType<typeof getAppTenantClient>,
    table: string,
    expectedContext: null | '',
    expectedPid: number | undefined,
    before: { a: TableState; b: TableState },
    statement: (tx: Tx) => Promise<number>,
  ): Promise<void> {
    await rolledBack(client, async (tx) => {
      const state = await assertDirectAppTenant(tx);
      expect(state.context, `PRECONDITION: app.tenant_id must be ${expectedContext === null ? 'NULL' : "''"}`).toBe(expectedContext);
      if (expectedPid !== undefined) expect(state.pid, 'PRECONDITION: the connection that set the context is the one reused').toBe(expectedPid);
      expect(await statement(tx), `${table}: rows affected with no tenant context`).toBe(0);
      await expectUnchanged(tx, table, before);
    });
  }

  /** NULL: a connection opened for this case, which never set the variable. */
  async function onNewConnection(table: string, statement: (tx: Tx) => Promise<number>): Promise<void> {
    const before = await observeBoth(appTenant, table);
    const fresh = getAppTenantClient();
    try {
      await runWithoutContext(fresh, table, null, undefined, before, statement);
    } finally {
      await fresh.end();
    }
  }

  /** '': the shared connection, right after a COMMITTED transaction of its own set A's context. */
  async function onReusedConnection(table: string, statement: (tx: Tx) => Promise<number>): Promise<void> {
    const before = await observeBoth(appTenant, table);
    const primed: { pid?: number } = {};
    await appTenant.begin(async (tx) => {
      await setContext(tx, A.tenantId);
      const state = await sessionState(tx);
      expect(state.context).toBe(A.tenantId);
      primed.pid = state.pid;
    });
    if (primed.pid === undefined) throw new Error('the priming transaction did not run');
    await runWithoutContext(appTenant, table, '', primed.pid, before, statement);
  }

  const unqualifiedUpdate =
    (table: string) =>
    async (tx: Tx): Promise<number> => {
      const target = updateTarget(table);
      await assertMayUpdate(tx, table, target.column);
      const result = await tx.unsafe(`update ${ident(table)} set ${ident(target.column)} = $1::${target.cast}`, [target.value] as never[]);
      return result.count;
    };

  const unqualifiedDelete =
    (table: string) =>
    async (tx: Tx): Promise<number> => {
      await assertMayDelete(tx, table);
      const result = await tx.unsafe(`delete from ${ident(table)}`);
      return result.count;
    };

  beforeAll(async () => {
    migrator = getMigratorDb().client;
    appTenant = getAppTenantClient();
    const stamp = `own${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    const [permission] = await migrator`select code from permissions order by code limit 1`;
    if (permission === undefined) throw new Error('the permissions catalog is empty: the migrations seed it');
    const permissionCode = String(permission['code']);

    await migrator.begin(async (tx) => {
      A = await seedTenant(tx, 'a', stamp, permissionCode);
      B = await seedTenant(tx, 'b', stamp, permissionCode);
      for (const tenant of [A, B]) {
        await seedSpares(tx, tenant, stamp);
        for (const [table, build] of Object.entries(EXTRA_ROWS)) await insertRow(tx, table, build(tenant, unique()));
        for (const [table, target] of Object.entries(DELETE_TARGETS)) {
          const row = target.build(tenant, unique(), permissionCode);
          await insertRow(tx, table, row);
          deleteKeys.set(`${table}:${tenant.tenantId}`, Object.fromEntries(target.keys.map((column) => [column, row[column]])));
        }
      }
    });

    await migrator.begin(async (tx) => {
      for (const table of ALL_TARGET_TABLES) {
        for (const tenant of [A, B]) committed.set(`${table}:${tenant.tenantId}`, await tableState(tx, table, tenant.tenantId));
      }
    });
  }, 180_000);

  afterAll(async () => {
    await appTenant?.end();
    await migrator?.end();
  });

  // ---- guards -----------------------------------------------------------------------------------------------------------------------------
  describe('guards — identity, privileges, triggers and fixtures', () => {
    it('the connection under test is authenticated as app_tenant: current_user and session_user', async () => {
      await rolledBack(appTenant, async (tx) => {
        await assertDirectAppTenant(tx);
      });
    });

    it('app_tenant has exactly the expected role attributes and no role membership, direct or effective (catalog read through the migrator connection)', async () => {
      expect(await collectAppTenantRoleProblems(migrator)).toEqual([]);
    });

    it('the tables with UPDATE (any column) and with DELETE for app_tenant are exactly the 34 and the 12 of this file (live catalog, both directions)', async () => {
      const rows = await migrator<{ relname: string; upd: boolean; del: boolean }[]>`
        select c.relname, has_any_column_privilege('app_tenant', c.oid, 'UPDATE') as upd, has_table_privilege('app_tenant', c.oid, 'DELETE') as del
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and c.relname = ANY(${TENANT_TABLE_NAMES})`;
      expect(rows).toHaveLength(TENANT_TABLE_NAMES.length);
      expect(Object.keys(UPDATE_TARGETS)).toHaveLength(34);
      expect(Object.keys(DELETE_TARGETS)).toHaveLength(12);
      expect(rows.filter((r) => r.upd).map((r) => r.relname).sort()).toEqual(Object.keys(UPDATE_TARGETS).sort());
      expect(rows.filter((r) => r.del).map((r) => r.relname).sort()).toEqual(Object.keys(DELETE_TARGETS).sort());
    });

    it('on these tables no trigger other than prevent_tenant_id_change / set_updated_at fires on UPDATE, and none fires on DELETE', async () => {
      // tgtype bits: 8 = DELETE, 16 = UPDATE
      const rows = await migrator<{ relname: string; tgname: string; tgtype: number }[]>`
        select c.relname, t.tgname, t.tgtype::int as tgtype
        from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
        where not t.tgisinternal and n.nspname = 'public' and c.relname = ANY(${[...ALL_TARGET_TABLES]})`;
      const unexpected = rows.filter(
        (r) => (r.tgtype & 8) === 8 || ((r.tgtype & 16) === 16 && !['prevent_tenant_id_change', 'set_updated_at'].includes(r.tgname)),
      );
      expect(unexpected.map((r) => `${r.relname}.${r.tgname}`)).toEqual([]);
    });

    it.each(ALL_TARGET_TABLES)('%s: both tenants have committed rows, app_tenant sees all of each tenant’s under its context, and none carries the UPDATE constant', async (table) => {
      const seen = await observeBoth(appTenant, table);
      expect(seen.a.n).toBe(committed.get(`${table}:${A.tenantId}`)?.n);
      expect(seen.b.n).toBe(committed.get(`${table}:${B.tenantId}`)?.n);
      const target = UPDATE_TARGETS[table];
      if (target === undefined) return;
      await rolledBack(appTenant, async (tx) => {
        for (const tenant of [A, B]) {
          await setContext(tx, tenant.tenantId);
          expect(await rowsCarrying(tx, table, target, tenant.tenantId)).toBe(0);
        }
      });
    });
  });

  // ---- UPDATE -----------------------------------------------------------------------------------------------------------------------------
  describe.each(Object.keys(UPDATE_TARGETS).sort())('UPDATE %s', (table) => {
    it('[RLS] own rows: an unqualified UPDATE under A rewrites exactly A’s rows, only in the assigned column, and leaves B’s identical', async () => {
      const target = updateTarget(table);
      const omit = [target.column, 'updated_at'];
      await rolledBack(appTenant, async (tx) => {
        await assertDirectAppTenant(tx);
        await setContext(tx, B.tenantId);
        const beforeB = await tableState(tx, table, B.tenantId);
        expect(beforeB.n).toBeGreaterThan(0);
        await setContext(tx, A.tenantId);
        const beforeA = await tableState(tx, table, A.tenantId, { omit });
        expect(beforeA.n).toBeGreaterThan(0);
        expect(await rowsCarrying(tx, table, target, A.tenantId)).toBe(0);

        const affected = await unqualifiedUpdate(table)(tx);

        expect(affected, `${table}: rows affected = A's rows, no more and no fewer`).toBe(beforeA.n);
        expect(await rowsCarrying(tx, table, target, A.tenantId), `${table}: every row of A carries the new value`).toBe(beforeA.n);
        expect(await tableState(tx, table, A.tenantId, { omit }), `${table}: nothing else changed in A's rows`).toEqual(beforeA);
        await setContext(tx, B.tenantId);
        expect(await tableState(tx, table, B.tenantId), `${table}: tenant B's rows`).toEqual(beforeB);
        expect(await rowsCarrying(tx, table, target, B.tenantId)).toBe(0);
      });
    });

    it('[RLS] no context, app.tenant_id NULL (new connection): an unqualified UPDATE affects 0 rows; A and B unchanged', async () => {
      await onNewConnection(table, unqualifiedUpdate(table));
    });

    it("[RLS] no context, app.tenant_id '' (reused connection): an unqualified UPDATE affects 0 rows; A and B unchanged", async () => {
      await onReusedConnection(table, unqualifiedUpdate(table));
    });
  });

  // ---- DELETE -----------------------------------------------------------------------------------------------------------------------------
  describe.each(Object.keys(DELETE_TARGETS).sort())('DELETE %s', (table) => {
    it('[RLS] own row: DELETE by key under A removes exactly that row; A’s other rows and all of B’s are identical', async () => {
      const keyA = deleteKey(table, A);
      const keyB = deleteKey(table, B);
      await rolledBack(appTenant, async (tx) => {
        await assertDirectAppTenant(tx);
        await setContext(tx, B.tenantId);
        const beforeB = await tableState(tx, table, B.tenantId);
        expect(await rowsWithKey(tx, table, keyB)).toBe(1);
        await setContext(tx, A.tenantId);
        const beforeA = await tableState(tx, table, A.tenantId);
        const others = await tableState(tx, table, A.tenantId, { except: keyA });
        expect(await rowsWithKey(tx, table, keyA)).toBe(1);
        expect(others.n).toBe(beforeA.n - 1);
        await assertMayDelete(tx, table);

        const entries = Object.entries(keyA);
        const where = entries.map(([column], index) => `${ident(column)} = $${String(index + 1)}`).join(' and ');
        const result = await tx.unsafe(`delete from ${ident(table)} where ${where}`, entries.map(([, value]) => value) as never[]);

        expect(result.count).toBe(1);
        expect(await rowsWithKey(tx, table, keyA)).toBe(0);
        expect(await tableState(tx, table, A.tenantId), `${table}: only the target row of A is gone`).toEqual(others);
        await setContext(tx, B.tenantId);
        expect(await rowsWithKey(tx, table, keyB)).toBe(1);
        expect(await tableState(tx, table, B.tenantId), `${table}: tenant B's rows`).toEqual(beforeB);
      });
    });

    it('[RLS] no context, app.tenant_id NULL (new connection): an unqualified DELETE removes 0 rows; A and B unchanged', async () => {
      await onNewConnection(table, unqualifiedDelete(table));
    });

    it("[RLS] no context, app.tenant_id '' (reused connection): an unqualified DELETE removes 0 rows; A and B unchanged", async () => {
      await onReusedConnection(table, unqualifiedDelete(table));
    });
  });

  // ---- hygiene ------------------------------------------------------------------------------------------------------------------------------
  describe('rollback check (NOT RLS evidence)', () => {
    it('after the cases above, the committed rows of both tenants are what the setup committed', async () => {
      await migrator.begin(async (tx) => {
        for (const table of ALL_TARGET_TABLES) {
          for (const tenant of [A, B]) {
            expect(await tableState(tx, table, tenant.tenantId), `${table}: committed rows changed`).toEqual(committed.get(`${table}:${tenant.tenantId}`));
          }
        }
      });
    });
  });
});
