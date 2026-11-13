import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appPlatformIntegrationTestsEnabled } from '../database/helpers';
import { makeClient, setIntegrationEnv, type Session } from '../sales/sales-harness';
import { createPendingOrder, readApproval, readOrder, requestApproval, seedApprovalTenant, totalsMatchLines, type ApprovalTenant } from './f6-approval-fixtures';

/**
 * FASE 19 — F6 / H1, DEFINITIVE business rule: price approvals respect the LOCATIONS assigned to the user (ADR-0024/0035).
 *  - The founding ADMINISTRADOR lists, opens, approves, rejects and price-edits requests of EVERY location of its tenant, with no
 *    assignments at all — the only global exception.
 *  - A SUPERVISOR (or any other holder of `pricing.discount.approve`) does all of that only for the locations assigned to it; with none
 *    assigned it sees and resolves nothing. Holding the permission is NOT global access.
 *  - A VENDEDOR may file requests (`pricing.discount.request`) but cannot approve or reject (403).
 *  - Tenants stay isolated; approve and reject follow EXACTLY the same scope; the approvals report follows it too.
 *  Out-of-scope requests answer 404, like a missing one — the reads already did.
 *
 * (A first version of H1 asserted the opposite, a global queue for every approver. The owner replaced that rule; this file asserts the
 * definitive one, it was not weakened to hide a defect.)
 *
 * Fixture, one tenant with two locations and the DEFAULT role templates: the founding admin (no assignments), a Supervisor assigned to
 * location 1, a Supervisor with NO assignment and a Vendedor. Requests: three at location 1 and five at location 2, each on its own
 * pending exceptional order. Every outcome is read back through an independent (migrator) connection: request status, approver, line
 * price and order totals.
 */
