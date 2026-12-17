# ADR-0040: Seller Scope for Order-Derived Operations and Reads

## Status

Accepted (2026-10-26)

## Context

`sales.orders.view_all` (migration `0044`) made order **reads** seller-scoped: a seller without it sees only the orders they
placed (a hidden order is a `404`). The HTTP tenant-isolation sweep of 2026-10-26 showed that this rule had not been carried to the
operations and documents that hang off an order:

- order `confirm` / `cancel` (a seller got `404` reading another seller's order yet `200` confirming or cancelling it);
- `POST /price-approvals` (and its optional `newPrice`, which can rewrite the line price);
- `POST /sales-returns` and its `cancel`;
- the **reads** of price-approval requests and sales returns (lists, lookups by id, and the returns-summary aggregate), which were
  scoped by location only.

Tenant isolation held throughout; these were intra-tenant gaps. See `docs/security/tenant-isolation-http-matrix.md`.

## Decision

One rule, implemented once (`apps/api/src/sales/orders/order-seller-scope.ts`): **an operation that names an existing order, or a
document derived from one, is subject to the same seller scope as reading the order.** A seller without `sales.orders.view_all`
acts on, and reads, only what belongs to orders **they placed**; anything else answers exactly like a missing resource (`404`, or
absent from the list and its totals), and the scope is applied before any status-dependent answer so existence and state cannot be
inferred.

1. **Writes** — order confirm/cancel, price-approval request (including `newPrice`), sales-return creation and cancellation. The
   functional permission (`sales.orders.create`, `sales.orders.cancel`, `pricing.discount.request`, `sales.returns.create`) is
   **still required separately**: `view_all` widens the scope, it never grants an action. The idempotency record of a return belongs
   to its actor (the request hash includes the actor), so another user replaying a key gets a conflict, never the stored return.
2. **Reads of price-approval requests** — a requester sees the requests on their own orders. **Approvers**
   (`pricing.discount.approve`) keep the whole queue — it is their work queue — and `view_all` widens it. List, totals and
   lookup by id use the same predicate. *"Whole queue" means across SELLERS; it does not mean across LOCATIONS — see the
   amendment of 2026-11-06 at the end: the location scope (ADR-0024/0035) applies to approvers too.*
3. **Reads of sales returns** — a seller sees the returns of their own orders. The **warehouse** (`inventory.returns.manage`, the
   holders of inspect/resolve) keeps every return, bounded by the location scope (ADR-0024/0035), and `view_all` widens it. The
   `returns-summary` report carries the same predicate, so an aggregate never reveals what the list hides.
4. **Not seller-scoped, by design** — `approve` / `reject` (approvers) and `inspect` / `resolve` (warehouse) act across sellers; they
   are gated by their functional permission and by the location scope (the warehouse for the disposition location; the approvers for
   the order's location — amendment of 2026-11-06), and a seller, `view_all` alone or another tenant cannot call them.
5. **Inventory ledger references** (amendment, FASE 19, 2026-10-26) — the movement list (`GET /inventory/movements`) and the Kardex
   (`GET /reports/kardex` and its xlsx / pdf export) label order and return movements with their document number, the order uuid
   (`referenceId`) and the actor. They are `inventory.view` reads, a permission sellers hold, so they follow the same scope:
   the reference of an order movement (`SALE`, reservation, commitment) is shown to the seller who placed the order and to
   `sales.orders.view_all`; the reference of a return movement additionally to the warehouse (`inventory.returns.manage`). Anyone
   else still sees the **row and the stock arithmetic** (type, quantity, balance, cost rules unchanged) — stock is tenant-wide
   inventory truth — but with a generic label (`Venta` / `Pedido` / `Devolución`) and without number, uuid, free-text reason or actor.
   Transfers and imports are not seller documents and are unchanged. The scope is applied where the reference is resolved, so the
   export inherits it.
6. **No new permission** is introduced: the rule reuses `sales.orders.view_all`, `pricing.discount.approve` and
   `inventory.returns.manage`.

## Consequences

- A seller's approvals and returns screens show their own documents only. Approvers and the warehouse are unchanged.
- The default **Supervisor** (holds `pricing.discount.approve` and `inventory.returns.manage`, not `view_all`) keeps the approvals
  queue and every return, and can approve, reject, inspect and resolve — but can no longer **create or cancel** a return, or confirm/cancel an
  order, for a seller's order unless granted `sales.orders.view_all` (it never held `pricing.discount.request`, so it never filed
  approval requests). A tenant that wants that grants
  the permission to the role.
- Tests that created documents with one user and read or acted on them with another had to state who owns the order; the intent of
  each was kept.
- The default **Supervisor** and **Bodega** (no `view_all`) no longer see order numbers in the ledger (`Venta #…`); they still see
  every return number. A tenant that wants them to see order numbers grants `sales.orders.view_all`.
- Reference types other than `order` / `sales_return_item` (transfers, imports, manual adjustments and receipts) are untouched.

## Alternatives considered

- **New permissions** (`pricing.discount.view`, `sales.returns.view_all`): rejected — the existing permissions already express the
  three audiences (seller, approver, warehouse) and a new code needs a migration and role-template changes for no extra distinction.
- **Location scope only** (status quo): rejected — it let any seller read or act on a colleague's negotiation and returns at the
  same location.
- **Scope the approver / warehouse routes by seller too:** rejected — it would stop approvers and warehouse staff from doing their
  work.

## Amendment (FASE 19 / F6-H1, 2026-11-06, owner decision) — price approvals follow the user's assigned locations

"The approvers keep the whole queue" above is a statement about **sellers** (an approver is not limited to the orders they placed).
It is **not** a grant of access to every location. Definitive rule for reading, approving, rejecting and price-editing a price-approval
request (`GET /price-approvals[/:id]`, `POST /price-approvals/:id/approve|reject`) and for `GET /reports/approvals-summary`:

- the founding **Administrador** (system-default role, ADR-0035's exception) reaches the requests of **every location of its tenant**,
  with or without location assignments — the only global exception;
- a **Supervisor**, or any other holder of `pricing.discount.approve`, reaches only the requests whose **order's location is among
  the locations assigned to them** (ADR-0024/0035: none assigned = nothing). Holding the permission is not global access;
- a request outside that scope answers **404**, the same as a missing one, for the reads and for `approve` / `reject` alike (the scope
  is decided before any status-dependent answer, so even the idempotent re-resolution of a hidden request is a 404); the report answers
  403 when a location outside the assignments is requested, and aggregates only the assigned locations otherwise;
- a **Vendedor** files requests with `pricing.discount.request` but cannot approve or reject without `pricing.discount.approve`
  (403 at the route); the seller scope of its own reads is unchanged;
- no new permission and no change to RBAC; tenant isolation and every functional permission are unchanged.

Verified: `apps/api/test/security/f6-h1-approval-location-scope.integration.test.ts` (8/8 on the isolated F19 profile) and
`price-approvals.service.spec.ts` (41/41).

Implementation: `PriceApprovalsService.list` / `getById` / `resolve` (`apps/api/src/sales/pricing/price-approvals.service.ts`) — `resolve`
checks the location on the order row it has just locked. Earlier in the same phase the reads were already location-scoped and the
resolution was not (finding H1); a brief interim version made the queue global for every approver, which this rule replaces.


## Amendment (2026-12-16, owner decision package for the FASE 19 closure `[C]`) — order writes follow the order's location

`FINDING-APR-REQUEST-LOCATION-SCOPE` is corrected. `POST /price-approvals` (including a `newPrice` edit, `PriceApprovalsService.request`)
and `POST /orders/:id/cancel` (`OrdersService.cancel`) now require access to the **order's location**, like `confirm` and every read of
the order. An order outside the actor's assignments is the same 404 as an unknown one. It is decided after the seller scope and
before any status-dependent answer, and nothing is written. The integration test is
`order-location-scope-writes.integration.test.ts`; evidence is in the pending register.
