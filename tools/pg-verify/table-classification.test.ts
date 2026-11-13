import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  checkRls,
  inventoryProblems,
  isPlatformTable,
  PLATFORM_TABLE_NAMES,
  PLATFORM_TABLES,
  splitCatalog,
  type CatalogRow,
} from './table-classification';

/** Pure logic of the RLS expectations (FASE 19, block 5.3 / F19-B5-03). The catalog rows here are synthetic; the real catalog is read by verify-real-postgres.ts. */
const row = (relname: string, rls: boolean, force: boolean, policies: number): CatalogRow => ({ relname, relrowsecurity: rls, relforcerowsecurity: force, policy_count: policies });
const NO_RLS = (name: string): CatalogRow => row(name, false, false, 0);
const FULL_RLS = (name: string): CatalogRow => row(name, true, true, 1);

describe('the declaration of the platform-scoped / technical tables', () => {
  it('declares exactly ten tables, each with a class, "no RLS" and written evidence', () => {
    assert.equal(PLATFORM_TABLE_NAMES.length, 10);
    for (const name of PLATFORM_TABLE_NAMES) {
      assert.ok(isPlatformTable(name));
      const declaration = PLATFORM_TABLES[name];
      assert.equal(declaration.rls, 'absent', name);
      assert.ok(declaration.evidence.length > 30, `${name}: the evidence must say where the decision is recorded`);
    }
    assert.deepEqual([...PLATFORM_TABLE_NAMES], [...PLATFORM_TABLE_NAMES].sort());
  });

  it('the three tables that had no dynamic coverage are declared, with the class their architecture gives them', () => {
    assert.equal(PLATFORM_TABLES.tenant_admin_invitations.kind, 'platform-scoped');
    assert.equal(PLATFORM_TABLES.platform_support_sessions.kind, 'platform-scoped');
    assert.equal(PLATFORM_TABLES.qa_readonly_tenant_config.kind, 'privileged-configuration');
    assert.match(PLATFORM_TABLES.qa_readonly_tenant_config.evidence, /ADR-0042/);
    assert.match(PLATFORM_TABLES.tenant_admin_invitations.evidence, /ADR-0036/);
    assert.match(PLATFORM_TABLES.platform_support_sessions.evidence, /ADR-0036/);
  });

  it('a tenant-owned table is not a platform table', () => {
    for (const name of ['users', 'orders', 'audit_log', 'event_outbox', 'auth_refresh_tokens']) assert.equal(isPlatformTable(name), false, name);
  });
});

describe('checkRls — the state each class requires', () => {
  const THREE = ['tenant_admin_invitations', 'platform_support_sessions', 'qa_readonly_tenant_config'] as const;

  for (const name of THREE) {
    it(`${name}: a table without RLS, FORCE or policy is as expected`, () => {
      assert.deepEqual(checkRls(NO_RLS(name), 'absent'), []);
    });
    it(`${name}: RLS enabled by accident is a violation`, () => {
      assert.deepEqual(checkRls(row(name, true, false, 0), 'absent'), ['rls-on']);
    });
    it(`${name}: FORCE enabled by accident is a violation`, () => {
      assert.deepEqual(checkRls(row(name, false, true, 0), 'absent'), ['force-on']);
    });
    it(`${name}: an unfinished policy (present but inert) is a violation`, () => {
      assert.deepEqual(checkRls(row(name, false, false, 2), 'absent'), ['has-policies']);
    });
    it(`${name}: everything at once is reported, not just the first deviation`, () => {
      assert.deepEqual(checkRls(FULL_RLS(name), 'absent'), ['rls-on', 'force-on', 'has-policies']);
    });
    it(`${name}: a table that is not in the catalog is a violation (a declared table cannot disappear unnoticed)`, () => {
      assert.deepEqual(checkRls(undefined, 'absent'), ['missing']);
    });
  }

  it('tenant-owned: ENABLE + FORCE + at least one policy is as expected', () => {
    assert.deepEqual(checkRls(FULL_RLS('orders'), 'enforced'), []);
    assert.deepEqual(checkRls(row('orders', true, true, 7), 'enforced'), []);
  });

  it('tenant-owned: RLS disabled by accident is a violation (and so are FORCE and the policy, each on its own)', () => {
    assert.deepEqual(checkRls(row('orders', false, true, 1), 'enforced'), ['rls-off']);
    assert.deepEqual(checkRls(row('orders', true, false, 1), 'enforced'), ['force-off']);
    assert.deepEqual(checkRls(row('orders', true, true, 0), 'enforced'), ['no-policy']);
    assert.deepEqual(checkRls(NO_RLS('orders'), 'enforced'), ['rls-off', 'force-off', 'no-policy']);
    assert.deepEqual(checkRls(undefined, 'enforced'), ['missing']);
  });

  it('the two directions are opposite: what is correct for one class is wrong for the other', () => {
    assert.notDeepEqual(checkRls(FULL_RLS('x'), 'absent'), []);
    assert.notDeepEqual(checkRls(NO_RLS('x'), 'enforced'), []);
  });
});

describe('splitCatalog / inventoryProblems — classification of what exists', () => {
  const tenant = ['users', 'orders', 'products'];
  const catalog = [...tenant.map(FULL_RLS), ...PLATFORM_TABLE_NAMES.map(NO_RLS)];

  it('splits the catalog into the declared platform tables and the rest (the tenant-owned set)', () => {
    const { platform, tenantOwned, missingPlatform } = splitCatalog(catalog);
    assert.equal(platform.length, 10);
    assert.deepEqual(tenantOwned.map((r) => r.relname), tenant);
    assert.deepEqual(missingPlatform, []);
  });

  it('reports a declared platform table the catalog does not have', () => {
    const { missingPlatform } = splitCatalog(catalog.filter((r) => r.relname !== 'qa_readonly_tenant_config'));
    assert.deepEqual(missingPlatform, ['qa_readonly_tenant_config']);
  });

  it('a NEW table that nobody classified is detected', () => {
    const problems = inventoryProblems([...tenant, ...PLATFORM_TABLE_NAMES, 'brand_new_table'], tenant);
    assert.deepEqual(problems.unclassified, ['brand_new_table']);
    assert.deepEqual(problems.doubleClassified, []);
    assert.deepEqual(problems.declaredButAbsent, []);
  });

  it('a table claimed by both classes, and a declared table that does not exist, are detected', () => {
    const problems = inventoryProblems([...tenant, ...PLATFORM_TABLE_NAMES], [...tenant, 'tenants', 'ghost_table']);
    assert.deepEqual(problems.doubleClassified, ['tenants']);
    assert.deepEqual(problems.declaredButAbsent, ['ghost_table']);
  });

  it('with a consistent inventory there is nothing to report', () => {
    assert.deepEqual(inventoryProblems([...tenant, ...PLATFORM_TABLE_NAMES], tenant), { unclassified: [], doubleClassified: [], declaredButAbsent: [] });
  });
});
