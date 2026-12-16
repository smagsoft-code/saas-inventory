import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * F19-RESET-GUARD (U4) — `seed:platform-admin` must refuse an environment that names the isolated FASE 19 server BEFORE it reads its own
 * configuration, computes the Argon2 hash or creates a client, so that no SuperAdmin row can be inserted, overwritten or reactivated there.
 *
 * The script runs `seedPlatformAdmin()` when it is imported, so each test imports a fresh copy and waits for its observable outcome
 * (`process.exitCode` for a failure, the client being closed for a success). No database, no connection: `postgres`,
 * `drizzle-orm/postgres-js` and `argon2` are replaced by doubles that record their calls. These doubles do not show a real connection or a
 * real write. Every value below is a placeholder.
 */

const { postgresMock, drizzleMock, hashMock, enableMock, changeMock } = vi.hoisted(() => ({
  postgresMock: vi.fn(),
  drizzleMock: vi.fn(),
  hashMock: vi.fn(),
  enableMock: vi.fn(),
  changeMock: vi.fn(),
}));
vi.mock('postgres', () => ({ default: postgresMock }));
vi.mock('drizzle-orm/postgres-js', () => ({ drizzle: drizzleMock }));
vi.mock('argon2', () => ({ hash: hashMock, argon2id: 2 }));
// B1b: the lifecycle transaction functions are exercised for real in apps/api (unit spec + PostgreSQL integration); here they are doubles so
// this file keeps proving only the seed's own wiring (veto first, refusal without the flag, one transaction, no secret printed).
vi.mock('../../apps/api/src/auth/platform-admin-lifecycle/platform-admin-lifecycle.core', () => ({
  enablePlatformAdminInTx: enableMock,
  changePlatformAdminPasswordInTx: changeMock,
}));

const url = (port: string, user = 'app_platform', db = 'saas_inventory_verify'): string => `postgresql://${user}:placeholder-pw@127.0.0.1:${port}/${db}`;
const F19_URL = (user: string): string => url('55460', user, 'saas_inventory_f19_test');

const ADMIN_PASSWORD = 'placeholder-admin-password';
const HASH = 'hashed-placeholder';

/** Every variable the veto reads, plus the ones this seed reads. All start absent in each test. */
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
  'PLATFORM_ADMIN_EMAIL',
  'PLATFORM_ADMIN_PASSWORD',
  'PLATFORM_ADMIN_FULL_NAME',
  'PLATFORM_ADMIN_REENABLE',
  'ARGON2_MEMORY_COST_KIB',
  'ARGON2_TIME_COST',
  'ARGON2_PARALLELISM',
] as const;

let saved: Record<string, string | undefined>;
let savedExitCode: typeof process.exitCode;
let consoleError: ReturnType<typeof vi.spyOn>;
let existingRows: Array<{ id: string; status?: string }>;
const txMarker = { tx: true };
const transactionMock = vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(txMarker));
const client = { end: vi.fn(async () => undefined) };
const selectWhere = vi.fn(async () => existingRows);
const updateWhere = vi.fn(async () => undefined);
const setMock = vi.fn((_values: Record<string, unknown>) => ({ where: updateWhere }));
const insertValues = vi.fn(async (_values: Record<string, unknown>) => undefined);
const db = {
  select: () => ({ from: () => ({ where: selectWhere }) }),
  update: () => ({ set: setMock }),
  insert: () => ({ values: insertValues }),
  transaction: transactionMock,
};

