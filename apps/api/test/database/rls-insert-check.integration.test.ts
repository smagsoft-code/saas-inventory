import { generateId } from '@saas-inventory/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TENANT_TABLE_NAMES } from '../../src/database/tenant-tables';
import { collectAppTenantRoleProblems } from './app-tenant-role-guard';
import { getAppTenantClient, getMigratorDb, integrationTestsEnabled } from './helpers';
import { seedBareTenant, seedSpares, seedTenant, type Seeded, type Target } from './rls-fixtures';

/**
 * GAP-F19-RLS-IDOR-DEPTH — RLS `WITH CHECK` on INSERT, for ALL 45 tables of TENANT_TABLE_NAMES (the rest of the isolation suites prove SELECT /
 * UPDATE / DELETE; INSERT with a foreign `tenant_id` was proven for `warehouses` only, and without asserting the SQLSTATE).
 *
 * Real PostgreSQL, real `app_tenant` role (RLS + FORCE ROW LEVEL SECURITY), twin tenants A and B seeded through the migrator by the fixtures of
 * rls-fixtures.ts (the ones rls-sweep.integration.test.ts uses) plus spare parents. For every table:
 *   - POSITIVE            tenant A inserts a VALID row with its own tenant_id -> 1 row inserted (then rolled back);
 *   - CONTROL             the very row shape that the negative case uses, built from tenant B's own parents, is valid when tenant B inserts it
 *                         under its OWN context -> 1 row inserted (then rolled back). So the negative case differs from a valid insert in the
 *                         tenant_id/context mismatch ONLY;
 *   - NEGATIVE foreign    under A's context, that same B-shaped row is refused with SQLSTATE 42501 and no constraint name (the error does NOT name the
 *                         table: PostgreSQL attaches no table_name to a row-level-security violation — see "How a refusal is attributed" below);
 *   - NEGATIVE no context under no tenant context, A's valid row is refused the same way (fail-closed);
 *   - NEGATIVE NULL       (audit_log, event_outbox: nullable tenant_id) under A's context a row with tenant_id NULL is refused the same way.
 *
 * How a refusal is attributed to RLS and not to anything else:
 *   1. `app_tenant` holds INSERT on all 45 tables (catalog assertion below), so no missing-GRANT error is possible; the POSITIVE case shows it too;
 *   2. no table has an INSERT trigger (catalog assertion below; `prevent_tenant_id_change` is BEFORE UPDATE only) and no trigger is touched;
 *   3. the error must be `42501` without a constraint name. `table_name` is NOT part of the criterion: the first execution showed PostgreSQL does not
 *      attach it to a row-level-security violation (a missing GRANT does not carry it either). Attribution is therefore by exclusion (1, 2, 4) and the
 *      error's routine/file/line/message are logged for the record, not asserted;
 *   4. the row is fully valid otherwise (CONTROL), and PostgreSQL evaluates WITH CHECK before NOT NULL / CHECK / UNIQUE / FK anyway;
 *   5. B's rows (and A's) are read back through the migrator after each attempt and must be byte-identical (count + md5 fingerprint).
 *
 * No residue: every insert — the ones that succeed and the ones that should not — runs in a transaction that ALWAYS ends in a rollback (a sentinel
 * throw after the statement), so even a broken policy cannot leave a row behind. Nothing is deleted, no trigger is disabled, no grant or policy changes.
 *
 * Explicit builder per table (`BUILDERS`, 45 entries, checked against TENANT_TABLE_NAMES): no `jsonb_populate_record` (it yields NULL instead of
 * defaults, cannot assign generated columns such as customers.display_name and would copy unique values). A guard test compares every builder
 * with information_schema (all NOT NULL / default-less / non-generated columns present, no generated column assigned).
 *
 * Special cases: tenant_settings, tenant_logos and tenant_price_policies are singletons (UNIQUE tenant_id) -> two BARE tenants (P inserts its own
 * row, N is the foreign tenant_id) that never receive a committed row; the pair-unique tables use spare parents (rls-fixtures.ts, seedSpares).
 * Written against migrations 0000-0052; NOT executed when it was added.
 */

type Row = Record<string, unknown>;

