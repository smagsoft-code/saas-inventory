# Tenant isolation over HTTP — sweep matrix (GAP-F19-RLS-IDOR-DEPTH)

**Date:** 2026-10-26 · **Scope:** the surfaces added or changed after the QA 5S campaign · **Status of FASE 19:** *not*
complete — this sweep is one requirement of it (see "What this does NOT prove").

All cases live in `apps/api/test/security/` and run through the real `buildApp()` over HTTP against real PostgreSQL
(isolated disposable instance via `tools/pg-verify`; the development database was not used). Since D-8E.25 the testing default port is **55450** and 55432/55433 are refused by `tools/pg-verify/env-guard.ts`; the runs recorded here used 55433 before that change. Reproduce:

```bash
PG_VERIFY_TEST_FILTER="test/security" pnpm --filter @saas-inventory/pg-verify verify   # default port 55450
```

**Method (per surface):** two isolated tenants A and B with known users/roles → legitimate access for each tenant (a
**positive control**, so "nothing leaked" is never vacuous) → cross-tenant reads and writes by swapping ids, filters, bodies,
headers and cookies → anonymous and no-permission callers → read the database back to prove **no side effect** after every
refused write. Expected status codes follow each endpoint's own contract (404 for a foreign resource, 403 for a missing
permission or a refused support action, 401 anonymous, 400 malformed). Where the contract allows several, the test names the
allowed set and records it.

## Result summary

| Surface | Cases | Result |
| --- | --- | --- |
| SuperAdmin support sessions (ADR-0036) | `ISO-SUP-01…14` | **Approved.** The reads-not-audited gap characterised by `SUP-14` was then fixed (`SUP-READ-NOT-AUDITED`, below). |
| Kardex PDF under a support session — real PDF text, masking, tenant and session boundaries, fail-closed (FASE 19) | `ISO-SUP-29…31` | **Approved.** The PDF was previously verified by code reading only; now by HTTP with the PDF text extracted and a positive control. |
| Platform read routes (`/platform/tenants`, `/:id`, `/:id/admin-invitation`, `/platform/summary`) — option B: `platform.read` for `:id` and `admin-invitation` only | `ISO-SUP-23…28` | **Approved.** Characterised first (no row for any of the four), then audited by decision; fail-closed proven over HTTP. |
| Support downloads, fail-closed over HTTP, and the ledger under support (FASE 19) | `ISO-SUP-20…22` | **Failed on first run → fixed.** `FINDING-SUPPORT-LEDGER-401` (P3 functional): `ISO-SUP-22` and the Kardex part of `ISO-SUP-20` failed with 401 before the fix. Approved after. |
| `inventory-summary`, `product-catalog`, transfer cancel (FASE 19, fourth pass) | `ISO-LED-19…21` | **Approved, no defect found.** |
| Support read-through audit — one `support.tenant_read` row per GET (FASE 19) | `ISO-SUP-15…19` | **Failed on first run → fixed.** 4 of 5 failed before the interceptor (reads returned 200, zero audit rows). Approved after the fix. |
| Onboarding, invitations, revocation | `ISO-ONB-01…07` | **Approved.** |
| `sales.orders.view_all` scope | `ISO-VA-01…05` | **Failed on first run → fixed.** `FINDING-VA-WRITE-SCOPE` (P2). Approved after the fix. |
| Order payments | `ISO-PAY-01…04` | **Approved.** |
| Bulk stock load | `ISO-BULK-01…03` | **Approved.** |
| Import jobs, tracking, results, downloads | `ISO-IMP-01…06` | **Failed on first run → fixed.** `FINDING-IMP-FOREIGN-REF-500` (P3). Approved after the fix. |
| Exports (orders, customers, transfers, payments, product catalogue, Kardex) | `ISO-EXP-xx`, `ISO-EXP-07` | **Approved.** |
| Kardex and inventory movements (tenant isolation) | `ISO-KRD-01…04` | **Approved.** |
| Aggregate reports (`sales-summary`, `payments`, `movements-summary`, `transfers-summary`, `imports-summary`) and transfer notes / exports | `ISO-LED-13…18` | **Approved, no defect found** (no production change). |
| Inventory ledger — transfer / import references and typed reasons (movements, Kardex json / xlsx / pdf) | `ISO-LED-08…12` | **Approved after one fix.** `FINDING-LEDGER-IMPORT-JOB-ID` (P4): `ISO-LED-10` failed on the first run, fixed. Transfers and typed reasons: no leak, pinned. |
| Inventory ledger — seller scope of the document references (movements, Kardex, xlsx / pdf export) | `ISO-LED-01…07` | **Failed on first run → fixed.** `FINDING-LEDGER-REFERENCE-LEAK` (P3). Approved after the fix. |
| Seller scope on approvals and returns — follow-up: writes, **reads** and the approver / warehouse workflows | `ISO-APR-01…14`, `ISO-RET-01…16`, `ISO-APV-01…07`, `ISO-RTW-01…07` | **Writes:** failed on first run → fixed (4 findings). **Reads:** owner decision applied (approvals option B, returns option C) and verified. **`approve` / `reject` / `inspect` / `resolve`:** approved — no defect found. |

No **cross-tenant** read or write succeeded in any case. The findings are intra-tenant authorization gaps and a
robustness defect; both were reproduced, documented in `roadmap/pending-register.md`, then fixed with regression tests.

## Findings

| ID | Severity | Observed (before) | Fix | Evidence |
| --- | --- | --- | --- | --- |
| `FINDING-VA-WRITE-SCOPE` | P2 | A seller without `view_all` got **404** reading another seller's order but **200** cancelling it (`ISO-VA-03a`) and **200** confirming it with a payment (`ISO-VA-03b`); the idempotent "already confirmed" return also exposed the order body. | `OrdersService.confirm` / `cancel` apply `canSeeSellerOf` first → 404. Unit tests added. | `ISO-VA-03a/b/c`; unit `orders.service.spec.ts` |
| `FINDING-IMP-FOREIGN-REF-500` | P3 | `POST /imports` with another tenant's `defaultLocationId` → **500** (the composite FK blocked the write, but unhandled and after the file was stored). | UUID check (400) and ownership check (404) before storing. | `ISO-IMP-05` |
| `FINDING-APR-REQUEST-SCOPE` | P2 | `POST /price-approvals` by another seller → **201** (pending approval under their name), also with `newPrice` (which can rewrite the line price) (`ISO-APR-02`). | `PriceApprovalsService.request` applies the shared seller scope first → 404; no row, no price edit, no event. | `ISO-APR-02`, `ISO-APR-08`; unit specs |
| `FINDING-RET-CREATE-SCOPE` | P2 | `POST /sales-returns` by another seller → **201**; the default **Supervisor** too (`ISO-RET-02`, `ISO-RET-05`). | `ReturnsService.create` applies the shared seller scope → 404. | `ISO-RET-02/05/08`; unit specs |
| `FINDING-RET-CANCEL-SCOPE` | P2 | `POST /sales-returns/:id/cancel` by another seller → **200** (`ISO-RET-11`). | `ReturnsService.cancel` checks the return's order seller → 404. | `ISO-RET-11`; unit specs |
| `FINDING-RET-IDEMPOTENCY-REPLAY` | P3 | the same `Idempotency-Key` + payload by another seller → **201** (`ISO-RET-07`). | the request hash now includes the actor → another user gets a conflict, never the stored return. | `ISO-RET-07`; unit spec |
| `FINDING-APR-RET-READ-SCOPE` | P3 | another seller could **read** the owner's approval request and return, by id and in the list (`ISO-APR-11`, `ISO-RET-12`) — scoped by location only. | **Owner decision applied** ([ADR-0040](../decisions/0040-seller-scope-for-order-derived-operations.md)): a seller reads only their own orders' requests/returns; approvers keep the queue, the warehouse keeps every return, `view_all` widens both; the `returns-summary` aggregate carries the same scope. | `ISO-APR-11…14`, `ISO-RET-12…16`; unit specs |
| `FINDING-LEDGER-REFERENCE-LEAK` | P3 | any `inventory.view` holder — a Vendedor included — read **another seller's order number** (`Venta #ORD-…`), the **order uuid** (`referenceId`), the free-text reason and the **actor** in `GET /inventory/movements`, and the order number in the Kardex JSON and its xlsx / pdf export (`ISO-LED-01/02/03/06` failed on the first run: "owner sees the other seller's order number"). Return numbers leaked the same way. | The reference is resolved under the caller's seller scope (ADR-0040 point 5): own orders unless `view_all`; returns also for the warehouse. Out-of-scope rows stay, with a generic label and no number / uuid / reason / actor. | `ISO-LED-01…07`; unit specs |
| `FINDING-LEDGER-IMPORT-JOB-ID` | P4 | `GET /inventory/movements` returned `referenceId` = the **import job uuid** on every Excel-import movement to any `inventory.view` holder (a Vendedor included), although the label ("Importación #N") and the hidden `reason` were meant to keep that uuid out of the ledger. The uuid names an `import.execute` object the reader cannot open (`GET /imports*` is 403 for them), so the exposure is an opaque id, not data. `ISO-LED-10` failed on the first run: "import job uuid in movements". | `referenceId` is no longer returned for `import_job` rows (the web client only types the field, it never reads it). | `ISO-LED-10`; unit spec `movements.service.spec.ts` |
| `SUP-READ-NOT-AUDITED` | P3 / accountability | Under an active support session, tenant `GET`s (the ADR-0036 "read-through") **and** the curated `support/users` / `support/warehouses` reads left **no per-request audit row**; only session start/end and the one curated write were audited. Reproduced before the fix: `ISO-SUP-15/16/17/18` failed with zero rows while the reads returned 200. | One global `SupportReadAuditInterceptor` writes a `support.tenant_read` row per support GET through the existing `PlatformAuditLogService` (ADR-0036 amendment). Fail-closed on success. No table, migration or permission. | `ISO-SUP-15…19`, `ISO-SUP-14` (rewritten); `support-read-audit.interceptor.spec.ts` |

