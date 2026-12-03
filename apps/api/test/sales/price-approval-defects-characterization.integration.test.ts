import { randomUUID } from 'node:crypto';
import { generateId } from '@saas-inventory/shared';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, eventOutbox, orderItems, orderPayments, orders, priceApprovals, tenantPricePolicies } from '../../src/database/schema';
import { appPlatformIntegrationTestsEnabled, getMigratorDb } from '../database/helpers';
import { makeClient, setIntegrationEnv, type Session } from './sales-harness';

/**
 * Regressions of two findings of docs/roadmap/pending-register.md (the file name dates from when they only characterized
 * the defects). Every value is read back from the database, never inferred from the HTTP response.
 *
 *  - FINDING-APR-RESOLVE-ORDER-STATUS: with `exceptional_discount_requires_approval = false`, an order is confirmed while a
 *    request is still pending; approving it afterwards is a 409 that changes nothing, rejecting it works.
 *  - FINDING-APR-NEWPRICE-ROLLBACK (ADR-0022, amendment of 2026-12-03): a `newPrice` that takes an exceptional line out of
 *    that band is saved with no request (200), audited, with no event; plus the pending-request, regular-line and
 *    read-after-lock conditions of the same amendment.
 */
describe.skipIf(!appPlatformIntegrationTestsEnabled)('sales: price approval defects (integration)', () => {
  let app: NestFastifyApplication;
  let c: ReturnType<typeof makeClient>;

  beforeAll(async () => {
    setIntegrationEnv();
    const { buildApp } = await import('../../src/main');
    app = await buildApp();
    await app.init();
    c = makeClient(app);
  }, 60_000);

  afterAll(async () => {
    if (app) await app.close();
  });

  const uniq = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  /** A fresh tenant with one `pending` order of one line (qty 1) at 70, under min_price 80 / base_price 100 / max_price 120. */
  async function exceptionalOrder(company: string) {
    const admin = await c.registerTenant(company, `apr-def-${uniq()}@ex.com`);
    const tenantId = admin.user.tenantId;
    const warehouseId = await c.createWarehouse(admin, `WH-${uniq()}`);
    const locationId = await c.createLocation(admin, warehouseId, `L-${uniq()}`);
    const { variantId } = await c.createProductVariant(admin, { sku: `SKU-${uniq()}`, maxPrice: 120, basePrice: 100, minPrice: 80 });
    await c.receiveStock(admin, variantId, locationId, 10);
    const customerId = await c.createCustomer(admin, c.fullCustomer(`apr-def-${uniq()}`));

    const cart = await c.inject({ method: 'POST', url: '/api/v1/cart', headers: c.writeHeaders(admin), payload: { locationId, customerId } });
    expect(cart.statusCode, cart.body).toBe(201);
    const cartId = (JSON.parse(cart.body) as { id: string }).id;
    const added = await c.inject({
      method: 'POST',
      url: '/api/v1/cart/items',
      headers: c.writeHeaders(admin),
      payload: { productVariantId: variantId, quantity: 1, negotiatedUnitPrice: 70 },
    });
    expect(added.statusCode, added.body).toBe(200);
    const order = await c.inject({
      method: 'POST',
      url: '/api/v1/orders',
      headers: c.writeHeaders(admin, { 'idempotency-key': randomUUID() }),
      payload: { cartId, documentType: 'sales_note' },
    });
    expect(order.statusCode, order.body).toBe(201);
    const body = JSON.parse(order.body) as { id: string; items: { id: string; isExceptionalDiscount: boolean }[] };
    expect(body.items[0]!.isExceptionalDiscount).toBe(true);
    return { admin, tenantId, orderId: body.id, orderItemId: body.items[0]!.id };
  }

  const requestApproval = (session: Session, payload: Record<string, unknown>) =>
    c.inject({ method: 'POST', url: '/api/v1/price-approvals', headers: c.writeHeaders(session), payload });

  const confirm = (session: Session, orderId: string, amount: number) =>
    c.inject({
      method: 'POST',
      url: `/api/v1/orders/${orderId}/confirm`,
      headers: c.writeHeaders(session),
      payload: { payments: [{ paymentMethod: 'cash', amount }] },
    });

  async function readState(tenantId: string, orderId: string) {
    const { client, db } = getMigratorDb();
    try {
      const [order] = await db.select().from(orders).where(and(eq(orders.tenantId, tenantId), eq(orders.id, orderId)));
      const lines = await db.select().from(orderItems).where(and(eq(orderItems.tenantId, tenantId), eq(orderItems.orderId, orderId)));
      const payments = await db.select().from(orderPayments).where(and(eq(orderPayments.tenantId, tenantId), eq(orderPayments.orderId, orderId)));
      const approvals = await db.select().from(priceApprovals).where(and(eq(priceApprovals.tenantId, tenantId), eq(priceApprovals.orderId, orderId)));
      expect(order).toBeDefined();
      expect(lines).toHaveLength(1);
      return {
        orderStatus: order!.status,
        orderSubtotal: Number(order!.subtotal),
        orderTotal: Number(order!.total),
        unitPrice: Number(lines[0]!.unitPriceSnapshot),
        lineTotal: Number(lines[0]!.lineTotal),
        isExceptional: lines[0]!.isExceptionalDiscount,
        paid: payments.reduce((sum, p) => sum + Number(p.amount), 0),
        approvals: approvals.map((a) => `${a.status}@${Number(a.requestedPrice)}`).sort(),
      };
    } finally {
      await client.end();
    }
  }

  const report = (label: string, value: unknown) => console.log(`[apr-defects] ${label}: ${JSON.stringify(value)}`);

  it('FINDING-APR-RESOLVE-ORDER-STATUS: with the approval gate off, approving after confirm is a 409 and rejecting still works', async () => {
    const f = await exceptionalOrder('APR Status Co');
    const requested = await requestApproval(f.admin, { orderItemId: f.orderItemId, reason: 'pending while confirming' });
    expect(requested.statusCode, requested.body).toBe(201);
    const approvalId = (JSON.parse(requested.body) as { id: string }).id;

    // CONTROL: with the default policy the pending request blocks the confirmation.
    const blocked = await confirm(f.admin, f.orderId, 70);
    expect(blocked.statusCode, blocked.body).toBe(409);

    // No API turns the gate off (as far as the review found): the policy row is written directly.
    const { client, db } = getMigratorDb();
    try {
      await db.insert(tenantPricePolicies).values({ id: generateId(), tenantId: f.tenantId, exceptionalDiscountRequiresApproval: false });
    } finally {
      await client.end();
    }

    const confirmed = await confirm(f.admin, f.orderId, 70);
    expect(confirmed.statusCode, confirmed.body).toBe(200);
    const before = await readState(f.tenantId, f.orderId);
    report('status finding, after confirm', before);
    expect(before).toMatchObject({ orderStatus: 'confirmed', unitPrice: 70, orderTotal: 70, paid: 70, approvals: ['pending@70'] });

    const resolveRequest = (action: 'approve' | 'reject', payload?: Record<string, unknown>) =>
      c.inject({ method: 'POST', url: `/api/v1/price-approvals/${approvalId}/${action}`, headers: c.writeHeaders(f.admin), payload });
    const untouched = { orderStatus: 'confirmed', unitPrice: 70, lineTotal: 70, orderSubtotal: 70, orderTotal: 70, paid: 70 };

    // Approving is refused, with and without a price edit, and nothing of the confirmed sale or of the request changes.
    for (const payload of [{ price: 75 }, undefined]) {
      const approved = await resolveRequest('approve', payload);
      const after = await readState(f.tenantId, f.orderId);
      report('status finding, approve response', approved.statusCode);
      report('status finding, after approve', after);
      expect(approved.statusCode, approved.body).toBe(409);
      expect(after).toMatchObject({ ...untouched, approvals: ['pending@70'] });
    }

    const rejected = await resolveRequest('reject');
    expect(rejected.statusCode, rejected.body).toBe(200);
    const final = await readState(f.tenantId, f.orderId);
    report('status finding, after reject', final);
    expect(final).toMatchObject({ ...untouched, approvals: ['rejected@70'] });
  });

  const reject = (session: Session, approvalId: string) =>
    c.inject({ method: 'POST', url: `/api/v1/price-approvals/${approvalId}/reject`, headers: c.writeHeaders(session) });

  /** What a request may leave behind besides the order itself: the price-change audit rows and the number of outbox events. */
  async function readTraces(tenantId: string) {
    const { client, db } = getMigratorDb();
    try {
      const priceChanges = await db
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.tenantId, tenantId), eq(auditLog.actionCode, 'order.line_price_changed')));
      const events = await db.select().from(eventOutbox).where(eq(eventOutbox.tenantId, tenantId));
      return { priceChanges, events: events.length };
    } finally {
      await client.end();
    }
  }

  async function rejectedOrder(company: string) {
    const f = await exceptionalOrder(company);
    const requested = await requestApproval(f.admin, { orderItemId: f.orderItemId, reason: 'first attempt' });
    expect(requested.statusCode, requested.body).toBe(201);
    const rejected = await reject(f.admin, (JSON.parse(requested.body) as { id: string }).id);
    expect(rejected.statusCode, rejected.body).toBe(200);
    return f;
  }

  it('FINDING-APR-NEWPRICE-ROLLBACK: raising a rejected line to base_price saves it (200), files nothing and unblocks confirm', async () => {
    const f = await rejectedOrder('APR NewPrice Co');
    const before = await readTraces(f.tenantId);

    const raised = await requestApproval(f.admin, { orderItemId: f.orderItemId, reason: 'raised to base price', newPrice: 100 });
    const after = await readState(f.tenantId, f.orderId);
    report('newPrice finding, response', raised.statusCode);
    report('newPrice finding, after newPrice=100', after);

    expect(raised.statusCode, raised.body).toBe(200);
    expect(JSON.parse(raised.body)).toEqual({
      outcome: 'price_updated',
      orderId: f.orderId,
      orderItemId: f.orderItemId,
      unitPrice: 100,
      lineTotal: 100,
      orderTotal: 100,
    });
    expect(after).toMatchObject({ orderStatus: 'pending', unitPrice: 100, lineTotal: 100, orderSubtotal: 100, orderTotal: 100, isExceptional: false, approvals: ['rejected@70'] });
    const traces = await readTraces(f.tenantId);
    expect(traces.events, 'no event is published for a price change').toBe(before.events);
    expect(traces.priceChanges).toHaveLength(1);
    expect(traces.priceChanges[0]).toMatchObject({ entityType: 'order', entityId: f.orderId, actorId: f.admin.user.id });
    expect(Number((traces.priceChanges[0]!.beforeState as { unitPrice: string }).unitPrice)).toBe(70);
    expect(Number((traces.priceChanges[0]!.afterState as { unitPrice: string }).unitPrice)).toBe(100);

    // A line that is no longer exceptional cannot be repriced through this route: 422, nothing written.
    const regular = await requestApproval(f.admin, { orderItemId: f.orderItemId, reason: 'reprice a regular line', newPrice: 110 });
    expect(regular.statusCode, regular.body).toBe(422);
    expect(await readState(f.tenantId, f.orderId)).toEqual(after);
    expect((await readTraces(f.tenantId)).priceChanges).toHaveLength(1);

    const confirmed = await confirm(f.admin, f.orderId, 100);
    expect(confirmed.statusCode, confirmed.body).toBe(200);
    expect(await readState(f.tenantId, f.orderId)).toMatchObject({ orderStatus: 'confirmed', orderTotal: 100, paid: 100 });
  });

  it('a newPrice that is still exceptional files a request at that price (201) and audits the change', async () => {
    const f = await rejectedOrder('APR Below Co');
    const stillBelow = await requestApproval(f.admin, { orderItemId: f.orderItemId, reason: 'still below base', newPrice: 85 });
    expect(stillBelow.statusCode, stillBelow.body).toBe(201);
    const state = await readState(f.tenantId, f.orderId);
    expect(state).toMatchObject({ unitPrice: 85, orderTotal: 85, isExceptional: true, approvals: ['pending@85', 'rejected@70'] });
    expect((await readTraces(f.tenantId)).priceChanges).toHaveLength(1);

    // While that request is pending the price cannot be changed from here, in either direction: 409, nothing written.
    for (const newPrice of [100, 90]) {
      const refused = await requestApproval(f.admin, { orderItemId: f.orderItemId, reason: 'change while pending', newPrice });
      expect(refused.statusCode, refused.body).toBe(409);
    }
    expect(await readState(f.tenantId, f.orderId)).toEqual(state);
    expect((await readTraces(f.tenantId)).priceChanges).toHaveLength(1);
  });

  it('a request that waited behind a price change decides on the new price: no request is filed with the old one', async () => {
    const f = await rejectedOrder('APR Stale Co');
    // The gate: a migrator transaction holds the order row so both requests queue, in a fixed order, before either one runs.
    const gate = getMigratorDb().client;
    const monitor = getMigratorDb().client;
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let locked!: (xid: string) => void;
    const xidOf = new Promise<string>((resolve) => (locked = resolve));
    const gateDone = gate.begin(async (tx) => {
      await tx`select id from orders where id = ${f.orderId}::uuid for update`;
      const [row] = await tx`select pg_current_xact_id()::xid::text as xid`;
      locked(String(row?.['xid']));
      await held;
    });
    const waitUntilBlocked = async (xid: string, tupleWaiters: number) => {
      const deadline = Date.now() + 20_000;
      for (;;) {
        const [row] = await monitor`
          select count(*) filter (where locktype = 'transactionid' and transactionid::text = ${xid}) as tx_waiters,
                 count(*) filter (where locktype = 'tuple' and relation = 'public.orders'::regclass) as tuple_waiters
          from pg_locks where not granted`;
        if (Number(row?.['tx_waiters']) >= 1 && Number(row?.['tuple_waiters']) >= tupleWaiters) return;
        if (Date.now() > deadline) throw new Error('the requests did not block behind the gate');
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    };

    try {
      const xid = await xidOf;
      const raising = requestApproval(f.admin, { orderItemId: f.orderItemId, reason: 'raise', newPrice: 100 }).then((res) => res);
      await waitUntilBlocked(xid, 0);
      const filing = requestApproval(f.admin, { orderItemId: f.orderItemId, reason: 'file at the current price' }).then((res) => res);
      await waitUntilBlocked(xid, 1);
      release();
      const [raised, filed] = await Promise.all([raising, filing]);
      report('stale read, statuses', [raised.statusCode, filed.statusCode]);
      expect(raised.statusCode, raised.body).toBe(200);
      expect(filed.statusCode, filed.body).toBe(422);
      expect(await readState(f.tenantId, f.orderId)).toMatchObject({ unitPrice: 100, orderTotal: 100, isExceptional: false, approvals: ['rejected@70'] });
    } finally {
      release();
      await gateDone;
      await gate.end();
      await monitor.end();
    }
  });
});
