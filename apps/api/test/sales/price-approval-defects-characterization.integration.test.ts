import { randomUUID } from 'node:crypto';
import { generateId } from '@saas-inventory/shared';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { orderItems, orderPayments, orders, priceApprovals, tenantPricePolicies } from '../../src/database/schema';
import { appPlatformIntegrationTestsEnabled, getMigratorDb } from '../database/helpers';
import { makeClient, setIntegrationEnv, type Session } from './sales-harness';

/**
 * Two findings of docs/roadmap/pending-register.md. Every value is read back from the database, never inferred from the
 * HTTP response.
 *
 *  - FINDING-APR-RESOLVE-ORDER-STATUS (REGRESSION): with `exceptional_discount_requires_approval = false`, an order is
 *    confirmed while a request is still pending; approving it afterwards is a 409 that changes nothing, rejecting it works.
 *  - FINDING-APR-NEWPRICE-ROLLBACK (CHARACTERIZATION, still open): resubmitting with a `newPrice` that is no longer
 *    exceptional answers 422 and the price write is rolled back with it. A pass means the defect is REPRODUCED; whoever
 *    fixes it must invert the assertions marked "DEFECT".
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

  it('FINDING-APR-NEWPRICE-ROLLBACK: resubmitting at base_price answers 422 and the line keeps the rejected price', async () => {
    const f = await exceptionalOrder('APR NewPrice Co');
    const requested = await requestApproval(f.admin, { orderItemId: f.orderItemId, reason: 'first attempt' });
    expect(requested.statusCode, requested.body).toBe(201);
    const approvalId = (JSON.parse(requested.body) as { id: string }).id;
    const rejected = await c.inject({ method: 'POST', url: `/api/v1/price-approvals/${approvalId}/reject`, headers: c.writeHeaders(f.admin) });
    expect(rejected.statusCode, rejected.body).toBe(200);

    const raised = await requestApproval(f.admin, { orderItemId: f.orderItemId, reason: 'raised to base price', newPrice: 100 });
    const after = await readState(f.tenantId, f.orderId);
    report('newPrice finding, response', raised.statusCode);
    report('newPrice finding, after newPrice=100', after);

    // DEFECT: 422, and the write of the new price is rolled back with it; the order stays blocked.
    expect(raised.statusCode, raised.body).toBe(422);
    expect(after).toMatchObject({ orderStatus: 'pending', unitPrice: 70, lineTotal: 70, orderTotal: 70, isExceptional: true, approvals: ['rejected@70'] });
    const stillBlocked = await confirm(f.admin, f.orderId, 70);
    expect(stillBlocked.statusCode, stillBlocked.body).toBe(409);

    // CONTROL: the same write path persists when the new price is still exceptional.
    const stillBelow = await requestApproval(f.admin, { orderItemId: f.orderItemId, reason: 'still below base', newPrice: 85 });
    expect(stillBelow.statusCode, stillBelow.body).toBe(201);
    const control = await readState(f.tenantId, f.orderId);
    report('newPrice finding, control newPrice=85', control);
    expect(control).toMatchObject({ unitPrice: 85, orderTotal: 85, isExceptional: true, approvals: ['pending@85', 'rejected@70'] });
  });
});
