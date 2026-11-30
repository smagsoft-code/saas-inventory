/**
 * Identity of the embedded server BEFORE `CREATE DATABASE` (Unit A2 of the pg-verify hardening).
 *
 * `embedded-postgres`'s own `createDatabase` connects to `localhost` and creates the database without asking who answered; the identity of the server was only checked afterwards. Here ONE
 * connection (`getPgClient('postgres', '127.0.0.1')`) is used for everything: eight read-only queries establish who answers, `assertServerIdentity` decides, and only then is `CREATE DATABASE`
 * sent on that same connection. Nothing in this module opens a connection or starts a process by itself: the client is handed in (a fake one in the tests).
 *
 * WHAT A FRESH EMBEDDED SERVER LOOKS LIKE: `initdb --username=<superuser>` creates the databases postgres/template0/template1, one non-`pg_*` role (the superuser) and no user table.
 * The checks mirror the freshness criterion of `startAttached` in verify-real-postgres.ts (roles, user tables) and add the identity of the data directory, the port, the login and its
 * superuser attribute and the session default `default_transaction_read_only` (a PGOPTIONS that reached this session would show up here with a clear message instead of a failing CREATE).
 *
 * LIMIT (by design, same as `startAttached`): the user-table criterion counts ordinary and partitioned tables of the database `postgres` outside pg_catalog / information_schema. It does
 * not look at views, sequences or functions.
 *
 * CLOSING: `end()` is always attempted. If the main operation failed, that same error is rethrown (identity preserved) and a failing `end()` goes to `onCloseError` as secondary information;
 * if the main operation succeeded, a failing `end()` is NOT swallowed: it is thrown as `ClientCloseError`.
 */
import { assertServerDataDirectory, EnvironmentGuardError, TESTING_DB_NAME } from './env-guard';
import { describeError } from './exit-code';
import { sanitizeText } from './failure-log';

/** The part of a node-postgres client this module uses. `embedded-postgres` returns `pg.Client`, whose types are not installed here, so the caller casts to this once. */
export interface PgClientLike {
  connect(): Promise<void>;
  query(text: string): Promise<{ rows: Array<Record<string, unknown>> }>;
  end(): Promise<void>;
}

export interface ExpectedIdentity {
  /** The disposable data directory the server must report as its own. */
  readonly dataDir: string;
  readonly port: number;
  /** The bootstrap superuser: the login of this connection and the ONLY non-`pg_*` role of a fresh server. */
  readonly superuser: string;
}

export interface IdentityFacts {
  readonly dataDirectory: string;
  readonly port: string;
  readonly defaultTransactionReadOnly: string;
  readonly currentUser: string;
  readonly isSuperuser: boolean;
  readonly databases: readonly DatabaseFact[];
  readonly roles: readonly string[];
  readonly userTableCount: number;
}

/** A row of `pg_database`: the name and its `datistemplate` flag, both read as-is (no conversion). */
export interface DatabaseFact {
  readonly name: string;
  readonly isTemplate: boolean;
}

/** The databases a freshly initialised cluster has: EXACTLY these three, no fewer and no more, before the harness creates its own. */
export const ALLOWED_DATABASES: readonly string[] = ['postgres', 'template0', 'template1'];

/** The `datistemplate` value each of the three databases must have on a fresh cluster: `postgres` is an ordinary database, the other two are templates. */
export const EXPECTED_DATABASE_IS_TEMPLATE: Readonly<Record<string, boolean>> = { postgres: false, template0: true, template1: true };

/** The eight read-only queries, in the order they are sent. Every one returns columns with a fixed name (checked when the result is read). */
export const IDENTITY_SQL = {
  dataDirectory: 'SHOW data_directory',
  port: 'SHOW port',
  defaultTransactionReadOnly: 'SHOW default_transaction_read_only',
  currentUser: 'SELECT current_user::text AS current_user_name',
  isSuperuser: 'SELECT rolsuper AS is_superuser FROM pg_roles WHERE rolname = current_user',
  databases: 'SELECT datname, datistemplate FROM pg_database ORDER BY datname',
  roles: "SELECT rolname FROM pg_roles WHERE rolname !~ '^pg_' ORDER BY rolname",
  userTables: "SELECT count(*)::int AS user_table_count FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema')",
} as const;

type Row = Record<string, unknown>;

