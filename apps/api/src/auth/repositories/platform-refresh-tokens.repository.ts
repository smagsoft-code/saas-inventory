import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { PLATFORM_DATABASE } from '../../database/database.module';
import type { PlatformDatabase } from '../../database/platform-client';
import { platformAdminRefreshTokens } from '../../database/schema';
import { revokeAllRefreshTokensForAdmin, type PlatformExecutor } from '../platform-admin-lifecycle/platform-admin-lifecycle.core';

export interface PlatformRefreshTokenRow {
  id: string;
  platformAdminId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  /** B1b: the admin's `credentials_valid_since` at issuance. NULL (a row from before B1b) is never valid. */
  credentialsValidSince: Date | null;
}

/**
 * Server-side session store for platform-admin (SuperAdmin) refresh tokens — mirrors
 * RefreshTokensRepository's shape exactly, but reads/writes via the `app_platform` connection
 * (BYPASSRLS) since `platform_admin_refresh_tokens` has no tenant dimension to filter by, same
 * posture as PlatformAdminsRepository. No `withTenantTransaction()` here — there is no tenant to
 * `SET LOCAL app.tenant_id` to.
 *
 * B1b: every write takes an optional executor (a transaction), revocation only touches rows still live
 * (`revoked_at IS NULL`, so the original revocation instant is never overwritten) and reports whether it did.
 */
@Injectable()
export class PlatformRefreshTokensRepository {
  constructor(@Inject(PLATFORM_DATABASE) private readonly platformDb: PlatformDatabase) {}

  async create(
    values: {
      id: string;
      platformAdminId: string;
      tokenHash: string;
      expiresAt: Date;
      credentialsValidSince: Date;
      rotatedFromId?: string | undefined;
      userAgent?: string | undefined;
      ipAddress?: string | undefined;
    },
    executor?: PlatformExecutor,
  ): Promise<void> {
    await (executor ?? this.platformDb).insert(platformAdminRefreshTokens).values(values);
  }

  async findByHash(tokenHash: string): Promise<PlatformRefreshTokenRow | undefined> {
    const [row] = await this.platformDb
      .select()
      .from(platformAdminRefreshTokens)
      .where(eq(platformAdminRefreshTokens.tokenHash, tokenHash));
    return row;
  }

  /** Conditional revocation: `true` only when THIS call changed the row from live to revoked. `false` means it was already revoked (a concurrent rotation or a
   * replay) — the caller must treat that as token reuse, never as success. */
  async revoke(id: string, executor?: PlatformExecutor): Promise<boolean> {
    const rows = await (executor ?? this.platformDb)
      .update(platformAdminRefreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(platformAdminRefreshTokens.id, id), isNull(platformAdminRefreshTokens.revokedAt)))
      .returning({ id: platformAdminRefreshTokens.id });
    return rows.length === 1;
  }

  /** "Log out everywhere" / reuse-detection primitive — mirrors
   * RefreshTokensRepository.revokeAllForUser (threat-model.md's "Stolen / replayed JWT" reuse
   * mitigation), applied to the higher-value platform-admin credential. Only live rows; returns how many it closed. */
  async revokeAllForAdmin(platformAdminId: string, executor?: PlatformExecutor): Promise<number> {
    return revokeAllRefreshTokensForAdmin(executor ?? this.platformDb, platformAdminId);
  }
}