describe.skipIf(!appPlatformIntegrationTestsEnabled)('F6 H1 — approvals respect the approver’s assigned locations; only the Administrador is global (integration, FASE 19)', () => {
  let app: NestFastifyApplication;
  let c: ReturnType<typeof makeClient>;
  let f: ApprovalTenant;
  let other: ApprovalTenant;
  let supervisor: Session; // default Supervisor template, assigned to location 1 only
  let supervisorNone: Session; // default Supervisor template, NO assignment
  let vendedor: Session; // default Vendedor template (pricing.discount.request, no .approve)
  const report: Record<string, unknown> = {};

  const json = <T>(res: LightMyRequestResponse): T => JSON.parse(res.body) as T;
  const get = (s: Session, url: string) => c.inject({ method: 'GET', url, headers: c.readHeaders(s) });
  const resolve = (s: Session, id: string, action: 'approve' | 'reject', payload?: unknown) =>
    c.inject({ method: 'POST', url: `/api/v1/price-approvals/${id}/${action}`, headers: c.writeHeaders(s), ...(payload !== undefined ? { payload } : {}) });
  const listIds = async (s: Session, qs = ''): Promise<string[]> => {
    const res = await get(s, `/api/v1/price-approvals?pageSize=100${qs}`);
    expect(res.statusCode, res.body.slice(0, 200)).toBe(200);
    return json<{ data: Array<{ id: string }> }>(res).data.map((r) => r.id);
  };

  interface Case {
    orderId: string;
    approvalId: string;
  }
  let loc1: string;
  let loc2: string;
  let l1SupApprove: Case; // L1 — the assigned Supervisor approves it (price edit)
  let l1SupReject: Case; // L1 — the assigned Supervisor rejects it
  let l1None: Case; // L1 — the unassigned Supervisor is refused on it
  let l2AdminApprove: Case; // L2 — the Administrador approves it WITH a price edit
  let l2AdminReject: Case; // L2 — the Administrador rejects it
  let l2SupRefused: Case; // L2 — the L1 Supervisor is refused on it (approve with edit, then reject)
  let l2NoneRefused: Case; // L2 — the unassigned Supervisor and the Vendedor are refused on it
  let l2Report: Case; // L2 — only counted by the report

  beforeAll(async () => {
    setIntegrationEnv();
    const { buildApp } = await import('../../src/main');
    app = await buildApp();
    await app.init();
    c = makeClient(app);

    f = await seedApprovalTenant(c, 'H1', { locations: 2, variants: 1 });
    other = await seedApprovalTenant(c, 'H1other', { locations: 1, variants: 1 });
    [loc1, loc2] = f.locationIds as [string, string];
    const variantId = f.variantIds[0]!;
    const make = async (locationId: string): Promise<Case> => {
      const order = await createPendingOrder(c, f, f.admin, locationId, [{ variantId, unitPrice: 70 }]);
      const approvalId = await requestApproval(c, f.admin, order.itemIdByVariant.get(variantId)!);
      return { orderId: order.orderId, approvalId };
    };
    l1SupApprove = await make(loc1);
    l1SupReject = await make(loc1);
    l1None = await make(loc1);
    l2AdminApprove = await make(loc2);
    l2AdminReject = await make(loc2);
    l2SupRefused = await make(loc2);
    l2NoneRefused = await make(loc2);
    l2Report = await make(loc2);

    const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    supervisor = await c.createAndLoginAs(f.admin, `f6-h1-sup-${stamp}@example.com`, 'Supervisor');
    await c.setUserLocations(f.admin, supervisor.user.id, [loc1]);
    supervisorNone = await c.createAndLoginAs(f.admin, `f6-h1-sup0-${stamp}@example.com`, 'Supervisor');
    vendedor = await c.createAndLoginAs(f.admin, `f6-h1-vend-${stamp}@example.com`, 'Vendedor');
    await c.setUserLocations(f.admin, vendedor.user.id, [loc1]);
  }, 300_000);

  afterAll(async () => {
    console.info('F6 H1 observed (no secrets):', JSON.stringify(report, null, 2));
    if (app) await app.close();
  });

  const all = (): Case[] => [l1SupApprove, l1SupReject, l1None, l2AdminApprove, l2AdminReject, l2SupRefused, l2NoneRefused, l2Report];

  it('CONTROL — the fixture: eight pending requests (three at location 1, five at location 2); the Administrador has no assignments, the Supervisor has only location 1, the other Supervisor none', async () => {
    for (const k of all()) {
      expect((await readApproval(k.approvalId)).status).toBe('pending');
      expect((await readOrder(k.orderId)).status).toBe('pending');
    }
    const assigned = async (s: Session) => json<Array<{ locationId: string }>>(await get(f.admin, `/api/v1/users/${s.user.id}/locations`)).map((a) => a.locationId);
    expect(await assigned(f.admin)).toEqual([]);
    expect(await assigned(supervisor)).toEqual([loc1]);
    expect(await assigned(supervisorNone)).toEqual([]);
  });

  // ---- the Administrador: global within its tenant ----------------------------------------------------------------------------------------
  it('the Administrador (no assignments) LISTS and OPENS requests of every location, and APPROVES (with a price edit) and REJECTS requests of location 2', async () => {
    const ids = await listIds(f.admin);
    for (const k of all()) expect(ids, 'the Administrador sees the whole tenant queue').toContain(k.approvalId);
    expect((await get(f.admin, `/api/v1/price-approvals/${l2AdminApprove.approvalId}`)).statusCode).toBe(200);

    const approved = await resolve(f.admin, l2AdminApprove.approvalId, 'approve', { price: 75 });
    expect(approved.statusCode, approved.body.slice(0, 240)).toBe(200);
    const approval = await readApproval(l2AdminApprove.approvalId);
    expect(approval).toMatchObject({ status: 'approved', requestedPrice: 75, approvedBy: f.admin.user.id });
    const order = await readOrder(l2AdminApprove.orderId);
    expect(order.lines[0]?.unitPrice).toBe(75);
    expect(order.total).toBe(75);
    expect(totalsMatchLines(order).ok).toBe(true);

    const orderBefore = await readOrder(l2AdminReject.orderId);
    const rejected = await resolve(f.admin, l2AdminReject.approvalId, 'reject');
    expect(rejected.statusCode, rejected.body.slice(0, 240)).toBe(200);
    expect((await readApproval(l2AdminReject.approvalId)).status).toBe('rejected');
    expect(await readOrder(l2AdminReject.orderId), 'a rejection leaves line and totals untouched').toEqual(orderBefore);
    report['administrador'] = { listsEveryLocation: true, approveWithEditAtL2: approved.statusCode, rejectAtL2: rejected.statusCode };
  });

  // ---- the assigned Supervisor: its locations only --------------------------------------------------------------------------------------
  it('a Supervisor assigned to location 1 LISTS, OPENS and RESOLVES (approve with a price edit, reject) the requests of location 1 — and only those', async () => {
    const ids = await listIds(supervisor);
    for (const k of [l1SupApprove, l1SupReject, l1None]) expect(ids, 'location 1 requests are visible').toContain(k.approvalId);
    for (const k of [l2AdminApprove, l2AdminReject, l2SupRefused, l2NoneRefused, l2Report]) expect(ids, 'location 2 requests are not').not.toContain(k.approvalId);
    expect((await get(supervisor, `/api/v1/price-approvals/${l1SupApprove.approvalId}`)).statusCode).toBe(200);

    const approved = await resolve(supervisor, l1SupApprove.approvalId, 'approve', { price: 75 });
    expect(approved.statusCode, approved.body.slice(0, 240)).toBe(200);
    expect(await readApproval(l1SupApprove.approvalId)).toMatchObject({ status: 'approved', requestedPrice: 75, approvedBy: supervisor.user.id });
    const order = await readOrder(l1SupApprove.orderId);
    expect(order.lines[0]?.unitPrice).toBe(75);
    expect(totalsMatchLines(order).ok).toBe(true);

    const rejected = await resolve(supervisor, l1SupReject.approvalId, 'reject');
    expect(rejected.statusCode, rejected.body.slice(0, 240)).toBe(200);
    expect(await readApproval(l1SupReject.approvalId)).toMatchObject({ status: 'rejected', approvedBy: supervisor.user.id });
    report['supervisorAssignedToL1'] = { approveWithEditAtL1: approved.statusCode, rejectAtL1: rejected.statusCode };
  });

  it('the same Supervisor CANNOT see, approve (even with a price edit) or reject a request of location 2 — approve and reject share the read scope, and nothing changes', async () => {
    const approvalBefore = await readApproval(l2SupRefused.approvalId);
    const orderBefore = await readOrder(l2SupRefused.orderId);

    const read = await get(supervisor, `/api/v1/price-approvals/${l2SupRefused.approvalId}`);
    const approve = await resolve(supervisor, l2SupRefused.approvalId, 'approve', { price: 75 });
    const reject = await resolve(supervisor, l2SupRefused.approvalId, 'reject');
    report['supervisorAssignedToL1AtL2'] = { read: read.statusCode, approveWithEdit: approve.statusCode, reject: reject.statusCode };
    expect({ read: read.statusCode, approve: approve.statusCode, reject: reject.statusCode }).toEqual({ read: 404, approve: 404, reject: 404 });

    expect(await readApproval(l2SupRefused.approvalId)).toEqual(approvalBefore);
    expect(await readOrder(l2SupRefused.orderId)).toEqual(orderBefore);
    // the answer is the one of a request that does not exist
    const missing = await resolve(supervisor, '00000000-0000-4000-8000-000000000000', 'approve');
    expect(json<{ message?: unknown }>(approve).message).toEqual(json<{ message?: unknown }>(missing).message);
  });

  // ---- the Supervisor with no assignment: nothing -----------------------------------------------------------------------------------------
  it('a Supervisor with NO assignment sees an empty queue and can neither open nor resolve a request of ANY location (location 1 and location 2), and nothing changes', async () => {
    expect(await listIds(supervisorNone)).toEqual([]);
    for (const k of [l1None, l2NoneRefused]) {
      const before = { approval: await readApproval(k.approvalId), order: await readOrder(k.orderId) };
      expect((await get(supervisorNone, `/api/v1/price-approvals/${k.approvalId}`)).statusCode).toBe(404);
      expect((await resolve(supervisorNone, k.approvalId, 'approve', { price: 75 })).statusCode).toBe(404);
      expect((await resolve(supervisorNone, k.approvalId, 'reject')).statusCode).toBe(404);
      expect({ approval: await readApproval(k.approvalId), order: await readOrder(k.orderId) }).toEqual(before);
    }
  });

  // ---- the Vendedor -----------------------------------------------------------------------------------------------------------------------
  it('a Vendedor (request permission, no approve) cannot approve or reject — 403 at the route, 401 anonymous — and nothing changes', async () => {
    const before = { approval: await readApproval(l2NoneRefused.approvalId), order: await readOrder(l2NoneRefused.orderId) };
    const approve = await resolve(vendedor, l2NoneRefused.approvalId, 'approve', { price: 75 });
    const reject = await resolve(vendedor, l2NoneRefused.approvalId, 'reject');
    expect({ approve: approve.statusCode, reject: reject.statusCode }).toEqual({ approve: 403, reject: 403 });
    expect((await c.inject({ method: 'POST', url: `/api/v1/price-approvals/${l2NoneRefused.approvalId}/approve` })).statusCode).toBe(401);
    expect({ approval: await readApproval(l2NoneRefused.approvalId), order: await readOrder(l2NoneRefused.orderId) }).toEqual(before);

    // it can FILE requests (its function), and its own requests stay readable to it
    const [v1] = f.variantIds as [string];
    const order = await createPendingOrder(c, f, vendedor, loc1, [{ variantId: v1, unitPrice: 70 }]);
    const filed = await requestApproval(c, vendedor, order.itemIdByVariant.get(v1)!);
    expect((await get(vendedor, `/api/v1/price-approvals/${filed}`)).statusCode).toBe(200);
    expect((await readApproval(filed)).status).toBe('pending');
  });

  // ---- tenants ----------------------------------------------------------------------------------------------------------------------------
  it('tenant isolation holds: the Administrador of ANOTHER tenant gets 404 on list, detail, approve (with edit) and reject, and nothing changes', async () => {
    const approvalBefore = await readApproval(l2Report.approvalId);
    const orderBefore = await readOrder(l2Report.orderId);
    const detail = await get(other.admin, `/api/v1/price-approvals/${l2Report.approvalId}`);
    const approve = await resolve(other.admin, l2Report.approvalId, 'approve', { price: 75 });
    const reject = await resolve(other.admin, l2Report.approvalId, 'reject');
    expect([detail.statusCode, approve.statusCode, reject.statusCode]).toEqual([404, 404, 404]);
    const listed = await listIds(other.admin);
    for (const k of all()) expect(listed).not.toContain(k.approvalId);
    expect(await readApproval(l2Report.approvalId)).toEqual(approvalBefore);
    expect(await readOrder(l2Report.orderId)).toEqual(orderBefore);
  });

  // ---- the approvals report follows the same scope -----------------------------------------------------------------------------------------
  it('GET /reports/approvals-summary follows the same scope: the Administrador aggregates the tenant, the assigned Supervisor its location, the unassigned one nothing; a foreign location is 403', async () => {
    const q = 'groupBy=status&from=2020-01-01T00:00:00Z&to=2100-01-01T00:00:00Z';
    const count = async (s: Session, extra = ''): Promise<{ status: number; total: number }> => {
      const res = await get(s, `/api/v1/reports/approvals-summary?${q}${extra}`);
      const buckets = res.statusCode === 200 ? json<{ buckets: Array<{ requestCount: number }> }>(res).buckets : [];
      return { status: res.statusCode, total: buckets.reduce((n, b) => n + b.requestCount, 0) };
    };
    // the expected totals come from the Administrador's own (tenant-wide) queue, so this test does not depend on how many requests
    // the other tests of this file filed
    const atL1 = (await listIds(f.admin, `&locationId=${loc1}`)).length;
    const atL2 = (await listIds(f.admin, `&locationId=${loc2}`)).length;
    expect(atL1).toBeGreaterThanOrEqual(3);
    expect(atL2).toBe(5);
    const admin = await count(f.admin);
    const assigned = await count(supervisor);
    const none = await count(supervisorNone);
    const foreign = await count(supervisor, `&locationId=${loc2}`);
    const adminL2 = await count(f.admin, `&locationId=${loc2}`);
    report['approvalsSummary'] = { admin, assigned, none, foreign, adminL2 };
    expect(admin).toEqual({ status: 200, total: atL1 + atL2 });
    expect(assigned).toEqual({ status: 200, total: atL1 });
    expect(none).toEqual({ status: 200, total: 0 });
    expect(foreign.status, 'asking for a location outside the assignments is a 403').toBe(403);
    expect(adminL2).toEqual({ status: 200, total: atL2 });
    expect((await count(vendedor)).status, 'the report stays approver-only').toBe(403);
  });
});
