import { Injectable } from '@nestjs/common';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { authRefreshTokens } from '../../database/schema';
import type { TenantTransaction } from '../../database/tenant-context';

export interface RefreshTokenRow {
  id: string;
  tenantId: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  rotatedFromId: string | null;
}

@Injectable()
export class RefreshTokensRepository {
  async create(
    tx: TenantTransaction,
    values: {
      id: string;
      tenantId: string;
      userId: string;
      tokenHash: string;
      expiresAt: Date;
      rotatedFromId?: string | undefined;
      userAgent?: string | undefined;
      ipAddress?: string | undefined;
    },
  ): Promise<void> {
    await tx.insert(authRefreshTokens).values(values);
  }

  async findByHash(tx: TenantTransaction, tenantId: string, tokenHash: string): Promise<RefreshTokenRow | undefined> {
    const [row] = await tx
      .select()
      .from(authRefreshTokens)
      .where(and(eq(authRefreshTokens.tenantId, tenantId), eq(authRefreshTokens.tokenHash, tokenHash)));
    return row;
  }

  async revoke(tx: TenantTransaction, tenantId: string, id: string): Promise<void> {
    await tx
      .update(authRefreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(authRefreshTokens.tenantId, tenantId), eq(authRefreshTokens.id, id)));
  }

  /** D2-F1 / D2-T7 (interim, 2026-12-16): the ATOMIC, CONDITIONAL claim of a refresh token for rotation. Only the request that flips
   * `revoked_at` from NULL on a still-live row wins; under READ COMMITTED a concurrent UPDATE of the same row waits for the winner's
   * commit, re-evaluates the WHERE and matches nothing — the database decides the single winner. Same shape as the platform plane's
   * `PlatformRefreshTokensRepository.revoke`. Architecture A of D2-F1 (encrypted idempotent record, platform plane) is NOT implemented. */
  async claimForRotation(tx: TenantTransaction, tenantId: string, id: string): Promise<boolean> {
    const rows = await tx
      .update(authRefreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(authRefreshTokens.tenantId, tenantId), eq(authRefreshTokens.id, id), isNull(authRefreshTokens.revokedAt), gt(authRefreshTokens.expiresAt, sql`now()`)))
      .returning({ id: authRefreshTokens.id });
    return rows.length === 1;
  }

  /** "Log out everywhere" primitive — revokes every currently-active token for a user. Used when
   * a rotated-and-already-used token is presented again (threat-model.md's reuse-detection
   * mitigation for a stolen refresh token: assume compromise, kill every session). */
  async revokeAllForUser(tx: TenantTransaction, tenantId: string, userId: string): Promise<void> {
    await tx
      .update(authRefreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(authRefreshTokens.tenantId, tenantId), eq(authRefreshTokens.userId, userId)));
  }
}
