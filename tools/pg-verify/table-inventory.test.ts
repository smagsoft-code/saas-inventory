import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { inventoryProblems, PLATFORM_TABLE_NAMES, PLATFORM_TABLES } from './table-classification';

/**
 * STATIC consistency of the table inventories (FASE 19, block 4). It reads source files only — no database, no `.env`, no import of drizzle-orm (this package deliberately has
 * none) — and ties together the four places that each describe "which tables exist and how they are classified", so that adding a table to one and forgetting another fails a
 * unit test and not, much later, a full PostgreSQL run:
 *
 *   1. `expectedTables` in apps/api/test/database/migrations.integration.test.ts — every PHYSICAL table of `public` (hand-listed);
 *   2. `TENANT_TABLES_CHILDREN_FIRST` in apps/api/src/database/tenant-tables.ts — the TENANT-OWNED tables (RLS + FORCE + policy), resolved to table names through the
 *      `pgTable('name', …)` declarations of apps/api/src/database/schema/*.ts (the same names `getTableName` returns at run time);
 *   3. tools/pg-verify/table-classification.ts — the DECLARATION of the 10 PLATFORM-SCOPED / technical tables (no RLS), each with its evidence, and the two numbers in
 *      verify-real-postgres.ts (which has no list of its own any more: it reads the declaration);
 *   4. the classification table in docs/architecture/database.md;
 *   5. the `CREATE TABLE` statements of database/migrations/*.sql — the ground truth that a migration adds a table, which is what makes the lists above go stale when nobody edits
 *      them (this is how `qa_readonly_tenant_config`, migration 0052, went unnoticed: all the lists agreed with each other and all of them had forgotten the new table).
 *
 * Classification is by explicit list, not by a `tenant_id` column (tenant_memberships & co. carry one only as a foreign key). The parsing is deliberately strict: a source that
 * stops matching the expected shape makes a test FAIL with a message, it is never skipped. It proves the lists agree with each other, not that PostgreSQL holds those tables.
 *
 * It lives here and not under apps/api/src because a file written there makes `nest start --watch` rebuild and restart a running development API.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (relative: string): string => readFileSync(path.join(ROOT, relative), 'utf8');

const withoutLineComments = (text: string): string => text.replace(/^\s*\/\/.*$/gm, '');
const quotedNames = (text: string): string[] => [...text.matchAll(/'([a-z][a-z0-9_]*)'/g)].map((m) => m[1] ?? '');
const sorted = (names: Iterable<string>): string[] => [...names].sort();
const duplicates = (names: readonly string[]): string[] => names.filter((name, index) => names.indexOf(name) !== index);

function physicalTables(): string[] {
  const source = withoutLineComments(read('apps/api/test/database/migrations.integration.test.ts'));
  const start = source.indexOf('const expectedTables = [');
  assert.ok(start > -1, 'expectedTables was not found in migrations.integration.test.ts');
  const end = source.indexOf('];', start);
  assert.ok(end > start, 'the end of expectedTables was not found');
  return quotedNames(source.slice(start, end));
}

const verifierSource = (): string => read('tools/pg-verify/verify-real-postgres.ts');

/** The declared platform-scoped / technical tables (table-classification.ts). */
function platformScopedTables(): string[] {
  return [...PLATFORM_TABLE_NAMES];
}

/**
 * The tables the migrations create, net of the ones they drop. Statements inside dynamic SQL (DO blocks, EXECUTE) are invisible to this parser; a rename is not supported and
 * fails the test, so the day one appears the parser has to be taught about it instead of silently miscounting.
 */
