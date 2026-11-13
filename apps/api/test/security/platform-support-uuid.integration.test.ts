import { and, eq } from 'drizzle-orm';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../src/database/schema';
import { appPlatformIntegrationTestsEnabled } from '../database/helpers';
import { makeClient, setIntegrationEnv } from '../sales/sales-harness';
import { expectDenied, makePlatformClient, uniq, withDb, type PlatformSession } from './iso-helpers';

/**
 * GAP-F19-PARSE-UUID — real HTTP evidence for the three curated SuperAdmin support routes (ADR-0036):
 *
 *   GET   /platform/tenants/:tenantId/support/users
 *   GET   /platform/tenants/:tenantId/support/warehouses
 *   PATCH /platform/tenants/:tenantId/support/warehouses/:warehouseId/status
 *
 * `:tenantId` is read RAW by `SupportSessionGuard` (guards run before a route's ParseUUIDPipe) and used as a PostgreSQL parameter,
 * so a malformed value used to reach the database (22P02 -> HTTP 500). The guard now validates it first (unit-tested in
 * src/common/guards/support-session.guard.spec.ts); these cases prove the whole stack over HTTP: 400 in the standard envelope, no
 * database error text, no side effect, and the valid behaviour intact. The `:warehouseId` of the PATCH is validated by ParseUUIDPipe
 * once the guards have passed. Existing sweeps (ISO-SUP-xx) already cover authorisation and cross-tenant isolation; this file does
 * not repeat them.
 *
 * Authentication and session helpers are the existing ones: a seeded platform admin logged in through POST /platform/auth/login
 * (iso-helpers.ts) and a support session started through POST /platform/tenants/:id/support-sessions, exactly as in
 * isolation-platform-surfaces.integration.test.ts.
 */
