import { describe, expect, it, vi } from 'vitest';
import {
  assertDestructiveResetAllowed,
  assertTestDatabaseTargets,
  createConnectionUrlVerifier,
  F19_TARGET,
  F19_TEST_URL_ROLES,
  forceF19Profile,
  TargetGuardError,
  type TargetEnvironment,
} from './target-guard';
import * as neutral from '../../src/database/f19-reset-veto';

/**
 * Unit tests for the destination guard (FASE 19). No database, no connection, no I/O: every URL below is a placeholder
 * with a fake password. Written but NOT executed when they were added — run later, with authorization:
 *   pnpm --filter @saas-inventory/api test -- test/database/target-guard.spec.ts
 */

const url = (user: string, host: string = F19_TARGET.host, port: string = F19_TARGET.port, db: string = F19_TARGET.database, suffix = ''): string =>
  `postgresql://${user}:placeholder-pw@${host}:${port}/${db}${suffix}`;

/** A fully valid f19 environment. */
function f19Env(overrides: Record<string, string | undefined> = {}): TargetEnvironment {
  const env: Record<string, string | undefined> = { TEST_DB_PROFILE: 'f19' };
  for (const [name, user] of Object.entries(F19_TEST_URL_ROLES)) env[name] = url(user);
  return { ...env, ...overrides };
}

function refusal(env: TargetEnvironment): TargetGuardError {
  try {
    assertTestDatabaseTargets(env);
  } catch (error) {
    expect(error).toBeInstanceOf(TargetGuardError);
    return error as TargetGuardError;
  }
  throw new Error('expected the guard to refuse this environment');
}

describe('f19 profile — the authorized destination', () => {
  it('accepts the six correct URLs', () => {
    expect(assertTestDatabaseTargets(f19Env())).toBe('f19');
  });

  it('accepts the postgres:// scheme as well as postgresql://', () => {
    expect(assertTestDatabaseTargets(f19Env({ TEST_MIGRATOR_DATABASE_URL: `postgres://f19_admin:placeholder-pw@127.0.0.1:55460/${F19_TARGET.database}` }))).toBe('f19');
  });

  it.each(Object.keys(F19_TEST_URL_ROLES))('refuses when %s is missing', (name) => {
    const error = refusal(f19Env({ [name]: undefined }));
    expect(error.variable).toBe(name);
  });

  it.each(Object.keys(F19_TEST_URL_ROLES))('refuses when %s is empty', (name) => {
    expect(refusal(f19Env({ [name]: '' })).variable).toBe(name);
  });

  it.each([
    ['not a URL', 'this is not a url'],
    ['wrong scheme', `mysql://f19_admin:pw@127.0.0.1:55460/${F19_TARGET.database}`],
    ['no port', `postgresql://f19_admin:pw@127.0.0.1/${F19_TARGET.database}`],
    ['no host', `postgresql://f19_admin:pw@:55460/${F19_TARGET.database}`],
    ['no database', 'postgresql://f19_admin:pw@127.0.0.1:55460'],
    ['no database (trailing slash only)', 'postgresql://f19_admin:pw@127.0.0.1:55460/'],
    ['two path segments', `postgresql://f19_admin:pw@127.0.0.1:55460/${F19_TARGET.database}/extra`],
    ['percent-encoded database', 'postgresql://f19_admin:pw@127.0.0.1:55460/saas_inventory_f19_%74est'],
    ['percent-encoded user', `postgresql://f19%5Fadmin:pw@127.0.0.1:55460/${F19_TARGET.database}`],
    ['surrounding whitespace', ` ${url('f19_admin')}`],
    ['multiple hosts', `postgresql://f19_admin:pw@127.0.0.1:55460,127.0.0.1:55432/${F19_TARGET.database}`],
  ])('refuses a malformed or incomplete URL: %s', (_label, value) => {
    expect(refusal(f19Env({ TEST_MIGRATOR_DATABASE_URL: value })).variable).toBe('TEST_MIGRATOR_DATABASE_URL');
  });

  it.each([
    ['localhost', 'localhost'],
    ['IPv6 loopback', '[::1]'],
    ['another loopback address', '127.0.0.2'],
    ['a remote host', 'db.example.com'],
    ['the all-interfaces address', '0.0.0.0'],
    ['an alternative IPv4 spelling', '2130706433'],
  ])('refuses a different host: %s', (_label, host) => {
    expect(refusal(f19Env({ TEST_MIGRATOR_DATABASE_URL: url('f19_admin', host) })).rule).toMatch(/host|URL|port/);
  });

  it.each(['55461', '55459', '5433', '65535', '1'])('refuses a different port: %s', (port) => {
    expect(refusal(f19Env({ TEST_MIGRATOR_DATABASE_URL: url('f19_admin', F19_TARGET.host, port) })).variable).toBe('TEST_MIGRATOR_DATABASE_URL');
  });

  it.each(['saas_inventory_dev', 'saas_inventory_verify', 'saas_inventory_f19_test2', 'SAAS_INVENTORY_F19_TEST', 'postgres'])('refuses a different database: %s', (db) => {
    const error = refusal(f19Env({ TEST_MIGRATOR_DATABASE_URL: url('f19_admin', F19_TARGET.host, F19_TARGET.port, db) }));
    expect(error.rule).toMatch(/database/);
  });

  it.each(Object.entries(F19_TEST_URL_ROLES))('%s must authenticate as its own role', (name, expected) => {
    const wrong = expected === 'app_tenant' ? 'app_platform' : 'app_tenant';
    const error = refusal(f19Env({ [name]: url(wrong) }));
    expect(error.variable).toBe(name);
    expect(error.rule).toMatch(/user/);
  });

  it('refuses the superuser on an application-role variable and an application role on the migrator variable', () => {
    expect(refusal(f19Env({ TEST_APP_TENANT_DATABASE_URL: url('f19_admin') })).variable).toBe('TEST_APP_TENANT_DATABASE_URL');
    expect(refusal(f19Env({ TEST_MIGRATOR_DATABASE_URL: url('app_tenant') })).variable).toBe('TEST_MIGRATOR_DATABASE_URL');
    expect(refusal(f19Env({ TEST_MIGRATOR_DATABASE_URL: url('postgres') })).variable).toBe('TEST_MIGRATOR_DATABASE_URL');
  });

  it('checks every URL, not only the migrator one', () => {
    for (const name of Object.keys(F19_TEST_URL_ROLES)) {
      const user = F19_TEST_URL_ROLES[name] as string;
      expect(refusal(f19Env({ [name]: url(user, '10.0.0.5') })).variable).toBe(name);
    }
  });
});

