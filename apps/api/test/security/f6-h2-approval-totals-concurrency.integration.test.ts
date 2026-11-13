import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import * as schema from '../../src/database/schema';
import { appPlatformIntegrationTestsEnabled, getMigratorDb } from '../database/helpers';
import { makeClient, setIntegrationEnv, type Session } from '../sales/sales-harness';
import { withDb } from './iso-helpers';
import { createPendingOrder, readApproval, readOrder, requestApproval, seedApprovalTenant, totalsMatchLines, type ApprovalTenant } from './f6-approval-fixtures';

/**
 * FASE 19 — F6 / H2: consistency of an order's totals and lock order when a price-approval RESOLUTION WITH A PRICE EDIT runs
 * concurrently with other writers of the same order.
 *
 * Finding (reproduced before the fix): `PriceApprovalsService.resolve` locked the approval row first, then (edit path) updated the line,
 * re-read every line of the order and wrote subtotal / discount_total / total WITHOUT locking the `orders` row — a lost update of the
 * totals between concurrent edits, and a deadlock against `confirm`, which takes `orders` first. Protocol now under test, one canonical
 * order for every writer: orders -> price_approvals -> order_items -> inventory_balances (`resolve` locks the order, then the approval).
 *
 * Determinism (no sleeps as a correctness assumption): a migrator transaction (the "gate") holds `SELECT ... FOR UPDATE` on the order row.
 * Every contender runs the REAL HTTP endpoint; each one is started only after `pg_locks` shows the previous one provably blocked
 * behind the gate (first waiter: an ungranted `transactionid` lock on the gate's xid; the next waiter: an ungranted `tuple` lock on
 * `orders`). Only then is the gate released, so the interleaving — who computed with which snapshot, who queued first — is fixed by the
 * test, not by timing. The gate is released in `afterEach` if a test fails midway.
 *
 * The assertions state the SECURE behaviour (totals equal the sums of the lines; no 5xx; coherent final state). If one fails, that
 * failure is the evidence for H2 — the observed statuses, the stored versus recomputed totals and the deadlock counter are printed.
 */
