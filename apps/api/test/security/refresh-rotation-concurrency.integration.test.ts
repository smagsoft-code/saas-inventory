import { and, eq, isNull } from 'drizzle-orm';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../src/database/schema';
import { appPlatformIntegrationTestsEnabled } from '../database/helpers';
import { provisionTenantSession } from '../provision-tenant';
import { setIntegrationEnv } from '../sales/sales-harness';
import { uniq, withDb } from './iso-helpers';

/**
 * FASE 19 — B4 / D2-F1 (interim fix of D2-T7, 2026-12-16): concurrent use of ONE tenant refresh token.
 *
 * Before the fix, `AuthService.refresh` revoked the token with an unconditional UPDATE, so two requests presenting the same
 * refresh token at the same time could both pass the "not revoked" read and both receive a session. The claim is now atomic and
 * conditional (`revoked_at IS NULL AND expires_at > now()`, RETURNING): the database decides one winner. The loser — a concurrent
 * request, or a later replay — is rejected with the generic 401 and every session of the user is revoked (design D / H-1:
 * ambiguous replay → reject and revoke; same behaviour as the platform plane).
 *
 * What each round checks, with N requests fired at once with the same cookie:
 *  - exactly ONE 200; every other answer is 401;
 *  - exactly ONE token row was rotated from the original (`rotated_from_id`), i.e. one session was ever issued;
 *  - after the round no refresh token of that user is live (the loser revoked the family), so the winner's new token is refused too.
 * Synthetic data only; disposable database (pg-verify).
 */
describe.skipIf(!appPlatformIntegrationTestsEnabled)('refresh rotation — concurrent use of one token (integration, FASE 19, D2-F1)', () => {
  let app: NestFastifyApplication;
  const ROUNDS = 5;
  const PARALLEL = 4;

  const cookieValue = (res: LightMyRequestResponse, name: string): string | undefined => {
    const header = res.headers['set-cookie'];
    const list = Array.isArray(header) ? header : header ? [header] : [];
    for (const raw of list) {
      const [pair] = raw.split(';');
      const [key, ...rest] = pair!.split('=');
      if (key === name) return rest.join('=');
    }
    return undefined;
  };
  const refresh = (refreshToken: string, csrfToken: string) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: `refresh_token=${refreshToken}; csrf_token=${csrfToken}`, 'x-csrf-token': csrfToken },
    });

  beforeAll(async () => {
    setIntegrationEnv();
    const { buildApp } = await import('../../src/main');
    app = await buildApp();
    await app.init();
  }, 300_000);

  afterAll(async () => {
    if (app) await app.close();
  });

  it(`D2-F1: ${String(PARALLEL)} simultaneous refreshes with the same token yield exactly one session, and the race revokes the family (${String(ROUNDS)} rounds)`, async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const login = await provisionTenantSession(app, {
        companyName: `D2F1 Co ${uniq()}`,
        email: `d2f1-${uniq()}@example.com`,
        password: 'a-very-long-password',
        fullName: 'D2F1 Admin',
      });
      expect(login.statusCode, login.body).toBe(200);
      const userId = (JSON.parse(login.body) as { user: { id: string } }).user.id;
      const refreshToken = cookieValue(login, 'refresh_token')!;
      const csrfToken = cookieValue(login, 'csrf_token')!;
      expect(refreshToken && csrfToken, 'fixture: session cookies').toBeTruthy();

      const [original] = await withDb((db) =>
        db.select({ id: schema.authRefreshTokens.id }).from(schema.authRefreshTokens).where(and(eq(schema.authRefreshTokens.userId, userId), isNull(schema.authRefreshTokens.revokedAt))),
      );
      expect(original, 'fixture: one live token after login').toBeDefined();

      const answers = await Promise.all(Array.from({ length: PARALLEL }, () => refresh(refreshToken, csrfToken)));
      const statuses = answers.map((r) => r.statusCode).sort();
      expect(statuses.filter((s) => s === 200), `round ${String(round)}: ${statuses.join(',')}`).toHaveLength(1);
      expect(statuses.filter((s) => s === 401), `round ${String(round)}: ${statuses.join(',')}`).toHaveLength(PARALLEL - 1);
      for (const res of answers.filter((r) => r.statusCode === 401)) {
        expect(cookieValue(res, 'refresh_token'), 'a refused request gets no refresh cookie').toBeFalsy();
      }

      const rotated = await withDb((db) =>
        db.select({ id: schema.authRefreshTokens.id }).from(schema.authRefreshTokens).where(eq(schema.authRefreshTokens.rotatedFromId, original!.id)),
      );
      expect(rotated, `round ${String(round)}: tokens rotated from the original`).toHaveLength(1);

      const live = await withDb((db) =>
        db.select({ id: schema.authRefreshTokens.id }).from(schema.authRefreshTokens).where(and(eq(schema.authRefreshTokens.userId, userId), isNull(schema.authRefreshTokens.revokedAt))),
      );
      expect(live, `round ${String(round)}: live refresh tokens after the race`).toHaveLength(0);

      const winner = answers.find((r) => r.statusCode === 200)!;
      const after = await refresh(cookieValue(winner, 'refresh_token')!, cookieValue(winner, 'csrf_token')!);
      expect(after.statusCode, 'the winner\'s token was revoked with the family').toBe(401);
    }
  });

  it('control: a single refresh still rotates normally and the new token keeps working', async () => {
    const login = await provisionTenantSession(app, { companyName: `D2F1 Ctl ${uniq()}`, email: `d2f1-ctl-${uniq()}@example.com`, password: 'a-very-long-password', fullName: 'Ctl' });
    expect(login.statusCode, login.body).toBe(200);
    const first = await refresh(cookieValue(login, 'refresh_token')!, cookieValue(login, 'csrf_token')!);
    expect(first.statusCode, first.body).toBe(200);
    const second = await refresh(cookieValue(first, 'refresh_token')!, cookieValue(first, 'csrf_token')!);
    expect(second.statusCode, second.body).toBe(200);
  });
});
