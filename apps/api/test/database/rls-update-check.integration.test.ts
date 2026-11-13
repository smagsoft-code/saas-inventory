import { generateId } from '@saas-inventory/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TENANT_TABLE_NAMES } from '../../src/database/tenant-tables';
import { collectAppTenantRoleProblems } from './app-tenant-role-guard';
import { getMigratorDb, integrationTestsEnabled } from './helpers';
import { insertRow, seedTenant, type Seeded, type Tx } from './rls-fixtures';

/**
 * GAP-F19-RLS-IDOR-DEPTH — RLS `WITH CHECK` on UPDATE, proven INDEPENDENTLY of the `prevent_tenant_id_change` trigger.
 *
 * Why this file exists: every tenant-owned table carries the BEFORE UPDATE trigger `prevent_tenant_id_change`, which runs BEFORE the row-level
 * security `WITH CHECK` and raises P0001 as soon as `tenant_id` changes. With the trigger enabled, an UPDATE that moves a row from tenant A to tenant B
 * therefore never reaches the policy — the 25 "moves its own rows" cases of rls-sweep.integration.test.ts are trigger evidence (P0001), not RLS.
 *
 * Mechanism (no DDL, nothing is altered, nothing is committed): inside ONE transaction on the migrator connection (`f19_admin`, which must be a
 * superuser — checked, the suite stops otherwise)
 *   1. `SET LOCAL session_replication_role = replica`  -> triggers enabled for origin (`tgenabled = 'O'`, i.e. all of them: guard below) do not fire;
 *   2. `SET LOCAL ROLE app_tenant`                      -> the UPDATE is subject to app_tenant's privileges and to RLS (FORCE ROW LEVEL SECURITY);
 *   3. `set_config('app.tenant_id', A, true)`           -> tenant A's context;
 *   4. `UPDATE <table> SET tenant_id = B WHERE tenant_id = A`;
 *   5. a sentinel throw -> the transaction ALWAYS rolls back, so `SET LOCAL` (role, replication mode) and the UPDATE both disappear.
 * Per candidate table (`app_tenant` holds UPDATE on `tenant_id`; computed from the catalog, never listed by hand):
 *   - LEGIT     origin mode, trigger enabled: `SET tenant_id = A` (its own tenant) on A's rows is accepted (count > 0). A control, not RLS evidence.
 *   - CONTROL   replica mode: `SET tenant_id = A` is accepted. Shows the policy lets an own-tenant row through; NOT sufficient evidence by itself.
 *   - DYNAMIC   replica mode: `SET tenant_id = B` is refused with SQLSTATE 42501 and no constraint name, and the message is not the trigger's. The
 *               trigger did not fire (replica) and no GRANT is missing (candidate) -> the refusal is the RLS `WITH CHECK`. THE EVIDENCE.
 *   - CONTRAST  origin mode, trigger enabled: the same UPDATE is refused with P0001 and the trigger's own (not localised) message. Shows the two
 *               mechanisms are distinguishable and that the replica mode is what removed the trigger.
 * Tables on which app_tenant has no UPDATE on `tenant_id` are SKIPPED and listed: "protected by GRANT; no dynamic RLS UPDATE evidence".
 *
 * Structural (NOT dynamic) evidence, kept apart in its own block: the live catalog shape of the 45 policies (command, roles, `polwithcheck` present
 * and equal to `polqual`, RLS enabled and forced). It shows the very expression the INSERT suite exercised is the one applied to UPDATE; it proves
 * nothing about behaviour on its own.
 *
 * Stop conditions (the suite fails in `beforeAll` / its guards, before any case): the connected role is not `f19_admin` or not a superuser; the
 * session is not in `origin` mode; a `prevent_tenant_id_change` trigger is missing / not a BEFORE ROW UPDATE trigger / not enabled in `origin`;
 * any trigger is enabled in a mode other than `O`; any trigger other than prevent_tenant_id_change / set_updated_at fires on UPDATE;
 * the migrator sees no seeded rows. No trigger, grant, policy or migration is touched. Written against migrations 0000-0052; NOT executed when it was added.
 */

