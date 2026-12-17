# Roadmap

High-level phase plan for the SaaS Inventory project. Phases are executed in order; each phase is
driven by its own prompt/spec and is only started once the prior phase is complete and reviewed.

The roadmap preserves the completed FASE 0–8 history exactly as implemented. Future phases expand
the original high-level roadmap to explicitly represent all architectural bounded contexts and
delivery concerns already defined by `modules.md`, `database.md`, and the ADRs.

## Completed phases

- **FASE 0 — Project Foundation** — monorepo scaffolding, tooling, governance docs. *(done)*

- **FASE 1 — Architecture** — formal architecture definition, bounded contexts, security model,
  architecture documentation and ADRs. *(done)*

- **FASE 2 — Infrastructure** — Docker, reverse proxy, development environments and infrastructure
  foundation. *(done)*

- **FASE 3 — Database** — PostgreSQL schema, Drizzle setup, migrations, constraints, indexes,
  tenant isolation and RLS strategy. *(done)*

- **FASE 4 — Authentication & Authorization** — authentication foundation, sessions, JWT guards,
  tenant context, RBAC integration and authorization infrastructure. *(done)*

- **FASE 5 — Tenant Administration** — tenant self-administration, users, roles and role assignment
  within the tenant, including escalation-prevention rules. *(done)*

- **FASE 6 — Catalog / Products** — categories, products, variants, dynamic attributes, governed
  JSONB attributes, three-tier pricing and price history. Brands and suppliers remain reference
  entities without CRUD, as defined by ADR-0019 and the approved scope. *(done)*

- **FASE 7 — Warehouses & Locations** — warehouses, hierarchical locations, default "General"
  location creation and user-location assignments with location-scoped authorization data.
  *(done)*

- **FASE 8 — Inventory** — inventory balances and movement history, manual stock adjustments,
  multi-location transfers, in-transit representation, concurrency-safe stock mutations,
  idempotency and location-scoped authorization. *(done)*

- **FASE 9 — QR** — QR generation and resolution workflows for products and locations, including
  public and authenticated resolution according to the established authorization and pricing rules.
  *(done)*

- **FASE 10 — Import / Excel Onboarding** — staged Excel import pipeline: dynamic template
  generation, upload, mapping, validation, preview, batch commit, initial inventory and the Import
  Worker as a separate deployable from the (not-yet-built) Event Processor, per ADR-0027/ADR-0029.
  A new `app_import_worker` Postgres role (migration 0019) and `import_jobs.claimed_at`/`claimed_by`
  claim-tracking columns (migration 0020) plus a supporting partial index (migration 0021) were
  added — real, necessary schema completions the pre-FASE-10 design left unfinished, not a
  redesign; see this phase's final report for the full rationale. *(done)*

- **FASE 11 — Administration & Tenant Configuration** — tenant-level configuration (`tenant_settings`:
  timezone, business hours) and the one system-level administration capability grounded in the
  existing architecture (platform-admin authentication, ADR-0032, plus tenant lifecycle management:
  list/suspend/activate a company), without duplicating CORE tenant/user/RBAC responsibilities
  already implemented in FASE 5. `notification_preferences`/branding and platform-level metrics/
  global configuration remain explicitly out of scope — see modules.md#administration and this
  phase's final report. *(done)*

- **FASE 12 — Customers, Cart & Orders / Sales** — SALES bounded context (`apps/api/src/sales/`):
  customers CRUD + per-tenant identification uniqueness + frozen customer snapshot; the vendor's
  single open cart with negotiated per-line pricing; orders / order items with frozen price
  snapshots; invoice-or-sales-note document type (the platform records the choice, never issues a
  fiscal document — ADR-0023); a two-phase inventory lifecycle — `POST /orders` reserves
  (`RESERVATION`) into `pending`, `POST /orders/:id/confirm` commits (`RESERVATION_RELEASE` +
  `SALE`) into `confirmed`, `POST /orders/:id/cancel` releases a still-`pending` reservation — all
  through `StockLedgerService` (SALES never writes `inventory_balances`); idempotent order creation
  via `idempotency_keys` (`scope = 'orders.create'`). Six new `sales.*` permission codes (migration
  0026). Selling serialized/lot-tracked variants is deferred (no approved `order_items` ↔
  `product_serials`/`product_lots` model — see this phase's final report and
  database.md#orders-conceptual--sales-not-built-yet). Exceptional (below-`min_price`) pricing,
  `price_approvals`, `sales_returns`, event-outbox writes and any frontend remain out of scope.
  *(done)*

- **FASE 13 — Sales Returns & Exceptional Pricing** — the two SALES-dependent workflows the
  `0009_sales` schema has carried since Prompt 03, implemented in `apps/api/src/sales/`.
  **Sales returns** (`sales_returns`/`sales_return_items`): a reversal traced to a **confirmed**
  order (never a second negative order, never a cancellation), `requested → inspecting → resolved`
  (or `→ cancelled`); `create` locks the `orders` row and validates every line against
  `returnable = sold − already-returned` under that lock; `inspect` records each line's disposition
  + re-entry location (ADR-0021: `restock` → a sellable location, `quarantine`/`damaged`/`scrap` →
  a non-sellable one); `resolve` writes one `RETURN` `inventory_movements` row per line through
  `StockLedgerService` (SALES never writes `inventory_balances` directly), idempotent via
  `idempotency_keys` (`scope = 'sales_return.disposition'`) + a deterministic ledger key. Two new
  permission codes (`sales.returns.view`/`sales.returns.create`, migration `0027`); `inspect`/
  `resolve` reuse `inventory.returns.manage`. **Exceptional-discount approvals**
  (`price_approvals`): order-first — a below-`min_price` line now creates the order `pending` with
  `order_items.is_exceptional_discount = true` (subject to the tenant hard floor,
  `tenant_price_policies.max_discount_below_min_percent`, read-only with defaults this phase);
  `POST /price-approvals` files the request bound to that line; `POST /orders/:id/confirm` is gated
  on every exceptional line having an `approved` request (never a permission-based bypass). Reuses
  `pricing.discount.request`/`pricing.discount.approve`; the requester can never approve their own
  request. No `event_outbox`/Telegram/n8n (FASE 14/15), no frontend (FASE 16/17); selling
  serialized/lot-tracked variants stays deferred. **PROMPT 013-A** (controlled correction) then
  verified the state-transition concurrency — `inspect`/`resolve`/`cancel` and `approve`/`reject`
  all serialize on `SELECT ... FOR UPDATE` (approvals also via a `WHERE status = 'pending'` CAS),
  so incompatible transitions on one return / one approval can never both win, a cancelled return
  never has inventory applied, a resolved return can never be cancelled, and a `SALE` never commits
  against a pending/rejected approval — **no functional bug found, no code change**, only new
  concurrency tests. *(done)*
  *Update (2026-10-26):* two rules above changed after FASE 13 — the exceptional-discount trigger is
  now `base_price`, not `min_price` (ADR-0022 amendment of 2026-10-05; `min_price` stays the hard
  floor), and the requester-cannot-resolve-own-request rule is withdrawn (ADR-0022 amendment of
  2026-10-26: any holder of `pricing.discount.approve` may resolve, their own included). The text
  above is FASE 13 history.

- **FASE 14 — Events & Outbox** — transactional domain-event publishing and the Event Processor.
  `DomainEventPublisher` + `OutboxRepository` (`apps/api/src/common/events/`) are the single shared
  write API — `OrdersService`/`PriceApprovalsService`/`ReturnsService` call
  `append(tx, ...)` inside their existing `withTenantTransaction` on every real state transition, so
  the `event_outbox` row and the business mutation commit or roll back atomically. Eight versioned
  SALES events (`sales.order.confirmed`/`.cancelled`, `sales.price_approval.requested`/`.approved`/
  `.rejected`, `sales.return.requested`/`.resolved`/`.cancelled`), one per *logical* transition —
  HTTP retry / concurrent transitions never duplicate. Payloads are data-minimised (no
  `min_price`/`cost` — ADR-0028). The **Event Processor** (`apps/api/src/event-processor/` + its own
  `worker:events` deployable, `NestFactory.createApplicationContext`, no HTTP) claims via
  `FOR UPDATE SKIP LOCKED` over the dedicated `app_event_processor` role (blast radius =
  `event_outbox` only), with exponential capped backoff, stale-claim recovery, and a terminal
  `dead_letter` state — **no schema change, no migration** (`claimed_at` doubles as the last-attempt
  timestamp; ADR-0010 already accepted). It ships with an **empty delivery-handler registry**, so no
  event is ever marked `delivered` until FASE 15 registers an adapter — nothing is claimed while the
  registry is empty. Import Worker ≠ Event Processor (ADR-0029): separate entry point, DB role, and
  claim repository. pg-verify: 324 integration tests, 26 files, 0 skipped. *(done)*

- **FASE 15 — n8n Integration & Notifications** — the last segment of the notification path:
  `event_outbox → Event Processor → n8n delivery adapter → n8n → Telegram`. The **n8n delivery
  adapter** (`apps/api/src/event-processor/n8n/`) registers one `EventHandler` per SALES event
  (each pinned to `eventVersion = 1`, no `sales.*` wildcard) that `POST`s the unchanged v1 envelope
  to **one** generic n8n webhook (`N8N_EVENTS_WEBHOOK_URL`) over HTTPS, authenticated by a
  dedicated shared bearer secret (`N8N_EVENTS_AUTH_TOKEN`, sent only as `Authorization: Bearer`,
  runtime-env only — never Git/logs/payload/query string). `EventProcessorModule` binds
  `EVENT_HANDLERS` from config: `N8N_EVENTS_ENABLED=false` (default) → `[]` (nothing claimed,
  events stay `pending`); `=true` → fail-closed startup validation of URL/secret. Per-call
  `AbortController` timeout; `redirect: 'manual'` (a 3xx is never followed — the token is never
  resent to another host); only `2xx` is success; failures classified **retryable**
  (408/425/429/5xx, network/DNS/TLS/timeout — FASE 14 backoff/dead-letter unchanged) vs
  **permanent** (other 4xx, redirect → `PermanentDeliveryError` → `dead_letter` now); error bodies
  sanitised + truncated. The adapter does **no** domain lookups and adds **no** Postgres grant,
  **no** `tenants` join, **no** schema change / migration — `app_event_processor` keeps its
  `event_outbox`-only least privilege; a suspended tenant's already-committed events are still
  delivered (explicit FASE 15 decision). Domain modules
  (`OrdersService`/`ReturnsService`/`PriceApprovalsService`) are untouched — no HTTP call added,
  the only `SaaS → n8n` call is from the Event Processor deployable. **Telegram stays entirely in
  n8n** (ADR-0012): the backend stores no bot token, does no recipient routing, composes no
  message. **`notification_preferences` `PENDING DECISION` resolved:** routing lives in n8n keyed
  by the envelope's `tenantId`/`eventType` — no backend preference schema/endpoints, no frontend.
  At-least-once external delivery — the n8n workflow must dedupe durably on `eventId`; exactly-once
  Telegram is **not** claimed. New contract doc [integrations/n8n.md](../integrations/n8n.md).
  pg-verify: 339 integration tests, 27 files, 0 skipped (up from 324/26). **PROMPT 015-A**
  validated the whole path end to end against the operator's **real n8n** (v2.36.7) with a
  dedicated `SaaS Inventory — Event Notifications` workflow and a **test-only** Telegram
  destination — synthetic events seeded into a throwaway local `event_outbox`, delivered by the
  **real `dist/event-processor/main.js`**: `sales.order.confirmed` and
  `sales.price_approval.requested` both reached Telegram (`event_outbox` → `delivered`,
  `processed_at` set, `eventId` preserved, no price-floor/cost leak, no secret in any log); a
  re-sent identical `eventId` hit the workflow's **durable n8n Data Table dedupe** (`processing`/
  `completed` per `eventId`, `completed` written only after Telegram) → HTTP 200
  `duplicate-ignored`, no second message; a recent in-flight duplicate → HTTP 425 (retryable), no
  message. Dedupe is **durable but not proven-atomic** on concurrent first insert — the realistic
  concurrent case is covered by the 425 path; external delivery is **at-least-once-safe, not
  exactly-once**. No code change (a throwaway seed-script bug was found and fixed in the harness
  only; the real Drizzle producer is unaffected). *(done)*

