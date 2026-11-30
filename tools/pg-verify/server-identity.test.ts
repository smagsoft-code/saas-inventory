import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { EnvironmentGuardError } from './env-guard';
import {
  ALLOWED_DATABASES,
  assertServerIdentity,
  ClientCloseError,
  collectIdentityFacts,
  createDatabaseOnVerifiedServer,
  EXPECTED_DATABASE_IS_TEMPLATE,
  IDENTITY_SQL,
  type ExpectedIdentity,
  type IdentityFacts,
  type PgClientLike,
} from './server-identity';

/**
 * Pure unit tests: the client is a FAKE that records what it is asked. No connection, no server, no process, no socket. The only file read is the source of the verifier, for the static checks.
 */
const DATA_DIR = path.join(tmpdir(), 'pgv-identity-fake', '.verify-pgdata');
const EXPECTED: ExpectedIdentity = { dataDir: DATA_DIR, port: 55450, superuser: 'postgres' };
const DB = 'saas_inventory_verify';
const FAKE_SECRET = 'fake-secret-value-123';

type Rows = Array<Record<string, unknown>>;
type SqlKey = keyof typeof IDENTITY_SQL;

/** The answers of a fresh, coherent server; each can be replaced. */
function goodAnswers(): Record<SqlKey, unknown> {
  return {
    dataDirectory: [{ data_directory: DATA_DIR }],
    port: [{ port: '55450' }],
    defaultTransactionReadOnly: [{ default_transaction_read_only: 'off' }],
    currentUser: [{ current_user_name: 'postgres' }],
    isSuperuser: [{ is_superuser: true }],
    databases: [dbRow('postgres', false), dbRow('template0', true), dbRow('template1', true)],
    roles: [{ rolname: 'postgres' }],
    userTables: [{ user_table_count: 0 }],
  };
}

/** A `pg_database` row as the fake server returns it. */
function dbRow(datname: unknown, datistemplate: unknown): Record<string, unknown> {
  return { datname, datistemplate };
}

/** The same databases as facts (what `collectIdentityFacts` returns for them). */
const dbFact = (name: string, isTemplate: boolean): { name: string; isTemplate: boolean } => ({ name, isTemplate });
const goodDatabaseFacts = (): IdentityFacts['databases'] => [dbFact('postgres', false), dbFact('template0', true), dbFact('template1', true)];

interface Fake {
  readonly client: PgClientLike;
  readonly statements: string[];
  readonly counts: { connect: number; end: number };
}

function fakeClient(options: { answers?: Partial<Record<SqlKey, unknown>>; connectError?: unknown; failOn?: string; failWith?: unknown; endError?: unknown; createError?: unknown } = {}): Fake {
  const answers = { ...goodAnswers(), ...options.answers };
  const bySql = new Map<string, unknown>(Object.entries(IDENTITY_SQL).map(([key, sql]) => [sql, answers[key as SqlKey]]));
  const statements: string[] = [];
  const counts = { connect: 0, end: 0 };
  const client: PgClientLike = {
    connect: () => {
      counts.connect += 1;
      return options.connectError === undefined ? Promise.resolve() : Promise.reject(options.connectError);
    },
    query: (text: string) => {
      statements.push(text);
      if (text.startsWith('CREATE DATABASE')) return options.createError === undefined ? Promise.resolve({ rows: [] }) : Promise.reject(options.createError);
      if (options.failOn === text) return Promise.reject(options.failWith ?? new Error('query failed'));
      const answer = bySql.get(text);
      if (answer === undefined) return Promise.reject(new Error(`unexpected statement: ${text}`));
      return Promise.resolve(answer === 'NO-ROWS-PROPERTY' ? ({} as { rows: Rows }) : { rows: answer as Rows });
    },
    end: () => {
      counts.end += 1;
      return options.endError === undefined ? Promise.resolve() : Promise.reject(options.endError);
    },
  };
  return { client, statements, counts };
}