describe.skipIf(!appPlatformIntegrationTestsEnabled)('GAP-F19-PARSE-UUID — platform support routes reject malformed UUIDs over HTTP', () => {
  let app: NestFastifyApplication;
  let c: ReturnType<typeof makeClient>;
  let p: ReturnType<typeof makePlatformClient>;
  let tenantId: string;
  let warehouseId: string;
  let adminEmail: string;

  /** Path-safe malformed identifiers. The last one decodes to `'; drop table users;--`. */
  const MALFORMED = ['not-a-uuid', '123', '00000000-0000-0000-0000-00000000000Z', '0190a2c4-7b1e-7c3a-9f10-2d4e5f60718', '%27%3B%20drop%20table%20users%3B--'];
  const NIL = '00000000-0000-0000-0000-000000000000';

  beforeAll(async () => {
    setIntegrationEnv();
    const { buildApp } = await import('../../src/main');
    app = await buildApp();
    await app.init();
    c = makeClient(app);
    p = makePlatformClient(app);
    const stamp = uniq();
    adminEmail = `uuid-sweep-${stamp}@example.com`;
    const admin = await c.registerTenant(`UUID Sweep ${stamp}`, adminEmail);
    tenantId = admin.user.tenantId;
    warehouseId = await c.createWarehouse(admin, `UUID-${stamp.toUpperCase().replace(/[^A-Z0-9]/g, '')}`);
  }, 90_000);

  afterAll(async () => {
    if (app) await app.close();
  });

  const start = (s: PlatformSession, mode: 'read' | 'write', target = tenantId) =>
    p.inject({ method: 'POST', url: `/api/v1/platform/tenants/${target}/support-sessions`, headers: p.headers(s), payload: { mode, reason: 'GAP-F19-PARSE-UUID sweep' } });

  /** The three routes, with the given ids spliced in. */
  const routes = (tenant: string, warehouse: string) => [
    { name: 'GET support/users', method: 'GET' as const, url: `/api/v1/platform/tenants/${tenant}/support/users` },
    { name: 'GET support/warehouses', method: 'GET' as const, url: `/api/v1/platform/tenants/${tenant}/support/warehouses` },
    { name: 'PATCH support/warehouses/:id/status', method: 'PATCH' as const, url: `/api/v1/platform/tenants/${tenant}/support/warehouses/${warehouse}/status`, payload: { status: 'inactive' } },
  ];

  /** A controlled answer in the one error envelope, with no PostgreSQL or framework text. */
  const expectCleanEnvelope = (res: { statusCode: number; body: string }, label: string): void => {
    expect(res.statusCode, `${label}: never a 5xx -> ${res.body.slice(0, 200)}`).toBeLessThan(500);
    const body = JSON.parse(res.body) as { statusCode: number; code: string; message: string; correlationId: string };
    expect(body.statusCode, label).toBe(res.statusCode);
    expect(typeof body.code, label).toBe('string');
    expect(typeof body.correlationId, label).toBe('string');
    expect(res.body, label).not.toMatch(/invalid input syntax|22P02|postgres|pg_|SyntaxError|FST_ERR|at \S+\.(ts|js)/i);
  };

  const warehouseStatus = () =>
    withDb(async (db) => (await db.select({ s: schema.warehouses.status }).from(schema.warehouses).where(eq(schema.warehouses.id, warehouseId)))[0]?.s);
  const statusChangeAudits = () =>
    withDb(async (db) => (await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.tenantId, tenantId), eq(schema.auditLog.actionCode, 'support.warehouse_status_changed')))).length);

  it('F19-UUID-01 a malformed :tenantId is a 400 on all three routes with a live WRITE session, and the session keeps working', async () => {
    const admin = await p.newAdmin();
    expect((await start(admin, 'write')).statusCode).toBe(201);
    const auditsBefore = await statusChangeAudits();
    for (const bad of MALFORMED) {
      for (const route of routes(bad, warehouseId)) {
        const res = await p.inject({ method: route.method, url: route.url, headers: p.headers(admin), ...(route.payload ? { payload: route.payload } : {}) });
        expectDenied(res, [400], `${route.name} with :tenantId=${bad}`);
        expectCleanEnvelope(res, `${route.name} with :tenantId=${bad}`);
      }
    }
    // no side effect, and the live session was neither consumed nor damaged
    expect(await warehouseStatus()).toBe('active');
    expect(await statusChangeAudits()).toBe(auditsBefore);
    const stillWorks = await p.inject({ method: 'GET', url: `/api/v1/platform/tenants/${tenantId}/support/users`, headers: p.headers(admin) });
    expect(stillWorks.statusCode, stillWorks.body).toBe(200);
  });

  it('F19-UUID-02 a malformed :tenantId is a 400 (not a 403, not a 500) for a platform admin with NO session at all', async () => {
    const admin = await p.newAdmin();
    for (const bad of MALFORMED) {
      for (const route of routes(bad, warehouseId)) {
        const res = await p.inject({ method: route.method, url: route.url, headers: p.headers(admin), ...(route.payload ? { payload: route.payload } : {}) });
        expectDenied(res, [400], `${route.name} with :tenantId=${bad}, no session`);
        expectCleanEnvelope(res, `${route.name} with :tenantId=${bad}, no session`);
      }
    }
  });

  it('F19-UUID-03 anonymous callers are still refused before any identifier is looked at (401/403, never 400 or 500)', async () => {
    for (const bad of ['not-a-uuid', tenantId]) {
      for (const route of routes(bad, 'also-not-a-uuid')) {
        const res = await p.inject({ method: route.method, url: route.url, ...(route.payload ? { payload: route.payload } : {}) });
        expectDenied(res, [401, 403], `${route.name} anonymous with :tenantId=${bad}`);
      }
    }
  });

  it('F19-UUID-04 a malformed :warehouseId on the PATCH is a 400 with a live WRITE session: nothing is written or audited', async () => {
    const admin = await p.newAdmin();
    expect((await start(admin, 'write')).statusCode).toBe(201);
    const auditsBefore = await statusChangeAudits();
    for (const bad of MALFORMED) {
      const res = await p.inject({
        method: 'PATCH',
        url: `/api/v1/platform/tenants/${tenantId}/support/warehouses/${bad}/status`,
        headers: p.headers(admin),
        payload: { status: 'inactive' },
      });
      expectDenied(res, [400], `PATCH with :warehouseId=${bad}`);
      expectCleanEnvelope(res, `PATCH with :warehouseId=${bad}`);
    }
    expect(await warehouseStatus()).toBe('active');
    expect(await statusChangeAudits()).toBe(auditsBefore);
  });

  it('F19-UUID-05 both identifiers malformed is a 400; with a READ session a well-formed tenant and a malformed warehouse is still the 403 of the write requirement', async () => {
    const admin = await p.newAdmin();
    const both = await p.inject({
      method: 'PATCH',
      url: '/api/v1/platform/tenants/not-a-uuid/support/warehouses/also-not-a-uuid/status',
      headers: p.headers(admin),
      payload: { status: 'inactive' },
    });
    expectDenied(both, [400], 'both malformed');
    expectCleanEnvelope(both, 'both malformed');

    expect((await start(admin, 'read')).statusCode).toBe(201);
    const readOnly = await p.inject({
      method: 'PATCH',
      url: `/api/v1/platform/tenants/${tenantId}/support/warehouses/not-a-uuid/status`,
      headers: p.headers(admin),
      payload: { status: 'inactive' },
    });
    expectDenied(readOnly, [403], 'READ session on the write route (guard answers before the pipe)');
    expectCleanEnvelope(readOnly, 'READ session on the write route');
    expect(await warehouseStatus()).toBe('active');
  });

  it('F19-UUID-06 well-formed but unknown identifiers keep their existing answers (the validation is not over-broad)', async () => {
    const admin = await p.newAdmin();
    expect((await start(admin, 'write')).statusCode).toBe(201);
    // unknown tenant: no session for that tenant -> 403 (unchanged contract, ISO-SUP-04/05)
    for (const route of routes(NIL, warehouseId)) {
      const res = await p.inject({ method: route.method, url: route.url, headers: p.headers(admin), ...(route.payload ? { payload: route.payload } : {}) });
      expectDenied(res, [403], `${route.name} with an unknown well-formed :tenantId`);
      expectCleanEnvelope(res, `${route.name} with an unknown well-formed :tenantId`);
    }
    // known tenant + live session, unknown warehouse -> 404 from the service
    const unknownWarehouse = await p.inject({
      method: 'PATCH',
      url: `/api/v1/platform/tenants/${tenantId}/support/warehouses/${NIL}/status`,
      headers: p.headers(admin),
      payload: { status: 'inactive' },
    });
    expectDenied(unknownWarehouse, [404], 'unknown well-formed :warehouseId');
    expectCleanEnvelope(unknownWarehouse, 'unknown well-formed :warehouseId');
    expect(await warehouseStatus()).toBe('active');
  });

  it('F19-UUID-07 valid requests are unchanged: READ session reads users and warehouses; WRITE session toggles the warehouse and it can be restored', async () => {
    const reader = await p.newAdmin();
    expect((await start(reader, 'read')).statusCode).toBe(201);
    const users = await p.inject({ method: 'GET', url: `/api/v1/platform/tenants/${tenantId}/support/users`, headers: p.headers(reader) });
    expect(users.statusCode, users.body).toBe(200);
    expect(users.body).toContain(adminEmail);
    const warehouses = await p.inject({ method: 'GET', url: `/api/v1/platform/tenants/${tenantId}/support/warehouses`, headers: p.headers(reader) });
    expect(warehouses.statusCode, warehouses.body).toBe(200);
    expect(warehouses.body).toContain(warehouseId);

    const writer = await p.newAdmin();
    expect((await start(writer, 'write')).statusCode).toBe(201);
    const toggled = await p.inject({
      method: 'PATCH',
      url: `/api/v1/platform/tenants/${tenantId}/support/warehouses/${warehouseId}/status`,
      headers: p.headers(writer),
      payload: { status: 'inactive' },
    });
    expect(toggled.statusCode, toggled.body).toBe(200);
    expect(await warehouseStatus()).toBe('inactive');
    const restored = await p.inject({
      method: 'PATCH',
      url: `/api/v1/platform/tenants/${tenantId}/support/warehouses/${warehouseId}/status`,
      headers: p.headers(writer),
      payload: { status: 'active' },
    });
    expect(restored.statusCode, restored.body).toBe(200);
    expect(await warehouseStatus()).toBe('active');
  });
});