describe('protected ports are refused explicitly', () => {
  it.each(['5432', '55432', '55433', '55440', '55450', '55470'])('port %s is refused on every URL in the f19 profile', (port) => {
    for (const [name, user] of Object.entries(F19_TEST_URL_ROLES)) {
      const error = refusal(f19Env({ [name]: url(user, F19_TARGET.host, port) }));
      expect(error.variable).toBe(name);
      expect(error.rule).toMatch(/protected port/);
    }
  });

  it.each(['5432', '55432', '55433', '55440', '55460', '55470'])('port %s is refused by the baseline profile too', (port) => {
    const error = refusal({
      TEST_MIGRATOR_DATABASE_URL: url('postgres', '127.0.0.1', port, 'saas_inventory_verify'),
      TEST_APP_TENANT_DATABASE_URL: url('app_tenant', '127.0.0.1', port, 'saas_inventory_verify'),
    });
    expect(error.rule).toMatch(/protected port/);
  });
});

describe('connection parameters are refused', () => {
  it.each([
    '?sslmode=disable',
    '?host=other-host',
    '?port=55432',
    '?dbname=postgres',
    '?options=-c%20search_path%3Dpublic',
    '?application_name=x',
    '?',
    '#fragment',
  ])('refuses the suffix %s', (suffix) => {
    const error = refusal(f19Env({ TEST_APP_PLATFORM_DATABASE_URL: url('app_platform', F19_TARGET.host, F19_TARGET.port, F19_TARGET.database, suffix) }));
    expect(error.variable).toBe('TEST_APP_PLATFORM_DATABASE_URL');
    expect(error.rule).toMatch(/parameters/);
  });
});

describe('inherited connection variables cannot steer a connection', () => {
  it.each([
    ['DATABASE_URL', 'app_tenant'],
    ['APP_TENANT_DATABASE_URL', 'app_tenant'],
    ['APP_PLATFORM_DATABASE_URL', 'app_platform'],
    ['APP_PUBLIC_RESOLVER_DATABASE_URL', 'app_public_resolver'],
    ['APP_IMPORT_WORKER_DATABASE_URL', 'app_import_worker'],
    ['APP_EVENT_PROCESSOR_DATABASE_URL', 'app_event_processor'],
    ['MIGRATOR_DATABASE_URL', 'f19_admin'],
    ['MIGRATOR_BOOTSTRAP_DATABASE_URL', 'f19_admin'],
    ['MIGRATOR_INCREMENTAL_DATABASE_URL', 'pgverify_migrator'],
  ])('%s: absent or on the same destination is accepted, anywhere else is refused', (name, user) => {
    expect(assertTestDatabaseTargets(f19Env())).toBe('f19'); // absent
    expect(assertTestDatabaseTargets(f19Env({ [name]: url(user) }))).toBe('f19'); // same destination
    for (const port of ['55432', '55433', '55440', '55450', '55470', '5432', '55461']) {
      expect(refusal(f19Env({ [name]: url(user, F19_TARGET.host, port) })).variable).toBe(name);
    }
    expect(refusal(f19Env({ [name]: url(user, 'db.example.com') })).variable).toBe(name);
    expect(refusal(f19Env({ [name]: url(user, F19_TARGET.host, F19_TARGET.port, 'saas_inventory_dev') })).variable).toBe(name);
  });

  it('refuses an inherited application URL that authenticates as the wrong role', () => {
    expect(refusal(f19Env({ DATABASE_URL: url('app_platform') })).variable).toBe('DATABASE_URL');
  });

  it.each([
    ['PGHOST', 'other-host'],
    ['PGHOSTADDR', '10.0.0.5'],
    ['PGPORT', '55432'],
    ['PGDATABASE', 'saas_inventory_dev'],
    ['PGSERVICE', 'dev'],
    ['PGSERVICEFILE', 'C:/somewhere/pg_service.conf'],
  ])('refuses %s when it would redirect a connection', (name, value) => {
    expect(refusal(f19Env({ [name]: value })).variable).toBe(name);
  });

  it.each([
    ['PGHOST', F19_TARGET.host],
    ['PGPORT', F19_TARGET.port],
    ['PGDATABASE', F19_TARGET.database],
  ])('accepts %s when it equals the authorized destination', (name, value) => {
    expect(assertTestDatabaseTargets(f19Env({ [name]: value }))).toBe('f19');
  });
});

