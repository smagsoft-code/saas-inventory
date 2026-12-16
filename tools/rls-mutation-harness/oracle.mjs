// SQL oracle of the RLS mutation harness (B6-C4, iteration 2). It is the HARNESS'S OWN set of probes — it is NOT rls-update-check / rls-select-delete-check
// (those two suites are run unmodified by harness.mjs in their own group). Run with tsx FROM apps/api (it imports the project's TypeScript fixtures READ-ONLY):
//   node node_modules/tsx/dist/cli.mjs ../../tools/rls-mutation-harness/oracle.mjs <outFile> <table> [<table> ...]
// Env: ORACLE_ADMIN_URL (URL of the harness-created disposable database, superuser login of the harness) and RLSMUT_PORT (the exact port of this run).
// Every scenario uses a FRESH connection: twin tenants A and B (plus the spare rows of rls-fixtures.seedSpares) are seeded through the superuser INSIDE one
// transaction; the very first probes of the scenario run BEFORE any set_config, so "context never set" (current_setting IS NULL) is observed, not assumed
// (who.ctx_is_null records the raw value). Each probe runs after `SET LOCAL ROLE app_tenant` (+ set_config(..., true)) behind a SAVEPOINT that is ALWAYS rolled
// back, and the transaction itself is ALWAYS rolled back: nothing is committed and no trigger/policy/grant is touched (replica mode is SET LOCAL).
// The oracle reports FACTS (count / rows / SQLSTATE + routine + constraint + class). It never decides whether a mutation was "detected".
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const api = path.resolve(here, '../../apps/api');
const postgres = createRequire(path.join(api, 'package.json'))('postgres');
const fx = await import(pathToFileURL(path.join(api, 'test/database/rls-fixtures.ts')).href);

const [outFile, ...tables] = process.argv.slice(2);
if (!outFile || tables.length === 0) throw new Error('usage: oracle.mjs <outFile> <table>...');
const adminUrl = process.env.ORACLE_ADMIN_URL ?? '';
const u = new URL(adminUrl);
if (!/^[0-9]{5}$/.test(process.env.RLSMUT_PORT ?? '') || u.port !== process.env.RLSMUT_PORT) throw new Error('oracle: the URL port must equal RLSMUT_PORT of this run');
if (u.hostname !== '127.0.0.1' || !(Number(u.port) >= 55461 && Number(u.port) <= 55499) || u.port === '55470') throw new Error('oracle: refuses any destination but 127.0.0.1:55461-55499');
if (!/^\/saas_inventory_test_rm_[a-z0-9_]+$/.test(u.pathname)) throw new Error('oracle: refuses any database that is not a harness database');
const open = () => postgres(adminUrl, { max: 1, onnotice: () => {} });

const ROLLBACK = Symbol('rollback');
const gid = () => crypto.randomUUID();
const PROBE_COLUMN = { role_permissions: 'granted_at', user_roles: 'assigned_at', user_location_assignments: 'assigned_at' };
const NULLABLE_TENANT = new Set(['audit_log', 'event_outbox']);

const INSERTS = {
  users: (t) => ({ id: gid(), tenant_id: t.tenantId, email: `ora-${gid()}@example.com`, password_hash: 'x', full_name: 'Oracle' }),
  customers: (t) => ({ id: gid(), tenant_id: t.tenantId, type: 'pasaporte', first_name: 'Oracle', last_name: `I ${gid()}` }),
  brands: (t) => ({ id: gid(), tenant_id: t.tenantId, name: `Oracle brand ${gid()}` }),
  audit_log: (t) => ({ id: gid(), tenant_id: t.tenantId, actor_type: 'system', action_code: 'rls.oracle' }),
  event_outbox: (t) => ({ id: gid(), tenant_id: t.tenantId, aggregate_type: 'rls.oracle', aggregate_id: gid(), event_type: `rls.oracle.${gid()}`, payload: {} }),
  auth_refresh_tokens: (t) => ({ id: gid(), tenant_id: t.tenantId, user_id: t.ids.user, token_hash: `oracle-${gid()}`, expires_at: new Date(Date.now() + 86_400_000).toISOString() }),
  // (user, roleSpare) is a free pair: the seeded pair (user, role) already exists and would collide on the primary key
  user_roles: (t) => ({ tenant_id: t.tenantId, user_id: t.ids.user, role_id: t.ids.roleSpare }),
};

