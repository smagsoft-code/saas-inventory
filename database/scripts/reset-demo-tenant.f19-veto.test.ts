import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TENANT_TABLES_CHILDREN_FIRST } from '../../apps/api/src/database/tenant-tables';

/**
 * F19-RESET-GUARD (U3) — `db:reset-demo` must refuse an environment that names the isolated FASE 19 server BEFORE its first connection and
 * before any DELETE, and a refusal must leave through the script's own `.catch` (exit code 1) and `.finally` (the app_tenant client is closed).
 *
 * The script runs `resetDemoTenant()` when it is imported, so each test imports a fresh copy and waits for its `.finally`
 * (`closePostgresClient`). No database, no connection: `postgres`, `drizzle-orm/postgres-js`, the app_tenant client module and
 * `seedDemoTenant` are replaced by doubles that record their calls. Every value below is a placeholder.
 */

const { postgresMock, drizzleMock, closePostgresClientMock, seedDemoTenantMock } = vi.hoisted(() => ({
  postgresMock: vi.fn(),
  drizzleMock: vi.fn(),
  closePostgresClientMock: vi.fn(),
  seedDemoTenantMock: vi.fn(),
}));
vi.mock('postgres', () => ({ default: postgresMock }));
vi.mock('drizzle-orm/postgres-js', () => ({ drizzle: drizzleMock }));
vi.mock('../../apps/api/src/database/client', () => ({ closePostgresClient: closePostgresClientMock }));
vi.mock('../seeds/demo-tenant', () => ({ seedDemoTenant: seedDemoTenantMock }));

const url = (port: string, user = 'postgres', db = 'saas_inventory_verify'): string => `postgresql://${user}:placeholder-pw@127.0.0.1:${port}/${db}`;
const F19_URL = (user: string): string => url('55460', user, 'saas_inventory_f19_test');

const MANAGED = [
  'TEST_DB_PROFILE',
  'TEST_MIGRATOR_DATABASE_URL',
  'TEST_APP_TENANT_DATABASE_URL',
  'TEST_APP_PLATFORM_DATABASE_URL',
  'TEST_APP_PUBLIC_RESOLVER_DATABASE_URL',
  'TEST_APP_IMPORT_WORKER_DATABASE_URL',
  'TEST_APP_EVENT_PROCESSOR_DATABASE_URL',
  'DATABASE_URL',
  'APP_TENANT_DATABASE_URL',
  'APP_PLATFORM_DATABASE_URL',
  'APP_PUBLIC_RESOLVER_DATABASE_URL',
  'APP_IMPORT_WORKER_DATABASE_URL',
  'APP_EVENT_PROCESSOR_DATABASE_URL',
  'MIGRATOR_DATABASE_URL',
  'MIGRATOR_BOOTSTRAP_DATABASE_URL',
  'MIGRATOR_INCREMENTAL_DATABASE_URL',
  'RESET_DEMO_DEBUG_ACTIVE_RESOURCES',
] as const;

let saved: Record<string, string | undefined>;
let savedExitCode: typeof process.exitCode;
let consoleError: ReturnType<typeof vi.spyOn>;
const client = { end: vi.fn(async () => undefined) };
const deleteWhere = vi.fn(async () => undefined);
const tx = { delete: vi.fn(() => ({ where: deleteWhere })) };
let tenantRows: Array<{ id: string }>;
const db = {
  select: () => ({ from: () => ({ where: async () => tenantRows }) }),
  transaction: async (fn: (transaction: typeof tx) => Promise<void>) => fn(tx),
};

beforeEach(() => {
  saved = Object.fromEntries(MANAGED.map((name) => [name, process.env[name]]));
  for (const name of MANAGED) delete process.env[name];
  savedExitCode = process.exitCode;
  process.exitCode = undefined;
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  tenantRows = [{ id: 'tenant-1' }];
  client.end.mockClear();
  deleteWhere.mockClear();
  tx.delete.mockClear();
  postgresMock.mockReset();
  postgresMock.mockImplementation(() => client);
  drizzleMock.mockReset();
  drizzleMock.mockImplementation(() => db);
  closePostgresClientMock.mockReset();
  closePostgresClientMock.mockResolvedValue(undefined);
  seedDemoTenantMock.mockReset();
  seedDemoTenantMock.mockResolvedValue(undefined);
  vi.resetModules();
});

