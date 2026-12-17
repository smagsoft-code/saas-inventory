import { randomUUID } from 'node:crypto';
import { DEFAULT_ROLE_TEMPLATES, generateId } from '@saas-inventory/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../src/database/schema';
import { appPlatformIntegrationTestsEnabled } from '../database/helpers';
import { makeClient, setIntegrationEnv, type Session } from '../sales/sales-harness';
import { expectNoLeak, uniq, withDb } from './iso-helpers';

/**
 * FASE 19 closure — ADR-0044 decisions of 2026-12-16 on the transfer service, against a real PostgreSQL through the real HTTP
 * stack (`buildApp`, real guards). The application connects as `app_tenant` (`setIntegrationEnv`), which `pg-verify` asserts has
 * no BYPASSRLS, and every request runs inside `withTenantTransaction`, so the tenant RLS policies are in force.
 *
 *  - P-C / option A (`receive` idempotency): replay only after DESTINATION access; a matching replay is rebuilt with the caller's
 *    current scope (never a stored body); the same key reused by another actor or for another transfer is a 409; a legacy row
 *    (stored before option A) is never replayed; two concurrent requests with one key produce ONE receipt.
 *  - P-B / design rule: an actor who cannot operate on the relevant end gets 404 — before any 409 that would reveal the state.
 *  - P-D: `approve` and `cancel` require operating access to the SOURCE location.
 *  - V-B / P-A: list, detail and export mask the end the reader cannot see; neither end → 404 / absent; a filter on a hidden
 *    location → 403.
 */