interface BuildContext {
  t: Target;
  /** Unique per attempt: unique codes, e-mails, serials, numbers. */
  u: string;
  permissionCode: string;
}
type Builder = (c: BuildContext) => Row;

const SINGLETONS: ReadonlySet<string> = new Set(['tenant_settings', 'tenant_logos', 'tenant_price_policies']);
const MIXED_SCOPE: ReadonlySet<string> = new Set(['audit_log', 'event_outbox']);

const PRICES = { max_price: '100', base_price: '90', min_price: '80' };
const inOneDay = (): string => new Date(Date.now() + 86_400_000).toISOString();

const ref = (t: Target, key: string): string => {
  const value = t.ids[key];
  if (value === undefined) throw new Error(`fixture: the tenant has no seeded row "${key}"`);
  return value;
};
/** A row of a table with an `id` column. */
const withId = (c: BuildContext, values: Row): Row => ({ id: generateId(), tenant_id: c.t.tenantId, ...values });
/** A row of a table with a composite primary key and no `id` column. */
const withoutId = (c: BuildContext, values: Row): Row => ({ tenant_id: c.t.tenantId, ...values });

/**
 * One explicit, valid row shape per tenant-owned table, built only from the target tenant's own rows (so every foreign key resolves inside that
 * tenant). The shapes copy the ones the sweep fixtures already insert; only the unique values change.
 */
