import { UnauthorizedException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PlatformAuthService } from './platform-auth.service';

/** Mirrors auth/services/auth.service.spec.ts's mocking convention, applied to the structurally
 * separate SuperAdmin login path — no withTenantTransaction mock needed since PlatformAuthService
 * never opens one (there is no tenant). FASE 19 B1b: login / refresh run inside an `app_platform`
 * transaction holding FOR SHARE on the admin row (mocked as `platformDb.transaction`). */
const EPOCH = new Date('2026-12-15T12:00:00.123Z');
const ACTIVE_ADMIN = {
  id: 'admin-1',
  email: 'root@example.com',
  passwordHash: 'stored-hash',
  fullName: 'Root Admin',
  status: 'active',
  credentialsValidSince: EPOCH,
  createdAt: new Date('2026-01-01T00:00:00Z'),
};
const LIVE_TOKEN = {
  id: 'rt-1',
  platformAdminId: 'admin-1',
  tokenHash: 'hashed-refresh',
  expiresAt: new Date(Date.now() + 100_000),
  revokedAt: null,
  credentialsValidSince: EPOCH,
};

function buildService() {
  const tx = { marker: 'tx' };
  const platformAdminsRepository = { findByEmail: vi.fn(), findById: vi.fn(), lockForShare: vi.fn() };
  const platformRefreshTokensRepository = {
    create: vi.fn(),
    findByHash: vi.fn(),
    revoke: vi.fn().mockResolvedValue(true),
    revokeAllForAdmin: vi.fn().mockResolvedValue(0),
  };
  const passwordService = { verify: vi.fn() };
  const accessTokenService = { issuePlatform: vi.fn().mockResolvedValue({ token: 'access-token', expiresInSeconds: 900 }) };
  const refreshTokenService = {
    generate: vi
      .fn()
      .mockReturnValue({ token: 'raw-refresh', tokenHash: 'hashed-refresh', expiresAt: new Date(Date.now() + 1000) }),
    hash: vi.fn().mockReturnValue('hashed-refresh'),
  };
  const csrfTokenService = { generate: vi.fn().mockReturnValue('csrf-token') };
  const platformDb = { transaction: vi.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)) };

  const service = new PlatformAuthService(
    platformAdminsRepository as never,
    platformRefreshTokensRepository as never,
    passwordService as never,
    accessTokenService as never,
    refreshTokenService as never,
    csrfTokenService as never,
    platformDb as never,
  );

  return { service, tx, platformDb, platformAdminsRepository, platformRefreshTokensRepository, passwordService, accessTokenService, refreshTokenService };
}

