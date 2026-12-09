import { UnauthorizedException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { platformSupportReader, tenantUserReader, type StockReader } from '../context/stock-reader';
import { getStockReader } from './current-stock-reader.decorator';

// Tests the pure function the decorator wraps: no NestJS internals.
describe('getStockReader', () => {
  it('returns the reader TenantGuard built, as is', () => {
    const user = tenantUserReader('tenant-1', 'user-1');
    const support = platformSupportReader('tenant-1', 'admin-1', 'session-1');
    expect(getStockReader({ stockReader: user })).toBe(user);
    expect(getStockReader({ stockReader: support })).toBe(support);
  });

  it('refuses a request without a reader with the same 401 as CurrentReaderId', () => {
    const error = (() => {
      try {
        getStockReader({});
      } catch (e) {
        return e;
      }
    })();
    expect(error).toBeInstanceOf(UnauthorizedException);
    expect((error as UnauthorizedException).message).toBe('Authentication required.');
  });

  it('refuses a reader of an unknown shape', () => {
    for (const bad of [null, {}, { kind: 'all', tenantId: 't' }, { kind: 'user', userId: 'u' }]) {
      expect(() => getStockReader({ stockReader: bad as unknown as StockReader })).toThrow(UnauthorizedException);
    }
  });

  it('never derives a reader from the principals or the tenant context sentinels', () => {
    const request = {
      authPrincipal: { userId: 'user-1', identityId: 'i', tenantId: 't', tenantSlug: 's' },
      platformPrincipal: { adminId: 'admin-1' },
      tenantContext: { userId: 'admin-1', identityId: 'admin-1', tenantId: 't', tenantSlug: 's', permissions: [] },
      supportSession: { supportSessionId: 'session-1', tenantId: 't' },
    };
    expect(() => getStockReader(request as never)).toThrow(UnauthorizedException);
  });
});
