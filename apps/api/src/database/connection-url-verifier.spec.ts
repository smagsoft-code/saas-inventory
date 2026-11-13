import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The last check on the URL an application database client connects with (connection-url-verifier.ts). No database: `postgres`
 * is replaced by a stand-in that records what it was asked to connect to — and fails the test if a refused URL ever reaches it.
 * Written but NOT executed when it was added: pnpm --filter @saas-inventory/api test -- src/database/connection-url-verifier.spec.ts
 */
const postgresMock = vi.fn((url: string) => ({ __client: url, end: async () => undefined }));
vi.mock('postgres', () => ({ default: (url: string) => postgresMock(url) }));

const CLIENTS = [
  { variable: 'DATABASE_URL', load: () => import('./client'), getter: 'getPostgresClient' },
  { variable: 'APP_PLATFORM_DATABASE_URL', load: () => import('./platform-client'), getter: 'getPlatformPostgresClient' },
  { variable: 'APP_PUBLIC_RESOLVER_DATABASE_URL', load: () => import('./public-resolver-client'), getter: 'getPublicResolverPostgresClient' },
  { variable: 'APP_IMPORT_WORKER_DATABASE_URL', load: () => import('./import-worker-client'), getter: 'getImportWorkerPostgresClient' },
  { variable: 'APP_EVENT_PROCESSOR_DATABASE_URL', load: () => import('./event-processor-client'), getter: 'getEventProcessorPostgresClient' },
] as const;

const GOOD = 'postgresql://app_role:placeholder@127.0.0.1:55460/saas_inventory_f19_test';
const BAD = 'postgresql://app_role:placeholder@127.0.0.1:55432/saas_inventory_dev';

describe('connection URL verifier', () => {
  const saved = { ...process.env };

  beforeEach(() => {
    vi.resetModules();
    postgresMock.mockClear();
  });

  afterEach(async () => {
    const { setConnectionUrlVerifier } = await import('./connection-url-verifier');
    setConnectionUrlVerifier(undefined);
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  });

  it('with no verifier registered it returns the URL unchanged (production and development behave as before)', async () => {
    const { verifyConnectionUrl } = await import('./connection-url-verifier');
    expect(verifyConnectionUrl('DATABASE_URL', GOOD)).toBe(GOOD);
    expect(verifyConnectionUrl('ANYTHING', BAD)).toBe(BAD);
  });

  it('a registered verifier is consulted with the variable name and the URL, and its error propagates', async () => {
    const { setConnectionUrlVerifier, verifyConnectionUrl } = await import('./connection-url-verifier');
    const seen: Array<[string, string]> = [];
    setConnectionUrlVerifier((name, url) => {
      seen.push([name, url]);
      if (url === BAD) throw new Error(`${name} refused`);
    });
    expect(verifyConnectionUrl('DATABASE_URL', GOOD)).toBe(GOOD);
    expect(() => verifyConnectionUrl('DATABASE_URL', BAD)).toThrow('DATABASE_URL refused');
    expect(seen).toEqual([['DATABASE_URL', GOOD], ['DATABASE_URL', BAD]]);
  });

  it('the registration survives a module-registry reset and can be removed', async () => {
    const first = await import('./connection-url-verifier');
    first.setConnectionUrlVerifier(() => {
      throw new Error('refused');
    });
    vi.resetModules();
    const second = await import('./connection-url-verifier');
    expect(() => second.verifyConnectionUrl('DATABASE_URL', GOOD)).toThrow('refused');
    second.setConnectionUrlVerifier(undefined);
    expect(second.verifyConnectionUrl('DATABASE_URL', GOOD)).toBe(GOOD);
  });

  describe.each(CLIENTS)('$getter ($variable)', ({ variable, load, getter }) => {
    it('without a verifier it connects with exactly the environment URL', async () => {
      process.env[variable] = GOOD;
      const client = (await load()) as unknown as Record<string, () => unknown>;
      client[getter]?.();
      expect(postgresMock).toHaveBeenCalledTimes(1);
      expect(postgresMock).toHaveBeenCalledWith(GOOD);
    });

    it('with a verifier that refuses the URL it never reaches postgres(), and a later attempt is checked again', async () => {
      const { setConnectionUrlVerifier } = await import('./connection-url-verifier');
      process.env[variable] = BAD;
      setConnectionUrlVerifier((name, url) => {
        if (url !== GOOD) throw new Error(`${name} does not match the validated URL`);
      });
      const client = (await load()) as unknown as Record<string, () => unknown>;
      expect(() => client[getter]?.()).toThrow(`${variable} does not match the validated URL`);
      expect(postgresMock).not.toHaveBeenCalled();
      process.env[variable] = GOOD; // the failed attempt cached nothing: the next one is verified from scratch
      client[getter]?.();
      expect(postgresMock).toHaveBeenCalledWith(GOOD);
    });

    it('a missing variable still fails the way it always did (before the verifier is asked)', async () => {
      const { setConnectionUrlVerifier } = await import('./connection-url-verifier');
      const verifier = vi.fn();
      setConnectionUrlVerifier(verifier);
      delete process.env[variable];
      const client = (await load()) as unknown as Record<string, () => unknown>;
      expect(() => client[getter]?.()).toThrow(/environment variable/i);
      expect(verifier).not.toHaveBeenCalled();
      expect(postgresMock).not.toHaveBeenCalled();
    });
  });
});