describe.skipIf(!appPlatformIntegrationTestsEnabled)('transfers — location authorization, idempotency and masking (integration, FASE 19 / ADR-0044)', () => {
  let app: NestFastifyApplication;
  let c: ReturnType<typeof makeClient>;
  const stamp = () => uniq().replace(/[^a-z0-9]/gi, '');
  const NOTES = `NOTA-ORIGEN-${stamp()}`.toUpperCase();

  let admin: Session;
  let locSrc: string;
  let locDst: string;
  let locOther: string;
  let variantId: string;
  /** Operates on the source only. */
  let srcUser: Session;
  /** Operates on the destination only. */
  let dstUser: Session;
  /** A second destination operator (same role and scope as `dstUser`). */
  let dstUser2: Session;
  /** Has every transfer permission but neither end assigned. */
  let outsider: Session;

  const json = <T>(res: LightMyRequestResponse): T => JSON.parse(res.body) as T;
  const post = (s: Session, url: string, payload?: unknown, extra: Record<string, string> = {}) =>
    c.inject({ method: 'POST', url, headers: c.writeHeaders(s, extra), ...(payload !== undefined ? { payload } : {}) });
  const get = (s: Session, url: string) => c.inject({ method: 'GET', url, headers: c.readHeaders(s) });

  interface TransferBody {
    id: string;
    code: string | null;
    status: string;
    sourceLocationId: string | null;
    destinationLocationId: string | null;
    requestedBy: string | null;
    notes?: string;
    items: Array<{ id: string; quantityReceived: number }>;
  }

  async function newTransfer(stage: 'draft' | 'approved' | 'preparing' | 'dispatched'): Promise<TransferBody> {
    const created = await post(admin, '/api/v1/inventory/transfers', { sourceLocationId: locSrc, destinationLocationId: locDst, notes: NOTES, items: [{ productVariantId: variantId, quantityRequested: 4 }] });
    expect(created.statusCode, created.body).toBe(201);
    const id = json<TransferBody>(created).id;
    const steps = { draft: [], approved: ['approve'], preparing: ['approve', 'prepare'], dispatched: ['approve', 'prepare', 'dispatch'] }[stage];
    for (const step of steps) {
      const res = await post(admin, `/api/v1/inventory/transfers/${id}/${step}`, step === 'dispatch' ? {} : undefined);
      expect(res.statusCode, `${step}: ${res.body}`).toBe(200);
    }
    return json<TransferBody>(await get(admin, `/api/v1/inventory/transfers/${id}`));
  }

  async function transferRow(id: string) {
    return withDb(async (db) => (await db.select().from(schema.inventoryTransfers).where(eq(schema.inventoryTransfers.id, id)))[0]);
  }

  async function receiptCount(id: string): Promise<number> {
    return withDb(async (db) => (await db.select().from(schema.inventoryTransferReceipts).where(eq(schema.inventoryTransferReceipts.transferId, id))).length);
  }

  beforeAll(async () => {
    setIntegrationEnv();
    const { buildImportTestApp } = await import('../import/import-test-app');
    app = await buildImportTestApp();
    await app.init();
    c = makeClient(app);

    admin = await c.registerTenant(`Transfers Auth ${stamp()}`, `trf-auth-${stamp()}@example.com`);
    const wh = await c.createWarehouse(admin, `TAW-${stamp()}`.slice(0, 20));
    locSrc = await c.createLocation(admin, wh, `TAS-${stamp()}`.slice(0, 20));
    locDst = await c.createLocation(admin, wh, `TAD-${stamp()}`.slice(0, 20));
    locOther = await c.createLocation(admin, wh, `TAO-${stamp()}`.slice(0, 20));
    ({ variantId } = await c.createProductVariant(admin, { sku: `TAV-${stamp()}`.toUpperCase().slice(0, 30), maxPrice: 120, basePrice: 100, minPrice: 80 }));
    await c.receiveStock(admin, variantId, locSrc, 500);

    // One custom role holding every transfer permission, so the only difference between the users below is their locations.
    const transferCodes = ['inventory.view', 'inventory.transfers.request', 'inventory.transfers.approve', 'inventory.transfers.dispatch', 'inventory.transfers.receive'];
    for (const code of transferCodes) {
      expect(Object.values(DEFAULT_ROLE_TEMPLATES).some((t) => t.permissionCodes.includes(code)), `fixture: ${code} is a real permission`).toBe(true);
    }
    await c.createRole(admin, 'Operador transferencias', transferCodes);
    const user = async (label: string, locations: string[]) => {
      const s = await c.createAndLoginAs(admin, `${stamp()}-${label}@example.com`, 'Operador transferencias');
      await c.setUserLocations(admin, s.user.id, locations);
      return s;
    };
    srcUser = await user('src', [locSrc]);
    dstUser = await user('dst', [locDst]);
    dstUser2 = await user('dst2', [locDst]);
    outsider = await user('out', [locOther]);
  }, 300_000);

  afterAll(async () => {
    if (app) await app.close();
  });

  describe('receive idempotency (P-C, ADR-0044 option A)', () => {
    it('(i) replay with a DENIED destination: the stored response is not returned — 404, no receipt, nothing revealed', async () => {
      const t = await newTransfer('dispatched');
      const key = randomUUID();
      const payload = { items: [{ transferItemId: t.items[0]!.id, quantityReceived: 1 }] };
      const first = await post(dstUser, `/api/v1/inventory/transfers/${t.id}/receive`, payload, { 'idempotency-key': key });
      expect(first.statusCode, first.body).toBe(200);

      for (const [label, who] of [['source-only', srcUser], ['neither end', outsider]] as Array<[string, Session]>) {
        const replay = await post(who, `/api/v1/inventory/transfers/${t.id}/receive`, payload, { 'idempotency-key': key });
        expect(replay.statusCode, `${label}: ${replay.body}`).toBe(404);
        expectNoLeak(replay.body, [t.id.slice(0, 8), locSrc, locDst, String(t.code), 'partially_received'], `${label} replay`);
      }
      expect(await receiptCount(t.id), 'only the original receipt exists').toBe(1);
    });

    it('(ii) positive control: the same actor replays and gets a response REBUILT with its current scope, no second receipt', async () => {
      const t = await newTransfer('dispatched');
      const key = randomUUID();
      const payload = { items: [{ transferItemId: t.items[0]!.id, quantityReceived: 2 }] };
      const first = await post(dstUser, `/api/v1/inventory/transfers/${t.id}/receive`, payload, { 'idempotency-key': key });
      expect(first.statusCode, first.body).toBe(200);
      const replay = await post(dstUser, `/api/v1/inventory/transfers/${t.id}/receive`, payload, { 'idempotency-key': key });
      expect(replay.statusCode, replay.body).toBe(200);
      const body = json<TransferBody>(replay);
      expect(body).toMatchObject({ id: t.id, status: 'partially_received', sourceLocationId: null, code: null, requestedBy: null, destinationLocationId: locDst });
      expect(body.notes, 'source-side notes are masked for a destination-only reader').toBeUndefined();
      expect(body.items[0]!.quantityReceived).toBe(2);
      expect(json<TransferBody>(first)).toEqual(body);
      expect(await receiptCount(t.id), 'the replay wrote no receipt').toBe(1);
    });

    it('the same key and body sent by ANOTHER authorized actor is a 409, never the first actor\'s result', async () => {
      const t = await newTransfer('dispatched');
      const key = randomUUID();
      const payload = { items: [{ transferItemId: t.items[0]!.id, quantityReceived: 1 }] };
      expect((await post(dstUser, `/api/v1/inventory/transfers/${t.id}/receive`, payload, { 'idempotency-key': key })).statusCode).toBe(200);
      const other = await post(dstUser2, `/api/v1/inventory/transfers/${t.id}/receive`, payload, { 'idempotency-key': key });
      expect(other.statusCode, other.body).toBe(409);
      expect(await receiptCount(t.id)).toBe(1);
    });

    it('the same key and body sent for ANOTHER transfer is a 409 (the transfer id is part of the hash)', async () => {
      const t1 = await newTransfer('dispatched');
      const t2 = await newTransfer('dispatched');
      const key = randomUUID();
      expect((await post(dstUser, `/api/v1/inventory/transfers/${t1.id}/receive`, { items: [{ transferItemId: t1.items[0]!.id, quantityReceived: 1 }] }, { 'idempotency-key': key })).statusCode).toBe(200);
      const res = await post(dstUser, `/api/v1/inventory/transfers/${t2.id}/receive`, { items: [{ transferItemId: t1.items[0]!.id, quantityReceived: 1 }] }, { 'idempotency-key': key });
      expect(res.statusCode, res.body).toBe(409);
      expect(await receiptCount(t2.id)).toBe(0);
    });

    it('a LEGACY row (full stored body, body-only hash, not yet expired) is never replayed: 409, and its stored body is not returned', async () => {
      const t = await newTransfer('dispatched');
      const key = randomUUID();
      const tenantId = admin.user.tenantId;
      const LEGACY_MARKER = `LEGACY-${stamp()}`;
      await withDb(async (db) =>
        db.insert(schema.idempotencyKeys).values({
          id: generateId(),
          tenantId,
          scope: 'transfer.receive',
          idempotencyKey: key,
          requestHash: 'legacy-body-only-hash',
          responseStatus: 200,
          responseBody: { id: t.id, status: 'received', notes: LEGACY_MARKER, sourceLocationId: locSrc },
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        }),
      );
      const res = await post(dstUser, `/api/v1/inventory/transfers/${t.id}/receive`, { items: [{ transferItemId: t.items[0]!.id, quantityReceived: 1 }] }, { 'idempotency-key': key });
      expect(res.statusCode, res.body).toBe(409);
      expectNoLeak(res.body, [LEGACY_MARKER, locSrc], 'legacy row');
      expect(await receiptCount(t.id)).toBe(0);
    });

    it('an EXPIRED key row is cleared and the request is processed as new', async () => {
      const t = await newTransfer('dispatched');
      const key = randomUUID();
      const tenantId = admin.user.tenantId;
      await withDb(async (db) =>
        db.insert(schema.idempotencyKeys).values({
          id: generateId(),
          tenantId,
          scope: 'transfer.receive',
          idempotencyKey: key,
          requestHash: 'old',
          responseStatus: 200,
          responseBody: {},
          expiresAt: new Date(Date.now() - 60 * 1000),
        }),
      );
      const res = await post(dstUser, `/api/v1/inventory/transfers/${t.id}/receive`, { items: [{ transferItemId: t.items[0]!.id, quantityReceived: 1 }] }, { 'idempotency-key': key });
      expect(res.statusCode, res.body).toBe(200);
      expect(await receiptCount(t.id)).toBe(1);
      const rows = await withDb(async (db) =>
        db.select().from(schema.idempotencyKeys).where(and(eq(schema.idempotencyKeys.tenantId, tenantId), eq(schema.idempotencyKeys.idempotencyKey, key))),
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]!.expiresAt.getTime()).toBeGreaterThan(Date.now());
    });

    it('two CONCURRENT requests with one key produce exactly one receipt; the other gets the replay', async () => {
      const t = await newTransfer('dispatched');
      const key = randomUUID();
      const payload = { items: [{ transferItemId: t.items[0]!.id, quantityReceived: 1 }] };
      const [a, b] = await Promise.all([
        post(dstUser, `/api/v1/inventory/transfers/${t.id}/receive`, payload, { 'idempotency-key': key }),
        post(dstUser, `/api/v1/inventory/transfers/${t.id}/receive`, payload, { 'idempotency-key': key }),
      ]);
      expect([a.statusCode, b.statusCode], `${a.body} | ${b.body}`).toEqual([200, 200]);
      expect(await receiptCount(t.id), 'one receipt').toBe(1);
      expect(json<TransferBody>(a).items[0]!.quantityReceived).toBe(1);
      expect(json<TransferBody>(b).items[0]!.quantityReceived).toBe(1);
    });
  });

  describe('no 409 before authorization (P-B / ADR-0044 design rule)', () => {
    it('prepare, dispatch and receive by an actor without the relevant end answer 404 whatever the state', async () => {
      const draft = await newTransfer('draft');
      for (const [step, who] of [['prepare', dstUser], ['dispatch', dstUser], ['receive', srcUser]] as Array<[string, Session]>) {
        const res = await post(who, `/api/v1/inventory/transfers/${draft.id}/${step}`, step === 'receive' ? { items: [{ transferItemId: draft.items[0]!.id, quantityReceived: 1 }] } : step === 'dispatch' ? {} : undefined, step === 'receive' ? { 'idempotency-key': randomUUID() } : {});
        expect(res.statusCode, `${step}: ${res.body}`).toBe(404);
        expectNoLeak(res.body, ['draft', 'currently'], `${step} body`);
      }
      // positive control: the authorized actor gets the real 409 for the wrong state
      const control = await post(srcUser, `/api/v1/inventory/transfers/${draft.id}/dispatch`, {});
      expect(control.statusCode, control.body).toBe(409);
    });
  });

  describe('approve and cancel require the SOURCE location (P-D)', () => {
    it('approve: destination-only and unrelated actors get 404 and change nothing; the source operator approves', async () => {
      const t = await newTransfer('draft');
      const before = await transferRow(t.id);
      for (const who of [dstUser, outsider]) {
        const res = await post(who, `/api/v1/inventory/transfers/${t.id}/approve`);
        expect(res.statusCode, res.body).toBe(404);
      }
      expect(await transferRow(t.id)).toEqual(before);
      const ok = await post(srcUser, `/api/v1/inventory/transfers/${t.id}/approve`);
      expect(ok.statusCode, ok.body).toBe(200);
      expect((await transferRow(t.id))?.status).toBe('approved');
    });

    it('cancel in preparing: a destination-only actor gets 404 and the source reservation stays; the source operator cancels', async () => {
      const t = await newTransfer('preparing');
      const reserved = async () =>
        withDb(async (db) => {
          const [row] = await db
            .select({ reserved: schema.inventoryBalances.quantityReserved })
            .from(schema.inventoryBalances)
            .where(and(eq(schema.inventoryBalances.productVariantId, variantId), eq(schema.inventoryBalances.locationId, locSrc)));
          return Number(row?.reserved ?? 0);
        });
      const reservedBefore = await reserved();
      expect(reservedBefore).toBeGreaterThanOrEqual(4);
      const denied = await post(dstUser, `/api/v1/inventory/transfers/${t.id}/cancel`);
      expect(denied.statusCode, denied.body).toBe(404);
      expect(await reserved(), 'no reservation released by the refused cancel').toBe(reservedBefore);
      expect((await transferRow(t.id))?.status).toBe('preparing');
      const ok = await post(srcUser, `/api/v1/inventory/transfers/${t.id}/cancel`);
      expect(ok.statusCode, ok.body).toBe(200);
      expect(await reserved()).toBe(reservedBefore - 4);
    });
  });

  describe('visibility and masking (V-B / P-A)', () => {
    it('detail: full for the admin, counterpart masked for each single-end reader, 404 for a reader of neither end', async () => {
      const t = await newTransfer('dispatched');
      const full = json<TransferBody>(await get(admin, `/api/v1/inventory/transfers/${t.id}`));
      expect(full).toMatchObject({ sourceLocationId: locSrc, destinationLocationId: locDst, notes: NOTES });
      expect(full.code).toBeTruthy();

      const asSrc = json<TransferBody>(await get(srcUser, `/api/v1/inventory/transfers/${t.id}`));
      expect(asSrc).toMatchObject({ sourceLocationId: locSrc, destinationLocationId: null, code: full.code, notes: NOTES });

      const dstRes = await get(dstUser, `/api/v1/inventory/transfers/${t.id}`);
      const asDst = json<TransferBody>(dstRes);
      expect(asDst).toMatchObject({ sourceLocationId: null, destinationLocationId: locDst, code: null, requestedBy: null });
      expectNoLeak(dstRes.body, [locSrc, String(full.code), NOTES, admin.user.id], 'destination-only detail');

      const hidden = await get(outsider, `/api/v1/inventory/transfers/${t.id}`);
      expect(hidden.statusCode, hidden.body).toBe(404);
    });

    it('list and export: only transfers with a visible end, totals consistent, hidden filter refused with 403', async () => {
      const t = await newTransfer('dispatched');
      const outList = json<{ data: TransferBody[]; meta: { total: number } }>(await get(outsider, '/api/v1/inventory/transfers?pageSize=100'));
      expect(outList.data.some((row) => row.id === t.id), 'unrelated reader does not list it').toBe(false);
      expect(outList.meta.total).toBe(outList.data.length);

      const dstListRes = await get(dstUser, '/api/v1/inventory/transfers?pageSize=100');
      const dstList = json<{ data: TransferBody[]; meta: { total: number } }>(dstListRes);
      const mine = dstList.data.find((row) => row.id === t.id);
      expect(mine).toMatchObject({ sourceLocationId: null, code: null, destinationLocationId: locDst });
      expectNoLeak(dstListRes.body, [locSrc, NOTES], 'destination-only list');

      const filtered = await get(dstUser, `/api/v1/inventory/transfers?sourceLocationId=${locSrc}`);
      expect(filtered.statusCode, filtered.body).toBe(403);

      const xlsx = await get(dstUser, '/api/v1/inventory/transfers/export?format=xlsx');
      expect(xlsx.statusCode).toBe(200);
      const exportFiltered = await get(dstUser, `/api/v1/inventory/transfers/export?format=xlsx&sourceLocationId=${locSrc}`);
      expect(exportFiltered.statusCode).toBe(403);
    });
  });

  it('the application role of these requests has no BYPASSRLS (RLS is in force for every request above)', async () => {
    const rows = await withDb(async (db) => db.execute(sql`select rolbypassrls from pg_roles where rolname = 'app_tenant'`));
    const list = (Array.isArray(rows) ? rows : (rows as { rows: unknown[] }).rows) as Array<{ rolbypassrls: boolean }>;
    expect(list[0]?.rolbypassrls).toBe(false);
  });
});
