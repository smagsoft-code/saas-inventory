import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The `db:seed` entrypoint and its hang diagnostic (MIG-CI-PGVERIFY-HANG). No database, no connection: the seed and the client that
 * `run.ts` closes are replaced by doubles.
 */

const { seedMock, closeMock } = vi.hoisted(() => ({ seedMock: vi.fn(), closeMock: vi.fn() }));
vi.mock('./demo-tenant', () => ({ seedDemoTenant: seedMock }));
vi.mock('../../apps/api/src/database/tenant-context', () => ({ closeTenantClient: closeMock }));

const VARIABLE = 'SEED_DEBUG_ACTIVE_RESOURCES';
let saved: string | undefined;
let lines: string[];

beforeEach(() => {
  saved = process.env[VARIABLE];
  delete process.env[VARIABLE];
  lines = [];
  vi.spyOn(console, 'error').mockImplementation((first: unknown) => void lines.push(String(first)));
  seedMock.mockReset().mockResolvedValue(undefined);
  closeMock.mockReset().mockResolvedValue(undefined);
  vi.resetModules();
  vi.useFakeTimers();
});

afterEach(() => {
  if (saved === undefined) delete process.env[VARIABLE];
  else process.env[VARIABLE] = saved;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Importing the entrypoint runs it; advancing the fake clock lets its promise chain finish. */
async function runEntrypoint(milliseconds = 0): Promise<void> {
  await import('./run');
  await vi.advanceTimersByTimeAsync(milliseconds);
}

describe('db:seed entrypoint', () => {
  it('without the variable: closes the client once, prints nothing and arms no timer', async () => {
    await runEntrypoint();
    expect(closeMock).toHaveBeenCalledTimes(1);
    expect(lines).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('with the variable: prints one line before closing and one after the close returns', async () => {
    process.env[VARIABLE] = '1';
    closeMock.mockImplementation(async () => void lines.push('close'));
    await runEntrypoint();
    expect(lines).toEqual(['[debug] seed: closing the app_tenant client', 'close', '[debug] seed: closeTenantClient() returned']);
  });

  it('with a close that never returns: no "returned" line, and the active resources are reported 15 s later', async () => {
    process.env[VARIABLE] = '1';
    closeMock.mockImplementation(() => new Promise<void>(() => undefined));
    await runEntrypoint(14_999);
    expect(lines).toEqual(['[debug] seed: closing the app_tenant client']);
    await vi.advanceTimersByTimeAsync(1);
    expect(lines).toEqual(['[debug] seed: closing the app_tenant client', '[debug] seed: still alive 15 s later; active resources:']);
  });

  it('still closes the client when the seed fails, and marks the process as failed', async () => {
    const previous = process.exitCode;
    seedMock.mockRejectedValue(new Error('boom'));
    try {
      await runEntrypoint();
      expect(process.exitCode).toBe(1);
      expect(closeMock).toHaveBeenCalledTimes(1);
      expect(lines).toEqual(['Seeding failed:']);
    } finally {
      process.exitCode = previous;
    }
  });
});

/**
 * Under Node 20 with tsx a script of this package that imports apps/api's `client.ts` itself gets a second instance of it, so closing
 * that one leaves the pool of `tenant-context.ts` open and the process never exits. The unit runner cannot reproduce that loading
 * behaviour, so the rule is checked on the sources.
 */
describe('no script of the database package imports the app_tenant client module directly', () => {
  const sources = ['./', '../scripts/'].flatMap((directory) => {
    const base = new URL(directory, import.meta.url);
    return readdirSync(fileURLToPath(base))
      .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
      .map((name) => ({ name, source: readFileSync(fileURLToPath(new URL(name, base)), 'utf8') }));
  });

  it('finds the two scripts that close that client', () => {
    expect(sources.map((file) => file.name)).toEqual(expect.arrayContaining(['run.ts', 'reset-demo-tenant.ts']));
  });

  it.each(sources)('$name', ({ source }) => {
    expect(source).not.toContain("apps/api/src/database/client'");
  });
});