describe('profiles', () => {
  it.each(['F19', 'f19 ', 'dev', 'baseline', 'true', '1'])('refuses the unknown profile %j', (profile) => {
    expect(refusal({ ...f19Env(), TEST_DB_PROFILE: profile }).variable).toBe('TEST_DB_PROFILE');
  });

  it('without a profile, an unset environment is accepted (the integration suite is skipped, as before)', () => {
    expect(assertTestDatabaseTargets({})).toBe('baseline');
  });

  it('without a profile, a disposable pg-verify style destination is still accepted', () => {
    const base = 'saas_inventory_verify';
    expect(
      assertTestDatabaseTargets({
        TEST_MIGRATOR_DATABASE_URL: url('postgres', '127.0.0.1', '55450', base),
        TEST_APP_TENANT_DATABASE_URL: url('app_tenant', '127.0.0.1', '55450', base),
        TEST_APP_PLATFORM_DATABASE_URL: url('app_platform', '127.0.0.1', '55450', base),
      }),
    ).toBe('baseline');
  });

  it('without a profile, the F19 destination is NOT accepted: the profile has to be requested explicitly (its port is protected in the baseline)', () => {
    expect(refusal({ TEST_MIGRATOR_DATABASE_URL: url('f19_admin'), TEST_APP_TENANT_DATABASE_URL: url('app_tenant') }).rule).toMatch(/protected port/);
  });

  it('without a profile, the f19 database name is NOT accepted on any other port either', () => {
    const error = refusal({ TEST_MIGRATOR_DATABASE_URL: url('f19_admin', '127.0.0.1', '55450'), TEST_APP_TENANT_DATABASE_URL: url('app_tenant', '127.0.0.1', '55450') });
    expect(error.rule).toMatch(/database name/);
  });

  it.each([
    ['a remote host', url('postgres', 'db.example.com', '5433', 'saas_inventory_verify')],
    ['a development-looking database', url('postgres', '127.0.0.1', '55460', 'saas_inventory_dev')],
    ['a query string', url('postgres', '127.0.0.1', '55460', 'saas_inventory_verify', '?sslmode=disable')],
  ])('without a profile, %s is refused', (_label, value) => {
    expect(refusal({ TEST_MIGRATOR_DATABASE_URL: value }).variable).toBe('TEST_MIGRATOR_DATABASE_URL');
  });

  it('without a profile, URLs that point at different destinations are refused', () => {
    const error = refusal({
      TEST_MIGRATOR_DATABASE_URL: url('postgres', '127.0.0.1', '55450', 'saas_inventory_verify'),
      TEST_APP_TENANT_DATABASE_URL: url('app_tenant', '127.0.0.1', '55451', 'saas_inventory_verify'),
    });
    expect(error.variable).toBe('TEST_APP_TENANT_DATABASE_URL');
  });
});

describe('without a profile, the user named by each URL is checked (the name in the URL, not the identity of a session)', () => {
  const MIGRATOR = 'TEST_MIGRATOR_DATABASE_URL';
  const APPLICATION_URLS = Object.entries(F19_TEST_URL_ROLES).filter(([name]) => name !== MIGRATOR);
  const APPLICATION_ROLE_NAMES = APPLICATION_URLS.map(([, role]) => role);
  const WRONG_ROLE_PAIRS = APPLICATION_URLS.flatMap(([name, expected]) =>
    APPLICATION_ROLE_NAMES.filter((role) => role !== expected).map((role): [string, string] => [name, role]),
  );
  const baselineUrl = (user: string): string => url(user, '127.0.0.1', '55450', 'saas_inventory_verify');

  /** All six URLs as pg-verify builds them: the bootstrap superuser on the migrator, each application role on its own variable. */
  function fullBaselineEnv(overrides: Record<string, string | undefined> = {}): TargetEnvironment {
    const env: Record<string, string | undefined> = {};
    for (const [name, role] of Object.entries(F19_TEST_URL_ROLES)) env[name] = baselineUrl(name === MIGRATOR ? 'postgres' : role);
    return { ...env, ...overrides };
  }

  it('covers five application URLs', () => {
    expect(APPLICATION_URLS).toHaveLength(5);
    expect(new Set(APPLICATION_ROLE_NAMES).size).toBe(5);
  });

  it('accepts the complete six-URL environment', () => {
    expect(assertTestDatabaseTargets(fullBaselineEnv())).toBe('baseline');
  });

  it.each(APPLICATION_URLS)('%s refuses the postgres superuser', (name) => {
    const error = refusal(fullBaselineEnv({ [name]: baselineUrl('postgres') }));
    expect(error.variable).toBe(name);
    expect(error.rule).toBe('user is not the role expected for this variable');
  });

  it.each(WRONG_ROLE_PAIRS)('%s refuses the other application role %s', (name, role) => {
    const error = refusal(fullBaselineEnv({ [name]: baselineUrl(role) }));
    expect(error.variable).toBe(name);
    expect(error.rule).toBe('user is not the role expected for this variable');
  });

  it.each(APPLICATION_ROLE_NAMES)('the migrator URL refuses the application role %s', (role) => {
    const error = refusal(fullBaselineEnv({ [MIGRATOR]: baselineUrl(role) }));
    expect(error.variable).toBe(MIGRATOR);
    expect(error.rule).toBe('user is an application role, not a bootstrap login');
  });

  it.each(['postgres', 'ci_bootstrap_superuser'])('the migrator URL accepts the bootstrap login %s: its name is not fixed', (user) => {
    expect(assertTestDatabaseTargets(fullBaselineEnv({ [MIGRATOR]: baselineUrl(user) }))).toBe('baseline');
  });

  it.each([
    ['an application URL', 'TEST_APP_TENANT_DATABASE_URL', 'zzz_unexpected_login'],
    ['the migrator URL', MIGRATOR, 'app_event_processor'],
  ])('the refusal of %s names the variable and the rule, never the user, password or URL', (_label, name, user) => {
    const password = 'S3cr3t-Passw0rd-XYZ';
    const error = refusal(fullBaselineEnv({ [name]: `postgresql://${user}:${password}@127.0.0.1:55450/saas_inventory_verify` }));
    expect(error.variable).toBe(name);
    for (const text of [error.message, error.rule, error.variable]) {
      for (const secret of [user, password, 'postgresql://', '127.0.0.1', '55450', 'saas_inventory_verify']) expect(text).not.toContain(secret);
    }
  });

  it.each([
    ['an application URL', 'TEST_APP_TENANT_DATABASE_URL', 'postgres'],
    ['the migrator URL', MIGRATOR, 'app_tenant'],
  ])('createConnectionUrlVerifier is not created when %s names a wrong role', (_label, name, user) => {
    const env = fullBaselineEnv({ [name]: baselineUrl(user) });
    expect(() => createConnectionUrlVerifier(env, env)).toThrow(TargetGuardError);
  });
});

