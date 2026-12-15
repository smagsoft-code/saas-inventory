import { generateId } from '@saas-inventory/shared';
import * as argon2 from 'argon2';
import { count, eq } from 'drizzle-orm';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { HTTPMethods, InjectOptions, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../src/database/schema';
import { appPlatformIntegrationTestsEnabled, getAppPlatformDatabaseUrl, getAppPublicResolverDatabaseUrl, getMigratorDb } from '../database/helpers';

/**
 * FASE 19 B1a (ADR-0032 addendum 2026-12-15, F19-PLATFORM-ADMIN-STATUS) — a platform admin whose
 * `platform_admins.status` is no longer `active` (or whose row no longer exists) is rejected with 403 on
 * EVERY `@PlatformOnly()` route even while its platform access token is still cryptographically valid.
 * `POST /platform/support-sessions/current/end` is the single ratified exception.
 *
 * Note: `platform_admins_status_check` only admits `active` | `disabled`, so "any other status" is covered by
 * the unit suite (tenant.guard.spec.ts); here the non-active states reachable in the database are
 * `disabled` and a deleted row.
 */
describe.skipIf(!appPlatformIntegrationTestsEnabled)('administration: platform admin live status (integration, ADR-0032 addendum 2026-12-15)', () => {
  let app: NestFastifyApplication;
  const PASSWORD = 'a-very-long-platform-admin-password';

  beforeAll(async () => {
    process.env['DATABASE_URL'] = process.env['TEST_APP_TENANT_DATABASE_URL'];
    process.env['APP_PLATFORM_DATABASE_URL'] = getAppPlatformDatabaseUrl();
    process.env['APP_PUBLIC_RESOLVER_DATABASE_URL'] = getAppPublicResolverDatabaseUrl();
    process.env['JWT_SECRET'] = 'integration-test-jwt-secret';
    process.env['JWT_REFRESH_SECRET'] = 'integration-test-refresh-pepper';
    process.env['CORS_ORIGINS'] = 'http://localhost:3000';
    process.env['ARGON2_MEMORY_COST_KIB'] = '8192';
    process.env['ARGON2_TIME_COST'] = '2';
    process.env['ARGON2_PARALLELISM'] = '1';
    process.env['AUTH_RATE_LIMIT_MAX'] = '1000';
    process.env['AUTH_RATE_LIMIT_TTL_SECONDS'] = '60';

    const { buildApp } = await import('../../src/main');
    app = await buildApp();
    await app.init();
  }, 60_000);

  afterAll(async () => {
    if (app) await app.close();
  });

  function inject(options: { method: HTTPMethods; url: string; payload?: unknown; headers?: Record<string, string> }): Promise<LightMyRequestResponse> {
    return app.getHttpAdapter().getInstance().inject(options as InjectOptions);
  }

  function cookieValue(response: LightMyRequestResponse, name: string): string | undefined {
    const raw = response.headers['set-cookie'];
    const values = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
    for (const entry of values) {
      const [pair] = entry.split(';');
      const [key, value] = (pair ?? '').split('=');
      if (key === name) return value;
    }
    return undefined;
  }

  interface Session {
    adminId: string;
    accessToken: string;
    csrfToken: string;
  }

  const readHeaders = (s: Session): Record<string, string> => ({ cookie: `platform_access_token=${s.accessToken}` });
  const writeHeaders = (s: Session): Record<string, string> => ({
    cookie: `platform_access_token=${s.accessToken}; platform_csrf_token=${s.csrfToken}`,
    'x-csrf-token': s.csrfToken,
  });

  /** Seeds a fresh platform admin (migrator connection) and logs in through the real endpoint. */
  async function seedAndLogin(): Promise<Session> {
    const email = `status-admin-${generateId()}@example.com`;
    const adminId = generateId();
    const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id, memoryCost: 8192, timeCost: 2, parallelism: 1 });
    const { client, db } = getMigratorDb();
    try {
      await db.insert(schema.platformAdmins).values({ id: adminId, email, passwordHash, fullName: 'Status Test Admin' });
    } finally {
      await client.end();
    }
    const response = await inject({ method: 'POST', url: '/api/v1/platform/auth/login', payload: { email, password: PASSWORD } });
    expect(response.statusCode, response.body).toBe(200);
    return { adminId, accessToken: cookieValue(response, 'platform_access_token')!, csrfToken: cookieValue(response, 'platform_csrf_token')! };
  }

  async function disable(adminId: string): Promise<void> {
    const { client, db } = getMigratorDb();
    try {
      await db.update(schema.platformAdmins).set({ status: 'disabled' }).where(eq(schema.platformAdmins.id, adminId));
    } finally {
      await client.end();
    }
  }

  async function remove(adminId: string): Promise<void> {
    const { client, db } = getMigratorDb();
    try {
      // Login stored a refresh token (RESTRICT FK) — remove it first, as a hard delete of the admin would require.
      await db.delete(schema.platformAdminRefreshTokens).where(eq(schema.platformAdminRefreshTokens.platformAdminId, adminId));
      await db.delete(schema.platformAdmins).where(eq(schema.platformAdmins.id, adminId));
    } finally {
      await client.end();
    }
  }

  interface Counts {
    tenantsWithName: number;
    invitationsByAdmin: number;
    auditByAdmin: number;
    supportSessionsByAdmin: number;
  }

  /** Counts scoped to rows attributable to THIS test's admin / company name — other integration files run in parallel on the same database. */
  async function counts(adminId: string, companyName: string): Promise<Counts> {
    const { client, db } = getMigratorDb();
    try {
      const [t] = await db.select({ n: count() }).from(schema.tenants).where(eq(schema.tenants.name, companyName));
      const [i] = await db.select({ n: count() }).from(schema.tenantAdminInvitations).where(eq(schema.tenantAdminInvitations.createdBy, adminId));
      const [a] = await db.select({ n: count() }).from(schema.auditLog).where(eq(schema.auditLog.actorId, adminId));
      const [x] = await db.select({ n: count() }).from(schema.platformSupportSessions).where(eq(schema.platformSupportSessions.platformAdminId, adminId));
      return { tenantsWithName: t!.n, invitationsByAdmin: i!.n, auditByAdmin: a!.n, supportSessionsByAdmin: x!.n };
    } finally {
      await client.end();
    }
  }

  async function createTenant(s: Session, companyName: string) {
    return inject({
      method: 'POST',
      url: '/api/v1/platform/tenants',
      headers: writeHeaders(s),
      payload: { companyName, adminEmail: `tenant-admin-${generateId()}@example.com`, adminFullName: 'Tenant Admin' },
    });
  }

  describe('control positivo: administrador activo', () => {
    it('active admin reaches read and write platform routes', async () => {
      const s = await seedAndLogin();
      expect((await inject({ method: 'GET', url: '/api/v1/platform/tenants', headers: readHeaders(s) })).statusCode).toBe(200);
      expect((await inject({ method: 'GET', url: '/api/v1/platform/summary', headers: readHeaders(s) })).statusCode).toBe(200);
      const created = await createTenant(s, 'Active Admin Co');
      expect(created.statusCode, created.body).toBe(201);
      expect(JSON.parse(created.body).invitationUrl).toEqual(expect.any(String));
    });
  });

  describe.each([
    ['disabled', async (id: string) => disable(id)],
    ['nonexistent (row removed)', async (id: string) => remove(id)],
  ])('administrador %s con access token todavía válido', (_label, makeNonActive) => {
    it('is rejected with 403 on read routes, with no body leak', async () => {
      const s = await seedAndLogin();
      await makeNonActive(s.adminId);
      for (const url of ['/api/v1/platform/tenants', '/api/v1/platform/summary', '/api/v1/platform/auth/me']) {
        const response = await inject({ method: 'GET', url, headers: readHeaders(s) });
        expect(response.statusCode, `${url}: ${response.body}`).toBe(403);
      }
    });

    it('is rejected with 403 on write routes and produces no tenant, invitation, audit or support-session rows', async () => {
      const s = await seedAndLogin();
      await makeNonActive(s.adminId);
      const companyName = `Must Not Exist Co ${generateId()}`;
      const before = await counts(s.adminId, companyName);

      const create = await createTenant(s, companyName);
      expect(create.statusCode, create.body).toBe(403);
      const start = await inject({
        method: 'POST',
        url: `/api/v1/platform/tenants/${generateId()}/support-sessions`,
        headers: writeHeaders(s),
        payload: { mode: 'read', reason: 'status check should block this' },
      });
      expect(start.statusCode, start.body).toBe(403);

      expect(await counts(s.adminId, companyName)).toEqual(before);
    });
  });

  describe('un administrador deshabilitado no puede obtener invitationUrl', () => {
    it('resend / revoke / status of an existing tenant invitation are 403, and the invitation row is untouched', async () => {
      const active = await seedAndLogin();
      const created = await createTenant(active, 'Invitation Target Co');
      expect(created.statusCode, created.body).toBe(201);
      const createdBody = JSON.parse(created.body) as { tenant: { id: string }; invitationUrl: string };
      const tenantId = createdBody.tenant.id;
      const originalToken = createdBody.invitationUrl.split('/accept-invitation/')[1]!;

      await disable(active.adminId);
      const before = await counts(active.adminId, 'Invitation Target Co');

      const resend = await inject({ method: 'POST', url: `/api/v1/platform/tenants/${tenantId}/admin-invitation/resend`, headers: writeHeaders(active) });
      expect(resend.statusCode, resend.body).toBe(403);
      expect(resend.body).not.toContain('invitationUrl');
      expect(resend.body).not.toContain('accept-invitation');
      const revoke = await inject({ method: 'POST', url: `/api/v1/platform/tenants/${tenantId}/admin-invitation/revoke`, headers: writeHeaders(active) });
      expect(revoke.statusCode, revoke.body).toBe(403);
      const status = await inject({ method: 'GET', url: `/api/v1/platform/tenants/${tenantId}/admin-invitation`, headers: readHeaders(active) });
      expect(status.statusCode, status.body).toBe(403);

      expect(await counts(active.adminId, 'Invitation Target Co')).toEqual(before);
      // The invitation issued while the admin was still active keeps working: it was neither rotated nor revoked.
      const info = await inject({ method: 'GET', url: `/api/v1/auth/invitations/${originalToken}` });
      expect(info.statusCode, info.body).toBe(200);
    });
  });

  describe('support-sessions/current vs current/end (decisión ratificada)', () => {
    it('GET current is 403 for a disabled admin; POST current/end is still allowed and closes the open session', async () => {
      const s = await seedAndLogin();
      const created = await createTenant(s, 'Support Target Co');
      expect(created.statusCode, created.body).toBe(201);
      const tenantId = (JSON.parse(created.body) as { tenant: { id: string } }).tenant.id;

      const started = await inject({
        method: 'POST',
        url: `/api/v1/platform/tenants/${tenantId}/support-sessions`,
        headers: writeHeaders(s),
        payload: { mode: 'read', reason: 'b1a end exemption check' },
      });
      expect(started.statusCode, started.body).toBe(201);
      const sessionId = (JSON.parse(started.body) as { id: string }).id;
      expect((await inject({ method: 'GET', url: '/api/v1/platform/support-sessions/current', headers: readHeaders(s) })).statusCode).toBe(200);

      await disable(s.adminId);

      const current = await inject({ method: 'GET', url: '/api/v1/platform/support-sessions/current', headers: readHeaders(s) });
      expect(current.statusCode, current.body).toBe(403);

      // `end` keeps its other controls: without the CSRF header it is still rejected.
      const noCsrf = await inject({ method: 'POST', url: '/api/v1/platform/support-sessions/current/end', headers: readHeaders(s) });
      expect(noCsrf.statusCode, noCsrf.body).toBe(403);

      const end = await inject({ method: 'POST', url: '/api/v1/platform/support-sessions/current/end', headers: writeHeaders(s) });
      expect(end.statusCode, end.body).toBe(200);
      expect(JSON.parse(end.body)).toEqual(expect.objectContaining({ id: sessionId, status: 'ended' }));

      // Disabled admin still cannot START a new one (guard + service check).
      const restart = await inject({
        method: 'POST',
        url: `/api/v1/platform/tenants/${tenantId}/support-sessions`,
        headers: writeHeaders(s),
        payload: { mode: 'read', reason: 'must be refused' },
      });
      expect(restart.statusCode, restart.body).toBe(403);
    });
  });
});