function rowsOf(result: unknown, label: string): Row[] {
  const rows = (result as { rows?: unknown } | null | undefined)?.rows;
  if (!Array.isArray(rows)) throw new EnvironmentGuardError(`Unexpected result of the identity query "${label}": no rows array.`);
  rows.forEach((row: unknown, index) => {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) {
      throw new EnvironmentGuardError(`Unexpected result of the identity query "${label}": row ${String(index)} is not an object.`);
    }
  });
  return rows as Row[];
}

function singleRow(result: unknown, label: string): Row {
  const rows = rowsOf(result, label);
  const row = rows[0];
  if (rows.length !== 1 || row === undefined) throw new EnvironmentGuardError(`Unexpected result of the identity query "${label}": ${String(rows.length)} rows instead of 1.`);
  return row;
}

function stringColumn(row: Row, column: string, label: string): string {
  const value = row[column];
  if (typeof value !== 'string') throw new EnvironmentGuardError(`Unexpected result of the identity query "${label}": column "${column}" is not a string.`);
  return value;
}

function booleanColumn(row: Row, column: string, label: string): boolean {
  const value = row[column];
  if (typeof value !== 'boolean') throw new EnvironmentGuardError(`Unexpected result of the identity query "${label}": column "${column}" is not a boolean.`);
  return value;
}

function integerColumn(row: Row, column: string, label: string): number {
  const value = row[column];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new EnvironmentGuardError(`Unexpected result of the identity query "${label}": column "${column}" is not a non-negative integer.`);
  }
  return value;
}

function stringList(result: unknown, column: string, label: string): string[] {
  return rowsOf(result, label).map((row) => stringColumn(row, column, label));
}

/** Sends the eight read-only queries, in order, and validates the name and type of every column. Writes nothing. */
export async function collectIdentityFacts(client: PgClientLike): Promise<IdentityFacts> {
  const dataDirectory = stringColumn(singleRow(await client.query(IDENTITY_SQL.dataDirectory), 'data_directory'), 'data_directory', 'data_directory');
  const port = stringColumn(singleRow(await client.query(IDENTITY_SQL.port), 'port'), 'port', 'port');
  const defaultTransactionReadOnly = stringColumn(
    singleRow(await client.query(IDENTITY_SQL.defaultTransactionReadOnly), 'default_transaction_read_only'),
    'default_transaction_read_only',
    'default_transaction_read_only',
  );
  const currentUser = stringColumn(singleRow(await client.query(IDENTITY_SQL.currentUser), 'current_user'), 'current_user_name', 'current_user');
  const isSuperuser = booleanColumn(singleRow(await client.query(IDENTITY_SQL.isSuperuser), 'rolsuper'), 'is_superuser', 'rolsuper');
  const databases = rowsOf(await client.query(IDENTITY_SQL.databases), 'pg_database').map(
    (row): DatabaseFact => ({ name: stringColumn(row, 'datname', 'pg_database'), isTemplate: booleanColumn(row, 'datistemplate', 'pg_database') }),
  );
  const roles = stringList(await client.query(IDENTITY_SQL.roles), 'rolname', 'pg_roles');
  const userTableCount = integerColumn(singleRow(await client.query(IDENTITY_SQL.userTables), 'user_tables'), 'user_table_count', 'user_tables');
  return { dataDirectory, port, defaultTransactionReadOnly, currentUser, isSuperuser, databases, roles, userTableCount };
}

