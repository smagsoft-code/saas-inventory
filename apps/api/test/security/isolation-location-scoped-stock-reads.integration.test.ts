import { and, eq } from 'drizzle-orm';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PlatformAuditLogService } from '../../src/common/audit/platform-audit-log.service';
import * as schema from '../../src/database/schema';
import { LocationAuthorizationService } from '../../src/inventory/location-authorization.service';
import { appPlatformIntegrationTestsEnabled } from '../database/helpers';
import { makeClient, setIntegrationEnv, type Session } from '../sales/sales-harness';
import { makePlatformClient, uniq, withDb, type PlatformSession } from './iso-helpers';

const READ = 'support.tenant_read';
const BALANCES = '/api/v1/inventory/balances';
const SUMMARY = '/api/v1/reports/movements-summary?from=2020-01-01T00:00:00Z&to=2100-01-01T00:00:00Z&groupBy=type';
const SUMMARY_KEYS = ['from', 'groupBy', 'to'];
/** The period aggregate is a different query from `groupBy=type` (and `day` is the default), so scope is asserted on both. */
const SUMMARY_BY_DAY = SUMMARY.replace('groupBy=type', 'groupBy=day');

const NOT_FOUND = { statusCode: 404, code: 'NOT_FOUND', message: 'Balance not found.' };
const LOCATION_DENIED = { statusCode: 403, code: 'FORBIDDEN', message: 'You are not authorized to view data of this location.' };
const NO_TENANT = { statusCode: 403, code: 'FORBIDDEN', message: 'No resolvable tenant context.' };
const ADMIN_INACTIVE = { statusCode: 403, code: 'FORBIDDEN', message: 'Platform admin access is not active.' };

/**
 * WSR-H6 U-R2 (ADR-0044 / ADR-0036) — location scope of `GET /inventory/balances` (list and `/:id`) and
 * `GET /reports/movements-summary`, for tenant users and for platform support sessions, over HTTP against real PostgreSQL.
 * `buildApp()` is used as is: no provider is overridden. The only instrumentation is a spy in URS-20 (audit outage) and in
 * URS-22 (call-through spy on the operating-scope lookup).
 *
 * Fixture: one RECEIPT per location, with quantities whose every subset has a distinct sum, so a wrong scope cannot add up by
 * chance. Tenant A: L1 = 1, L2 = 2, L3 = 4 (deactivated afterwards), L4 = 8 (soft-deleted afterwards — there is no HTTP route
 * for it, so it is set through the migrator connection). Tenant B: LB = 16.
 *
 * Characterized on purpose, not a rule of ADR-0044: an UNFILTERED `all` read (support or founding Administrador) still includes
 * the soft-deleted L4 (15 in total), while an explicit `locationId` of L4 is refused to support.
 */