## Matrix — support sessions (`/platform/…`)

| Case | Endpoints | Attack / probe | Expected | Observed |
| --- | --- | --- | --- | --- |
| SUP-01 | all 6 support routes | no credentials | 401, nothing created | ✔ |
| SUP-02 | same | tenant Administrador (full permissions), own tenant | 401/403 | ✔ |
| SUP-03 | `current`, tenant routes | tenant JWT as platform cookie; platform JWT as tenant cookie | 401 | ✔ |
| SUP-04 | `support/users|warehouses|…status` | platform admin, no session | 403, no change | ✔ |
| SUP-05 | `support/users`, `warehouses` (A and B) | READ session on A reading A, B; writing A, B | A 200; B 403; writes 403, no change | ✔ |
| SUP-06 | `PATCH …/warehouses/:id/status` | WRITE session on A: B's warehouse id on A's URL, B's URL, extra fields (`tenantId`, `name`) | 403/404/400, no change, no audit row for B; the legitimate write audited (session id, reason, actor) | ✔ |
| SUP-07 | `support/*` | second admin borrows another's session id (header/query); session moves to B | 403/400; A refused after supersede | ✔ |
| SUP-08 | `current/end` | ending by another admin; using an ended session | own session only; 403 after end | ✔ |
| SUP-09 | `POST …/support-sessions` | unknown tenant, malformed id, bad mode, no reason, extra `tenantId` | 404 / 400 | ✔ |
| SUP-10 | ordinary tenant `GET`s (read-through) | no session; WRITE session; query/header tenant steering; B's ids | no session 401/403; with session `GET` only, bound to A, B's ids 404, no tenant cookie issued | ✔ |
| SUP-12 | 10 ordinary `POST/PATCH/PUT/DELETE` routes | write verbs under a WRITE session | 403 each, row counts and names unchanged | ✔ |
| SUP-13 | `GET /warehouses` | suspended tenant; ended session | read-through denied; restored on activate | ✔ |
| SUP-14 | `GET` read-through | audit trail of reads | **characterised: not audited** | known gap |
| SUP-11 | audit | session start/end rows | tenant = target, actor = platform admin | ✔ |

## Matrix — onboarding, invitations, revocation

| Case | Endpoints | Probe | Expected | Observed |
| --- | --- | --- | --- | --- |
| ONB-01 | 8 `/platform/tenants…` routes | anonymous; tenant Administrador | 401 / 401-403, no tenant created, B not suspended | ✔ |
| ONB-02 | `GET /auth/invitations/:token`, `POST /auth/accept-invitation` | token resolves to its own tenant; accepted admin probes A and B | info has no foreign data; user lands in the new tenant; A/B ids 404, lists clean | ✔ |
| ONB-03 | accept | extra `tenantId`/`email`/`roleId`/`tenantSlug` | 400, identity stays `pending_credential` | ✔ |
| ONB-04 | revoke / resend / accept | revoked token; replay of an accepted token | 401; no password; no second membership; replay does not change the password | ✔ |
| ONB-05 | invitation info + accept | unknown, 5 000-char, SQL-ish, path-traversal, tenant id, email as token | never 5xx, never 200 on accept, no leak, uniform answers | ✔ |
| ONB-06 | `POST /platform/tenants` | re-onboard an existing active identity | `identityReused`, **no** invitation link, original roles untouched, original admin still scoped to A | ✔ |
| ONB-07 | `…/admin-invitation[/resend|/revoke]` | unknown tenant, malformed id | GET unknown → `200 null` (no existence oracle); resend/revoke 404; malformed 400 | ✔ |

## Matrix — tenant surfaces

| Case | Endpoints | Probe | Expected | Observed |
| --- | --- | --- | --- | --- |
| VA-01 | `GET /orders`, `/orders/:id`, `/:id/notifications`, `/export` | seller without `view_all` vs another seller's and B's orders | own only; others 404; export has only own | ✔ |
| VA-02 | `GET /orders?placedByUserId|customerId|locationId|warehouseId` | widen scope with foreign filters | intersected with own; B gets nothing of A | ✔ |
| VA-03a/b | `POST /orders/:id/cancel`, `/confirm` | seller without `view_all` acts on another seller's pending order; B acts on A's | 404, no state/payment/stock change | **✘ then ✔ after fix** |
| VA-03c | same | owner confirms own; `view_all` cancels another's | 200 (positive control) | ✔ |
| VA-04 | orders list/detail/notifications/export/cancel | `view_all` holder in A vs B's order | A: all sellers; B: 404 everywhere, unchanged | ✔ |
| VA-05 | 6 order routes | anonymous; role with no permissions | 401 / 403, order untouched | ✔ |
| PAY-01 | `POST /orders/:id/confirm` | B confirms A's order | 404; no payment row, no movement, order pending | ✔ |
| PAY-02 | `POST /orders/:id/confirm` | extra `orderId`/`tenantId`, negative/zero/string amount, bad method, empty | 400, no payment; legitimate confirm writes 1 row under A; B re-confirm 404 | ✔ |
| PAY-03 | `GET /reports/payments`, `/export` | B vs A's data; foreign `locationId|warehouseId|placedByUserId|customerName`; sellers without `view_all` | nothing of A in report or xlsx; own data present; 401/403 | ✔ |
| PAY-04 | `POST /orders` + `Idempotency-Key` | same key in A and B; A replay | two independent orders; replay returns own order | ✔ |
| BULK-01 | `POST /inventory/receipts/bulk[/preview]` | A's location/SKUs from B and vice-versa | 404/403/422; 0 valid rows; no movement or stock change | ✔ |
| BULK-02 | same | same `Idempotency-Key` in A and B; replay | each loads its own stock once; replay does not repeat or cross | ✔ |
| BULK-03 | same + `/template` | steering fields; anonymous; no-permission; seller | 201/400/422 with no landing in A; 401; 403; nothing written | ✔ |
| IMP-01 | `/imports`, `/:id`, `/preview`, `/rows`, `/errors` | A drives its own job | 200; job and rows belong to A | ✔ |
| IMP-02 | `/imports/:id` + `preview|rows|errors|mapping|validate|confirm|cancel` | B on A's job | 404 on all 8; job status/`updated_at`, row count and stock unchanged; absent from B's list | ✔ |
| IMP-03 | all import routes + upload + mapping templates | anonymous; no-permission; seller | 401 / 403; no job created | ✔ |
| IMP-04 | `GET /imports/template` | template content per tenant | no foreign warehouse/location names | ✔ |
| IMP-05 | `POST /imports` | foreign / unknown / malformed `defaultLocationId` and `mappingTemplateId`; steering fields; `../` filename | 404 / 400 with no job created; ignored fields; no traversal in the storage key; own ids work | **✘ then ✔ after fix** |
| IMP-06 | `/import-mapping-templates/:id` | B GET/PATCH/DELETE A's template | 404, template intact, absent from B's list | ✔ |
| EXP-xx | `orders`, `customers`, `transfers`, `reports/payments`, `reports/product-catalog`, `reports/kardex` `/export?format=xlsx` | A's download vs B's; A-derived filters from B; anonymous; no-permission | A has its data (control); B none of it; filters return nothing foreign; 401 / 403 | ✔ |
| EXP-07 | `GET /reports/kardex/export` | other tenant's variant/location; missing/malformed ids | refused or empty, never A's data; 400 | ✔ |
| KRD-01 | `GET /reports/kardex` | B reads A's variant/location (3 combinations) | refused or empty; no foreign names/codes/tenant id | ✔ |
| KRD-02 | `/inventory/movements`, `/balances`, `/reports/movements-summary`, `/inventory-summary` | B with A's ids as filters | none of A's rows | ✔ |
| KRD-03 | `POST /inventory/adjustments`, `/inventory/transfers` | B writes against A's variant/location (and vice-versa) | 404/403/422; no movement, no balance change in A or B | ✔ |
| KRD-04 | Kardex, movements, balances, adjustments | anonymous; no permission; seller | 401 / 403; seller cannot adjust; **cost fields hidden without `pricing.cost.view`** | ✔ |

## Matrix — seller scope on approvals and returns (follow-up)

Fixture: one tenant, two sellers (default Vendedor permissions, same location, **no** `view_all`), an Administrador, a role with
**only** `view_all`, a role with Vendedor permissions + `view_all`, the default Supervisor, a no-permission role, and a second
tenant. After every refused attempt the database is read back: approval / return / item rows, the order line price and total,
payments, stock, `RETURN` movements, outbox events and audit rows are unchanged.