const goodFacts = (): IdentityFacts => ({
  dataDirectory: DATA_DIR,
  port: '55450',
  defaultTransactionReadOnly: 'off',
  currentUser: 'postgres',
  isSuperuser: true,
  databases: goodDatabaseFacts(),
  roles: ['postgres'],
  userTableCount: 0,
});

const noop = (): void => undefined;

describe('IDENTITY_SQL: exactly the eight read-only queries, in this order', () => {
  it('has the approved statements and column names', () => {
    assert.deepEqual(Object.values(IDENTITY_SQL), [
      'SHOW data_directory',
      'SHOW port',
      'SHOW default_transaction_read_only',
      'SELECT current_user::text AS current_user_name',
      'SELECT rolsuper AS is_superuser FROM pg_roles WHERE rolname = current_user',
      'SELECT datname, datistemplate FROM pg_database ORDER BY datname',
      "SELECT rolname FROM pg_roles WHERE rolname !~ '^pg_' ORDER BY rolname",
      "SELECT count(*)::int AS user_table_count FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema')",
    ]);
    assert.deepEqual(ALLOWED_DATABASES, ['postgres', 'template0', 'template1']);
    assert.deepEqual(EXPECTED_DATABASE_IS_TEMPLATE, { postgres: false, template0: true, template1: true });
  });

  it('none of them writes anything', () => {
    for (const sql of Object.values(IDENTITY_SQL)) assert.ok(/^(SHOW|SELECT) /.test(sql), sql);
  });
});

describe('collectIdentityFacts', () => {
  it('sends the eight queries in order and returns the typed facts', async () => {
    const { client, statements } = fakeClient();
    const facts = await collectIdentityFacts(client);
    assert.deepEqual(statements, Object.values(IDENTITY_SQL));
    assert.deepEqual(facts, goodFacts());
  });

  it('rejects results with the wrong shape or type, naming the query and the column', async () => {
    const malformed: Array<[SqlKey, unknown]> = [
      ['dataDirectory', [{ wrong_column: DATA_DIR }]],
      ['dataDirectory', []],
      ['dataDirectory', [{ data_directory: DATA_DIR }, { data_directory: DATA_DIR }]],
      ['port', [{ port: 55450 }]],
      ['defaultTransactionReadOnly', [{ default_transaction_read_only: false }]],
      ['currentUser', [{ current_user_name: null }]],
      ['isSuperuser', [{ is_superuser: 't' }]],
      ['isSuperuser', [{ is_superuser: 1 }]],
      ['isSuperuser', []],
      ['databases', [dbRow(5, false)]],
      ['databases', [{ other: 'postgres', datistemplate: false }]],
      ['databases', [{ datname: 'postgres' }]],
      ['databases', [dbRow('postgres', 'f'), dbRow('template0', true), dbRow('template1', true)]],
      ['databases', [dbRow('postgres', false), dbRow('template0', 1), dbRow('template1', true)]],
      ['databases', [dbRow('postgres', false), dbRow('template0', true), dbRow('template1', null)]],
      ['databases', [dbRow('postgres', false), dbRow('template0', true), { datname: 'template1' }]],
      ['roles', [{ rolname: undefined }]],
      ['userTables', [{ user_table_count: '0' }]],
      ['userTables', [{ user_table_count: 1.5 }]],
      ['userTables', [{ user_table_count: -1 }]],
      ['userTables', []],
      ['roles', 'NO-ROWS-PROPERTY'],
    ];
    for (const [key, answer] of malformed) {
      const { client } = fakeClient({ answers: { [key]: answer } });
      await assert.rejects(collectIdentityFacts(client), EnvironmentGuardError, `${key} ${JSON.stringify(answer)}`);
    }
  });

  it('rejects a rows value that is not an array of plain objects, naming the query', async () => {
    const badRows: Array<[SqlKey, string, unknown, RegExp]> = [
      ['dataDirectory', 'data_directory', [null], /"data_directory".*row 0 is not an object/],
      ['port', 'port', [[]], /"port".*row 0 is not an object/],
      ['port', 'port', [['55450']], /"port".*row 0 is not an object/],
      ['currentUser', 'current_user', ['postgres'], /row 0 is not an object/],
      ['isSuperuser', 'is_superuser', [42], /row 0 is not an object/],
      ['databases', 'databases', [dbRow('postgres', false), null], /"pg_database".*row 1 is not an object/],
      ['databases', 'databases', [dbRow('postgres', false), ['template0']], /row 1 is not an object/],
      ['roles', 'roles', [undefined], /row 0 is not an object/],
      ['userTables', 'user_table_count', [true], /row 0 is not an object/],
    ];
    for (const [key, , answer, pattern] of badRows) {
      const { client } = fakeClient({ answers: { [key]: answer } });
      await assert.rejects(collectIdentityFacts(client), (error: unknown) => error instanceof EnvironmentGuardError && pattern.test(error.message), `${key} ${JSON.stringify(answer)}`);
    }
  });

  it('rejects a result that is missing, null, or whose rows is not an array, naming the query', async () => {
    for (const result of [undefined, null, {}, { rows: null }, { rows: 'x' }, { rows: { 0: {} } }]) {
      const client: PgClientLike = { connect: () => Promise.resolve(), query: () => Promise.resolve(result as { rows: Rows }), end: () => Promise.resolve() };
      await assert.rejects(collectIdentityFacts(client), (error: unknown) => error instanceof EnvironmentGuardError && /"data_directory".*no rows array/.test(error.message), JSON.stringify(result));
    }
  });
});

