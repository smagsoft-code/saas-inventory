import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appPlatformIntegrationTestsEnabled } from '../database/helpers';
import { makeClient, setIntegrationEnv, type Session } from '../sales/sales-harness';
import { expectNoLeak, uniq, xlsxText } from './iso-helpers';

/**
 * FASE 19 closure — WSR-H6-D1 surfaces 2, 3, 4, 5, 8, 10 and 11 (ADR-0044, implemented 2026-12-16) against a real PostgreSQL through
 * the real HTTP stack, with readers restricted by location assignments. Surfaces 1 and 6 are covered by
 * `isolation-location-scoped-stock-reads`; 7, 9 and 7b by `transfers-location-authorization`.
 *
 * Fixture (one tenant): locations A, B, C in one warehouse; variant X with stock at A and B; one transfer A → B, dispatched and
 * partially received (so it is open, has a TRANSFER_OUT at A and a TRANSFER_IN at B). Readers share one custom role
 * (`inventory.view` + `products.view`) and differ only by assignments: `onlyA`, `onlyB`, `none` (zero assignments), plus
 * `catalogOnly` (`products.view` without `inventory.view`, D-U3B-1). The founding Administrador is the unrestricted control.
 */
describe.skipIf(!appPlatformIntegrationTestsEnabled)('WSR-H6-D1 surfaces — location-scoped stock reads (integration, FASE 19 / ADR-0044)', () => {
  let app: NestFastifyApplication;
  let c: ReturnType<typeof makeClient>;
  const stamp = () => uniq().replace(/[^a-z0-9]/gi, '');

  let admin: Session;
  let warehouseId: string;
  let locA: string;
  let locB: string;
  let locC: string;
  let variantX: string;
  let skuX: string;
  let transferId: string;
  let transferCode: string;
  let onlyA: Session;
  let onlyB: Session;
  let none: Session;
  let catalogOnly: Session;

  const json = <T>(res: LightMyRequestResponse): T => JSON.parse(res.body) as T;
  const get = (s: Session, url: string) => c.inject({ method: 'GET', url, headers: c.readHeaders(s) });
  const post = (s: Session, url: string, payload?: unknown, extra: Record<string, string> = {}) =>
    c.inject({ method: 'POST', url, headers: c.writeHeaders(s, extra), ...(payload !== undefined ? { payload } : {}) });
  const ok = (res: LightMyRequestResponse, label: string) => {
    expect(res.statusCode, `${label}: ${res.body.slice(0, 300)}`).toBe(200);
    return res;
  };

  async function availableAt(locationId: string): Promise<number> {
    const res = ok(await get(admin, `/api/v1/inventory/balances?locationId=${locationId}&pageSize=100`), 'admin balances');
    const row = json<{ data: Array<{ productVariantId: string; quantityAvailable: number }> }>(res).data.find((r) => r.productVariantId === variantX);
    return Number(row?.quantityAvailable ?? 0);
  }

  beforeAll(async () => {
    setIntegrationEnv();
    const { buildImportTestApp } = await import('../import/import-test-app');
    app = await buildImportTestApp();
    await app.init();
    c = makeClient(app);

    admin = await c.registerTenant(`WSR D1 ${stamp()}`, `wsr-d1-${stamp()}@example.com`);
    warehouseId = await c.createWarehouse(admin, `WDW-${stamp()}`.slice(0, 20));
    locA = await c.createLocation(admin, warehouseId, `WDA-${stamp()}`.slice(0, 20));
    locB = await c.createLocation(admin, warehouseId, `WDB-${stamp()}`.slice(0, 20));
    locC = await c.createLocation(admin, warehouseId, `WDC-${stamp()}`.slice(0, 20));
    skuX = `WDX-${stamp()}`.toUpperCase().slice(0, 30);
    ({ variantId: variantX } = await c.createProductVariant(admin, { sku: skuX, maxPrice: 120, basePrice: 100, minPrice: 80 }));
    await c.receiveStock(admin, variantX, locA, 100);
    await c.receiveStock(admin, variantX, locB, 30);

    const created = await post(admin, '/api/v1/inventory/transfers', { sourceLocationId: locA, destinationLocationId: locB, items: [{ productVariantId: variantX, quantityRequested: 10 }] });
    expect(created.statusCode, created.body).toBe(201);
    transferId = json<{ id: string }>(created).id;
    for (const step of ['approve', 'prepare']) expect((await post(admin, `/api/v1/inventory/transfers/${transferId}/${step}`)).statusCode, step).toBe(200);
    expect((await post(admin, `/api/v1/inventory/transfers/${transferId}/dispatch`, {})).statusCode).toBe(200);
    const detail = json<{ code: string; items: Array<{ id: string }> }>(await get(admin, `/api/v1/inventory/transfers/${transferId}`));
    transferCode = detail.code;
    const received = await post(admin, `/api/v1/inventory/transfers/${transferId}/receive`, { items: [{ transferItemId: detail.items[0]!.id, quantityReceived: 4 }] }, { 'idempotency-key': randomUUID() });
    expect(received.statusCode, received.body).toBe(200);

    await c.createRole(admin, 'Lector inventario', ['inventory.view', 'products.view']);
    await c.createRole(admin, 'Solo catalogo', ['products.view']);
    const reader = async (label: string, role: string, locations: string[]) => {
      const s = await c.createAndLoginAs(admin, `${stamp()}-${label}@example.com`, role);
      if (locations.length > 0) await c.setUserLocations(admin, s.user.id, locations);
      return s;
    };
    onlyA = await reader('only-a', 'Lector inventario', [locA]);
    onlyB = await reader('only-b', 'Lector inventario', [locB]);
    none = await reader('none', 'Lector inventario', []);
    catalogOnly = await reader('catalog', 'Solo catalogo', [locA, locB]);
  }, 300_000);

  afterAll(async () => {
    if (app) await app.close();
  });

  it('surface 2 — products-in-stock: the location must be in scope (uniform 403), otherwise the stock of that location only', async () => {
    for (const url of ['/api/v1/inventory/products-in-stock', '/api/v1/inventory/products-in-stock/variants']) {
      expect((await get(onlyA, `${url}?locationId=${locB}`)).statusCode, `${url} onlyA→B`).toBe(403);
      expect((await get(none, `${url}?locationId=${locA}`)).statusCode, `${url} none→A`).toBe(403);
      expect((await get(onlyA, `${url}?locationId=${randomUUID()}`)).statusCode, `${url} unknown location`).toBe(403);
    }
    const variants = json<Array<{ variantId: string; quantityAvailable: number }>>(ok(await get(onlyA, `/api/v1/inventory/products-in-stock/variants?locationId=${locA}&q=${skuX}`), 'onlyA variants'));
    expect(variants.find((v) => v.variantId === variantX)?.quantityAvailable).toBe(await availableAt(locA));
  });

  it('surface 3 — movements: only rows at visible locations; explicit hidden location 403; E2 label without the code when the source is hidden', async () => {
    const asB = json<{ data: Array<{ locationId: string; referenceType?: string; referenceLabel?: string }>; meta: { total: number } }>(
      ok(await get(onlyB, `/api/v1/inventory/movements?productVariantId=${variantX}&pageSize=100`), 'onlyB movements'),
    );
    expect(asB.data.length).toBeGreaterThan(0);
    expect(asB.data.every((row) => row.locationId === locB), 'onlyB sees only B rows').toBe(true);
    expect(asB.meta.total).toBe(asB.data.length);
    const transferIn = asB.data.find((row) => row.referenceType === 'transfer_receipt');
    expect(transferIn?.referenceLabel).toBe('Transferencia');
    expectNoLeak(JSON.stringify(asB), [transferCode, locA], 'onlyB movements');

    const asA = json<{ data: Array<{ locationId: string; referenceType?: string; referenceLabel?: string }> }>(ok(await get(onlyA, `/api/v1/inventory/movements?productVariantId=${variantX}&pageSize=100`), 'onlyA movements'));
    expect(asA.data.every((row) => row.locationId === locA)).toBe(true);
    expect(asA.data.find((row) => row.referenceType === 'transfer')?.referenceLabel).toBe(`Transferencia #${transferCode}`);

    expect((await get(onlyA, `/api/v1/inventory/movements?locationId=${locB}`)).statusCode).toBe(403);
    const empty = json<{ data: unknown[]; meta: { total: number } }>(ok(await get(none, `/api/v1/inventory/movements?productVariantId=${variantX}`), 'none movements'));
    expect(empty.data).toEqual([]);
    expect(empty.meta.total).toBe(0);
  });

  it('surface 4 — kardex and its export: hidden location 403; stockByLocation lists visible locations only; E2 entrada label', async () => {
    expect((await get(onlyB, `/api/v1/reports/kardex?productVariantId=${variantX}&locationId=${locA}`)).statusCode).toBe(403);
    expect((await get(onlyB, `/api/v1/reports/kardex/export?format=xlsx&productVariantId=${variantX}&locationId=${locA}`)).statusCode).toBe(403);
    expect((await get(none, `/api/v1/reports/kardex?productVariantId=${variantX}&locationId=${locA}`)).statusCode).toBe(403);

    const res = ok(await get(onlyB, `/api/v1/reports/kardex?productVariantId=${variantX}&locationId=${locB}`), 'onlyB kardex');
    const kardex = json<{ rows: Array<{ movementType: string; label?: string }>; stockByLocation: Array<{ locationId: string }> }>(res);
    expect(kardex.stockByLocation.map((row) => row.locationId)).toEqual([locB]);
    expect(kardex.rows.find((row) => row.movementType === 'TRANSFER_IN')?.label).toBe('Transferencia (entrada)');
    expectNoLeak(res.body, [transferCode, locA], 'onlyB kardex');

    const xlsx = ok(await get(onlyB, `/api/v1/reports/kardex/export?format=xlsx&productVariantId=${variantX}&locationId=${locB}`), 'onlyB kardex xlsx');
    expect((await xlsxText(xlsx.rawPayload)).includes(transferCode.toLowerCase()), 'no transfer code in the export').toBe(false);

    const adminKardex = json<{ stockByLocation: Array<{ locationId: string }> }>(ok(await get(admin, `/api/v1/reports/kardex?productVariantId=${variantX}&locationId=${locB}`), 'admin kardex'));
    expect(adminKardex.stockByLocation.map((row) => row.locationId).sort()).toEqual([locA, locB].sort());
  });

  it('surface 5 — inventory-summary: totals of visible locations only; warehouse intersected; zero assignments → zeros; hidden location 403', async () => {
    const totals = async (s: Session, extra = '') => json<{ totals: { availableQuantity: number; outOfStockCount: number } }>(ok(await get(s, `/api/v1/reports/inventory-summary?groupBy=warehouse${extra}`), 'summary')).totals;
    const atA = await availableAt(locA);
    expect((await totals(onlyA)).availableQuantity).toBe(atA);
    expect((await totals(onlyA, `&warehouseId=${warehouseId}`)).availableQuantity, 'warehouse filter intersected with the scope').toBe(atA);
    expect((await totals(none)).availableQuantity).toBe(0);
    expect((await totals(none)).outOfStockCount).toBe(0);
    expect((await totals(onlyA, `&warehouseId=${randomUUID()}`)).availableQuantity, 'unknown warehouse: 200 with zeros').toBe(0);
    expect((await get(onlyA, `/api/v1/reports/inventory-summary?groupBy=warehouse&locationId=${locB}`)).statusCode).toBe(403);
    expect((await totals(admin)).availableQuantity).toBe(atA + (await availableAt(locB)));
  });

  it('surfaces 8 and 10 — product catalog and its export: visible stock only; without inventory.view every quantity is 0 (D-U3B-1)', async () => {
    const row = async (s: Session, extra = '') =>
      json<{ data: Array<{ variantId: string; availableQuantity: number }>; meta: { total: number } }>(ok(await get(s, `/api/v1/reports/product-catalog?q=${skuX}${extra}`), 'catalog'));
    expect((await row(onlyA)).data.find((r) => r.variantId === variantX)?.availableQuantity).toBe(await availableAt(locA));
    expect((await row(none)).data.find((r) => r.variantId === variantX)?.availableQuantity, 'zero assignments keep the product with 0').toBe(0);

    const asCatalog = await row(catalogOnly);
    expect(asCatalog.data.find((r) => r.variantId === variantX)?.availableQuantity).toBe(0);
    expect(asCatalog.meta.total, 'the product itself stays listed').toBe(1);
    expect((await row(catalogOnly, '&stock=with')).meta.total, 'stock=with sees no hidden stock').toBe(0);
    expect((await row(catalogOnly, '&stock=without')).meta.total).toBe(1);
    expect((await get(catalogOnly, `/api/v1/reports/product-catalog?locationId=${locA}`)).statusCode).toBe(403);
    expect((await get(onlyA, `/api/v1/reports/product-catalog?locationId=${locB}`)).statusCode).toBe(403);

    const exported = ok(await get(catalogOnly, `/api/v1/reports/product-catalog/export?format=xlsx&q=${skuX}`), 'catalog export');
    const text = await xlsxText(exported.rawPayload);
    expect(text.includes(skuX.toLowerCase())).toBe(true);
    expect(text.includes(String(await availableAt(locA))), 'no hidden quantity in the export').toBe(false);
  });

  it('surface 11 — transfers-summary: visible transfers only; hidden destinations collapse into one bucket; totals = Σ buckets', async () => {
    type Summary = { totals: { openTransferCount: number; inTransitQuantity: number }; buckets: Array<{ key: string; destinationName?: string; openTransferCount?: number; inTransitQuantity: number }> };
    const summary = async (s: Session, groupBy: string) => json<Summary>(ok(await get(s, `/api/v1/reports/transfers-summary?groupBy=${groupBy}`), `summary ${groupBy}`));

    const asA = await summary(onlyA, 'destination');
    expect(asA.totals.openTransferCount).toBe(1);
    expect(asA.buckets).toHaveLength(1);
    expect(asA.buckets[0]).toMatchObject({ key: 'hidden', destinationName: 'Destino no visible', openTransferCount: 1, inTransitQuantity: 6 });
    expectNoLeak(JSON.stringify(asA), [locB], 'onlyA destination buckets');

    const asB = await summary(onlyB, 'destination');
    expect(asB.buckets[0]).toMatchObject({ key: locB, openTransferCount: 1, inTransitQuantity: 6 });
    expect(asB.totals.inTransitQuantity).toBe(asB.buckets.reduce((sum, b) => sum + b.inTransitQuantity, 0));

    const asNone = await summary(none, 'status');
    expect(asNone.buckets).toEqual([]);
    expect(asNone.totals).toEqual({ openTransferCount: 0, inTransitQuantity: 0 });
    const asC = await summary(none, 'variant');
    expect(asC.buckets).toEqual([]);
    expect((await summary(onlyA, 'variant')).buckets.find((b) => b.key === variantX)?.inTransitQuantity).toBe(6);
    expect((await get(onlyA, `/api/v1/reports/transfers-summary?groupBy=destination`)).body.includes(locC)).toBe(false);
  });
});
