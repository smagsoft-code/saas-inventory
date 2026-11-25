import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedDemoTenant } from './demo-tenant';

/**
 * F19-RESET-GUARD (U3) — `seedDemoTenant()` (used by `db:seed` and by `db:reset-demo`) must refuse an environment that names the isolated
 * FASE 19 server BEFORE its first connection, so that no tenant row and no tenant-scoped row can be written there.
 *
 * No database, no connection: `postgres`, `drizzle-orm/postgres-js` and the tenant-transaction helper are replaced by doubles that record
 * their calls. Every value below is a placeholder.
 */

const { postgresMock, drizzleMock, withTenantTransactionMock } = vi.hoisted(() => ({
  postgresMock: vi.fn(),
  drizzleMock: vi.fn(),
  withTenantTransactionMock: vi.fn(),
}));
vi.mock('postgres', () => ({ default: postgresMock }));
vi.mock('drizzle-orm/postgres-js', () => ({ drizzle: drizzleMock }));
vi.mock('../../apps/api/src/database/tenant-context', () => ({ withTenantTransaction: withTenantTransactionMock }));

const url = (port: string, user = 'postgres', db = 'saas_inventory_verify'): string => `postgresql://${user}:placeholder-pw@127.0.0.1:${port}/${db}`;
const F19_URL = (user: string): string => url('55460', user, 'saas_inventory_f19_test');

/** Every variable the veto reads, plus the bootstrap alias: all start absent in each test. */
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
] as const;

let saved: Record<string, string | undefined>;
const client = { end: vi.fn(async () => undefined) };
const tx = { select: () => ({ from: () => ({ where: async () => [{ id: 'user-1' }] }) }) };
const db = { select: () => ({ from: () => ({ where: async () => [{ id: 'tenant-1' }] }) }) };

beforeEach(() => {
  saved = Object.fromEntries(MANAGED.map((name) => [name, process.env[name]]));
  for (const name of MANAGED) delete process.env[name];
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  client.end.mockClear();
  postgresMock.mockReset();
  postgresMock.mockImplementation(() => client);
  drizzleMock.mockReset();
  drizzleMock.mockImplementation(() => db);
  withTenantTransactionMock.mockReset();
  withTenantTransactionMock.mockImplementation(async (_tenantId: string, fn: (transaction: typeof tx) => Promise<unknown>) => fn(tx));
});

afterEach(() => {
  for (const name of MANAGED) {
    const value = saved[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  vi.restoreAllMocks();
});

function setEnv(values: Record<string, string>): void {
  for (const [name, value] of Object.entries(values)) process.env[name] = value;
}

const ALLOWED = { MIGRATOR_BOOTSTRAP_DATABASE_URL: url('55450'), DATABASE_URL: url('55450', 'app_tenant') };

interface Failure {
  name: string;
  message: string;
  variable?: string;
}

/** Runs `seedDemoTenant()` and returns what it rejected with (compared by name and variable, never by class identity). */
async function failure(): Promise<Failure> {
  try {
    await seedDemoTenant();
  } catch (error) {
    return error as Failure;
  }
  throw new Error('expected seedDemoTenant() to reject');
}

async function expectRefused(variable: string): Promise<void> {
  const error = await failure();
  expect(error.name).toBe('TargetGuardError');
  expect(error.variable).toBe(variable);
  expect(postgresMock).not.toHaveBeenCalled();
  expect(drizzleMock).not.toHaveBeenCalled();
  expect(withTenantTransactionMock).not.toHaveBeenCalled();
  expect(client.end).not.toHaveBeenCalled();
}

describe('the neutral veto module is importable from the database package', () => {
  it('exposes assertDestructiveResetAllowed and the F19 target', async () => {
    const neutral = await import('../../apps/api/src/database/f19-reset-veto');
    expect(typeof neutral.assertDestructiveResetAllowed).toBe('function');
    expect(neutral.F19_TARGET.port).toBe('55460');
  });
});

describe('seedDemoTenant — the F19 reset veto runs before any connection', () => {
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
    setEnv({ MIGRATOR_INCREMENTAL_DATABASE_URL: F19_URL('some_login') });
    delete process.env['APP_PLATFORM_DATABASE_URL'];
    await expectRefused('MIGRATOR_INCREMENTAL_DATABASE_URL');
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

  it('accepts an allowed destination (port 55450): it goes on to its first connection and seeds through both destinations', async () => {
    setEnv(ALLOWED);
    await expect(seedDemoTenant()).resolves.toBeUndefined();
    expect(postgresMock).toHaveBeenCalledTimes(1);
    expect(postgresMock.mock.calls[0]?.[0]).toBe(ALLOWED.MIGRATOR_BOOTSTRAP_DATABASE_URL);
    expect(drizzleMock).toHaveBeenCalledTimes(1);
    expect(withTenantTransactionMock).toHaveBeenCalledTimes(1);
    expect(withTenantTransactionMock.mock.calls[0]?.[0]).toBe('tenant-1');
    expect(client.end).toHaveBeenCalledTimes(1);
  });

  it('keeps the configuration error for an allowed environment without a bootstrap URL, before any client is created', async () => {
    setEnv({ DATABASE_URL: url('55450', 'app_tenant') });
    const error = await failure();
    expect(error.name).toBe('MissingEnvVarError');
    expect(error.message).toContain('MIGRATOR_BOOTSTRAP_DATABASE_URL');
    expect(postgresMock).not.toHaveBeenCalled();
    expect(withTenantTransactionMock).not.toHaveBeenCalled();
  });
});

describe('seedDemoTenant — static wiring', () => {
  const stripComments = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const source = stripComments(readFileSync(fileURLToPath(new URL('./demo-tenant.ts', import.meta.url)), 'utf8'));
  const body = source.slice(source.indexOf('export async function seedDemoTenant(): Promise<void> {'));

  it('imports the veto from the neutral module in apps/api/src/database, not from a test directory', () => {
    expect(source).toContain("import { assertDestructiveResetAllowed } from '../../apps/api/src/database/f19-reset-veto';");
    expect(source).not.toMatch(/from\s+['"][^'"]*\/test\//);
  });

  it('calls the veto with process.env as the first statement of seedDemoTenant(), before upsertDemoTenant() and any seed step', () => {
    expect(body.startsWith('export async function seedDemoTenant(): Promise<void> {')).toBe(true);
    const statements = body.split('\n').slice(1).map((line) => line.trim()).filter((line) => line !== '');
    expect(statements[0]).toBe('assertDestructiveResetAllowed(process.env);');
    const veto = body.indexOf('assertDestructiveResetAllowed(process.env);');
    for (const later of ['upsertDemoTenant()', 'seedTenantScopedData(']) expect(body.indexOf(later), later).toBeGreaterThan(veto);
  });
});