describe('errors never carry secrets', () => {
  it('names the variable and the rule, never the URL, user, password, host or port', () => {
    const secretish = 'S3cr3t-Passw0rd-XYZ';
    const env = f19Env({ TEST_APP_TENANT_DATABASE_URL: `postgresql://app_tenant:${secretish}@evil.example.com:55432/saas_inventory_dev?sslmode=disable` });
    const error = refusal(env);
    for (const text of [error.message, error.rule, error.variable]) {
      expect(text).not.toContain(secretish);
      expect(text).not.toContain('evil.example.com');
      expect(text).not.toContain('55432');
      expect(text).not.toContain('postgresql://');
      expect(text).not.toContain('sslmode');
    }
    expect(error.message).toContain('TEST_APP_TENANT_DATABASE_URL');
  });

  it('does not echo a malformed value either', () => {
    const error = refusal(f19Env({ TEST_MIGRATOR_DATABASE_URL: 'zzz-secret-looking-value' }));
    expect(error.message).not.toContain('zzz-secret-looking-value');
  });
});

describe('the guard runs before any destructive operation (helpers.ts wiring)', () => {
  it('resetAndMigrate() throws the guard error before opening a connection when the destination is wrong', async () => {
    vi.resetModules();
    const previous = { ...process.env };
    try {
      process.env['TEST_DB_PROFILE'] = 'f19';
      process.env['TEST_MIGRATOR_DATABASE_URL'] = url('f19_admin', '127.0.0.1', '55432', 'saas_inventory_dev');
      process.env['TEST_APP_TENANT_DATABASE_URL'] = url('app_tenant');
      const postgresMock = vi.fn(() => {
        throw new Error('a connection was attempted');
      });
      vi.doMock('postgres', () => ({ default: postgresMock }));
      const { resetAndMigrate } = await import('./helpers');
      await expect(resetAndMigrate()).rejects.toMatchObject({ name: 'TargetGuardError' }); // by name: resetModules() gives helpers its own copy of the class
      expect(postgresMock).not.toHaveBeenCalled();
    } finally {
      for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key];
      Object.assign(process.env, previous);
      vi.doUnmock('postgres');
      vi.resetModules();
    }
  });

  it('the global setup refuses before anything else, even when the suite would otherwise be skipped', async () => {
    vi.resetModules();
    const previous = { ...process.env };
    try {
      process.env['TEST_DB_PROFILE'] = 'f19'; // requested, but none of the six URLs is set
      for (const name of Object.keys(F19_TEST_URL_ROLES)) delete process.env[name];
      const { default: setup } = await import('./global-setup');
      await expect(setup()).rejects.toMatchObject({ name: 'TargetGuardError' });
    } finally {
      for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key];
      Object.assign(process.env, previous);
      vi.resetModules();
    }
  });
});

/** A baseline-valid, disposable pg-verify style environment (profile unset). */
function baselineEnv(overrides: Record<string, string | undefined> = {}): TargetEnvironment {
  const base = 'saas_inventory_verify';
  return {
    TEST_MIGRATOR_DATABASE_URL: url('postgres', '127.0.0.1', '55450', base),
    TEST_APP_TENANT_DATABASE_URL: url('app_tenant', '127.0.0.1', '55450', base),
    TEST_APP_PLATFORM_DATABASE_URL: url('app_platform', '127.0.0.1', '55450', base),
    ...overrides,
  };
}

function resetRefusal(env: TargetEnvironment): TargetGuardError {
  try {
    assertDestructiveResetAllowed(env);
  } catch (error) {
    expect(error).toBeInstanceOf(TargetGuardError);
    return error as TargetGuardError;
  }
  throw new Error('expected the reset veto to refuse this environment');
}

