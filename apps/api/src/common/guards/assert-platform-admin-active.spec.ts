import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { assertPlatformAdminActive } from './assert-platform-admin-active';

// Mock-repository unit tests of the decision only; no PostgreSQL is involved.
const repoReturning = (value: unknown) => ({ findById: vi.fn().mockResolvedValue(value) });

describe('assertPlatformAdminActive (WSR-H6 U1)', () => {
  it('lets an active admin continue and looks it up by id', async () => {
    const repo = repoReturning({ id: 'admin-1', status: 'active' });
    await expect(assertPlatformAdminActive(repo, 'admin-1')).resolves.toBeUndefined();
    expect(repo.findById.mock.calls).toEqual([['admin-1']]); // exactly one lookup, with exactly the id received
  });

  it('passes the id through untouched (it is only a platform_admins key, never reinterpreted)', async () => {
    const repo = repoReturning({ id: 'some-other-id', status: 'active' });
    await assertPlatformAdminActive(repo, 'some-other-id');
    expect(repo.findById.mock.calls).toEqual([['some-other-id']]);
  });

  it('answers the very same 403 (status, message and body) for disabled, missing, unexpected status and lookup error', async () => {
    const repos = [
      repoReturning({ status: 'disabled' }),
      repoReturning(undefined),
      repoReturning({ status: 'suspended' }),
      repoReturning({ status: '' }),
      { findById: vi.fn().mockRejectedValue(new Error('boom')) },
    ];
    const errors = await Promise.all(repos.map((r) => assertPlatformAdminActive(r, 'admin-1').catch((e: unknown) => e as ForbiddenException)));
    for (const e of errors) {
      expect(e).toBeInstanceOf(ForbiddenException);
      expect(e.getStatus()).toBe(403);
      expect(e.getResponse()).toEqual(errors[0]!.getResponse());
      expect(e.message).toBe('Platform admin access is not active.');
    }
  });

  it('denies a disabled admin', async () => {
    await expect(assertPlatformAdminActive(repoReturning({ id: 'admin-1', status: 'disabled' }), 'admin-1')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('denies a missing admin', async () => {
    await expect(assertPlatformAdminActive(repoReturning(undefined), 'admin-1')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it.each(['', 'ACTIVE', 'suspended', undefined, null])('denies any status other than exactly "active" (%j)', async (status) => {
    await expect(assertPlatformAdminActive(repoReturning({ id: 'admin-1', status }), 'admin-1')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('fails closed with the same 403 when the lookup throws, without leaking the error', async () => {
    const repo = { findById: vi.fn().mockRejectedValue(new Error('connection refused: secret-host')) };
    const err = await assertPlatformAdminActive(repo, 'admin-1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ForbiddenException);
    expect((err as ForbiddenException).message).not.toContain('secret-host');
    expect(JSON.stringify((err as ForbiddenException).getResponse())).not.toContain('secret-host');
    expect(repo.findById.mock.calls).toEqual([['admin-1']]);
  });

  it('queries again on every call (no memoised result)', async () => {
    const repo = { findById: vi.fn().mockResolvedValueOnce({ status: 'active' }).mockResolvedValueOnce({ status: 'disabled' }) };
    await expect(assertPlatformAdminActive(repo, 'admin-1')).resolves.toBeUndefined();
    await expect(assertPlatformAdminActive(repo, 'admin-1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.findById).toHaveBeenCalledTimes(2);
  });
});
