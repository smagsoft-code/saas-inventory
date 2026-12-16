import { Inject, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { generateId } from '@saas-inventory/shared';
import { PLATFORM_DATABASE } from '../../database/database.module';
import type { PlatformDatabase } from '../../database/platform-client';
import { credentialsVersionOf, epochMatches, type PlatformExecutor } from '../platform-admin-lifecycle/platform-admin-lifecycle.core';
import { CsrfTokenService } from '../csrf/csrf-token.service';
import { PasswordService } from '../password/password.service';
import { PlatformAdminsRepository, type PlatformAdminRow } from '../repositories/platform-admins.repository';
import { PlatformRefreshTokensRepository } from '../repositories/platform-refresh-tokens.repository';
import { AccessTokenService } from '../tokens/access-token.service';
import { RefreshTokenService } from '../tokens/refresh-token.service';
import type { SessionRequestMeta } from './auth.service';

/** Same fixed, valid Argon2id dummy hash as AuthService — closes the same timing side-channel
 * (security.md §6) for the platform-admin login path. Kept as its own constant rather than
 * exported/shared from auth.service.ts: the two login paths are deliberately independent code, not
 * sharing internals beyond the stateless services (PasswordService, AccessTokenService, ...). */
const DUMMY_PASSWORD_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$Wk+k4Aqt+cNKE8Icr0KpWA$5llxil2sQA4Rx7RKjXDW2hQ/6E+CEGDr2eypUF2nc4Q';

export interface AuthenticatedPlatformAdminView {
  id: string;
  email: string;
  fullName: string;
  status: string;
}

export interface IssuedPlatformSession {
  accessToken: string;
  accessTokenTtlSeconds: number;
  refreshToken: string;
  refreshTokenTtlSeconds: number;
  csrfToken: string;
  admin: AuthenticatedPlatformAdminView;
}

function invalidCredentials(): UnauthorizedException {
  return new UnauthorizedException('Invalid email or password.');
}

function invalidSession(): UnauthorizedException {
  return new UnauthorizedException('Invalid or expired session.');
}

function toView(admin: PlatformAdminRow): AuthenticatedPlatformAdminView {
  return { id: admin.id, email: admin.email, fullName: admin.fullName, status: admin.status };
}

/**
 * SuperAdmin authentication (multi-tenancy.md#superadmin-vs-tenant, FASE 11) — structurally
 * parallel to AuthService, never sharing a code path with it: no `withTenantTransaction` (there is
 * no tenant), no tenant RBAC, a completely separate token/cookie/session-store namespace. Mirrors
 * AuthService's login/refresh/logout/me shape deliberately, so the two are easy to compare and
 * audit side by side, not because they are the same concern.
 */
@Injectable()
export class PlatformAuthService {
  private readonly logger = new Logger(PlatformAuthService.name);

  constructor(
    private readonly platformAdminsRepository: PlatformAdminsRepository,
    private readonly platformRefreshTokensRepository: PlatformRefreshTokensRepository,
    private readonly passwordService: PasswordService,
    private readonly accessTokenService: AccessTokenService,
    private readonly refreshTokenService: RefreshTokenService,
    private readonly csrfTokenService: CsrfTokenService,
    @Inject(PLATFORM_DATABASE) private readonly platformDb: PlatformDatabase,
  ) {}

  async login(input: { email: string; password: string }, meta: SessionRequestMeta): Promise<IssuedPlatformSession> {
    const email = input.email.trim().toLowerCase();
    const admin = await this.platformAdminsRepository.findByEmail(email);
    if (!admin || admin.status !== 'active') {
      await this.passwordService.verify(DUMMY_PASSWORD_HASH, input.password);
      throw invalidCredentials();
    }

    const passwordOk = await this.passwordService.verify(admin.passwordHash, input.password);
    if (!passwordOk) {
      throw invalidCredentials();
    }

    // B1b: the password check above is slow and unlocked. Re-check the admin under `FOR SHARE` in the SAME transaction that inserts the refresh token: a disable /
    // password change that committed meanwhile (the epoch moved) makes the password we just verified stale, so no credential is issued; one that starts later
    // waits for this transaction and then revokes what it created.
    return this.platformDb.transaction(async (tx) => {
      const locked = await this.platformAdminsRepository.lockForShare(tx, admin.id);
      if (!locked || locked.status !== 'active' || !epochMatches(admin.credentialsValidSince, locked.credentialsValidSince)) {
        throw invalidCredentials();
      }
      return this.issueSession(locked, meta, undefined, tx);
    });
  }

  async refresh(rawRefreshToken: string | undefined, meta: SessionRequestMeta): Promise<IssuedPlatformSession> {
    if (!rawRefreshToken) {
      throw invalidSession();
    }
    const tokenHash = this.refreshTokenService.hash(rawRefreshToken);
    const existing = await this.platformRefreshTokensRepository.findByHash(tokenHash);
    if (!existing) {
      throw invalidSession();
    }

    if (existing.revokedAt || existing.expiresAt.getTime() < Date.now()) {
      if (existing.revokedAt) {
        // B1b D: a token revoked by the LIFECYCLE (disable / re-enable / password change) carries an OLDER credentials epoch than the admin now has. Replaying
        // it is not evidence of theft of the CURRENT sessions: plain 401, and the current epoch's refresh tokens stay alive (otherwise anyone holding an old
        // cookie could log the legitimate admin out at will). Only a token of the CURRENT epoch that was revoked (rotated OR logged out — both set `revoked_at` without moving the epoch) and is replayed keeps the
        // defensive response: assume compromise and close every live refresh token of the admin (threat-model.md, same as AuthService.refresh).
        // Fail-safe: a read error propagates (never becomes a decision); a missing admin or a NULL epoch is "not current" -> no mass revocation.
        const admin = await this.platformAdminsRepository.findById(existing.platformAdminId);
        if (admin && epochMatches(existing.credentialsValidSince, admin.credentialsValidSince)) {
          await this.platformRefreshTokensRepository.revokeAllForAdmin(existing.platformAdminId);
        } else {
          // Structured, no token / hash / secret: ids and a reason only.
          this.logger.warn({
            event: 'platform_refresh_old_epoch_reuse',
            reason: admin ? 'epoch_not_current' : 'admin_missing',
            platformAdminId: existing.platformAdminId,
            refreshTokenId: existing.id,
          });
        }
      }
      throw invalidSession();
    }

    // B1b: status check, conditional rotation and insertion of the new token are ONE transaction holding `FOR SHARE` on the admin row. A disable / re-enable /
    // password change either committed before (we see the new state and refuse) or waits for us and then revokes the token we create. The token must also have been
    // issued under the admin's CURRENT credentials epoch.
    const outcome = await this.platformDb.transaction(async (tx) => {
      const admin = await this.platformAdminsRepository.lockForShare(tx, existing.platformAdminId);
      if (!admin || admin.status !== 'active' || !epochMatches(existing.credentialsValidSince, admin.credentialsValidSince)) {
        return { kind: 'invalid' as const };
      }
      // Conditional: only the request that actually flips revoked_at from NULL wins the rotation. A concurrent request with the same token gets 'reuse'.
      const rotated = await this.platformRefreshTokensRepository.revoke(existing.id, tx);
      if (!rotated) {
        return { kind: 'reuse' as const };
      }
      return { kind: 'ok' as const, session: await this.issueSession(admin, meta, existing.id, tx) };
    });
    if (outcome.kind === 'reuse') {
      await this.platformRefreshTokensRepository.revokeAllForAdmin(existing.platformAdminId);
    }
    if (outcome.kind !== 'ok') {
      throw invalidSession();
    }
    return outcome.session;
  }

  /** Idempotent by design, never reveals whether the presented token was valid — same posture as
   * AuthService.logout. */
  async logout(rawRefreshToken: string | undefined): Promise<void> {
    if (!rawRefreshToken) {
      return;
    }
    const tokenHash = this.refreshTokenService.hash(rawRefreshToken);
    const existing = await this.platformRefreshTokensRepository.findByHash(tokenHash);
    if (!existing || existing.revokedAt) {
      return;
    }
    await this.platformRefreshTokensRepository.revoke(existing.id);
  }

  async me(adminId: string, credentialsVersion: number | undefined): Promise<AuthenticatedPlatformAdminView> {
    const admin = await this.platformAdminsRepository.findById(adminId);
    if (!admin || admin.status !== 'active' || credentialsVersion === undefined || credentialsVersion !== credentialsVersionOf(admin.credentialsValidSince)) {
      throw invalidSession();
    }
    return toView(admin);
  }

  private async issueSession(
    admin: PlatformAdminRow,
    meta: SessionRequestMeta,
    rotatedFromId: string | undefined,
    executor: PlatformExecutor,
  ): Promise<IssuedPlatformSession> {
    const access = await this.accessTokenService.issuePlatform(admin.id, credentialsVersionOf(admin.credentialsValidSince));
    const refresh = this.refreshTokenService.generate();

    await this.platformRefreshTokensRepository.create(
      {
        id: generateId(),
        platformAdminId: admin.id,
        tokenHash: refresh.tokenHash,
        expiresAt: refresh.expiresAt,
        credentialsValidSince: admin.credentialsValidSince,
        rotatedFromId,
        userAgent: meta.userAgent,
        ipAddress: meta.ipAddress,
      },
      executor,
    );

    return {
      accessToken: access.token,
      accessTokenTtlSeconds: access.expiresInSeconds,
      refreshToken: refresh.token,
      refreshTokenTtlSeconds: Math.round((refresh.expiresAt.getTime() - Date.now()) / 1000),
      csrfToken: this.csrfTokenService.generate(),
      admin: toView(admin),
    };
  }
}