describe.skipIf(!appPlatformIntegrationTestsEnabled)('F6 H2 — approval price edits vs. other writers of the same order (integration, FASE 19)', () => {
  let app: NestFastifyApplication;
  let c: ReturnType<typeof makeClient>;
  let f: ApprovalTenant;
  let monitor: ReturnType<typeof getMigratorDb>['client'];
  const report: Record<string, unknown> = {};
  const openGates = new Set<{ release(): Promise<void> }>();

  const approveWithPrice = (s: Session, id: string, price: number) =>
    c.inject({ method: 'POST', url: `/api/v1/price-approvals/${id}/approve`, headers: c.writeHeaders(s), payload: { price } });
  const confirm = (s: Session, orderId: string, amount: number) =>
    c.inject({ method: 'POST', url: `/api/v1/orders/${orderId}/confirm`, headers: c.writeHeaders(s), payload: { payments: [{ paymentMethod: 'cash', amount }] } });

  // ---- the gate -----------------------------------------------------------------------------------------------------------------------
  async function holdOrderRow(orderId: string): Promise<{ xid: string; release(): Promise<void> }> {
    const { client } = getMigratorDb();
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    let ready!: (xid: string) => void;
    let failed!: (error: unknown) => void;
    const started = new Promise<string>((resolve, reject) => {
      ready = resolve;
      failed = reject;
    });
    const finished = client
      .begin(async (tx) => {
        await tx`select id from orders where id = ${orderId}::uuid for update`;
        const [row] = await tx`select pg_current_xact_id()::xid::text as xid`;
        ready(String(row?.['xid']));
        await gate;
      })
      .then(() => undefined)
      .catch((error: unknown) => {
        failed(error);
        throw error;
      });
    finished.catch(() => undefined);
    const xid = await started;
    const handle = {
      xid,
      release: async () => {
        openGates.delete(handle);
        open();
        try {
          await finished;
        } finally {
          await client.end();
        }
      },
    };
    openGates.add(handle);
    return handle;
  }

  /** Waits (bounded) until at least `txWaiters` backends wait on the gate's transaction and `tupleWaiters` more queue on the order row. */
  async function waitUntilBlocked(xid: string, txWaiters: number, tupleWaiters: number, timeoutMs = 20_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const [row] = await monitor`
        select
          count(*) filter (where locktype = 'transactionid' and transactionid::text = ${xid}) as tx_waiters,
          count(*) filter (where locktype = 'tuple' and relation = 'public.orders'::regclass) as tuple_waiters
        from pg_locks where not granted`;
      if (Number(row?.['tx_waiters']) >= txWaiters && Number(row?.['tuple_waiters']) >= tupleWaiters) return;
      if (Date.now() > deadline) throw new Error(`the expected requests did not block behind the gate within ${timeoutMs} ms (tx waiters ${String(row?.['tx_waiters'])}, tuple waiters ${String(row?.['tuple_waiters'])})`);
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }

  async function deadlockCount(): Promise<number> {
    const [row] = await monitor`select deadlocks from pg_stat_database where datname = current_database()`;
    return Number(row?.['deadlocks'] ?? 0);
  }

  const track = (call: Promise<LightMyRequestResponse>) => {
    const state = { settled: false };
    const promise = call.then((res) => {
      state.settled = true;
      return res;
    });
    return { state, promise };
  };

  beforeAll(async () => {
    setIntegrationEnv();
    const { buildApp } = await import('../../src/main');
    app = await buildApp();
    await app.init();
    c = makeClient(app);
    monitor = getMigratorDb().client;
    f = await seedApprovalTenant(c, 'H2', { locations: 1, variants: 2 });
  }, 300_000);

  afterEach(async () => {
    for (const gate of [...openGates]) await gate.release().catch(() => undefined);
  });

  afterAll(async () => {
    console.info('F6 H2 observed (no secrets):', JSON.stringify(report, null, 2));
    await monitor?.end();
    if (app) await app.close();
  });

  async function twoLineOrder() {
    const [v1, v2] = f.variantIds as [string, string];
    const location = f.locationIds[0]!;
    const order = await createPendingOrder(c, f, f.admin, location, [
      { variantId: v1, unitPrice: 70 },
      { variantId: v2, unitPrice: 72 },
    ]);
    const a1 = await requestApproval(c, f.admin, order.itemIdByVariant.get(v1)!);
    const a2 = await requestApproval(c, f.admin, order.itemIdByVariant.get(v2)!);
    return { orderId: order.orderId, a1, a2, line1: order.itemIdByVariant.get(v1)!, line2: order.itemIdByVariant.get(v2)! };
  }

  // ---- CONTROLS --------------------------------------------------------------------------------------------------------------------------
  it('CONTROL — sequential approvals with price edits on both lines leave the order totals equal to the sums of its lines', async () => {
    const o = await twoLineOrder();
    const before = await readOrder(o.orderId);
    expect(totalsMatchLines(before).ok, 'fixture: totals consistent before any approval').toBe(true);

    expect((await approveWithPrice(f.admin, o.a1, 75)).statusCode).toBe(200);
    expect((await approveWithPrice(f.admin, o.a2, 78)).statusCode).toBe(200);

    const after = await readOrder(o.orderId);
    expect(after.lines.map((l) => l.unitPrice).sort()).toEqual([75, 78]);
    const check = totalsMatchLines(after);
    expect(check.ok, JSON.stringify(check)).toBe(true);
    expect(after.total).toBe(153);
    expect((await readApproval(o.a1)).status).toBe('approved');
    expect((await readApproval(o.a2)).status).toBe('approved');
  });

  // ---- CASE A ----------------------------------------------------------------------------------------------------------------------------
  it('H2-A — two concurrent approvals editing DIFFERENT lines of one order: totals equal the sums of the lines and no edit is lost', async () => {
    const o = await twoLineOrder();
    const gate = await holdOrderRow(o.orderId);

    const first = track(approveWithPrice(f.admin, o.a1, 75));
    await waitUntilBlocked(gate.xid, 1, 0); // the first approval has done its work up to rewriting the order totals
    const second = track(approveWithPrice(f.admin, o.a2, 78));
    await waitUntilBlocked(gate.xid, 1, 1); // the second queues behind the first
    expect(first.state.settled || second.state.settled, 'both are waiting on the order row').toBe(false);

    await gate.release();
    const [r1, r2] = await Promise.all([first.promise, second.promise]);

    const state = await readOrder(o.orderId);
    const check = totalsMatchLines(state);
    report['H2-A'] = {
      statuses: [r1.statusCode, r2.statusCode],
      approvalStatuses: [(await readApproval(o.a1)).status, (await readApproval(o.a2)).status],
      linePrices: state.lines.map((l) => l.unitPrice).sort(),
      storedTotals: check.stored,
      totalsRecomputedFromLines: check.fromLines,
      totalsConsistent: check.ok,
    };
    expect([r1.statusCode, r2.statusCode], 'neither approval may fail').toEqual([200, 200]);
    expect((await readApproval(o.a1)).status).toBe('approved');
    expect((await readApproval(o.a2)).status).toBe('approved');
    expect(state.lines.map((l) => l.unitPrice).sort(), 'both price edits were kept').toEqual([75, 78]);
    expect(check.ok, `order totals diverge from its lines: ${JSON.stringify(check)}`).toBe(true);
  });

  // ---- CASE B ----------------------------------------------------------------------------------------------------------------------------
  async function oneLineOrder() {
    const order = await createPendingOrder(c, f, f.admin, f.locationIds[0]!, [{ variantId: f.variantIds[0]!, unitPrice: 70 }]);
    const lineId = order.itemIdByVariant.get(f.variantIds[0]!)!;
    return { orderId: order.orderId, approvalId: await requestApproval(c, f.admin, lineId) };
  }

  /** Final-state invariants that must hold whatever the interleaving was. */
  async function expectCoherent(orderId: string, approvalId: string): Promise<{ order: Awaited<ReturnType<typeof readOrder>>; approval: Awaited<ReturnType<typeof readApproval>> }> {
    const order = await readOrder(orderId);
    const approval = await readApproval(approvalId);
    const check = totalsMatchLines(order);
    expect(check.ok, `order totals diverge from its lines: ${JSON.stringify(check)}`).toBe(true);
    if (order.status === 'confirmed') {
      expect(approval.status, 'a confirmed order needs its exceptional line approved').toBe('approved');
      expect(approval.requestedPrice, 'the approval matches the price the order was confirmed at').toBe(order.lines[0]!.unitPrice);
      expect(order.paymentsTotal, 'payments equal the stored order total').toBeCloseTo(order.total, 2);
    } else {
      expect(order.status).toBe('pending');
      expect(order.paymentsTotal, 'a pending order has no payments').toBe(0);
    }
    return { order, approval };
  }

  it('H2-B (confirm queued first) — approval with price edit vs. confirmation: no 5xx, no deadlock, a coherent final state', async () => {
    const o = await oneLineOrder();
    const deadlocksBefore = await deadlockCount();
    const gate = await holdOrderRow(o.orderId);

    // confirm arrives first: its first statement is the lock of the order row; payments = the total after the edit (75)
    const confirming = track(confirm(f.admin, o.orderId, 75));
    await waitUntilBlocked(gate.xid, 1, 0);
    // the approval then does everything up to rewriting the order totals, holding the approval row lock
    const approving = track(approveWithPrice(f.admin, o.approvalId, 75));
    await waitUntilBlocked(gate.xid, 1, 1);
    expect(confirming.state.settled || approving.state.settled).toBe(false);

    await gate.release();
    const [rc, ra] = await Promise.all([confirming.promise, approving.promise]);

    // attribute any failure: the deadlock counter is read from the database, not guessed from the HTTP status
    let deadlocksAfter = await deadlockCount();
    if ((rc.statusCode >= 500 || ra.statusCode >= 500) && deadlocksAfter === deadlocksBefore) {
      for (let i = 0; i < 20 && deadlocksAfter === deadlocksBefore; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 250)); // statistics are flushed asynchronously; this only waits for the counter, it is not a concurrency assumption
        deadlocksAfter = await deadlockCount();
      }
    }
    const { order, approval } = await expectCoherent(o.orderId, o.approvalId);
    report['H2-B confirm-first'] = {
      confirmStatus: rc.statusCode,
      approveStatus: ra.statusCode,
      deadlocksDetectedByPostgres: deadlocksAfter - deadlocksBefore,
      finalOrderStatus: order.status,
      finalApprovalStatus: approval.status,
      finalTotals: { stored: order.total, paymentsTotal: order.paymentsTotal },
    };
    expect(rc.statusCode, `confirm answered ${rc.statusCode} (deadlocks seen by PostgreSQL: ${deadlocksAfter - deadlocksBefore})`).toBeLessThan(500);
    expect(ra.statusCode, `approve answered ${ra.statusCode} (deadlocks seen by PostgreSQL: ${deadlocksAfter - deadlocksBefore})`).toBeLessThan(500);
    expect(deadlocksAfter - deadlocksBefore, 'PostgreSQL detected no deadlock').toBe(0);
    // With one canonical lock order the outcome is determined, not just "not a 500": the confirmation (first in the order-row queue)
    // finds the request still pending and is refused; the approval then runs to completion.
    expect({ confirm: rc.statusCode, approve: ra.statusCode }).toEqual({ confirm: 409, approve: 200 });
    expect(order.status).toBe('pending');
    expect(approval.status).toBe('approved');
    expect(order.lines[0]!.unitPrice).toBe(75);
    expect(order.total).toBe(75);
  });

  // ---- the approval waiting for the order does not hold the approval row ----------------------------------------------------------------
  it('H2-C — an approval waiting for the order lock holds NEITHER the approval row NOR the order line yet (the order is its first lock)', async () => {
    const o = await oneLineOrder();
    const gate = await holdOrderRow(o.orderId);

    const approving = track(approveWithPrice(f.admin, o.approvalId, 75));
    await waitUntilBlocked(gate.xid, 1, 0); // provably waiting behind the gate
    expect(approving.state.settled).toBe(false);

    // NOWAIT fails immediately with 55P03 if another transaction holds the row: it must succeed, i.e. nothing is locked yet
    const probe = async (query: () => Promise<unknown>): Promise<string> => {
      try {
        await query();
        return 'free';
      } catch (error) {
        return `locked (${String((error as { code?: string }).code)})`;
      }
    };
    const approvalRow = await probe(() => monitor.begin(async (tx) => tx`select id from price_approvals where id = ${o.approvalId}::uuid for update nowait`));
    const lineRows = await probe(() => monitor.begin(async (tx) => tx`select id from order_items where order_id = ${o.orderId}::uuid for update nowait`));
    report['H2-C'] = { approvalRowWhileWaiting: approvalRow, orderLinesWhileWaiting: lineRows };
    expect(approvalRow, 'the approval row is not locked while the approval waits for the order').toBe('free');
    expect(lineRows, 'the order lines are not locked while the approval waits for the order').toBe('free');

    await gate.release();
    const res = await approving.promise;
    expect(res.statusCode, res.body.slice(0, 200)).toBe(200);
    const check = totalsMatchLines(await readOrder(o.orderId));
    expect(check.ok, JSON.stringify(check)).toBe(true);
  });

  // ---- CAS / single resolution / single event -------------------------------------------------------------------------------------------
  async function resolutionRecords(tenantId: string, approvalId: string) {
    return withDb(async (db) => {
      const events = await db.select().from(schema.eventOutbox).where(eq(schema.eventOutbox.aggregateId, approvalId));
      const audits = await db
        .select()
        .from(schema.auditLog)
        .where(and(eq(schema.auditLog.tenantId, tenantId), eq(schema.auditLog.entityType, 'price_approval'), eq(schema.auditLog.entityId, approvalId)));
      return {
        approvedEvents: events.filter((e) => e.eventType === 'sales.price_approval.approved').length,
        rejectedEvents: events.filter((e) => e.eventType === 'sales.price_approval.rejected').length,
        approvedAudits: audits.filter((a) => a.actionCode === 'price_approval.approved').length,
        rejectedAudits: audits.filter((a) => a.actionCode === 'price_approval.rejected').length,
      };
    });
  }

  it('H2-D — two concurrent approvals of the SAME request resolve it exactly once: one audit row, one event, the second answer is the idempotent one', async () => {
    const o = await oneLineOrder();
    const gate = await holdOrderRow(o.orderId);
    const first = track(approveWithPrice(f.admin, o.approvalId, 75));
    await waitUntilBlocked(gate.xid, 1, 0);
    const second = track(approveWithPrice(f.admin, o.approvalId, 75));
    await waitUntilBlocked(gate.xid, 1, 1);
    await gate.release();
    const [r1, r2] = await Promise.all([first.promise, second.promise]);

    const records = await resolutionRecords(f.tenantId, o.approvalId);
    report['H2-D'] = { statuses: [r1.statusCode, r2.statusCode], records };
    expect([r1.statusCode, r2.statusCode]).toEqual([200, 200]);
    expect((await readApproval(o.approvalId)).status).toBe('approved');
    expect(records).toEqual({ approvedEvents: 1, rejectedEvents: 0, approvedAudits: 1, rejectedAudits: 0 });
    expect(totalsMatchLines(await readOrder(o.orderId)).ok).toBe(true);
  });

  it('H2-D — approve and reject of the same request racing: exactly one wins (the one queued first), the other is a 409, one event and one audit row of the winner only', async () => {
    const o = await oneLineOrder();
    const gate = await holdOrderRow(o.orderId);
    const approving = track(approveWithPrice(f.admin, o.approvalId, 75));
    await waitUntilBlocked(gate.xid, 1, 0);
    const rejecting = track(c.inject({ method: 'POST', url: `/api/v1/price-approvals/${o.approvalId}/reject`, headers: c.writeHeaders(f.admin) }));
    await waitUntilBlocked(gate.xid, 1, 1);
    await gate.release();
    const [ra, rr] = await Promise.all([approving.promise, rejecting.promise]);

    const records = await resolutionRecords(f.tenantId, o.approvalId);
    report['H2-D approve-vs-reject'] = { approve: ra.statusCode, reject: rr.statusCode, records };
    expect({ approve: ra.statusCode, reject: rr.statusCode }).toEqual({ approve: 200, reject: 409 });
    expect((await readApproval(o.approvalId)).status).toBe('approved');
    expect(records).toEqual({ approvedEvents: 1, rejectedEvents: 0, approvedAudits: 1, rejectedAudits: 0 });
    const order = await readOrder(o.orderId);
    expect(order.lines[0]!.unitPrice, 'the loser did not undo the winner’s edit').toBe(75);
    expect(totalsMatchLines(order).ok).toBe(true);
  });

  it('H2-B CONTROL (approve queued first) — the approval wins the order lock, the confirmation then sees the edited price: both 200, confirmed, coherent', async () => {
    const o = await oneLineOrder();
    const gate = await holdOrderRow(o.orderId);

    const approving = track(approveWithPrice(f.admin, o.approvalId, 75));
    await waitUntilBlocked(gate.xid, 1, 0);
    const confirming = track(confirm(f.admin, o.orderId, 75));
    await waitUntilBlocked(gate.xid, 1, 1);
    await gate.release();
    const [ra, rc] = await Promise.all([approving.promise, confirming.promise]);

    const { order } = await expectCoherent(o.orderId, o.approvalId);
    report['H2-B approve-first'] = { approveStatus: ra.statusCode, confirmStatus: rc.statusCode, finalOrderStatus: order.status };
    expect(ra.statusCode, ra.body.slice(0, 200)).toBe(200);
    expect(rc.statusCode, rc.body.slice(0, 200)).toBe(200);
    expect(order.status).toBe('confirmed');
    expect(order.total).toBe(75);
  });

  it('H2-B CONTROL (sequential) — approve with edit, then confirm at the edited total: confirmed with consistent totals', async () => {
    const o = await oneLineOrder();
    expect((await approveWithPrice(f.admin, o.approvalId, 75)).statusCode).toBe(200);
    const confirmed = await confirm(f.admin, o.orderId, 75);
    expect(confirmed.statusCode, confirmed.body.slice(0, 200)).toBe(200);
    const { order } = await expectCoherent(o.orderId, o.approvalId);
    expect(order.status).toBe('confirmed');
  });
});