type Row = Record<string, unknown>;

/** Rows for the tables that `seedTenant` does not populate, inserted INSIDE each case's transaction (as the superuser) and rolled back with it. */
const EXTRA_ROWS: Readonly<Record<string, (tenantId: string, userId: string, u: string) => Row>> = {
  brands: (tenantId, _user, u) => ({ id: generateId(), tenant_id: tenantId, name: `Update brand ${u}` }),
  customers: (tenantId, _user, u) => ({ id: generateId(), tenant_id: tenantId, type: 'pasaporte', first_name: 'Update', last_name: `Customer ${u}` }),
  auth_refresh_tokens: (tenantId, userId, u) => ({
    id: generateId(), tenant_id: tenantId, user_id: userId, token_hash: `upd-hash-${u}`, expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  }),
  event_outbox: (tenantId, _user, u) => ({
    id: generateId(), tenant_id: tenantId, aggregate_type: 'rls.update', aggregate_id: generateId(), event_type: `rls.update.${u}`, payload: {},
  }),
  tenant_settings: (tenantId) => ({ id: generateId(), tenant_id: tenantId }),
  tenant_logos: (tenantId, _user, u) => ({ id: generateId(), tenant_id: tenantId, storage_key: `update/${tenantId}/${u}.png`, mime_type: 'image/png' }),
};

/**
 * The tables on which `app_tenant` has NO UPDATE on `tenant_id` — "protected by GRANT; no dynamic RLS UPDATE evidence". Derived from the
 * `GRANT ... TO app_tenant` statements of the migrations (0002-0013, 0022, 0039, 0040, 0048; no REVOKE and no default privileges exist) and from the
 * privilege matrix of rls-sweep.integration.test.ts, and compared with the live catalog by the first guard below:
 *   no UPDATE at all   role_permissions, user_roles (0002), audit_log (0002), user_location_assignments (0006), product_lots (0003),
 *                      inventory_movements (0005), inventory_transfer_receipts + inventory_transfer_receipt_items (0007), order_payments (0039),
 *                      idempotency_keys (0011), event_outbox (0010: SELECT, INSERT only)
 *   column-level only  order_items (0009 grants no UPDATE; 0040 grants UPDATE on unit_price_snapshot, line_total, discount_amount,
 *                      is_exceptional_discount — not tenant_id)
 * The other 33 tables (incl. users, warehouses, brands, categories, customers, auth_refresh_tokens, tenant_settings, tenant_logos) hold a table-level
 * UPDATE and are the candidates.
 */
const EXPECTED_WITHOUT_TENANT_ID_UPDATE: readonly string[] = [
  'audit_log',
  'event_outbox',
  'idempotency_keys',
  'inventory_movements',
  'inventory_transfer_receipt_items',
  'inventory_transfer_receipts',
  'order_items',
  'order_payments',
  'product_lots',
  'role_permissions',
  'user_location_assignments',
  'user_roles',
];

class RollbackRequested extends Error {}

interface Refusal {
  code: string | undefined;
  constraint: string | undefined;
  message: string;
  routine: string | undefined;
  file: string | undefined;
  line: string | undefined;
}
type Outcome = { kind: 'updated'; count: number } | { kind: 'refused'; refusal: Refusal };
type Mode = 'origin' | 'replica';

