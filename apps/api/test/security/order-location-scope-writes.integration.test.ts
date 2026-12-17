import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appPlatformIntegrationTestsEnabled } from '../database/helpers';
import { makeClient, setIntegrationEnv, type Session } from '../sales/sales-harness';
import { createPendingOrder, readOrder, seedApprovalTenant, type ApprovalTenant } from './f6-approval-fixtures';
import { uniq } from './iso-helpers';

/**
 * FASE 19 — FINDING-APR-REQUEST-LOCATION-SCOPE (corrected 2026-12-16): `POST /price-approvals` (including a `newPrice` edit) and
 * `POST /orders/:id/cancel` now require access to the ORDER's location, like `confirm` and every read of the order. An order at a
 * location outside the actor's assignments answers the same 404 as an unknown one, before any status-dependent answer, and nothing
 * is written. The actor holds `sales.orders.view_all`, so the seller scope (ADR-0040) is not what refuses it: only the location is.
 * Control: the same actor on an order at its own location succeeds. Synthetic data; disposable database (pg-verify).
 */
describe.skipIf(!appPlatformIntegrationTestsEnabled)('orders — writes respect the order location (integration, FASE 19, FINDING-APR-REQUEST-LOCATION-SCOPE)', () => {
  let app: NestFastifyApplication;
  let c: ReturnType<typeof makeClient>;
  let f: ApprovalTenant;
  let scoped: Session; // view_all + request + cancel, assigned to location 0 only
  let loc0: string;
  let loc1: string;

  beforeAll(async () => {
    setIntegrationEnv();
    const { buildApp } = await import('../../src/main');
    app = await buildApp();
    await app.init();
    c = makeClient(app);
    f = await seedApprovalTenant(c, 'LocW', { locations: 2, variants: 1 });
    [loc0, loc1] = f.locationIds as [string, string];
    const role = `Ventas L0 ${uniq()}`;
    await c.createRole(f.admin, role, ['sales.orders.view', 'sales.orders.view_all', 'sales.orders.create', 'sales.orders.cancel', 'pricing.discount.request', 'inventory.view', 'products.view']);
    scoped = await c.createAndLoginAs(f.admin, `locw-${uniq()}@example.com`, role);
    await c.setUserLocations(f.admin, scoped.user.id, [loc0]);
  }, 300_000);

  afterAll(async () => {
    if (app) await app.close();
  });

  const requestPrice = (s: Session, orderItemId: string, extra: Record<string, unknown> = {}) =>
    c.inject({ method: 'POST', url: '/api/v1/price-approvals', headers: c.writeHeaders(s), payload: { orderItemId, reason: 'synthetic location-scope check', ...extra } });
  const cancel = (s: Session, orderId: string) => c.inject({ method: 'POST', url: `/api/v1/orders/${orderId}/cancel`, headers: c.writeHeaders(s) });

  it('price request and price edit on an order at a hidden location: 404, nothing written; control at its own location: 201', async () => {
    const variant = f.variantIds[0]!;
    const hidden = await createPendingOrder(c, f, f.admin, loc1, [{ variantId: variant, unitPrice: 70 }]);
    const hiddenItem = hidden.itemIdByVariant.get(variant)!;
    const before = await readOrder(hidden.orderId);

    for (const extra of [{}, { newPrice: 85 }, { newPrice: 100 }]) {
      const res = await requestPrice(scoped, hiddenItem, extra);
      expect(res.statusCode, `hidden ${JSON.stringify(extra)}: ${res.body.slice(0, 200)}`).toBe(404);
      expect(res.body.includes(hidden.orderId), 'the refusal names nothing of the order').toBe(false);
    }
    const unknown = await requestPrice(scoped, '00000000-0000-4000-8000-000000000000');
    expect(unknown.statusCode).toBe(404);
    expect(JSON.parse(unknown.body).message, 'same message as an unknown line').toBe(JSON.parse((await requestPrice(scoped, hiddenItem)).body).message);
    expect(await readOrder(hidden.orderId), 'the hidden order is unchanged').toEqual(before);

    const own = await createPendingOrder(c, f, f.admin, loc0, [{ variantId: variant, unitPrice: 70 }]);
    const ok = await requestPrice(scoped, own.itemIdByVariant.get(variant)!);
    expect(ok.statusCode, ok.body.slice(0, 200)).toBe(201);
  });

  it('cancel of an order at a hidden location: 404 whatever its status, the reservation is untouched; control at its own location: 200', async () => {
    const variant = f.variantIds[0]!;
    const hidden = await createPendingOrder(c, f, f.admin, loc1, [{ variantId: variant, unitPrice: 100 }]);
    const before = await readOrder(hidden.orderId);
    const res = await cancel(scoped, hidden.orderId);
    expect(res.statusCode, res.body.slice(0, 200)).toBe(404);
    expect(await readOrder(hidden.orderId), 'still pending, nothing released').toEqual(before);

    // already cancelled by the admin: still 404 for the scoped actor (no status answer leaks)
    expect((await cancel(f.admin, hidden.orderId)).statusCode).toBe(200);
    expect((await cancel(scoped, hidden.orderId)).statusCode).toBe(404);

    const own = await createPendingOrder(c, f, f.admin, loc0, [{ variantId: variant, unitPrice: 100 }]);
    const ok = await cancel(scoped, own.orderId);
    expect(ok.statusCode, ok.body.slice(0, 200)).toBe(200);
  });
});