- **FASE 16 — Frontend Foundation** — the reusable `apps/web` base for the authenticated SaaS
  admin app. **Same-origin transport:** `next.config.ts` now rewrites `/api/*` to `API_URL`, so
  browser session cookies are first-party in every environment (matching the Caddy prod topology,
  docs/deployment/docker.md) — the pre-existing cross-origin assumption that left the authenticated
  area unreachable in dev is gone; `NEXT_PUBLIC_API_URL` remains only as a cross-origin override.
  **API client** (`src/lib/api/`): one `apiFetch` for Server Components (forwards `cookies()`) and
  Client Components (`credentials: 'include'` + double-submit CSRF header on mutations); a
  normalised `ApiError` (`status`/`code`/`message`/`correlationId`) with per-status UX text that
  never echoes a 5xx body; `AbortSignal`, empty-body (204), `query`. **401 → single-flight
  `POST /auth/refresh` → one retry** on the browser only; never on 403/400/404/409/422/429/5xx,
  never the refresh call itself, never twice; a failed refresh emits one `session-expired` event
  and a single listener redirects to `/login?returnTo=…` (open-redirect-safe `safeReturnTo`).
  **Auth/session:** `getSession()` (React `cache()`-deduped `/auth/me`) gates the `(tenant)`
  layout for UX; `login-form.tsx` attempts one silent refresh (loop-guarded) before showing the
  form, so an expired-access/valid-refresh hard navigation restores without a flash of private
  content; a presence-only `middleware.ts` short-circuits obviously-unauthenticated navigations
  (never authorization). **Permissions:** `createPermissionChecker(session.permissions)` →
  `can`/`canAny`/`canAll` against the real backend codes (mirrored in `permission-codes.ts`);
  navigation is permission-filtered server-side; the backend stays the authority and a 403 is
  handled as a normal error. **App shell** (`src/components/shell/`): persistent desktop sidebar,
  mobile slide-over drawer (Esc/overlay/route-change close, scroll lock), header with tenant name
  and an accessible account menu (name/email/tenant, real backend logout). **UI foundation**
  (`src/components/ui/`): Button/ButtonLink, Input/Select/Textarea, Field (label/hint/error id
  wiring), Card, Alert, Badge, Spinner, Skeleton, EmptyState, ErrorState, PageHeader,
  PageContainer — small, composed, keyboard-accessible, no design-system dependency added.
  **Routing:** the `app/page.tsx` ↔ `(tenant)/page.tsx` `/` collision is resolved (dashboard owns
  `/`); `(tenant)` has `loading` (skeleton) / `error` (ErrorState) / `not-found`; root
  `not-found` + `global-error`. Existing `/settings`, `/users`, `/users/new`, `/users/[id]` now
  render through the shell + primitives with **no functional-scope change**. No new runtime
  dependency; no backend / DB / migration / n8n / worker change. web unit tests 12 → 33 (api
  errors, api client incl. refresh-retry & single-flight, permission checker, `safeReturnTo`,
  navigation filtering/active-path, login-form). Regression: `pg-verify` **339 integration tests,
  27 files, 0 skipped — PASS** (unchanged from FASE 15); api unit 459, typecheck + lint green;
  `pnpm --filter @saas-inventory/web build` compiles, type-checks and statically generates all 9
  routes, then fails at *Collecting build traces* on the **pre-existing Windows `EPERM` symlink**
  in Next.js standalone output-tracing (unchanged environmental issue, not introduced here).
  *(done)*