describe('assertDestructiveResetAllowed — the F19 server is never a reset target', () => {
  it('refuses the f19 profile even when the whole f19 environment is valid', () => {
    const error = resetRefusal(f19Env());
    expect(error.variable).toBe('TEST_DB_PROFILE');
    expect(error.rule).toMatch(/never authorizes a reset/);
  });

  it('allows a disposable pg-verify style destination without a profile, and an unset environment', () => {
    expect(() => assertDestructiveResetAllowed(baselineEnv())).not.toThrow();
    expect(() => assertDestructiveResetAllowed({})).not.toThrow();
  });

  it.each(['127.0.0.1', 'localhost', '[::1]', 'db.example.com'])('refuses a URL on the F19 port whatever the host (%s) and a baseline-looking database name', (host) => {
    for (const name of Object.keys(F19_TEST_URL_ROLES)) {
      const error = resetRefusal(baselineEnv({ [name]: url('postgres', host, '55460', 'saas_inventory_test_x') }));
      expect(error.variable).toBe(name);
      expect(error.rule).toMatch(/F19 server port/);
    }
  });

  it('refuses the F19 port with a zero-padded or parameterised URL', () => {
    expect(resetRefusal(baselineEnv({ TEST_APP_TENANT_DATABASE_URL: url('app_tenant', '127.0.0.1', '055460', 'saas_inventory_test') })).rule).toMatch(/F19 server port/);
    expect(resetRefusal(baselineEnv({ TEST_APP_TENANT_DATABASE_URL: url('app_tenant', '127.0.0.1', '55460', 'saas_inventory_test', '?sslmode=disable') })).rule).toMatch(/F19 server port/);
  });

  it('refuses an inherited connection URL that names the F19 port, and ignores an inherited value it cannot parse', () => {
    for (const name of ['DATABASE_URL', 'APP_PLATFORM_DATABASE_URL', 'MIGRATOR_DATABASE_URL']) {
      expect(resetRefusal(baselineEnv({ [name]: url('postgres', '127.0.0.1', '55460', 'saas_inventory_test') })).variable).toBe(name);
    }
    expect(() => assertDestructiveResetAllowed(baselineEnv({ DATABASE_URL: 'not a url' }))).not.toThrow();
  });

  it('refuses a TEST_* URL it cannot parse, because the destination cannot be ruled out', () => {
    expect(resetRefusal(baselineEnv({ TEST_MIGRATOR_DATABASE_URL: 'zzz-not-a-url' })).variable).toBe('TEST_MIGRATOR_DATABASE_URL');
  });

  it.each(['f19_admin', 'f19%5Fadmin'])('refuses any TEST_* URL that authenticates as the F19 superuser (%s), even on a baseline-valid destination', (user) => {
    for (const name of Object.keys(F19_TEST_URL_ROLES)) {
      const error = resetRefusal(baselineEnv({ [name]: url(user, '127.0.0.1', '55450', 'saas_inventory_verify') }));
      expect(error.variable).toBe(name);
      expect(error.rule).toMatch(/F19 superuser/);
    }
  });

  it('does not treat another role, or the F19 login on an inherited variable, as a reset refusal', () => {
    expect(() => assertDestructiveResetAllowed(baselineEnv({ TEST_MIGRATOR_DATABASE_URL: url('postgres', '127.0.0.1', '55450', 'saas_inventory_verify') }))).not.toThrow();
    expect(() => assertDestructiveResetAllowed(baselineEnv({ MIGRATOR_DATABASE_URL: url('f19_admin', '127.0.0.1', '55450', 'saas_inventory_verify') }))).not.toThrow();
  });

  it('never puts a URL, user, password, host or port in its errors', () => {
    const secretish = 'S3cr3t-Passw0rd-XYZ';
    for (const env of [
      f19Env(),
      baselineEnv({ TEST_APP_TENANT_DATABASE_URL: `postgresql://app_tenant:${secretish}@evil.example.com:55460/saas_inventory_test` }),
      baselineEnv({ TEST_MIGRATOR_DATABASE_URL: `postgresql://f19_admin:${secretish}@evil.example.com:55450/saas_inventory_verify` }),
      baselineEnv({ TEST_MIGRATOR_DATABASE_URL: `zzz-secret-looking-${secretish}` }),
    ]) {
      const error = resetRefusal(env);
      for (const text of [error.message, error.rule, error.variable]) {
        expect(text).not.toContain(secretish);
        expect(text).not.toContain('evil.example.com');
        expect(text).not.toContain('55460');
        expect(text).not.toContain('f19_admin');
        expect(text).not.toContain('postgresql://');
      }
    }
  });
});