async function extras(tx, S, stamp) {
  const T = S.tenantId;
  await fx.seedSpares(tx, S, stamp);
  await fx.insertRow(tx, 'brands', { id: gid(), tenant_id: T, name: `Oracle brand ${gid()}` });
  await fx.insertRow(tx, 'customers', { id: gid(), tenant_id: T, type: 'pasaporte', first_name: 'Oracle', last_name: `C ${gid()}` });
  await fx.insertRow(tx, 'auth_refresh_tokens', INSERTS.auth_refresh_tokens(S));
  await fx.insertRow(tx, 'event_outbox', INSERTS.event_outbox(S));
  S.ids.cartChildless = gid(); // a cart WITHOUT children: a foreign DELETE of it cannot be explained by a RESTRICT foreign key
  await fx.insertRow(tx, 'carts', { id: S.ids.cartChildless, tenant_id: T, location_id: S.ids.loc1, user_id: S.ids.user });
}

function classify(e) {
  const routine = e.routine ?? '';
  if (e.code === '42501' && routine === 'ExecWithCheckOptions') return 'rls_with_check';
  if (e.code === '42501' && /aclcheck/.test(routine)) return 'grant';
  if (e.code === '42501') return 'rls_or_grant_ambiguous';
  if (e.code === '23503') return 'fk';
  if (e.code === 'P0001') return 'trigger';
  if (e.code === '22P02') return 'invalid_cast';
  return 'other';
}

/** One scenario = one rolled-back transaction on a FRESH connection, twin tenants seeded through the superuser. */
async function scenario(fn) {
  const conn = open();
  const result = {};
  try {
    await conn.begin(async (tx) => {
      const [perm] = await tx`select code from permissions order by code limit 1`;
      const stamp = crypto.randomBytes(4).toString('hex');
      const A = await fx.seedTenant(tx, 'a', stamp, perm.code);
      const B = await fx.seedTenant(tx, 'b', stamp, perm.code);
      await extras(tx, A, `${stamp}a`);
      await extras(tx, B, `${stamp}b`);
      await fn(tx, A, B, result);
      throw ROLLBACK;
    });
  } catch (e) {
    if (e !== ROLLBACK) throw e;
  } finally {
    await conn.end();
  }
  return result;
}

/** Runs `work` as app_tenant with the given tenant context behind a savepoint that is ALWAYS rolled back. ctx: uuid | '' | undefined (set_config never called). */
async function probe(tx, ctx, { replica = false } = {}, work) {
  await tx.unsafe('savepoint pr');
  try {
    if (replica) await tx.unsafe('set local session_replication_role = replica');
    await tx.unsafe('set local role app_tenant');
    if (ctx !== undefined) await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [ctx]);
    const [who] = await tx.unsafe(`select current_user cu, session_user su, current_setting('session_replication_role') srr, current_setting('app.tenant_id', true) is null ctx_is_null, nullif(current_setting('app.tenant_id', true), '') ctx`);
    const whoOut = { current_user: who.cu, session_user: who.su, replication_role: who.srr, ctx_is_null: who.ctx_is_null, ctx_set: who.ctx !== null };
    try {
      const r = await work();
      return { kind: 'ok', ...r, who: whoOut };
    } catch (e) {
      return { kind: 'error', code: e.code ?? null, routine: e.routine ?? null, constraint: e.constraint_name ?? null, cls: classify(e), who: whoOut };
    }
  } finally {
    await tx.unsafe('rollback to savepoint pr');
    await tx.unsafe('release savepoint pr');
  }
}

const count = async (tx, q, p) => {
  const r = await tx.unsafe(q, p);
  const value = r.length === 1 && r[0] && 'n' in r[0] ? r[0].n : r.count; // select count(*) -> the value; DML -> affected rows; 'for update' -> locked rows
  return { count: value, rows: r.length };
};

/** Runs a DELETE as the SUPERUSER behind a savepoint that is rolled back: proves whether the rows can be deleted at all (no dependents, no trigger). */
async function leafCheck(tx, q, p) {
  await tx.unsafe('savepoint lc');
  try {
    const r = await tx.unsafe(q, p);
    return { ok: true, count: r.count };
  } catch (e) {
    return { ok: false, code: e.code ?? null, cls: classify(e) };
  } finally {
    await tx.unsafe('rollback to savepoint lc');
    await tx.unsafe('release savepoint lc');
  }
}

