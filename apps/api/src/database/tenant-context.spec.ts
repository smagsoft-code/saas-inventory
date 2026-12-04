import { beforeEach, describe, expect, it, vi } from 'vitest';
import { closeTenantClient } from './tenant-context';

/** No database, no connection: the client module is replaced by doubles. */
const { closeMock } = vi.hoisted(() => ({ closeMock: vi.fn() }));
vi.mock('./client', () => ({ closePostgresClient: closeMock, getDb: vi.fn() }));

describe('closeTenantClient — the way a script closes the client that withTenantTransaction() uses', () => {
  beforeEach(() => {
    closeMock.mockReset();
  });

  it('closes the client of the module that tenant-context itself imports, once, and resolves only after it has closed', async () => {
    let finish: () => void = () => undefined;
    closeMock.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));
    let resolved = false;
    const closing = closeTenantClient().then(() => (resolved = true));
    await Promise.resolve();
    expect(closeMock).toHaveBeenCalledTimes(1);
    expect(resolved).toBe(false);
    finish();
    await closing;
    expect(resolved).toBe(true);
  });

  it('propagates a failure of the close', async () => {
    closeMock.mockRejectedValue(new Error('close failed'));
    await expect(closeTenantClient()).rejects.toThrow('close failed');
  });
});