describe('assertServerIdentity', () => {
  it('accepts a fresh, coherent server (also when Windows reports the directory with forward slashes)', () => {
    assert.doesNotThrow(() => assertServerIdentity(goodFacts(), EXPECTED));
    assert.doesNotThrow(() => assertServerIdentity({ ...goodFacts(), dataDirectory: DATA_DIR.replaceAll('\\', '/') }, EXPECTED));
  });

  it('accepts the exact set of databases and the exact role regardless of the order of the rows', () => {
    const [p, t0, t1] = goodDatabaseFacts();
    assert.ok(p && t0 && t1);
    for (const databases of [[p, t0, t1], [t1, t0, p], [t0, p, t1], [t1, p, t0]]) {
      assert.doesNotThrow(() => assertServerIdentity({ ...goodFacts(), databases }, EXPECTED), JSON.stringify(databases));
    }
  });

  it('accepts the expected superuser as the only role', () => {
    assert.doesNotThrow(() => assertServerIdentity({ ...goodFacts(), roles: ['postgres'] }, EXPECTED));
    assert.doesNotThrow(() => assertServerIdentity({ ...goodFacts(), roles: ['boot_admin'], currentUser: 'boot_admin' }, { ...EXPECTED, superuser: 'boot_admin' }));
  });

  const rejections: Array<[string, Partial<IdentityFacts>, RegExp]> = [
    ['a missing postgres database', { databases: [dbFact('template0', true), dbFact('template1', true)] }, /missing \(postgres\)/],
    ['a missing template0 database', { databases: [dbFact('postgres', false), dbFact('template1', true)] }, /missing \(template0\)/],
    ['a missing template1 database', { databases: [dbFact('postgres', false), dbFact('template0', true)] }, /missing \(template1\)/],
    ['only the postgres database (a subset)', { databases: [dbFact('postgres', false)] }, /missing \(template0, template1\)/],
    ['no database at all', { databases: [] }, /missing \(postgres, template0, template1\)/],
    ['a duplicated database name', { databases: [...goodDatabaseFacts(), dbFact('postgres', false)] }, /duplicate database names/],
    ['a duplicated name hiding a missing one', { databases: [dbFact('postgres', false), dbFact('postgres', false), dbFact('template0', true)] }, /missing \(template1\)/],
    ['postgres flagged as a template', { databases: [dbFact('postgres', true), dbFact('template0', true), dbFact('template1', true)] }, /postgres has datistemplate=true, not the expected false/],
    ['template0 not flagged as a template', { databases: [dbFact('postgres', false), dbFact('template0', false), dbFact('template1', true)] }, /template0 has datistemplate=false, not the expected true/],
    ['template1 not flagged as a template', { databases: [dbFact('postgres', false), dbFact('template0', true), dbFact('template1', false)] }, /template1 has datistemplate=false, not the expected true/],
    ['no role at all', { roles: [] }, /exactly one non-pg_ role.*found 0/],
    ['the superuser role listed twice', { roles: ['postgres', 'postgres'] }, /exactly one non-pg_ role.*found 2/],
    ['another data directory', { dataDirectory: path.join(tmpdir(), 'somewhere-else', '.verify-pgdata') }, /does not own|not the one that owns/i],
    ['another port', { port: '55451' }, /port 55451/],
    ['another login', { currentUser: 'someone_else' }, /not the expected bootstrap superuser/],
    ['rolsuper false', { isSuperuser: false }, /not a superuser/],
    ['default_transaction_read_only on', { defaultTransactionReadOnly: 'on' }, /default_transaction_read_only is "on"/],
    ['an extra database', { databases: [...goodDatabaseFacts(), dbFact('saas_inventory_dev', false)] }, /saas_inventory_dev/],
    ['a database with the target name already there', { databases: [...goodDatabaseFacts(), dbFact(DB, false)] }, /not fresh/],
    ['a missing database replaced by an extra one', { databases: [dbFact('postgres', false), dbFact('template0', true), dbFact('other_db', false)] }, /other_db/],
    ['an extra role', { roles: ['postgres', 'app_tenant'] }, /app_tenant/],
    ['a role instead of the superuser', { roles: ['someone_else'] }, /someone_else/],
    ['one user table', { userTableCount: 1 }, /1 user table/],
    ['many user tables', { userTableCount: 55 }, /55 user table/],
  ];
  for (const [name, override, message] of rejections) {
    it(`rejects ${name}, with an EnvironmentGuardError`, () => {
      assert.throws(
        () => assertServerIdentity({ ...goodFacts(), ...override }, EXPECTED),
        (error: unknown) => error instanceof EnvironmentGuardError && message.test(error.message),
      );
    });
  }
});