function migrationTables(): string[] {
  const dir = path.join(ROOT, 'database', 'migrations');
  const files = readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
  assert.ok(files.length > 50, `only ${String(files.length)} migration files found`);
  const created: string[] = [];
  const dropped = new Set<string>();
  for (const file of files) {
    const sql = readFileSync(path.join(dir, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/--.*$/gm, '');
    assert.ok(!/alter\s+table\s+(?:only\s+)?(?:"?public"?\.)?"?[a-z0-9_]+"?\s+rename\s+to/i.test(sql), `${file}: a table rename is not supported by this parser`);
    for (const m of sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?public"?\.)?"?([a-z0-9_]+)"?/gi)) created.push((m[1] ?? '').toLowerCase());
    for (const m of sql.matchAll(/drop\s+table\s+(?:if\s+exists\s+)?(?:"?public"?\.)?"?([a-z0-9_]+)"?/gi)) dropped.add((m[1] ?? '').toLowerCase());
  }
  return created.filter((name) => !dropped.has(name));
}

/** Tables that some migration gives a policy or an ENABLE / FORCE / DISABLE ROW LEVEL SECURITY statement. Dynamic SQL is invisible to this parser (see migrationTables). */
function rlsStatementTables(): { policies: Set<string>; rls: Set<string> } {
  const dir = path.join(ROOT, 'database', 'migrations');
  const policies = new Set<string>();
  const rls = new Set<string>();
  for (const file of readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort()) {
    const sql = readFileSync(path.join(dir, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/--.*$/gm, '');
    for (const m of sql.matchAll(/create\s+policy\s+"?\w+"?\s+on\s+(?:"?public"?\.)?"?(\w+)"?/gi)) policies.add((m[1] ?? '').toLowerCase());
    for (const m of sql.matchAll(/alter\s+table\s+(?:only\s+)?(?:"?public"?\.)?"?(\w+)"?\s+(?:enable|force|disable|no\s+force)\s+row\s+level\s+security/gi)) rls.add((m[1] ?? '').toLowerCase());
  }
  return { policies, rls };
}

/** schema identifier -> table name, from `export const camelName = pgTable('table_name', …` in every schema file. */
function schemaTableNames(): Map<string, string> {
  const dir = path.join(ROOT, 'apps', 'api', 'src', 'database', 'schema');
  const map = new Map<string, string>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.startsWith('_') && f !== 'index.ts')) {
    const source = readFileSync(path.join(dir, file), 'utf8');
    for (const match of source.matchAll(/export const (\w+) = pgTable\(\s*'([a-z][a-z0-9_]*)'/g)) map.set(match[1] ?? '', match[2] ?? '');
  }
  assert.ok(map.size > 40, `only ${String(map.size)} pgTable declarations were found in the schema files`);
  return map;
}

function tenantOwnedTables(): string[] {
  const source = read('apps/api/src/database/tenant-tables.ts');
  const start = source.indexOf('TENANT_TABLES_CHILDREN_FIRST = [');
  assert.ok(start > -1, 'TENANT_TABLES_CHILDREN_FIRST was not found');
  const end = source.indexOf('] as const', start);
  assert.ok(end > start, 'the end of TENANT_TABLES_CHILDREN_FIRST was not found');
  const map = schemaTableNames();
  const identifiers = [...source.slice(start, end).matchAll(/schema\.(\w+)/g)].map((m) => m[1] ?? '');
  const unresolved = identifiers.filter((id) => !map.has(id));
  assert.deepEqual(unresolved, [], `schema identifiers that no pgTable declaration defines: ${unresolved.join(', ')}`);
  return identifiers.map((id) => map.get(id) ?? '');
}

interface DocRow {
  readonly name: string;
  readonly scope: string;
  readonly rls: string;
}

function documentedRows(): DocRow[] {
  const doc = read('docs/architecture/database.md');
  const start = doc.indexOf('## Data classification: platform-scoped vs. tenant-scoped');
  assert.ok(start > -1, 'the data classification section was not found in database.md');
  const end = doc.indexOf('### Counting conventions', start);
  assert.ok(end > start, 'the "Counting conventions" subsection is missing from database.md');
  const rows: DocRow[] = [];
  for (const line of doc.slice(start, end).split(/\r?\n/)) {
    const match = /^\| `([a-z][a-z0-9_]*)` \|/.exec(line);
    if (match === null) continue;
    const cells = line.split('|').map((cell) => cell.trim());
    rows.push({ name: match[1] ?? '', scope: cells[2] ?? '', rls: cells[5] ?? '' });
  }
  return rows;
}

describe('table inventories agree (static)', () => {
  const physical = physicalTables();
  const tenantOwned = tenantOwnedTables();
  const platformScoped = platformScopedTables();

  it('each list is well formed: parsed, non-empty, without duplicates', () => {
    assert.ok(physical.length > 50, `only ${String(physical.length)} physical tables parsed`);
    assert.ok(tenantOwned.length > 40, `only ${String(tenantOwned.length)} tenant-owned tables parsed`);
    assert.ok(platformScoped.length > 5, `only ${String(platformScoped.length)} platform-scoped tables parsed`);
    assert.deepEqual(duplicates(physical), [], 'duplicates in expectedTables');
    assert.deepEqual(duplicates(tenantOwned), [], 'duplicates in TENANT_TABLES_CHILDREN_FIRST');
    assert.deepEqual(duplicates(platformScoped), [], 'duplicates in the verify exclusion list');
  });

  it('the physical list is exactly the set of tables the migrations create: a migration that adds a table nobody listed fails HERE', () => {
    const fromMigrations = migrationTables();
    assert.deepEqual(duplicates(fromMigrations), [], 'a table is created twice by the migrations');
    assert.deepEqual(sorted(physical.filter((name) => !fromMigrations.includes(name))), [], 'listed in expectedTables but created by no migration');
    assert.deepEqual(sorted(fromMigrations.filter((name) => !physical.includes(name))), [], 'created by a migration but missing from expectedTables (and therefore from every inventory)');
  });

  it('physical = tenant-owned + platform-scoped, with no table in both: a table missing from either list is caught here', () => {
    const tenantSet = new Set(tenantOwned);
    assert.deepEqual(platformScoped.filter((name) => tenantSet.has(name)), [], 'classified as BOTH tenant-owned and platform-scoped');
    assert.deepEqual(sorted([...tenantOwned, ...platformScoped]), sorted(physical), 'tenant-owned + platform-scoped must equal the physical tables');
    assert.equal(tenantOwned.length + platformScoped.length, physical.length);
  });

  it('the numbers hard-coded in verify-real-postgres.ts (and in their labels) are the sizes of those lists', () => {
    const source = verifierSource();
    const tables = /check\('(\d+) tables exist', tables\.length === (\d+)/.exec(source);
    const tenant = /check\('(\d+) tenant-owned tables were found to check', tenantOwned\.length === (\d+)/.exec(source);
    assert.ok(tables !== null, 'the physical-table check was not found in verify-real-postgres.ts');
    assert.ok(tenant !== null, 'the tenant-owned-table check was not found in verify-real-postgres.ts');
    assert.equal(Number(tables[1]), physical.length);
    assert.equal(Number(tables[2]), physical.length);
    assert.equal(Number(tenant[1]), tenantOwned.length);
    assert.equal(Number(tenant[2]), tenantOwned.length);
  });

  it('database.md documents exactly the physical tables, once each, and its RLS column agrees with the classification', () => {
    const rows = documentedRows();
    assert.deepEqual(duplicates(rows.map((r) => r.name)), [], 'a table is documented twice');
    assert.deepEqual(sorted(rows.map((r) => r.name)), sorted(physical), 'the documented tables must equal the physical tables');
    const tenantSet = new Set(tenantOwned);
    for (const row of rows) {
      if (tenantSet.has(row.name)) assert.ok(row.rls.toLowerCase().startsWith('yes'), `${row.name} is tenant-owned but database.md says RLS: ${row.rls}`);
      else assert.ok(row.rls.toLowerCase().startsWith('no'), `${row.name} is platform-scoped but database.md says RLS: ${row.rls}`);
    }
  });

  it('qa_readonly_tenant_config (0052, ADR-0042) is a physical, platform-scoped, documented table and is NOT tenant-owned', () => {
    assert.ok(physical.includes('qa_readonly_tenant_config'));
    assert.ok(platformScoped.includes('qa_readonly_tenant_config'));
    assert.ok(!tenantOwned.includes('qa_readonly_tenant_config'));
    const row = documentedRows().find((r) => r.name === 'qa_readonly_tenant_config');
    assert.ok(row !== undefined, 'qa_readonly_tenant_config is not documented in database.md');
    assert.match(row.scope, /^Platform/);
    assert.match(row.scope, /no grants/i);
    assert.match(row.rls, /^no/i);
  });

  it('the tables that database.md had lost (auth_refresh_tokens, order_payments, tenant_logos) are documented as tenant-owned', () => {
    const documented = new Map(documentedRows().map((r) => [r.name, r]));
    for (const name of ['auth_refresh_tokens', 'order_payments', 'tenant_logos']) {
      assert.ok(documented.has(name), `${name} is missing from database.md`);
      assert.equal(documented.get(name)?.scope, 'Tenant');
      assert.ok(tenantOwned.includes(name), `${name} is not in TENANT_TABLES_CHILDREN_FIRST`);
    }
  });

  it('the inventory is PINNED: 55 physical = 45 tenant-owned + 10 platform-scoped / technical — changing a list cannot change the totals silently', () => {
    assert.equal(physical.length, 55);
    assert.equal(tenantOwned.length, 45);
    assert.equal(platformScoped.length, 10);
    assert.equal(platformScoped.length, Object.keys(PLATFORM_TABLES).length);
  });

  it('a NEW table must be classified: every physical table is tenant-owned or declared platform-scoped, none is both, none is declared without existing', () => {
    assert.deepEqual(inventoryProblems(physical, tenantOwned), { unclassified: [], doubleClassified: [], declaredButAbsent: [] });
    // and the check itself works: an unclassified table would be named
    assert.deepEqual(inventoryProblems([...physical, 'brand_new_table'], tenantOwned).unclassified, ['brand_new_table']);
  });

  it('the migrations give policies and RLS statements to EXACTLY the tenant-owned tables, and to none of the platform-scoped ones', () => {
    const { policies, rls } = rlsStatementTables();
    assert.deepEqual(sorted(policies), sorted(tenantOwned), 'tables with a CREATE POLICY must be exactly the tenant-owned tables');
    assert.deepEqual(sorted(rls), sorted(tenantOwned), 'tables with an ENABLE/FORCE ROW LEVEL SECURITY statement must be exactly the tenant-owned tables');
    for (const name of platformScoped) {
      assert.equal(policies.has(name) || rls.has(name), false, `${name} is declared without RLS but a migration gives it a policy or an RLS statement`);
    }
  });

  it('every declared platform table says where its decision is recorded, and the three that lacked dynamic coverage are among them', () => {
    for (const name of platformScoped) assert.ok(PLATFORM_TABLES[name as keyof typeof PLATFORM_TABLES].evidence.length > 30, `${name} has no written evidence`);
    for (const name of ['tenant_admin_invitations', 'platform_support_sessions', 'qa_readonly_tenant_config']) assert.ok(platformScoped.includes(name), name);
  });

  it('the verifier has no list of its own: it reads the declaration, checks every declared table one by one, and keeps the 45 / 10 totals', () => {
    const source = verifierSource();
    assert.ok(!/relname not in \(/.test(source), 'verify-real-postgres.ts still carries its own exclusion list');
    assert.match(source, /from '\.\/table-classification'/);
    assert.match(source, /for \(const name of PLATFORM_TABLE_NAMES\)/);
    assert.match(source, /checkRls\(row, 'absent'\)/);
    assert.match(source, /checkRls\(r, 'enforced'\)/);
  });

  it('the integration suite checks the same ten tables, with the whole "no RLS" state (flag, FORCE and policies) read from the catalog', () => {
    const source = read('apps/api/test/database/migrations.integration.test.ts');
    const start = source.indexOf("it('platform-scoped / technical tables have no RLS, no FORCE and no policy");
    assert.ok(start > -1, 'the integration test of the platform tables was not found');
    const block = source.slice(start, source.indexOf('\n  });', start));
    const arrayStart = block.indexOf('ARRAY[');
    assert.deepEqual(sorted(quotedNames(block.slice(arrayStart, block.indexOf(']', arrayStart)))), sorted(platformScoped));
    assert.match(block, /toHaveLength\(10\)/);
    assert.match(block, /relforcerowsecurity/);
    assert.match(block, /pg_policies/);
  });

  it('the parsing is strict: a list that cannot be parsed fails loudly instead of passing vacuously (sanity of the parsers themselves)', () => {
    assert.deepEqual(quotedNames("x = ['a_b', 'c1', \"no\"]"), ['a_b', 'c1']);
    assert.deepEqual(duplicates(['a', 'b', 'a']), ['a']);
    assert.deepEqual(quotedNames(withoutLineComments("  // 'ignored_name',\n'kept_name',")), ['kept_name']);
  });
});