| Case | Endpoint | Probe | Expected | Observed |
| --- | --- | --- | --- | --- |
| APR-01 | `POST /price-approvals` | owner, own exceptional line | 201; 1 row, 1 event, 1 audit, requester = owner | ✔ |
| APR-02 | same | other seller, **no view_all**, incl. `newPrice: 95 / 120` and `requestedPrice` | 404; **nothing changes — no row, no price edit** | **✘ then ✔** |
| APR-03 | same | `view_all` **without** `pricing.discount.request` | 403 (`view_all` grants no action) | ✔ |
| APR-04 | same | `view_all` + functional; Administrador | 201 | ✔ |
| APR-05 | same | default Supervisor | follows its template (no request permission → 403) | ✔ |
| APR-06 | same | unknown / malformed line id, other tenant, tampered fields (`orderId`, `requestedBy`, `tenantId`, `status`, `approvedBy`), missing reason | 404 / 400 / 404 / 400 / 400 | ✔ |
| APR-07 | same | confirmed order, cancelled order, line inside the authorized range, duplicate pending | 409 / 409 / 422 / 409; no new rows | ✔ |
| APR-08 | same | two concurrent requests by the owner; owner ‖ other seller (with `newPrice`) | exactly one 201 + one 409, one row/event/audit; 201 + 404, line unchanged | **✘ then ✔** |
| APR-09 | same | anonymous; no permission | 401; 403 | ✔ |
| APR-10 | `…/approve`, `…/reject`, `POST /orders/:id/confirm` | a seller approving/rejecting; Administrador approving; owner confirming | 403; 200; 200 (approver capabilities unchanged) | ✔ |
| APR-11 | `GET /price-approvals[/:id]` | seller reads own vs another seller's request; filters (`orderId`, `status`); hidden vs missing | own only in list **and totals** and by id; a hidden request answers exactly like a missing one (same body); filters cannot widen | ✔ |
| APR-12 | same | approvers (Supervisor, Administrador, seller + approver), Vendedor + `view_all`; `view_all` alone; no permission; anonymous | whole queue across sellers, within the caller's location scope (these actors share the fixture's single location; the Administrador is unrestricted) / 403 / 403 / 401 | ✔ |
| APR-13 | same | list vs by-id for every viewer; another tenant | never listed-yet-404 nor retrievable-yet-unlisted; other tenant sees nothing | ✔ |
| APR-14 | `GET /reports/approvals-summary` | a seller | 403 (approver-only: no aggregate path around the list scope) | ✔ |
| RET-01 | `POST /sales-returns` | owner, own confirmed order | 201; 1 return, 1 item, 1 event, 1 audit; **no stock movement until resolve** | ✔ |
| RET-02 | same | other seller, no `view_all` | 404; nothing changes | **✘ then ✔** |
| RET-03 | same | `view_all` **without** `sales.returns.create` | 403 | ✔ |
| RET-04 | same | `view_all` + functional; Administrador | 201 | ✔ |
| RET-05 | same | default Supervisor (`sales.returns.create`, no `view_all`) | 404 (behaviour change) | **✘ then ✔** |
| RET-06 | same | unknown / malformed order, other tenant, foreign receiving location, line of another order, over-return, pending / cancelled order, tampered fields, missing `Idempotency-Key`, short reason, no items, negative quantity | 404 / 400 / 404 / 404 / 422 / 409 / 409 / 409 / 400 …; no side effect | ✔ |
| RET-07 | same | owner replay; same key different payload; **another seller replaying the owner's key** | same return; 409; refused, nothing of the owner's return | **✘ then ✔** |
| RET-08 | same | same key twice; two over-returning requests; owner ‖ other seller | one return; one 201 + one 409; 201 + 404 | ✔ |
| RET-09 | same | anonymous; no permission | 401; 403 | ✔ |
| RET-10 | `…/inspect`, `…/resolve` | Administrador processes the owner's return | 200; exactly one `RETURN` movement, stock restocked | ✔ |
| RET-11 | `POST /sales-returns/:id/cancel` | other seller; the owner | 404, status stays `requested`; 200 | **✘ then ✔** |
| RET-12 | `GET /sales-returns[/:id]` | seller reads own vs another seller's return; filters; hidden vs missing | own only in list and totals and by id; hidden = missing (same body) | ✔ |
| RET-13 | same | Administrador, Supervisor, Bodega (with its location), Vendedor + `view_all`; role without `sales.returns.view`; anonymous | all returns / 403 / 401 | ✔ |
| RET-14 | same | Bodega with **no location assignment** | nothing (location scope still bounds the warehouse) | ✔ |
| RET-15 | same | list vs by-id for every viewer; another tenant | consistent; nothing across tenants | ✔ |
| RET-16 | `GET /reports/returns-summary` (every `groupBy`) | seller vs Administrador / Bodega / `view_all`, against the database truth | seller counts only own returns; the others count all | ✔ |

### Approver and warehouse workflows (cross-seller attack matrix)

`approve`/`reject` and `inspect`/`resolve` are **not** seller-scoped by design: they are gated by their functional permission and by the location scope — the warehouse by the disposition location, the approvers by the order's location (the founding Administrador is unrestricted; a Supervisor or any other approver only its assigned locations — ADR-0040 amendment, 2026-11-06). Each case reads the database back after a refusal (status, dispositions, line price/total, payments, stock, `RETURN` movements, outbox events, audit).

| Case | Endpoint | Probe | Expected | Observed |
| --- | --- | --- | --- | --- |
| APV-01 | `POST /price-approvals/:id/approve|reject` | owner and another seller (also with a `price` edit) | 403; nothing changes | ✔ |
| APV-02 | same | `view_all` alone, Vendedor + `view_all`, no permission, anonymous | 403 / 403 / 403 / 401 | ✔ |
| APV-03 | same | Supervisor approves, Administrador rejects, a seller who is also an approver approves — across sellers | 200; exactly one event and one audit each; owner then confirms / is blocked (409) | ✔ |
| APV-04 | same | other tenant; unknown / malformed id | 404 / 404 / 400; no change | ✔ |
| APV-05 | same | reject after approve; repeat; request of a cancelled order | 409; idempotent / 409; no extra event or audit | ✔ |
| APV-06 | `…/approve` with `{ price }` | seller vs approver | seller: 403, line unchanged; approver: 200, line price updated | ✔ |
| APV-07 | same | approve ‖ reject; approve ‖ approve; approver ‖ seller | one 200 + one 409; one event; 200 + 403 | ✔ |
| APV-08 | `GET/POST /price-approvals[/:id[/approve\|reject]]` (F6-H1, `f6-h1-approval-location-scope`) | Administrador with no assignments, at another location: list, detail, approve with a price edit, reject | whole tenant visible; 200 / 200; line price and totals updated, a rejection leaves them untouched | ✔ (8/8, owner's F19 run) |
| APV-09 | same | Supervisor assigned to location 1: location 1 vs location 2 (read, approve with edit, reject); Supervisor with no assignment: both locations | location 1: 200; location 2 and unassigned: 404 identical to a missing id, request / line / totals unchanged; unassigned sees an empty queue | ✔ (8/8) |
| APV-10 | same + `GET /reports/approvals-summary` | Vendedor (request only) approving / rejecting; anonymous; another tenant; the report per audience | 403 / 401; 404 with no change; Administrador whole tenant, assigned Supervisor its location, unassigned 0, foreign `locationId` 403 | ✔ (8/8) |
| APV-11 | `…/approve` with `{ price }` and `POST /orders/:id/confirm` (F6-H2, `f6-h2-approval-totals-concurrency`) | two concurrent edits of different lines; confirm ‖ approval-with-edit; approve ‖ approve; approve ‖ reject; a waiting approval's locks | both edits kept, totals = sums of the lines; no deadlock (confirm 409, approval 200); exactly one resolution, one event, one audit; the waiting approval holds neither the request nor the lines | ✔ (8/8, owner's F19 run) |
| APV-12 | regression of the suites that create or resolve approvals after the location assignment of the approvers | `sales-exceptional-pricing`, `sales-events`, `sales-summary-exceptional`, `sales-transition-concurrency`, `approvals-summary` | all pass with the Supervisors assigned to the order's location | ✔ (5 files, 77/77 — run by the owner on the isolated F19 instance, no reset; per-suite split not reported) |
| RTW-01 | `POST /sales-returns/:id/inspect|resolve` | owner and another seller | 403; nothing changes | ✔ |
| RTW-02 | same | `view_all` alone, Vendedor + `view_all`, no permission, anonymous | 403 / 403 / 403 / 401 | ✔ |
| RTW-03 | same | Bodega (with its location) processes another seller's return | 200 / 200; one `RETURN` movement, stock +quantity, one event, one audit each | ✔ |
| RTW-04 | same | Supervisor, Administrador; Bodega **without** a location | 200; the unassigned Bodega 403/404 with no change | ✔ |
| RTW-05 | same | other tenant; unknown / malformed id; foreign disposition location; unknown item; invalid disposition; no items | 404 / 404 / 400 / 400-422 / 400; no change | ✔ |
| RTW-06 | same | resolve before inspect; cancelled / resolved returns; resolve without `Idempotency-Key` | 409 / 409 / 400; a resolved return is immutable | ✔ |
| RTW-07 | `…/resolve` | same key twice; two keys at once; resolve ‖ the owner's cancel | exactly one `RETURN` movement; one winner, a cancelled return never restocks | ✔ |


**Behaviour change:** the default **Supervisor** (no `sales.orders.view_all`) can no longer **create or cancel** a return, nor confirm /
cancel an order, for another seller's order — it keeps the approvals queue across sellers (`pricing.discount.approve`, limited to its assigned locations — only the Administrador is global) and every return
(`inventory.returns.manage`), and still approves, rejects, inspects and resolves. A tenant that wants Supervisors to act across sellers
grants `sales.orders.view_all`. Policy and rationale: [ADR-0040](../decisions/0040-seller-scope-for-order-derived-operations.md). Sellers'
approvals and returns screens now show their own documents only.

## Matrix — inventory ledger (FASE 19, seller scope of the document references)

Surfaces found by reading controllers → services → repositories → DTOs (not by grepping for a field name): `GET /inventory/movements`
(`inventory.view`; resolves order, return, transfer and import labels), `GET /reports/kardex` and `GET /reports/kardex/export`
(`inventory.view`; the export is built from the same service response), `GET /reports/movements-summary` (aggregate over
`inventory_movements` alone — type / count / signed quantity, **no reference or document column**, nothing to leak). Reviewed in
code and found already scoped: the payments report, the sales-summary report and `GET /orders` (`placedByUserId` /
`sales.orders.view_all`). A fixture of two sellers with identifiable orders (confirmed sale, pending order, resolved return) and a
second tenant was used; the evidence is the returned body (number, uuid, reason, actor) of every response, including the parsed xlsx.