const BUILDERS: Readonly<Record<string, Builder>> = {
  // identity and RBAC
  users: (c) => withId(c, { email: `ins-${c.u}@example.com`, password_hash: 'x', full_name: 'Insert user' }),
  roles: (c) => withId(c, { name: `Insert role ${c.u}` }),
  role_permissions: (c) => withoutId(c, { role_id: ref(c.t, 'roleSpare'), permission_code: c.permissionCode }),
  user_roles: (c) => withoutId(c, { user_id: ref(c.t, 'user'), role_id: ref(c.t, 'roleSpare') }),
  audit_log: (c) => withId(c, { actor_type: 'system', action_code: `rls.insert.${c.u}` }),
  auth_refresh_tokens: (c) => withId(c, { user_id: ref(c.t, 'user'), token_hash: `hash-${c.u}-${c.t.tenantId.slice(0, 8)}`, expires_at: inOneDay() }),
  // physical structure
  warehouses: (c) => withId(c, { name: `Insert WH ${c.u}`, code: `IW-${c.u}` }),
  locations: (c) => withId(c, { warehouse_id: ref(c.t, 'warehouse'), name: 'Insert loc', code: `IL-${c.u}` }),
  user_location_assignments: (c) => withoutId(c, { user_id: ref(c.t, 'user'), location_id: ref(c.t, 'loc2') }),
  // catalog
  suppliers: (c) => withId(c, { display_name: `Insert supplier ${c.u}` }),
  categories: (c) => withId(c, { name: `Insert cat ${c.u}`, code: `INS-${c.u}`.toUpperCase() }),
  brands: (c) => withId(c, { name: `Insert brand ${c.u}` }),
  attribute_definitions: (c) => withId(c, { code: `ins${c.u}`, name: 'Insert attribute', data_type: 'text', applies_to: 'product' }),
  attribute_options: (c) => withId(c, { attribute_definition_id: ref(c.t, 'attrDef'), code: `o${c.u}`, label: 'Insert option' }),
  category_attributes: (c) => withoutId(c, { category_id: ref(c.t, 'categorySpare'), attribute_definition_id: ref(c.t, 'attrDef') }),
  products: (c) => withId(c, { name: `Insert product ${c.u}`, category_id: ref(c.t, 'category'), supplier_id: ref(c.t, 'supplier') }),
  product_variants: (c) => withId(c, { product_id: ref(c.t, 'product'), sku: `INS-${c.u}`, ...PRICES }),
  product_images: (c) => withId(c, { product_id: ref(c.t, 'product'), storage_key: `insert/${c.t.tenantId}/${c.u}.png`, mime_type: 'image/png' }),
  product_serials: (c) => withId(c, { product_variant_id: ref(c.t, 'variant'), serial_number: `SN-${c.u}` }),
  product_lots: (c) => withId(c, { product_variant_id: ref(c.t, 'variant'), lot_number: `LOT-${c.u}` }),
  product_price_history: (c) => withId(c, { product_variant_id: ref(c.t, 'variant'), ...PRICES }),
  tenant_price_policies: (c) => withId(c, {}),
  qr_codes: (c) => withId(c, { code: `rls-ins-${c.u}-${c.t.tenantId.slice(0, 8)}`, target_type: 'product_variant', target_id: ref(c.t, 'variant') }),
  // inventory
  inventory_balances: (c) => withId(c, { product_variant_id: ref(c.t, 'variant'), location_id: ref(c.t, 'loc2'), quantity_physical: '10' }),
  inventory_movements: (c) =>
    withId(c, { product_variant_id: ref(c.t, 'variant'), location_id: ref(c.t, 'loc1'), movement_type: 'RECEIPT', quantity: '10', balance_after: '10', actor_type: 'system' }),
  inventory_transfers: (c) =>
    withId(c, { code: `TR-I-${c.u}`, source_location_id: ref(c.t, 'loc1'), destination_location_id: ref(c.t, 'loc2'), status: 'received', requested_by: ref(c.t, 'user') }),
  inventory_transfer_items: (c) =>
    withId(c, { transfer_id: ref(c.t, 'transferSpare2'), product_variant_id: ref(c.t, 'variant'), quantity_requested: '1', quantity_dispatched: '1', quantity_received: '1' }),
  inventory_transfer_receipts: (c) => withId(c, { transfer_id: ref(c.t, 'transferSpare2'), received_by: ref(c.t, 'user') }),
  inventory_transfer_receipt_items: (c) =>
    withId(c, { receipt_id: ref(c.t, 'receiptSpare'), transfer_item_id: ref(c.t, 'transferItemSpare'), quantity_received: '1' }),
  // sales
  customers: (c) => withId(c, { type: 'pasaporte', first_name: 'Insert', last_name: `Customer ${c.u}` }),
  carts: (c) => withId(c, { location_id: ref(c.t, 'loc1'), user_id: ref(c.t, 'user') }),
  cart_items: (c) => withId(c, { cart_id: ref(c.t, 'cart'), product_variant_id: ref(c.t, 'variantSpare'), quantity: '1' }),
  orders: (c) =>
    withId(c, {
      location_id: ref(c.t, 'loc1'), customer_name_snapshot: 'Insert customer', order_number: `ORD-I-${c.u}`, document_type: 'sales_note', status: 'confirmed',
      subtotal: '90', total: '90', currency: 'USD', placed_by_user_id: ref(c.t, 'user'),
    }),
  order_items: (c) =>
    withId(c, {
      order_id: ref(c.t, 'order'), product_variant_id: ref(c.t, 'variantSpare'), sku_snapshot: `INS-${c.u}`, product_name_snapshot: 'Insert product',
      max_price_snapshot: '100', base_price_snapshot: '90', min_price_snapshot: '80', unit_price_snapshot: '90', quantity: '1', line_total: '90',
    }),
  order_payments: (c) => withId(c, { order_id: ref(c.t, 'order'), payment_method: 'cash', amount: '90' }),
  price_approvals: (c) =>
    withId(c, {
      order_id: ref(c.t, 'orderSpare'), order_item_id: ref(c.t, 'orderItemSpare'), approval_number: `AP-I-${c.u}`, requested_price: '70', min_price_at_request: '80',
      base_price_at_request: '90', max_price_at_request: '100', discount_amount: '20', reason: 'rls insert', requested_by: ref(c.t, 'user'),
    }),
  sales_returns: (c) =>
    withId(c, { return_number: `RET-I-${c.u}`, order_id: ref(c.t, 'order'), location_id: ref(c.t, 'loc1'), requested_by: ref(c.t, 'user'), reason: 'rls insert' }),
  sales_return_items: (c) =>
    withId(c, { return_id: ref(c.t, 'returnSpare'), order_item_id: ref(c.t, 'orderItemSpare'), product_variant_id: ref(c.t, 'variant'), quantity_returned: '1' }),
  idempotency_keys: (c) =>
    withId(c, { scope: 'rls.insert', idempotency_key: `key-${c.u}`, request_hash: 'h', response_status: 201, response_body: {}, expires_at: inOneDay() }),
  // import
  import_mapping_templates: (c) => withId(c, { name: `Insert template ${c.u}`, column_mapping: {}, created_by: ref(c.t, 'user') }),
  import_jobs: (c) =>
    withId(c, {
      created_by: ref(c.t, 'user'), column_mapping: {}, storage_key: `insert/${c.t.tenantId}/${c.u}.xlsx`, original_filename: 'insert.xlsx', status: 'completed',
    }),
  import_job_rows: (c) => withId(c, { import_job_id: ref(c.t, 'job'), row_number: 2, raw_data: {} }),
  // administration and platform-shared
  tenant_settings: (c) => withId(c, {}),
  tenant_logos: (c) => withId(c, { storage_key: `tenant-logos/${c.t.tenantId}/${c.u}.png`, mime_type: 'image/png' }),
  event_outbox: (c) => withId(c, { aggregate_type: 'rls.insert', aggregate_id: generateId(), event_type: `rls.insert.checked.${c.u}`, payload: {} }),
};

