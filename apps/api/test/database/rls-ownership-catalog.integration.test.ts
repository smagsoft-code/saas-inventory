import type postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TENANT_TABLE_NAMES } from '../../src/database/tenant-tables';
import { getMigratorDb, integrationTestsEnabled } from './helpers';

/**
 * GAP-F19-RLS-IDOR-DEPTH — catalog check of relation ownership.
 *
 * An owner can change or switch off the row-level security of its own table, so `app_tenant` must own nothing, and the tenant-owned tables
 * must stay under `app_migrator` (ADR-0041). The tables are those of `TENANT_TABLE_NAMES`; there is no second list here.
 *
 * Identity: the connection is `getMigratorDb()`, i.e. whatever login `TEST_MIGRATOR_DATABASE_URL` names (the bootstrap login of the
 * environment). Despite the helper's name it is NOT assumed to be `app_migrator`: `app_migrator` is the expected OWNER of the tables, not the
 * user of this session. The catalog queries run inside READ ONLY transactions, without `SET ROLE`.
 *
 * LIMITS
 *  - It only shows ownership in the disposable database where it runs.
 *  - Running this suite is NOT a read-only operation as a whole: the integration global setup drops and rebuilds the schema first.
 *  - That setup applies the migrations with Drizzle directly: nothing is shown about ownership after the `db:migrate` wrapper path.
 *  - Existing databases, the F19 server and incremental migrations are not validated. It does not replace `MIG-OWNERSHIP-AUDIT`.
 *  - It says nothing about the owner of functions, types or schemas, and for the tables outside `TENANT_TABLE_NAMES` it only shows that
 *    `app_tenant` does not own them (not who does).
 *  - It corrects no owner and does not close `GAP-F19-RLS-IDOR-DEPTH`.
 *  - The synthetic cases at the end exercise the evaluation functions with made-up rows; they are NOT a validation of the SQL queries.
 */

const EXPECTED_OWNER = 'app_migrator';
const TENANT_ROLE = 'app_tenant';
const EXPECTED_TENANT_TABLE_COUNT = 45;
/** Ordinary and partitioned tables. An index, view or sequence that carries an expected name does not count as the table. */
const TABLE_RELKINDS: ReadonlySet<string> = new Set(['r', 'p']);

interface RelationRow {
  relname: string;
  relkind: string;
  owner: string;
}

type OwnedRelationRow = Pick<RelationRow, 'relname' | 'relkind'>;

/** Pure: `rows` are the `public` relations found under the expected names. Returns the problems (empty = as expected). */
function evaluateExpectedTables(expectedNames: readonly string[], rows: readonly RelationRow[]): string[] {
  const found = new Map(rows.map((row) => [row.relname, row]));
  const problems: string[] = [];
  for (const name of expectedNames) {
    const row = found.get(name);
    if (row === undefined) {
      problems.push(`expected table public.${name} does not exist`);
      continue;
    }
    if (!TABLE_RELKINDS.has(row.relkind)) problems.push(`public.${name} is relkind ${row.relkind}, not a table`);
    if (row.owner !== EXPECTED_OWNER) problems.push(`public.${name} is owned by ${row.owner}, expected ${EXPECTED_OWNER}`);
  }
  return problems;
}

/** Pure: `rows` are the `public` relations owned by `app_tenant`; every one of them is a problem. */
function evaluateTenantOwnedRelations(rows: readonly OwnedRelationRow[]): string[] {
  return rows.map((row) => `${TENANT_ROLE} owns public.${row.relname} (relkind ${row.relkind})`);
}

/** The user name of `TEST_MIGRATOR_DATABASE_URL`, and nothing else of it. No error raised here carries the URL. */
function configuredMigratorUser(): string {
  try {
    const user = decodeURIComponent(new URL(process.env['TEST_MIGRATOR_DATABASE_URL'] ?? '').username);
    if (user !== '') return user;
  } catch {
    // replaced below: the original error would include the input
  }
  throw new Error('TEST_MIGRATOR_DATABASE_URL has no readable user name');
}