beforeEach(() => {
  saved = Object.fromEntries(MANAGED.map((name) => [name, process.env[name]]));
  for (const name of MANAGED) delete process.env[name];
  savedExitCode = process.exitCode;
  process.exitCode = undefined;
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  existingRows = [];
  client.end.mockClear();
  selectWhere.mockClear();
  updateWhere.mockClear();
  setMock.mockClear();
  insertValues.mockClear();
  transactionMock.mockClear();
  enableMock.mockReset();
  enableMock.mockResolvedValue({ changed: true });
  changeMock.mockReset();
  changeMock.mockResolvedValue({ revokedRefreshTokens: 2, endedSupportSessions: 1 });
  postgresMock.mockReset();
  postgresMock.mockImplementation(() => client);
  drizzleMock.mockReset();
  drizzleMock.mockImplementation(() => db);
  hashMock.mockReset();
  hashMock.mockResolvedValue(HASH);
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

/** A complete configuration for an allowed destination (port 55450). */
const ALLOWED = { APP_PLATFORM_DATABASE_URL: url('55450'), PLATFORM_ADMIN_EMAIL: 'root@example.com', PLATFORM_ADMIN_PASSWORD: ADMIN_PASSWORD };

/** Imports a fresh copy of the script (which runs `seedPlatformAdmin()` on load) and waits for the outcome. */
async function runScript(outcome: 'failure' | 'success'): Promise<void> {
  await import('./platform-admin');
  await vi.waitFor(() => {
    if (outcome === 'failure') expect(process.exitCode).toBe(1);
    else expect(client.end).toHaveBeenCalled();
  });
}

function reportedError(): { name?: string; variable?: string; message?: string } | undefined {
  const call = consoleError.mock.calls.find((args) => args[0] === 'Seeding platform admin failed:');
  return call?.[1] as { name?: string; variable?: string; message?: string } | undefined;
}

function expectNothingTouched(): void {
  expect(postgresMock).not.toHaveBeenCalled();
  expect(drizzleMock).not.toHaveBeenCalled();
  expect(hashMock).not.toHaveBeenCalled();
  expect(selectWhere).not.toHaveBeenCalled();
  expect(setMock).not.toHaveBeenCalled();
  expect(updateWhere).not.toHaveBeenCalled();
  expect(insertValues).not.toHaveBeenCalled();
  expect(client.end).not.toHaveBeenCalled();
}

async function expectRefused(variable: string): Promise<void> {
  await runScript('failure');
  expect(reportedError()?.name).toBe('TargetGuardError');
  expect(reportedError()?.variable).toBe(variable);
  expectNothingTouched();
}

describe('the neutral veto module is importable from the database package', () => {
  it('exposes assertDestructiveResetAllowed and the F19 target', async () => {
    const neutral = await import('../../apps/api/src/database/f19-reset-veto');
    expect(typeof neutral.assertDestructiveResetAllowed).toBe('function');
    expect(neutral.F19_TARGET.port).toBe('55460');
  });
});

describe('seed:platform-admin — the F19 reset veto runs before configuration, hash and connection', () => {
  it('refuses APP_PLATFORM_DATABASE_URL on the F19 port', async () => {
    setEnv({ ...ALLOWED, APP_PLATFORM_DATABASE_URL: F19_URL('app_platform') });
    await expectRefused('APP_PLATFORM_DATABASE_URL');
  });

  it.each(['DATABASE_URL', 'MIGRATOR_BOOTSTRAP_DATABASE_URL', 'MIGRATOR_DATABASE_URL', 'APP_TENANT_DATABASE_URL'])(
    'refuses the inherited variable %s when it names the F19 port, with an allowed APP_PLATFORM_DATABASE_URL',
    async (name) => {
      setEnv({ ...ALLOWED, [name]: F19_URL('some_user') });
      await expectRefused(name);
    },
  );

  it('refuses the f19 profile even with allowed URLs', async () => {
    setEnv({ ...ALLOWED, TEST_DB_PROFILE: 'f19' });
    await expectRefused('TEST_DB_PROFILE');
  });

  it('runs before the configuration errors: missing admin variables and a weak password do not mask the F19 refusal', async () => {
    setEnv({ APP_PLATFORM_DATABASE_URL: F19_URL('app_platform') });
    await expectRefused('APP_PLATFORM_DATABASE_URL');

    vi.resetModules();
    process.exitCode = undefined;
    consoleError.mockClear();
    setEnv({ APP_PLATFORM_DATABASE_URL: F19_URL('app_platform'), PLATFORM_ADMIN_EMAIL: 'root@example.com', PLATFORM_ADMIN_PASSWORD: 'short' });
    await expectRefused('APP_PLATFORM_DATABASE_URL');
  });

  it('never prints a URL, user or password when it refuses', async () => {
    setEnv({ ...ALLOWED, APP_PLATFORM_DATABASE_URL: F19_URL('app_platform') });
    await runScript('failure');
    const text = JSON.stringify(consoleError.mock.calls.map((args) => args.map((arg) => (arg instanceof Error ? arg.message : String(arg)))));
    expect(text).not.toContain('placeholder-pw');
    expect(text).not.toContain(ADMIN_PASSWORD);
    expect(text).not.toContain('postgresql://');
    expect(text).not.toContain('saas_inventory_f19_test');
  });
});

describe('seed:platform-admin — behaviour with an allowed destination (doubles only: no real connection, no real write)', () => {
  it('creates a new administrator: hash with the default costs, one INSERT, no UPDATE, client closed', async () => {
    setEnv({ ...ALLOWED, PLATFORM_ADMIN_EMAIL: '  Root@Example.COM ' });
    await runScript('success');
    expect(process.exitCode).toBeUndefined();
    expect(reportedError()).toBeUndefined();
    expect(hashMock).toHaveBeenCalledTimes(1);
    expect(hashMock.mock.calls[0]).toEqual([ADMIN_PASSWORD, { type: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 }]);
    expect(postgresMock).toHaveBeenCalledTimes(1);
    expect(postgresMock.mock.calls[0]).toEqual([ALLOWED.APP_PLATFORM_DATABASE_URL, { max: 1 }]);
    expect(selectWhere).toHaveBeenCalledTimes(1);
    expect(insertValues).toHaveBeenCalledTimes(1);
    const inserted = insertValues.mock.calls[0]?.[0] ?? {};
    expect(inserted).toMatchObject({ email: 'root@example.com', passwordHash: HASH, fullName: 'Platform Administrator' });
    expect(typeof inserted['id']).toBe('string');
    expect(setMock).not.toHaveBeenCalled();
    expect(client.end).toHaveBeenCalledTimes(1);
  });

  it('updates an ACTIVE existing administrator in ONE transaction: password change (epoch + revocations) only, no enable, no INSERT, client closed', async () => {
    setEnv({ ...ALLOWED, PLATFORM_ADMIN_FULL_NAME: 'Placeholder Admin' });
    existingRows = [{ id: 'admin-1', status: 'active' }];
    await runScript('success');
    expect(process.exitCode).toBeUndefined();
    expect(hashMock).toHaveBeenCalledTimes(1);
    expect(transactionMock).toHaveBeenCalledTimes(1);
    expect(enableMock).not.toHaveBeenCalled();
    expect(changeMock).toHaveBeenCalledTimes(1);
    expect(changeMock).toHaveBeenCalledWith(txMarker, { adminId: 'admin-1', passwordHash: HASH, fullName: 'Placeholder Admin' });
    expect(setMock).not.toHaveBeenCalled();
    expect(insertValues).not.toHaveBeenCalled();
    expect(client.end).toHaveBeenCalledTimes(1);
  });

  it.each(['disabled', 'suspended'])('a %s administrator is NOT silently re-enabled: refused, nothing written, client closed', async (status) => {
    setEnv(ALLOWED);
    existingRows = [{ id: 'admin-1', status }];
    await runScript('failure');
    expect(reportedError()?.message).toContain('PLATFORM_ADMIN_REENABLE=true');
    expect(transactionMock).not.toHaveBeenCalled();
    expect(enableMock).not.toHaveBeenCalled();
    expect(changeMock).not.toHaveBeenCalled();
    expect(setMock).not.toHaveBeenCalled();
    expect(insertValues).not.toHaveBeenCalled();
    expect(client.end).toHaveBeenCalledTimes(1);
  });

  it('PLATFORM_ADMIN_REENABLE=true re-enables a disabled administrator in the SAME transaction, enable first, then the password change', async () => {
    setEnv({ ...ALLOWED, PLATFORM_ADMIN_REENABLE: 'true' });
    existingRows = [{ id: 'admin-1', status: 'disabled' }];
    await runScript('success');
    expect(process.exitCode).toBeUndefined();
    expect(transactionMock).toHaveBeenCalledTimes(1);
    expect(enableMock).toHaveBeenCalledWith(txMarker, { adminId: 'admin-1' });
    expect(changeMock).toHaveBeenCalledTimes(1);
    expect(enableMock.mock.invocationCallOrder[0]).toBeLessThan(changeMock.mock.invocationCallOrder[0] ?? 0);
  });

  it('a failure inside the transaction (e.g. the last-admin invariant) exits with 1 and prints neither the password nor the hash', async () => {
    setEnv({ ...ALLOWED, PLATFORM_ADMIN_REENABLE: 'true' });
    existingRows = [{ id: 'admin-1', status: 'disabled' }];
    enableMock.mockRejectedValueOnce(new Error('placeholder invariant failure'));
    await runScript('failure');
    expect(reportedError()?.message).toBe('placeholder invariant failure');
    expect(changeMock).not.toHaveBeenCalled();
    const logged = JSON.stringify([...vi.mocked(console.log).mock.calls, ...consoleError.mock.calls.map((c) => c.map((x) => (x instanceof Error ? x.message : String(x))))]);
    expect(logged).not.toContain(ADMIN_PASSWORD);
    expect(logged).not.toContain(HASH);
  });

  it('a failing query leaves with exit code 1 and still closes the client (the finally block)', async () => {
    setEnv(ALLOWED);
    selectWhere.mockRejectedValueOnce(new Error('placeholder query failure'));
    await runScript('failure');
    expect(reportedError()?.message).toBe('placeholder query failure');
    expect(client.end).toHaveBeenCalledTimes(1);
    expect(insertValues).not.toHaveBeenCalled();
    expect(setMock).not.toHaveBeenCalled();
  });
});

describe('seed:platform-admin — configuration and validation errors are preserved for an allowed environment', () => {
  it.each(['PLATFORM_ADMIN_EMAIL', 'PLATFORM_ADMIN_PASSWORD'])('a missing %s is a MissingEnvVarError before any hash or client', async (name) => {
    setEnv(ALLOWED);
    delete process.env[name];
    await runScript('failure');
    expect(reportedError()?.name).toBe('MissingEnvVarError');
    expect(reportedError()?.message).toContain(name);
    expect(hashMock).not.toHaveBeenCalled();
    expect(postgresMock).not.toHaveBeenCalled();
  });

  it('a password shorter than 12 characters is refused before any hash or client', async () => {
    setEnv({ ...ALLOWED, PLATFORM_ADMIN_PASSWORD: 'short-11-ch' });
    await runScript('failure');
    expect(reportedError()?.message).toContain('at least 12 characters');
    expect(reportedError()?.name).not.toBe('TargetGuardError');
    expect(hashMock).not.toHaveBeenCalled();
    expect(postgresMock).not.toHaveBeenCalled();
  });

  it('a missing APP_PLATFORM_DATABASE_URL is still reported after the hash, before any client', async () => {
    setEnv({ PLATFORM_ADMIN_EMAIL: 'root@example.com', PLATFORM_ADMIN_PASSWORD: ADMIN_PASSWORD });
    await runScript('failure');
    expect(reportedError()?.name).toBe('MissingEnvVarError');
    expect(reportedError()?.message).toContain('APP_PLATFORM_DATABASE_URL');
    expect(hashMock).toHaveBeenCalledTimes(1);
    expect(postgresMock).not.toHaveBeenCalled();
  });
});

describe('seed:platform-admin — static wiring', () => {
  const stripComments = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const source = stripComments(readFileSync(fileURLToPath(new URL('./platform-admin.ts', import.meta.url)), 'utf8'));
  const body = source.slice(source.indexOf('async function seedPlatformAdmin(): Promise<void> {'));

  it('imports the veto from the neutral module in apps/api/src/database, not from a test directory', () => {
    expect(source).toContain("import { assertDestructiveResetAllowed } from '../../apps/api/src/database/f19-reset-veto';");
    expect(source).not.toMatch(/from\s+['"][^'"]*\/test\//);
  });

  it('calls the veto with process.env as the first statement of seedPlatformAdmin(), before any configuration, hash, client or query', () => {
    expect(body.startsWith('async function seedPlatformAdmin(): Promise<void> {')).toBe(true);
    const statements = body.split('\n').slice(1).map((line) => line.trim()).filter((line) => line !== '');
    expect(statements[0]).toBe('assertDestructiveResetAllowed(process.env);');
    const veto = body.indexOf('assertDestructiveResetAllowed(process.env);');
    for (const later of ["getRequiredEnvVar('PLATFORM_ADMIN_EMAIL')", 'argon2.hash(', 'postgres(', 'db.select(', 'db.transaction(', 'db.insert(']) {
      expect(body.indexOf(later), later).toBeGreaterThan(veto);
    }
  });

  it('is started by a module-level call with its own .catch that sets the exit code', () => {
    const tail = source.slice(source.lastIndexOf('seedPlatformAdmin()'));
    expect(tail).toMatch(/^seedPlatformAdmin\(\)\.catch\(/);
    expect(tail).toContain('process.exitCode = 1;');
  });
});