describe.skipIf(!appPlatformIntegrationTestsEnabled)('location-scoped stock reads — tenant users and support sessions (integration, WSR-H6 U-R2)', () => {
  let app: NestFastifyApplication;
  let c: ReturnType<typeof makeClient>;
  let p: ReturnType<typeof makePlatformClient>;

  interface Tenant {
    admin: Session;
    tenantId: string;
    variantId: string;
    customerMarker: string;
  }
  let A: Tenant;
  let B: Tenant;
  let L1 = '';
  let L2 = '';
  let L3 = '';
  let L4 = '';
  let LB = '';
  /** `inventory.view` only, assigned to L1 and L2. */
  let assigned: Session;
  /** `inventory.view` only, no assignment at all. */
  let unassigned: Session;
  /** balance id by location id. */
  const balanceId = new Map<string, string>();

  interface BalanceRow {
    id: string;
    productVariantId: string;
    locationId: string;
    quantityPhysical: number;
  }
  interface Page {
    data: BalanceRow[];
    meta: { page: number; pageSize: number; total: number; totalPages: number };
  }

  const stamp = () => uniq().replace(/[^a-z0-9]/gi, '');
  const json = <T>(res: LightMyRequestResponse): T => JSON.parse(res.body) as T;
  const get = (s: Session, url: string) => c.inject({ method: 'GET', url, headers: c.readHeaders(s) });

  const ok = (res: LightMyRequestResponse): LightMyRequestResponse => {
    expect(res.statusCode, res.body.slice(0, 300)).toBe(200);
    return res;
  };

  /** The whole error envelope and nothing else: no data can ride along with a refusal. */
  const expectError = (res: LightMyRequestResponse, expected: { statusCode: number; code: string; message: string }, label: string): void => {
    expect(res.statusCode, `${label}: ${res.body.slice(0, 300)}`).toBe(expected.statusCode);
    const body = json<Record<string, unknown>>(res);
    expect(Object.keys(body).sort(), label).toEqual(['code', 'correlationId', 'message', 'statusCode']);
    expect(body, label).toMatchObject(expected);
  };

  const pairs = (rows: BalanceRow[]) => rows.map((r) => [r.locationId, r.quantityPhysical]).sort((x, y) => Number(x[1]) - Number(y[1]));

  /** The list holds EXACTLY these (location, quantity) pairs, and `meta.total` agrees. */
  const expectBalances = (res: LightMyRequestResponse, expected: Array<[string, number]>, label: string): void => {
    const page = json<Page>(ok(res));
    expect(pairs(page.data), label).toEqual(expected);
    expect(page.meta.total, `${label}: meta.total`).toBe(expected.length);
  };

  /** `groupBy=type` of a fixture that only holds receipts: either no bucket at all or exactly one RECEIPT bucket. */
  const expectReceipts = (res: LightMyRequestResponse, count: number, quantity: number, label: string): void => {
    const expected = count === 0 ? [] : [{ key: 'RECEIPT', movementCount: count, totalQuantity: quantity }];
    expect(json<{ buckets: unknown[] }>(ok(res)).buckets, label).toEqual(expected);
  };

  /** Day buckets are summed, so a run that crosses midnight cannot split the expectation. */
  const expectDailyTotals = (res: LightMyRequestResponse, count: number, quantity: number, label: string): void => {
    const { buckets } = json<{ buckets: Array<{ movementCount: number; totalQuantity: number }> }>(ok(res));
    if (count === 0) expect(buckets, label).toEqual([]);
    expect(buckets.reduce((n, b) => n + b.movementCount, 0), `${label}: movementCount`).toBe(count);
    expect(buckets.reduce((n, b) => n + b.totalQuantity, 0), `${label}: totalQuantity`).toBe(quantity);
  };

  /** A validation refusal: the error envelope and nothing else. */
  const expectRejected = (res: LightMyRequestResponse, label: string): void => {
    expect(res.statusCode, `${label}: ${res.body.slice(0, 300)}`).toBe(400);
    const body = json<Record<string, unknown>>(res);
    expect(Object.keys(body).sort(), label).toEqual(['code', 'correlationId', 'message', 'statusCode']);
    expect(body['code'], label).toBe('VALIDATION_ERROR');
  };

  async function seedTenant(label: string): Promise<{ tenant: Tenant; warehouseId: string }> {
    const admin = await c.registerTenant(`Iso Loc ${label} ${stamp()}`, `iso-loc-${label.toLowerCase()}-${stamp()}@example.com`);
    const warehouseId = await c.createWarehouse(admin, `ISOLW${label}-${stamp()}`);
    const { variantId } = await c.createProductVariant(admin, { sku: `ISOL${label}-${stamp()}`.toUpperCase() });
    const customerMarker = `isolcust${label.toLowerCase()}${stamp()}`;
    await c.createCustomer(admin, c.fullCustomer(customerMarker));
    return { tenant: { admin, tenantId: admin.user.tenantId, variantId, customerMarker }, warehouseId };
  }

  async function stockedLocation(t: Tenant, warehouseId: string, code: string, quantity: number): Promise<string> {
    const locationId = await c.createLocation(t.admin, warehouseId, `${code}-${stamp()}`);
    await c.receiveStock(t.admin, t.variantId, locationId, quantity);
    return locationId;
  }

  beforeAll(async () => {
    setIntegrationEnv();
    const { buildApp } = await import('../../src/main');
    app = await buildApp();
    await app.init();
    c = makeClient(app);
    p = makePlatformClient(app);

    const seededA = await seedTenant('A');
    const seededB = await seedTenant('B');
    A = seededA.tenant;
    B = seededB.tenant;
    L1 = await stockedLocation(A, seededA.warehouseId, 'ISOL1', 1);
    L2 = await stockedLocation(A, seededA.warehouseId, 'ISOL2', 2);
    L3 = await stockedLocation(A, seededA.warehouseId, 'ISOL3', 4);
    L4 = await stockedLocation(A, seededA.warehouseId, 'ISOL4', 8);
    LB = await stockedLocation(B, seededB.warehouseId, 'ISOLB', 16);

    const roleName = 'Solo lectura de stock';
    await c.createRole(A.admin, roleName, ['inventory.view']);
    assigned = await c.createAndLoginAs(A.admin, `iso-loc-assigned-${stamp()}@example.com`, roleName);
    await c.setUserLocations(A.admin, assigned.user.id, [L1, L2]);
    unassigned = await c.createAndLoginAs(A.admin, `iso-loc-unassigned-${stamp()}@example.com`, roleName);

    const deactivated = await c.inject({ method: 'PATCH', url: `/api/v1/locations/${L3}`, headers: c.writeHeaders(A.admin), payload: { status: 'inactive' } });
    expect(deactivated.statusCode, deactivated.body).toBe(200);
    await withDb((db) => db.update(schema.locations).set({ deletedAt: new Date() }).where(eq(schema.locations.id, L4)));
    const [softDeleted] = await withDb((db) => db.select().from(schema.locations).where(eq(schema.locations.id, L4)));
    expect(softDeleted?.deletedAt, 'fixture: L4 is soft-deleted').toBeTruthy();

    for (const admin of [A.admin, B.admin]) {
      for (const row of json<Page>(ok(await get(admin, `${BALANCES}?pageSize=100`))).data) balanceId.set(row.locationId, row.id);
    }
    expect([...balanceId.keys()].sort(), 'fixture: one balance per location').toEqual([L1, L2, L3, L4, LB].sort());
  }, 120_000);

  afterAll(async () => {
    if (app) await app.close();
  });

  // ---------------------------------------------------------------------------------------------------------------- tenant users

  it('URS-01 a user assigned to L1 and L2 sees exactly their balances and movements', async () => {
    expectBalances(await get(assigned, BALANCES), [[L1, 1], [L2, 2]], 'list');
    expectReceipts(await get(assigned, SUMMARY), 2, 3, 'summary');
    expectDailyTotals(await get(assigned, SUMMARY_BY_DAY), 2, 3, 'summary by day');
    // another filter narrows inside the scope, it never replaces it
    expectBalances(await get(assigned, `${BALANCES}?productVariantId=${A.variantId}`), [[L1, 1], [L2, 2]], 'list by variant');
    expectReceipts(await get(assigned, `${SUMMARY}&productVariantId=${A.variantId}`), 2, 3, 'summary by variant');
    expect(json<BalanceRow>(ok(await get(assigned, `${BALANCES}/${balanceId.get(L1)}`)))).toMatchObject({ locationId: L1, quantityPhysical: 1 });
  });

  it('URS-02 a user with no assignment sees nothing: empty list, empty buckets, 404 by id', async () => {
    const page = json<Page>(ok(await get(unassigned, BALANCES)));
    expect(page).toEqual({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 1 } });
    expectReceipts(await get(unassigned, SUMMARY), 0, 0, 'summary');
    expectDailyTotals(await get(unassigned, SUMMARY_BY_DAY), 0, 0, 'summary by day');
    for (const location of [L1, L2, L3, L4]) {
      expectError(await get(unassigned, `${BALANCES}/${balanceId.get(location)}`), NOT_FOUND, 'balance by id');
    }
  });

  it('URS-03 an explicit authorized locationId narrows both reads to it', async () => {
    expectBalances(await get(assigned, `${BALANCES}?locationId=${L2}`), [[L2, 2]], 'list');
    expectReceipts(await get(assigned, `${SUMMARY}&locationId=${L2}`), 1, 2, 'summary');
    expectDailyTotals(await get(assigned, `${SUMMARY_BY_DAY}&locationId=${L2}`), 1, 2, 'summary by day');
  });

  it('URS-04 an explicit locationId outside the assignments is a 403 on list and summary', async () => {
    for (const location of [L3, L4, LB]) {
      expectError(await get(assigned, `${BALANCES}?locationId=${location}`), LOCATION_DENIED, 'list');
      expectError(await get(assigned, `${SUMMARY}&locationId=${location}`), LOCATION_DENIED, 'summary');
    }
    expectError(await get(unassigned, `${BALANCES}?locationId=${L1}`), LOCATION_DENIED, 'unassigned list');
    expectError(await get(unassigned, `${SUMMARY}&locationId=${L1}`), LOCATION_DENIED, 'unassigned summary');
  });

  it('URS-05 a balance out of scope, of another tenant or unknown gets the same 404', async () => {
    for (const [label, id] of [['out of scope', balanceId.get(L3)!], ['out of scope, deleted location', balanceId.get(L4)!],['tenant B', balanceId.get(LB)!], ['unknown', '00000000-0000-7000-8000-000000000000']]) {
      expectError(await get(assigned, `${BALANCES}/${id}`), NOT_FOUND, label!);
    }
  });

  it('URS-06 tenant isolation: the founding Administrador of B gets nothing of A, and the one of A never sees B', async () => {
    expectBalances(await get(B.admin, BALANCES), [[LB, 16]], 'B unfiltered');
    expectReceipts(await get(B.admin, SUMMARY), 1, 16, 'B summary');
    expectBalances(await get(B.admin, `${BALANCES}?productVariantId=${A.variantId}`), [], 'B with A variant');
    expectBalances(await get(B.admin, `${BALANCES}?locationId=${L1}`), [], 'B with A location');
    expectReceipts(await get(B.admin, `${SUMMARY}&locationId=${L1}`), 0, 0, 'B summary with A location');
    expectReceipts(await get(B.admin, `${SUMMARY}&productVariantId=${A.variantId}`), 0, 0, 'B summary with A variant');
    expectError(await get(B.admin, `${BALANCES}/${balanceId.get(L1)}`), NOT_FOUND, 'B reads an A balance');

    expectBalances(await get(A.admin, BALANCES), [[L1, 1], [L2, 2], [L3, 4], [L4, 8]], 'A unfiltered');
    expectReceipts(await get(A.admin, SUMMARY), 4, 15, 'A summary');
    expectError(await get(A.admin, `${BALANCES}/${balanceId.get(LB)}`), NOT_FOUND, 'A reads a B balance');
  });

  it('URS-07 pagination of a restricted reader counts only what is in scope', async () => {
    const page = async (n: number) => json<Page>(ok(await get(assigned, `${BALANCES}?pageSize=1&page=${n}`)));
    const [first, second, third] = [await page(1), await page(2), await page(3)];
    for (const [n, result] of [first, second, third].entries()) {
      expect(result.meta).toEqual({ page: n + 1, pageSize: 1, total: 2, totalPages: 2 });
    }
    expect(first.data).toHaveLength(1);
    expect(second.data).toHaveLength(1);
    expect(third.data).toEqual([]);
    expect(pairs([...first.data, ...second.data])).toEqual([[L1, 1], [L2, 2]]);
  });

  // ------------------------------------------------------------------------------------------------------------- support sessions

  interface Support {
    platform: PlatformSession;
    tenantId: string;
    sessionId: string;
  }
  interface ReadState {
    method: string;
    route: string;
    outcome: string;
    statusCode: number;
    mode: string;
    queryKeys: string[];
    scope: string;
    locationFiltered: boolean | null;
    resourceId?: string;
  }

  /** Admins with a session opened by the running test; ended afterwards so nothing leaks into the next one. */
  const opened: PlatformSession[] = [];
  const end = (platform: PlatformSession) => p.inject({ method: 'POST', url: '/api/v1/platform/support-sessions/current/end', headers: p.headers(platform) });

  async function startSession(platform: PlatformSession, tenantId: string, mode: 'read' | 'write' = 'read'): Promise<Support> {
    const res = await p.inject({ method: 'POST', url: `/api/v1/platform/tenants/${tenantId}/support-sessions`, headers: p.headers(platform), payload: { mode, reason: 'WSR-H6 U-R2 integration probe' } });
    expect(res.statusCode, res.body).toBe(201);
    opened.push(platform);
    return { platform, tenantId, sessionId: json<{ id: string }>(res).id };
  }

  const support = async (tenantId: string, mode: 'read' | 'write' = 'read'): Promise<Support> => startSession(await p.newAdmin(), tenantId, mode);

  afterEach(async () => {
    for (const platform of opened.splice(0)) await end(platform);
  });

  const supportGet = (s: Support, url: string, extra: Record<string, string> = {}) => p.inject({ method: 'GET', url, headers: { ...p.headers(s.platform), ...extra } });

  const readRows = (adminId: string) =>
    withDb((db) => db.select().from(schema.auditLog).where(and(eq(schema.auditLog.actorId, adminId), eq(schema.auditLog.actionCode, READ))));

  /** One GET under the session, which must leave exactly ONE new audit row carrying no location id. */
  async function audited(s: Support, url: string, extra: Record<string, string> = {}): Promise<{ res: LightMyRequestResponse; state: ReadState }> {
    const before = new Set((await readRows(s.platform.admin.id)).map((r) => r.id));
    const res = await supportGet(s, url, extra);
    const added = (await readRows(s.platform.admin.id)).filter((r) => !before.has(r.id));
    expect(added, `${url} -> ${res.statusCode}: one audit row`).toHaveLength(1);
    const row = added[0]!;
    expect(row.actorType).toBe('platform_admin');
    expect(row.tenantId).toBe(s.tenantId);
    expect(row.entityType).toBe('support_session');
    expect(row.entityId).toBe(s.sessionId);
    const serialized = JSON.stringify(row).toLowerCase();
    for (const location of [L1, L2, L3, L4, LB]) expect(serialized.includes(location.toLowerCase()), `${url}: location id in the audit row`).toBe(false);
    for (const secret of [s.platform.accessToken, s.platform.csrfToken]) expect(serialized.includes(secret.toLowerCase()), `${url}: token in the audit row`).toBe(false);
    const state = row.afterState as ReadState;
    // the exact content: nothing extra (headers, query values, payloads) can slip in
    const contract = ['locationFiltered', 'method', 'mode', 'outcome', 'queryKeys', 'route', 'scope', 'statusCode'];
    expect(Object.keys(state).sort(), url).toEqual(state.route.endsWith('/:id') ? [...contract, 'resourceId'].sort() : contract);
    expect(state.mode).toBe('read');
    expect(state.method).toBe('GET');
    expect(state.statusCode).toBe(res.statusCode);
    return { res, state };
  }

  const ALL = { outcome: 'success', scope: 'all', locationFiltered: false };
  const FILTERED = { outcome: 'success', scope: 'location', locationFiltered: true };
  const keys = (state: ReadState): string[] => [...state.queryKeys].sort();

  it('URS-10 support without a filter reads the whole session tenant (soft-deleted L4 included) and nothing of B; audit scope all', async () => {
    const s = await support(A.tenantId);
    const list = await audited(s, BALANCES);
    expectBalances(list.res, [[L1, 1], [L2, 2], [L3, 4], [L4, 8]], 'list');
    expect(list.state).toMatchObject({ ...ALL, route: BALANCES });
    expect(keys(list.state)).toEqual([]);

    const summary = await audited(s, SUMMARY);
    expectReceipts(summary.res, 4, 15, 'summary');
    expect(summary.state).toMatchObject({ ...ALL, route: '/api/v1/reports/movements-summary' });
    expect(keys(summary.state)).toEqual(SUMMARY_KEYS);

    const daily = await audited(s, SUMMARY_BY_DAY);
    expectDailyTotals(daily.res, 4, 15, 'summary by day');
    expect(daily.state).toMatchObject(ALL);
  });

  it('URS-11 support reads one balance of the session tenant by id; the row carries the resource id', async () => {
    const s = await support(A.tenantId);
    const { res, state } = await audited(s, `${BALANCES}/${balanceId.get(L2)}`);
    expect(json<BalanceRow>(ok(res))).toMatchObject({ id: balanceId.get(L2), locationId: L2, quantityPhysical: 2 });
    expect(state).toMatchObject({ ...ALL, route: `${BALANCES}/:id`, resourceId: balanceId.get(L2) });
  });

  it('URS-12 support filters by an active and by an inactive location; audit scope location', async () => {
    const s = await support(A.tenantId);
    for (const [location, quantity] of [[L1, 1], [L3, 4]] as Array<[string, number]>) {
      const list = await audited(s, `${BALANCES}?locationId=${location}`);
      expectBalances(list.res, [[location, quantity]], 'list');
      expect(list.state).toMatchObject(FILTERED);
      expect(keys(list.state)).toEqual(['locationId']);

      const summary = await audited(s, `${SUMMARY}&locationId=${location}`);
      expectReceipts(summary.res, 1, quantity, 'summary');
      expect(summary.state).toMatchObject(FILTERED);
      expect(keys(summary.state)).toEqual(['from', 'groupBy', 'locationId', 'to']);
    }
  });

  it('URS-13 a soft-deleted, foreign-tenant or unknown locationId is the same 403; the resolver fails before tracing, so the row says unresolved', async () => {
    const s = await support(A.tenantId);
    for (const location of [L4, LB, '00000000-0000-7000-8000-000000000000']) {
      for (const url of [`${BALANCES}?locationId=${location}`, `${SUMMARY}&locationId=${location}`]) {
        const { res, state } = await audited(s, url);
        expectError(res, LOCATION_DENIED, url);
        expect(state).toMatchObject({ outcome: 'denied', scope: 'unresolved', locationFiltered: null });
      }
    }
  });

  it('URS-14 a balance of B or an unknown one is a 404 to support; the scope evaluated is still recorded', async () => {
    const s = await support(A.tenantId);
    for (const id of [balanceId.get(LB)!, '00000000-0000-7000-8000-000000000000']) {
      const { res, state } = await audited(s, `${BALANCES}/${id}`);
      expectError(res, NOT_FOUND, 'balance by id');
      // `scope` is the scope the lookup ran under, not a statement that data was served: read it with `outcome`.
      expect(state).toMatchObject({ outcome: 'not_found', scope: 'all', locationFiltered: false, resourceId: id });
    }
  });

  it('URS-15 a malformed locationId is a 400 recorded as rejected and unresolved', async () => {
    const s = await support(A.tenantId);
    for (const url of [`${BALANCES}?locationId=not-a-uuid`, `${SUMMARY}&locationId=not-a-uuid`]) {
      const { res, state } = await audited(s, url);
      expectRejected(res, url);
      expect(state).toMatchObject({ outcome: 'rejected', scope: 'unresolved', locationFiltered: null });
    }
  });

  it('URS-16 switching the session from A to B switches the data: B only, and the A balance becomes a 404', async () => {
    const platform = await p.newAdmin();
    const onA = await startSession(platform, A.tenantId);
    expectBalances((await audited(onA, BALANCES)).res, [[L1, 1], [L2, 2], [L3, 4], [L4, 8]], 'on A');
    expect((await end(platform)).statusCode).toBeLessThan(300);

    const onB = await startSession(platform, B.tenantId);
    expectBalances((await audited(onB, BALANCES)).res, [[LB, 16]], 'on B');
    expectReceipts((await audited(onB, SUMMARY)).res, 1, 16, 'summary on B');
    expectError((await audited(onB, `${BALANCES}/${balanceId.get(L1)}`)).res, NOT_FOUND, 'A balance while on B');
  });

  it('URS-17 the client cannot steer the tenant: a header is ignored and a tenantId query is refused', async () => {
    const s = await support(A.tenantId);
    const header = { 'x-tenant-id': B.tenantId };
    expectBalances(await supportGet(s, BALANCES, header), [[L1, 1], [L2, 2], [L3, 4], [L4, 8]], 'list');
    expectReceipts(await supportGet(s, SUMMARY, header), 4, 15, 'summary');
    expectError(await supportGet(s, `${BALANCES}/${balanceId.get(LB)}`, header), NOT_FOUND, 'B balance with header');

    expectRejected(await supportGet(s, `${BALANCES}?tenantId=${B.tenantId}`), 'list with tenantId');
    expectRejected(await supportGet(s, `${SUMMARY}&tenantId=${B.tenantId}`), 'summary with tenantId');
    // the by-id route has no query DTO: the parameter is ignored and the session tenant still decides
    expectError(await supportGet(s, `${BALANCES}/${balanceId.get(LB)}?tenantId=${B.tenantId}`), NOT_FOUND, 'B balance with query');
    expect(json<BalanceRow>(ok(await supportGet(s, `${BALANCES}/${balanceId.get(L1)}?tenantId=${B.tenantId}`))).locationId).toBe(L1);
  });

  it('URS-18 a support session cannot write stock, in read or write mode, and nothing is written', async () => {
    const stock = () =>
      withDb(async (db) => ({
        movements: (await db.select().from(schema.inventoryMovements).where(eq(schema.inventoryMovements.tenantId, A.tenantId))).length,
        balances: (await db.select().from(schema.inventoryBalances).where(eq(schema.inventoryBalances.tenantId, A.tenantId)))
          .map((b) => [b.locationId, Number(b.quantityPhysical)])
          .sort((x, y) => Number(x[1]) - Number(y[1])),
      }));
    const before = await stock();
    expect(before).toEqual({ movements: 4, balances: [[L1, 1], [L2, 2], [L3, 4], [L4, 8]] });

    for (const mode of ['read', 'write'] as const) {
      const s = await support(A.tenantId, mode);
      const res = await p.inject({
        method: 'POST',
        url: '/api/v1/inventory/adjustments',
        headers: p.headers(s.platform),
        payload: { productVariantId: A.variantId, locationId: L1, movementType: 'RECEIPT', quantity: 100, unitCost: 10, reason: 'must be refused' },
      });
      expectError(res, NO_TENANT, `write in ${mode} mode`);
    }
    expect(await stock()).toEqual(before);
  });

  it('URS-19 an ended session or a disabled admin gets 403 and writes no read row', async () => {
    const urls = [BALANCES, `${BALANCES}/${balanceId.get(L1)}`, SUMMARY];

    const ended = await support(A.tenantId);
    expect((await end(ended.platform)).statusCode).toBeLessThan(300);
    for (const url of urls) expectError(await supportGet(ended, url), NO_TENANT, `ended session ${url}`);
    expect(await readRows(ended.platform.admin.id)).toHaveLength(0);

    const disabled = await support(A.tenantId);
    ok((await audited(disabled, BALANCES)).res); // positive control: the session works before the admin is disabled
    await withDb((db) => db.update(schema.platformAdmins).set({ status: 'disabled' }).where(eq(schema.platformAdmins.id, disabled.platform.admin.id)));
    for (const url of urls) expectError(await supportGet(disabled, url), ADMIN_INACTIVE, `disabled admin ${url}`);
    expect(await readRows(disabled.platform.admin.id)).toHaveLength(1);
  });

  it('URS-20 FAIL-CLOSED: when the audit row cannot be written the stock is not delivered; one attempt, no row', async () => {
    const s = await support(A.tenantId);
    const urls = [BALANCES, `${BALANCES}/${balanceId.get(L1)}`, SUMMARY];
    const original = PlatformAuditLogService.prototype.record;
    const spy = vi.spyOn(PlatformAuditLogService.prototype, 'record').mockImplementation(function (this: PlatformAuditLogService, entry) {
      if (entry.actionCode === READ && entry.actorId === s.platform.admin.id) return Promise.reject(new Error('simulated audit outage'));
      return original.call(this, entry);
    });
    try {
      for (const url of urls) {
        spy.mockClear();
        expectError(await supportGet(s, url), { statusCode: 500, code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' }, url);
        expect(spy, `${url}: exactly one write attempt`).toHaveBeenCalledTimes(1);
      }
      expect(await readRows(s.platform.admin.id)).toHaveLength(0);
    } finally {
      spy.mockRestore();
    }
    expectBalances((await audited(s, BALANCES)).res, [[L1, 1], [L2, 2], [L3, 4], [L4, 8]], 'after the outage');
  });

  it('URS-21 a support read that never reaches the resolver is audited as unresolved and stays inside the session tenant', async () => {
    const s = await support(A.tenantId);
    const { res, state } = await audited(s, '/api/v1/customers?pageSize=100');
    const body = ok(res).body.toLowerCase();
    expect(body.includes(A.customerMarker), 'positive control: the A customer').toBe(true);
    expect(body.includes(B.customerMarker), 'the B customer').toBe(false);
    expect(state).toMatchObject({ outcome: 'success', scope: 'unresolved', locationFiltered: null });
  });

  it('URS-22 a support read never reaches the operating-scope, founding-role or write-access checks of the location service; a tenant user does', async () => {
    const s = await support(A.tenantId);
    // all three call through. `isFoundingAdministrador` is private, hence the structural cast.
    const privates = LocationAuthorizationService.prototype as unknown as { isFoundingAdministrador: () => Promise<boolean> };
    const operatingScope = vi.spyOn(LocationAuthorizationService.prototype, 'getOperatingScope');
    const foundingRole = vi.spyOn(privates, 'isFoundingAdministrador');
    const writeAccess = vi.spyOn(LocationAuthorizationService.prototype, 'assertAccess');
    try {
      for (const url of [BALANCES, `${BALANCES}?locationId=${L1}`, `${BALANCES}/${balanceId.get(L1)}`, SUMMARY, `${SUMMARY}&locationId=${L1}`, SUMMARY_BY_DAY]) {
        ok(await supportGet(s, url));
      }
      expect(operatingScope).not.toHaveBeenCalled();
      expect(foundingRole).not.toHaveBeenCalled();
      expect(writeAccess).not.toHaveBeenCalled();

      expectBalances(await get(assigned, BALANCES), [[L1, 1], [L2, 2]], 'positive control');
      expect(operatingScope).toHaveBeenCalledTimes(1);
      expect(operatingScope.mock.calls[0]!.slice(1)).toEqual([A.tenantId, assigned.user.id]);
      expect(foundingRole).toHaveBeenCalledTimes(1);
    } finally {
      operatingScope.mockRestore();
      foundingRole.mockRestore();
      writeAccess.mockRestore();
    }
  });
});