| Case | Endpoint | Probe | Expected | Observed |
| --- | --- | --- | --- | --- |
| LED-01 | `GET /inventory/movements` | owner, other seller, Vendedor + `view_all`, Administrador, Supervisor, Bodega — order number / uuid, pending order, return number | owner and `view_all`/Administrador: own references; other seller, Supervisor, Bodega: **no order number or uuid**; return number for owner, `view_all` and the warehouse (Supervisor, Bodega), not for another seller | ✔ (after fix) |
| LED-02 | same | a masked row vs the same row for Administrador | same rows, same type / quantity / balance; generic label; no `referenceId`, `reason`, `actorId`; manual receipts untouched | ✔ |
| LED-03 | `GET /reports/kardex` | same viewers | same scope on the label; rows, running stock, closing and `stockByLocation` identical for everyone | ✔ |
| LED-04 | `GET /reports/kardex/export?format=xlsx` | same viewers, cells parsed | same scope as the JSON | ✔ |
| LED-05 | `…/export?format=pdf` | a seller | 200, a PDF, produced from the scoped data | ✔ |
| LED-06 | movements with `movementType` / `locationId` filters | another seller | the filters cannot unmask a reference | ✔ |
| LED-07 | all three | no permission; anonymous; another tenant; malformed ids | 403; 401; nothing of this tenant's ledger; 400 | ✔ |

### Ledger — operational references (FASE 19, second pass)

Fields examined in `GET /inventory/movements`, `GET /reports/kardex` and its xlsx / pdf export (all `inventory.view`), with synthetic data
(a transfer with notes, an Excel import, a manual adjustment whose typed reason names a fake customer) and the roles Vendedor, Supervisor,
Bodega, Administrador, a no-permission role, anonymous and a second tenant:

| Field | Origin / who writes it | Commercial? | Who gets it | Verdict |
| --- | --- | --- | --- | --- |
| transfer code (`Transferencia #<code>`) | derived `${warehouse}-${location}-NNN`, generated by the system | no — an internal warehouse document | every `inventory.view` holder, here **and** in `GET /inventory/transfers` list / detail / export | no extra exposure; kept |
| transfer `notes` | free text of the `inventory.transfers.request` user | possibly | only the transfers routes; **never** in the ledger (transfer movements carry no `reason`) | not leaked |
| `referenceId` of a transfer | transfer uuid | no | every ledger reader; the same uuid is in the transfers list | kept |
| import label (`Importación #N`) | ordinal of the job among the tenant's jobs | no | every ledger reader | kept |
| `referenceId` of an import | import job uuid | no, but an `import.execute` object | **was** every ledger reader | **`FINDING-LEDGER-IMPORT-JOB-ID` (P4), fixed** |
| import `reason` (embeds the job uuid), file name | system / uploader | no | never returned | not leaked |
| typed `reason` of RECEIPT / ADJUSTMENT_* | the `inventory.adjust` operator | only if the operator types it | every ledger reader, JSON and xlsx (it is the adjustment's audit trail) | **accepted risk, pinned** (`LED-11`); not masked |

| Case | Probe | Expected | Observed |
| --- | --- | --- | --- |
| LED-08 | movements of a transferred variant, 4 roles; transfer list for the same roles | label `Transferencia #<code>`, no `reason`, no notes; the code is also in `/inventory/transfers` | ✔ |
| LED-09 | Kardex json + xlsx cells + **pdf text** (source and destination location), 4 roles | code present, notes absent | ✔ |
| LED-10 | movements, Kardex json / xlsx / pdf text of an imported variant, 4 roles | `Importación #N`, no job uuid, no file name, no `reason` | ✗ first run (uuid in `referenceId`) → ✔ after the fix |
| LED-11 | adjustment with a typed reason | shown as written (JSON + xlsx) to every reader — characterisation | ✔ |
| LED-12 | no permission / anonymous on 7 routes; other tenant by id (404) and list (empty); malformed id; seller on `/imports*` | 403 / 401 / 404 / empty / 400 / 403 | ✔ |

The PDF assertions read the **real PDF text** (`pdfText` in `iso-helpers.ts` inflates the pdfkit content streams); the label strings
are asserted present first, so the extractor is not vacuous. Transfer `notes` and the typed reason are the stock operators' own text: a
tenant that wants them private should not type commercial data there — masking them would remove the audit trail the ledger exists for.

**Cost fields** (`unitCost`, average cost, stock value) keep their own gate (`pricing.cost.view`, ADR-0028) and are covered by `ISO-KRD-04`.
**Read-only surface:** no state is modified by these routes, so there is nothing to read back from the database beyond the fixture.
Not changed on purpose: the quantities and balances (inventory truth, tenant-wide by design) and transfer / import labels.

## Matrix — aggregate reports and transfer notes (FASE 19, third pass)

Routes found in the controllers (not guessed): `GET /reports/sales-summary` (`sales.orders.view`; scope `canViewAllSellers ? query.placedByUserId : actorId`),
`GET /reports/payments` and `/payments/export` (`sales.orders.view`; same rule), `GET /reports/movements-summary` and `/transfers-summary`
(`inventory.view`, tenant-wide by design), `GET /reports/imports-summary` (`import.execute`), `GET /inventory/transfers`, `/:id` and `/export`
(`inventory.view`). Fixture: tenant A (admin, two sellers without `view_all`, one with it, Supervisor, Bodega, a no-permission role; 3 confirmed
orders — 1 for seller 1, 2 for seller 2 —, two transfers with `notes`, one received with receive-time `notes`, one Excel import) and tenant B
(its own order, transfer, no import). The evidence is the returned body, the parsed xlsx cells and the real PDF text; aggregates are compared
by order count, not by status code alone.

| Case | Probe | Expected | Observed |
| --- | --- | --- | --- |
| LED-13 | `sales-summary` as s1 / s2 / view_all / admin; s1 adds `placedByUserId`, `customerId`, `customerName`, `q`, `sellerName`, `orderNumber` of s2; groupBy customer / day / product; tenant B with A's customer / seller / location / warehouse ids; no permission; anonymous; inverted range; malformed uuid | s1 = 1 order, s2 = 2, view_all = admin = 3; no filter widens a seller; view_all can narrow; B sees only its order, A's ids give 0; 403 / 401 / 400 / 400 | ✔ |
| LED-14 | `payments` + `payments/export` as s1 with `placedByUserId=s2` / `customerName`; view_all control; B with A's seller id | no other-seller customer or order number in JSON or xlsx; view_all sees them; B sees none of A | ✔ |
| LED-15 | `movements-summary` (groupBy type) and `transfers-summary` as s1, s2, Supervisor, Bodega, admin; B with A's `locationId` / `productVariantId`; no permission; anonymous; malformed uuid | tenant-wide aggregate (pinned) with no order reference, no notes, no other-tenant row; A open transfers = 1, B = its own 1; B's foreign filters → empty; 403 / 401 / 400 | ✔ |
| LED-16 | `imports-summary` as s1, Supervisor, Bodega, no permission, anonymous, A admin, B admin, invalid groupBy | 403 for every role without `import.execute`; A: its 1 job / 1 imported row; B: 0 jobs, no job id / file name / tenant id; 400 | ✔ |
| LED-17 | transfer `notes` (create-time) and receive-time `notes` across detail, list, xlsx + pdf export (real PDF text), ledger, Kardex, both summaries; database read-back of the receipt | create-time notes are served by the transfers list / detail to every `inventory.view` holder (**pinned**) but are in no download, ledger row or aggregate; receive-time notes are persisted (row read back) and returned by **no** route | ✔ |
| LED-18 | tenant B on A's transfer by id, list (+ A filters), xlsx / pdf export; malformed id; anonymous; no permission | 404 by id (A↔B), nothing of A (codes, notes, locations, SKU), own transfer visible as control; 400 / 401 / 403 | ✔ |

Two reading notes. (1) The transfers PDF is drawn by the shared tabular exporter with column ellipsis, so the full transfer code is not always one contiguous
string; its positive control is the readable table headers, while the xlsx control is the code itself. (2) `sales-summary` / `payments` apply the scope by
overriding the filter in the service (`placedByUserId` is ignored for a seller without `view_all`, not rejected), so a widening attempt is a 200 with the
seller's own data — that is the observed, intended contract.

## Matrix — support read audit (FASE 19, `SUP-READ-NOT-AUDITED`)

Support routes found in the code: `GET` of the ordinary tenant API resolved by `TenantGuard`'s support branch (any `GET`, tenant fixed by the
session); `GET /platform/tenants/:tenantId/support/users` and `/warehouses` (`@PlatformOnly()` + `SupportSessionGuard`, `:tenantId` must have an
active session); `PATCH …/support/warehouses/:id/status` (the one write, already audited); `POST /platform/tenants/:id/support-sessions`,
`POST …/current/end`, `GET …/current` (session lifecycle, audited as `support_session.*`). Platform-only reads that are not support reads
(`GET /platform/tenants`, `/:id`, `/:id/admin-invitation`, `/platform/summary`) are outside a support session and were not changed — see "Platform read routes" below.

| Case | Probe | Expected | Observed |
| --- | --- | --- | --- |
| SUP-15 | read-session GETs: list ×2, by id, paginated ×2 | one row per request: actor = platform admin, tenant = session tenant, entity = session, route template, `success`/200, mode, correlation id; query key names; resource id; nothing under tenant B | ✔ (✗ before the fix: 0 rows) |
| SUP-16 | foreign id (404), malformed id (400), write verb under read-through (403), no session, after the session ended | 404 → `not_found`, 400 → `rejected`; the refused write, the session-less and post-session requests write no read row | ✔ (✗ before) |
| SUP-17 | curated `support/users` and `/warehouses`; `support/users` of a tenant without a session; the curated write twice | both curated reads audited; the foreign tenant refused (403) with no row; session start rows and the curated write keep their own single row each; no read row for a PATCH | ✔ (✗ before) |
| SUP-18 | a search with a secret query value, an extra header, the admin's own tokens | the row has only `method, route, outcome, statusCode, mode, queryKeys` — no query value, header, token, cookie or tenant user id | ✔ (✗ before) |
| SUP-19 | tenant admin GET; platform `GET /platform/tenants` and `/platform/summary` outside a session | no read row for either | ✔ |
| unit | `support-read-audit.interceptor.spec.ts` (8 cases) | inert without a support session / for non-GET / non-http; `:tenantId` is not a resource id; failure outcomes re-throw the **original** error; **an audit write failure on success fails the request (data withheld) after one single attempt**; on an error outcome it never masks the real error; status → outcome map | ✔ |

