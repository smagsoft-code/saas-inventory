// Mutation catalogue of the RLS mutation harness (B6-C4): M1-M8 only (M9/M10 are out of scope by the owner's decision D4).
// Every mutation is a MINIMAL DDL on the live catalog of a disposable clone, never a migration; every restore is built from the ORIGINAL text read
// from pg_policies right before the mutation. X = the original expression of the policy (identical USING / WITH CHECK in all 45 app_tenant policies).
const pol = (t) => `${t}_tenant_isolation`;
const NOCTX = `NULLIF(current_setting('app.tenant_id', true), '') IS NULL`;
const restoreAlter = (t, o) => `ALTER POLICY ${pol(t)} ON ${t} USING (${o.qual}) WITH CHECK (${o.with_check})`;
const both = (t, e) => `ALTER POLICY ${pol(t)} ON ${t} USING (${e}) WITH CHECK (${e})`;

const TYPES = {
  M1: (t, o) => ({ sql: `ALTER POLICY ${pol(t)} ON ${t} USING (true)`, restore: restoreAlter(t, o) }),
  M2: (t, o) => ({ sql: `ALTER POLICY ${pol(t)} ON ${t} WITH CHECK (true)`, restore: restoreAlter(t, o) }),
  M3: (t, o) => ({ sql: both(t, `${o.qual} OR ${NOCTX}`), restore: restoreAlter(t, o) }),
  M4: (t, o) => {
    if (!o.qual.includes('tenant_id = ')) throw new Error('M4: unexpected policy text');
    return { sql: both(t, o.qual.replace('tenant_id = ', 'tenant_id <> ')), restore: restoreAlter(t, o) };
  },
  M5: (t, o) => ({ sql: both(t, `${o.qual} OR tenant_id IS NULL`), restore: restoreAlter(t, o) }),
  M6a: (t) => ({ sql: `CREATE POLICY rlsmut_extra ON ${t} AS PERMISSIVE FOR ALL TO app_tenant USING (true) WITH CHECK (true)`, restore: `DROP POLICY rlsmut_extra ON ${t}` }),
  M6b: (t) => ({ sql: `CREATE POLICY rlsmut_extra ON ${t} AS PERMISSIVE FOR ALL TO PUBLIC USING (true) WITH CHECK (true)`, restore: `DROP POLICY rlsmut_extra ON ${t}` }),
  M7: (t) => ({ sql: `ALTER TABLE ${t} DISABLE ROW LEVEL SECURITY`, restore: `ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY` }),
  M8: (t, o) => ({ sql: both(t, `(tenant_id = (current_setting('app.tenant_id'::text, true))::uuid)`), restore: restoreAlter(t, o) }),
};

const PLAN = {
  M1: ['users', 'auth_refresh_tokens', 'user_roles', 'roles', 'customers', 'carts', 'orders', 'import_jobs', 'product_variants', 'brands'],
  M2: ['users', 'customers', 'audit_log', 'brands', 'auth_refresh_tokens', 'user_roles'],
  M3: ['users', 'user_roles', 'customers', 'brands'],
  M4: ['users', 'customers', 'brands'],
  M5: ['audit_log', 'event_outbox'],
  M6a: ['users', 'customers', 'user_roles'],
  M6b: ['users', 'customers'],
  M7: ['users', 'customers', 'brands'],
  M8: ['users', 'brands'],
};

export const INSTANCES = Object.entries(PLAN).flatMap(([type, tables]) =>
  tables.map((table) => ({ id: `${type}_${table}`, type, table, mutate: (original) => TYPES[type](table, original) })),
);

// every table that gets an oracle baseline (one per class of the B6-C4 risk matrix)
export const ORACLE_TABLES = ['users', 'auth_refresh_tokens', 'user_roles', 'role_permissions', 'roles', 'customers', 'orders', 'carts', 'audit_log', 'event_outbox', 'import_jobs', 'product_variants', 'brands'];

// Written BEFORE the campaign runs (B6-C4 design review, derived from reading the code — NOT results). The report compares them with what happened.
export const PREDICTIONS = {
  note: 'Predictions derived from reading the suites before any mutation was run. They are hypotheses; results are in results.json.',
  M1: 'USING(true), WITH CHECK intact: oracle shows foreign SELECT/FOR UPDATE/no-context visible and a foreign UPDATE refused by WITH CHECK (42501 ExecWithCheckOptions), NOT an effective foreign write. Suites: rls-sweep READ/no-context assertions and multi-tenancy-rls SELECT fail (dynamic, assertion); foreign UPDATE tests fail by exception (42501); DELETE foreign by assertion on leaf tables.',
  M2: 'WITH CHECK(true), USING intact: plain foreign INSERT is accepted (oracle insert_foreign_plain), INSERT ... RETURNING and UPDATE with a column read stay refused (masked by the SELECT-side USING); move without column read (move_all_nowhere) is a hypothesis. Suites: rls-insert-check NEGATIVE foreign/no-context fail by assertion; rls-sweep/own-row do not detect.',
  M3: 'Fail-open without context: oracle shows no-context SELECT/UPDATE return rows/counts. Suites: rls-sweep no-context, rls-own-row-direct no-context UPDATE/DELETE, multi-tenancy-rls fail-closed, rls-insert-check no-context fail by assertion.',
  M4: 'Inverted comparison: A sees only foreign rows. Suites: positive controls and READ/UPDATE/DELETE fail broadly by assertion; no-context stays closed.',
  M5: 'OR tenant_id IS NULL on a nullable-tenant table: global rows visible. rls-insert-check NEGATIVE NULL expected to fail; rls-sweep expected NOT to detect it (no global row seeded).',
  M6a: 'Extra permissive policy for app_tenant: everything open. Dynamic suites fail by assertion; the baseline suites have no policy-count test (rls-ownership-catalog checks ownership only).',
  M6b: 'Same as M6a through PUBLIC.',
  M7: 'RLS disabled: everything open. multi-tenancy-rls CI gate (relrowsecurity) fails; dynamic suites fail by assertion.',
  iteration2: 'Hypotheses written BEFORE iteration 2 ran: (a) M1 on a table with DELETE lets steal_foreign_to_own_where succeed in replica mode (USING true + WITH CHECK own tenant) while origin mode stays refused by the trigger (P0001); (b) M5 shows select_global/insert_null_tenant_* changing on audit_log/event_outbox; (c) select_noctx_never has who.ctx_is_null=true on a fresh connection while select_noctx_after_reset has ctx_is_null=false; (d) M2 on auth_refresh_tokens/user_roles accepts a plain foreign INSERT; (e) rls-update-check / rls-select-delete-check detect M2 move shapes that the five baseline suites do not (not known: hypothesis).',
  M8: 'NULLIF removed: with context set to empty string the cast raises 22P02 (availability regression, not a leak); detected only where the suite sets an empty context (rls-own-row-direct).',
};