describe.skipIf(!integrationTestsEnabled)('RLS UPDATE WITH CHECK — independent of the prevent_tenant_id_change trigger (integration, FASE 19)', () => {
  let migrator: ReturnType<typeof getMigratorDb>['client'];
  let A: Seeded;
  let B: Seeded;
  let permissionCode: string;
  let candidates: ReadonlySet<string> = new Set();
  const baseline = new Map<string, { n: number; fingerprint: string }>();
  let counter = 0;

  const unique = (): string => `${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

  /** How many rows a tenant has in a table, and a fingerprint of their full content, read through the migrator (a superuser: RLS does not apply). */
  async function snapshot(table: string, tenantId: string): Promise<{ n: number; fingerprint: string }> {
    if (!/^[a-z_]+$/.test(table)) throw new Error(`unsafe table name ${table}`);
    const [row] = await migrator.unsafe(
      `select count(*)::int as n, md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as fingerprint from ${table} x where x.tenant_id = $1`,
      [tenantId] as never[],
    );
    return { n: Number(row?.['n']), fingerprint: String(row?.['fingerprint']) };
  }

  /** Makes sure tenant A has at least one row in `table` inside the case's transaction (extras are rolled back with it; nothing is committed). */
  async function ensureRow(tx: Tx, table: string): Promise<void> {
    const count = async (): Promise<number> => {
      const [row] = await tx.unsafe(`select count(*)::int as n from ${table} where tenant_id = $1`, [A.tenantId] as never[]);
      return Number(row?.['n']);
    };
    if ((await count()) > 0) return;
    const extra = EXTRA_ROWS[table];
    if (extra === undefined) throw new Error(`FIXTURE: tenant A has no row in ${table} and no extra row is defined for it`);
    const userId = A.ids['user'];
    if (userId === undefined) throw new Error('FIXTURE: tenant A has no seeded user');
    await insertRow(tx, table, extra(A.tenantId, userId, unique()));
    if ((await count()) === 0) throw new Error(`FIXTURE: the extra row for ${table} is not visible to the superuser`);
  }

  /**
   * ONE UPDATE of tenant A's rows to `newTenantId`, as app_tenant (SET LOCAL ROLE) under A's context, in `origin` or `replica` mode, ALWAYS rolled back.
   * Preconditions are read back before the UPDATE; a wrong role / mode is a test failure, never a silent pass.
   */
  async function runUpdate(table: string, mode: Mode, newTenantId: string): Promise<Outcome> {
    if (!/^[a-z_]+$/.test(table)) throw new Error(`unsafe table name ${table}`);
    // Only an error raised by the UPDATE statement itself (`tx.unsafe(update …)`, the one call wrapped in its own try/catch) becomes `kind: 'refused'`.
    // Everything else — the fixture row, SET LOCAL ROLE, SET LOCAL session_replication_role, the precondition read-back, opening the transaction, the
    // rollback, anything after the statement — propagates and fails the test, even when it carries SQLSTATE 42501 (e.g. "permission denied to set role").
    const recorded: { outcome?: Outcome } = {};
    try {
      await migrator.begin(async (tx) => {
        await ensureRow(tx, table);
        if (mode === 'replica') await tx.unsafe('set local session_replication_role = replica');
        await tx.unsafe('set local role app_tenant');
        await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [A.tenantId] as never[]);
        const [state] = await tx.unsafe(`select current_user::text as who, current_setting('session_replication_role') as mode`);
        if (state?.['who'] !== 'app_tenant' || state?.['mode'] !== mode) {
          throw new Error(`PRECONDITION: expected role app_tenant in ${mode} mode, got ${String(state?.['who'])} / ${String(state?.['mode'])}`);
        }
        // the ONLY place whose error can become a refusal
        try {
          const result = await tx.unsafe(`update ${table} set tenant_id = $1 where tenant_id = $2`, [newTenantId, A.tenantId] as never[]);
          recorded.outcome = { kind: 'updated', count: result.count };
        } catch (error) {
          const e = error as { code?: string; constraint_name?: string; message?: string; routine?: string; file?: string; line?: string };
          recorded.outcome = {
            kind: 'refused',
            refusal: { code: e.code, constraint: e.constraint_name, message: String(e.message ?? ''), routine: e.routine, file: e.file, line: e.line },
          };
        }
        // updated or refused, the transaction is never committed: the sentinel makes postgres.js roll it back (a refused UPDATE leaves it aborted)
        throw new RollbackRequested();
      });
    } catch (error) {
      if (error instanceof RollbackRequested && recorded.outcome !== undefined) return recorded.outcome;
      throw error;
    }
    throw new Error('unreachable: the transaction callback always throws');
  }

  const describeRefusal = (outcome: Outcome): string =>
    outcome.kind === 'refused'
      ? `code=${String(outcome.refusal.code)} routine=${String(outcome.refusal.routine)} file=${String(outcome.refusal.file)}:${String(outcome.refusal.line)} message=${outcome.refusal.message}`
      : `updated ${String(outcome.count)} row(s)`;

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
        `SUITE STOPPED: the migrator connection must be the superuser f19_admin (got ${String(identity?.['who'])}, superuser=${String(identity?.['is_super'])}). ` +
          'The replica-mode mechanism needs it; no alternative mechanism (DISABLE TRIGGER, function replacement) is used.',
      );
    }
    if (identity['mode'] !== 'origin') throw new Error(`SUITE STOPPED: session_replication_role is ${String(identity['mode'])}, expected origin`);

    const stamp = `upd${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    const [permission] = await migrator`select code from permissions order by code limit 1`;
    if (permission === undefined) throw new Error('the permissions catalog is empty: the migrations seed it');
    permissionCode = String(permission['code']);
    await migrator.begin(async (tx) => {
      A = await seedTenant(tx, 'a', stamp, permissionCode);
      B = await seedTenant(tx, 'b', stamp, permissionCode);
    });
    for (const seeded of [A, B]) {
      if ((await snapshot('users', seeded.tenantId)).n === 0) {
        throw new Error('SUITE STOPPED: the migrator sees no seeded rows (users of a seeded tenant): snapshot comparisons would be vacuous');
      }
    }

    const rows = await migrator<{ relname: string; allowed: boolean }[]>`
      select c.relname, has_column_privilege('app_tenant', c.oid, 'tenant_id', 'UPDATE') as allowed
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and c.relname = ANY(${TENANT_TABLE_NAMES})`;
    candidates = new Set(rows.filter((r) => r.allowed).map((r) => r.relname));

    for (const table of TENANT_TABLE_NAMES) {
      for (const tenantId of [A.tenantId, B.tenantId]) baseline.set(`${table}:${tenantId}`, await snapshot(table, tenantId));
    }
  }, 180_000);

  afterAll(async () => {
    await migrator?.end();
  });

  // ---- guards ---------------------------------------------------------------------------------------------------------------------------
  describe('guards — what makes a 42501 below attributable to the RLS WITH CHECK and not to the trigger', () => {
    it('app_tenant has exactly the expected role attributes and no role membership, direct or effective (catalog read through the f19_admin connection, before any SET ROLE)', async () => {
      expect(await collectAppTenantRoleProblems(migrator), 'app_tenant role attributes / memberships').toEqual([]);
    });

    it('candidate tables are computed from the catalog; every other table is listed as protected by GRANT (no dynamic RLS UPDATE evidence)', async () => {
      const rows = await migrator<{ relname: string }[]>`
        select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and c.relname = ANY(${TENANT_TABLE_NAMES})`;
      expect(rows).toHaveLength(TENANT_TABLE_NAMES.length);
      const excluded = TENANT_TABLE_NAMES.filter((t) => !candidates.has(t));
      console.info(`[rls-update] candidates (${String(candidates.size)}): ${[...candidates].sort().join(', ')}`);
      console.info(
        `[rls-update] excluded (${String(excluded.length)}) — protected by GRANT; no dynamic RLS UPDATE evidence: ${excluded.join(', ')}`,
      );
      expect(candidates.size, 'at least one candidate table').toBeGreaterThan(0);
      expect(candidates.size + excluded.length).toBe(TENANT_TABLE_NAMES.length);
      // Pinned set: any difference — a grant that appeared or disappeared, or a misclassification by has_column_privilege() — fails the suite
      // instead of silently turning candidate tables into skipped tests.
      expect(
        [...EXPECTED_WITHOUT_TENANT_ID_UPDATE].filter((t) => !(TENANT_TABLE_NAMES as readonly string[]).includes(t)),
        'the pinned set names only tenant-owned tables',
      ).toEqual([]);
      expect(
        {
          unexpectedlyExcluded: excluded.filter((t) => !EXPECTED_WITHOUT_TENANT_ID_UPDATE.includes(t)).sort(),
          unexpectedlyCandidate: EXPECTED_WITHOUT_TENANT_ID_UPDATE.filter((t) => candidates.has(t)).sort(),
        },
        'the set of tables without UPDATE on tenant_id differs from the one derived from the migrations: re-confirm the grants before trusting this run',
      ).toEqual({ unexpectedlyExcluded: [], unexpectedlyCandidate: [] });
    });

    it('every tenant-owned table has exactly one prevent_tenant_id_change trigger: BEFORE, ROW, UPDATE, enabled in origin mode', async () => {
      const rows = await triggerRows();
      const problems: string[] = [];
      for (const table of TENANT_TABLE_NAMES) {
        const own = rows.filter((r) => r.relname === table && r.tgname === 'prevent_tenant_id_change');
        if (own.length !== 1) {
          problems.push(`${table}: ${String(own.length)} prevent_tenant_id_change triggers`);
          continue;
        }
        const t = own[0];
        if (t === undefined) continue;
        // tgtype bits: 1 = ROW, 2 = BEFORE, 4 = INSERT, 8 = DELETE, 16 = UPDATE, 32 = TRUNCATE
        if ((t.tgtype & 1) !== 1 || (t.tgtype & 2) !== 2 || (t.tgtype & 16) !== 16) problems.push(`${table}: not a BEFORE ROW UPDATE trigger`);
        if ((t.tgtype & (4 | 8 | 32)) !== 0) problems.push(`${table}: also fires on INSERT / DELETE / TRUNCATE`);
        if (t.tgenabled !== 'O') problems.push(`${table}: tgenabled = ${t.tgenabled}`);
      }
      expect(problems).toEqual([]);
    });

    it('no other trigger can change the outcome: all are enabled in origin mode only (silent in replica mode) and only the two known ones fire on UPDATE', async () => {
      const rows = await triggerRows();
      expect(rows.filter((r) => r.tgenabled !== 'O').map((r) => `${r.relname}.${r.tgname} (${r.tgenabled})`)).toEqual([]);
      const onUpdate = rows.filter((r) => (r.tgtype & 16) === 16 && !['prevent_tenant_id_change', 'set_updated_at'].includes(r.tgname));
      expect(onUpdate.map((r) => `${r.relname}.${r.tgname}`)).toEqual([]);
    });

    it('fixtures: two distinct seeded tenants visible to the migrator (non-vacuity)', async () => {
      expect(A.tenantId).not.toBe(B.tenantId);
      expect((await snapshot('users', A.tenantId)).n).toBeGreaterThan(0);
      expect((await snapshot('users', B.tenantId)).n).toBeGreaterThan(0);
    });
  });

  // ---- STRUCTURAL evidence (catalog) — not dynamic ----------------------------------------------------------------------------------------
  describe('STRUCTURAL evidence only (live catalog) — the policy shape, not behaviour', () => {
    it('each of the 45 tables has RLS enabled and forced and exactly one policy applying to app_tenant: FOR ALL, WITH CHECK present and identical to USING', async () => {
      const policies = await migrator<
        { relname: string; polname: string; polcmd: string; applies: boolean; to_public: boolean; check_present: boolean; same_expr: boolean; expr: string }[]
      >`
        select c.relname, p.polname, p.polcmd::text as polcmd,
               p.polroles @> ARRAY[(select oid from pg_roles where rolname = 'app_tenant')] as applies,
               (0::oid = any(p.polroles)) as to_public,
               (p.polwithcheck is not null) as check_present,
               (pg_get_expr(p.polwithcheck, p.polrelid) is not distinct from pg_get_expr(p.polqual, p.polrelid)) as same_expr,
               coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') as expr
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
        if (p.polcmd !== '*') problems.push(`${table}.${p.polname}: command ${p.polcmd}, expected * (ALL)`);
        if (p.to_public) problems.push(`${table}.${p.polname}: applies to PUBLIC`);
        if (!p.check_present) problems.push(`${table}.${p.polname}: no WITH CHECK`);
        if (!p.same_expr) problems.push(`${table}.${p.polname}: WITH CHECK differs from USING`);
        if (!p.expr.includes('app.tenant_id')) problems.push(`${table}.${p.polname}: WITH CHECK does not reference app.tenant_id`);
      }
      expect(problems).toEqual([]);
    });
  });

  // ---- DYNAMIC evidence: one block per table ----------------------------------------------------------------------------------------------
  for (const table of TENANT_TABLE_NAMES) {
    describe(table, () => {
      const skipUnlessCandidate = (skip: () => void): void => {
        if (!candidates.has(table)) {
          console.info(`[rls-update] ${table}: protected by GRANT (no UPDATE on tenant_id) — not dynamic RLS UPDATE evidence`);
          skip();
        }
      };

      it('LEGIT [origin, trigger enabled] — tenant A updates its own rows (tenant_id = A): accepted (a control, not RLS evidence)', async (ctx) => {
        skipUnlessCandidate(() => ctx.skip());
        const outcome = await runUpdate(table, 'origin', A.tenantId);
        expect(outcome.kind, describeRefusal(outcome)).toBe('updated');
        if (outcome.kind === 'updated') expect(outcome.count).toBeGreaterThan(0);
      });

      it('CONTROL [replica] — with the trigger silent, tenant_id = A is accepted (the policy lets an own-tenant row through; NOT sufficient evidence)', async (ctx) => {
        skipUnlessCandidate(() => ctx.skip());
        const outcome = await runUpdate(table, 'replica', A.tenantId);
        expect(outcome.kind, describeRefusal(outcome)).toBe('updated');
        if (outcome.kind === 'updated') expect(outcome.count).toBeGreaterThan(0);
      });

      it('DYNAMIC [RLS WITH CHECK, trigger silent] — moving A’s rows to tenant B is refused with 42501 and no constraint name; both tenants are unchanged', async (ctx) => {
        skipUnlessCandidate(() => ctx.skip());
        const beforeA = await snapshot(table, A.tenantId);
        const beforeB = await snapshot(table, B.tenantId);
        const outcome = await runUpdate(table, 'replica', B.tenantId);
        expect(outcome.kind, `the UPDATE must be refused; ${describeRefusal(outcome)}`).toBe('refused');
        if (outcome.kind === 'refused') {
          const { code, constraint, message, routine, file, line } = outcome.refusal;
          console.info(`[rls-update] ${table} / replica foreign: code=${String(code)} routine=${String(routine)} file=${String(file)}:${String(line)} message=${message}`);
          expect({ code, constraint }, `expected 42501 without a constraint name; got ${describeRefusal(outcome)}`).toEqual({ code: '42501', constraint: undefined });
          expect(message, 'the refusal must not be the trigger’s').not.toMatch(/tenant_id cannot be changed/);
        }
        expect(await snapshot(table, A.tenantId), 'tenant A unchanged (rolled back)').toEqual(beforeA);
        expect(await snapshot(table, B.tenantId), 'tenant B unchanged').toEqual(beforeB);
      });

      it('CONTRAST [origin, trigger enabled] — the same UPDATE is stopped by the trigger: P0001 with the trigger’s own message (RLS is never reached)', async (ctx) => {
        skipUnlessCandidate(() => ctx.skip());
        const outcome = await runUpdate(table, 'origin', B.tenantId);
        expect(outcome.kind, `the UPDATE must be refused; ${describeRefusal(outcome)}`).toBe('refused');
        if (outcome.kind === 'refused') {
          expect(outcome.refusal.code, describeRefusal(outcome)).toBe('P0001');
          expect(outcome.refusal.message).toContain(`tenant_id cannot be changed after insert (table: ${table})`);
        }
      });
    });
  }

  // ---- final state (runs last: tests of one file run in definition order) -----------------------------------------------------------------
  describe('final state — nothing leaked out of the rolled-back transactions', () => {
    it('the session is back in origin mode, every trigger is still enabled, and the rows of tenants A and B are byte-identical to the baseline for all 45 tables', async () => {
      const [mode] = await migrator`select current_setting('session_replication_role') as mode, current_user::text as who`;
      expect(mode?.['mode']).toBe('origin');
      expect(mode?.['who']).toBe('f19_admin');
      expect((await triggerRows()).filter((r) => r.tgenabled !== 'O').map((r) => `${r.relname}.${r.tgname}`)).toEqual([]);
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