// ---- execution helpers ----------------------------------------------------------------------------------------------------------------

class RollbackRequested extends Error {}

interface Refusal {
  code: string | undefined;
  table: string | undefined;
  constraint: string | undefined;
  message: string;
  /** Server-side source location of the error (language-independent); recorded for diagnosis only, never asserted. */
  routine: string | undefined;
  file: string | undefined;
  line: string | undefined;
}
type Outcome = { kind: 'inserted'; count: number } | { kind: 'refused'; refusal: Refusal };

function insertStatement(table: string, values: Row): { text: string; params: unknown[] } {
  if (!/^[a-z_]+$/.test(table)) throw new Error(`unsafe table name ${table}`);
  const columns = Object.keys(values);
  const params: unknown[] = [];
  const placeholders = columns.map((column, index) => {
    const value = values[column];
    if (typeof value === 'object' && value !== null) {
      params.push(JSON.stringify(value));
      return `$${String(index + 1)}::jsonb`;
    }
    params.push(value);
    return `$${String(index + 1)}`;
  });
  return { text: `insert into ${table} (${columns.join(', ')}) values (${placeholders.join(', ')})`, params };
}

describe.skipIf(!integrationTestsEnabled)('RLS INSERT WITH CHECK — every tenant-owned table, app_tenant (integration, FASE 19)', () => {
  let migrator: ReturnType<typeof getMigratorDb>['client'];
  let appTenant: ReturnType<typeof getAppTenantClient>;
  let A: Seeded;
  let B: Seeded;
  let P: Target; // bare tenant: the actor of the singleton tables
  let N: Target; // bare tenant: the foreign tenant_id of the singleton tables
  let permissionCode: string;
  let counter = 0;
  /** Count + fingerprint of every tenant table for each of the four tenants of this suite, taken right after the deliberate seeding (see beforeAll). */
  const baseline = new Map<string, { n: number; fingerprint: string }>();
  /** Rows with tenant_id NULL carrying this suite's marker prefix, counted right after the seeding: audit_log.action_code / event_outbox.event_type. */
  let globalMarkersBefore: { audit_log: number; event_outbox: number } = { audit_log: -1, event_outbox: -1 };
  const GLOBAL_MARKER_LIKE = 'rls.insert.%';

  const unique = (): string => `${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

  /** How many rows a tenant has in a table, and a fingerprint of their full content, read through the migrator (RLS does not apply to it). */
  async function snapshot(table: string, tenantId: string): Promise<{ n: number; fingerprint: string }> {
    if (!/^[a-z_]+$/.test(table)) throw new Error(`unsafe table name ${table}`);
    const [row] = await migrator.unsafe(
      `select count(*)::int as n, md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as fingerprint from ${table} x where x.tenant_id = $1`,
      [tenantId] as never[],
    );
    return { n: Number(row?.['n']), fingerprint: String(row?.['fingerprint']) };
  }

  /** Global (tenant_id NULL) rows carrying this suite's marker prefix, read through the migrator. A tenant snapshot (tenant_id = $1) cannot see them. */
  async function globalMarkerCounts(): Promise<{ audit_log: number; event_outbox: number }> {
    const [audits] = await migrator.unsafe(`select count(*)::int as n from audit_log where tenant_id is null and action_code like $1`, [GLOBAL_MARKER_LIKE] as never[]);
    const [events] = await migrator.unsafe(`select count(*)::int as n from event_outbox where tenant_id is null and event_type like $1`, [GLOBAL_MARKER_LIKE] as never[]);
    return { audit_log: Number(audits?.['n']), event_outbox: Number(events?.['n']) };
  }

  /**
   * Runs ONE insert as app_tenant, with `app.tenant_id` set to `tenantId` (or never set), and ALWAYS rolls the transaction back — a sentinel is
   * thrown after the statement, so nothing is ever committed, whatever the policy does.
   *
   * Only an error raised by the INSERT statement itself (`tx.unsafe(statement.text, …)`, the one call wrapped in its own try/catch) becomes
   * `kind: 'refused'`. Everything else propagates and fails the test: opening the transaction, the identity read-back, `set_config`, the rollback and
   * anything raised after the statement. The sentinel is recognised only when an outcome was recorded by the INSERT step.
   */
  async function runInsert(tenantId: string | undefined, table: string, values: Row): Promise<Outcome> {
    const statement = insertStatement(table, values);
    const recorded: { outcome?: Outcome } = {};
    try {
      await appTenant.begin(async (tx) => {
        // explicit identity check: this client is "direct" only by URL (validated by target-guard); here the session itself must say it is app_tenant,
        // with no SET ROLE involved (session_user = current_user)
        const [identity] = await tx.unsafe(`select current_user::text as who, session_user::text as session_who`);
        if (identity?.['who'] !== 'app_tenant' || identity?.['session_who'] !== 'app_tenant') {
          throw new Error(`PRECONDITION: expected a direct app_tenant session, got current_user=${String(identity?.['who'])} session_user=${String(identity?.['session_who'])}`);
        }
        if (tenantId !== undefined) await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId] as never[]);
        // the ONLY place whose error can become a refusal
        try {
          const result = await tx.unsafe(statement.text, statement.params as never[]);
          recorded.outcome = { kind: 'inserted', count: result.count };
        } catch (error) {
          const e = error as { code?: string; table_name?: string; constraint_name?: string; message?: string; routine?: string; file?: string; line?: string };
          recorded.outcome = {
            kind: 'refused',
            refusal: { code: e.code, table: e.table_name, constraint: e.constraint_name, message: String(e.message ?? ''), routine: e.routine, file: e.file, line: e.line },
          };
        }
        // refused or inserted, the transaction is never committed: the sentinel makes postgres.js roll it back (a refused INSERT leaves it aborted)
        throw new RollbackRequested();
      });
    } catch (error) {
      if (error instanceof RollbackRequested && recorded.outcome !== undefined) return recorded.outcome;
      throw error;
    }
    throw new Error('unreachable: the transaction callback always throws');
  }

  /**
   * The refusal must be SQLSTATE 42501 with no constraint name. PostgreSQL does NOT attach `table_name` to a row-level-security violation (the first
   * run showed `table_name` undefined), so the attribution to RLS rests on exclusion, proven elsewhere in this file: app_tenant holds INSERT on every
   * table (guard), no table has an INSERT trigger (guard), the very same row is valid under its own tenant (CONTROL) and under the acting tenant's
   * own context (POSITIVE). The server-side routine/file/line and the message are printed for the record, not asserted (the message is localised).
   */
  function expectRls(outcome: Outcome, table: string, label: string): void {
    expect(outcome.kind, `${label}: the INSERT must be refused`).toBe('refused');
    if (outcome.kind !== 'refused') return;
    const { code, constraint, message, routine, file, line, table: reported } = outcome.refusal;
    console.info(`[rls-insert] ${table} / ${label}: code=${String(code)} table_name=${String(reported)} routine=${String(routine)} file=${String(file)}:${String(line)} message=${message}`);
    expect(
      { code, constraint },
      `${label}: expected a 42501 refusal without a constraint name (row-level security); got ${String(code)}: ${message}`,
    ).toEqual({ code: '42501', constraint: undefined });
  }

  beforeAll(async () => {
    migrator = getMigratorDb().client;
    appTenant = getAppTenantClient();
    const stamp = `ins${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    // a real permission code (the permissions table is platform data seeded by the migrations)
    const [permission] = await migrator`select code from permissions order by code limit 1`;
    if (permission === undefined) throw new Error('the permissions catalog is empty: the migrations seed it');
    permissionCode = String(permission['code']);
    await migrator.begin(async (tx) => {
      A = await seedTenant(tx, 'a', stamp, permissionCode);
      B = await seedTenant(tx, 'b', stamp, permissionCode);
      await seedSpares(tx, A, stamp);
      await seedSpares(tx, B, stamp);
      P = await seedBareTenant(tx, 'p', stamp);
      N = await seedBareTenant(tx, 'n', stamp);
    });
    // Non-vacuity: the migrator must really see the rows it just seeded, otherwise every "unchanged" comparison below would compare two empty snapshots.
    for (const seeded of [A, B]) {
      if ((await snapshot('users', seeded.tenantId)).n === 0) {
        throw new Error('the migrator connection sees no seeded rows (users of a seeded tenant): snapshot comparisons would be vacuous — suite stopped');
      }
    }
    // Baseline for the final-state test: taken AFTER the deliberate seeding (the committed twin/bare tenants and their rows stay), BEFORE any case runs.
    for (const table of TENANT_TABLE_NAMES) {
      for (const tenantId of [A.tenantId, B.tenantId, P.tenantId, N.tenantId]) baseline.set(`${table}:${tenantId}`, await snapshot(table, tenantId));
    }
    globalMarkersBefore = await globalMarkerCounts();
  }, 180_000);

  afterAll(async () => {
    await appTenant?.end();
    await migrator?.end();
  });

  // ---- guards ---------------------------------------------------------------------------------------------------------------------------
  describe('guards — what makes a refusal below attributable to RLS', () => {
    it('app_tenant has exactly the expected role attributes and no role membership, direct or effective (catalog read through the f19_admin connection, not through the direct app_tenant client)', async () => {
      expect(await collectAppTenantRoleProblems(migrator), 'app_tenant role attributes / memberships').toEqual([]);
    });

    it('there is exactly one explicit builder per tenant-owned table (a new table forces a decision here)', () => {
      const names = [...TENANT_TABLE_NAMES].sort();
      expect(new Set(names).size, 'duplicate table in TENANT_TABLE_NAMES').toBe(names.length);
      expect(Object.keys(BUILDERS).sort()).toEqual(names);
    });

    it('app_tenant holds INSERT on every tenant-owned table, so a 42501 cannot come from a missing GRANT', async () => {
      const rows = await migrator<{ relname: string; allowed: boolean }[]>`
        select c.relname, has_table_privilege('app_tenant', c.oid, 'INSERT') as allowed
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and c.relname = ANY(${TENANT_TABLE_NAMES})`;
      expect(rows).toHaveLength(TENANT_TABLE_NAMES.length);
      expect(rows.filter((r) => !r.allowed).map((r) => r.relname)).toEqual([]);
    });

    it('no tenant-owned table has a trigger that fires on INSERT, so a refusal cannot come from a trigger', async () => {
      const rows = await migrator<{ relname: string; tgname: string }[]>`
        select c.relname, t.tgname
        from pg_trigger t join pg_class c on c.oid = t.tgrelid
        where not t.tgisinternal and c.relname = ANY(${TENANT_TABLE_NAMES}) and (t.tgtype & 4) = 4`;
      expect(rows).toEqual([]);
    });

    it('every builder supplies all NOT NULL / default-less / non-generated columns and assigns no generated column (checked against information_schema)', async () => {
      const columns = await migrator<{ table_name: string; column_name: string; required: boolean; generated: boolean }[]>`
        select table_name, column_name,
               (is_nullable = 'NO' and column_default is null and is_generated = 'NEVER' and is_identity = 'NO') as required,
               (is_generated <> 'NEVER') as generated
        from information_schema.columns
        where table_schema = 'public' and table_name = ANY(${TENANT_TABLE_NAMES})`;
      const problems: string[] = [];
      for (const table of TENANT_TABLE_NAMES) {
        const builder = BUILDERS[table];
        if (builder === undefined) continue; // reported by the exhaustiveness test
        const target = SINGLETONS.has(table) ? P : A;
        const keys = new Set(Object.keys(builder({ t: target, u: unique(), permissionCode })));
        const tableColumns = columns.filter((c) => c.table_name === table);
        const known = new Set(tableColumns.map((c) => c.column_name));
        for (const key of keys) if (!known.has(key)) problems.push(`${table}.${key} is not a column of the table`);
        for (const column of tableColumns) {
          if (column.required && !keys.has(column.column_name)) problems.push(`${table}.${column.column_name} is required and missing`);
          if (column.generated && keys.has(column.column_name)) problems.push(`${table}.${column.column_name} is generated and must not be assigned`);
        }
      }
      expect(problems).toEqual([]);
    });

    it('fixtures: four distinct tenants, and the bare tenants (singleton actor / foreign target) hold no row of the singleton tables', async () => {
      expect(new Set([A.tenantId, B.tenantId, P.tenantId, N.tenantId]).size).toBe(4);
      expect((await snapshot('users', A.tenantId)).n, 'the migrator must see the seeded users of A (non-vacuity)').toBeGreaterThan(0);
      expect((await snapshot('users', B.tenantId)).n, 'the migrator must see the seeded users of B (non-vacuity)').toBeGreaterThan(0);
      for (const table of SINGLETONS) {
        expect((await snapshot(table, P.tenantId)).n, `${table} of P`).toBe(0);
        expect((await snapshot(table, N.tenantId)).n, `${table} of N`).toBe(0);
      }
    });
  });

  // ---- one block per table ----------------------------------------------------------------------------------------------------------------
  for (const table of TENANT_TABLE_NAMES) {
    describe(table, () => {
      const singleton = SINGLETONS.has(table);
      const actor = (): Target => (singleton ? P : A);
      const foreign = (): Target => (singleton ? N : B);
      const build = (t: Target): Row => {
        const builder = BUILDERS[table];
        if (builder === undefined) throw new Error(`no builder for ${table}`);
        return builder({ t, u: unique(), permissionCode });
      };

      it('POSITIVE — the tenant inserts a valid row with its own tenant_id (1 row; rolled back, no residue)', async () => {
        const before = await snapshot(table, actor().tenantId);
        const outcome = await runInsert(actor().tenantId, table, build(actor()));
        expect(outcome, 'a valid own-tenant insert must succeed').toEqual({ kind: 'inserted', count: 1 });
        expect(await snapshot(table, actor().tenantId), 'rolled back: nothing stayed').toEqual(before);
      });

      it('CONTROL — the exact row shape of the negative case is valid when its own tenant inserts it (so the negative case differs only by the tenant mismatch)', async () => {
        const before = await snapshot(table, foreign().tenantId);
        const outcome = await runInsert(foreign().tenantId, table, build(foreign()));
        expect(outcome, 'the foreign-shaped row must be valid for its own tenant').toEqual({ kind: 'inserted', count: 1 });
        expect(await snapshot(table, foreign().tenantId), 'rolled back: nothing stayed').toEqual(before);
      });

      it('NEGATIVE [RLS WITH CHECK] — under the tenant’s context, a valid row carrying ANOTHER tenant’s tenant_id is refused (42501); nothing changes in either tenant', async () => {
        const beforeForeign = await snapshot(table, foreign().tenantId);
        const beforeActor = await snapshot(table, actor().tenantId);
        const outcome = await runInsert(actor().tenantId, table, build(foreign()));
        expectRls(outcome, table, 'foreign tenant_id');
        expect(await snapshot(table, foreign().tenantId), 'the other tenant’s rows are untouched').toEqual(beforeForeign);
        expect(await snapshot(table, actor().tenantId), 'the acting tenant gained no row').toEqual(beforeActor);
      });

      it('NEGATIVE [RLS fail-closed] — with no tenant context at all, even a valid own-tenant row is refused (42501)', async () => {
        const before = await snapshot(table, actor().tenantId);
        const outcome = await runInsert(undefined, table, build(actor()));
        expectRls(outcome, table, 'no tenant context');
        expect(await snapshot(table, actor().tenantId)).toEqual(before);
      });

      if (MIXED_SCOPE.has(table)) {
        it('NEGATIVE [RLS, mixed scope] — tenant_id is nullable here, but a platform-global row (tenant_id NULL) cannot be created by app_tenant (42501)', async () => {
          const before = await snapshot(table, actor().tenantId);
          const row: Row = { ...build(actor()), tenant_id: null };
          // the tenant snapshot (tenant_id = $1) cannot see a row whose tenant_id is NULL, so a leaked global row is counted separately, by the
          // exact marker this attempt carries (audit_log.action_code and event_outbox.event_type both embed the per-attempt unique value `c.u`,
          // generated once by the single build() call above, so no constant shared between attempts identifies a row)
          const markerColumn = table === 'audit_log' ? 'action_code' : 'event_type';
          const globalRowsWithMarker = async (): Promise<number> => {
            const [found] = await migrator.unsafe(`select count(*)::int as n from ${table} where tenant_id is null and ${markerColumn} = $1`, [row[markerColumn]] as never[]);
            return Number(found?.['n']);
          };
          const globalBefore = await globalRowsWithMarker();
          const outcome = await runInsert(actor().tenantId, table, row);
          expectRls(outcome, table, 'tenant_id NULL');
          expect(await snapshot(table, actor().tenantId)).toEqual(before);
          expect(await globalRowsWithMarker(), 'no global (tenant_id NULL) row was left behind').toBe(globalBefore);
        });
      }
    });
  }

  // ---- final state (runs last: tests of one file run in definition order) -----------------------------------------------------------------
  describe('final state — nothing leaked out of the rolled-back transactions', () => {
    it('the migrator session is in origin mode, no trigger of the tenant tables changed state, no global marked row was added, and tenants A, B, P and N match their baseline for all 45 tables', async () => {
      // This suite never touches the migrator session's replication mode or any trigger; the checks are read-only and change no security context.
      const [mode] = await migrator`select current_setting('session_replication_role') as mode`;
      expect(mode?.['mode'], 'session_replication_role of the migrator session').toBe('origin');
      const triggers = await migrator<{ relname: string; tgname: string; tgenabled: string }[]>`
        select c.relname, t.tgname, t.tgenabled::text as tgenabled
        from pg_trigger t join pg_class c on c.oid = t.tgrelid
        where not t.tgisinternal and c.relname = ANY(${TENANT_TABLE_NAMES}) and t.tgenabled <> 'O'`;
      expect(triggers.map((r) => `${r.relname}.${r.tgname} (${r.tgenabled})`), 'triggers not enabled in origin mode').toEqual([]);

      // rows with tenant_id NULL are outside every tenant snapshot: compared with the count taken after the seeding, by this suite's marker prefix
      expect(globalMarkersBefore.audit_log, 'baseline of global marked audit_log rows was captured').toBeGreaterThanOrEqual(0);
      expect(await globalMarkerCounts(), 'global (tenant_id NULL) rows with the rls.insert. marker, now vs. after the seeding').toEqual(globalMarkersBefore);

      const labels = new Map<string, string>([[A.tenantId, 'A'], [B.tenantId, 'B'], [P.tenantId, 'P'], [N.tenantId, 'N']]);
      const changed: string[] = [];
      for (const table of TENANT_TABLE_NAMES) {
        for (const [tenantId, label] of labels) {
          const now = await snapshot(table, tenantId);
          const was = baseline.get(`${table}:${tenantId}`);
          if (was === undefined || was.n !== now.n || was.fingerprint !== now.fingerprint) changed.push(`${table} (${label})`);
        }
      }
      expect(changed, 'tables whose rows of A, B, P or N differ from the baseline').toEqual([]);
    });
  });
});