- **FASE 17 — Frontend Main Modules** — frontend implementation of the principal application
  modules using the established API contracts: administration, catalog, warehouses/locations,
  inventory, QR, import, customers, sales/orders and related operational workflows. Includes (noted
  during PROMPT 015-A) a **notification status** indicator on the sales history / order detail view
  (`sent` / `pending` / `not sent`, derived from the order's `event_outbox` state). The
  authorized-admin **"retry notification"** action is deferred: no backend re-enqueue/re-deliver
  endpoint exists yet (`GAP-NOTIF-RETRY-BACKEND`), so the order-detail card shows status only.
  Delivered as F17-01…F17-14, **43/43 screens**; frontend-only, no backend/DB/migration change;
  see the per-sub-phase reports. *(done)*

- **FASE 18 — Dashboards & Reports** — REPORTS bounded context, operational read-side queries and
  the home dashboard. Nine read-side modules (`GET /reports/sales-summary`,
  `/inventory-summary`, `/movements-summary`, `/transfers-summary`, `/returns-summary`,
  `/approvals-summary`, `/imports-summary`, plus `/platform/summary`), each with its own
  repository/service/controller, half-open `[from,to)` date semantics, and no dependency on the
  transactional write-path repositories. Surfaced in the frontend as report sections embedded in
  the existing `/approvals`, `/imports`, `/inventory` pages and the `/` home KPIs — there is no
  standalone `/reports` route. Commits `c79d93a`…`1a50133`; migration `0030` (movements
  `occurred_at` index) is the only schema change. *(done)*

## Work after FASE 18 (outside the numbered phases)

Between 2026-09-10 (QA 5S, `develop` at `1a50133`) and 2026-10-26 (HEAD `2215f5d`) the repository
gained 61 commits after the last roadmap commit (`6fcfb79`) and migrations `0031`–`0050`. None of it
was a numbered phase. Each block lists what the code/commit history shows; **"validated" means a
re-runnable proof exists, which for most blocks it does not yet** — see
[pending-register.md](pending-register.md) (`PG-VERIFY-FULL-RUN`). Commit hashes are the evidence.

| Block | Delivered (per commits / migrations / ADRs) | Validation state |
| --- | --- | --- |
| **QA campaign 5A–5S** (2026-09) | Functional QA over the finished system; not a development phase. 5R/5R-A: outbox → Event Processor → n8n → Telegram, 2-layer idempotency, 5 `dead_letter` rows replayed to `delivered` after the operator fixed the n8n workflow. 5S: second tenant, cross-tenant/IDOR + RLS probes (all 404/denied), public QR resolver, HTTP-level page loads. | Results recorded in prose and session notes only; raw evidence files are **not** in the repo (`QA-EVIDENCE-PERSISTENCE`). Visual/interaction regression **never run**. |
| **Roles & permissions + warehouse scope** (`c8d3305`) | Role CRUD, `core.roles.manage` (migration `0032`), ADR-0034 (role-permission self-escalation), ADR-0035 (zero location assignments now denies, except the founding Administrador); `TransfersService.create` now checks the source location. | `roles-crud` and `users-rbac` passed in the full real-PostgreSQL run of 2026-10-26 (that run as a whole was **not** green — see `PG-VERIFY-FULL-RUN`). |
| **Tenant onboarding + support** (`4c1e31a`, `abdbba3`) | `POST /platform/tenants` with invitation acceptance, audited time-boxed support sessions, migration `0033`, ADR-0036. | `platform-support` and `platform-tenant-onboarding` passed in the full real-PostgreSQL run of 2026-10-26 (run not green overall). |
| **Login & Users UI** | "Crear cuenta" removed from `/login`; login/user identifier relaxed from email to a 10+ character string; `GET /users?q=`. | Reported in `CLAUDE.md`; the 557-test run it cites had 5–7 failures attributed to contention without proof. |
| **Inventory / Kardex** (`1283de8`, `07d6fc3`, `2e5eded`) | Costed Kardex, `GET /reports/kardex`, weighted-average cost (ADR-0037, migration `0034`), rebuilt movements history. | Code present; the inventory/report suites that cover it are green in the 2026-10-26 full real-PostgreSQL run (tests updated to current rules, commit `3e86244`). |
| **Transfers overhaul** | Transfer codes (`0035`), tenant-configurable approval/preparation workflow (`0036`), modal actions, date filter, product search. | Green in the same run (3 outdated tests updated). |
| **Sales rework** (`24cc91b`, `b198a7d`, `3bae5aa`, `bdbd28e`, …) | Split payments (`0039` `order_payments`), PDF export by browser print (ADR-0038), approver price editing with an `order_items` price-edit grant (`0040`), return numbers (`0041`), `sales.orders.view_all` seller scope (`0044`), confirmed-order date backfill (`0047`), approval numbers (`0050`), exports and payments report, customers redesign (`0037`). **The exceptional-discount trigger moved from `min_price` to `base_price`** (ADR-0022 amendment of 2026-10-05, `base_price_at_request` in `0038`; `min_price` stays the hard floor) — FASE 12/13 text elsewhere still says "below `min_price`" (`DOC-ADR0022-TRIGGER-DRIFT`). **Also: the requester-cannot-resolve-own-request rule was first bypassed for `pricing.policy.manage` (`b198a7d`, no ADR) and then, by owner decision of 2026-10-26, replaced by "any holder of `pricing.discount.approve` may resolve their own request" (ADR-0022 amendment; see `DECISION-SELF-APPROVAL`).** | Green in the same run after updating 14 outdated tests (customers, cart/orders, exceptional pricing, returns/approvals history). |
| **Catalog & stock loading** | Category codes and SKU prefix (`0042`), uppercase names (`0043`), `draft` product status removed (`0045`–`0046`), bulk stock load from Excel, import pipeline fixes, bulk/printable QR. | Import and bulk-receipt suites passed in the 2026-10-26 run; QR and catalog not individually reviewed. |
| **Home & tenant branding** (`88acde0`, `0048`) | Home KPIs with per-warehouse filter and yearly trend chart; tenant logos. | `tenant-logo` passed in the 2026-10-26 run; home KPIs covered by web unit tests only. |
| **UI/UX redesign** | Spanish UI, 64 px hover-expand navigation rail, mobile tab bar, and phone layouts for transfers, new sale, order detail, payments, approvals, returns and movements (≈35 web commits, 2026-10-22…26). The design tokens, blue primary and Lotes 2–3 of `UI-UX-SPEC-001` were **not** delivered; the owner chose to close the spec with a delivered/deferred table and to schedule a tokens + blue block before FASE 22 (`UIUX-SPEC-VS-IMPLEMENTATION`). | Unit tests only; no browser regression. |

### Identity, credentials and memberships — ADR-0043 (documented 2026-11-11, **not started**)

Las decisiones funcionales D1–D5 están aprobadas y normadas en
[ADR-0043](../decisions/0043-global-identity-and-tenant-memberships.md). Esta entrada **solo registra
el diseño**: no hay implementación, no hay migración y no se ha verificado nada en ejecución. No
cambia el estado de ninguna fase numerada ni de FASE 19 (que **no** está completa). El trabajo se
seguirá en [pending-register.md](pending-register.md#j-identity-credentials-and-memberships-adr-0043--decided-documented-not-implemented).

## Future phases

**Current status of these phases (2026-11-25):** **FASE 19 is IN PROGRESS and NOT complete**; FASE 20–24 are
not started; FASE 20 is **not eligible to start** (see "Closing FASE 19 and entry criteria for FASE 20" under
"Current status"). *Historical note:* when this section was written (2026-10-26, `git log`) none of FASE 19–24
had been started; the sentence that said so was replaced by this paragraph. Pre-existing building blocks (the
`/health` route, `docker-compose.prod.yml`, `docs/security/threat-model.md`, a demo seed script) predate the
phases and do not count as phase work (see the phase execution rule below).

**Pre-deployment condition** (2026-12-10, owner `[C]`): before planning or performing **any real deployment, including
staging and pilot**, in these phases or outside them, check `PREDEPLOY-01` in the
[pending register](pending-register.md). Its closing rule is recorded there.

- **FASE 19 — Security Hardening & Testing** — application-wide security review, threat-model
  validation, RLS verification, tenant-isolation testing, RBAC/authorization review, IDOR and
  mass-assignment testing, concurrency/security regression, dependency review and remediation of
  findings. Existing per-phase unit and integration testing remains mandatory and is not replaced
  by this phase. It was written to start by closing the open security items in
  [pending-register.md](pending-register.md) (`GAP-F19-PARSE-UUID`, `GAP-F19-EMPTY-BODY`,
  `GAP-F19-RLS-IDOR-DEPTH`, `PG-VERIFY-FULL-RUN`); the **current** status of each is in the register, not here.
  Because self-approval of price requests is now
  allowed (ADR-0022 amendment, 2026-10-26), the RBAC review should treat `pricing.discount.approve`
  as a privileged permission. **Status: IN PROGRESS, NOT complete** (2026-11-25).

- **FASE 20 — Observability** — production-grade structured logging, correlation/request IDs,
  health/readiness/liveness checks, metrics, error visibility, worker monitoring and operational
  observability for API, database, Event Processor and Import Worker.
  **Status: NOT STARTED, NOT ELIGIBLE** (2026-11-25). Only this scope list exists: there are no written acceptance
  criteria, deliverables or dependencies yet (pending, see the entry criteria below).

- **FASE 21 — Production Deployment** — production Docker configuration, reverse proxy,
  environment configuration, secrets handling, database migration procedure, backups/restore
  strategy, deployment validation and production rollout.

- **UI tokens + primary blue block** *(scheduled, not started; owner decision, option B, 2026-10-26: **after FASE 19
  and before FASE 22**. This document has placed it "between FASE 21 and FASE 22"; the decision text of the same
  commit `b6d535c` — here, in `pending-register.md` (`UIUX-SPEC-VS-IMPLEMENTATION`) and in `UI-UX-SPEC-001` §0 — fixes only
  those two bounds, so the position **within** them (before FASE 20, between 20 and 21, or between 21 and 22) is a
  **pending owner decision**, not settled)* — `:root` design tokens, Tailwind mapping, the approved blue
  `#2F6FED`, navigation on `--nav-bg`, removal of hard-coded colours; closes the deferred items of
  [UI-UX-SPEC-001](../ui-ux/UI-UX-SPEC-001.md) §0. Low risk: no business logic, API or schema.

- **FASE 22 — Demo Environment ("prepare the scenario")** *(redefined and approved by the owner on
  2026-10-26; replaces "Seed / Demo Environment")* — a reproducible, isolated demo tenant
  (ADR-0014; never compromising tenant isolation or production data) built from **named scenarios**
  `DEMO-01…DEMO-12`: newly created company · initial catalog · initial inventory · transfer between
  warehouses · normal sale · sale with approval · return · Excel import · QR · dashboard with data ·
  multi-user/roles · multi-tenant — plus a **"Reset Demo"** procedure/button so tests can be repeated.
  Whether the `DEMO-*` scenarios need their own short ADR is decided when the phase starts.

- **FASE 23 — QA Integral ("use and destroy/repeat")** *(redefined and approved by the owner on
  2026-10-26; replaces "QA Integral")* — the owner walks the system as a real user over the FASE 22
  Demo Environment, manipulating everything, through ten journeys: Administration · Catalog ·
  Inventory · Transfer · Sale · Return · Exceptional price · Import · QR · Reports. Still includes
  regression of all previously completed phases, validation of critical business workflows and the
  visual/interaction regression that was never run (`QA-VISUAL-REGRESSION`).

- **FASE 24 — MVP Release** — final release readiness review, versioning, release artifacts,
  production acceptance criteria and public MVP release.

## Architectural scope notes

### Suppliers and Purchasing

`suppliers` is currently owned by CATALOG as a passive reference/attribution entity according to
ADR-0019. The current architecture deliberately does NOT define a PURCHASING bounded context or
purchase-order/receiving workflow.

Therefore, no dedicated PURCHASING phase is added to this roadmap at this time.

If a future business requirement introduces purchase orders, supplier receiving, supplier invoices,
purchase returns or procurement workflows, that capability must first receive an explicit
architectural design/ADR and then be inserted into the roadmap according to its dependencies.
It must not be inferred from the existence of the `suppliers` table.

### Serialized and lot-tracked variants

Selling serialized or lot-tracked variants is **outside the MVP scope** — an owner decision of
2026-10-26, recorded in [ADR-0039](../decisions/0039-mvp-scope-serialized-lot-sales.md), not a pending
defect. Such variants are rejected with HTTP 422 at the cart and at checkout, with no side effect on
orders, reservations, inventory movements, idempotency records, audit or notifications. No phase is
assigned; the capability is evaluated only when the owner explicitly widens the scope.

### Audit, Domain Events and Outbox

These are distinct concerns:

- CORE owns the audit log and audit-write interface.
- Business modules generate domain events when appropriate.
- NOTIFICATIONS owns the transactional outbox and event-processing infrastructure.
- External automation such as n8n consumes events through the established outbox/event path.

Audit logging is therefore not postponed until FASE 19; every mutating module must continue to
produce the required audit records during its own implementation phase.

### Testing

Every implementation phase must continue to include:

- unit tests;
- integration tests;
- PostgreSQL-real verification where applicable;
- tenant-isolation tests;
- RBAC/authorization tests;
- regression tests;
- lint;
- typecheck;
- build verification.

FASE 19 is system-wide security hardening and FASE 23 is final integral QA; neither replaces
testing during individual feature implementation.

### Frontend

The backend remains the source of truth for authorization, tenant isolation and business rules.
The frontend must never be treated as a security boundary.

Next.js is the web client foundation according to ADR-0006. Flutter/mobile remains a separate
client implementation according to ADR-0025 and must consume the same backend contracts. Mobile
offline-first synchronization is not part of the MVP unless explicitly approved by a future
architectural decision.

### Import Worker vs Event Processor

The Import Worker and Event Processor are separate processes/deployables.

- IMPORT owns the staged Excel onboarding workflow.
- NOTIFICATIONS owns the event/outbox processing path.
- They may use similar PostgreSQL claiming/locking patterns but must not be merged into one worker.

### Phase execution rule

No future phase is considered started merely because its database tables already exist.

The schema may be prepared in an earlier database phase, while application behavior is implemented
only in the phase that owns the corresponding bounded context.

A phase is complete only after implementation, security verification, tests, regression checks and
explicit review/commit.

## Current status

### Estado vigente — 2026-12-03 (repositorio) / 2026-11-25 (fases)

> **Actualización (2026-12-16) — cierre técnico de FASE 19 completado; falta el cierre formal del propietario.** Se implementó y
> verificó, en PostgreSQL 16.15 desechable, el paquete de decisiones del propietario del 2026-12-16 `[C]`. Comprende B1 a B8 de
> [f19-closure-plan.md](f19-closure-plan.md):
>
> - superficies `WSR-H6-D1` y P-A…P-D;
> - idempotencia de `receive`;
> - rotación atómica del refresh (corrección provisional de D2-F1);
> - retirada de `POST /auth/register`;
> - alcance de ubicación en las escrituras de pedidos.
>
> Estado y evidencia: [registro](pending-register.md), **sección L**. Quedan **fuera de FASE 19, diferidos a FASE 20+:**
> `WSR-H6-D2`, P-E, ADR-0043 D2/D3/D4, la arquitectura A de D2-F1 y F6-APR H3/H4/H6. IMG-H3…H6 y H11 se descartaron con nota.
> **El 2026-12-17 el propietario declaró cerrada FASE 19 (nivel F) `[C]`**, a la vista de la evidencia. FASE 20 **no está iniciada**:
> requiere sus propios criterios de aceptación y la decisión del propietario de comenzarla. Las líneas de abajo son la instantánea
> del 2026-12-03 y se conservan como histórico (su «EN CURSO» está superado por esta declaración).

*Etiquetas de evidencia (definidas en [pending-register.md](pending-register.md), "Leyenda de procedencia"):* `[V]` verificado
en archivo/Git, `[X]` confirmado por revisión cruzada, `[C]` comunicado por el propietario sin evidencia primaria conservada,
`[INF]` inferencia, `[NV]` no verificado. Este documento **no** copia cifras de pruebas: la evidencia vive en el registro.

- **Fases** `[V]`: FASE 0–18 implementadas y confirmadas en commits. **FASE 19: CERRADA por declaración del propietario (2026-12-17).** FASE 20–24: **NO INICIADAS**.
  **FASE 20: no iniciada**; requiere sus criterios de aceptación y la decisión del propietario. No se concede ninguna excepción de entrada.
- **Repositorio** `[V]` (instantánea leída el 2026-12-03, **después de la reescritura local de la historia**; la fuente es `git`): rama `develop`, HEAD `caff8c8` (antes del commit que registre esta instantánea), 96 commits por delante (y 0 por detrás) del ref **local**
  `origin/develop` (actualizado por última vez el 2026-10-31 según su reflog, a raíz de un push; hubo un push previo; la sesión no ejecutó `fetch` del remoto, y esa cifra no dice nada sobre el remoto; un `git ls-remote` anterior a la reescritura anunció solo `913ae6a`, como instantánea de ese momento; ningún push es automático). **Los hashes que siguen en este documento y que se escribieron antes de la reescritura son los antiguos**; la correspondencia está en el [mapa](../security/history-rewrite-map-2026-12-03.md). Cadena histórica, con hashes antiguos: después de `97d423b` se añadieron `4b6b5e2`, `4874f43` (guardia local `pre-push`; véase `PRIVACY-GUARD` en el [registro](pending-register.md), no cerrada) y `e4af858`. La instantánea anterior, cuyo HEAD base era `e4af858`, la registró `ff4bf89` (registro de `PRIVACY-GUARD` y actualización de las instantáneas); después se añadieron `ca8dc09` (decisión D6 del propietario), `adfd265` (corrección de cabeceras HTTP en errores de descarga) y `84f2cb5` (registro documental de ese cambio). La instantánea anterior, cuyo HEAD base era `84f2cb5`, la registró `f3f3adb`; después se añadieron `355020e` (registro de la evidencia de validación de `PRIVACY-GUARD`), `643f24b` (capas hook y CI), `e27ec5e` (estado commiteado de una entrada del registro), `fdd440d` (clasificación de `PRIVACY-GUARD` como bloqueante), `28ee6b5` (etiqueta `[C]` de una cifra histórica) y `4e2d764` (lecturas de `core.hooksPath` y explicación de `[C]`). La instantánea anterior, cuyo HEAD base era `4e2d764`, la registró `1a9e758`; después se añadieron `2214f26` (reconciliación de `GAP-F19-RLS-IDOR-DEPTH` con la evidencia conservada), `77cceea` (suite de UPDATE / DELETE directo sobre filas propias), `39db5c7` (su registro), `c92e395` (comprobación del propietario de las tablas de tenant), `ce8f0ef` (su registro), `d07d2b2` (backup local y prueba de restauración) y `ce30671` (segunda copia de su evidencia). La instantánea anterior, cuyo HEAD base era `ce30671`, la registró `2bee27a`; después se añadieron `a02db02` y `da10b23` (corrección F6-APR H5 y su registro), `57e9674` y `ce70ae9` (aprobación de solicitudes de pedidos no pendientes y su registro), `a81f2bb` y `b6556a6` (contrato de `newPrice` y su documentación) y `3981ad3` y `cf4355e` (expectativa de la especificación del workflow de CI y su registro). El **código** del hardening de `tools/pg-verify` `PGV-HARDEN-A`, incluido el `run()` asíncrono (`97d423b`, hoy `31c15ab`), está **commiteado en `develop`**, y la sincronización documental anterior también (`7cae976`, hoy `df04364`). Hay ejecuciones reales de `verify` contra un PostgreSQL desechable registradas: **2026-11-30 `FAIL`** (antes de `97d423b`), **2026-12-01 `PASS`** (posterior) y **2026-12-03 `PASS`** (dos ejecuciones completas: una sobre `ce30671` y otra posterior sobre `cf4355e`). Eso no demuestra la causa de los fallos anteriores ni la repetibilidad, y las entradas `PGV-HARDEN-A` y `PG-VERIFY-FULL-RUN` **no cambian de estado** (cifras, límites y puntos abiertos: [registro](pending-register.md), en esas dos entradas). Si la actualización documental que recoge estas ejecuciones está commiteada: ver `git status` / `git log`.
- **Publicaciones y CI** `[V]` (2026-12-03; sustituye, como descripción del presente, la instantánea de "Repositorio" de arriba, que se conserva): `develop` fue publicada por el propietario `[C]`, sin forzar, hasta `cdc365d`, igual al ref local `origin/develop` y al anunciado por un `git ls-remote` de ese día (instantánea). De las cuatro ejecuciones de CI de esas publicaciones, las tres primeras fallaron y la de `cdc365d` terminó en verde en sus seis jobs. La causa del cuelgue de `pg-verify` (`MIG-CI-PGVERIFY-HANG`) se identificó y se corrigió en `cdc365d`; una sola ejecución verde no demuestra repetibilidad y **ninguna entrada cambia de estado**. *[Actualización posterior del 2026-12-03: `develop` se publicó hasta `53e9ac7`, cuya ejecución de CI también terminó en verde (mismo código que `cdc365d`), y el propietario **cerró `MIG-CI-PGVERIFY-HANG`** con sus límites escritos y conservando la salida `[debug]`. Ninguna otra entrada cambia de estado.]* Registro: [pending-register.md](pending-register.md), `PUBLICATIONS-CI-20261203`.
- **Trabajo posterior a FASE 18** (roles, onboarding/soporte, Kardex, ventas, rediseño UI/UX, …): implementado y con commits, **no validado
  formalmente** — véase "Work after FASE 18".
- **Orden de trabajo del propietario dentro del cierre de FASE 19** `[C]` (indicado por el propietario el 2026-11-25; es una **orden
  de trabajo**, no una resecuenciación: **no cambia el orden formal ni las fechas de las fases**):
  1. actualizar y regularizar la documentación;
  2. resolver los pendientes de FASE 19;
  3. ejecutar una **verificación integral de cierre de FASE 19** (no es un adelanto de FASE 23 y no la sustituye; FASE 23 conserva sus diez recorridos);
  4. revalidar la cobertura de notificaciones Telegram **existente** (sin ampliarla: decisión del 2026-10-26, `GAP-NOTIF-COVERAGE`;
     el alcance está en [n8n.md](../integrations/n8n.md));
  5. después, continuar con las fases siguientes según este roadmap.

#### Cierre de FASE 19 y criterios de entrada a FASE 20

**Bloqueos formales.** La regla del roadmap (regla de este documento: "only started once the prior phase is complete and reviewed", arriba, y "Phase execution rule") hace que **todo pendiente abierto de FASE 19 bloquee la entrada a FASE 20**. Los pendientes y su condición
de cierre están en [pending-register.md](pending-register.md) (entre otros: `GAP-F19-RLS-IDOR-DEPTH`, `PG-VERIFY-FULL-RUN`,
`F19-RESET-GUARD`, F6 H3–H6, IMG-H3…H6 sin definir, las auditorías pendientes). Que alguno no sea un prerrequisito *técnico* de la
observabilidad es una inferencia `[INF]` y **no** levanta el bloqueo. **Hoy no existe ninguna dispensa**; una dispensa futura solo podría darla una decisión explícita del propietario,
registrada como tal y con el riesgo aceptado nombrado (`ACCEPTED_RISK`), y, según la regla de evidencia del registro, un resultado `[C]` no cierra por sí solo un control de seguridad abierto.

**Alcance obligatorio y matriz de cierre (B0, 2026-12-15).** El propietario ratificó `[C]` el alcance conservador de
cierre de FASE 19; la decisión, la matriz maestra y los bloques B1–B9 están en [f19-closure-plan.md](f19-closure-plan.md).
Registrar esa decisión no cierra ningún hallazgo, no es una dispensa y no cambia FASE 20 (no apta).

*[SUPERADO el 2026-12-03 en cuanto al estado: `PRIVACY-GUARD` quedó cerrada por decisión del propietario, con límites aceptados; véase el párrafo siguiente. El que sigue se conserva como historia.]* **Clasificado por el propietario como BLOQUEANTE para cerrar FASE 19** (comunicado el 2026-12-02 `[C]`): la guardia local `pre-push` `PRIVACY-GUARD` (implementada en `4874f43`, hoy `eaf7984` tras la [reescritura del 2026-12-03](../security/history-rewrite-map-2026-12-03.md); **no cerrada**). Sigue bloqueando hasta cumplir **todos** sus criterios de aceptación, que el [registro](pending-register.md) tabula. Estado al 2026-12-02: suite reproducida (U-A); motor y shim del hook comprobados con los patrones reales en modo de solo lectura, sin publicar (U-B, auditoría y descripción de un push por stdin: no fue un push); y un `git push` real, pero solo a un remoto bare desechable y con patrones sintéticos, en un entorno desechable (U-C) —ejecuciones realizadas en la sesión de Claude Code con autorización del propietario, con evidencia fuera del repositorio, una ejecución por caso y en Windows—; **el job de CI no se ha ejecutado nunca**. El propietario fijó el alcance de una limpieza futura del historial (D6: solo commits locales no publicados, sin `push --force`, con el remoto verificado antes de U3), lo que **no** autoriza ninguna reescritura. Esta clasificación no completa FASE 19 ni habilita FASE 20. *[Actualización 2026-12-03 `[V]`: «el job de CI no se ha ejecutado nunca» describe el 2026-12-02; desde entonces se ejecutó con `success` en cuatro ejecuciones de CI. Los criterios siguen sin declararse cumplidos por el propietario y la guardia **sigue sin cerrar** y bloqueante: [registro](pending-register.md), `PRIVACY-GUARD`.]*

**`PRIVACY-GUARD`: cerrada el 2026-12-03 por decisión del propietario, con límites aceptados** `[C]`. Declaró cumplidos con límites los criterios 3, 4, 6 y 8; es una aceptación de riesgo y de suficiencia documental, no evidencia técnica nueva. En particular, ninguna ejecución muestra el job de CI fallando por contenido protegido, no se ha demostrado un rechazo en un push al remoto real, y las referencias históricas, worktrees, stash y respaldos con cadenas protegidas **siguen sin poder publicarse**. Límites completos y evidencia: [registro](pending-register.md), `PRIVACY-GUARD`, "Closure". Deja de ser un bloqueo, pero **no** completa FASE 19 ni habilita FASE 20: `GAP-F19-RLS-IDOR-DEPTH` sigue abierto y los demás pendientes siguen vigentes.

**Sin clasificar todavía por el propietario como bloqueantes o no** (no se da por cerrado ni se asume nada): `PGV-HARDEN-A` (ejecuciones reales registradas: 2026-11-30 `FAIL` y 2026-12-01 `PASS`; en ambas el arranque, la creación de la base y el apagado recorrieron el camino de éxito; la del 30, con el `run()` síncrono anterior, tuvo pasos fallidos y ejercitó su registro, el resumen de fallos, la salida distinta de 0 y el apagado posterior; la del 01-12, con el `run()` asíncrono, recorrió solo el camino de éxito, sin pasos fallidos; no se probó ningún fallo de arranque, identidad, creación de la base o apagado, ni un timeout de paso o del ciclo de vida del servidor; *actualización 2026-12-03:* hay una ejecución real `PASS` posterior, registrada en `PG-VERIFY-FULL-RUN`; **no cerrado**), los dos fallos perdidos de una corrida real de `verify` anterior a esas, comunicados el 2026-11-25 (registro, "Lost failures of the last real run of `verify`"),
y la retirada de `POST /auth/register` (implementación no autorizada). La herencia del entorno por los pasos `pnpm` de `verify` (`UA-10`) está **implementada** (lista de permitidos `pg-verify-step`, solo para `run()`; commit y estado: registro); los pasos se ejecutaron con ese entorno en las dos ejecuciones reales, lo que **no cierra** el hallazgo (sigue en `fixed-pending-validation`), y su clasificación por el propietario sigue pendiente.

**Criterios de entrada a FASE 20** (todos necesarios):

1. FASE 19 completa y revisada conforme a la regla vigente.
2. Los pendientes bloqueantes de FASE 19, resueltos con evidencia o decididos formalmente por su autoridad correspondiente.
3. Criterios de aceptación de FASE 20 documentados.
4. Entregables y alcance de FASE 20 definidos.
5. Dependencias de FASE 20 identificadas.
6. Seguridad multi-tenant y aislamiento preservados.
7. Ninguna ampliación de RLS ni migración privilegiada sin revisión y autorización independientes.

**Pendiente (no redactado a propósito):** los criterios técnicos detallados de observabilidad (criterios 3–5). Hoy solo existe la
lista de alcance de la sección "Future phases"; escribirlos requiere decisiones y alcance aprobados por el propietario.

### Verified status — 2026-10-26 *(histórico, conservado; lo vigente está en "Estado vigente — 2026-12-02 (repositorio) / 2026-11-25 (fases)" y en el registro)*

> Este bloque es una **instantánea fechada**. Donde contradiga el "Estado vigente" o el registro (por ejemplo "FASE 19–24 not started", el
> HEAD `2215f5d`, el cierre del 2026-10-26 de `PG-VERIFY-FULL-RUN` o de `GAP-F19-RLS-IDOR-DEPTH` "para las superficies listadas"), prevalecen
> aquellos. Las cifras de pruebas de este bloque son copias históricas `[C]`; la fuente normativa de las cifras es el registro.

- **Repository:** branch `develop`, HEAD `2215f5d`, clean working tree, 119 commits,
  **no upstream configured — nothing has been pushed**. Migrations `0000`–`0050` (51 files); ADRs `0001`–`0039`.
  *(Snapshot of 2026-10-26. Since then, 2026-10-29: `develop` was pushed to `origin` on GitHub and the repository made public;
  HEAD is `9a53cc5`; ADR `0041` exists as **Proposed**. GitHub Actions has run — first completely green run `40975871156`, a single
  run, see `pending-register.md` `MIG-PG16-HARNESS` and `MIG-CI-PGVERIFY-HANG`.)* *(`MIG-CI-PGVERIFY-HANG` closed on 2026-12-03.)*
- **Numbered phases:** FASE 0–18 implemented and committed. FASE 19–24 **not started**.
- **Work after FASE 18** (roles, onboarding/support, Kardex, sales rework, UI/UX redesign, …) is
  implemented and committed but **not formally validated** — see "Work after FASE 18" above.
- **Tests (2026-10-26, after the HTTP isolation sweep):** `apps/api` unit 819 passed (72 files);
  `apps/web` unit 1010 passed (138 files) with **1 unhandled error that makes `pnpm test` exit non-zero**
  (`DEFECT-WEB-TEST-UNHANDLED`, open at that date; fixed 2026-10-29 in the test itself — `apps/web` 138 files / 1010 tests, exit 0). **Full real-PostgreSQL run of the current tree: green** — isolated
  instance, port 55433, development database untouched: **812 tests (781 parallel + 31 serial), 0 failed** (run after the support-read-audit fix and the ledger-under-support fix),
  all structural/RLS catalog checks passed; 126 of those are the new HTTP isolation cases
  (`apps/api/test/security/`: 47 platform/tenant surfaces + 43 seller-scope on approvals/returns: writes, reads, approver and warehouse workflows; 7 on the inventory ledger's document references, which leaked another seller's order numbers and were fixed — ADR-0040 point 5; 5 more on its transfer / import references and typed reasons, which leaked the import job uuid — P4, fixed; 6 more on the aggregate reports and transfer notes, no defect; 5 more on the support read audit — `SUP-READ-NOT-AUDITED`, fixed; 3 on `inventory-summary` / `product-catalog` / transfer cancel, no defect; 3 on support downloads and fail-closed over HTTP, which found and fixed `FINDING-SUPPORT-LEDGER-401`; 7 on the platform read routes — `PLATFORM-READS-NOT-AUDITED`, option B: `platform.read` on tenant detail and invitation). Earlier in the day the same suite was not green (45 outdated tests; deadlocks from
  files replaying migration SQL, now a serial phase). One clean final run is not a stability proof. See
  `PG-VERIFY-FULL-RUN`, `TEST-FLAKY-DEADLOCKS`, and [the sweep matrix](../security/tenant-isolation-http-matrix.md).
- **Notifications:** backend flag `N8N_EVENTS_ENABLED=false` by default; the n8n → Telegram path was
  validated end to end in 015-A and 5R/5R-A against a test destination; which event types produce a
  Telegram message is defined in the operator's n8n workflow, not in this repository — 5S notes
  report 3 of 8, unconfirmed and pending an owner definition (`GAP-NOTIF-COVERAGE`). Operational notifications are not enabled by
  this documentation pass. Retry from the UI does not exist (`GAP-NOTIF-RETRY-BACKEND`).
- **Open items:** every pending security item, defect, limitation, verification gap and owner
  decision is in [pending-register.md](pending-register.md). Headline open items:
  `DEFECT-WEB-TEST-UNHANDLED` (closed 2026-10-29; the open CI items are now `MIG-CI-PGVERIFY-HANG` and *(2026-12-03: the former is closed)*
  `CI-WEB-INTERMITTENT-TESTS`),
  `GAP-NOTIF-RETRY-BACKEND`, `QA-EVIDENCE-PERSISTENCE`, and the unverified remainder of the isolation sweep
  (`POST /price-approvals` and `POST /sales-returns` against another seller's order, PDF exports, surfaces outside the
  mandatory list). **HTTP tenant isolation:** the mandatory post-5S surfaces (support sessions, onboarding / invitations /
  revocation, `view_all`, order payments, bulk load, import jobs, exports, Kardex / movements) were probed with 47 real-HTTP
  cases — no cross-tenant access succeeded; two defects found and fixed (`FINDING-VA-WRITE-SCOPE` P2,
  `FINDING-IMP-FOREIGN-REF-500` P3). A follow-up sweep of `POST /price-approvals` and `POST /sales-returns` (23 cases) found
  four more intra-tenant seller-scope gaps (`FINDING-SELLER-SCOPE-APPROVALS-RETURNS`: 3 × P2, 1 × P3), all fixed. The owner then decided the **read** scope of
  approvals (own orders; approvers keep the queue across sellers, **within their location scope — only the Administrador is global**, ADR-0040
  amendment of 2026-11-06; F6-H1 integration 8/8 and F6-H2 lock-order/totals 8/8 and the five affected regression suites 77/77 (5 files; run by the owner) on the isolated F19 profile —
  `GAP-F19-RLS-IDOR-DEPTH` stays open; F6 H3–H6 stay open; FASE 19 is not closed) and returns (own orders; the warehouse keeps every return; `view_all` widens both) —
  applied and verified ([ADR-0040](../decisions/0040-seller-scope-for-order-derived-operations.md)); `approve` / `reject` / `inspect` / `resolve`
  were attacked cross-seller with no defect found. **This is not "FASE 19 complete" nor "tenant isolation validated" system-wide.**
  Static RLS-coverage audit of 2026-11-06 (no test executed for it): SELECT isolation is directly proven for 45/45 tenant tables, UPDATE for 34/45,
  DELETE for 12/45 and INSERT `WITH CHECK` for 1/45 (`warehouses`); the 25 "moves its own rows" sweep cases are trigger (`P0001`) evidence, not RLS — so
  `GAP-F19-RLS-IDOR-DEPTH` stays **open** (details in `pending-register.md`). Static follow-up: DELETE reconciled by name (12 RLS / 31 GRANT-only / 2 untested)
  and the INSERT `WITH CHECK` tests for the 45 tables designed and now **implemented** (`rls-insert-check.integration.test.ts`, shared `rls-fixtures.ts`,
  no-reset F19 config `vitest.integration.f19.noreset.rls-insert.config.ts`) — written statically, **not executed**: no result is recorded and the INSERT
  coverage stays 1/45 until it passes. A **static final review** of that suite (2026-11-06, inspection only, nothing executed) found no blocking defect and
  two low findings, listed in `pending-register.md`; it is a review, not a validation. Both findings' guards were then added; the controlled run was **refused
  by the destination guard (F19 `TEST_*` variables unset in the assistant's shell) — 0 tests ran, no result**; coverage stays 1/45. The owner's first run of the suite: 187 tests, 95 passed, 92 failed
  (reported); the 92 are inferred to be the RLS negatives, which failed because RLS errors carry no `table_name` — the criterion was corrected in the test
  (`42501` + exclusion by grants/triggers/CONTROL), not re-run. **Superseded:** the owner's re-run (not by Claude) passed **187/187** (1 file, 2.36 s) —
  INSERT `WITH CHECK` coverage **1/45 → 45/45** under that criterion. `GAP-F19-RLS-IDOR-DEPTH` stays **open** (UPDATE `WITH CHECK` independent of the trigger,
  live policy catalog, role attributes and the rest pending) and FASE 19 is not complete. Details in `pending-register.md`.
  **Consolidation 2026-11-06 (results run and reported by the owner on the isolated F19 instance; not executed by Claude, who only edited documents; Claude's own run of
  the SELECT/DELETE suite was refused by the destination guard, 0 tests).** Connection types (corrected by a static audit the same day): `rls-update-check` and `rls-select-delete-check` use
  `SET ROLE app_tenant` from `f19_admin`; `rls-insert-check`, `rls-sweep` and `multi-tenancy-rls` connect directly via `TEST_APP_TENANT_DATABASE_URL` (the role is inferred from the URL validated by `target-guard`;
  none asserts `current_user`) *[Corrected 2026-12-02: `rls-insert-check` does assert `current_user` and `session_user` in session, and so does the later `rls-own-row-direct`; `rls-sweep` and `multi-tenancy-rls` do not. `target-guard` validates the URL user name
  in the `f19` profile only, not in the baseline profile]*. Direct UPDATE evidence is negative only (34 tables: 26 in the sweep + 8 in `multi-tenancy-rls`, foreign rows → 0 rows, no own-row UPDATE) and is not the 33 tables of the UPDATE
  `WITH CHECK` suite; direct DELETE is foreign-refusal only (11 + `tenant_logos`), the own-row DELETE control exists only in the `SET ROLE` suite (12 tables) *[Update 2026-12-02: this paragraph's "negative only" / "only in the `SET ROLE` suite" wording is superseded for own rows: `rls-own-row-direct` (commit `741e50a`; `77cceea` before the history rewrite) tests own-row UPDATE
  and DELETE, and both without tenant context, through a direct `app_tenant` connection; **one run** on embedded PostgreSQL 18.4 passed (not repeated; not 16.15 or F19; coverage limits in `pending-register.md`)]*. `event_outbox` also has a direct isolation read
  in `event-processor.integration.test.ts:333`. The catalog shape check (RLS+FORCE, one `FOR ALL` policy with `app.tenant_id`) is executed by the UPDATE and SELECT/DELETE suites; it does not validate the full expression.
  INSERT `WITH CHECK` 45/45 (`rls-insert-check` 187/187 — positives, controls and guards included, not 187 isolation proofs). UPDATE `WITH CHECK`
  (`rls-update-check`, 138 passed + 48 skipped = 186, 0 failed): dynamic evidence for the 33 tables with UPDATE on `tenant_id` (trigger silenced → `42501`;
  contrast with trigger → `P0001`); the 12 others are GRANT-only. SELECT/DELETE (`rls-select-delete-check`, 44/44): `event_outbox`/`audit_log` mixed-scope isolation, empty
  no-context SELECT on 7/7 tables, dynamic DELETE isolation (cross-tenant refused + own delete as positive control) on the 12 tables with DELETE;
  `auth_refresh_tokens`/`event_outbox` `42501` is GRANT, and the other 31 tables have no dynamic DELETE evidence. Structural: 45/45 RLS + FORCE + `FOR ALL` policy
  on `app.tenant_id` (not a substitute for dynamic proof). Snapshots A/B of the 45 tables unchanged. **Not claimed:** complete dynamic evidence of all four operations
  on all 45 tables. Pending: executable verification of the role attributes, own-row DELETE and own-row UPDATE through a direct `app_tenant` connection (a direct INSERT suite already exists), an explicit decision on the GRANT-only tables, HTTP
  surfaces outside the sweeps, F6 H3–H6. **`GAP-F19-RLS-IDOR-DEPTH` stays open; FASE 19 is not closed.** Details in `pending-register.md`.
  *[Update 2026-12-02: that pending list is dated. The role-attribute verification now exists and direct own-row DELETE / UPDATE have a suite and one run; whether the evidence suffices is still undecided. `GAP-F19-RLS-IDOR-DEPTH` stays open, FASE 19 is not
  complete, FASE 20 stays not eligible and `PRIVACY-GUARD` remains an independent blocker. Current open items: `pending-register.md`.]*
  *[Update 2026-12-04: "one run" and "not ... 16.15" in the update notes above are superseded for the baseline-profile RLS suites: `rls-own-row-direct`, `rls-insert-check`, `rls-sweep`, `multi-tenancy-rls` and `rls-ownership-catalog` also passed on PostgreSQL 16.15 in CI run `47258675141` (`cdc365d`), on the schema rebuilt by Drizzle,
  not the `db:migrate` wrapper schema. `rls-update-check` and `rls-select-delete-check` did not run there; F19, a negative control, repeatability and the sufficiency decision are not covered. `GAP-F19-RLS-IDOR-DEPTH` stays open, FASE 19 is not complete and FASE 20 stays not eligible.
  Record and limits: [pending-register.md](pending-register.md), `GAP-F19-RLS-IDOR-DEPTH`, "CI run on PostgreSQL 16.15".]*
  *[Update 2026-12-04, later: CI run `47360105854` (`069ebe7`, PostgreSQL 16.15) passed `rls-sweep` and `multi-tenancy-rls` as whole files after their D-3 / D-4 hardening; case-level compliance is `[INF]`. `GAP-F19-RLS-IDOR-DEPTH` stays open, FASE 19 is not complete and FASE 20 stays not eligible.
  Record, limits and pending items: [pending-register.md](pending-register.md), `GAP-F19-RLS-IDOR-DEPTH`, "Second PostgreSQL 16.15 CI log read".]*
  *[Update 2026-12-04, after `2662f76`: the baseline test-destination guard now requires the expected role name in the `TEST_*` URLs; CI run `47375765016` passed, and acceptance of the `pg-verify` URLs is `[INF]`. D-4 is not declared closed; `GAP-F19-RLS-IDOR-DEPTH` stays open, FASE 19 is not complete and FASE 20 stays not eligible.
  Record and limits: [pending-register.md](pending-register.md), `GAP-F19-RLS-IDOR-DEPTH`, "Baseline target guard hardened".]*
  *[Update 2026-12-04, D-2: a static review (nothing executed) recorded which assertions show a block in the RLS suites and which post-rollback snapshots are integrity checks only, with three low findings (H-1 to H-3). D-2 and H-3 are not declared closed; `GAP-F19-RLS-IDOR-DEPTH` stays open, FASE 19 is not complete and FASE 20 stays not eligible.
  Record: [pending-register.md](pending-register.md), `GAP-F19-RLS-IDOR-DEPTH`, "D-2 — static review".]*
  *[Update 2026-12-04, negative control: one run against four deliberately weakened policies, in a disposable copy and database, failed exactly the 23 predicted RLS cases (unmutated: 664/664). It covers 4 of 45 tables and not the F19-only suites. `GAP-F19-RLS-IDOR-DEPTH` stays open, FASE 19 is not complete and FASE 20 stays not eligible.
  Record and limits: [pending-register.md](pending-register.md), `GAP-F19-RLS-IDOR-DEPTH`, "Negative control against deliberately weakened policies".]*
  **2026-11-10 — full run on F19 (`COMUNICADO` by the owner; not executed by Claude):** two parallel runs (74/74 files, 1470 passed, 48 skipped, 0 failed each) and two serial runs (3/3 files, 31 passed, 0 failed each) —
  3,002 passed, 96 skipped, 0 failed, 154 file executions — on the uncommitted tree (HEAD `913ae6a`, 107-file manifest `1af266d8…5b59`, unchanged afterwards). Original outputs and exit codes are not preserved and the 48
  skips are not individually identified. Open: external read-only SQL, owner decisions (F6-APR-H3…H6, IMG-H3…H6, GRANT-only tables, HTTP surfaces without nominal tests), audits (dependencies, threat model, RBAC,
  mass assignment, workers, imports/exports, platform support), preservation in Git and a backup restore test. **FASE 19 is not complete.** Record: `pending-register.md`, `PG-VERIFY-FULL-RUN`.
  *(Estado a 2026-10-26; el estado vigente de `PG-VERIFY-FULL-RUN` y de `GAP-F19-RLS-IDOR-DEPTH` es el del registro: el primero cerrado solo para el árbol de esa fecha, el segundo ABIERTO.)*
  Closed with evidence on 2026-10-26: `GAP-F19-PARSE-UUID`, `GAP-F19-EMPTY-BODY`,
  `DEFECT-TZ-DEFAULT-UNSETTABLE`, `PG-VERIFY-FULL-RUN`, `DEFECT-INTEGRATION-STALE-TESTS`,
  `DEFECT-API-TEST-TYPECHECK`, `TEST-FLAKY-DEADLOCKS`, `GAP-F19-RLS-IDOR-DEPTH` (for the listed surfaces only),
  `OBS-DEV-CREDENTIAL-IN-SPEC` (rotation still advised).
- **FASE 19 status update, 2026-11-05 (isolated PostgreSQL 16.15 at `127.0.0.1:55460`, F19 profile).**
  - `GAP-F19-PARSE-UUID` — **closed with evidence, re-closed.** A defect the first closure missed was found and fixed: the
    SuperAdmin support guard read `:tenantId` before the UUID pipe could run, so a malformed id reached PostgreSQL (`22P02`/500) on
    `GET …/support/users`, `GET …/support/warehouses` and `PATCH …/support/warehouses/:id/status`. Now 400 in the standard envelope; proven
    over HTTP by `apps/api/test/security/platform-support-uuid.integration.test.ts` (7/7 passed, 1 file, 0 failures, as reported by the
    owner) plus 13 unit cases. Detail and remaining limits: [pending-register.md](pending-register.md#gap-f19-parse-uuid).
  - **Not changed by this update (still as recorded in the register):** `GAP-F19-EMPTY-BODY` stays closed *with its salvedad* (the exact
    `POST /platform/tenants/:id/suspend` route is not yet exercised over HTTP); `GAP-F19-RLS-IDOR-DEPTH` stays closed only for its
    listed surfaces, with the surfaces outside those sweeps still open; the rest of FASE 19 (RBAC review, mass-assignment and
    concurrency regression, dependency review) is not claimed as done. **This is not "FASE 19 complete".**
- **Owner decisions of 2026-10-26:** self-approval of price requests allowed for any
  `pricing.discount.approve` holder (ADR-0022 amendment); `base_price` confirmed as the exceptional
  trigger; UI spec closed with a delivered/deferred table and a tokens + blue block scheduled before
  FASE 22; FASE 22/23 redefinition approved and applied; notification coverage kept as is; serialized /
  lot-tracked sales out of MVP scope with HTTP 422 and no side effects (ADR-0039).
- **Next phase:** FASE 19, starting with the register's verification items.

### Narrative history (as of 2026-09-10, kept unchanged)

FASE 0–16 are completed and committed. FASE 15 is closed: the implementation is verified locally
(pg-verify 339/27/0) **and** the full path was validated end to end against the operator's real
n8n instance and a test Telegram destination in PROMPT 015-A (synthetic data, throwaway local
database, no production SaaS DB) — see
[integrations/n8n.md#real-validation--prompt-015-a](../integrations/n8n.md#real-validation--prompt-015-a).
PROMPT 015-B aligned the n8n dedupe-timestamp documentation.

FASE 16 is closed: `apps/web` now has the authenticated application foundation — same-origin API
transport, a centralised API client with normalised errors and single-flight 401 refresh/retry,
`getSession()`/permission helpers, the responsive app shell + navigation registry, reusable UI
primitives, and route-level loading/error/not-found boundaries — with the existing tenant/user
pages moved onto it and no functional-scope change. No backend, database, migration, n8n or
worker change; pg-verify unchanged at 339/27/0.

FASE 17 is closed: **43/43 frontend screens** delivered across F17-01…F17-14 against the existing
API contracts (frontend-only, no backend/DB/migration change). FASE 18 is closed: nine read-side
report modules (`/reports/*` + `/platform/summary`) plus the home dashboard, migration `0030` the
only schema change, commits `c79d93a`…`1a50133` (HEAD).

**Fase 5 QA campaign** (5A–5S) is a functional-QA pass over the completed system — not a
development phase, and not a source of functional commits. Run against `develop` HEAD `1a50133`
with an ephemeral local Postgres and a persistent QA tenant (`qa-tenant`) *[historical name of the September campaign; the active QA tenant of the current development database is `qa-dev-tenant` — see `pending-register.md`, `OBS-DEV-CREDENTIAL-IN-SPEC`, correction of 2026-10-30]*. 5L–5R covered returns,
exceptional pricing, import, administration, reports, platform lifecycle and the notification
path; **5R/5R-A** validated `event_outbox → Event Processor → n8n → Telegram` end to end
(2-layer idempotency, retry, dead-letter, replay); **5S** added a second tenant (`qa-tenant-2`)
for real cross-tenant/IDOR + RLS isolation testing (all cross-tenant access `404`, RLS denies),
the public QR resolver, a frontend page-load regression, and the remaining 5R checks
(retryable→dead-letter, suspended-tenant delivery). Open items are tracked as `GAP-F19-*`
(ParseUUID / additional RLS-IDOR), `GAP-NOTIF-RETRY-BACKEND`, `DEFECT-TZ-DEFAULT-UNSETTABLE`, a
UI/UX backlog, and two n8n-workflow corrections applied operator-side. The authoritative status is
each phase's final report.

**FASE 19 (Security Hardening & Testing) is the next phase to be started** (optionally preceded by
a UI/UX specification pass — `UI-UX-SPEC-001` — for the non-blocking frontend findings 5S deferred).
*(As of 2026-10-26: the UI/UX pass happened only partially — see "Work after FASE 18"; FASE 19 has
still not started. As of 2026-11-25: FASE 19 is in progress and not complete — see "Estado vigente".)*

No future phase has been started merely by defining its database schema or architecture. FASE 14
gave `event_outbox` (migrated since Prompt 03) its first application code — transactional publishing
from SALES and the Event Processor deployable. **FASE 15 closed the loop**: the Event Processor now
registers an n8n delivery handler (`apps/api/src/event-processor/n8n/`) that `POST`s each claimed
envelope to one generic n8n webhook over authenticated HTTPS — no schema change, no migration, no
new Postgres grant. The backend still stores **no** Telegram token and makes no direct Telegram
call — n8n owns the Telegram credential and all routing/composition (ADR-0012). With
`N8N_EVENTS_ENABLED=false` the handler is not registered and nothing is claimed, exactly as in
FASE 14 — this is the state the Fase 5 QA campaign leaves the local environment in. Selling
serialized / lot-tracked variants remains a pending explicit design (no approved
`order_items` ↔ `product_serials`/`product_lots` model, no serial/lot column on
`inventory_movements`) — it is not assigned to any phase yet.

**Deferred (owner decision):** a monetary refund registry for sales returns is **not** started —
returns remain product-only. See [future-refunds.md](future-refunds.md) for the current state, the
proposal and the open decisions.