Second pass (`ISO-SUP-20…22`): the downloads and the fail-closed rule over real HTTP.

| Case | Probe | Expected | Observed |
| --- | --- | --- | --- |
| SUP-20 | six xlsx exports + one pdf under a read session | one audit row per download, outcome = HTTP status; the file is a real workbook with the tenant's data | customers, transfers, product catalog, Kardex: 200 / `success`; **orders and payments exports: 401 / `denied`** (keyed off the acting user, which a support principal lacks — pre-existing, ADR-0036); pdf: 200, readable text, 1 row (✗ before the fix for the Kardex export: 401) |
| SUP-21 | `PlatformAuditLogService.record` forced to reject for `support.tenant_read` | a JSON read and two downloads answer 500 with no tenant data, no workbook, no internal cause; exactly one write attempt each; nothing recorded; a write verb still 403; reads resume afterwards | ✔ |
| SUP-22 | movements list, Kardex JSON and xlsx under support | 200; the SALE row (−2) is served; label `Venta`; order number / uuid / actor absent; three `success` audit rows | ✔ (✗ before the fix: 401) |

Fourth-pass cases (`ISO-LED-19…21`), same two-tenant fixture with exactly known stock (A = 40, B = 70):

| Case | Probe | Expected | Observed |
| --- | --- | --- | --- |
| LED-19 | `inventory-summary` as admin, seller, Supervisor, Bodega, inventory-only, no permission, anonymous; B with A's warehouse / location / category ids; malformed ids | A = 40, B = 70 (no mixing); tenant-wide for `inventory.view` (pinned); `totalCostValue` / `missingCostCount` only with `pricing.cost.view` (0 / 1 here: the fixture variant has no cost); a foreign id answers exactly like a non-existent one; 403 / 401 / 400 with clean bodies | ✔ |
| LED-20 | `product-catalog`: own and foreign `variantId`, `q` (SKU, prefix, `%`, `_`), `categoryId`, `locationId`+`stock`; past-the-end page; `placedByUserId` / `tenantId` / `sellerId`; roles | A and B each see only their variant and their own stock number; foreign search ≡ absent search; wildcards stay in the tenant; no `cost` / `minPrice` / `averageCost` key for anyone; unknown steering parameters 400; 403 / 401 | ✔ |
| LED-21 | `POST /inventory/transfers/:id/cancel` with `notes`, `status`, `sourceLocationId`, `cancelledAt` in the body; seller, no permission, anonymous, tenant B, malformed id, double cancel | the route has no body: extra fields ignored (200), `notes` stored nowhere (transfer, receipt and audit tables read back); `cancelledAt` is the server clock; 403 / 403 / 401 / 404 / 400 / 409 with no change | ✔ |

Not proven: the rows are stored under the target `tenant_id` (tenant-attributable) but no endpoint or screen to read them was added or verified; retention is undecided.

### Platform read routes (FASE 19 — `ISO-SUP-23…28`)

All four are `@PlatformOnly()`: a verified platform-admin token is the only requirement and they never read a support session. The first pass pinned that none left any audit row; the owner then approved **option B** (below).

| Route | Admits a support session? | Audit today (observed in `audit_log`) | Returns | Result |
| --- | --- | --- | --- | --- |
| `GET /platform/tenants` | not needed, not read | none, in every state | id, name, slug, status, isDemo, createdAt of **all** tenants (not narrowed by a session) | 200 identical: no session / read / write / expired / suspended target (SUP-23/24/25) |
| `GET /platform/tenants/:id` | not needed, not read | **`platform.read`**, one per read (since option B) | the same six fields for one tenant (`suspended` is reported, not hidden) | 200 identical (SUP-23/25) |
| `GET /platform/tenants/:id/admin-invitation` | not needed, not read | **`platform.read`**, one per read (since option B) | id, status, sentAt, expiresAt, acceptedAt, revokedAt — no email, no token | 200 identical (SUP-24/25) |
| `GET /platform/summary` | not needed, not read | none | aggregates only — no tenant id or name | 200 identical (SUP-23/24) |

Option B cases (`ISO-SUP-23/25/27/27b/28`; the "none" in the table above was the first-pass observation for these two rows):

| Case | Probe | Expected | Observed |
| --- | --- | --- | --- |
| SUP-23 / 25 | the four routes with no session, a read session, a write session, an expired session, a suspended target | identical answers; `:id` and `admin-invitation` add exactly one `platform.read` row per read (6 in SUP-23, 5 in SUP-25); list and summary add none; never a `support.tenant_read` | ✔ |
| SUP-27 | detail with a secret query value, invitation; then five reads of `GET /platform/support-sessions/current`, the list and the summary under a session; a read of tenant B under a session on A | rows: actor = platform admin, `tenant_id` = path tenant, template route, `resource`, `success`/200, query key names, correlation id; no secret value, token, cookie, header or tenant name; the excluded routes add nothing; B's read is attributed to B | ✔ |
| SUP-27b | unknown uuid, malformed id on both routes; suspend / activate / session start / end | `:id` 404 → row `not_found` with `tenant_id` NULL; invitation 200 → row with NULL tenant; malformed → 400, no row; each write keeps its single row, no `platform.read` for a POST | ✔ |
| SUP-28 | `PlatformAuditLogService.record` forced to reject for `platform.read` | both reads 500, no tenant data, cause not echoed, one attempt each, nothing recorded; list / summary / banner route still 200; reads resume | ✔ |

Refusals (SUP-26): anonymous 401 and a tenant Administrador 401/403 on all four, no tenant data in the body, no audit row. The ordinary tenant API *is* closed for an expired session and for a suspended tenant
(SUP-25), which shows the session is honoured where it matters and ignored by these routes. The list and the summary stay unaudited by decision (`PLATFORM-READS-NOT-AUDITED` in the register).

## Matrix — Kardex PDF under a support session (FASE 19, `ISO-SUP-29…31`)

Route: `GET /reports/kardex/export?format=pdf&productVariantId=…&locationId=…` (`inventory.view` for a tenant user; under a support session it is served through the read-through and audited as `support.tenant_read`).
The evidence is the **text extracted from the real PDF** (`pdfText`), never the status code or the `Content-Type` alone.

| Case | Probe | Expected | Observed |
| --- | --- | --- | --- |
| SUP-29 | tenant Administrador downloads the PDF (control); then a read-mode and a write-mode support session | all 200, `application/pdf`, `attachment; filename="….pdf"`, `%PDF-` header, `%%EOF` trailer, > 1 000 bytes, Kardex text readable. **Control: the tenant's own PDF contains the order number.** Support PDF: SKU, a generic `venta` row and the opening stock drawn; **no order number, no `ord-` prefix, no order uuid (text or raw bytes), no tenant user id**; nothing of tenant B; exactly one `support.tenant_read` row (route template, `success`, session tenant, session id, platform admin) | ✔ |
| SUP-30 | session on A asks for B's variant / location, an unknown id, a mixed pair, malformed ids; no session; ended session; expired session (database); anonymous | a foreign id gives an **empty placeholder PDF ("Producto ()", no rows) whose text is identical to the one for an id that exists nowhere** (so it cannot confirm that B owns it) and contains nothing of B; malformed → 400; no session / ended / expired → 401-403, JSON, **no PDF bytes**, no audit row; 5 audited attempts, all on tenant A, none on B | ✔ |
| SUP-31 | audit write forced to fail for `support.tenant_read` | 500, a small JSON error (not a document), no `%PDF`, no SKU / order number / uuid / cause, exactly one attempt, nothing recorded; after restoring the audit the PDF downloads again, still masked, one row | ✔ |

Observation (not a leak, pre-existing): with ids that do not belong to the caller's tenant the export answers **200 with an empty PDF** rather than 404 (the same contract as the xlsx, `ISO-EXP-07`). It is indistinguishable from an unknown id and echoes only the `locationId` the caller sent.

## Database-level RLS traceability matrix (FASE 19, `GAP-F19-RLS-IDOR-DEPTH` — **OPEN**, 2026-11-06)