describe('createDatabaseOnVerifiedServer', () => {
  it('connect, then exactly the eight reads in order, then ONE CREATE DATABASE as the last statement, then end — and returns normally', async () => {
    const { client, statements, counts } = fakeClient();
    await createDatabaseOnVerifiedServer(client, EXPECTED, DB, noop);
    assert.deepEqual(statements.slice(0, 8), Object.values(IDENTITY_SQL));
    assert.equal(statements.length, 9);
    assert.equal(statements[8], `CREATE DATABASE "${DB}"`);
    assert.equal(statements.filter((s) => s.startsWith('CREATE')).length, 1);
    assert.deepEqual(counts, { connect: 1, end: 1 });
  });

  it('sends NO CREATE DATABASE when any one of the checks fails (each condition, one at a time) and still closes the client', async () => {
    // [name, answers, statements sent before the refusal]: a wrong VALUE is judged after all eight reads; a malformed ANSWER stops the reading at the query that returned it.
    const failing: Array<[string, Partial<Record<SqlKey, unknown>>, number]> = [
      ['data_directory', { dataDirectory: [{ data_directory: path.join(tmpdir(), 'elsewhere', '.verify-pgdata') }] }, 8],
      ['port', { port: [{ port: '5432' }] }, 8],
      ['login', { currentUser: [{ current_user_name: 'intruder' }] }, 8],
      ['rolsuper', { isSuperuser: [{ is_superuser: false }] }, 8],
      ['read only', { defaultTransactionReadOnly: [{ default_transaction_read_only: 'on' }] }, 8],
      ['extra database', { databases: [dbRow('postgres', false), dbRow('saas_inventory_dev', false), dbRow('template0', true), dbRow('template1', true)] }, 8],
      ['missing database (subset postgres only)', { databases: [dbRow('postgres', false)] }, 8],
      ['missing template1', { databases: [dbRow('postgres', false), dbRow('template0', true)] }, 8],
      ['no databases', { databases: [] }, 8],
      ['postgres datistemplate wrong', { databases: [dbRow('postgres', true), dbRow('template0', true), dbRow('template1', true)] }, 8],
      ['template0 datistemplate wrong', { databases: [dbRow('postgres', false), dbRow('template0', false), dbRow('template1', true)] }, 8],
      ['template1 datistemplate wrong', { databases: [dbRow('postgres', false), dbRow('template0', true), dbRow('template1', false)] }, 8],
      ['malformed datistemplate (6th read)', { databases: [dbRow('postgres', 'false'), dbRow('template0', true), dbRow('template1', true)] }, 6],
      ['extra role', { roles: [{ rolname: 'postgres' }, { rolname: 'app_tenant' }] }, 8],
      ['missing expected role', { roles: [] }, 8],
      ['wrong role only', { roles: [{ rolname: 'someone_else' }] }, 8],
      ['user tables', { userTables: [{ user_table_count: 3 }] }, 8],
      ['malformed rolsuper (5th read)', { isSuperuser: [{ is_superuser: 'true' }] }, 5],
      ['malformed user table count (8th read)', { userTables: [{ user_table_count: '0' }] }, 8],
    ];
    for (const [name, answers, sent] of failing) {
      const { client, statements, counts } = fakeClient({ answers });
      await assert.rejects(createDatabaseOnVerifiedServer(client, EXPECTED, DB, noop), EnvironmentGuardError, name);
      assert.ok(!statements.some((s) => s.startsWith('CREATE')), `${name}: a CREATE was sent`);
      assert.equal(statements.length, sent, `${name}: statements sent before the refusal`);
      assert.deepEqual(statements, Object.values(IDENTITY_SQL).slice(0, sent), `${name}: only reads, in order`);
      assert.equal(counts.end, 1, `${name}: the client must be closed`);
    }
  });

  it('a query that fails midway stops everything: no CREATE, the same error comes back, the client is closed', async () => {
    const boom = new Error('connection reset');
    const { client, statements, counts } = fakeClient({ failOn: IDENTITY_SQL.roles, failWith: boom });
    let caught: unknown;
    try {
      await createDatabaseOnVerifiedServer(client, EXPECTED, DB, noop);
    } catch (error) {
      caught = error;
    }
    assert.equal(caught, boom);
    assert.ok(!statements.some((s) => s.startsWith('CREATE')));
    assert.equal(counts.end, 1);
  });

  it('a failing CREATE DATABASE is rethrown as the same error, once, and the client is closed', async () => {
    const refused = new Error('cannot execute CREATE DATABASE in a read-only transaction');
    const { client, statements, counts } = fakeClient({ createError: refused });
    let caught: unknown;
    try {
      await createDatabaseOnVerifiedServer(client, EXPECTED, DB, noop);
    } catch (error) {
      caught = error;
    }
    assert.equal(caught, refused);
    assert.equal(statements.filter((s) => s.startsWith('CREATE')).length, 1);
    assert.deepEqual(counts, { connect: 1, end: 1 });
  });

  it('a failing connect() still attempts end(), sends no statement, and rethrows the same error', async () => {
    const refused = new Error('connect ECONNREFUSED');
    const { client, statements, counts } = fakeClient({ connectError: refused });
    let caught: unknown;
    try {
      await createDatabaseOnVerifiedServer(client, EXPECTED, DB, noop);
    } catch (error) {
      caught = error;
    }
    assert.equal(caught, refused);
    assert.deepEqual(statements, []);
    assert.deepEqual(counts, { connect: 1, end: 1 });
  });

  it('main OK + end() fails: ClientCloseError (not swallowed), carrying the close error, after the database was created; onCloseError is NOT used', async () => {
    const closeFailure = new Error(`socket hang up PGPASSWORD=${FAKE_SECRET}`);
    const { client, statements } = fakeClient({ endError: closeFailure });
    let secondary = 0;
    let caught: unknown;
    try {
      await createDatabaseOnVerifiedServer(client, EXPECTED, DB, () => {
        secondary += 1;
      });
    } catch (error) {
      caught = error;
    }
    assert.ok(caught instanceof ClientCloseError);
    assert.equal(caught.closeError, closeFailure);
    assert.ok(!caught.message.includes(FAKE_SECRET), 'the message is sanitized');
    assert.match(caught.message, /after CREATE DATABASE succeeded/);
    assert.equal(statements.filter((s) => s.startsWith('CREATE')).length, 1);
    assert.equal(secondary, 0);
  });

  it('main fails + end() fails: the SAME main error is rethrown (identity) and the close error goes to onCloseError, once', async () => {
    const primary = new Error('query failed: primary');
    const closeFailure = new Error('end failed: secondary');
    const { client, statements, counts } = fakeClient({ failOn: IDENTITY_SQL.roles, failWith: primary, endError: closeFailure });
    const received: unknown[] = [];
    let caught: unknown;
    try {
      await createDatabaseOnVerifiedServer(client, EXPECTED, DB, (error) => {
        received.push(error);
      });
    } catch (error) {
      caught = error;
    }
    assert.equal(caught, primary, 'the very same object, not a copy or a wrapper');
    assert.notEqual(caught, closeFailure);
    assert.equal(received.length, 1);
    assert.equal(received[0], closeFailure);
    assert.deepEqual(received, [closeFailure]);
    assert.equal(counts.end, 1);
    assert.equal(statements.filter((s) => s.startsWith('CREATE')).length, 0);
  });

  it('main fails (non-Error value) + end() fails: the same value is rethrown', async () => {
    const { client } = fakeClient({ failOn: IDENTITY_SQL.port, failWith: 'plain string', endError: new Error('end failed') });
    await assert.rejects(createDatabaseOnVerifiedServer(client, EXPECTED, DB, noop), (error: unknown) => error === 'plain string');
  });

  it('connect fails + end() fails: the connect error is rethrown and the close error is secondary', async () => {
    const refused = new Error('connect ECONNREFUSED');
    const closeFailure = new Error('end failed');
    const { client, counts } = fakeClient({ connectError: refused, endError: closeFailure });
    const received: unknown[] = [];
    let caught: unknown;
    try {
      await createDatabaseOnVerifiedServer(client, EXPECTED, DB, (error) => void received.push(error));
    } catch (error) {
      caught = error;
    }
    assert.equal(caught, refused);
    assert.deepEqual(received, [closeFailure]);
    assert.equal(counts.end, 1);
  });

  it('an onCloseError that throws never replaces the main error', async () => {
    const refused = new Error('connect ECONNREFUSED');
    const { client } = fakeClient({ connectError: refused, endError: new Error('end failed') });
    let caught: unknown;
    try {
      await createDatabaseOnVerifiedServer(client, EXPECTED, DB, () => {
        throw new Error('reporting failed');
      });
    } catch (error) {
      caught = error;
    }
    assert.equal(caught, refused);
  });

  it('a database name outside saas_inventory_verify* / saas_inventory_test* is refused BEFORE the client is touched', async () => {
    for (const name of ['postgres', 'saas_inventory_dev', 'saas_inventory_verify"; DROP DATABASE x; --', '']) {
      const { client, statements, counts } = fakeClient();
      await assert.rejects(createDatabaseOnVerifiedServer(client, EXPECTED, name, noop), EnvironmentGuardError, name);
      assert.deepEqual(statements, []);
      assert.deepEqual(counts, { connect: 0, end: 0 });
    }
  });
});

