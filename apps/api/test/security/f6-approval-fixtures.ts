import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect } from 'vitest';
import * as schema from '../../src/database/schema';
import type { makeClient, Session } from '../sales/sales-harness';
import { uniq, withDb } from './iso-helpers';

/**
 * Shared fixtures for the FASE 19 F6 dynamic tests (price approvals). Everything goes through the real HTTP API (register, warehouses,
 * locations, products, stock, customers, carts, orders, price approvals); the only direct database access is the migrator connection,
 * used to READ state back. Every record carries a unique synthetic stamp — nothing here reuses or deletes existing data.
 */
export type Client = ReturnType<typeof makeClient>;

export interface ApprovalTenant {
  admin: Session;
  tenantId: string;
  customerId: string;
  locationIds: string[];
  variantIds: string[];
}

export async function seedApprovalTenant(c: Client, label: string, opts: { locations: number; variants: number }): Promise<ApprovalTenant> {
  const stamp = uniq().replace(/[^a-z0-9]/gi, '');
  const admin = await c.registerTenant(`F6 ${label} ${stamp}`, `f6-${label.toLowerCase()}-${stamp}@example.com`);
  const warehouseId = await c.createWarehouse(admin, `F6W-${stamp}`);
  const locationIds: string[] = [];
  for (let i = 0; i < opts.locations; i += 1) locationIds.push(await c.createLocation(admin, warehouseId, `F6L${i}-${stamp}`));
  const variantIds: string[] = [];
  for (let j = 0; j < opts.variants; j += 1) {
    const { variantId } = await c.createProductVariant(admin, { sku: `F6SKU${j}-${stamp}`, maxPrice: 120, basePrice: 100, minPrice: 80 });
    variantIds.push(variantId);
    for (const locationId of locationIds) await c.receiveStock(admin, variantId, locationId, 50);
  }
  const customerId = await c.createCustomer(admin, c.fullCustomer(`f6${stamp}`));
  return { admin, tenantId: admin.user.tenantId, customerId, locationIds, variantIds };
}

export interface PendingOrder {
  orderId: string;
  /** order_items.id by the variant it sells */
  itemIdByVariant: Map<string, string>;
}

/** A `pending` order at `locationId` with one line per entry (unit price below the base price of 100 => exceptional lines). */
export async function createPendingOrder(
  c: Client,
  f: ApprovalTenant,
  session: Session,
  locationId: string,
  lines: Array<{ variantId: string; unitPrice: number }>,
): Promise<PendingOrder> {
  const cart = await c.inject({ method: 'POST', url: '/api/v1/cart', headers: c.writeHeaders(session), payload: { locationId, customerId: f.customerId } });
  expect(cart.statusCode, cart.body.slice(0, 240)).toBe(201);
  const cartId = (JSON.parse(cart.body) as { id: string }).id;
  for (const line of lines) {
    const added = await c.inject({
      method: 'POST',
      url: '/api/v1/cart/items',
      headers: c.writeHeaders(session),
      payload: { productVariantId: line.variantId, quantity: 1, negotiatedUnitPrice: line.unitPrice },
    });
    expect(added.statusCode, added.body.slice(0, 240)).toBe(200);
  }
  const order = await c.inject({
    method: 'POST',
    url: '/api/v1/orders',
    headers: c.writeHeaders(session, { 'idempotency-key': randomUUID() }),
    payload: { cartId, documentType: 'sales_note' },
  });
  expect(order.statusCode, order.body.slice(0, 240)).toBe(201);
  const orderId = (JSON.parse(order.body) as { id: string }).id;
  const items = await withDb((db) => db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId)));
  expect(items, 'fixture: one order line per requested line').toHaveLength(lines.length);
  return { orderId, itemIdByVariant: new Map(items.map((i) => [i.productVariantId, i.id])) };
}

/** Files the approval request of one line through the API and returns the approval id. */
export async function requestApproval(c: Client, session: Session, orderItemId: string): Promise<string> {
  const res = await c.inject({
    method: 'POST',
    url: '/api/v1/price-approvals',
    headers: c.writeHeaders(session),
    payload: { orderItemId, reason: 'F6 synthetic exceptional-discount request' },
  });
  expect(res.statusCode, res.body.slice(0, 240)).toBe(201);
  return (JSON.parse(res.body) as { id: string }).id;
}

export interface OrderState {
  status: string;
  subtotal: number;
  discountTotal: number;
  total: number;
  lines: Array<{ id: string; unitPrice: number; lineTotal: number; discountAmount: number }>;
  paymentsTotal: number;
}

/** The order, its lines and its payments, read through an independent (migrator) connection. */
export async function readOrder(orderId: string): Promise<OrderState> {
  return withDb(async (db) => {
    const [order] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
    if (!order) throw new Error('order not found');
    const lines = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
    const payments = await db.select().from(schema.orderPayments).where(eq(schema.orderPayments.orderId, orderId));
    return {
      status: order.status,
      subtotal: Number(order.subtotal),
      discountTotal: Number(order.discountTotal),
      total: Number(order.total),
      lines: lines.map((l) => ({ id: l.id, unitPrice: Number(l.unitPriceSnapshot), lineTotal: Number(l.lineTotal), discountAmount: Number(l.discountAmount) })),
      paymentsTotal: payments.reduce((sum, p) => sum + Number(p.amount), 0),
    };
  });
}

export async function readApproval(approvalId: string) {
  return withDb(async (db) => {
    const [row] = await db.select().from(schema.priceApprovals).where(eq(schema.priceApprovals.id, approvalId));
    if (!row) throw new Error('approval not found');
    return { status: row.status, requestedPrice: Number(row.requestedPrice), approvedBy: row.approvedBy, resolvedAt: row.resolvedAt };
  });
}

const cents = (value: number): number => Math.round(value * 100);

/** The invariant behind H2: the order's stored totals equal the sums of its lines. */
export function totalsMatchLines(state: OrderState): { ok: boolean; stored: Record<string, number>; fromLines: Record<string, number> } {
  const fromLines = {
    subtotal: state.lines.reduce((s, l) => s + l.lineTotal, 0),
    discountTotal: state.lines.reduce((s, l) => s + l.discountAmount, 0),
    total: state.lines.reduce((s, l) => s + l.lineTotal, 0),
  };
  const stored = { subtotal: state.subtotal, discountTotal: state.discountTotal, total: state.total };
  const ok = cents(stored.subtotal) === cents(fromLines.subtotal) && cents(stored.discountTotal) === cents(fromLines.discountTotal) && cents(stored.total) === cents(fromLines.total);
  return { ok, stored, fromLines };
}
