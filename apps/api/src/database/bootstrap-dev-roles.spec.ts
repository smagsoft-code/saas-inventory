import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TargetGuardError } from './f19-reset-veto';

/**
 * F19-RESET-GUARD (U2) — `bootstrap-dev-roles` must refuse an environment that names the isolated FASE 19 server BEFORE any
 * configuration lookup and before any connection, so that no `ALTER ROLE ... PASSWORD` is reachable.
 *
 * No database, no connection: `postgres` is replaced by a double that records its calls. The script runs `main()` when it is imported,
 * so each test imports a fresh copy and waits for it to finish through its observable effects (`process.exitCode`, the double's calls).
 * Every value below is a placeholder.
 */

const { postgresMock } = vi.hoisted(() => ({ postgresMock: vi.fn() }));
vi.mock('postgres', () => ({ default: postgresMock }));

interface SqlDouble {
  (...args: unknown[]): Promise<unknown[]>;
  unsafe: ReturnType<typeof vi.fn>;
  end: ReturnType<typeof vi.fn>;
}

function makeSqlDouble(): SqlDouble {
  const sql = vi.fn(async () => [{ quoted_password: "'placeholder'" }]) as unknown as SqlDouble;
  sql.unsafe = vi.fn(async () => []);
  sql.end = vi.fn(async () => undefined);
  return sql;
}

const url = (port: string, user = 'postgres', db = 'saas_inventory_verify'): string => `postgresql://${user}:placeholder-pw@127.0.0.1:${port}/${db}`;

const MANAGED = [
  'TEST_DB_PROFILE',
  'MIGRATOR_BOOTSTRAP_DATABASE_URL',
  'MIGRATOR_DATABASE_URL',
  'MIGRATOR_INCREMENTAL_DATABASE_URL',
  'DATABASE_URL',
  'APP_PLATFORM_DATABASE_URL',
  'APP_TENANT_PASSWORD',
  'APP_PLATFORM_PASSWORD',
  'APP_PUBLIC_RESOLVER_PASSWORD',
  'APP_EVENT_PROCESSOR_PASSWORD',
  'APP_IMPORT_WORKER_PASSWORD',
] as const;

let saved: Record<string, string | undefined>;
let savedExitCode: typeof process.exitCode;
let consoleError: ReturnType<typeof vi.spyOn>;
let sql: SqlDouble;