describe('the reset is refused for F19 before any connection (helpers.ts and global-setup.ts wiring)', () => {
  /** Inherited connection variables `assertDestination()` validates in the f19 profile (target-guard.ts). A shell that has any of them set
   * would make `resetAndMigrate()` fail on THAT variable before the reset veto is reached, so the tests below clear them while they run. */
  const INHERITED_CONNECTION_VARIABLE = /^(DATABASE_URL|APP_[A-Z_]*DATABASE_URL|MIGRATOR_[A-Z_]*|PG[A-Z_]*)$/i;

  /**
   * Runs `fn` with `process.env` set to a valid f19 environment and `postgres` mocked to throw if anything connects. The inherited
   * connection variables are removed for the duration and the original environment is restored exactly afterwards, even if `fn` fails.
   */
  async function withF19Environment(fn: (postgresMock: ReturnType<typeof vi.fn>) => Promise<void>): Promise<void> {
    vi.resetModules();
    const previous = { ...process.env };
    try {
      for (const key of Object.keys(process.env)) if (INHERITED_CONNECTION_VARIABLE.test(key)) delete process.env[key];
      process.env['TEST_DB_PROFILE'] = 'f19';
      for (const [name, user] of Object.entries(F19_TEST_URL_ROLES)) process.env[name] = url(user);
      const postgresMock = vi.fn(() => {
        throw new Error('a connection was attempted');
      });
      vi.doMock('postgres', () => ({ default: postgresMock }));
      await fn(postgresMock);
    } finally {
      for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key];
      Object.assign(process.env, previous);
      vi.doUnmock('postgres');
      vi.resetModules();
    }
  }

  it('resetAndMigrate() refuses a fully valid f19 environment and opens no connection', async () => {
    await withF19Environment(async (postgresMock) => {
      const { resetAndMigrate } = await import('./helpers');
      await expect(resetAndMigrate()).rejects.toMatchObject({ name: 'TargetGuardError', variable: 'TEST_DB_PROFILE' });
      expect(postgresMock).not.toHaveBeenCalled();
    });
  });

  it('the global setup (what test:integration:f19 and :f19:serial run) refuses a fully valid f19 environment and opens no connection', async () => {
    await withF19Environment(async (postgresMock) => {
      const { default: setup } = await import('./global-setup');
      await expect(setup()).rejects.toMatchObject({ name: 'TargetGuardError', variable: 'TEST_DB_PROFILE' });
      expect(postgresMock).not.toHaveBeenCalled();
    });
  });
});

describe('forceF19Profile — the dedicated F19 vitest configs', () => {
  it('sets the profile when it is unset or empty', () => {
    const unset: Record<string, string | undefined> = {};
    forceF19Profile(unset);
    expect(unset['TEST_DB_PROFILE']).toBe('f19');
    const empty: Record<string, string | undefined> = { TEST_DB_PROFILE: '' };
    forceF19Profile(empty);
    expect(empty['TEST_DB_PROFILE']).toBe('f19');
  });

  it('keeps an existing f19 profile', () => {
    const env: Record<string, string | undefined> = { TEST_DB_PROFILE: 'f19' };
    forceF19Profile(env);
    expect(env['TEST_DB_PROFILE']).toBe('f19');
  });

  it.each(['F19', 'baseline', 'dev', 'f19 '])('refuses to overwrite a different profile (%j) instead of silently downgrading the run', (profile) => {
    const env: Record<string, string | undefined> = { TEST_DB_PROFILE: profile };
    expect(() => forceF19Profile(env)).toThrow(TargetGuardError);
    expect(env['TEST_DB_PROFILE']).toBe(profile);
  });

  it('after forcing the profile, a missing URL is refused (the run cannot fall back to the permissive rules)', () => {
    const env: Record<string, string | undefined> = {};
    forceF19Profile(env);
    expect(() => assertTestDatabaseTargets(env)).toThrow(TargetGuardError);
  });
});

describe('helpers.ts refuses when the live environment drifts from the values it loaded', () => {
  it('a TEST_* URL changed after the helpers were imported is refused before any connection', async () => {
    vi.resetModules();
    const previous = { ...process.env };
    try {
      process.env['TEST_DB_PROFILE'] = 'f19';
      for (const [name, user] of Object.entries(F19_TEST_URL_ROLES)) process.env[name] = url(user);
      const postgresMock = vi.fn(() => {
        throw new Error('a connection was attempted');
      });
      vi.doMock('postgres', () => ({ default: postgresMock }));
      const helpers = await import('./helpers');
      process.env['TEST_APP_TENANT_DATABASE_URL'] = url('app_tenant', '127.0.0.1', '55461'); // changed after loading
      expect(() => helpers.getAppTenantClient()).toThrow(/TEST_APP_TENANT_DATABASE_URL/);
      expect(postgresMock).not.toHaveBeenCalled();
    } finally {
      for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key];
      Object.assign(process.env, previous);
      vi.doUnmock('postgres');
      vi.resetModules();
    }
  });
});