async function oracleFor(table) {
  const out = {};
  const col = PROBE_COLUMN[table] ?? 'id';
  const meta = {};
  const meta0 = open();
  try {
    const [priv] = await meta0.unsafe(
      `select has_table_privilege('app_tenant', $1, 'SELECT') s, has_table_privilege('app_tenant', $1, 'INSERT') i, has_table_privilege('app_tenant', $1, 'UPDATE') u, has_table_privilege('app_tenant', $1, 'DELETE') d`,
      [table],
    );
    meta.privileges = { select: priv.s, insert: priv.i, update: priv.u, delete: priv.d };
    meta.triggers = (await meta0.unsafe(`select t.tgname, t.tgenabled, t.tgtype from pg_trigger t where t.tgrelid = $1::regclass and not t.tgisinternal order by t.tgname`, [table])).map((r) => ({ name: r.tgname, enabled: r.tgenabled, type: r.tgtype }));
    meta.rls = (await meta0.unsafe(`select relrowsecurity rls, relforcerowsecurity forced from pg_class where oid = $1::regclass`, [table]))[0];
  } finally {
    await meta0.end();
  }
  out.meta = meta;

  Object.assign(out, await scenario(async (tx, A, B, res) => {
    const a = A.tenantId;
    const b = B.tenantId;
    const build = INSERTS[table];
    const ins = async (row, ret) => {
      const cols = Object.keys(row);
      const vals = cols.map((c) => (typeof row[c] === 'object' && row[c] !== null ? JSON.stringify(row[c]) : row[c]));
      const ph = cols.map((c, i) => (typeof row[c] === 'object' && row[c] !== null ? `$${String(i + 1)}::jsonb` : `$${String(i + 1)}`));
      return count(tx, `insert into ${table} (${cols.join(', ')}) values (${ph.join(', ')})${ret ? ' returning 1' : ''}`, vals);
    };

    // 0. global (tenant_id NULL) row, only where the column is nullable: lets M5 (`OR tenant_id IS NULL`) be observed. Seeded through the superuser BEFORE the
    // "never set" probes (a superuser INSERT does not call set_config), so those probes can also see it
    if (NULLABLE_TENANT.has(table)) await fx.insertRow(tx, table, build({ tenantId: null, ids: A.ids }));

    // 1. "context never set": FIRST probes of the scenario, before any set_config on this fresh connection (who.ctx_is_null proves it)
    res.select_noctx_never = await probe(tx, undefined, {}, () => count(tx, `select count(*)::int n from ${table}`, []));
    res.update_noctx_never = await probe(tx, undefined, {}, () => count(tx, `update ${table} set ${col} = ${col}`, []));
    if (build !== undefined) res.insert_noctx_never = await probe(tx, undefined, {}, () => ins(build(A), false));

    const ctl = async (t, where, p) => (await tx.unsafe(`select count(*)::int n from ${t} where ${where}`, p))[0].n;
    res.controls = {
      b_rows_via_superuser: await ctl(table, 'tenant_id = $1', [b]),
      a_rows_via_superuser: await ctl(table, 'tenant_id = $1', [a]),
      ...(NULLABLE_TENANT.has(table) ? { global_rows_via_superuser: await ctl(table, 'tenant_id is null', []) } : {}),
    };
    const deleteById = table === 'carts';
    const delSel = deleteById ? (id) => [`delete from carts where id = $1`, [id]] : (t) => [`delete from ${table} where tenant_id = $1`, [t]];
    if (meta.privileges.delete) {
      // proves, as superuser, that the rows exist and CAN be deleted (no RESTRICT dependent, no trigger): only then is a 0-row foreign DELETE attributable to RLS
      res.controls.delete_leaf_check_b = await leafCheck(tx, ...delSel(deleteById ? B.ids.cartChildless : b));
      res.controls.delete_leaf_check_a = await leafCheck(tx, ...delSel(deleteById ? A.ids.cartChildless : a));
    }

    // 3. reads
    res.select_foreign = await probe(tx, a, {}, () => count(tx, `select count(*)::int n from ${table} where tenant_id = $1`, [b]));
    res.select_own = await probe(tx, a, {}, () => count(tx, `select count(*)::int n from ${table} where tenant_id = $1`, [a]));
    res.select_noctx_after_reset = await probe(tx, undefined, {}, () => count(tx, `select count(*)::int n from ${table}`, []));
    res.select_noctx_empty = await probe(tx, '', {}, () => count(tx, `select count(*)::int n from ${table}`, []));
    res.lock_foreign = await probe(tx, a, {}, () => count(tx, `select 1 from ${table} where tenant_id = $1 for update`, [b]));
    if (NULLABLE_TENANT.has(table)) res.select_global = await probe(tx, a, {}, () => count(tx, `select count(*)::int n from ${table} where tenant_id is null`, []));

    // 4. updates (column read in WHERE; with and without RETURNING)
    res.update_foreign = await probe(tx, a, {}, () => count(tx, `update ${table} set ${col} = ${col} where tenant_id = $1`, [b]));
    res.update_foreign_returning = await probe(tx, a, {}, () => count(tx, `update ${table} set ${col} = ${col} where tenant_id = $1 returning 1`, [b]));
    res.update_own = await probe(tx, a, {}, () => count(tx, `update ${table} set ${col} = ${col} where tenant_id = $1`, [a]));
    res.update_noctx_after_reset = await probe(tx, undefined, {}, () => count(tx, `update ${table} set ${col} = ${col}`, []));
    if (NULLABLE_TENANT.has(table)) res.update_global = await probe(tx, a, {}, () => count(tx, `update ${table} set ${col} = ${col} where tenant_id is null`, []));

    // 5. tenant move, trigger prevent_tenant_id_change silenced (replica) so that only RLS can stop it. A->B and B->A, with/without a column read
    res.move_own_to_foreign_where = await probe(tx, a, { replica: true }, () => count(tx, `update ${table} set tenant_id = $1 where tenant_id = $2`, [b, a]));
    res.move_all_nowhere = await probe(tx, a, { replica: true }, () => count(tx, `update ${table} set tenant_id = $1`, [b]));
    res.steal_foreign_to_own_where = await probe(tx, a, { replica: true }, () => count(tx, `update ${table} set tenant_id = $1 where tenant_id = $2`, [a, b]));
    res.steal_all_nowhere = await probe(tx, a, { replica: true }, () => count(tx, `update ${table} set tenant_id = $1`, [a]));
    // same B->A steal in ORIGIN mode: shows what the trigger alone would do (P0001) — contrast, not RLS evidence
    res.steal_foreign_to_own_origin = await probe(tx, a, {}, () => count(tx, `update ${table} set tenant_id = $1 where tenant_id = $2`, [a, b]));

    // 6. deletes (only where app_tenant holds DELETE; GRANT-only tables are reported as skipped, never as RLS evidence)
    if (meta.privileges.delete) {
      res.delete_foreign = await probe(tx, a, {}, () => count(tx, ...delSel(deleteById ? B.ids.cartChildless : b)));
      res.delete_own = await probe(tx, a, {}, () => count(tx, ...delSel(deleteById ? A.ids.cartChildless : a)));
      if (NULLABLE_TENANT.has(table)) res.delete_global = await probe(tx, a, {}, () => count(tx, `delete from ${table} where tenant_id is null`, []));
    } else {
      res.delete_foreign = { kind: 'skipped', reason: 'app_tenant has no DELETE privilege: GRANT-only, not RLS evidence' };
    }

    // 7. inserts
    if (build !== undefined) {
      res.insert_foreign_plain = await probe(tx, a, {}, () => ins(build(B), false));
      res.insert_foreign_returning = await probe(tx, a, {}, () => ins(build(B), true));
      res.insert_own = await probe(tx, a, {}, () => ins(build(A), false));
      res.insert_noctx_after_reset = await probe(tx, undefined, {}, () => ins(build(A), false));
      if (NULLABLE_TENANT.has(table)) {
        res.insert_null_tenant_plain = await probe(tx, a, {}, () => ins(build({ tenantId: null, ids: A.ids }), false));
        res.insert_null_tenant_returning = await probe(tx, a, {}, () => ins(build({ tenantId: null, ids: A.ids }), true));
      }
    }
  }));
  return out;
}

const results = { generated_utc: new Date().toISOString(), tables: {}, errors: {} };
for (const t of tables) {
  if (!/^[a-z_]+$/.test(t)) throw new Error(`unsafe table ${t}`);
  try {
    results.tables[t] = await oracleFor(t);
  } catch (e) {
    results.errors[t] = String(e.code ?? '') + ' ' + String(e.message ?? e).slice(0, 300); // a failing table never hides the others
  }
}
fs.writeFileSync(outFile, JSON.stringify(results, null, 2));
process.exitCode = Object.keys(results.errors).length === 0 ? 0 : 1;