describe('verify-real-postgres.ts integrates A1 and A2 (static: nothing is run)', () => {
  const read = (file: string): string => readFileSync(new URL(file, import.meta.url), 'utf8');
  /** Source without comment lines. Block comments are only removed when they START a line (a "/*" inside a string must not swallow code). */
  const code = (file: string): string => read(file).replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, '').replace(/^\s*\/\/.*$/gm, '');
  const verify = code('verify-real-postgres.ts');
  const identity = code('server-identity.ts');

  it('the A1 guards run after the target check and the scrub, in embedded mode only, and before startEmbedded()', () => {
    const target = verify.indexOf('assertTestingTarget({');
    const scrub = verify.indexOf('scrubParentOnlyVariables();');
    const directory = verify.indexOf('assertNoPreexistingTestingDir(DATA_DIR);');
    const ports = verify.indexOf('assertLoopbackPortsFree(PORT);');
    const start = verify.lastIndexOf('startEmbedded()');
    assert.ok(target !== -1 && target < scrub && scrub < directory && directory < ports && ports < start);
    // both guards sit behind the embedded-mode condition (the `if (EXTERNAL_PG_BIN === '')` of main()), before the first section is printed
    const prelude = verify.slice(verify.indexOf('async function main'), verify.indexOf('section(ATTACHED'));
    const embeddedCondition = prelude.indexOf("if (EXTERNAL_PG_BIN === '')");
    assert.ok(embeddedCondition !== -1);
    assert.ok(embeddedCondition < prelude.indexOf('assertNoPreexistingTestingDir(DATA_DIR)'));
    assert.ok(embeddedCondition < prelude.indexOf('assertLoopbackPortsFree(PORT)'));
  });

  it('EXTERNAL mode (D-1) does not delete or inspect DATA_DIR, is not given the A1 guards, and keeps managing its own temporary directory', () => {
    const prelude = verify.slice(verify.indexOf('async function main'), verify.indexOf('section(ATTACHED'));
    assert.ok(!prelude.includes('removeDisposableDir('), 'main() no longer deletes DATA_DIR before starting');
    const embeddedBody = verify.slice(verify.indexOf('async function startEmbedded'), verify.indexOf('async function startExternal'));
    const externalBody = verify.slice(verify.indexOf('async function startExternal'), verify.indexOf('async function startAttached'));
    assert.ok(externalBody.length > 0 && embeddedBody.length > 0);
    // the guarded deletion that remains belongs to the embedded server's own shutdown, and is the only call of the whole file
    assert.equal([...verify.matchAll(/removeDisposableDir\(/g)].length, 1);
    assert.ok(embeddedBody.includes('removeDisposableDir('));
    assert.ok(!/DATA_DIR/.test(externalBody) && !externalBody.includes('removeDisposableDir('), 'startExternal never touches DATA_DIR');
    // its own directory: created with mkdtemp and removed (recursively) when the server is stopped
    assert.ok(externalBody.includes('mkdtempSync(') && /rmSync\(root, \{ recursive: true/.test(externalBody));
    assert.equal([...verify.matchAll(/assertNoPreexistingTestingDir\(/g)].length, 1);
  });

  it('startExternal (failed-start cleanup): the cleanup exists right after the temporary directory, covers every step up to CREATE DATABASE, stops the server only when one may exist, and rethrows the original error', () => {
    const body = verify.slice(verify.indexOf('async function startExternal'), verify.indexOf('async function startAttached'));
    const at = (pattern: RegExp): number => body.search(pattern);
    const mkdtemp = at(/mkdtempSync\(/);
    const cleanup = at(/const cleanupAfterFailedStart = async/);
    const tryOpen = at(/try \{\s*writeFileSync\(pwFile/);
    const initdb = at(/call\('initdb'/);
    const flag = at(/serverMayBeRunning = true;/);
    const start = at(/call\('pg_ctl', \[[^\n]*'start'\]\);/);
    const create = at(/admin\.unsafe\(`CREATE DATABASE/);
    const catchStart = at(/\} catch \(error\) \{\s*await stopReportingFailure\(cleanupAfterFailedStart,/);
    const returned = at(/return \{ stop \};/);
    for (const [name, index] of Object.entries({ mkdtemp, cleanup, tryOpen, initdb, flag, start, create, catchStart, returned })) assert.ok(index !== -1, `startExternal: ${name} not found`);
    // the means to clean up exist before anything else is created; every step, writeFileSync included, is inside the try; the handle is returned only after it
    assert.ok(mkdtemp < cleanup && cleanup < tryOpen && tryOpen < initdb && initdb < flag && flag < start && start < create && create < catchStart && catchStart < returned);
    // the server is stopped only if one may exist (the flag is raised right before the attempt to start it), and the directory is removed in every case, even if stopping throws
    assert.match(body, /const cleanupAfterFailedStart = async \(\): Promise<void> => \{\s*try \{\s*if \(serverMayBeRunning\) stopServer\(\);\s*\} finally \{\s*removeRoot\(\);\s*\}\s*\};/);
    // the normal shutdown is unchanged: stop the server, then delete the directory
    assert.match(body, /const stop = async \(\): Promise<void> => \{\s*stopServer\(\);\s*removeRoot\(\);\s*\};/);
    // the original error is rethrown after the cleanup, and the cleanup failure is only recorded
    const catchBlock = body.slice(catchStart, returned);
    assert.match(catchBlock, /recordFailure\('CLEANUP', 'cleaning up after a failed external start', description\);[\s\S]*?\}\);\s*throw error;\s*\}/);
    assert.ok(!/\bstop\(\)/.test(catchBlock), 'the failed-start path never calls the success-path stop (no double close)');
    // a failure to close the admin client after a failed CREATE is secondary too: recorded, and the creation error is the one rethrown
    assert.match(body, /\} catch \(error\) \{\s*await stopReportingFailure\(\(\) => admin\.end\(\), \(description\) => \{\s*recordFailure\('CLEANUP', 'closing the external admin client after a failed start', description\);[\s\S]*?\}\);\s*throw error;\s*\}\s*await admin\.end\(\);/);
    // D-1 and the existing properties still hold inside this function
    assert.ok(!/DATA_DIR/.test(body) && !body.includes('removeDisposableDir('));
    assert.equal([...body.matchAll(/CREATE DATABASE/g)].length, 1);
    assert.equal([...body.matchAll(/mkdtempSync\(/g)].length, 1);
    assert.equal([...body.matchAll(/rmSync\(root, \{ recursive: true/g)].length, 1);
  });

  it('startEmbedded no longer creates the database with the library (no `localhost`, no create-before-identity) and goes through createDatabaseOnVerifiedServer', () => {
    const embeddedBody = verify.slice(verify.indexOf('async function startEmbedded'), verify.indexOf('async function startExternal'));
    assert.ok(embeddedBody.length > 0);
    assert.ok(!embeddedBody.includes('CREATE DATABASE'));
    assert.ok(!/\.createDatabase\(/.test(embeddedBody));
    assert.match(embeddedBody, /createDatabaseOnVerifiedServer\(client, \{ dataDir: DATA_DIR, port: PORT, superuser: SUPERUSER \}, DB_NAME,/);
    assert.equal([...embeddedBody.matchAll(/as unknown as PgClientLike/g)].length, 1, 'a single cast');
  });

  it('the second data_directory check (by MIGRATOR_URL) is kept', () => {
    assert.match(verify, /assertServerDataDirectory\(dataDirectory, DATA_DIR\)/);
  });

  it('CREATE DATABASE is sent from ONE place of the embedded path, server-identity.ts, after assertServerIdentity; the two other occurrences of the verifier belong to the unchanged external and attached modes', () => {
    // the statement is the only `client.query(`CREATE DATABASE …`)` (the text also appears in an error message, which sends nothing)
    assert.equal([...identity.matchAll(/client\.query\(`CREATE DATABASE/g)].length, 1);
    assert.ok(identity.indexOf('assertServerIdentity(facts, expected);') < identity.indexOf('client.query(`CREATE DATABASE'));
    const external = verify.slice(verify.indexOf('async function startExternal'), verify.indexOf('async function startAttached'));
    const attached = verify.slice(verify.indexOf('async function startAttached'), verify.indexOf('const failureLog'));
    assert.equal([...external.matchAll(/CREATE DATABASE/g)].length, 1);
    assert.equal([...attached.matchAll(/CREATE DATABASE/g)].length, 1);
    assert.equal([...verify.matchAll(/CREATE DATABASE/g)].length, 2);
  });

  it('server-identity.ts opens no connection and starts no process by itself', () => {
    assert.ok(!/from 'node:(net|child_process|http|https|dgram|tls)'/.test(identity));
    assert.ok(!/from 'pg'|from 'postgres'|from 'embedded-postgres'/.test(identity));
    assert.ok(!/\bspawn|\bexec\(|\bfork\(/.test(identity));
  });
});
