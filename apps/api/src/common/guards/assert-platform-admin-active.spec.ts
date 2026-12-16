import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { assertPlatformAdminActive } from './assert-platform-admin-active';

// Mock-repository unit tests of the decision only; no PostgreSQL is involved.
// B1b: the epoch (`credentialsValidSince`) and the token's `cv` claim (its ms value) are part of the decision.
const EPOCH = new Date('2026-12-15T12:00:00.123Z');
const CV = EPOCH.getTime();
const activeRow = (overrides: Record<string, unknown> = {}) => ({ id: 'admin-1', status: 'active', credentialsValidSince: EPOCH, ...overrides });
const repoReturning = (value: unknown) => ({ findById: vi.fn().mockResolvedValue(value) });

/** Awaits a promise that must reject with a ForbiddenException and returns it typed (narrowed with instanceof, no casts). */
async function rejectionOf(promise: Promise<unknown>): Promise<ForbiddenException> {
  try {
    await promise;
  } catch (error: unknown) {
    if (error instanceof ForbiddenException) return error;
    throw error;
  }
  throw new Error('Expected a ForbiddenException rejection, but the promise resolved.');
}

describe('assertPlatformAdminActive (WSR-H6 U1, B1b epoch)', () => {
  it('lets an active admin with the matching epoch continue, looks it up by id and returns the row it read', async () => {
    const row = activeRow();
    const repo = repoReturning(row);
    await expect(assertPlatformAdminActive(repo, 'admin-1', CV)).resolves.toBe(row);
    expect(repo.findById.mock.calls).toEqual([['admin-1']]); // exactly one lookup, with exactly the id received
  });

  it('passes the id through untouched (it is only a platform_admins key, never reinterpreted)', async () => {
    const repo = repoReturning(activeRow({ id: 'some-other-id' }));
    await assertPlatformAdminActive(repo, 'some-other-id', CV);
    expect(repo.findById.mock.calls).toEqual([['some-other-id']]);
  });

  it('answers the very same 403 (status, message and body) for disabled, missing, unexpected status, stale epoch, no claim and lookup error', async () => {
    const repos = [
      repoReturning(activeRow({ status: 'disabled' })),
      repoReturning(undefined),
      repoReturning(activeRow({ status: 'suspended' })),
      repoReturning(activeRow({ status: '' })),
      repoReturning(activeRow({ credentialsValidSince: new Date(CV + 1) })),
      { findById: vi.fn().mockRejectedValue(new Error('boom')) },
    ];
    const errors = await Promise.all(repos.map((r) => rejectionOf(assertPlatformAdminActive(r, 'admin-1', CV))));
    errors.push(await rejectionOf(assertPlatformAdminActive(repoReturning(activeRow()), 'admin-1', undefined)));
    for (const e of errors) {
      expect(e).toBeInstanceOf(ForbiddenException);
      expect(e.getStatus()).toBe(403);
      expect(e.getResponse()).toEqual(errors[0]!.getResponse());
      expect(e.message).toBe('Platform admin access is not active.');
    }
  });

  it('denies a disabled admin and a missing admin', async () => {
    await expect(assertPlatformAdminActive(repoReturning(activeRow({ status: 'disabled' })), 'admin-1', CV)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(assertPlatformAdminActive(repoReturning(undefined), 'admin-1', CV)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it.each(['', 'ACTIVE', 'suspended', undefined, null])('denies any status other than exactly "active" (%j)', async (status) => {
    await expect(assertPlatformAdminActive(repoReturning(activeRow({ status })), 'admin-1', CV)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('fails closed with the same 403 when the lookup throws, without leaking the error', async () => {
    const repo = { findById: vi.fn().mockRejectedValue(new Error('connection refused: secret-host')) };
    const err = await rejectionOf(assertPlatformAdminActive(repo, 'admin-1', CV));
    expect(err).toBeInstanceOf(ForbiddenException);
    expect(err.message).not.toContain('secret-host');
    expect(JSON.stringify(err.getResponse())).not.toContain('secret-host');
    expect(repo.findById.mock.calls).toEqual([['admin-1']]);
  });

  it('queries again on every call (no memoised result)', async () => {
    const repo = { findById: vi.fn().mockResolvedValueOnce(activeRow()).mockResolvedValueOnce(activeRow({ status: 'disabled' })) };
    await expect(assertPlatformAdminActive(repo, 'admin-1', CV)).resolves.toMatchObject({ status: 'active' });
    await expect(assertPlatformAdminActive(repo, 'admin-1', CV)).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.findById).toHaveBeenCalledTimes(2);
  });

  describe('credentials epoch (B1b) — equality of the token `cv` with `platform_admins.credentials_valid_since`, at millisecond precision', () => {
    it('a token issued BEFORE the current epoch (older cv) is refused even though the admin is active again', async () => {
      await expect(assertPlatformAdminActive(repoReturning(activeRow()), 'admin-1', CV - 1)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(assertPlatformAdminActive(repoReturning(activeRow()), 'admin-1', CV - 3_600_000)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('a cv NEWER than the stored epoch is refused too: only an exact match is valid', async () => {
      await expect(assertPlatformAdminActive(repoReturning(activeRow()), 'admin-1', CV + 1)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('the SAME-SECOND boundary: a cv one millisecond off is refused, an exact match is accepted (no iat-style second granularity)', async () => {
      const sameSecondLater = new Date(Math.floor(CV / 1000) * 1000 + 999).getTime();
      expect(Math.floor(sameSecondLater / 1000)).toBe(Math.floor(CV / 1000)); // same second as the epoch
      await expect(assertPlatformAdminActive(repoReturning(activeRow()), 'admin-1', sameSecondLater)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(assertPlatformAdminActive(repoReturning(activeRow()), 'admin-1', CV)).resolves.toBeDefined();
    });

    it('a token without the claim (issued before B1b) is refused', async () => {
      await expect(assertPlatformAdminActive(repoReturning(activeRow()), 'admin-1', undefined)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it.each([undefined, null, 'not-a-date', CV])('a row without a real Date epoch (%j) is refused (fail closed)', async (credentialsValidSince) => {
      await expect(assertPlatformAdminActive(repoReturning(activeRow({ credentialsValidSince })), 'admin-1', CV)).rejects.toBeInstanceOf(ForbiddenException);
    });
  });
});