describe.skipIf(!integrationTestsEnabled)('RLS ownership — catalog of the disposable database', () => {
  let client: ReturnType<typeof getMigratorDb>['client'];

  async function readOnly<T>(query: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
    const result = await client.begin('read only', query);
    return result as T;
  }

  beforeAll(() => {
    client = getMigratorDb().client;
  });

  afterAll(async () => {
    await client?.end();
  });

  it('the catalog is read by the configured login itself: session_user = current_user, and it is not app_tenant', async () => {
    const [identity] = await readOnly(
      async (tx) => tx<{ session_user_name: string; current_user_name: string }[]>`
        select session_user::text as session_user_name, current_user::text as current_user_name`,
    );
    const expectedUser = configuredMigratorUser();
    expect(identity?.session_user_name, 'session_user').toBe(expectedUser);
    expect(identity?.current_user_name, 'current_user (no SET ROLE)').toBe(identity?.session_user_name);
    expect(identity?.current_user_name, 'the catalog must not be read as the tenant role').not.toBe(TENANT_ROLE);
  });

  it('TENANT_TABLE_NAMES holds 45 unique names and both roles of the check exist', async () => {
    expect(TENANT_TABLE_NAMES).toHaveLength(EXPECTED_TENANT_TABLE_COUNT);
    expect(new Set(TENANT_TABLE_NAMES).size, 'duplicate table in TENANT_TABLE_NAMES').toBe(EXPECTED_TENANT_TABLE_COUNT);
    const roles = await readOnly(
      async (tx) => tx<{ rolname: string }[]>`
        select rolname::text as rolname from pg_roles
        where rolname in (${EXPECTED_OWNER}, ${TENANT_ROLE})
        order by rolname`,
    );
    expect(roles.map((role) => role.rolname)).toEqual([EXPECTED_OWNER, TENANT_ROLE]);
  });

  it('every table of TENANT_TABLE_NAMES exists in public, is a table and is owned by app_migrator', async () => {
    const rows = await readOnly(
      async (tx) => tx<RelationRow[]>`
        select c.relname::text as relname, c.relkind::text as relkind, r.rolname::text as owner
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        join pg_roles r on r.oid = c.relowner
        where n.nspname = 'public' and c.relname = any(${TENANT_TABLE_NAMES})`,
    );
    expect(evaluateExpectedTables(TENANT_TABLE_NAMES, rows)).toEqual([]);
  });

  it('no relation of public, of any relkind, is owned by app_tenant', async () => {
    const rows = await readOnly(
      async (tx) => tx<OwnedRelationRow[]>`
        select c.relname::text as relname, c.relkind::text as relkind
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        join pg_roles r on r.oid = c.relowner
        where n.nspname = 'public' and r.rolname = ${TENANT_ROLE}
        order by c.relname`,
    );
    expect(evaluateTenantOwnedRelations(rows)).toEqual([]);
  });
});

// No database, no connection: made-up rows only. These cases check the evaluation logic, not the SQL above.
describe('RLS ownership — synthetic negative control of the evaluation logic (no SQL)', () => {
  const expected = ['alpha', 'beta'];
  const alpha: RelationRow = { relname: 'alpha', relkind: 'r', owner: EXPECTED_OWNER };
  const beta: RelationRow = { relname: 'beta', relkind: 'p', owner: EXPECTED_OWNER };

  it('a correct set produces no problem', () => {
    expect(evaluateExpectedTables(expected, [alpha, beta])).toEqual([]);
    expect(evaluateTenantOwnedRelations([])).toEqual([]);
  });

  it('an expected table with another owner is reported', () => {
    expect(evaluateExpectedTables(expected, [alpha, { ...beta, owner: TENANT_ROLE }])).toEqual([
      'public.beta is owned by app_tenant, expected app_migrator',
    ]);
  });

  it('a missing expected table is reported', () => {
    expect(evaluateExpectedTables(expected, [alpha])).toEqual(['expected table public.beta does not exist']);
  });

  it('a relation of another kind under an expected name is reported', () => {
    expect(evaluateExpectedTables(expected, [alpha, { ...beta, relkind: 'v' }])).toEqual(['public.beta is relkind v, not a table']);
  });

  it('every relation owned by app_tenant is reported with its name and kind', () => {
    expect(
      evaluateTenantOwnedRelations([
        { relname: 'alpha', relkind: 'r' },
        { relname: 'alpha_pkey', relkind: 'i' },
      ]),
    ).toEqual(['app_tenant owns public.alpha (relkind r)', 'app_tenant owns public.alpha_pkey (relkind i)']);
  });
});