describe('createConnectionUrlVerifier — the URL an application client is about to use', () => {
  const PAIRS: Array<[string, string]> = [
    ['DATABASE_URL', 'TEST_APP_TENANT_DATABASE_URL'],
    ['APP_PLATFORM_DATABASE_URL', 'TEST_APP_PLATFORM_DATABASE_URL'],
    ['APP_PUBLIC_RESOLVER_DATABASE_URL', 'TEST_APP_PUBLIC_RESOLVER_DATABASE_URL'],
    ['APP_IMPORT_WORKER_DATABASE_URL', 'TEST_APP_IMPORT_WORKER_DATABASE_URL'],
    ['APP_EVENT_PROCESSOR_DATABASE_URL', 'TEST_APP_EVENT_PROCESSOR_DATABASE_URL'],
  ];

  it('refuses to be created for an unauthorized destination (the registration itself fails closed)', () => {
    expect(() => createConnectionUrlVerifier(f19Env({ TEST_APP_TENANT_DATABASE_URL: url('app_tenant', '127.0.0.1', '55432') }))).toThrow(TargetGuardError);
    expect(() => createConnectionUrlVerifier(f19Env({ TEST_APP_PLATFORM_DATABASE_URL: undefined }))).toThrow(TargetGuardError);
  });

  it.each(PAIRS)('%s: accepts exactly the validated %s URL', (variable, testVariable) => {
    const env = f19Env();
    const verify = createConnectionUrlVerifier(env, env);
    expect(() => verify(variable, env[testVariable] as string)).not.toThrow();
  });

  it.each(PAIRS)('%s: refuses any other URL, even one that is itself on the authorized destination', (variable) => {
    const env = f19Env();
    const verify = createConnectionUrlVerifier(env, env);
    const others = [
      url('app_tenant', '127.0.0.1', '55432', 'saas_inventory_dev'), // another database
      url('app_tenant', 'db.example.com'), // another host
      `${url('app_tenant')}?sslmode=disable`, // same target, extra parameter
      url('f19_admin'), // same target, another role
    ];
    for (const other of others) {
      const error = (() => {
        try {
          verify(variable, other);
        } catch (e) {
          return e as TargetGuardError;
        }
        throw new Error('expected a refusal');
      })();
      expect(error).toBeInstanceOf(TargetGuardError);
      expect(error.variable).toBe(variable);
      for (const text of [error.message, error.rule]) {
        expect(text).not.toContain('placeholder-pw');
        expect(text).not.toContain('example.com');
        expect(text).not.toContain('55432');
      }
    }
  });

  it('refuses a variable it does not know, and a variable whose TEST_* counterpart was never validated', () => {
    const env = f19Env();
    const verify = createConnectionUrlVerifier(env, env);
    expect(() => verify('SOMETHING_ELSE_URL', url('app_tenant'))).toThrow(TargetGuardError);
    const baselineEnv: TargetEnvironment = {
      TEST_MIGRATOR_DATABASE_URL: url('postgres', '127.0.0.1', '55450', 'saas_inventory_verify'),
      TEST_APP_TENANT_DATABASE_URL: url('app_tenant', '127.0.0.1', '55450', 'saas_inventory_verify'),
    };
    const baselineVerify = createConnectionUrlVerifier(baselineEnv, baselineEnv);
    expect(() => baselineVerify('DATABASE_URL', baselineEnv['TEST_APP_TENANT_DATABASE_URL'] as string)).not.toThrow();
    expect(() => baselineVerify('APP_PLATFORM_DATABASE_URL', url('app_platform', '127.0.0.1', '55450', 'saas_inventory_verify'))).toThrow(TargetGuardError);
  });

  it('re-validates the live environment on every call: a TEST_* variable that drifts after registration makes every connection fail', () => {
    const validated = f19Env();
    const live: Record<string, string | undefined> = { ...validated };
    const verify = createConnectionUrlVerifier(validated, live);
    expect(() => verify('DATABASE_URL', validated['TEST_APP_TENANT_DATABASE_URL'] as string)).not.toThrow();
    live['APP_PLATFORM_DATABASE_URL'] = url('app_platform', '127.0.0.1', '55432'); // an inherited variable steered elsewhere
    expect(() => verify('DATABASE_URL', validated['TEST_APP_TENANT_DATABASE_URL'] as string)).toThrow(TargetGuardError);
    live['APP_PLATFORM_DATABASE_URL'] = undefined;
    live['TEST_DB_PROFILE'] = 'dev'; // the profile itself changed
    expect(() => verify('DATABASE_URL', validated['TEST_APP_TENANT_DATABASE_URL'] as string)).toThrow(TargetGuardError);
  });
});