describe('PlatformAuthService', () => {
  let harness: ReturnType<typeof buildService>;

  beforeEach(() => {
    harness = buildService();
  });

  describe('login', () => {
    it('rejects an unknown email with the generic message and still runs a dummy hash verify', async () => {
      harness.platformAdminsRepository.findByEmail.mockResolvedValue(undefined);
      await expect(harness.service.login({ email: 'nobody@example.com', password: 'x' }, {})).rejects.toThrow(
        'Invalid email or password.',
      );
      expect(harness.passwordService.verify).toHaveBeenCalled();
      expect(harness.platformDb.transaction).not.toHaveBeenCalled();
    });

    it('rejects a disabled admin with the same generic message, before any transaction or token', async () => {
      harness.platformAdminsRepository.findByEmail.mockResolvedValue({ ...ACTIVE_ADMIN, status: 'disabled' });
      await expect(harness.service.login({ email: ACTIVE_ADMIN.email, password: 'x' }, {})).rejects.toThrow(
        'Invalid email or password.',
      );
      expect(harness.platformDb.transaction).not.toHaveBeenCalled();
      expect(harness.platformRefreshTokensRepository.create).not.toHaveBeenCalled();
      expect(harness.accessTokenService.issuePlatform).not.toHaveBeenCalled();
    });

    it('rejects a wrong password with the same generic message', async () => {
      harness.platformAdminsRepository.findByEmail.mockResolvedValue(ACTIVE_ADMIN);
      harness.passwordService.verify.mockResolvedValue(false);
      await expect(harness.service.login({ email: ACTIVE_ADMIN.email, password: 'wrong' }, {})).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('issues a session on valid credentials, never exposing the password hash; the token carries the epoch and the refresh row stores it, inside ONE transaction under FOR SHARE', async () => {
      harness.platformAdminsRepository.findByEmail.mockResolvedValue(ACTIVE_ADMIN);
      harness.platformAdminsRepository.lockForShare.mockResolvedValue(ACTIVE_ADMIN);
      harness.passwordService.verify.mockResolvedValue(true);

      const session = await harness.service.login({ email: ACTIVE_ADMIN.email, password: 'correct' }, {});

      expect(session.accessToken).toBe('access-token');
      expect(session.admin).not.toHaveProperty('passwordHash');
      expect(harness.platformAdminsRepository.lockForShare).toHaveBeenCalledWith(harness.tx, 'admin-1');
      expect(harness.accessTokenService.issuePlatform).toHaveBeenCalledWith('admin-1', EPOCH.getTime());
      const [row, executor] = harness.platformRefreshTokensRepository.create.mock.calls[0] ?? [];
      expect(row).toMatchObject({ platformAdminId: 'admin-1', credentialsValidSince: EPOCH });
      expect(executor).toBe(harness.tx);
    });

    it.each([
      ['disabled while the password was being verified', { ...ACTIVE_ADMIN, status: 'disabled' }],
      ['password changed / re-enabled meanwhile (epoch moved)', { ...ACTIVE_ADMIN, credentialsValidSince: new Date(EPOCH.getTime() + 1) }],
      ['row vanished', undefined],
    ])('a login that lost the race — admin %s — issues NO credential (nothing inserted, no access token)', async (_label, lockedRow) => {
      harness.platformAdminsRepository.findByEmail.mockResolvedValue(ACTIVE_ADMIN);
      harness.platformAdminsRepository.lockForShare.mockResolvedValue(lockedRow);
      harness.passwordService.verify.mockResolvedValue(true);
      await expect(harness.service.login({ email: ACTIVE_ADMIN.email, password: 'correct' }, {})).rejects.toThrow('Invalid email or password.');
      expect(harness.platformRefreshTokensRepository.create).not.toHaveBeenCalled();
      expect(harness.accessTokenService.issuePlatform).not.toHaveBeenCalled();
    });
  });

  describe('refresh', () => {
    it('rejects when no token is presented', async () => {
      await expect(harness.service.refresh(undefined, {})).rejects.toThrow('Invalid or expired session.');
    });

    it('treats a revoked (already-rotated) token being reused as possible theft and revokes every session', async () => {
      harness.platformRefreshTokensRepository.findByHash.mockResolvedValue({ ...LIVE_TOKEN, revokedAt: new Date() });
      await expect(harness.service.refresh('reused-token', {})).rejects.toThrow('Invalid or expired session.');
      expect(harness.platformRefreshTokensRepository.revokeAllForAdmin).toHaveBeenCalledWith('admin-1');
      expect(harness.platformDb.transaction).not.toHaveBeenCalled();
    });

    it('rotates inside ONE transaction: lock FOR SHARE, conditional revoke of the old token, new token under the same epoch', async () => {
      harness.platformRefreshTokensRepository.findByHash.mockResolvedValue(LIVE_TOKEN);
      harness.platformAdminsRepository.lockForShare.mockResolvedValue(ACTIVE_ADMIN);

      const session = await harness.service.refresh('valid-token', {});

      expect(harness.platformAdminsRepository.lockForShare).toHaveBeenCalledWith(harness.tx, 'admin-1');
      expect(harness.platformRefreshTokensRepository.revoke).toHaveBeenCalledWith('rt-1', harness.tx);
      const [row, executor] = harness.platformRefreshTokensRepository.create.mock.calls[0] ?? [];
      expect(row).toMatchObject({ rotatedFromId: 'rt-1', credentialsValidSince: EPOCH });
      expect(executor).toBe(harness.tx);
      expect(harness.accessTokenService.issuePlatform).toHaveBeenCalledWith('admin-1', EPOCH.getTime());
      expect(session.admin.id).toBe('admin-1');
      expect(harness.platformRefreshTokensRepository.revokeAllForAdmin).not.toHaveBeenCalled();
    });

    it.each([
      ['a disabled admin', { ...ACTIVE_ADMIN, status: 'disabled' }],
      ['a missing admin', undefined],
      ['an admin whose epoch moved after the token was issued (disable/enable/password change)', { ...ACTIVE_ADMIN, credentialsValidSince: new Date(EPOCH.getTime() + 1) }],
    ])('refuses %s: no rotation, no new token, no revoke-all', async (_label, lockedRow) => {
      harness.platformRefreshTokensRepository.findByHash.mockResolvedValue(LIVE_TOKEN);
      harness.platformAdminsRepository.lockForShare.mockResolvedValue(lockedRow);
      await expect(harness.service.refresh('valid-token', {})).rejects.toThrow('Invalid or expired session.');
      expect(harness.platformRefreshTokensRepository.revoke).not.toHaveBeenCalled();
      expect(harness.platformRefreshTokensRepository.create).not.toHaveBeenCalled();
      expect(harness.accessTokenService.issuePlatform).not.toHaveBeenCalled();
    });

    it('refuses a token issued before B1b (NULL epoch) even for an active admin', async () => {
      harness.platformRefreshTokensRepository.findByHash.mockResolvedValue({ ...LIVE_TOKEN, credentialsValidSince: null });
      harness.platformAdminsRepository.lockForShare.mockResolvedValue(ACTIVE_ADMIN);
      await expect(harness.service.refresh('legacy-token', {})).rejects.toThrow('Invalid or expired session.');
      expect(harness.platformRefreshTokensRepository.create).not.toHaveBeenCalled();
    });

    it('rotation is CONDITIONAL: when another request already revoked the token (revoke -> false) no second chain is created and it is treated as reuse', async () => {
      harness.platformRefreshTokensRepository.findByHash.mockResolvedValue(LIVE_TOKEN);
      harness.platformAdminsRepository.lockForShare.mockResolvedValue(ACTIVE_ADMIN);
      harness.platformRefreshTokensRepository.revoke.mockResolvedValue(false);

      await expect(harness.service.refresh('valid-token', {})).rejects.toThrow('Invalid or expired session.');

      expect(harness.platformRefreshTokensRepository.create).not.toHaveBeenCalled();
      expect(harness.accessTokenService.issuePlatform).not.toHaveBeenCalled();
      expect(harness.platformRefreshTokensRepository.revokeAllForAdmin).toHaveBeenCalledWith('admin-1');
    });
  });

  describe('logout', () => {
    it('is a no-op (succeeds) when no token is presented', async () => {
      await expect(harness.service.logout(undefined)).resolves.toBeUndefined();
      expect(harness.platformRefreshTokensRepository.revoke).not.toHaveBeenCalled();
    });

    it('revokes the presented token', async () => {
      harness.platformRefreshTokensRepository.findByHash.mockResolvedValue(LIVE_TOKEN);
      await harness.service.logout('valid-token');
      expect(harness.platformRefreshTokensRepository.revoke).toHaveBeenCalledWith('rt-1');
    });
  });

  describe('me', () => {
    it('returns the current admin view without the password hash', async () => {
      harness.platformAdminsRepository.findById.mockResolvedValue(ACTIVE_ADMIN);
      const view = await harness.service.me('admin-1', EPOCH.getTime());
      expect(view).not.toHaveProperty('passwordHash');
      expect(view).toEqual({ id: 'admin-1', email: ACTIVE_ADMIN.email, fullName: ACTIVE_ADMIN.fullName, status: 'active' });
    });

    it('rejects if the admin no longer exists', async () => {
      harness.platformAdminsRepository.findById.mockResolvedValue(undefined);
      await expect(harness.service.me('admin-1', EPOCH.getTime())).rejects.toThrow('Invalid or expired session.');
    });

    it('rejects a disabled admin', async () => {
      harness.platformAdminsRepository.findById.mockResolvedValue({ ...ACTIVE_ADMIN, status: 'disabled' });
      await expect(harness.service.me('admin-1', EPOCH.getTime())).rejects.toThrow('Invalid or expired session.');
    });

    it.each([EPOCH.getTime() - 1, EPOCH.getTime() + 1, undefined])('rejects a stale or absent credentials version (%j)', async (cv) => {
      harness.platformAdminsRepository.findById.mockResolvedValue(ACTIVE_ADMIN);
      await expect(harness.service.me('admin-1', cv)).rejects.toThrow('Invalid or expired session.');
    });
  });
});