Documentation only. The table list is `TENANT_TABLES_CHILDREN_FIRST` / `TENANT_TABLE_NAMES` of `apps/api/src/database/tenant-tables.ts` (45 tables, in that file's order);
the per-table cells were read from the test sources (`SWEEP`, `COVERED_ELSEWHERE` and `cases` of the suites, the DELETE fixtures), not from any SQL result. All run results are
**supplied by the owner (run on the isolated F19 instance); none was executed by Claude**; the results of S1/S2 are as recorded by the static audit of 2026-11-06 (owner-reported,
not re-verified here).
*[Update 2026-12-02: the sentence above refers to those earlier results. The results marked **O** below come from a run of 2026-12-02 made by the assistant, with preserved output outside the repository.]*

**Facts reported by the owner (catalog queries run by the owner, not by Claude):**
- Role `app_tenant`: `rolcanlogin=true`, `rolsuper=false`, `rolbypassrls=false`, `rolinherit=true`, `rolcreaterole=false`, `rolcreatedb=false`, no additional memberships.
  (Migration `0000` creates it with `CREATE ROLE app_tenant WITH LOGIN` and no explicit attributes — the values come from PostgreSQL defaults, observed, not declared.)
- 45 tenant tables; RLS enabled 45/45; RLS forced 45/45; 0 pending.
- Effective privileges of `app_tenant`: SELECT 45/45, INSERT 45/45, UPDATE on `tenant_id` 33/45, DELETE 12/45.

**Suites (legend).** *Corrected 2026-11-06 after a static audit of the connection types.* S1 `rls-sweep`, S2 `multi-tenancy-rls` and I `rls-insert-check` (187/187) connect **directly** through
`getAppTenantClient()` (`TEST_APP_TENANT_DATABASE_URL`). U `rls-update-check` (138 passed, 48 skipped) and S3 `rls-select-delete-check` (44/44) use `f19_admin` + `SET LOCAL ROLE app_tenant`.
The direct suites do **not** assert `current_user` inside the session: that the role is `app_tenant` is **inferred** from the URL validated by `target-guard.ts` (which requires it to name `app_tenant`).
(An earlier version of this section listed I as `SET ROLE`; that was wrong.)
*[Correction 2026-12-02 (static read of the current code): **I does assert identity** — `rls-insert-check` checks `current_user` and `session_user` inside `runInsert` (lines 229-235) — and so does **O**. **S1 and S2 do not**; for them the role is only inferred
from the URL. `target-guard.ts` checks the URL user name in the `f19` profile (`assertF19Url`) but **not** in the baseline profile (`assertBaseline`); under `pg-verify` the URL names `app_tenant` because the harness builds it that way.]*
*[Update 2026-12-04 (D-3, D-4): since commit `069ebe7`, S1 and S2 **do assert** `current_user` and `session_user` in the transactions run through their `asAppTenant` helper (D-4; the `app_public_resolver` block of S1 does not use it), and the eight foreign-UPDATE cases of S2 read the row back as tenant B and compare it (D-3).
CI run `47360105854` on that commit, PostgreSQL 16.15: **S1** 249/249 and **S2** 36/36 passed **as whole files** (file level, observed). The log shows no individual case and no identity value of these suites: that the D-3 cases and the D-4 assertions each held is **`[INF]`**.
The baseline target guard still does not validate the URL user name (rest of D-4, **pending**). This supersedes, from that commit on, the statements here that S1 and S2 do not assert the identity (including "Corroboration on PostgreSQL 16.15" and limitation (1) below); the older text is kept as history.
**`GAP-F19-RLS-IDOR-DEPTH` stays OPEN; FASE 19 is NOT closed.** Record and limits: [pending register](../roadmap/pending-register.md), `GAP-F19-RLS-IDOR-DEPTH`, "Second PostgreSQL 16.15 CI log read".]*
*[Update 2026-12-04, after commit `2662f76`: the baseline profile of `target-guard.ts` **now validates the URL user name**: each of the five application-role URLs must name its own role, and the migrator URL none of those five (its bootstrap name is not fixed). It checks the name in the URL only, not the session identity.
CI run `47375765016`: `target-guard.spec.ts` 199 and `target-guard-wiring.spec.ts` 37 passed as whole files in the `ci` job; `pg-verify` on PostgreSQL 16.15 passed (74/74 files, 1476/1476; serial 31/31). That the guard accepted the `pg-verify` URLs is **`[INF]`**; refusals are unit evidence only.
This supersedes, from that commit on, the statements here that the baseline guard does not validate the URL user name; the older text is kept as history. Closing D-4 is not decided. **`GAP-F19-RLS-IDOR-DEPTH` stays OPEN; FASE 19 is NOT closed.** Record and limits: [pending register](../roadmap/pending-register.md), `GAP-F19-RLS-IDOR-DEPTH`, "Baseline target guard hardened".]*
*[Note 2026-12-04 (D-2; static read, nothing executed): in this section, what shows that a statement was blocked is the **direct assertion** of the case (SQLSTATE, or affected-row count). Snapshots compared after a rollback, including the final-state checks, are **integrity checks** (no residue), not evidence of blocking.
The zero-row cases of S1 commit before the read-back; on six tables that read-back may not detect an UPDATE that got through (H-3). D-2 and H-3 are not declared closed; **`GAP-F19-RLS-IDOR-DEPTH` stays OPEN.** Per-suite detail: [pending register](../roadmap/pending-register.md), `GAP-F19-RLS-IDOR-DEPTH`, "D-2 — static review".]*
*[Update 2026-12-04 (H-3): the owner accepted H-3 as `ACCEPTED_RISK`. The six tables are also covered by **O**'s own-row UPDATE (no `WHERE`, distinct value, B's rows read back); direction A towards B only, one column per table, no negative control; case-level compliance `[INF]`. D-2 is not declared closed; **`GAP-F19-RLS-IDOR-DEPTH` stays OPEN.** Record: [pending register](../roadmap/pending-register.md), `GAP-F19-RLS-IDOR-DEPTH`, "H-3 — `ACCEPTED_RISK`".]*
*[Update 2026-12-04 (negative control): with four policies deliberately weakened in an exported copy (embedded PostgreSQL 18.4), exactly the 23 predicted cases of **I**, **O**, **S1** and **S2** failed and 641 passed; unmutated, 664/664. It covers 4 of 45 tables, one run each; not **U** or **S3**, 16.15, F19 or the wrapper schema. It supersedes "no negative control" statements here only within those limits. **`GAP-F19-RLS-IDOR-DEPTH` stays OPEN.** Record: [pending register](../roadmap/pending-register.md), `GAP-F19-RLS-IDOR-DEPTH`, "Negative control against deliberately weakened policies".]*
- **I:** 45 POSITIVE + 45 CONTROL + 45 NEGATIVE foreign `tenant_id` + 45 NEGATIVE no-context + 2 `NULL` (`audit_log`, `event_outbox`) + 5 guards. Rejection = `42501` with no constraint name,
  RLS attributed by exclusion (INSERT granted, no INSERT trigger, CONTROL valid). Only the NEGATIVE cases are isolation evidence.
  *[Update 2026-12-02: "187/187" and "5 guards" describe the 2026-11-06 run. The current file has **189** tests (the same 182 table cases, 6 guards — one of them the `app_tenant` role assertion — and 1 final-state test). In the preserved run of
  2026-12-01 (embedded PostgreSQL 18.4, baseline profile) it passed 189/189, and its **92 `[rls-insert]` lines** (45 foreign `tenant_id`, 45 no context, 2 `NULL`) each show SQLSTATE `42501`, `routine=ExecWithCheckOptions` and a row-level-security
  policy violation of the table concerned: direct attribution for that run. Source, hashes and limits: pending register, `GAP-F19-RLS-IDOR-DEPTH`, "Reconciliation of 2026-12-02".]*
- **U:** 33 tables with UPDATE on `tenant_id`. DYNAMIC: `session_replication_role = replica` silences `prevent_tenant_id_change` so the A→B change reaches RLS `WITH CHECK` (`42501`);
  CONTRAST with the trigger active: `P0001` (trigger, **not** RLS). **Attribution limit:** replica mode is a superuser-only device that isolates RLS from the trigger; it is not how
  `app_tenant` runs in production, and a direct `app_tenant` login cannot reproduce it. 12 tables are skipped (no UPDATE on `tenant_id`). LEGIT/CONTROL are not isolation proof.