beforeEach(() => {
  saved = Object.fromEntries(MANAGED.map((name) => [name, process.env[name]]));
  for (const name of MANAGED) delete process.env[name];
  savedExitCode = process.exitCode;
  process.exitCode = undefined;
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  sql = makeSqlDouble();
  postgresMock.mockReset();
  postgresMock.mockImplementation(() => sql);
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

/** A complete, allowed configuration: a disposable pg-verify style destination and the three required role passwords. */
function allowedConfiguration(overrides: Record<string, string | undefined> = {}): void {
  const config: Record<string, string | undefined> = {
    MIGRATOR_BOOTSTRAP_DATABASE_URL: url('55450'),
    APP_TENANT_PASSWORD: 'placeholder-tenant',
    APP_PLATFORM_PASSWORD: 'placeholder-platform',
    APP_PUBLIC_RESOLVER_PASSWORD: 'placeholder-resolver',
    ...overrides,
  };
  for (const [name, value] of Object.entries(config)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

/** Imports a fresh copy of the script (which runs `main()` on load) and waits until it has either failed or closed its connection. */
async function runScript(): Promise<void> {
  await import('./bootstrap-dev-roles');
  await vi.waitFor(() => {
    expect(process.exitCode === 1 || sql.end.mock.calls.length > 0).toBe(true);
  });
}

function reportedError(): unknown {
  const call = consoleError.mock.calls.find((args) => args[0] === 'Failed to bootstrap dev role passwords:');
  return call?.[1];
}

describe('bootstrap-dev-roles — the F19 reset veto runs before any connection', () => {
  it('refuses MIGRATOR_BOOTSTRAP_DATABASE_URL on the F19 port: no client is created and no ALTER ROLE is reachable', async () => {
    allowedConfiguration({ MIGRATOR_BOOTSTRAP_DATABASE_URL: url('55460', 'f19_admin', 'saas_inventory_f19_test') });
    await runScript();
    expect(process.exitCode).toBe(1);
    const error = reportedError();
    // Compared by name: `vi.resetModules()` gives the imported script its own copy of the veto module, so `instanceof` against this file's copy would not hold.
    expect((error as Error).name).toBe('TargetGuardError');
    expect((error as TargetGuardError).variable).toBe('MIGRATOR_BOOTSTRAP_DATABASE_URL');
    expect(postgresMock).not.toHaveBeenCalled();
    expect(sql.unsafe).not.toHaveBeenCalled();
    expect(sql).not.toHaveBeenCalled();
  });

  it('refuses the deprecated MIGRATOR_DATABASE_URL alias on the F19 port too', async () => {
    allowedConfiguration({ MIGRATOR_BOOTSTRAP_DATABASE_URL: undefined, MIGRATOR_DATABASE_URL: url('55460', 'f19_admin', 'saas_inventory_f19_test') });
    await runScript();
    expect((reportedError() as TargetGuardError).variable).toBe('MIGRATOR_DATABASE_URL');
    expect(postgresMock).not.toHaveBeenCalled();
    expect(sql.unsafe).not.toHaveBeenCalled();
  });

  it('refuses an inherited application URL on the F19 port even when the migrator URL itself is allowed', async () => {
    allowedConfiguration({ DATABASE_URL: url('55460', 'app_tenant', 'saas_inventory_f19_test') });
    await runScript();
    expect((reportedError() as TargetGuardError).variable).toBe('DATABASE_URL');
    expect(postgresMock).not.toHaveBeenCalled();
    expect(sql.unsafe).not.toHaveBeenCalled();
  });

  it('refuses the f19 profile even with an allowed URL', async () => {
    allowedConfiguration({ TEST_DB_PROFILE: 'f19' });
    await runScript();
    expect((reportedError() as TargetGuardError).variable).toBe('TEST_DB_PROFILE');
    expect(postgresMock).not.toHaveBeenCalled();
    expect(sql.unsafe).not.toHaveBeenCalled();
  });

  it('runs before the configuration errors: a missing password does not mask the F19 refusal', async () => {
    allowedConfiguration({ MIGRATOR_BOOTSTRAP_DATABASE_URL: url('55460', 'f19_admin', 'saas_inventory_f19_test'), APP_TENANT_PASSWORD: undefined });
    await runScript();
    expect((reportedError() as Error).name).toBe('TargetGuardError');
    expect((reportedError() as TargetGuardError).variable).toBe('MIGRATOR_BOOTSTRAP_DATABASE_URL');
    expect(postgresMock).not.toHaveBeenCalled();
  });

  it('never prints a URL, user or password when it refuses', async () => {
    allowedConfiguration({ MIGRATOR_BOOTSTRAP_DATABASE_URL: url('55460', 'f19_admin', 'saas_inventory_f19_test') });
    await runScript();
    const text = JSON.stringify(consoleError.mock.calls.map((args) => args.map((arg) => (arg instanceof Error ? arg.message : String(arg)))));
    expect(text).not.toContain('placeholder-pw');
    expect(text).not.toContain('postgresql://');
    expect(text).not.toContain('f19_admin');
  });

  it('accepts an allowed destination: it connects once with that URL and sets the three required passwords', async () => {
    allowedConfiguration();
    await runScript();
    expect(process.exitCode).toBeUndefined();
    expect(postgresMock).toHaveBeenCalledTimes(1);
    expect(postgresMock.mock.calls[0]?.[0]).toBe(url('55450'));
    const statements = sql.unsafe.mock.calls.map((args) => String(args[0]));
    expect(statements).toHaveLength(3);
    expect(statements[0]).toMatch(/^ALTER ROLE "app_tenant" WITH PASSWORD /);
    expect(statements[1]).toMatch(/^ALTER ROLE "app_platform" WITH PASSWORD /);
    expect(statements[2]).toMatch(/^ALTER ROLE "app_public_resolver" WITH PASSWORD /);
    expect(sql.end).toHaveBeenCalledTimes(1);
  });

  it('keeps the configuration errors for an allowed environment: a missing bootstrap URL, then a missing password', async () => {
    allowedConfiguration({ MIGRATOR_BOOTSTRAP_DATABASE_URL: undefined });
    await runScript();
    expect(process.exitCode).toBe(1);
    expect((reportedError() as Error).name).toBe('MissingEnvVarError');
    expect((reportedError() as Error).message).toContain('MIGRATOR_BOOTSTRAP_DATABASE_URL');
    expect(postgresMock).not.toHaveBeenCalled();

    vi.resetModules();
    process.exitCode = undefined;
    consoleError.mockClear();
    allowedConfiguration({ APP_TENANT_PASSWORD: undefined });
    await runScript();
    expect((reportedError() as Error).name).toBe('MissingEnvVarError');
    expect((reportedError() as Error).message).toContain('APP_TENANT_PASSWORD');
    expect(sql.unsafe).not.toHaveBeenCalled();
  });
});

describe('bootstrap-dev-roles — static wiring', () => {
  const stripComments = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const source = stripComments(readFileSync(join(__dirname, 'bootstrap-dev-roles.ts'), 'utf8'));
  const body = source.slice(source.indexOf('async function main(): Promise<void> {'));

  it('imports the veto from the neutral module, not from test/', () => {
    expect(source).toContain("import { assertDestructiveResetAllowed } from './f19-reset-veto';");
    expect(source).not.toMatch(/['"][^'"]*\/test\//);
  });

  it('calls the veto with process.env as the first statement of main(), before any lookup, client or ALTER ROLE', () => {
    expect(body.startsWith('async function main(): Promise<void> {')).toBe(true);
    const statements = body.split('\n').slice(1).map((line) => line.trim()).filter((line) => line !== '');
    expect(statements[0]).toBe('assertDestructiveResetAllowed(process.env);');
    const veto = body.indexOf('assertDestructiveResetAllowed(process.env);');
    expect(veto).toBeGreaterThan(-1);
    for (const later of ['getBootstrapDatabaseUrl()', 'getRequiredEnvVar(', 'getOptionalEnvVar(', 'postgres(migratorUrl', 'ALTER ROLE']) {
      expect(body.indexOf(later), later).toBeGreaterThan(veto);
    }
  });

  it('opens its only client and runs its only ALTER ROLE inside main()', () => {
    const outside = source.slice(0, source.indexOf('async function main(): Promise<void> {'));
    expect(outside).not.toMatch(/\bpostgres\s*\(/);
    expect(outside).not.toMatch(/ALTER ROLE/);
    expect([...source.matchAll(/^main\(\)/gm)]).toHaveLength(1); // the one invocation, at module level
  });
});
