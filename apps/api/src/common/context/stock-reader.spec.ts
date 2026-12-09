import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { platformSupportReader, tenantUserReader } from './stock-reader';

// Pure unit tests: no NestJS container, no database.
describe('tenantUserReader', () => {
  it('builds a tenant-user reader with the tenant and the real user id, and nothing else', () => {
    const reader = tenantUserReader('tenant-1', 'user-1');
    expect(reader).toEqual({ kind: 'tenant-user', tenantId: 'tenant-1', userId: 'user-1' });
    expect(Object.keys(reader).sort()).toEqual(['kind', 'tenantId', 'userId']);
  });

  it('is frozen, so it cannot be rewritten after the guard built it', () => {
    const reader = tenantUserReader('tenant-1', 'user-1');
    expect(Object.isFrozen(reader)).toBe(true);
    expect(() => {
      (reader as { userId: string }).userId = 'someone-else';
    }).toThrow(TypeError);
  });

  it.each([
    ['empty tenant id', ['', 'user-1']],
    ['empty user id', ['tenant-1', '']],
    ['missing user id', ['tenant-1', undefined]],
    ['non-string tenant id', [42, 'user-1']],
  ])('refuses %s (fail closed)', (_label, args) => {
    expect(() => tenantUserReader(...(args as [string, string]))).toThrow(ForbiddenException);
  });
});

describe('platformSupportReader', () => {
  it('builds a platform-support reader that keeps the admin id apart from any user id', () => {
    const reader = platformSupportReader('tenant-1', 'admin-1', 'session-1');
    expect(reader).toEqual({ kind: 'platform-support', tenantId: 'tenant-1', adminId: 'admin-1', supportSessionId: 'session-1' });
    expect(reader).not.toHaveProperty('userId');
    expect(reader).not.toHaveProperty('identityId');
  });

  it('is frozen', () => {
    const reader = platformSupportReader('tenant-1', 'admin-1', 'session-1');
    expect(Object.isFrozen(reader)).toBe(true);
  });

  it.each([
    ['empty tenant id', ['', 'admin-1', 'session-1']],
    ['empty admin id', ['tenant-1', '', 'session-1']],
    ['empty session id', ['tenant-1', 'admin-1', '']],
    ['missing session id', ['tenant-1', 'admin-1', undefined]],
  ])('refuses %s (fail closed)', (_label, args) => {
    expect(() => platformSupportReader(...(args as [string, string, string]))).toThrow(ForbiddenException);
  });

  it('carries no precomputed scope in either variant', () => {
    expect(tenantUserReader('t', 'u')).not.toHaveProperty('scope');
    expect(platformSupportReader('t', 'a', 's')).not.toHaveProperty('scope');
  });
});