- **S3:** A/B scope on `event_outbox` and `audit_log` (each tenant sees exactly its 2 own rows, none of the other tenant's, no global `NULL` rows; the superuser sees the controls);
  no-context SELECT empty on 7 tables (`categories`, `brands`, `customers`, `users`, `tenant_settings`, `tenant_logos`, `event_outbox`); DELETE on 12 tables (foreign DELETE refused/0 rows,
  target intact; own DELETE succeeds, B intact — positive control); `auth_refresh_tokens` and `event_outbox`: DELETE `42501` = **GRANT, not RLS**.
- **O** *(added 2026-12-02)*: `rls-own-row-direct`, **direct** `app_tenant` connection, asserts `current_user` and `session_user`; own-row UPDATE (34 tables) and own-row DELETE (12 tables), and UPDATE / DELETE with no tenant context (`app.tenant_id` NULL and `''`).
  **One run** on embedded PostgreSQL 18.4, 181/181 (guards and a rollback check included, which are not isolation evidence). One column per table; own DELETE by key (the SELECT policy applies too); no negative control; not 16.15 or F19.
  *[Update 2026-12-04: "One run" and "not 16.15" are superseded: O also passed 181/181, as a whole file, on PostgreSQL 16.15 in CI — see "Corroboration on PostgreSQL 16.15" below. Not F19; the other limits stand.]*

| # | Table | RLS+FORCE | SELECT (evidence · suite) | INSERT | UPDATE | DELETE | Notes |
|---|---|---|---|---|---|---|---|
| 1 | `tenant_settings` | yes | own-only + PK: S2; no-context empty: S3 | I | U dynamic; foreign UPDATE 0 rows: S2 | GRANT-only (`42501`, S2) | singleton per tenant |
| 2 | `tenant_logos` | yes | own-only + PK: S2; no-context empty: S3 | I | U dynamic; foreign UPDATE 0 rows: S2 | **dynamic**: S2 (0 rows) + S3 (foreign refused, own deleted) | one of the 12 DELETE tables |
| 3 | `auth_refresh_tokens` | yes | own-only + PK + no-context: S2 | I | U dynamic; foreign revoke 0 rows: S2 | GRANT-only (`42501`, S3-D) | no DELETE privilege |
| 4 | `import_job_rows` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | GRANT-only (S1) | |
| 5 | `import_jobs` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | GRANT-only (S1) | |
| 6 | `import_mapping_templates` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | **dynamic**: S1 + S3 | |
| 7 | `sales_return_items` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | GRANT-only (S1) | |
| 8 | `sales_returns` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | GRANT-only (S1) | |
| 9 | `price_approvals` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | GRANT-only (S1) | |
| 10 | `order_payments` | yes | S1 | I | **excluded** (no UPDATE; GRANT-only, S1 `42501`) | GRANT-only (S1) | append-only |
| 11 | `order_items` | yes | S1 | I | **excluded** (UPDATE only on 4 columns, migration 0040; foreign 0 rows on a granted column: S1) | **dynamic**: S1 + S3 | |
| 12 | `orders` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | GRANT-only (S1) | |
| 13 | `cart_items` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | **dynamic**: S1 + S3 | |
| 14 | `carts` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | **dynamic**: S1 + S3 | |
| 15 | `inventory_transfer_receipt_items` | yes | S1 | I | **excluded** (GRANT-only, S1 `42501`) | GRANT-only (S1) | append-only |
| 16 | `inventory_transfer_receipts` | yes | S1 | I | **excluded** (GRANT-only, S1 `42501`) | GRANT-only (S1) | append-only |
| 17 | `inventory_transfer_items` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | **dynamic**: S1 + S3 | |
| 18 | `inventory_transfers` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | GRANT-only (S1) | |
| 19 | `inventory_movements` | yes | S1 | I | **excluded** (GRANT-only, S1 `42501`) | GRANT-only (S1) | append-only ledger |
| 20 | `inventory_balances` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | GRANT-only (S1) | |
| 21 | `product_price_history` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | GRANT-only (S1) | |
| 22 | `product_images` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | **dynamic**: S1 + S3 | |
| 23 | `product_serials` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | GRANT-only (S1) | out of MVP scope (ADR-0039) |
| 24 | `product_lots` | yes | S1 | I | **excluded** (GRANT-only, S1 `42501`) | GRANT-only (S1) | out of MVP scope (ADR-0039) |
| 25 | `product_variants` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | GRANT-only (S1) | |
| 26 | `products` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | GRANT-only (S1) | |
| 27 | `category_attributes` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | **dynamic**: S1 + S3 | composite key, no `id` |
| 28 | `attribute_options` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | GRANT-only (S1) | |
| 29 | `attribute_definitions` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | GRANT-only (S1) | |
| 30 | `categories` | yes | own-only + PK: S2; no-context empty: S3 | I | U dynamic; foreign 0 rows: S2 | GRANT-only (`42501`, S2) | soft-delete table |
| 31 | `brands` | yes | own-only + PK: S2; no-context empty: S3 | I | U dynamic; foreign 0 rows: S2 | GRANT-only (`42501`, S2) | soft-delete table |
| 32 | `suppliers` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | GRANT-only (S1) | |
| 33 | `tenant_price_policies` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | GRANT-only (S1) | |
| 34 | `user_location_assignments` | yes | S1 | I | **excluded** (GRANT-only, S1 `42501`) | **dynamic**: S1 + S3 | composite key, no `id` |
| 35 | `locations` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | GRANT-only (S1) | |
| 36 | `warehouses` | yes | own-only + PK + no-context: S2 | I (also S2 foreign INSERT) | U dynamic; foreign 0 rows: S2 | GRANT-only (`42501`, S2) | |
| 37 | `customers` | yes | own-only + PK: S2; no-context empty: S3 | I | U dynamic; foreign 0 rows: S2 | GRANT-only (`42501`, S2) | soft-delete table |
| 38 | `qr_codes` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | GRANT-only (S1) | `app_public_resolver` is a separate role, not covered here |
| 39 | `user_roles` | yes | S1 | I | **excluded** (GRANT-only, S1 `42501`) | **dynamic**: S1 + S3 | composite key, no `id` |
| 40 | `role_permissions` | yes | S1 | I | **excluded** (GRANT-only, S1 `42501`) | **dynamic**: S1 + S3 | composite key, no `id` |
| 41 | `roles` | yes | S1 | I | U dynamic; foreign 0 rows: S1 | GRANT-only (S1) | |
| 42 | `users` | yes | own-only + PK: S2; no-context empty: S3 | I | U dynamic; foreign 0 rows: S2 | GRANT-only (`42501`, S2) | soft-delete table |
| 43 | `idempotency_keys` | yes | S1 | I | **excluded** (GRANT-only, S1 `42501`) | **dynamic**: S1 + S3 | |
| 44 | `event_outbox` | yes | mixed scope own/foreign/global: S3 (A/B); no-context empty: S3; direct read: `event-processor.integration.test.ts:333` (A sees none of B's rows; does not assert A sees any, no global rows) | I (+ `NULL` case) | **excluded** (no UPDATE privilege; no S1/S2 probe) | GRANT-only (`42501`, S3-D) | no S1 case; the `event-processor` isolation read is already cited in the pending register and is not the processor's claim read (`app_event_processor`) |
| 45 | `audit_log` | yes | mixed scope own/foreign/global: S3 (A/B); control, no-context, read: S1 | I (+ `NULL` case) | **excluded** (append-only, S1 `42501`) | GRANT-only (S1) | |

**Reading the matrix.**
- "RLS+FORCE yes" is the owner-reported catalog result (45/45), also asserted by `migrations.integration.test.ts` and the UPDATE and SELECT/DELETE suites; it is **structural**, not dynamic.
- "Foreign UPDATE 0 rows" / "foreign DELETE 0 rows" in S1/S2 are RLS evidence (the privilege exists); "GRANT-only" cells mean the privilege is absent and a `42501` refusal proves the GRANT
  model, **not** RLS. For those cells there is **no dynamic RLS evidence** for that operation.
- UPDATE dynamic evidence: 33 tables. DELETE dynamic evidence: 12 tables. The other 12 UPDATE and 33 DELETE cells are GRANT-protected only.
  *[Update 2026-12-02: the UPDATE figures of this bullet refer to the `tenant_id` change (U). Of the "other 12", `order_items` holds a column-level UPDATE with dynamic RLS evidence on granted columns (S1 foreign rows; O own row and no context); the other
  11 have no UPDATE privilege. The DELETE figures are unchanged.]*
- No table has a *complete* dynamic proof of all four operations (by construction, via privileges): do not read the INSERT column as per-table coverage of anything but INSERT.
- Tables without an exact one-to-one correspondence: per-table **no-context** SELECT for `warehouses`/`auth_refresh_tokens` rests on S2 only, and for the 36 S1 tables on S1's no-context test;
  `event_outbox` has S3 plus the direct isolation read of `event-processor.integration.test.ts:333`; S1/S2 results were not re-verified in this pass.
- **Cells corroborated by the preserved run of 2026-12-01** *(added 2026-12-02; the cells above are not rewritten; PostgreSQL 18.4 only, not 16.15 or F19)*: **INSERT (I)** — the NEGATIVE cases of all 45 rows are individually identified in the log.
  **S1** (`rls-sweep`), **S2** (`multi-tenancy-rls`) and the `event-processor` file passed **as whole files**; that any single cell passed is an inference from that. **U** and **S3** cells are **not** corroborated: both suites are excluded from that
  profile and their figures stay owner-reported.
- **Cells covered by O** *(added 2026-12-02; the cells above are not rewritten; one run, PostgreSQL 18.4 only)*: **UPDATE**, own row and no context — the 33 rows marked "U dynamic" plus `order_items` (#11) = 34. **DELETE**, own row and no context — the 12 rows
  marked "dynamic" in the DELETE column (#2, 6, 11, 13, 14, 17, 22, 27, 34, 39, 40, 43). Rows #10, 15, 16, 19, 24, 44 and 45 have neither privilege and are not covered. O adds no foreign-row evidence and does not test a `tenant_id` change (that is U).
  Record and limits: pending register, `GAP-F19-RLS-IDOR-DEPTH`, "Direct own-row and no-context UPDATE / DELETE".
- **Corroboration on PostgreSQL 16.15** *(added 2026-12-04; the cells above are not rewritten)*: CI run `47258675141`, commit `cdc365d`, `server_version_num: 160015`, schema rebuilt by Drizzle in the suites' global setup, **not** the `db:migrate` wrapper schema.
  **Direct:** INSERT (I) — the NEGATIVE cases of all 45 rows are individually identified (92 `[rls-insert]` lines, all `42501`). **File level:** **I** 189/189, **O** 181/181, **S1** 249/249, **S2** 36/36 and `event-processor` 13/13 passed as whole files; `rls-ownership-catalog` 9/9 (4 catalog cases and 5 synthetic ones; not an isolation test).
  **`[INF]`:** that any single S1, S2, O or `event-processor` cell passed. **Not corroborated:** **U** and **S3** (excluded from that profile; owner-reported). **Not shown:** F19, a negative control, repeatability; S1 and S2 still do not assert the session identity.
  Source, hashes and limits: [pending register](../roadmap/pending-register.md), `GAP-F19-RLS-IDOR-DEPTH`, "CI run on PostgreSQL 16.15".
- **Per-operation coverage by connection type (static audit, 2026-11-06).** *UPDATE, direct, negative only* (foreign rows → 0 rows): S1 on 26 tables (25 whole-table + `order_items`, column-level) and S2 on 8
  (`warehouses`, `categories`, `brands`, `customers`, `users`, `tenant_settings`, `tenant_logos`, `auth_refresh_tokens`) = 34; **no positive own-row UPDATE** in either. This 34 is **not** the 33 of U: U tests
  the `tenant_id` change (`WITH CHECK`, trigger silenced vs active) on 33 tables via `SET ROLE`. *DELETE:* S1 11 tables and S2 `tenant_logos` — foreign DELETE → 0 rows, **no** positive own-row DELETE (direct);
  S2 `warehouses`/`categories`/`brands`/`customers`/`users`/`tenant_settings` → `42501` (GRANT); S3 (via `SET ROLE`) is the only suite with the positive own-row DELETE, on 12 tables. *INSERT:* I, direct, 45 tables.
  *[Update 2026-12-02: positive own-row UPDATE (34) and own-row DELETE (12) now also have **direct** evidence (O, one run); S3 is no longer the only positive own-row DELETE. The statements about S1 and S2 are unchanged.]*
- **Structural catalog assertion (executed by U and S3 — not a pending item).** Both check RLS enabled and forced and exactly one policy applying to `app_tenant`/PUBLIC, `FOR ALL`, not PUBLIC, with `app.tenant_id` in
  the text (`USING` in S3; `WITH CHECK` in U, which also requires `WITH CHECK` present and identical to `USING`). They do **not** validate the full expression (`nullif(...)::uuid`, comparison against the `tenant_id`
  column), permissive vs restrictive, or the policies of other roles.

**Limitations kept open.** (1) U and S3 use `SET ROLE app_tenant` from `f19_admin`; S1, S2 and I connect directly, but none of the direct suites asserts `current_user` (role inferred from the validated URL).
(2) Dynamic UPDATE `WITH CHECK`: 33 tables (a direct login cannot silence the trigger). (3) Dynamic DELETE: 12 tables; own-row DELETE only via `SET ROLE`. (4) SELECT evidence is spread over S1/S2/S3 and its
per-table trace is the table above. (5) `app_tenant` attributes are observed (owner-reported) but not declared in a migration nor asserted by an automated test. **Pending:** own-row DELETE and own-row UPDATE
through a direct connection; optionally an explicit `current_user` assertion in S1/S2/I. **`GAP-F19-RLS-IDOR-DEPTH` stays OPEN; FASE 19 is NOT closed.**
*[Update 2026-12-02, supersedes the second half of limitation (5): the attributes and memberships of `app_tenant` **are** asserted by an automated check, `collectAppTenantRoleProblems` (`apps/api/test/database/app-tenant-role-guard.ts`, added
2026-11-13), used by I, U and S3. [Update 2026-12-02: since `741e50a` (`77cceea` before the history rewrite), `rls-own-row-direct` is a fourth consumer.] They are still not declared in a migration. The check does **not** verify that `app_tenant` owns no table; and the `pg-verify` ownership check ("tables are owned by app_migrator") queries `tenants` only, so it does
not demonstrate the ownership of the 45 tenant-owned tables (pending).]*
*[Update 2026-12-02: the ownership of the 45 tables now has a catalog test, rls-ownership-catalog (commit 88b90de; c92e395 before the history rewrite): all 45 owned by app_migrator and no relation of public owned by app_tenant. One run on embedded PostgreSQL 18.4, on the database rebuilt by the suite; not the db:migrate wrapper path, not 16.15, F19 or an existing database. A catalog property, not an RLS isolation or HTTP result. Record and limits: pending register, GAP-F19-RLS-IDOR-DEPTH, "Catalog ownership check".]*
*[Update 2026-12-04: "One run" and "not ... 16.15" in the note above are superseded: the suite also passed 9/9 on PostgreSQL 16.15 in CI run `47258675141`, again on the schema rebuilt by the suite. The wrapper path, F19 and existing databases remain uncovered.]*
*[Update 2026-12-02 (O): limitation (1) — I and O assert the session identity; S1 and S2 do not. Limitation (3) — own-row DELETE is no longer shown only via `SET ROLE`. The two "Pending" operations, own-row DELETE and own-row UPDATE through a direct
connection, now have a suite and **one** run (O), within its limits. This does not by itself decide whether the evidence suffices: **`GAP-F19-RLS-IDOR-DEPTH` stays OPEN; FASE 19 is NOT closed.**]*

### Full run of 2026-11-10 (`COMUNICADO`)

The HTTP and RLS suites of this matrix are part of the four-phase full run on the isolated F19 instance reported by the owner on 2026-11-10 (parallel ×2: 74/74 files, 1470 passed, 48 skipped, 0 failed; serial ×2:
3/3 files, 31 passed, 0 failed). These are communicated figures: the original outputs and exit codes are not preserved and the 48 skips are not individually identified, so no case above is promoted to `VERIFICADO`
on F19 by this run. The matrix rows keep the evidence class recorded with each of them; the endpoints without a nominal test stay open. Record and open items: `docs/roadmap/pending-register.md`, `PG-VERIFY-FULL-RUN`.

## What this does NOT prove (not verified in this sweep)

- **FASE 19 as a whole.** Threat-model re-validation, RBAC review beyond these surfaces, mass-assignment and concurrency
  regression across the whole API, dependency review, and the remaining pending-register items are not covered here.
- **Database-level RLS, per operation.** The HTTP cases above are application + RLS combined (the repositories also filter by tenant), so a 404
  here is **not** counted as RLS evidence. A static audit of 2026-11-06 (no test executed) found direct RLS proof for SELECT on 45/45 tenant tables,
  UPDATE on 34/45, DELETE on 12/45 and INSERT `WITH CHECK` on 1/45 (`warehouses`); the 25 `rls-sweep` "moves its own rows" cases are `P0001` trigger evidence,
  not RLS `WITH CHECK`. See `docs/roadmap/pending-register.md` (`GAP-F19-RLS-IDOR-DEPTH`, update of 2026-11-06).
  **Update (2026-11-06, executed by the owner on the isolated F19 instance, not by Claude):** `rls-insert-check.integration.test.ts` via
  `vitest.integration.f19.noreset.rls-insert.config.ts` passed **187/187** (1 file, 0 failures, 2.36 s). INSERT `WITH CHECK` with a foreign `tenant_id` and with
  no tenant context is now evidenced for **45/45** tenant-owned tables (plus `tenant_id = NULL` for `audit_log` and `event_outbox`), under the suite's
  attribution criterion (SQLSTATE `42501`, no constraint name, GRANT/trigger/integrity ruled out by guards and CONTROL). This covers INSERT only; the HTTP
  cases above remain not RLS evidence, and UPDATE `WITH CHECK` (independent of the `prevent_tenant_id_change` trigger) stays unproven. The GAP stays open.
  **Consolidation (2026-11-06, results run and reported by the owner; not executed by Claude):** (the "UPDATE stays unproven" sentence above is superseded for 33 tables)
  `rls-update-check` — 138 passed + 48 skipped, 0 failed: dynamic UPDATE `WITH CHECK` evidence (trigger silenced via replica mode → `42501`; trigger active → `P0001`) on the
  33 tables with UPDATE on `tenant_id`; the other 12 are protected by GRANT only. `rls-select-delete-check` — 44/44: `event_outbox`/`audit_log` A/B see exactly their own
  rows (no foreign, no global); no-context SELECT empty on 7/7 (`categories`, `brands`, `customers`, `users`, `tenant_settings`, `tenant_logos`, `event_outbox`); DELETE
  isolation dynamic (cross-tenant refused, own delete as positive control) on the 12 tables with DELETE; `auth_refresh_tokens`/`event_outbox` `42501` is GRANT, not RLS;
  the other 31 tables have no dynamic DELETE evidence. Structural: 45/45 RLS + FORCE + `FOR ALL` policy on `app.tenant_id` (not dynamic proof). A/B snapshots unchanged.
  *[2026-12-02: "A/B snapshots unchanged" is evidence of rollback integrity (nothing persisted), not evidence that a statement was blocked.]*
  Connection types (corrected): U and S3 use `f19_admin` + `SET ROLE app_tenant`; INSERT (I), `rls-sweep` and `multi-tenancy-rls` connect directly — see the section above. **Not claimed:** complete dynamic evidence of
  SELECT/INSERT/UPDATE/DELETE for all 45 tables. Pending: executable role-attribute verification, own-row DELETE/UPDATE through a direct connection, the GRANT-only tables' decision. The GAP stays open; FASE 19 is not closed.
  *[Update 2026-12-02: the executable role-attribute verification now exists (see "Limitations kept open" above); the other items remain pending.]*
  *[Update 2026-12-02 (O): of those other items, own-row DELETE / UPDATE through a direct connection now has a suite and one run; the decision on the GRANT-only tables is **still pending**. This replaces "the other items remain pending" for the own-row item only.]*
- **Ledger — beyond order and return references:** transfer codes, import numbers and typed reasons were attacked over HTTP (`ISO-LED-08…12`);
  the typed reason of receipts / adjustments is shown as written **by decision** (accepted risk). Attacked over HTTP in the
  third pass (`ISO-LED-13…18`): `sales-summary`, `payments` (+ export), `movements-summary`, `transfers-summary`, `imports-summary`, the transfers
  list / detail / xlsx / pdf export and the create- and receive-time `notes`. The fourth pass (`ISO-LED-19…21`) then attacked `inventory-summary`,
  `product-catalog` and transfer **cancel** (no body, `notes` stored nowhere). Not attacked: the other reports' exports beyond `ISO-EXP-xx`, and any surface outside this sweep.
- Price-approval **editing** beyond the approver price edit exercised in `APV-06`, and the remaining order-derived routes (e.g. order
  PDF/print views) were not attacked cross-seller.
- Surfaces outside the mandatory list: product images, QR management, customers CRUD beyond their export, roles/users
  admin, reports other than payments/movements/inventory summary, the public QR resolver (covered by 5S).
- **PDF** exports (`format=pdf`) — only `xlsx` downloads were parsed and inspected.
  *[Update 2026-12-02 — the two bullets above ("Surfaces outside the mandatory list" and "PDF") are partly out of date; they are kept as history of the 2026-10-26 sweep. Product images (`isolation-product-images`) and users / roles
  (`isolation-users-roles`) now have HTTP isolation suites, and aggregate reports and the product catalogue have cases in `ISO-LED-13…16` and `ISO-LED-19…20`. QR has one cross-tenant case in `test/qr/qr.integration.test.ts` (get, revoke, resolve-by-code → 404; its title also names "list",
  which the body does not exercise). Some PDF output **is** inspected in this document (`LED-05`, `LED-09`, `LED-17`, `SUP-29…31`). These files passed as whole files in the preserved run of 2026-12-01 (figures only in the pending register,
  "Reconciliation of 2026-12-02"). **Not claimed:** that any of these surfaces is covered. The depth of the suites was not reviewed; QR beyond that case, the other PDF exports and print views, customers CRUD beyond their export and repeated runs
  stay open.]*
- The **asynchronous Import Worker** claim/processing over HTTP: job state and results are covered; cross-tenant claiming of
  the worker's own DB role is covered at database level by `import-worker.integration.test.ts`, not re-probed here.
- Time-based session expiry, rate limiting and brute force (existing tests cover expiry; no new probe).
- One clean run per case; no repeated-run stability study.