/** Throws `EnvironmentGuardError` unless the server that answered is provably the fresh, disposable one this run started. Pure: it reads `facts` and `expected` only. */
export function assertServerIdentity(facts: IdentityFacts, expected: ExpectedIdentity): void {
  assertServerDataDirectory(facts.dataDirectory, expected.dataDir);
  if (facts.port !== String(expected.port)) {
    throw new EnvironmentGuardError(`The server that answered reports port ${facts.port}, not the expected ${String(expected.port)}; refusing to create anything.`);
  }
  if (facts.currentUser !== expected.superuser) {
    throw new EnvironmentGuardError('The login of the connection is not the expected bootstrap superuser; refusing to create anything.');
  }
  if (!facts.isSuperuser) {
    throw new EnvironmentGuardError('The login of the connection is not a superuser (rolsuper is false); refusing to create anything.');
  }
  if (facts.defaultTransactionReadOnly !== 'off') {
    throw new EnvironmentGuardError(
      `default_transaction_read_only is "${facts.defaultTransactionReadOnly}" on this connection, not "off" (a PGOPTIONS or a server setting would make CREATE DATABASE fail); refusing to create anything.`,
    );
  }
  // Databases: the observed set must EQUAL {postgres, template0, template1} (order-independent, no duplicates, no subset).
  const databaseNames = facts.databases.map((database) => database.name);
  const unexpectedDatabases = databaseNames.filter((name) => !ALLOWED_DATABASES.includes(name));
  if (unexpectedDatabases.length > 0) {
    throw new EnvironmentGuardError(`The server is not fresh: it has databases other than ${ALLOWED_DATABASES.join(', ')} (${unexpectedDatabases.join(', ')}); refusing to create anything.`);
  }
  const missingDatabases = ALLOWED_DATABASES.filter((name) => !databaseNames.includes(name));
  if (missingDatabases.length > 0) {
    throw new EnvironmentGuardError(`The server is not a fresh cluster: the databases ${ALLOWED_DATABASES.join(', ')} must all exist and these are missing (${missingDatabases.join(', ')}); refusing to create anything.`);
  }
  if (databaseNames.length !== ALLOWED_DATABASES.length) {
    throw new EnvironmentGuardError('The server reports duplicate database names; refusing to create anything.');
  }
  for (const database of facts.databases) {
    if (database.isTemplate !== EXPECTED_DATABASE_IS_TEMPLATE[database.name]) {
      throw new EnvironmentGuardError(
        `The database ${database.name} has datistemplate=${String(database.isTemplate)}, not the expected ${String(EXPECTED_DATABASE_IS_TEMPLATE[database.name])}; refusing to create anything.`,
      );
    }
  }
  // Roles: the observed non-`pg_*` roles must EQUAL [bootstrap superuser] (order-independent).
  const unexpectedRoles = facts.roles.filter((name) => name !== expected.superuser);
  if (unexpectedRoles.length > 0) {
    throw new EnvironmentGuardError(`The server is not fresh: it has roles other than the bootstrap superuser (${unexpectedRoles.join(', ')}); refusing to create anything.`);
  }
  if (facts.roles.length !== 1) {
    throw new EnvironmentGuardError(`The server is not a fresh cluster: exactly one non-pg_ role (the bootstrap superuser) was expected, found ${String(facts.roles.length)}; refusing to create anything.`);
  }
  if (facts.userTableCount !== 0) {
    throw new EnvironmentGuardError(`The server is not fresh: the database postgres has ${String(facts.userTableCount)} user table(s); refusing to create anything.`);
  }
}

/** The main operation succeeded but the connection could not be closed afterwards: the database WAS created, and the failure is reported, not swallowed. */
export class ClientCloseError extends Error {
  /** The error `end()` raised. */
  readonly closeError: unknown;
  constructor(closeError: unknown) {
    super(`The identity-check client could not be closed after CREATE DATABASE succeeded: ${sanitizeText(describeError(closeError), 300)}`);
    this.name = 'ClientCloseError';
    this.closeError = closeError;
  }
}

const quoteIdentifier = (name: string): string => `"${name.replace(/"/g, '""')}"`;

/**
 * connect → eight read-only queries → `assertServerIdentity` → `CREATE DATABASE`, all on `client`, which is always closed. `CREATE DATABASE` is sent only if every check passed: there is
 * exactly one statement that creates, and it is the last one. The name is validated BEFORE the client is touched.
 *
 * @param onCloseError receives a failure of `end()` when the main operation had ALREADY failed (secondary information). If it throws, that never replaces the main error.
 */
export async function createDatabaseOnVerifiedServer(
  client: PgClientLike,
  expected: ExpectedIdentity,
  databaseName: string,
  onCloseError: (closeError: unknown) => void,
): Promise<void> {
  if (!TESTING_DB_NAME.test(databaseName)) {
    throw new EnvironmentGuardError('The database to create must match saas_inventory_verify* or saas_inventory_test*.');
  }
  let failed = false;
  let primary: unknown;
  try {
    await client.connect();
    const facts = await collectIdentityFacts(client);
    assertServerIdentity(facts, expected);
    await client.query(`CREATE DATABASE ${quoteIdentifier(databaseName)}`);
  } catch (error) {
    failed = true;
    primary = error;
  }
  try {
    await client.end();
  } catch (closeError) {
    if (!failed) throw new ClientCloseError(closeError);
    try {
      onCloseError(closeError);
    } catch {
      // reporting the secondary failure must never replace the main one
    }
  }
  if (failed) throw primary;
}