afterEach(() => {
  for (const name of MANAGED) {
    const value = saved[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  process.exitCode = savedExitCode;
  vi.restoreAllMocks();
});

function setEnv(values: Record<string, string>): void {
  for (const [name, value] of Object.entries(values)) process.env[name] = value;
}

const ALLOWED = { MIGRATOR_BOOTSTRAP_DATABASE_URL: url('55450'), DATABASE_URL: url('55450', 'app_tenant') };

/** Imports a fresh copy of the script (which runs `resetDemoTenant()` on load) and waits for its `.finally`. */
async function runScript(): Promise<void> {
  await import('./reset-demo-tenant');
  await vi.waitFor(() => {
    expect(closePostgresClientMock).toHaveBeenCalled();
  });
}

function reportedError(): { name?: string; variable?: string; message?: string } | undefined {
  const call = consoleError.mock.calls.find((args) => args[0] === 'Demo tenant reset failed:');
  return call?.[1] as { name?: string; variable?: string; message?: string } | undefined;
}

function expectNothingTouched(): void {
  expect(postgresMock).not.toHaveBeenCalled();
  expect(drizzleMock).not.toHaveBeenCalled();
  expect(tx.delete).not.toHaveBeenCalled();
  expect(deleteWhere).not.toHaveBeenCalled();
  expect(seedDemoTenantMock).not.toHaveBeenCalled();
  expect(client.end).not.toHaveBeenCalled();
}

/** A refusal leaves through `.catch` (exit code 1, the error reported) and `.finally` (the app_tenant client is closed, exactly once). */
async function expectRefused(variable: string): Promise<void> {
  await runScript();
  expect(process.exitCode).toBe(1);
  expect(reportedError()?.name).toBe('TargetGuardError');
  expect(reportedError()?.variable).toBe(variable);
  expectNothingTouched();
  expect(closePostgresClientMock).toHaveBeenCalledTimes(1);
}

describe('the neutral veto module is importable from the database package', () => {
  it('exposes assertDestructiveResetAllowed and the F19 target', async () => {
    const neutral = await import('../../apps/api/src/database/f19-reset-veto');
    expect(typeof neutral.assertDestructiveResetAllowed).toBe('function');
    expect(neutral.F19_TARGET.port).toBe('55460');
  });
});

describe('reset-demo — the F19 reset veto runs before any connection and before any DELETE', () => {
  it('refuses MIGRATOR_BOOTSTRAP_DATABASE_URL on the F19 port', async () => {
    setEnv({ ...ALLOWED, MIGRATOR_BOOTSTRAP_DATABASE_URL: F19_URL('f19_admin') });
    await expectRefused('MIGRATOR_BOOTSTRAP_DATABASE_URL');
  });

  it('refuses DATABASE_URL on the F19 port even when the bootstrap URL is allowed (the second, tenant-scoped destination)', async () => {
    setEnv({ ...ALLOWED, DATABASE_URL: F19_URL('app_tenant') });
    await expectRefused('DATABASE_URL');
  });

  it('refuses an inherited URL the command does not use, when it names the F19 port, with an allowed bootstrap URL', async () => {
    setEnv({ ...ALLOWED, APP_PLATFORM_DATABASE_URL: F19_URL('app_platform') });
    await expectRefused('APP_PLATFORM_DATABASE_URL');
  });

  it('refuses the deprecated MIGRATOR_DATABASE_URL alias on the F19 port', async () => {
    setEnv({ DATABASE_URL: url('55450', 'app_tenant'), MIGRATOR_DATABASE_URL: F19_URL('f19_admin') });
    await expectRefused('MIGRATOR_DATABASE_URL');
  });

  it('refuses the f19 profile even with allowed URLs', async () => {
    setEnv({ ...ALLOWED, TEST_DB_PROFILE: 'f19' });
    await expectRefused('TEST_DB_PROFILE');
  });

  it('runs before the configuration errors: a missing bootstrap URL does not mask the F19 refusal', async () => {
    setEnv({ DATABASE_URL: F19_URL('app_tenant') });
    await expectRefused('DATABASE_URL');
  });

  it('never prints a URL, user or password when it refuses', async () => {
    setEnv({ ...ALLOWED, MIGRATOR_BOOTSTRAP_DATABASE_URL: F19_URL('f19_admin') });
    await runScript();
    const text = JSON.stringify(consoleError.mock.calls.map((args) => args.map((arg) => (arg instanceof Error ? arg.message : String(arg)))));
    expect(text).not.toContain('placeholder-pw');
    expect(text).not.toContain('postgresql://');
    expect(text).not.toContain('f19_admin');
  });

  it('accepts an allowed destination when the demo tenant exists: connects through the bootstrap URL, deletes every table, then re-seeds', async () => {
    setEnv(ALLOWED);
    await runScript();
    expect(process.exitCode).toBeUndefined();
    expect(reportedError()).toBeUndefined();
    expect(postgresMock).toHaveBeenCalledTimes(2); // resolve the tenant, then delete its rows
    for (const call of postgresMock.mock.calls) expect(call[0]).toBe(ALLOWED.MIGRATOR_BOOTSTRAP_DATABASE_URL);
    expect(TENANT_TABLES_CHILDREN_FIRST.length).toBeGreaterThan(0);
    expect(tx.delete).toHaveBeenCalledTimes(TENANT_TABLES_CHILDREN_FIRST.length);
    expect(seedDemoTenantMock).toHaveBeenCalledTimes(1);
    expect(client.end).toHaveBeenCalledTimes(2);
    expect(closePostgresClientMock).toHaveBeenCalledTimes(1);
  });

  it('accepts an allowed destination when the demo tenant does not exist yet: no DELETE, only the seed', async () => {
    setEnv(ALLOWED);
    tenantRows = [];
    await runScript();
    expect(process.exitCode).toBeUndefined();
    expect(postgresMock).toHaveBeenCalledTimes(1);
    expect(tx.delete).not.toHaveBeenCalled();
    expect(seedDemoTenantMock).toHaveBeenCalledTimes(1);
    expect(closePostgresClientMock).toHaveBeenCalledTimes(1);
  });

  it('keeps the configuration error for an allowed environment without a bootstrap URL, through the same .catch and .finally', async () => {
    setEnv({ DATABASE_URL: url('55450', 'app_tenant') });
    await runScript();
    expect(process.exitCode).toBe(1);
    expect(reportedError()?.name).toBe('MissingEnvVarError');
    expect(reportedError()?.message).toContain('MIGRATOR_BOOTSTRAP_DATABASE_URL');
    expect(postgresMock).not.toHaveBeenCalled();
    expect(tx.delete).not.toHaveBeenCalled();
    expect(seedDemoTenantMock).not.toHaveBeenCalled();
    expect(closePostgresClientMock).toHaveBeenCalledTimes(1);
  });
});

describe('reset-demo — static wiring', () => {
  const stripComments = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const source = stripComments(readFileSync(fileURLToPath(new URL('./reset-demo-tenant.ts', import.meta.url)), 'utf8'));
  const body = source.slice(source.indexOf('export async function resetDemoTenant(): Promise<void> {'));

  it('imports the veto from the neutral module in apps/api/src/database, not from a test directory', () => {
    expect(source).toContain("import { assertDestructiveResetAllowed } from '../../apps/api/src/database/f19-reset-veto';");
    expect(source).not.toMatch(/from\s+['"][^'"]*\/test\//);
  });

  it('calls the veto with process.env as the first statement of resetDemoTenant(), before resolving the tenant, any connection, any DELETE or the seed', () => {
    expect(body.startsWith('export async function resetDemoTenant(): Promise<void> {')).toBe(true);
    const statements = body.split('\n').slice(1).map((line) => line.trim()).filter((line) => line !== '');
    expect(statements[0]).toBe('assertDestructiveResetAllowed(process.env);');
    const veto = body.indexOf('assertDestructiveResetAllowed(process.env);');
    for (const later of ['resolveDemoTenantId()', 'deleteAllTenantRows(', 'seedDemoTenant()']) expect(body.indexOf(later), later).toBeGreaterThan(veto);
  });

  it('runs the function from a module-level call with its own .catch and .finally(closePostgresClient)', () => {
    const tail = source.slice(source.lastIndexOf('resetDemoTenant()'));
    expect(tail).toMatch(/^resetDemoTenant\(\)\s*\.catch\(/);
    expect(tail).toContain('process.exitCode = 1;');
    expect(tail).toContain('.finally(');
    expect(tail).toContain('closePostgresClient()');
  });
});