describe('F19-RESET-GUARD U1 — the veto lives in src/database/f19-reset-veto.ts and target-guard.ts re-exports the same references', () => {
  it('TargetGuardError is the very same class from both paths, not an equivalent copy', () => {
    expect(TargetGuardError).toBe(neutral.TargetGuardError);
    const fromNeutral = new neutral.TargetGuardError('SOME_VARIABLE', 'some rule');
    expect(fromNeutral).toBeInstanceOf(TargetGuardError);
    expect(new TargetGuardError('SOME_VARIABLE', 'some rule')).toBeInstanceOf(neutral.TargetGuardError);
    expect(fromNeutral).toBeInstanceOf(Error);
    expect(fromNeutral.name).toBe('TargetGuardError');
  });

  it('assertDestructiveResetAllowed is the very same function from both paths', () => {
    expect(assertDestructiveResetAllowed).toBe(neutral.assertDestructiveResetAllowed);
  });

  it('the destination constants are the very same references from both paths', () => {
    expect(F19_TARGET).toBe(neutral.F19_TARGET);
    expect(F19_TEST_URL_ROLES).toBe(neutral.F19_TEST_URL_ROLES);
    expect(neutral.TEST_DB_PROFILE_VARIABLE).toBe('TEST_DB_PROFILE');
  });

  it('the neutral module exports exactly the moved names and nothing else', () => {
    expect(Object.keys(neutral).sort()).toEqual(
      ['F19_ADMIN_USER', 'F19_TARGET', 'F19_TEST_URL_ROLES', 'INHERITED_URL_ROLES', 'TEST_DB_PROFILE_VARIABLE', 'TargetGuardError', 'assertDestructiveResetAllowed'].sort(),
    );
    expect(neutral.F19_ADMIN_USER).toBe('f19_admin');
    expect(neutral.F19_TARGET).toEqual({ host: '127.0.0.1', port: '55460', database: 'saas_inventory_f19_test' });
  });

  it('keeps the signature assertDestructiveResetAllowed(env = process.env): with no argument it reads process.env', () => {
    expect(neutral.assertDestructiveResetAllowed.length).toBe(0); // a defaulted parameter does not count
    vi.stubEnv('TEST_DB_PROFILE', 'f19');
    try {
      expect(() => neutral.assertDestructiveResetAllowed()).toThrow(TargetGuardError);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('never modifies the environment it receives (a frozen object works) nor process.env', () => {
    const processEnvBefore = JSON.stringify(Object.entries(process.env).sort());
    const refused = Object.freeze({ ...f19Env() });
    const allowed = Object.freeze({ ...baselineEnv() });
    const refusedBefore = JSON.stringify(refused);
    const allowedBefore = JSON.stringify(allowed);
    expect(() => neutral.assertDestructiveResetAllowed(refused)).toThrow(TargetGuardError); // a write to the frozen object would be a TypeError instead
    expect(() => neutral.assertDestructiveResetAllowed(allowed)).not.toThrow();
    expect(JSON.stringify(refused)).toBe(refusedBefore);
    expect(JSON.stringify(allowed)).toBe(allowedBefore);
    expect(JSON.stringify(Object.entries(process.env).sort())).toBe(processEnvBefore);
  });
});

describe('F19-RESET-GUARD U1 — the rules are unchanged when the neutral module is called directly', () => {
  function direct(env: TargetEnvironment): TargetGuardError {
    try {
      neutral.assertDestructiveResetAllowed(env);
    } catch (error) {
      expect(error).toBeInstanceOf(neutral.TargetGuardError);
      return error as TargetGuardError;
    }
    throw new Error('expected the neutral veto to refuse this environment');
  }

  it('refuses TEST_DB_PROFILE=f19 first, with the same variable, rule and exact message', () => {
    const error = direct(f19Env());
    expect(error.variable).toBe('TEST_DB_PROFILE');
    expect(error.rule).toBe(
      'the f19 profile never authorizes a reset (DROP SCHEMA / DROP ROLE / ALTER ROLE PASSWORD); use a vitest.integration.f19.noreset*.config.ts',
    );
    expect(error.message).toBe(`Refusing to touch the test database: ${error.variable} — ${error.rule}. Nothing was connected, dropped or migrated.`);
    expect(direct({ TEST_DB_PROFILE: 'f19' }).variable).toBe('TEST_DB_PROFILE'); // no URL is needed for the profile to be refused
  });

  it.each(['DATABASE_URL', 'APP_TENANT_DATABASE_URL', 'APP_PLATFORM_DATABASE_URL', 'APP_PUBLIC_RESOLVER_DATABASE_URL', 'APP_IMPORT_WORKER_DATABASE_URL', 'APP_EVENT_PROCESSOR_DATABASE_URL', 'MIGRATOR_DATABASE_URL', 'MIGRATOR_BOOTSTRAP_DATABASE_URL', 'MIGRATOR_INCREMENTAL_DATABASE_URL'])(
    'refuses the inherited variable %s when it names the F19 port, whatever its user and database',
    (name) => {
      const error = direct({ [name]: url('some_user', '127.0.0.1', '55460', 'any_database') });
      expect(error.variable).toBe(name);
      expect(error.rule).toBe('names the F19 server port, which is never a reset target');
      expect(error.message).toBe(
        `Refusing to touch the test database: ${name} — names the F19 server port, which is never a reset target. Nothing was connected, dropped or migrated.`,
      );
    },
  );

  it('refuses f19_admin on every TEST_* variable, even on a baseline-valid destination, and keeps ignoring it on inherited variables', () => {
    for (const name of Object.keys(F19_TEST_URL_ROLES)) {
      const error = direct({ [name]: url('f19_admin', '127.0.0.1', '55450', 'saas_inventory_verify') });
      expect(error.variable).toBe(name);
      expect(error.rule).toBe('authenticates as the F19 superuser, which is never used for a reset');
    }
    expect(() => neutral.assertDestructiveResetAllowed({ MIGRATOR_BOOTSTRAP_DATABASE_URL: url('f19_admin', '127.0.0.1', '55450', 'saas_inventory_verify') })).not.toThrow();
  });

  it('keeps its behaviour with absent, empty or unrelated variables: nothing is refused', () => {
    expect(() => neutral.assertDestructiveResetAllowed({})).not.toThrow();
    expect(() => neutral.assertDestructiveResetAllowed({ DATABASE_URL: undefined, MIGRATOR_BOOTSTRAP_DATABASE_URL: '', TEST_MIGRATOR_DATABASE_URL: '' })).not.toThrow();
    expect(() => neutral.assertDestructiveResetAllowed({ SOME_OTHER_VARIABLE: url('postgres', '127.0.0.1', '55460') })).not.toThrow();
    expect(() => neutral.assertDestructiveResetAllowed({ TEST_DB_PROFILE: '' })).not.toThrow();
  });

  it('keeps refusing an unparseable TEST_* URL and ignoring an unparseable inherited one', () => {
    expect(direct({ TEST_APP_PLATFORM_DATABASE_URL: 'not a url' }).rule).toBe('is not a parseable URL, so a reset cannot rule out the F19 server');
    expect(() => neutral.assertDestructiveResetAllowed({ DATABASE_URL: 'not a url' })).not.toThrow();
  });
});
