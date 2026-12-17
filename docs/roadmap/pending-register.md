# Pending-items register

**Baseline:** repository state verified on **2026-10-26** — branch `develop`, HEAD `2215f5d` at the
time of the first version (the documentation commit `7ca9b94` followed), clean working tree, 119
commits, **no upstream configured (nothing has ever been pushed)**. Updated the same day after the
owner's decisions on six items; each affected entry carries a *decided* banner.

*Note (2026-10-29) — the sentence "nothing has ever been pushed" above is historical and **no longer true**:* `develop` was pushed to
`origin` (GitHub) on 2026-10-29 with its whole history and the repository was then made public by the owner. HEAD was `9a53cc5` when this note was written; on 2026-10-30 (B4.11.5.10) it is `2db993f`, equal to `origin/develop`.
Consequence for the credential recorded in `OBS-DEV-CREDENTIAL-IN-SPEC`: see its update.

*Note (2026-10-28):* the `MIG-*` entries of section D were added later, on top of HEAD `2734363` (`develop`, 155 commits, still no
upstream); the baseline above is the 2026-10-26 one and was not re-verified.

*Note (2026-11-30) — current repository state `[V]` (read with `git`; the baseline above is historical):* branch `develop`, HEAD `0b770b3`,
56 commits ahead of the local ref `origin/develop` (the earlier push did happen; the current state of the remote was not verified with `fetch`; nothing is pushed automatically). The **code** of the `tools/pg-verify` hardening `PGV-HARDEN-A` (entry in section D) is **committed and integrated in `develop`** (last commit `0b770b3`); its evidence is unit and static only and the entry stays open. The **documentation** of Stage 1 of this regularization was incorporated in commit `553838f`; the synchronization of this register, `roadmap.md`, `CLAUDE.md` and `tools/pg-verify/README.md` with the integrated code (2026-11-30) is **not committed yet** (`git status`). **Phases:** FASE 19 is **in progress and NOT complete**; FASE 20 is **not started and not eligible** (entry criteria in
`roadmap.md`, "Cierre de FASE 19 y criterios de entrada a FASE 20"); no entry of this register is closed by the existence of a related commit. This register is the **single home** of pending items, test evidence, test
figures and their provenance, and commit references; `roadmap.md`, `CLAUDE.md` and the other documents link here instead of copying figures.
Where this register cites "a paragraph of `CLAUDE.md`" by title (for example "Static audit of the RLS coverage"), that paragraph now lives, unchanged, in `PROJECT-HISTORY.md` at the repository root.

*Note (2026-12-01) — repository state `[V]` (read with `git`; it supersedes the 2026-11-30 note above where they differ, and that note is kept as history):* branch `develop`, HEAD `97d423b2f4f41378fed3abd49ae534a441d58785`, 58 commits ahead of
the local ref `origin/develop` (no `fetch`). The synchronization that the 2026-11-30 note calls "not committed yet" **is committed** (`7cae976`). Two real `verify` runs of `PGV-HARDEN-A` are now recorded in its entry (section D): **2026-11-30 `FAIL`** and
**2026-12-01 `PASS`**; **the entry stays open**. The documentation update that records them was written before its own commit: `git status` / `git log` say whether it has been committed. `roadmap.md` ("Estado vigente") was synchronized afterwards, the same day, under a separate authorization.

*Note (2026-12-01, later) — repository state `[V]` (read with `git` at that moment; a snapshot, `git` is the source):* branch `develop`, HEAD `e4af8587054dcb17b79bac8ceb5c09a7476bbee4` (before the commit that records this note), 61 commits ahead of the **local** ref `origin/develop`. That number counts against a local tracking ref; the state of the remote was **not verified** (no `fetch`). Since the note above, `4b6b5e2`, `4874f43` (the local pre-push guard: see `PRIVACY-GUARD`) and `e4af858` were committed. The earlier note stays as history.

*Note (2026-12-03, after the history rewrite) — repository state `[V]` (read with `git`; a snapshot, `git` is the source):* branch `develop`, HEAD `caff8c82d0c9e3cc46a74c8497736ece632f786d` (before the commit that records this note), 96 commits ahead of the local ref `origin/develop` (`913ae6a`). The unpublished local commits were rewritten that day (record: `PRIVACY-GUARD`). **Every commit hash written in this register before this note is a pre-rewrite hash** unless it says otherwise; those that changed are listed in the [old-to-new map](../security/history-rewrite-map-2026-12-03.md). They are not substituted: the dated statements and the test evidence refer to the original commits. Nothing was pushed.

*Note (2026-12-03, after the publications) — repository state `[V]` (read with `git`; a snapshot, `git` is the source):* branch `develop`, HEAD `cdc365d4381c80d1bb977d90ae7af35cf7306366` (before any commit that records this note), equal to the local ref `origin/develop`; `git ls-remote origin` of 2026-12-04T03:29:28Z (2026-12-03 local) advertised only `HEAD` and `refs/heads/develop`, both at that commit. It supersedes, as a description of the present, the note above ("Nothing was pushed", 96 commits ahead): publications and CI runs are in `PUBLICATIONS-CI-20261203` (section D). No status changes with this note.

*Note (2026-12-03, after the fifth publication) — repository state `[V]` (read with `git`; a snapshot, `git` is the source):* branch `develop`, HEAD `53e9ac72ed80007d2ee7fac9243e1ffd45b7214f` (before any commit that records this note), equal to the local ref `origin/develop` and to the `refs/heads/develop` advertised by `git ls-remote origin` at 2026-12-04T03:57:42Z. The owner closed `MIG-CI-PGVERIFY-HANG` that day (its entry, section D). FASE 19 remains in progress and not complete.

*Note (2026-12-10, definitive local history rebuild planned, not done; local branch sequence of 2026-12-09 done):* the local commits made after `e059f7d` that were not published are to be rebuilt locally; they still carry their original hashes. What was already done, local only and read from Git `[V]`: on 2026-12-09 the local `develop` was renamed to a local ref that is not published, a new local `develop` was created at `b6d63c5`, one cherry-pick was applied (its result is `6b82ba2`), and `b34bec3` and `b0f7a3e` were added after it; the map describes this sequence and marks `b6d63c5` and `6b82ba2` as `n/a` instead of mapping them. **After the definitive rebuild, hashes of that range written in this register, the ADRs and the architecture documents will be pre-rewrite hashes**; resolve them then with the [old-to-new map](../security/history-rewrite-map-2026-12-10.md), which covers only that range. They will not be substituted: the dated statements and the test evidence refer to the original commits. Rebuilding does not authorize publishing: the restriction of ADR-0036 stays in force.

This register separates *implemented* work from *validated* work. An item is never closed here
without evidence a reader can re-run. It is the starting point for the FASE 19 audit; it does not
replace per-phase reports.

**Status vocabulary** (Spanish equivalents in parentheses):

| Status | Meaning |
| --- | --- |
| `open` (abierto) | Confirmed by evidence listed in the entry. |
| `to-verify` (por verificar) | Reported earlier, but not reproducible from the repo alone; needs a running stack, an operator, or a decision. |
| `fixed-pending-validation` (corregido pendiente de validación) | A change exists but has no re-runnable proof. |
| `closed-with-evidence` (cerrado con evidencia) | Closed, with evidence cited. |

**Evidence levels used below:** *static* = read from current source/docs; *runtime* = a command was
run on 2026-10-26; *notes* = recorded only in earlier session notes (the QA campaign's raw evidence
files are **not** in the repository — see `QA-EVIDENCE-PERSISTENCE`).

**Provenance legend (single, 2026-11-25).** Entries written or revised from 2026-11-25 on tag a claim with one of these labels where the origin matters; older
entries keep their original wording ("reported by the owner", `COMUNICADO`, `VERIFICADO`, …) and map as shown:

| Label | Meaning | Older wording that maps to it |
| --- | --- | --- |
| `[V]` | verified directly in a file, in Git or in primary evidence that was available when it was written | `VERIFICADO`, *static*, *runtime* (run by the assistant and its output read) |
| `[X]` | confirmed by an independent cross-review of the sources | — |
| `[C]` | **communicated by the owner**; no primary evidence (output, exit code) is preserved | `COMUNICADO`, "reported by the owner", "owner's run" |
| `[INF]` | inference from verified facts | `INFERENCIA` |
| `[NV]` | not verified | `NO VERIFICADO` |

Rules: a `[C]` result is **not** a reproducible proof and never closes a security control by itself; a related commit does not close an item;
test figures are recorded **only here** (other documents link to the entry); and an entry that says `IMPLEMENTADO` **and** `NO VERIFICADO` in real
execution is to be read as `fixed-pending-validation` — a change exists with no re-runnable proof: **still open, not validated, and it keeps blocking FASE 19 where the entry says so**. Entries closed by an owner decision (for example `F19-RBAC-002` in section J) are decisions, not evidence closures.

**Reading older labels.** The historical `closed-with-evidence` labels whose evidence is communicated by the owner `[C]` — for example F6 H1/H2 (`FINDING-F6-H2-APPROVAL-LOCK-ORDER` and the F6 entry above it) — mean **closed according to communicated evidence, not independently verified**. They are kept as written; this legend does not convert `[C]` into `[V]`, and it neither closes nor reopens any control.

Severity: **P1** blocks release / security-relevant, **P2** must be fixed before MVP, **P3**
improvement or limitation.

---

*Note (2026-12-16) — FASE 19 technical closure:* the owner's decision package of 2026-12-16 was implemented and verified on a disposable PostgreSQL 16.15. The status of every affected entry and its evidence are in **section L** (end of this register); where an entry below still says `open` for one of those items, section L supersedes it. FASE 19 formal closure (level F) is the owner's declaration.

## A. Security and robustness (FASE 19 candidates)

### GAP-F19-PARSE-UUID

- **Description:** a malformed UUID in a path parameter reaches PostgreSQL and surfaces as HTTP 500
  (`22P02`) instead of 400/404. 5S measured 10 of 11 critical `:id` endpoints failing this way.
- **Evidence:** *static* — `ParseUUIDPipe` appears **0** times under `apps/api/src`; `@Param('…Id')`
  appears **81** times across 22 controllers; no filter maps `22P02`. *notes* — the 5S probe.
  Not re-run against a live API in this pass.
- **Severity / risk:** P2. Not a cross-tenant exposure (5S: cross-tenant access returned 404), but it
  is an unhandled-error path on the whole API surface and noisy for monitoring.
- **Proposed phase:** FASE 19.
- **Dependencies:** none. Cheapest fix is one shared validation point, not 81 edits.
- **Acceptance:** every UUID path param rejects a malformed value with a deterministic 4xx; a test
  enumerates all routes with an id param; no PostgreSQL error text reaches a response or log at
  `error` level.
- **Status:** `closed-with-evidence` (2026-10-26, commit `7855019`). **Before** (real PostgreSQL, same suite): all 20 sampled
  routes answered **500** to a malformed UUID. **After:** all 20 answer **400** in the standard envelope with no database
  text, and a well-formed but unknown UUID still answers **404** (the pipe is not over-broad). `ParseUUIDPipe` is on all 81
  UUID path params in 22 controllers; `uuid-path-params.spec.ts` fails if a new `@Param` is added without it (`code` and
  `token` are the only documented exceptions, and are verified untouched). **Limits:** HTTP behaviour was exercised on 20
  tenant routes with an admin session; the other params rely on the source guard, and `/platform/*` routes were not
  exercised over HTTP. *(That last limit is lifted for the three curated support routes — see the 2026-11-05 update below.)*
- **Update 2026-11-05 (support routes; real HTTP on the isolated F19 PostgreSQL) — `closed-with-evidence`, re-closed.**
  - **Defect found while closing the limit above.** `ParseUUIDPipe` alone did not cover the three curated SuperAdmin support routes:
    `SupportSessionGuard` (`common/guards/support-session.guard.ts`) reads `:tenantId` straight from `request.params` and used it as a
    PostgreSQL parameter in `findActiveForAdminAndTenant`, and **guards run before pipes** — so a malformed tenant id reached the
    database (`22P02` -> HTTP 500) before the pipe could answer. No earlier test sent a malformed `:tenantId` to those routes.
  - **Fix.** The guard validates `:tenantId` with `isUUID` (the check `ParseUUIDPipe` uses) before the session lookup and answers
    `400 Validation failed (uuid is expected)` in the standard envelope; nothing else in the guard changed (a non-platform caller is
    still refused with 403 first, a route without `@RequireSupportSession` is unaffected). Unit coverage:
    `src/common/guards/support-session.guard.spec.ts` (13 cases; 53/53 together with the other guard specs and `uuid-path-params.spec.ts`).
  - **Evidence (HTTP).** `apps/api/test/security/platform-support-uuid.integration.test.ts` — **7 of 7 tests passed, 1 file, 0 failures**,
    run with the F19 profile (`test:integration:f19`) against the isolated PostgreSQL 16.15 at `127.0.0.1:55460`, database
    `saas_inventory_f19_test`. **Historical warning (2026-11-24):** the command `test:integration:f19` recorded here is, since commit `08bb9e8`
    (`F19-RESET-GUARD`), refused by the global setup before any connection, so this exact command can no longer be run against F19. For a non-destructive
    reproduction consult a `vitest.integration.f19.noreset*.config.ts`; as of this note none of them includes `platform-support-uuid.integration.test.ts`
    in its `include` (static reading), so reproducing it would need its own `noreset` config, which is not created here. The result below is unchanged.
    Routes: `GET /platform/tenants/:tenantId/support/users`, `GET …/support/warehouses`,
    `PATCH …/support/warehouses/:id/status`. Cases: `F19-UUID-01` malformed `:tenantId` -> 400 on all three routes with a live WRITE
    session (no PostgreSQL text, no side effect, session still usable); `-02` same with no session (400, not 403/500); `-03` anonymous
    callers still 401/403 before any identifier is read; `-04` malformed `:warehouseId` on the PATCH -> 400, nothing written or audited;
    `-05` both malformed -> 400, and a READ session on the write route keeps its 403; `-06` well-formed but unknown ids keep their
    answers (unknown tenant 403, unknown warehouse 404 — the validation is not over-broad); `-07` valid requests unchanged (READ session
    reads users and warehouses, WRITE session toggles the warehouse and restores it). Malformed values include non-UUID text, a
    truncated UUID, a UUID with a non-hex character and a URL-encoded SQL fragment.
  - **Provenance of the result.** The pass/fail counts above were reported by the owner from that run; the raw Vitest output is not
    stored in the repository (same limitation as `QA-EVIDENCE-PERSISTENCE`).
  - **Remaining limits (unchanged in kind).** The 78 other UUID path parameters rely on the source guard (`uuid-path-params.spec.ts`)
    and the earlier 20-route HTTP sweep; UUIDs in query strings, bodies and headers are outside this GAP. The other `/platform/*`
    routes with an id (`/platform/tenants/:id`, `…/admin-invitation[/resend|/revoke]`, `…/support-sessions`) are asserted to answer 400 to
    a malformed id by `ISO-SUP-09`, `ISO-ONB-07` and `ISO-SUP-27b` in `test/security/`, which belong to the F19 parallel run (its only
    failing files were `test/database/*`, corrected afterwards but not re-verified in this entry). *[Historical note, 2026-11-25: that sentence
    describes the F19 parallel run of 2026-11-05; the later run of 2026-11-10 is `[C]` with 0 failed (entry `PG-VERIFY-FULL-RUN`), without preserved
    output, so the correction of `test/database/*` is still `[NV]` here.]*

### GAP-F19-EMPTY-BODY *(ID created by this register; 5S recorded it without one)*

- **Description:** `POST /platform/tenants/:id/suspend` sent with `Content-Type: application/json`
  and an empty body returns 500 (Fastify's empty-JSON-body error is not mapped to a 4xx).
- **Evidence:** *notes* — 5S. *static* — no handler for the Fastify empty-body error was found in
  `apps/api/src`. Not reproduced here.
- **Severity / risk:** P2. Likely affects every bodyless POST action (`confirm`, `cancel`,
  `approve`, `dispatch`, …) when a client sends the JSON content type.
- **Proposed phase:** FASE 19. **Dependencies:** none.
- **Acceptance:** every bodyless POST action succeeds or returns 4xx with and without the JSON
  content type; one integration test per action class.
- **Reproduction (2026-10-26, real PostgreSQL, before the fix):** `Content-Type: application/json` with no body answered
  **500 `INTERNAL_ERROR`** (server log: `FastifyError: Body cannot be empty when content-type is set to 'application/json'`)
  on a bodyless action (`POST /orders/:id/cancel`) and on a body-requiring endpoint (`POST /customers`). Malformed JSON was
  already 400; `text/plain` is parsed by Fastify (not a 415).
- **Fix (commit `7855019`):** an empty/whitespace JSON body is read as "no body" (bodyless actions run; body-requiring
  endpoints still answer 400 `VALIDATION_ERROR`, nothing is silently accepted); Fastify `FST_*` 4xx errors (415, 413, …) are
  mapped to their real status with fixed messages instead of 500.
- **Status:** `closed-with-evidence` — after the fix the same 5 cases pass against real PostgreSQL. **Limit:** the exact
  route in the original report (`POST /platform/tenants/:id/suspend`, needs a platform session) was not exercised; it goes
  through the same parser.
- **Re-verification (no database, in-process):** `apps/api/src/common/http-body-parsing.spec.ts` (36 cases) runs the real
  `registerLenientJsonBody`, the real `ValidationPipe` options and the real `HttpExceptionFilter` in front of four stand-in
  handler classes — required DTO, all-optional DTO, bodyless action (the class of `suspend`; that handler has no `@Body()` and
  nothing in `src` reads `request.body`), multipart upload. Absent / empty / whitespace / `{}` / `null` / `[]` / scalar /
  malformed / `text/plain` / `application/xml` bodies: no 500, no handler side effect on a rejected request, optional DTOs and
  bodyless actions still accepted. The parser moved, unchanged, to `common/http/lenient-json-body.ts` (re-exported from
  `main.ts`) so it can be imported without the app's environment. **Still not run over HTTP:** the exact platform `suspend`
  route (needs PostgreSQL + a platform session) — add it to the `PG-VERIFY-FULL-RUN` pass.

### GAP-F19-RLS-IDOR-DEPTH

*[Update 2026-12-16: F19-only RLS suites run in the isolated harness — see section L.]*

- **Description:** the 5S isolation campaign covered 14 read and 10 mutate cross-tenant probes plus
  RLS checks, on `develop` at `1a50133` (2026-09-10). Everything added afterwards is **unprobed**:
  platform support sessions, platform tenant onboarding/invitations, `sales.orders.view_all` scope,
  tenant logos, order payments, bulk stock load, exports/PDF, bulk QR generation, Kardex report.
- **Evidence:** *notes* (5S result) vs *static* (migrations 0031–0050, 61 commits since `6fcfb79`).
- **Severity / risk:** P1 until probed — new surface in a multi-tenant system.
- **Proposed phase:** FASE 19. **Dependencies:** a disposable PostgreSQL + two tenants (see
  `PG-VERIFY-FULL-RUN`).
- **Acceptance:** per new endpoint, a cross-tenant read and mutate by real UUID returns 404; RLS
  denies the `app_tenant` role across tenants for every new table; results kept in the repo.
- **Added 2026-10-26:** the existing per-table isolation suite (`multi-tenancy-rls`) aborted for
  `categories` and `customers` because its fixtures are out of date, so even those two tables have no
  current isolation proof (`DEFECT-INTEGRATION-STALE-TESTS`).
- **Update 2026-10-26 (HTTP sweep):** the mandatory post-5S surfaces were probed over real HTTP against real PostgreSQL with
  two isolated tenants — **47 cases in 2 files** (`apps/api/test/security/`), matrix and method in
  [`docs/security/tenant-isolation-http-matrix.md`](../security/tenant-isolation-http-matrix.md). Surfaces: support sessions
  (ADR-0036), onboarding / invitations / revocation, `sales.orders.view_all`, order payments, bulk stock load, import jobs
  (state, results, downloads), exports (orders, customers, transfers, payments, product catalogue, Kardex), Kardex and
  inventory movements. **No cross-tenant read or write succeeded in any case**; every refused write was checked for side
  effects in the database. The sweep did find two defects (below), both reproduced, documented, fixed and covered by regression
  tests.
- **Update 2026-10-26 (seller-scope follow-up):** `POST /price-approvals` and `POST /sales-returns` (and return cancel) were swept
  with 23 further cases — four findings, fixed (`FINDING-SELLER-SCOPE-APPROVALS-RETURNS`); the reads of approvals/returns were then scoped by owner decision
  (`FINDING-APR-RET-READ-SCOPE`, ADR-0040) and the approver / warehouse workflows attacked with no defect
  (`FINDING-APPROVER-WAREHOUSE-WORKFLOWS`).
- **Update 2026-11-06 (STATIC audit of the RLS coverage — nothing was executed for it):** all 45 tables of `TENANT_TABLE_NAMES` are declared (statically) to carry a
  `<table>_tenant_isolation` policy `FOR ALL TO app_tenant` with the same `USING` / `WITH CHECK` (`tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid`)
  and FORCE RLS (migrations 0002–0013 + `0012` ALTER, 0022, 0039, 0048; shape also asserted statically by `src/database/tenant-isolation-static.spec.ts`).
  Isolation behaviour observed by operation in the tests that exist (results reported earlier by the owner; re-executed by nobody in this audit; it is behaviour observed in the test databases of those runs, not a check of the effective RLS state of any other database, which stays `[NV]` — precision added 2026-12-14):
  **SELECT 45/45** (`multi-tenancy-rls` 8 tables + `event_outbox` in `event-processor.integration.test.ts:333` + `rls-sweep` 36); **UPDATE (RLS, 0 rows) 34/45**
  (the other 11 — 10 sweep tables and `event_outbox` — give `app_tenant` no UPDATE privilege, so the GRANT, not RLS, blocks it); **DELETE (RLS, 0 rows) 12/45**
  (`tenant_logos` + 11 sweep tables; 31 more are refused by the missing GRANT with 42501 — not RLS evidence — and 2 have no test); **INSERT with a foreign
  `tenant_id` (`WITH CHECK`) 1/45** (`warehouses` only, `multi-tenancy-rls:278-287`, which asserts a rejection but not its SQLSTATE). The 25 sweep cases
  titled "moves its own rows to the other tenant" are **trigger evidence only** (`prevent_tenant_id_change`, `P0001`, fires before `WITH CHECK`) and are
  **not** counted as RLS `WITH CHECK` proof. **Gaps that keep the GAP open:** (1) INSERT `WITH CHECK` for 44 tables; (2) no live catalog assertion of the policy shape
  (`migrations.integration:124-156` only checks "RLS on, FORCE, ≥ 1 policy", so an extra permissive `TO app_tenant USING (true)` policy would not be caught
  at runtime); (3) the attributes of `app_tenant` (not superuser, no `BYPASSRLS`, not the table owner) are printed by pg-verify but never asserted;
  (4) RLS `WITH CHECK` on UPDATE is unobservable through `app_tenant` while the trigger exists; (5) the `event_outbox` SELECT assertion does not require a
  non-empty result. HTTP cross-tenant probes (404) are application + RLS combined and are not counted as RLS evidence. Proposed minimal tests are in the
  audit report of this date; none is implemented.
- **Update 2026-11-06 (STATIC reconciliation of DELETE and design of the INSERT `WITH CHECK` tests — nothing executed, nothing implemented):**
  *DELETE, reconciled name by name against the migrations' `GRANT … DELETE` (12 tables) and the tests.* No `BEFORE DELETE` / `INSERT` trigger exists
  (`prevent_tenant_id_change` is `BEFORE UPDATE` only), so no table is "DELETE protected by trigger".
  **RLS evidence, 0 rows (12):** `tenant_logos` (`multi-tenancy-rls:251-255`); from `rls-sweep` `role_permissions`, `user_roles`, `user_location_assignments`,
  `category_attributes`, `product_images`, `inventory_transfer_items`, `import_mapping_templates`, `carts`, `cart_items`, `order_items`, `idempotency_keys`.
  **Refused with `42501` for lack of GRANT — not RLS evidence (31):** `multi-tenancy-rls`: `warehouses`, `categories`, `brands`, `customers`, `users`,
  `tenant_settings`; `rls-sweep`: `roles`, `locations`, `attribute_definitions`, `attribute_options`, `suppliers`, `tenant_price_policies`, `products`,
  `product_variants`, `product_serials`, `product_lots`, `product_price_history`, `qr_codes`, `inventory_balances`, `inventory_movements`, `inventory_transfers`,
  `inventory_transfer_receipts`, `inventory_transfer_receipt_items`, `import_jobs`, `import_job_rows`, `orders`, `order_payments`, `price_approvals`,
  `sales_returns`, `sales_return_items`, `audit_log`. **No DELETE test (2, no DELETE grant either):** `auth_refresh_tokens`, `event_outbox`. 12 + 31 + 2 = 45;
  the earlier totals stand (an intermediate chat summary said "8 deletable" for the 25-table group; it is 6 — `category_attributes`, `product_images`,
  `inventory_transfer_items`, `import_mapping_templates`, `carts`, `cart_items` — the other 5 sweep DELETEs belong to the no-UPDATE group and `order_items`).
  *INSERT design (to be implemented later):* `app_tenant` holds INSERT on all 45 tables (migration `GRANT`s) and no INSERT trigger exists, so a `42501` on
  INSERT can only come from `WITH CHECK`, but the test must still prove it: explicit per-table builders (not `jsonb_populate_record`, which yields NULL instead of
  defaults, cannot assign generated columns such as `customers.display_name`, and would copy unique values), one valid row shape per table built from the
  twin-tenant fixtures of `rls-sweep` plus spare parents for the pair-unique tables (`role_permissions`, `user_roles`, `user_location_assignments`,
  `category_attributes`, `inventory_balances`, `price_approvals`) and two extra fresh tenants for the singletons (`tenant_settings`, `tenant_logos`,
  `tenant_price_policies`); positive control = tenant A inserts its own row (rolled back); negative control = the same shape built from tenant B's parents,
  executed under A's context, must raise `42501` **and** carry the table name in the error (a missing GRANT raises `42501` without it — to be confirmed
  dynamically), with B's rows read back unchanged; extra cases: no tenant context, and `tenant_id = NULL` for the mixed-scope `audit_log` / `event_outbox`; an
  exhaustiveness check against `TENANT_TABLE_NAMES` plus a catalog assertion of the INSERT privilege. No triggers are disabled and no grant or policy changes.
- **Implemented statically 2026-11-06 — NOT executed, no result recorded:** new files `apps/api/test/database/rls-insert-check.integration.test.ts`,
  `apps/api/test/database/rls-fixtures.ts` (`insertRow` / `Seeded` / `seedTenant` moved verbatim out of `rls-sweep.integration.test.ts`, which now imports
  them — its expectations and logic are unchanged — plus `seedSpares` and `seedBareTenant`) and `apps/api/vitest.integration.f19.noreset.rls-insert.config.ts`
  (profile `f19` forced, `global-setup-noreset.ts` instead of the destructive `globalSetup`, `setup-guard.ts` kept, `include` = this suite only, no
  `mergeConfig`). **45 explicit builders** (`BUILDERS`), one valid row shape per tenant-owned table. Per table: POSITIVE (own tenant, 1 row), CONTROL (the
  foreign-shaped row is valid under its own tenant), NEGATIVE foreign `tenant_id` and NEGATIVE no-context (both must be `42501` **and** carry the table name,
  with both tenants' rows re-read unchanged through the migrator), and NULL `tenant_id` for `audit_log` and `event_outbox`; 182 table cases (45 × 4 + 2) + 5 guards (one
  builder per table; INSERT privilege on all 45; no INSERT trigger; builders vs `information_schema`; bare-tenant fixtures). Every insert runs in a
  transaction that always ends in a rollback (a sentinel after the statement), so no row can be committed even if a policy were missing. Special cases:
  singletons `tenant_settings`, `tenant_logos`, `tenant_price_policies` use two fresh tenants; the pair-unique tables (`role_permissions`, `user_roles`,
  `user_location_assignments`, `category_attributes`, `inventory_balances`, `price_approvals`, `cart_items`, `order_items`, `inventory_transfer_items`,
  `inventory_transfer_receipts`, `inventory_transfer_receipt_items`, `sales_return_items`, `import_job_rows`) use spare parents or distinct pairs; `qr_codes` codes are
  unique across tenants and runs; `customers.display_name` is never assigned. **Limitations / open points until it is run:** the attribution of the refusal
  to RLS relies on the error carrying `table_name` (documented server/driver behaviour, unconfirmed here); constraints the builders do not know of
  would surface as a failing POSITIVE/CONTROL case, not as a false pass. **Not counted as evidence:** `WITH CHECK` on INSERT stays proven for 1/45 tables
  (`warehouses`) and `GAP-F19-RLS-IDOR-DEPTH` stays **open** until the suite passes; FASE 19 is not closed.
- **Static final review of the INSERT suite, 2026-11-06 — read-only inspection; nothing was executed, no connection opened, no result exists.** Reviewed:
  `rls-insert-check.integration.test.ts`, `rls-fixtures.ts`, `vitest.integration.f19.noreset.rls-insert.config.ts` and the sweep refactor. Confirmed by
  inspection: every case ends in a rollback through a sentinel thrown only after the statement (any other error is classified `refused` and fails
  `expectRls`); all 45 builders match `TENANT_TABLE_NAMES` (runtime guard); no migration defines a trigger other than `BEFORE UPDATE` (so the "no INSERT
  trigger" guard is consistent with the SQL files); the unique keys the builders touch are per-tenant, except `qr_codes.code` and
  `auth_refresh_tokens.token_hash`, which carry a per-attempt unique suffix; the F19 config replaces `globalSetup`, keeps `setup-guard.ts` and includes only this
  suite. **Findings (none fixed — review only):** (1) low — no guard proves the migrator-side `snapshot()` can actually see rows (a non-vacuity check, e.g. `n > 0`
  for a seeded table, is missing; the inference that it does rests on the seeds succeeding without a tenant context); (2) low — the `information_schema` guard
  checks missing required columns but not builder keys that are not columns; (3) informational — `tenantId.slice(0, 8)` is NOT a discriminator (UUIDv7 prefix =
  timestamp), harmless only because the per-attempt `u` is unique; the A/B spare rows share the same `tag`, harmless only because their keys are per-tenant.
  **Only a run can confirm:** `table_name` present on RLS `WITH CHECK` errors and absent on GRANT errors; that no unknown constraint (e.g. on `order_payments`,
  `carts`) rejects a builder; that `= ANY(${TENANT_TABLE_NAMES})` binds as intended; lint and typecheck of the new files. This is a static review, not a validation:
  INSERT `WITH CHECK` stays proven for 1/45, `GAP-F19-RLS-IDOR-DEPTH` stays **open**, FASE 19 is not closed.
- **Guard corrections and execution attempt, 2026-11-06 (by Claude in this session).** Corrected in `rls-insert-check.integration.test.ts` (builders untouched):
  (1) non-vacuity — `beforeAll` stops the suite if the migrator sees no `users` of A/B, and the fixtures guard asserts `snapshot('users', A|B).n > 0`;
  (2) the `information_schema` guard now also rejects any builder key that is not a column of its table (required/generated checks kept). Not linted or compiled.
  **Execution: NOT performed.** Command `npx.cmd vitest run --config vitest.integration.f19.noreset.rls-insert.config.ts` (with `TEST_DB_PROFILE=f19`) was
  started; `global-setup-noreset.ts` → `assertTestDatabaseTargets` refused with `TargetGuardError: TEST_MIGRATOR_DATABASE_URL is required in the f19 profile and
  is not set`. Nothing connected; 0 files, 0 tests ran; no scenario (POSITIVE/CONTROL/NEGATIVE/NULL/guards) has a result. The six `TEST_*_DATABASE_URL`
  variables are not visible to the assistant's shell (same as earlier F19 runs); they were not searched for or set. INSERT `WITH CHECK` stays 1/45.
- **First run of the INSERT suite (executed by the owner on the F19 instance; results as reported to the assistant — not executed by Claude) and the correction
  of the attribution criterion, 2026-11-06.** Result: 1 file failed; 187 tests, **95 passed, 92 failed**, 2.32 s. Only one failure was seen in detail:
  `audit_log` NEGATIVE `tenant_id = NULL` → SQLSTATE `42501`, a message naming the row-level-security violation for `audit_log`, `table_name` **undefined**.
  The split 95 = 45 POSITIVE + 45 CONTROL + 5 guards and 92 = 45 foreign + 45 no-context + 2 NULL is an **inference from the counts, not a confirmed list**.
  **Correction:** the earlier statements in this entry that RLS `WITH CHECK` errors carry `table_name` ("documented behaviour") were wrong — superseded.
  `expectRls` no longer requires `table_name`: it asserts `42501` and no constraint name, and RLS attribution rests on exclusion (INSERT granted on all 45 —
  guard; no INSERT trigger — guard; the same row valid under its own tenant — CONTROL/POSITIVE). It also logs `table_name`, `routine`, `file:line` and the
  message of every refusal (recorded, not asserted; the message is localised). Applied in the test only; **not re-run, not linted/compiled** — pending a new owner
  run, until which **no INSERT `WITH CHECK` case counts as RLS evidence beyond the single seen `audit_log` NULL case** (by message + exclusion) and coverage
  stays 1/45. POSITIVE/CONTROL/guards passing show valid builders and no GRANT/trigger/integrity explanation, not isolation by themselves.
- **INSERT `WITH CHECK` evidence recorded — 45/45, 2026-11-06 (run by the owner on the isolated F19 instance; NOT executed by Claude).**
  `apps/api/test/database/rls-insert-check.integration.test.ts` via `vitest.integration.f19.noreset.rls-insert.config.ts`: **Test Files 1 passed (1), Tests 187
  passed (187), 0 failed, start 12:59:52, duration 2.36 s** (the earlier 95/92 run is superseded by this one after the `expectRls` correction above).
  Composition: 45 POSITIVE + 45 CONTROL + 45 NEGATIVE foreign + 45 NEGATIVE no-context + 2 NULL (`audit_log`, `event_outbox`) + 5 suite guards. **Coverage of INSERT
  `WITH CHECK` with a foreign `tenant_id`: 1/45 → 45/45**, under the criterion in force: `expectRls` asserts SQLSTATE `42501` and no constraint name (not
  `table_name`, which PostgreSQL does not provide for RLS violations); the RLS attribution rests on the guards (INSERT granted on all 45, no INSERT trigger) and on
  CONTROL (the same row is valid under its own tenant). The relevant evidence is the NEGATIVE cases with their controls; POSITIVE, CONTROL and the guards are
  not direct isolation proofs. `table_name`/`routine`/`file:line`/message are logged as diagnostics, not approval conditions; the owner did not share that output,
  so the diagnostic values of the 187 cases were **not inspected**. **Still open in `GAP-F19-RLS-IDOR-DEPTH` (so it stays open and FASE 19 is not complete):**
  independent UPDATE `WITH CHECK` evidence (separate from the `prevent_tenant_id_change` trigger); a live catalog assertion of the policy shape; verification of the
  security attributes of the roles (`app_tenant` etc.); a non-vacuous `event_outbox` SELECT assertion; DELETE for `auth_refresh_tokens` / `event_outbox`; and every
  other item already registered here.
- **Consolidation of the per-operation RLS evidence, 2026-11-06 (results run and reported by the owner on the isolated F19 instance `127.0.0.1:55460`; NOT executed by
  Claude — this entry is documentation only. Claude's own attempt to run the SELECT/DELETE suite was refused by the destination guard: `TEST_MIGRATOR_DATABASE_URL`
  unset in its shell, 0 tests, nothing connected).** ~~All suites use `f19_admin` (superuser) + `SET ROLE app_tenant`; none is a direct connection~~ **— CORRECTED
  2026-11-06 by the static audit of the connection types: that sentence was wrong for three suites; see the entry "Correction — connection types and coverage" below.**
  | Operation | Suite | Result (owner) | Dynamic RLS evidence | Not RLS evidence / not covered |
  |---|---|---|---|---|
  | INSERT `WITH CHECK` | `rls-insert-check` | 187/187 | 45/45: foreign `tenant_id` and no context refused (`42501`, no constraint name) + `NULL` for `audit_log`/`event_outbox` | POSITIVE/CONTROL/guards (valid builders, GRANT/trigger ruled out) — not 187 independent isolation proofs |
  | UPDATE `WITH CHECK` | `rls-update-check` | 186 = 138 passed + 48 skipped, 0 failed | 33 tables with UPDATE on `tenant_id`: DYNAMIC (trigger silenced, replica mode) A→B refused `42501`; CONTRAST (trigger active) `P0001` + trigger message | 12 tables without UPDATE on `tenant_id` (`audit_log`, `event_outbox`, `idempotency_keys`, `inventory_movements`, `inventory_transfer_receipt_items`, `inventory_transfer_receipts`, `order_items`, `order_payments`, `product_lots`, `role_permissions`, `user_location_assignments`, `user_roles`): GRANT only; LEGIT/CONTROL |
  | SELECT | `rls-select-delete-check` | 44/44 (whole suite) | `event_outbox`, `audit_log`: A and B each see exactly their 2 own rows, none of the other tenant's, no global `NULL` rows; no-context SELECT empty on 7/7 (`categories`, `brands`, `customers`, `users`, `tenant_settings`, `tenant_logos`, `event_outbox`); superuser sees the control rows (non-vacuous) | no-context SELECT only on those 7 tables; the other tables' SELECT isolation rests on earlier evidence (static audit 45/45 SELECT) |
  | DELETE | `rls-select-delete-check` | (same 44/44) | 12 tables with DELETE for `app_tenant` (`category_attributes`, `cart_items`, `carts`, `idempotency_keys`, `import_mapping_templates`, `inventory_transfer_items`, `order_items`, `product_images`, `role_permissions`, `tenant_logos`, `user_location_assignments`, `user_roles`): A cannot delete B's rows (B intact); positive control: A deletes its own (B intact) | `auth_refresh_tokens`, `event_outbox`: `42501` is **GRANT**, not RLS; the other 31 tables without DELETE: no dynamic DELETE evidence |
  | Structural | catalog checks (reported) | — | 45/45 RLS enabled + FORCE; each with an `app_tenant` `FOR ALL` policy on `app.tenant_id` | structural; does not replace dynamic proof |
  **Rollback/integrity:** the UPDATE and SELECT/DELETE suites compared the A/B snapshots of the 45 tables with the initial state — identical; no persistent change from
  the transactional fixtures (the committed twin tenants of each suite are kept by design, not cleaned). (Connection types: see the correction entry below.)
  *[Update 2026-12-02: a snapshot taken after a rollback shows only that nothing persisted; it does not show that a statement was blocked. The evidence of blocking is the SQLSTATE in `rls-update-check` and the counts read inside the transaction in
  `rls-select-delete-check`.]*
  *[Update 2026-12-04: for `rls-select-delete-check`, "counts read inside the transaction" applies to the FOREIGN DELETE cases, not to the DELETE without privilege — see H-2 in "D-2 — static review" below.]*
  **Criteria of `GAP-F19-RLS-IDOR-DEPTH` (state):** *demonstrated* — INSERT `WITH CHECK` 45/45; UPDATE `WITH CHECK` dynamic on the 33 reachable tables; DELETE
  isolation dynamic on the 12 tables with the privilege; SELECT isolation on the suite's tables (mixed-scope and no-context); structural policy/FORCE shape of 45/45
  (reported); the HTTP sweeps already recorded elsewhere in this register, for their listed surfaces only. *Partial* — UPDATE (12 tables) and DELETE (31 tables) are protected
  only by missing GRANT (a defensible design, but not an RLS proof, and a future GRANT would remove that protection without a failing test); SELECT dynamic proof is
  not per-table for all 45 in a single suite. *[Correction 2026-12-02: of the 12 UPDATE tables, `order_items` is not protected only by a missing GRANT: it holds a column-level UPDATE. The 12 is the count without UPDATE on `tenant_id`.]* *Pending* — verification of the security attributes of the roles (`app_tenant` not superuser, no `BYPASSRLS`, no
  memberships) as an executable assertion; own-row UPDATE and own-row DELETE through a direct `app_tenant` connection (INSERT is already direct — see the correction entry); an owner decision on whether the GRANT-only tables
  need a guard that fails if a GRANT is added; HTTP surfaces outside the sweep (PDF exports, product images / QR management / roles-users admin, other reports,
  repeated-run stability); F6 H3–H6. **Not claimed:** that the 45 tables have complete dynamic evidence for SELECT, INSERT, UPDATE and DELETE. **State: `GAP-F19-RLS-IDOR-DEPTH`
  stays OPEN; FASE 19 is NOT closed.**
- **Traceability matrix and role/RLS/privilege facts, 2026-11-06 (documentation only; results owner-supplied, nothing executed by Claude).**
  Full per-table matrix (45 tables from `TENANT_TABLE_NAMES`, with suite and evidence class per operation) in
  [tenant-isolation-http-matrix.md](../security/tenant-isolation-http-matrix.md#database-level-rls-traceability-matrix-fase-19-gap-f19-rls-idor-depth--open-2026-11-06).
  *Reported by the owner (catalog queries run by the owner):* `app_tenant` — `rolcanlogin=true`, `rolsuper=false`, `rolbypassrls=false`, `rolinherit=true`, `rolcreaterole=false`,
  `rolcreatedb=false`, no additional memberships (migration `0000` declares no attributes: observed defaults, not declared, and no automated assertion exists — still pending);
  45 tenant tables, RLS enabled 45/45, forced 45/45, 0 pending; privileges of `app_tenant`: SELECT 45/45, INSERT 45/45, UPDATE on `tenant_id` 33/45, DELETE 12/45.
  *Suites (owner's runs):* INSERT `rls-insert-check` 187/187 (45 POSITIVE + 45 CONTROL + 45 NEGATIVE foreign + 45 NEGATIVE no-context + 2 `NULL` + 5 guards; only the NEGATIVE cases are
  isolation evidence); UPDATE `rls-update-check` 138 passed / 48 skipped — dynamic on 33 tables via `session_replication_role = replica` (RLS `42501`), CONTRAST with the trigger `P0001`,
  12 exclusions by privilege (attribution limit: replica mode is a superuser device to separate RLS from `prevent_tenant_id_change`; a direct `app_tenant` login cannot reproduce it);
  SELECT/DELETE `rls-select-delete-check` 44/44 — A/B own/foreign/global rows on `event_outbox` and `audit_log`, no-context SELECT empty on 7 tables, DELETE foreign-refused + own-deleted on
  12 tables; `auth_refresh_tokens` and `event_outbox` DELETE `42501` = GRANT, not RLS; the other 33 tables have no DELETE privilege (GRANT only, no dynamic RLS evidence).
  *[Correction 2026-12-02: "the other 33 tables" should read "the other 31": 33 is the total without DELETE, including the two tables just named.]*
  *Traceability result:* every table has an INSERT trace (I) and a SELECT trace (S1 `rls-sweep` for 36, S2 `multi-tenancy-rls` for 8 incl. `auth_refresh_tokens`, S3 for `event_outbox`);
  no table lacks a SELECT trace; `event_outbox` has the S3 one and the direct-connection read in `event-processor.integration.test.ts:333` (already cited in the static audit above — see the correction
  entry for what it does and does not prove); S1/S2 results were not re-verified in this pass.
  **Limitations kept:** U and S3 use `f19_admin` + `SET ROLE app_tenant`; S1, S2 and I connect directly (see the correction entry); dynamic UPDATE-by-`WITH CHECK` only 33 tables; dynamic DELETE only 12 tables;
  SELECT evidence is spread over several suites; structural evidence is not dynamic proof. **Still pending:** executable assertion of the `app_tenant` attributes; own-row DELETE and own-row UPDATE
  through a direct connection (see the correction entry); decision on the GRANT-only tables; F6 H3–H6 (and the H3–H6 naming discrepancy noted on 2026-11-06 — `[NV]`: the note that this sentence cites was not found in this register on 2026-11-25; the meaning of each H3–H6 label is now in the entry `H3-H6-LABELS`). **`GAP-F19-RLS-IDOR-DEPTH` stays OPEN; FASE 19 is NOT closed.**
- **Correction — connection types and coverage, 2026-11-06 (documentation only, from a static read of the five suites and `helpers.ts`; nothing executed by Claude; run results remain the owner's).**
  *Connection types (fact in code).* **S1** `rls-sweep`, **S2** `multi-tenancy-rls` and **I** `rls-insert-check` connect **directly** with `getAppTenantClient()` (`TEST_APP_TENANT_DATABASE_URL`;
  I at `runInsert` → `appTenant.begin`). **U** `rls-update-check` and **S3** `rls-select-delete-check` use `f19_admin` with `SET LOCAL ROLE app_tenant` (U needs a superuser for `session_replication_role = replica`).
  The direct suites do **not** assert `current_user` inside the session: that the role is `app_tenant` is **inferred** from the URL that `target-guard.ts` requires to name `app_tenant`.
  *[Correction 2026-12-02 (static read of the current code): **I does assert identity** — `rls-insert-check` checks `current_user` and `session_user` inside `runInsert` (lines 229-235). **S1 and S2 do not**; for them the role is only inferred from the URL.
  `target-guard.ts` checks the URL user name in the `f19` profile (`assertF19Url`) but **not** in the baseline profile (`assertBaseline`); under `pg-verify` the URL names `app_tenant` because the harness builds it that way.]*
  *UPDATE.* Direct, negative only (foreign rows → 0 rows, snapshot unchanged): S1 **26** tables with UPDATE privilege (25 whole-table + `order_items`, column-level only) and S2 **8** tables (7 `cases` +
  `auth_refresh_tokens`) = **34**; neither has a positive own-row UPDATE. S1's "move own rows to the other tenant" case is `P0001` (trigger), not RLS `WITH CHECK`. Suite **U** is a different count:
  **33** tables with UPDATE on `tenant_id`, dynamic `WITH CHECK` (`42501`, trigger silenced) vs trigger-active contrast (`P0001`), via `SET ROLE`. 34 (direct, foreign UPDATE 0 rows) and 33 (U, `tenant_id` change) are not the same set or the same property.
  *[Correction 2026-12-02: "snapshot unchanged" applies to **S1 only**. S2's foreign UPDATE asserts an affected-row count of 0 and does **not** read the row back as tenant B after the UPDATE.]*
  *DELETE.* S1: **11** tables with DELETE, foreign DELETE → 0 rows, no positive own-row DELETE; its other tables prove `42501` (GRANT). S2: `tenant_logos` foreign DELETE → 0 rows; `warehouses`, `categories`,
  `brands`, `customers`, `users`, `tenant_settings` → `42501` (GRANT). S3 (via `SET ROLE`): **12** tables, foreign DELETE refused with the target intact **and** positive own-row DELETE with the other tenant intact — the only own-row DELETE
  control anywhere. [Update 2026-12-02: S3 is no longer the only own-row DELETE control; see "Direct own-row and no-context UPDATE / DELETE" below.] `auth_refresh_tokens` and `event_outbox` → `42501` (GRANT, S3-D). The 33 tables without DELETE give no independent dynamic RLS evidence.
  *INSERT.* I is a **direct** connection over 45 tables (the "direct-login suite for INSERT" is **not** pending); S2 also covers a foreign-tenant INSERT on `warehouses`.
  *Structural catalog assertion (already executed — not a general pending item).* U (`STRUCTURAL` block) and S3 query `pg_policy`/`pg_class` for the 45 tables. U asserts: RLS enabled and forced; exactly one policy applies to
  `app_tenant` or PUBLIC; `polcmd = '*'`; not PUBLIC; `WITH CHECK` present; `WITH CHECK` text identical to `USING`; the `WITH CHECK` text *contains* `app.tenant_id`. S3 asserts the same except the `WITH CHECK` points
  (it checks `USING` contains `app.tenant_id`). **Not validated:** the full expression (the `nullif(...)::uuid` form, the comparison with the `tenant_id` column), restrictive vs permissive, policies of roles other than `app_tenant`.
  The earlier "live policy-catalog assertion" pending items (above) are therefore superseded in part: the shape check exists; a full-expression check does not.
  *`event_outbox` trace.* The register already cited `event-processor.integration.test.ts:333` (static audit). That test connects **directly as `app_tenant`**, seeds one event per tenant and asserts that A's `select tenant_id from event_outbox`
  contains only A's rows and none of B's — an isolation read, but it does not assert A sees any row (the `every(...)` is vacuous on an empty result) and has no global (`NULL`) rows. It is different from the processor's own claim read
  (`app_event_processor` role, same file ~lines 319-326), which is not tenant isolation evidence. The mixed-scope own/foreign/global proof for `event_outbox` is S3 (via `SET ROLE`).
  *Pending (replaces the earlier wording).* Own-row **DELETE** through a direct `app_tenant` connection; own-row **UPDATE** through a direct `app_tenant` connection; optionally an explicit `current_user = 'app_tenant'` assertion in S1, S2 and I
  (only if the owner decides to strengthen that guarantee); full-expression check of the policy text (optional). **Retired as pending:** a direct-connection INSERT suite. **`GAP-F19-RLS-IDOR-DEPTH` stays OPEN; FASE 19 is NOT closed.**
  *[Update 2026-12-02: the in-session `current_user` assertion is missing in **S1 and S2 only**, not in every direct suite (I has it). Own-row UPDATE / DELETE through a direct connection: see "Direct own-row and no-context UPDATE / DELETE" below.]*
- **Full run of 2026-11-10 (`COMUNICADO`, pointer).** Four phases on F19 reported green (3,002 passed, 96 skipped, 0 failed; 154 file executions); full record, corrections and open items in the
  entry "Update 2026-11-10" of `PG-VERIFY-FULL-RUN`. It adds results for `rls-sweep`, `multi-tenancy-rls` and the HTTP `isolation-*` suites on F19, but as communicated figures without the original outputs. It does **not**
  decide the open items of this GAP (owner decisions, GRANT-only tables, HTTP surfaces without nominal tests, external SQL, F6/IMG H3–H6): **`GAP-F19-RLS-IDOR-DEPTH` stays OPEN; FASE 19 is NOT complete.**
- **Sub-status of the HTTP sweep (not the status of this GAP):** `closed-with-evidence` `[C]` — closed according to figures communicated by the owner, not independently verified (see the next bullet) — **for the listed HTTP surfaces and the stated probes only.** Not covered, and therefore still
  open under FASE 19: PDF exports, product images / QR management / roles-users admin / other reports,
  repeated-run stability. **This is not "tenant isolation validated" for the whole system, and FASE 19 is not complete.**
  *[Update 2026-12-02: the list of uncovered surfaces is partly out of date — see "Reconciliation of 2026-12-02" below. The text is kept as written.]*
- **Status of `GAP-F19-RLS-IDOR-DEPTH` as a whole (2026-11-25): `open`.** Its open items are the ones listed above (role attributes as an executable assertion, own-row UPDATE/DELETE through a direct
  connection, decision on the GRANT-only tables, HTTP surfaces outside the sweep, F6 H3–H6, a formal decision on whether the evidence suffices). All the RLS and HTTP figures in this entry are `[C]`
  (run by the owner, no primary output preserved) except where a line says that the assistant ran or read something.
  *[Update 2026-12-02: "role attributes as an executable assertion" is no longer missing, and some figures now have preserved output — see "Reconciliation of 2026-12-02" below. The status stays `open`.]*
  *[Update 2026-12-02: a direct own-row UPDATE / DELETE test now exists and has one recorded run — see "Direct own-row and no-context UPDATE / DELETE" below. The formal status is unchanged: `open`.]*
- **Reconciliation of 2026-12-02 — existing code and the preserved run of 2026-12-01** (documentation only: no test, lint, typecheck or database was run for it; nothing above is deleted; **no status changes**).
  - **`app_tenant` role assertion `[V]` (code, `git log`).** `apps/api/test/database/app-tenant-role-guard.ts`, `collectAppTenantRoleProblems` (added in `0144876`, 2026-11-13), reads the catalog and reports: the role not existing; a value other
    than expected for `rolcanlogin`, `rolsuper`, `rolbypassrls`, `rolinherit`, `rolcreaterole`, `rolcreatedb`; any direct membership (`pg_auth_members`); any effective membership (`pg_has_role … 'MEMBER'`). It has three consumers, each expecting no
    problem: `rls-insert-check`, `rls-update-check` and `rls-select-delete-check`. *[Update 2026-12-02: since `741e50a` (`77cceea` before the history rewrite), `rls-own-row-direct` is a fourth consumer.]* This **supersedes** the earlier statements of this entry that the attributes are never asserted or that the executable assertion is pending (the static audit, the
    consolidation and the traceability bullets of 2026-11-06, and the 2026-11-25 status). **Limits:** it does **not** check that `app_tenant` owns no table, nor `rolreplication`; migration `0000` still declares no attributes. *[Update 2026-12-02: the guard is unchanged; ownership is now checked by a separate suite, rls-ownership-catalog — see "Catalog ownership check" below.]*
  - **Source of the run figures `[V]`** (read by the assistant on 2026-12-02 from the preserved output, **outside the repository**, not reproducible from it): the 2026-12-01 `verify` run recorded in `PGV-HARDEN-A`, "Real runs"
    (`C:\Users\<you>\Documents\saas-inventory-evidence\pgv-harden-a-postcommit-20261201-121028\`): HEAD `97d423b` with a clean tree (preflight), embedded **PostgreSQL 18.4**, baseline profile, one run, exit code 0; parallel phase **71/71 files,
    1282/1282 tests**; serial phase **3/3 files, 31/31 tests**. Between `97d423b` and `1a9e758`, under `apps/api` and `database`, only the HTTP error filter, its spec and two support suites changed (`git diff --name-only`).
  - **SHA-256 baseline taken on 2026-12-02** (read-only; nothing was written in that directory). The directory held no hash manifest, so these values fix the files **as read on 2026-12-02** and **do not demonstrate their integrity between 2026-12-01 and that reading**.
    `00-preflight-git.txt` `50d1eb980231e279d415ec3faf1b9af286dc913ab8fc2cb0a9c4fa043c729945`; `01-versions.txt` `685b084544566e4cd3a25842fe6cf92dfbf63c0cea4c274c1afd2cff52e47801`;
    `04-verify-stdout.txt` `3da11e7e13bcc96e1c6197b8ed1358d0f8077bb8288f202fac2ea251fbdc84e6`; `05-exit-code.txt` `b259d9278dcd46079ed99cad46dff0ec0515aeba5b3a246689c90f0b10b2865e`.
  - **File-level results read in the log `[V]`** (all tests of each file passed):

    | File | Tests |
    |---|---:|
    | `test/database/rls-insert-check` | 189 |
    | `test/database/rls-sweep` | 249 |
    | `test/database/multi-tenancy-rls` | 36 |
    | `test/database/migrations` | 8 |
    | `test/events/event-processor` | 13 |
    | `test/security/isolation-product-images` | 14 |
    | `test/security/isolation-users-roles` | 16 |
    | `test/security/isolation-reports-and-transfer-notes` | 6 |
    | `test/qr/qr` | 22 |

  - **INSERT `WITH CHECK`, individually identified `[V]`.** The log holds **92 `[rls-insert]` lines**: 45 distinct tables with a foreign `tenant_id`, the same 45 with no tenant context, and 2 with `tenant_id NULL` (`audit_log`, `event_outbox`).
    All 92 show SQLSTATE `42501`, `routine=ExecWithCheckOptions` and a row-level-security policy violation naming the same table as the line. For this run the attribution to RLS is therefore direct, not only by exclusion; it supersedes, for this run
    only, the 2026-11-06 remark that the diagnostic values were not inspected (that remark was about the owner's F19 run, whose output is still not available).
  - **189 against 187.** The 187/187 of 2026-11-06 is kept as the figure of that run. The current file yields 189 by a static count: 45 × 4 table cases + 2 `NULL` cases + 6 guards + 1 final-state test (the role assertion is one of the guards).
  - **Inferences `[INF]`, not individual results:** the POSITIVE and CONTROL cases, the guards (the `app_tenant` role assertion included) and the final-state test passed, because the whole file passed with no skip; the log shows no individual line for them.
    The same holds for any single case inside the other files of the table, including the isolation read of `event-processor` cited above.
  - **HTTP surfaces: what the preserved run supports, and no more.** *Product images* (`isolation-product-images`; from the test titles: cross-tenant list, upload, download and delete answered 404 with nothing changed, plus RBAC and anonymous cases).
    *Users and roles* (`isolation-users-roles`; from the titles: cross-tenant role assignment, role read / edit / delete, listings, location assignments, `core.roles.assign`, deleted roles, mass assignment). *QR:* `test/qr/qr` (22 tests in the file) contains
    one cross-tenant case; its body checks that another tenant gets 404 on get, revoke and resolve-by-code and that the owner still resolves (200). **Its title also names "list", which the body does not exercise.** This does not cover the QR surface
    (bulk generation, location QR and public resolution were not reviewed for cross-tenant behaviour). *PDF:* the sweep matrix already records PDF assertions for some ledger, transfer and Kardex cases; that is not coverage of every PDF export or print view.
    The depth of these suites was **not** reviewed, and the existence of a passing suite closes no surface.
  - **Preserved structural checks of the same run `[V]`:** 45 tenant-owned tables, each with RLS enabled, FORCE and at least one policy; `app_tenant` without `BYPASSRLS`; no application role with `SUPERUSER`, `CREATEROLE` or `CREATEDB`;
    `app_tenant` unable to disable RLS on, or drop the policy of, `warehouses`.
  - **Limitation of `pg-verify` `[V]` (code; pending, not changed here):** the check printed as "tables are owned by app_migrator" (`tools/pg-verify/verify-real-postgres.ts`) queries the owner of **`tenants` only**, a platform-scoped table without RLS.
    It does **not** demonstrate the ownership of the 45 tenant-owned tables.
    *[Update 2026-12-02: the pg-verify check is unchanged and still queries tenants only. The ownership of the 45 tables is checked by rls-ownership-catalog, on the database rebuilt by the suite — see "Catalog ownership check" below.]*
  - **Not covered by that run:** `rls-update-check` and `rls-select-delete-check` are excluded from the baseline profile, so UPDATE `WITH CHECK` and the S3 SELECT/DELETE figures remain `[C]`. Nothing here is a validation on PostgreSQL 16.15 or on F19,
    and one run shows no repeatability.
  - **Still open (none closed here):** own-row UPDATE and own-row DELETE through a direct `app_tenant` connection; the decision on the GRANT-only tables; the table-ownership limitation above; F6-APR H3–H6; IMG-H3…H6 (`H3-H6-LABELS`);
    the depth of the QR, PDF and print surfaces and the other HTTP surfaces without sufficient evidence; validation on PostgreSQL 16.15 and on F19; repeatability; the formal decision on whether the evidence suffices.
    **`GAP-F19-RLS-IDOR-DEPTH` stays `open`; FASE 19 is NOT complete and FASE 20 stays not eligible; `PRIVACY-GUARD` remains an independent blocker.**
    *[Update 2026-12-02: of the items listed as still open here, direct own-row UPDATE / DELETE now has a test and one recorded run — next bullet. The formal status is unchanged.]*
    *[Update 2026-12-02: the table-ownership limitation listed here now has a test and one recorded run, within the limits of "Catalog ownership check" below.]*
    *[Update 2026-12-04: "validation on PostgreSQL 16.15", listed above as open, now has one CI run for `rls-insert-check`, `rls-sweep`, `multi-tenancy-rls` and the later suites, within the limits of "CI run on PostgreSQL 16.15" below; F19 is unchanged.]*
- **Direct own-row and no-context UPDATE / DELETE — suite and one preserved run, 2026-12-02** `[V]` (run by the assistant; output kept **outside the repository**, not reproducible from it; **no status changes**).
  - **Suite:** `apps/api/test/database/rls-own-row-direct.integration.test.ts`, committed in `741e50a` (`77cceea` before the history rewrite; [map](../security/history-rewrite-map-2026-12-03.md)). Direct `app_tenant` connection, no `SET ROLE`; `current_user` and `session_user` are asserted inside the transactions under test.
  - **Run:** one `pg-verify verify` run on an embedded, disposable **PostgreSQL 18.4** (`127.0.0.1:55490`), filtered to this file. Status `COMPLETED`, exit code 0; **181/181 passed, 0 failed, 0 skipped**, each case listed in the log. Type check of the API `test` project and ESLint of
    the file: exit code 0. The server shut down normally; the data directory was removed and no listener or new `postgres` process remained.
  - **Which content was tested:** the run was made **before** the commit, at HEAD `2214f26` (old hash; its rewritten image is `030ad55`, on which the run was not made) with the file untracked. The SHA-256 of the tested file, `7eacb65e80b1f33033ddd96a7411cfdae5a1da54d6ff5105b3d924ba4acdb599`, equals that of the Git blob in `741e50a` (the same blob as in `77cceea`)
    (compare against the blob: a Windows checkout may rewrite line endings).
  - **138 dynamic UPDATE / DELETE cases:** own-row UPDATE 34 tables; UPDATE with no tenant context 34 with `app.tenant_id` NULL and 34 with `''`; own-row DELETE 12 tables; DELETE with no tenant context 12 with NULL and 12 with `''`.
  - **42 guards / preconditions — not dynamic isolation evidence:** session identity (1); structural catalog checks of the `app_tenant` attributes and memberships (1), of the exact 34 UPDATE / 12 DELETE privilege sets (1) and of the triggers that fire on
    UPDATE / DELETE (1); non-vacuity of the fixtures, one per table (38).
  - **1 final rollback check:** integrity only, **not** RLS evidence.
  - **Evidence:** `C:\Users\<you>\Documents\saas-inventory-evidence\rls-own-row-direct-20261202-162915\`. `SHA256SUMS.txt` (24 entries, re-verified with 0 mismatches) has SHA-256 `b91b5ec29302f15c68eda54b57d67b1462357d81192dab27aad54c3dc2158d67`.
  - **Incidents recorded in that directory:** the first launch of the run script failed at PowerShell parameter binding, before any of its statements ran, so `verify` was not started by it; after the run, one line of `30-summary.txt` had mixed in the serial
    phase's "No test files found" message, and it was corrected, the correction noted in that file and the manifest regenerated.
  - **Limits:** one run, no repeatability; not validated on PostgreSQL 16.15 or on F19; no negative control (not run against a deliberately weakened policy); UPDATE assigns **one column per table**; the own-row DELETE locates one childless row by key, so
    the SELECT policy also applies; tables without the UPDATE / DELETE privilege are not covered (7 of the 45 have neither: `order_payments`, `inventory_transfer_receipt_items`, `inventory_transfer_receipts`, `inventory_movements`, `product_lots`,
    `event_outbox`, `audit_log`); foreign-tenant UPDATE / DELETE is not exercised by this suite; the manifest fixes the files as they were left, in a local directory that remains writable.
    *[Update 2026-12-04: "one run" and "not validated on PostgreSQL 16.15" describe this run. The suite later passed in other runs, one of them on PostgreSQL 16.15 — see "CI run on PostgreSQL 16.15" below. The other limits stand.]*
  - **Effect on earlier pending wording:** "own-row UPDATE / DELETE through a direct connection" (the 2026-11-06 bullets, the 2026-11-25 status and the "Reconciliation of 2026-12-02") is no longer a missing test or a missing run, **within the limits above**.
    One run does not by itself satisfy the formal decision on whether the evidence suffices, which is still pending.
  - **Review observations that stay open** (labels local to this entry's 2026-12-02 review; unrelated to other `D-n` labels of this register): **D-2** — snapshots taken after a rollback do not by themselves show that a statement was blocked;
    **D-3** — S2 does not read the row back as tenant B after the foreign UPDATE; **D-4** — S1 and S2 do not assert the session identity, and the baseline target guard does not validate the URL user name.
  - **Also still open:** repeatability; PostgreSQL 16.15 and F19; a negative control; UPDATE of more than one column per table; an own-row DELETE without the SELECT policy intervening; tables without the privileges; the decision on the GRANT-only tables;
    the ownership of the 45 tenant-owned tables; F6 H3–H6, IMG H3–H6 and the HTTP, QR and PDF surfaces; the formal sufficiency decision. **`GAP-F19-RLS-IDOR-DEPTH` stays `open`; FASE 19 is NOT complete; FASE 20 stays not eligible (blocked);
    `PRIVACY-GUARD` remains an independent blocker.**
    *[Update 2026-12-02: "the ownership of the 45 tenant-owned tables", listed above as open, now has a test and one recorded run — next bullet. The formal status is unchanged.]*
    *[Update 2026-12-04: of "PostgreSQL 16.15 and F19", listed above as open, PostgreSQL 16.15 now has one CI run — see "CI run on PostgreSQL 16.15" below. F19, D-2, D-3 and D-4 are unchanged.]*
    *[Update 2026-12-04, later: for D-3 and the S1 / S2 identity assertions of D-4 see "Second PostgreSQL 16.15 CI log read" below. D-2, the baseline target guard part of D-4 and F19 are unchanged.]*
    *[Update 2026-12-04, after `2662f76`: for the baseline target guard part of D-4 see "Baseline target guard hardened" below. D-2 and F19 are unchanged.]*
    *[Update 2026-12-04, D-2: for a static review of D-2 see "D-2 — static review" below. D-2 is not declared closed; F19 is unchanged.]*
    *[Update 2026-12-04, negative control: of "a negative control", listed above and in later bullets as open, one now exists for five suites and four tables — see "Negative control against deliberately weakened policies" below, with its limits.]*
- **Catalog ownership check — suite and one preserved run, 2026-12-02** `[V]` (run in the local project environment; output kept **outside the repository**, not reproducible from it; **no status changes**).
  - **Suite:** `apps/api/test/database/rls-ownership-catalog.integration.test.ts`, committed in `88b90de` (`c92e395` before the history rewrite; `test(api): verify tenant table ownership from the catalog`). It reads the catalog in READ ONLY transactions, through the login named by
    `TEST_MIGRATOR_DATABASE_URL` (session identity asserted, no `SET ROLE`; that login is not assumed to be `app_migrator`).
  - **What it asserts:** the 45 tables of `TENANT_TABLE_NAMES` exist in `public`, are tables (`relkind` `r` or `p`) and are owned by `app_migrator`; no relation of `public`, of any `relkind`, is owned by `app_tenant`.
  - **Run:** one `pg-verify verify` run on an embedded, disposable **PostgreSQL 18.4** (port `55490`; it listened on `127.0.0.1` and `::1`, accepted by the owner for this run), filtered to this file. Status `COMPLETED`, exit code 0;
    **9/9 passed, 0 failed, 0 skipped**: 4 catalog cases and 5 synthetic cases. The synthetic cases exercise the evaluation functions with made-up rows and are **not** evidence about any database. Type check of the API and ESLint of the file:
    exit code 0. The server shut down normally; the data directory was removed and no listener or new `postgres` process remained.
  - **Which content was tested:** the run was made **before** the commit, at HEAD `39db5c7` (old hash; its rewritten image is `419ad0f`, on which the run was not made) with the file untracked. The SHA-256 of the tested file, `c2b9cb96f4ad0e193bfe2776675f217b851234dd26fd3d927269e218d5e6e354`, equals that of the Git blob in `88b90de` (the same blob as in `c92e395`).
  - **Evidence:** `C:\Users\<you>\Documents\saas-inventory-evidence\rls-ownership-catalog-20261202-172146\`. `SHA256SUMS.txt` (26 entries, 0 mismatches) has SHA-256 `be245cbbe4a531c1a9b2c601a4e2a68df23ef9c9ec0bca17511d4b5bc85080b8`.
  - **Limits:** only that disposable database; ownership of the schema rebuilt by the suite's global setup (Drizzle `migrate` directly), **not** of the `db:migrate` wrapper path nor of incremental migrations; one run, no repeatability; not validated on
    PostgreSQL 16.15, on F19 or on any existing database; the SQL queries have no negative control on a real database; the owner of functions, types and schemas is not checked, and for the tables outside `TENANT_TABLE_NAMES` it only shows that
    `app_tenant` does not own them. It corrects no owner and **does not replace `MIG-OWNERSHIP-AUDIT`**, which stays `to-verify`.
    *[Update 2026-12-04: "one run" and "not validated on PostgreSQL 16.15" describe this run. The suite later passed in other runs, one of them on PostgreSQL 16.15, again on the schema rebuilt by Drizzle — see "CI run on PostgreSQL 16.15" below. The other limits stand.]*
  - **This is a catalog property, not an isolation test:** it adds no SELECT, INSERT, UPDATE or DELETE evidence.
  - **Status:** **`GAP-F19-RLS-IDOR-DEPTH` stays `open`; FASE 19 is NOT complete; FASE 20 stays not eligible (blocked); `PRIVACY-GUARD` remains an independent blocker.**

- **Both suites inside a full run, 2026-12-03** `[V]` (**no status changes**): `rls-own-row-direct` and `rls-ownership-catalog` passed within a full embedded `verify` run on `ce30671` (PostgreSQL 18.4); figures, evidence and limits are in `PG-VERIFY-FULL-RUN`,
  "Full embedded `verify` run of 2026-12-03". It supersedes the earlier "filtered to this file" scope as the only execution of each. The two runs of each suite used different commands and trees; PostgreSQL 16.15, F19, a negative control and the formal sufficiency decision are still open,
  and `rls-update-check` and `rls-select-delete-check` were not part of it. **`GAP-F19-RLS-IDOR-DEPTH` stays `open`.**
  *[Update 2026-12-04: `ce30671` is an old hash (rewritten image `c2fe15c`). "PostgreSQL 16.15 ... still open" is superseded by the next bullet, within its limits; F19, a negative control and the formal sufficiency decision are still open.]*
- **CI run on PostgreSQL 16.15 — reconciliation of preserved evidence, added 2026-12-04** `[V]` (output kept **outside the repository**, not reproducible from it; re-verified and read for this note; **documentation only: no test was run and no status changes**).
  - **Run:** GitHub Actions run `47258675141`, attempt 1, push on `develop`, commit `cdc365d4381c80d1bb977d90ae7af35cf7306366`, created 2026-12-04T03:22:22Z, `success`. Job `pg-verify`, image `postgres:16.15@sha256:1beaa3084eee2676f20a9cd9928f0bf2c5bf674f8e49f81017912183d377c61c`,
    `server_version_num: 160015` read from the running server. The same run is cited in `PUBLICATIONS-CI-20261203` and `MIG-CI-PGVERIFY-HANG`; this entry did not use it until now.
  - **Evidence and integrity:** `%USERPROFILE%\Documents\saas-inventory-evidence\ci-cdc365d-20261204T032928Z\`. Its `SHA256SUMS.txt` has SHA-256 `b72363c9a1e0d43c0ec05e5f93c310405734f09bb974a932fb94a434ad94fe19`, equal to the value in `PUBLICATIONS-CI-20261203`; **116 entries, 116 verified, 0 mismatches**, no file missing or unlisted.
    The log read (`extracted\logs\056__pg-verify_8_…txt.data`) has SHA-256 `778591f87dc6ce270b691004bc964faba339525125cb62b61b8a49c16d1fce3a` and is byte-identical to the corresponding member of the downloaded `logs_127805243655.zip` (`eabaa6b0dc8c8c70f87e0b56d5491e05cc284372ae7a7ea0e2a7b8107a8f24db`, kept in `pg-verify-log-cdc365d\`).
  - **Totals:** `test:integration` 74/74 files, 1476/1476 tests; `test:integration:serial` 3/3 files, 31/31 tests; status `COMPLETED`, 0 failures recorded; 69 `[PASS]` and 0 `[FAIL]` lines.
  - **Files of this entry, passed as whole files:**

    | File | Tests |
    |---|---:|
    | `test/database/rls-insert-check` | 189 |
    | `test/database/rls-own-row-direct` | 181 |
    | `test/database/rls-sweep` | 249 |
    | `test/database/multi-tenancy-rls` | 36 |
    | `test/database/rls-ownership-catalog` | 9 |
    | `test/database/migrations` | 8 |
    | `test/events/event-processor` | 13 |

    The counts of what is **not** isolation evidence are unchanged (for example 42 guards and 1 rollback check in `rls-own-row-direct`; 5 synthetic cases in `rls-ownership-catalog`).
  - **Individually identified:** only INSERT `WITH CHECK`. 92 `[rls-insert]` lines (45 tables with a foreign `tenant_id`, 45 with no tenant context, 2 with `tenant_id NULL`), each with SQLSTATE `42501`, `routine=ExecWithCheckOptions` and a row-level-security violation naming the table of the line.
    **`[INF]`:** any other single case passed because its whole file passed; the log shows no individual line for the cases of the other files in the table.
  - **Content tested:** at `cdc365d` the blobs of `rls-own-row-direct` and `rls-ownership-catalog` equal those of `741e50a` and `88b90de`. At the time of this note `apps/api/test`, `database/migrations`, `tools/pg-verify` and `.github` did not differ between `cdc365d` and `986540aedcab16725e3d0b982a7af71e4c38bec5` (`git diff`).
  - **Two schema paths, not to be merged:** in the same job the `db:migrate` wrapper applied the 53 migrations from empty (the second run and the incremental run had 0 pending, so **no incremental migration was exercised**), and the catalog checks on that database reported 45 tenant-owned tables with RLS, FORCE and at least one policy; its owner check queries `tenants` only.
    The integration suites then drop that schema and rebuild it with Drizzle `migrate` directly (`global-setup.ts`, `helpers.ts`). **The behaviour suites and the 45-table ownership catalog did not run on the wrapper-built schema.** `[INF]` The wrapper's pre-commit invariant ([migration-integrity.md](../architecture/migration-integrity.md) §6c) implies that what it built is owned by `app_migrator`; no log line shows it for the 45 tables.
  - **What it supersedes:** the statements, in this entry and in the documents that point to it, that these suites had not been validated on PostgreSQL 16.15.
  - **What it does not show:** nothing on F19 (and no `f19` configuration includes `rls-own-row-direct` or `rls-ownership-catalog`); `rls-update-check` and `rls-select-delete-check` did not run (the baseline profile excludes them; the log does not mention them), so UPDATE `WITH CHECK` and the S3 SELECT/DELETE figures remain `[C]`;
    no negative control; **D-2, D-3 and D-4 stay open**; one 16.15 log read, so no repeatability (the logs of run `47262440601` were not read); no existing or production database; it is not proof that no RLS defect exists. The primary output is outside the repository (no second copy recorded); whether this note satisfies "results kept in the repo" is **not** decided here.
  - **Status:** **`GAP-F19-RLS-IDOR-DEPTH` stays `open`; FASE 19 is NOT complete; FASE 20 stays not eligible (blocked).**
- **Second PostgreSQL 16.15 CI log read — run on the hardened S1 / S2 (D-3, D-4), added 2026-12-04** `[V]` for what the log prints, `[INF]` where marked (output kept **outside the repository**, not reproducible from it; **documentation only: no test was run and no status changes**).
  - **Run:** GitHub Actions run `47360105854`, workflow `CI`, push on `develop`, commit `069ebe7d97f16bb1e233309abe47e6c34d30db68` (`test(database): verify identity, persisted state and SQLSTATE in the RLS suites`), 2026-12-04; the six jobs ended in `success`.
    Job `pg-verify`: image `postgres:16.15@sha256:1beaa3084eee2676f20a9cd9928f0bf2c5bf674f8e49f81017912183d377c61c`, `server_version_num: 160015` read from the running server, database `saas_inventory_verify` in a disposable container on the CI runner (container port 5432, published on a random loopback port; the host port is not in the log).
    It is the second 16.15 run whose log this entry reads (the first is `47258675141`, above, which ran the earlier content of S1 and S2).
  - **Evidence and integrity:** `%USERPROFILE%\Documents\saas-inventory-evidence\ci-069ebe7-20261204T153106Z\`: `logs_128074193601.zip`, 856206 bytes, SHA-256 `21afdc24559a6c96873fef843c7515a42cf7ec75b58cec65942a1dc3dd2c473d`, a byte-identical copy of the download. Its `SHA256SUMS.txt` (1 entry, verified; SHA-256 `1052351f7279b7dcc7303c4463e3dbd443485565a5c7926a2732a6dacdc27ccf`)
    is **our own manifest, created when the copy was preserved on 2026-12-04, not an original GitHub manifest** (the ZIP contains no manifest, hash list or signature). **No cryptographic authenticity of the logs is claimed:** only consistency with the run and the commit (the checkout logs of the six jobs show the full SHA; the run id appears in the logs) was established.
    The member read, `pg-verify/8_pg-verify (…).txt`, has SHA-256 `a5d2b58b031ad5fe87d8d867231f6e6eedf71b9329d68862060fd6038ac168c6`.
  - **Totals:** `test:integration` 74/74 files, 1476/1476 tests; `test:integration:serial` 3/3 files, 31/31 tests; both exited 0; status `COMPLETED`, 0 failures recorded; 69 `[PASS]` and 0 `[FAIL]` lines.
  - **S1 and S2, observed:** `rls-sweep` **249 tests** and `multi-tenancy-rls` **36 tests**, each passed **as a whole file** (one file-level line each; no failed or skipped test declared). The log prints **no line for any individual case** of these two files, no output of their own and no value of `current_user` or `session_user` from them.
    The `42501` lines of the log belong to `rls-insert-check`, not to S2.
  - **D-3 — implemented in `069ebe7`; S2 passed.** In the code, the eight foreign-UPDATE cases of S2 read the whole row as tenant B before and after the statement and require it to be unchanged. **`[INF]`:** that each of those cases met its assertions, because the whole file passed.
    The same applies to the two rejected INSERTs of S2, which the code requires to fail with `code: '42501'` and to leave no row: **`[INF]`**, not observed.
  - **D-4, assertions in S1 and S2 — implemented in `069ebe7`.** The transactions run through the `asAppTenant` helper of each file assert `current_user` and `session_user` equal to `app_tenant` (the `app_public_resolver` block of `rls-sweep` does not use it). **`[INF]`:** that those assertions held, because both whole files passed; no identity value is in the log.
  - **What it supersedes:** the statements of D-3 and of D-4 that S2 does not read the row back and that S1 and S2 do not assert the session identity, as descriptions of the code since `069ebe7`. Whether `[INF]` case-level evidence is enough to close either observation is **not** decided here.
  - **Still pending:** D-4, the baseline target guard (it does not validate the URL user name); D-2; direct per-case evidence for D-3, the D-4 assertions and the two `42501` INSERTs; F19; a negative control; `rls-update-check` and `rls-select-delete-check` (not part of this run);
    the behaviour suites on the schema built by the `db:migrate` wrapper (they ran on the schema rebuilt by Drizzle); repeatability (one run on this content) and the formal sufficiency decision.
  - **Status:** **`GAP-F19-RLS-IDOR-DEPTH` stays `open`; FASE 19 is NOT complete; FASE 20 stays not eligible (blocked).**
- **Baseline target guard hardened (rest of D-4) — code and one CI log, added 2026-12-04** `[V]` for the code and for what the log prints, `[INF]` where marked (CI output kept **outside the repository**, not reproducible from it; **no status changes**).
  - **Code:** commit `2662f76489be877f849a15466abed54e3cf06820` (`test(database): require the expected role name in every baseline TEST_* URL`). Under the baseline profile, `target-guard.ts` now requires each of the five application-role `TEST_*` URLs to name its own role, and refuses any of those five roles on `TEST_MIGRATOR_DATABASE_URL`;
    the migrator's bootstrap / superuser name is not fixed. **It checks the user name written in the URL only; it is not evidence of the session identity.** The `f19` profile and the inherited connection variables are unchanged (the latter were not audited).
  - **Local checks before the commit** (run in the work session; output left in a temporary directory, **not preserved**): `target-guard*.spec.ts` 236/236 (38 of them new), API type check and lint exit code 0. No negative control (the tests were not run against the previous rule).
  - **Run:** GitHub Actions run `47375765016`, workflow `CI`, push on `develop`, commit `2662f76`, 2026-12-04; the six jobs ended in `success` (job conclusions read from the GitHub API; that response is not in the preserved directory).
  - **Evidence and integrity:** `%USERPROFILE%\Documents\saas-inventory-evidence\ci-2662f76-20261204T170112Z\`: `logs_128116494457.zip`, 854604 bytes, SHA-256 `ef481fed9ae4239120d4276b586bd1313844c45ec15731965d903ebe54428495`, a byte-identical copy of the download. Its `SHA256SUMS.txt` (1 entry, verified; SHA-256 `c9f419c6f123da58bb2ddbafbee4f2f419e0d6d254e878ecc11d761cf3603682`)
    is **our own manifest, created when the copy was preserved on 2026-12-04, not an original GitHub manifest** (the ZIP contains no manifest, hash list or signature). **No cryptographic authenticity of the logs is claimed:** only consistency with the run and the commit was established.
    Members read: `pg-verify/8_pg-verify (…).txt`, SHA-256 `3a870f835cfa0b0502a7e86b8ec0d8f475248a605678ce0e93137e88d55e0a40`; `ci/8_Test.txt`, SHA-256 `6a4699ae608bbfe2d78682a99f0300e6dca48ffd097a60682d6689566fa62239`.
  - **Job `ci` (unit tests), observed:** `target-guard.spec.ts` **199 tests** and `target-guard-wiring.spec.ts` **37 tests** passed as whole files; API total 106 files / **1710** tests (1672 in run `47360105854`; the difference is the 38 new tests). The log prints no line per case of the new block.
  - **Job `pg-verify`, observed:** PostgreSQL 16.15, `server_version_num: 160015`; `test:integration` 74/74 files, 1476/1476; `test:integration:serial` 3/3 files, 31/31; 0 failures recorded; 69 `[PASS]`, 0 `[FAIL]`; no `TargetGuardError` in the job log.
    **`[INF]`:** that the hardened guard accepted the URLs `pg-verify` builds, because the guard runs in the global setup and in every worker and the whole suite passed. The log does not print the URLs or a line saying the guard accepted them, and no refusal was exercised against a real environment (refusals are unit evidence only).
  - **S1 and S2 again:** `rls-sweep` 249 and `multi-tenancy-rls` 36 passed as whole files; neither file changed between `069ebe7` and `2662f76`. This is a second CI log read on that content; whether it satisfies repeatability is **not** decided here, and case-level compliance stays `[INF]`.
  - **What it supersedes:** the statements, in this entry and in the documents that point to it, that the baseline target guard does not validate the URL user name, as descriptions of the code since `2662f76`. Whether D-4 is closed is **not** decided here.
  - **Still pending:** D-2; direct per-case evidence for D-3, the D-4 assertions and the two `42501` INSERTs; F19; a negative control; `rls-update-check` and `rls-select-delete-check`; the behaviour suites on the schema built by the `db:migrate` wrapper; the repeatability and formal sufficiency decisions.
  - **Status:** **`GAP-F19-RLS-IDOR-DEPTH` stays `open`; FASE 19 is NOT complete; FASE 20 stays not eligible (blocked).**
- **D-2 — static review of what shows a block and what a post-rollback snapshot shows, added 2026-12-04** (static read of the test code and migrations at `174da10`; **nothing was executed, no database or catalog was queried, and this is not run evidence; no status changes**). The labels H-1 to H-3 are local to this review and unrelated to other `H-n` labels of this register.
  - **D-2 is correct as a limit of interpretation:** a snapshot taken after a rollback is the same whether or not the statement got through. In the cases of the six RLS behaviour suites read here, no block was found to rest on such a snapshot alone: each also has a direct assertion (SQLSTATE or affected-row count, according to the case).

    | Suite | Cases | Direct assertion | Role of the snapshot / read-back |
    |---|---|---|---|
    | I `rls-insert-check` | NEGATIVE foreign, no context, `NULL` | SQLSTATE `42501`, no constraint name | taken after rollback: absence of residue only |
    | U `rls-update-check` | DYNAMIC | SQLSTATE `42501`, no constraint name, not the trigger's message | taken after rollback: absence of residue only |
    | S3 `rls-select-delete-check` | FOREIGN DELETE | affected rows 0 (by key and by `tenant_id`); B's row read before the rollback | the post-rollback snapshots: integrity only |
    | S3 | DELETE without privilege (GRANT, not RLS) | SQLSTATE `42501` | see H-2 |
    | O `rls-own-row-direct` | own-row and no-context UPDATE / DELETE | affected-row count and reads inside the transaction, before the rollback | the final check is already labelled not RLS evidence |
    | S1 `rls-sweep` | zero-row foreign UPDATE / DELETE | affected rows 0 | the transaction commits and the rows are read afterwards: not a post-rollback snapshot (see H-3) |
    | S1 | `42501` / `P0001` refusals | SQLSTATE | redundant to show the refusal |
    | S2 `multi-tenancy-rls` | foreign UPDATE / DELETE | affected rows 0, or SQLSTATE `42501` where DELETE is not granted | the read-back as tenant B adds evidence in the zero-row cases; after a refusal it is redundant |
    | S2 | rejected INSERTs | SQLSTATE `42501` | redundant to show the refusal |

  - **H-1 (low) — wording.** Some titles and messages of I and U (for example "the other tenant's rows are untouched" in I) suggest that the snapshot shows the block; the proof is the direct assertion evaluated before it. No assertion or message was changed.
  - **H-2 (low) — S3, DELETE without privilege.** The `afterInTx*` snapshots are taken inside the transaction but **after the savepoint that holds the `DELETE` has been rolled back**. The refusal is shown by `42501`, not by them, although their messages read "the refused DELETE left A's rows (control rows included) unchanged" (and the same for B). This narrows the 2026-12-02 update above ("counts read inside the transaction in `rls-select-delete-check`"): that statement applies to the FOREIGN cases, not to these.
  - **H-3 (low) — S1 UPDATE probe.** The foreign UPDATE is `set probe = probe`. The static read of the migrations found no `set_updated_at` trigger on six of the 26 tables it runs on: `category_attributes`, `product_images`, `product_price_history`, `order_items`, `price_approvals`, `sales_return_items`.
    On those, an UPDATE that got through RLS could leave the fingerprint identical; `count === 0` remains the direct signal available. Reading the migrations does not replace a check of the live catalog. The probe was not changed. **Decision pending:** assign a distinct value per table, or accept and document the limitation. *[Update 2026-12-04: decided — see "H-3 — `ACCEPTED_RISK`" below.]*
  - **Independent limits, still open:** a negative control with a deliberately weakened policy on a disposable instance; as the tests assert it, the attribution of `42501` to RLS in I and U rests on exclusion guards: neither asserts `routine`. For I, recorded runs printed `routine=ExecWithCheckOptions`, which attributes those runs directly (observed, not asserted; see "Reconciliation of 2026-12-02" and "CI run on PostgreSQL 16.15"); no such observation is recorded here for U.
    Also open: F19-specific evidence for U and S3 (their results remain `[C]`); the sufficiency of the RLS evidence as a whole.
  - **Status:** **D-2 and H-3 are not declared closed**; whether this record is enough for D-2 is an owner decision. **`GAP-F19-RLS-IDOR-DEPTH` stays `open`; FASE 19 is NOT complete; FASE 20 stays not eligible (blocked).**
- **H-3 — `ACCEPTED_RISK`, accepted expressly by the owner on 2026-12-04** (static read at `48e9f37`; **nothing was executed; documentation only**). This settles the "Decision pending" of H-3 above: the S1 probe is **not** changed. It is an accepted limitation, not a fix, and it closes neither D-2 nor the gap.
  - **Complementary coverage of the six tables:** `rls-own-row-direct` (direct `app_tenant` connection) runs under A's context an UPDATE with **no `WHERE`** that assigns a distinct constant, and requires the affected rows to be exactly A's, B's rows to be identical in full content and none of B's to carry the constant.
    It assigns `created_at` on `category_attributes`, `product_images`, `product_price_history` and `sales_return_items`, `unit_price_snapshot` on `order_items` and `requested_at` on `price_approvals`.
    Run evidence already recorded: the file passed as a whole (181 tests) on PostgreSQL 16.15 in CI run `47258675141` (see "CI run on PostgreSQL 16.15"); that each of these cases held is **`[INF]`**.
  - **Why the missing signal weighs little (`[INF]`, static reasoning):** S1 asserts `count === 0` before it reads back, so the read-back would add something only if 0 rows were reported and the data had changed; on these tables the only UPDATE trigger found in the migrations is `prevent_tenant_id_change`, and no rule was found.
  - **A separate limit of S1, not solved by another probe:** its foreign UPDATE has `WHERE tenant_id`, so the SELECT policy filters too and the 0 does not isolate the UPDATE row filter. The unqualified UPDATE of `rls-own-row-direct` reads no column and does exercise it.
  - **Limits of the complementary coverage:** only the direction A towards B; one assigned column per table; no negative control; the statements about triggers and rules come from the migrations, not from the live catalog.
  - **Suggested condition to revisit (proposed by the assistant, not part of the owner's decision):** a trigger or rule that fires on UPDATE is added to one of the six tables, or `rls-own-row-direct` stops covering them.
  - **Status:** **H-3 is `ACCEPTED_RISK`; D-2 is not declared closed; `GAP-F19-RLS-IDOR-DEPTH` stays `open`; FASE 19 is NOT complete; FASE 20 stays not eligible (blocked).**
- **Negative control against deliberately weakened policies — one unmutated and one mutated run, 2026-12-04** `[V]` (run by the assistant in the work session, authorised by the owner; output kept **outside the repository**, not reproducible from it; **no status changes**).
  - **Method:** `git archive` of commit `9aeec1193a8925e670af57471b4260299b844c04` into a new temporary directory (`.env.example`, its only `.env*` file, removed), `pnpm install --offline --frozen-lockfile`, then embedded `pg-verify verify` on a disposable **PostgreSQL 18.4**, port `55490` (it listened on `127.0.0.1` and `::1`),
    with `PG_VERIFY_TEST_FILTER` = `rls-insert-check rls-own-row-direct rls-sweep multi-tenancy-rls rls-ownership-catalog --no-file-parallelism --reporter=verbose`. The mutation was applied **only in the exported copy**, in `apps/api/test/database/global-setup.ts` after `resetAndMigrate()`; **no file of the repository was changed**.
    The steps of `verify` before the integration suites ran on the unmutated schema built by the wrapper. After the runs the port was not listening and the data directory had been removed.
  - **Mutations** (`X` = `tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid`; read back from `pg_policies` during the mutated run):

    | Table | Weakened policy |
    |---|---|
    | `product_images` | `WITH CHECK (true)` |
    | `cart_items` | `USING (true)` |
    | `customers` | `USING (true)` |
    | `category_attributes` | `USING` and `WITH CHECK`: `X OR coalesce(current_setting('app.tenant_id', true), '') = ''` |

  - **Results:** unmutated, 5/5 files and **664/664** tests passed, `COMPLETED`, 69 `[PASS]`, 0 `[FAIL]`, exit 0. Mutated, **23 tests failed and 641 passed** (4 files failed, 1 passed), `COMPLETED`, 68 `[PASS]`, 1 `[FAIL]` (`[STEP 11] test:integration`), exit 1.
    The 23 failed cases are those of a prediction written after the unmutated run and **before** the mutated one; no other case failed.

    | Suite | Failed / total | What failed |
    |---|---:|---|
    | `rls-insert-check` | 3 / 189 | `product_images`: foreign `tenant_id` and no context; `category_attributes`: no context |
    | `rls-sweep` | 5 / 249 | `cart_items`: SELECT with no context and per tenant, foreign UPDATE, foreign DELETE; `category_attributes`: SELECT with no context |
    | `rls-own-row-direct` | 12 / 181 | `cart_items`: own-row UPDATE, UPDATE and DELETE with no context; `customers`: own-row and no-context UPDATE; `category_attributes`: UPDATE and DELETE with no context |
    | `multi-tenancy-rls` | 3 / 36 | `customers`: plain SELECT, SELECT by primary key, foreign UPDATE |
    | `rls-ownership-catalog` | 0 / 9 | — |

  - **Reasons of the failures:** 3 `INSERT`s that had to be refused were accepted; 6 UPDATE / DELETE with no context affected 6 rows instead of 0; 6 cases saw rows that had to be invisible or deleted a foreign row; **8 UPDATE cases failed on the row-level-security error of `WITH CHECK`**, which still stopped the write where only `USING` had been opened.
  - **Specificity:** opening only `USING` (`cart_items`, `customers`) failed no `rls-insert-check` case; opening only `WITH CHECK` (`product_images`) failed no case of `rls-sweep` or `rls-own-row-direct`.
  - **Evidence:** `%USERPROFILE%\Documents\saas-inventory-evidence\rls-negative-control-20261204T193504Z\` (commit, install log, both run logs and exit codes, prediction, original and diff of the mutated setup, failed cases, mutated policies). Its `SHA256SUMS.txt` (11 entries, verified; SHA-256 `1146fe5ea752e2cfa53b33765bee23d370f343c0df9beee474784866b4a26a83`) is our own manifest. The raw logs are not to be shared.
  - **What it supersedes:** the statements, in this entry and in the documents that point to it, that no negative control had been run, **for these five suites and only within the limits below**; the older text is kept as history.
  - **Limits:** 4 of the 45 tables and three kinds of defect; one run of each variant; PostgreSQL 18.4 and the schema rebuilt by Drizzle (not 16.15, F19 or the wrapper schema); `rls-update-check` and `rls-select-delete-check` did not run, so no UPDATE `WITH CHECK` independent of the `prevent_tenant_id_change` trigger was exercised.
    For H-3: of its six tables only `product_images` and `category_attributes` were mutated, neither with `USING` opened under a tenant context; the own-row UPDATE cases that detected an open `USING` (`cart_items`, `customers`) did so through the `WITH CHECK` error, so the read-back of B's rows was not exercised as the detector.
  - **Open observation (not decided):** in the baseline profile, the suites read here and `pg-verify` count policies but were not found to assert their expression; that assertion lives in the two F19-only suites.
  - **Status:** **D-2 is not declared closed; H-3 stays `ACCEPTED_RISK`; the sufficiency of the RLS evidence is not decided; `GAP-F19-RLS-IDOR-DEPTH` stays `open`; FASE 19 is NOT complete; FASE 20 stays not eligible (blocked).**
- **B6-C4 — RLS mutation harness on a disposable PostgreSQL 16.15 cluster, two campaigns, 2026-12-16** `[C]` (run by the assistant in the work session, authorised by the owner; output kept **outside the repository** with SHA-256 manifests; the harness is tracked in git since the local commits `6b1f9d8` and `ff0ccfb`, **not pushed as far as the local remote-tracking ref shows on 2026-12-16 (neither `6b1f9d8` nor `ff0ccfb` is an ancestor of `origin/develop`, checked with `git merge-base --is-ancestor` `[V]`; not checked against the remote itself)**. `6b1f9d8` holds the six files of the harness v2 used in campaign 2 (their SHA-256 equal those in that campaign's `MANIFEST-repo-state.txt`, compared on 2026-12-16 `[V]`); `ff0ccfb` (analyzer, `runNode` and cleanup fixes of iterations 3–5) was made **after both campaigns** and after the short iteration-5 campaign, which ran on the same bytes as `ff0ccfb`'s three changed files. The two campaigns below ran on the pre-`ff0ccfb` versions, so their results are not reproducible from `ff0ccfb` alone; **no status changes**).
  - **Method:** a harness of its own, `tools/rls-mutation-harness/` (campaigns run with it uncommitted, at HEAD `afaab5ff27fca68639989e0c56f0c2af1b721116`; committed afterwards, see above). It creates a new PostgreSQL **16.15** cluster (new data directory, loopback, port `55481`, checked before any DDL), migrates one template database with the existing `db:migrate` / `db:bootstrap-dev-roles` scripts, and clones it for every instance: **one mutation per clean clone**, applied as DDL on the live catalog (never a migration), then restored from the saved original text and compared with an extended catalog fingerprint (policies, RLS flags, owners and ACLs, triggers, constraints, roles, memberships; `cmp` re-checked afterwards).
    Child processes get a minimal environment allow-list. It did **not** use the F19 profile or port `55460`, nor `55432` / `55450`; no existing guard, shared config, migration, suite, fixture or script was modified (hash of `apps/api/test/database` unchanged: `40f36750b713de5168ea66bb812e22d7bcddca1a35dcb3aceb43a3f556d292cd`; `tools/pg-verify`: `91a4c7b3ee862f045823a7fdd9c2328fb0abfa111134b3fdfe73a2b64e682aa1`). The cluster was stopped and its data directory removed in `finally` (port free, no process left, as observed by the assistant; the cleanup logic of those versions was later found fragile and its verification was only reworked in iterations 3–5, see below).
  - **Mutations M1–M8** (M9/M10 excluded by the owner): M1 `USING (true)`; M2 `WITH CHECK (true)`; M3 fail-open without tenant context; M4 inverted comparison; M5 `OR tenant_id IS NULL` (only `audit_log`, `event_outbox`); M6a/M6b extra permissive policy for `app_tenant` / `PUBLIC`; M7 `DISABLE ROW LEVEL SECURITY`; M8 `NULLIF` removed. **Twelve tables** were mutated: `users`, `auth_refresh_tokens`, `user_roles`, `roles`, `customers`, `carts`, `orders`, `import_jobs`, `product_variants`, `brands`, `audit_log`, `event_outbox`. **None of the six H-3 tables was mutated.**
  - **Campaign 1 (33 instances, harness v1):** the five baseline suites (`rls-sweep`, `multi-tenancy-rls`, `rls-own-row-direct`, `rls-insert-check`, `rls-ownership-catalog`; 664 tests, 0 skipped; unmutated baseline 664/664 twice) plus an SQL oracle of the harness's own. In every instance at least one test failed in both mutated runs, with the same set of failing tests; after restoration 664/664; restoration identical in 101 of 101 fingerprint pairs (the count is consistent with 3 reps per instance plus 2 baseline reps, an arithmetic inference not recorded in the evidence; `cmp` run by the assistant; its output was not saved as a file — the `fingerprint-0` / `fingerprint-2` files per instance are in the evidence for re-checking). Evidence: `C:\saas-inventory-f19-evidence-b6c4-campaign-1797453145\` (`SHA256SUMS.txt`, SHA-256 `bbe69950e5f5a2702dd3129a213dfdbcab4a7cca534d3d5b03674a84be4c8fd3`).
  - **Campaign 2 (35 instances, harness v2):** adds M2 on `auth_refresh_tokens` and `user_roles`, a second suite group, and oracle probes (B-to-A tenant move in replica and origin mode, global rows with `tenant_id` NULL, "context never set" on a fresh connection, DELETE attributability check, baseline gate before any mutation). Unmutated baseline: **896 tests discovered = 664 (base group) + 232 (second group); 848 passed, 48 skipped, 0 failed**, twice; the skipped tests are not counted as passed. In every instance at least one test failed in both mutated runs; after restoration the counters equal the baseline's in all 35; restoration identical in **107 of 107** pairs (same inference: 35 × 3 + 2; `cmp` run by the assistant, output not saved as a file).
    Evidence: `C:\saas-inventory-f19-evidence-b6c4-iter2-campaign-1797455657\` (`SHA256SUMS.txt`, 1583 entries, manifest recorded by the assistant and not re-checked on 2026-12-16, SHA-256 `57c8aa2f95280acc5362f9f5ef2fb2ced9f752cf122a321b7848ed4db5e374e0`); harness v2 tree hash `8f54bc3b902b6c3979ff20d58ef197d68136ad26aeec7e9ab97306615651e4f6`; a copy of harness v1 with hashes is in `C:\saas-inventory-f19-evidence-b6c4-harness-v1-snapshot\`. A failed test in an instance is **not a detection score**: see the limits.
  - **The second group is an EMULATION, not the F19 server:** `rls-update-check` and `rls-select-delete-check` were run **unmodified** through a vitest configuration owned by the harness, with a superuser login literally named `f19_admin` created by SQL inside the harness's own disposable cluster (those suites stop unless the migrator login has that name). The owner confirmed this convention on 2026-12-16 `[C]`. Its results say nothing about the server on port `55460`, about `PG-VERIFY-FULL-RUN`, or about the F19 profile; the name must not be created or used against `55460` or against any cluster that is not disposable.
  - **Facts observed that matter (all within the limits below):**
    - **M2 (`WITH CHECK (true)`), UPDATE that moves a row to another tenant without reading a column:** accepted in the oracle on `users`, `customers`, `brands`, `auth_refresh_tokens`. **No dynamic test of the second (emulated, harness-owned, not F19) group failed for it** (only their structural test, "WITH CHECK identical to USING"): their UPDATE has `WHERE tenant_id`, so the SELECT-side `USING` still refuses the new row. The base group detected M2 through the INSERT cases of `rls-insert-check`. Reached only with the `prevent_tenant_id_change` trigger silenced (replica mode); in origin mode the trigger raises `P0001`.
    - **M1 (`USING (true)`) is not read-only:** besides reading and `FOR UPDATE` locking of foreign rows, a foreign DELETE affected 1 row where the baseline affected 0, on `user_roles` and `carts` (where `app_tenant` holds DELETE; oracle `count` = affected rows); a foreign UPDATE that keeps `tenant_id` stays refused by `WITH CHECK` (`42501`); moving a foreign row to the caller's tenant succeeds in replica mode and is stopped only by the trigger in origin mode (under M4 the replica-mode steal probes are refused with `42501`, and origin mode still gives `P0001`).
    - **M5:** global rows (`tenant_id` NULL) became visible and insertable by `app_tenant` on `audit_log` and `event_outbox`; no row of the other tenant (that is not "no leak": rows without a tenant exist and what real ones contain was **not characterised**; inserting them would let `app_tenant` forge global audit or outbox rows — hypothesis, not shown beyond the oracle). The structural tests do not see M3 or M5 (both clauses change alike); only dynamic tests do. **M8** is an availability regression (`22P02` with an empty context), detected through an error code, not through a leak. On five tables (`auth_refresh_tokens`, `roles`, `orders`, `import_jobs`, `product_variants`) M1 failed only structural tests in the second group.
    - **"Context never set" and "context reset" are distinct** (`current_setting(...) IS NULL` observed true on a fresh connection, false after a reverted `set_config`) but produced identical counts except under M8; context carried through a connection pool between requests was **not** tested.
  - **What it narrows (does not close), and only within the limits below:** for the 12 tables above, the statements that no negative control had been run; and, as an **emulation only**, the statements that `rls-update-check` / `rls-select-delete-check` "did not run". The older text, including `roadmap.md` and the register entries that still read "no negative control" or "did not run", is kept as history and was **not** edited here.
  - **Limits:** for UPDATE, the `WITH CHECK` has **no dynamic test independent of the `prevent_tenant_id_change` trigger** in these results (the trigger is the only barrier to a tenant move under M1/M6/M7; it was not mutated, and which role may set `session_replication_role = replica` in a real deployment was not established). "At least one test failed" includes failures of structural tests only (policy text, not behaviour). 12 of 45 tables, 8 mutation types, one clean database per run, PostgreSQL 16.15 only, no concurrent load; the oracle is the harness's own set of probes, **not** the two suites of the second group; 42 oracle probes on `user_roles`, `role_permissions`, `audit_log`, `event_outbox` are GRANT-only (UPDATE denied) and are not RLS evidence; DELETE results are attributable to RLS only where the superuser leaf check passed; classification of tests as structural or dynamic and attribution of failures to a table rest on test-name patterns; the fingerprint omits indexes, default ACLs and per-role settings.
    Defects of the analyzer found by code review and **left unfixed during the two campaigns** (the code was not changed during them; several were addressed afterwards, see "Iterations 3–5"; which ones is not re-verified item by item here): an infrastructure failure of one suite group can read as clean or as a detection; the baseline gate covers the oracle only; a failing instance is absent from the summary; the oracle diff is empty when a table is missing from the mutated oracle; no per-process timeout; cleanup in `finally` is fragile if `pg_ctl stop` fails. The label "detected by assertion" in the summaries overstates M8 (error code) and M1 on the five tables above; the field `detected_by_group` ignores structural failures.
  - **Iterations 3–5 (analyzer and harness fixes, 2026-12-16):** labels: `[V]` = read or recomputed on 2026-12-16 from output preserved in the evidence folders; `[C]` = communicated, no preserved primary output. After code review the analyzer, `runNode` and cleanup were corrected (commit `ff0ccfb`, local, not pushed as far as the local ref shows; code claims checked against the committed code by a read-only review without preserved output `[C]`, nothing executed from the commit): a missing or unreadable vitest JSON, exit 124/127 or a missing post-restore JSON is classified as infrastructure failure (never a detection or `n/a`); `runNode` finalizes once (timer, descriptor, active-child release; spawn failure gives 127); a failed analysis gives a `FATAL` line and a non-zero exit code; cleanup is `verified`, `incomplete` or `unverifiable` and is never declared complete if the final process query fails. **The exit-code, `FATAL` and cleanup-state behaviours were exercised only at function level**, not through a real harness run. Checks: 22 of 22 synthetic checks passed `[V]` (`synthetic-checks-n1n2n4.txt`: 22 PASS lines, exit 0; pure functions plus fake and real child processes; the script lives outside the repository, copy in the evidence, SHA-256 `1b8189ae…`, and ran against the working tree whose three changed files have the same SHA-256 as `ff0ccfb`) and a short campaign (BASELINE, `M2_users`, `M3_users`, `M5_audit_log`; 2 mutated reps + 1 restore-only rep) on a new disposable cluster `[V]`: baseline 896 discovered / 848 passed / 48 skipped, 0 hard gate failures, 42 GRANT-only probes (not RLS evidence), restoration identical in 11 of 11 fingerprint pairs (3 reps × 3 mutants + 2 baseline reps; `cmp-restoration.txt`), cleanup `verified` **for that run only**: the process query's silent-failure mode (R2 below) is still open, so `processes_left: 0` is not a proof of absence. The `M2_users` block of that run's `summary.txt` lists a line `F(other tables) 1 tests` in addition to the 3 failures (2 base + 1 structural) that the counters report; **reconciled on 2026-12-16 `[V]` from the vitest JSON of `M2_users_r1` and `M2_users_r2`: it is a presentation artifact of the analyzer, not a fourth failure** (the single structural failure, whose test name does not contain `users`, is printed once as `F(structural)` and again counted as `F(other tables)`; the JSON holds exactly 3 failed tests in both reps; the analyzer was not changed). The iteration-3 and iteration-4 runs are recorded here only by folder and manifest hash (their contents were not re-read). Evidence outside the repository: `C:\saas-inventory-f19-evidence-b6c4-iter5-n1n2n4-1797461097\` (188 entries, `SHA256SUMS.txt` SHA-256 `1d7c5bb4253cb9d97312437aabcf607a1753f73aa2d7dae149dbb478bc6816d1`); iteration 4: `C:\saas-inventory-f19-evidence-b6c4-iter4-fixes-1797460482\` (`beec972290831e7c744e05dfb000eb3ee57011e0cf362821b7a9249a620ff426`); iteration 3: `C:\saas-inventory-f19-evidence-b6c4-iter3-verify-1797460035\` (`2b1111188f982dd73153b6931a0f9581e805eb374957f4fedea017c8dcfd85be`). **Still open and not verified:** the real harness exit code of a campaign with a failed analysis or unverifiable cleanup, the cleanup failure branches, SIGINT, the clone-failure path and the classifier with M4/M6/M7 were not exercised; the short campaign's own exit code was not captured; known residual defects, numbered here for reference: R1 (retry errors keep cleanup `incomplete`), R2 (a failing CIM query may read as 0 processes, a potential risk), R3 (the process query has no timeout), R4 (a late `error` event or a failed timeout kill), R5 (an inexact restoration is labelled infrastructure); N3 (no shutdown flag), N5 (unanchored process match, data directory at the drive root) and N6 (**the short campaign** does not exercise `user_roles`, `role_permissions` or `event_outbox`; the full campaigns mutate `user_roles` and `event_outbox` but never `role_permissions`, which only the oracle probes touch). The second vitest group remains an emulation in the harness's own cluster.
  - **Not covered:** the six H-3 tables; roles other than `app_tenant`; the `prevent_tenant_id_change` trigger itself, `FORCE ROW LEVEL SECURITY`, role attributes and GRANTs (M9/M10); SECURITY DEFINER functions, views, cross-tenant foreign keys.
  - **Status:** **no pending item changes status.** D-2 is not declared closed; H-3 stays `ACCEPTED_RISK`; the sufficiency of the RLS evidence is not decided; **`GAP-F19-RLS-IDOR-DEPTH` stays `open`; FASE 19 is NOT complete; FASE 20 stays not eligible (blocked).**

### AUDIT-RETENTION-AND-TENANT-VISIBILITY *(new, 2026-10-27 — PROPOSAL drafted, awaiting approval; nothing implemented)*

- **What:** the two read-audit families added in FASE 19 (`support.tenant_read`, `platform.read`) have no retention policy, and the tenant cannot see the support activity on its own company.
- **State of the system (verified in the schema and migrations):** `audit_log` is append-only by grants — `app_tenant` and `app_platform` have `SELECT, INSERT` only, no role can `UPDATE` / `DELETE` — with FORCE RLS on
  `tenant_id`; no retention, archive or purge exists; `app_tenant` already has `SELECT` (a tenant-visible endpoint would need **no new grant**, but a deletion job would need a new role / migration).
- **Proposal:** [audit-log-retention-and-tenant-visibility-proposal.md](../security/audit-log-retention-and-tenant-visibility-proposal.md) — keep write / session audits indefinitely (ADR-0015); for the two read
  families, **24 months online → verified archive → delete** by a dedicated least-privilege role, dry-run by default, each run audited, legal hold; and a read-only tenant endpoint behind a **new explicit permission**
  (default: founding Administrador), tenant taken only from the validated context + RLS, a whitelist of event kinds and fields (no platform-admin identity, no IP, no parameter names), bounded pagination and ranges, self-audit.
  Every period is an engineering judgement, not a legal requirement; legal / data-protection validation is requested.
- **Decisions requested:** retention option and archive step; minimisation of PII inside write audits; the retention-role migration; the new permission and endpoint path; whether the support-session reason may be shown
  verbatim and how platform staff appear to the tenant; whether `platform.read` becomes visible.
- **Status:** `open` — proposal only. No row deleted, no job, no endpoint.

### PLATFORM-READS-NOT-AUDITED *(characterised 2026-10-27; option B approved and implemented 2026-10-27)*

- **Scope, verified by HTTP and by reading `audit_log` (`ISO-SUP-23…26`):** `GET /platform/tenants`, `/:id`, `/:id/admin-invitation` and `GET /platform/summary` are pure `@PlatformOnly()` control-plane routes
  (ADR-0032). They never consult a support session (`TenantGuard` returns for `@PlatformOnly()` before its support branch, so `request.supportSession` is never set and the
  `SupportReadAuditInterceptor` — keyed on it — is inert for them). Observed: identical answers (200, same shape) with no session, a read session, a write session, an expired session and a
  suspended target tenant; the only `audit_log` rows of the admin are the session start/end and, for the suspension, `tenant.suspended`. **No read row exists for any of the four, in any state.**
  Refusals (anonymous 401; tenant Administrador 401/403) carry no tenant data and write no row.
- **What they expose:** list / by id → `id, name, slug, status, isDemo, createdAt` (company metadata; the list covers **every** tenant — a support session on tenant A does not narrow it); invitation →
  `id, status, sentAt, expiresAt, acceptedAt, revokedAt` (no email, no token); summary → aggregates only (no tenant id or name). No RLS-protected tenant data, no PII. This is the reason the support-read
  audit did not cover them: the gap it closed was *what support read inside a tenant*.
- **Classification:** *comportamiento esperado por diseño* for the support question (they are not support reads), and a **risk that requires a decision** for the accountability question (should a
  SuperAdmin's control-plane reads be audited at all?). Severity low (P4): company metadata and aggregates, admin-only, no tenant-scoped data.
- **Options (not implemented):** (A) accept and document — no audit of control-plane reads; (B) audit only the two tenant-specific reads (`:id`, `admin-invitation`), tenant-attributable (`tenant_id` = the path
  tenant), same fields and fail-closed rule as `support.tenant_read`; (C) audit all four. Minimal change for B/C: an **opt-in** interceptor/decorator on those handlers (action `platform.read`, actor = the admin,
  route template, outcome, query key names) — **not** a blanket interceptor on `@PlatformOnly()`: `GET /platform/support-sessions/current` is read on every SuperAdmin page render (the support banner) and would flood
  `audit_log`. It must stay GET-only so the writes' own audit rows (`tenant.suspended`, `tenant_admin.invitation_*`, `support_session.*`) are not duplicated, and must not touch `support.tenant_read`.
- **Decision and implementation (option B, `ISO-SUP-23…28`):** only `GET /platform/tenants/:id` and `GET /platform/tenants/:id/admin-invitation` are audited, through an **opt-in** per-handler decorator
  `@AuditPlatformRead(resource)` → `PlatformReadAuditInterceptor` (not a blanket interceptor on `@PlatformOnly()`). `GET /platform/tenants`, `GET /platform/summary` and
  `GET /platform/support-sessions/current` (read on every SuperAdmin page for the support banner) are deliberately **not** audited — pinned by the tests (five banner reads, the list and the summary: no row).
  Row: `action_code = platform.read` (distinct from `support.tenant_read`), `actor_type = platform_admin`, `actor_id` = the verified admin, `tenant_id` = the path tenant **if it exists**,
  `entity_type = tenant`, `entity_id` = the path uuid, `correlation_id`, `ip_address`; `after_state` = `method, route` (template), `resource` (`tenant` | `tenant_admin_invitation`), `outcome`,
  `statusCode`, `queryKeys` (names only). No tokens, cookies, headers, bodies, response data or parameter values (asserted with a secret query value and the admin's own tokens).
- **Behaviour:** fail-closed like `support.tenant_read` — a successful read writes its row before the response leaves; if it cannot be written the read answers 500 with no tenant data and no cause,
  after one attempt (`ISO-SUP-28`, forced over HTTP; reads resume afterwards and the unaudited routes are unaffected). Authorisation is untouched: `@PlatformOnly()` and the guards run first, so
  anonymous 401 / tenant Administrador 401-403 are exactly as before and write no row; the routes still do not read a support session. HTTP answers are unchanged for unknown and malformed ids
  (`:id` 404, invitation 200, malformed 400). An unknown uuid is recorded with `tenant_id = NULL` (the foreign key is never asked to hold it; the invitation route answers 200 for it); a malformed id is
  not audited (nothing was read). Write events (`tenant.suspended` / `activated`, `support_session.*`) stay one row each, no `platform.read` for a POST (`ISO-SUP-27b`).
- **Evidence:** suite `isolation-platform-reads-audit` 7/7 alone; unit `platform-read-audit.interceptor.spec.ts` (6 cases); API unit 833/833; full integration 781 parallel + 31 serial = 812, 0 failed (two full
  runs; the first failed once on a flaw of the characterisation test itself — it compared the *length* of the tenant list across phases, which moves when parallel files register tenants — fixed to compare the
  element shape, no assertion weakened).
- **Residual risk / open:** the audit rows' retention and their visibility to the tenant remain undecided; the list is still an unaudited read of every tenant's company metadata (by decision); `tenant_id`
  is attribution, not proof of authorisation; the interceptor duplicates the small fail-closed pipeline of `SupportReadAuditInterceptor` instead of refactoring that file (left untouched on purpose).
- **Status:** `closed-with-evidence` for option B.

### FINDING-SUPPORT-LEDGER-401 *(new — found and fixed 2026-10-27, FASE 19 regression pass)*

- **Severity: P3, functional (not a leak).** A regression I introduced with `81d4277` (`FINDING-LEDGER-REFERENCE-LEAK`): the movements list and the Kardex (JSON and export) began to take
  `@CurrentUser()` to scope the document references by seller. A platform admin in a support session has no tenant principal, so the ADR-0036 read-through lost those screens: `GET
  /inventory/movements` and `GET /reports/kardex[/export]` answered **401**. Found while verifying the downloads under support (`ISO-SUP-20`).
- **Reproduced before fixing:** `ISO-SUP-22` failed with `401` on the movements list; `ISO-SUP-20` saw the Kardex export 401 (`exp-before.log`).
- **Fix (no permission, migration or ADR change):** a new `@CurrentReaderId()` decorator returns the tenant user's id, or — only when a support session is active — the platform admin's id; the three **read**
  routes use it (writes keep `@CurrentUser()`, so support stays closed to them). A platform admin id is never a `users.id`, so the seller-scope filter matches nothing: support receives the
  rows and the stock arithmetic with the commercial references **masked** (generic label, no number / uuid / reason / actor). **Policy choice for review:** support is treated as a reader
  *without* `sales.orders.view_all` (least privilege); showing support the references would be a one-line change in the decorator's consumer and needs an owner decision.
- **Evidence:** `ISO-SUP-22` (movements, Kardex JSON, xlsx: 200, SALE row served, `Venta` label, order number / uuid absent, three `success` audit rows); `ISO-SUP-20` (Kardex export 200).
- **Status:** `closed-with-evidence`. Note: other seller-scoped reads keyed off `@CurrentUser()` (orders, approvals, returns, payments) were never open to support and are unchanged.

### SUP-READ-NOT-AUDITED *(characterised earlier — fixed 2026-10-26, FASE 19)*

- **Severity: P3 (accountability), not an access-control failure.** ADR-0036's "read-through" lets a platform admin with an active support session
  `GET` the ordinary tenant API (read-only, bound to the session's tenant, every non-`GET` refused — `ISO-SUP-10/12/13`), and the curated
  `support/users` / `support/warehouses` reads. None of those reads left a per-request audit row; only `support_session.started/ended` and the one
  curated write were audited (`ISO-SUP-14` characterised it). The tenant could not later see *what* support read (customer PII, prices, financial data).
- **Reproduced before fixing:** `ISO-SUP-15/16/17/18` failed with zero `support.tenant_read` rows while every read returned 200 (including the curated reads).
  The scope is therefore **all** support GETs, not only the general read-through.
- **Fix (no table, migration or permission):** a global `SupportReadAuditInterceptor` writes one `support.tenant_read` row per GET under a support session,
  through the existing `PlatformAuditLogService` (actor = platform admin, tenant = session tenant, entity = support session; method, route template,
  outcome / status, mode, query **key names**, resource uuid — no values, tokens, bodies or response data). **Fail-closed on success** (the row is written
  before the response; if it cannot be written the data is withheld); on an error outcome a failed audit write is only logged. ADR-0036 amendment.
- **Evidence:** `ISO-SUP-15…19` 5/5 after the fix (4 failed before); `ISO-SUP-14` rewritten to assert the rows; `support-read-audit.interceptor.spec.ts`
  (8 cases, incl. the fail-closed behaviour and a single write attempt on a failed success-audit); API unit 827/827; the whole `test/security` folder 114/114 after the final code change; the full integration run (776 parallel + 23 serial, 0 failed) predates a small reorder of the interceptor's error handling and was **not repeated** afterwards.
- **Residual risk / still open:** (1) **volume** — one row per request, a busy session writes many; no retention or sampling decision was made;
  (2) the rows live in the tenant's `audit_log` but **no tenant-facing view** of them was added or verified; (3) the audit-write-failure path is now ALSO forced over HTTP (`ISO-SUP-21`: JSON and download refused with 500, one attempt each, no data, nothing recorded, reads
  resume when the audit works); (4) the downloads under a support session were exercised (`ISO-SUP-20`: customers, transfers, product catalog, Kardex: 200 and one audited read each; **orders and
  payments exports are 401 for a support principal** because they are keyed off the acting user — pre-existing, ADR-0036 — and are audited as `denied`); (5) platform-only reads that are not
  support reads (`GET /platform/tenants`, `/:id`, `/:id/admin-invitation`, `/platform/summary`) are not audited by this mechanism and were left unchanged — **characterised**, see
  `PLATFORM-READS-NOT-AUDITED` below (decision needed);
  (6) requests refused by the guards (no session, expired, suspended tenant, non-GET) are, by design, not read rows; (7) `correlation_id` is the client's
  `Correlation-Id` header when it is a UUID (project-wide convention, `main.ts`), so it is traceability, not identity; (8) `ip_address` is `request.ip`,
  and the app sets no `trustProxy`: it is the socket peer (not spoofable through `X-Forwarded-For`) but behind a reverse proxy it would be the proxy's
  address — a deployment setting to decide; (9) **retention** of these rows and **tenant access** to them are undecided — a proposal is drafted (see `AUDIT-RETENTION-AND-TENANT-VISIBILITY`); (10) the **Kardex PDF** under a support session is now verified by HTTP with the PDF text extracted (`ISO-SUP-29…31`): masked, tenant-bound, fail-closed.
- **Status:** `closed-with-evidence` for the per-read audit of support GETs; the residual points above stay open.

### FINDING-VA-WRITE-SCOPE *(new, found by the 2026-10-26 HTTP isolation sweep)*

- **Severity: P2 (medium) — intra-tenant authorization gap, not a cross-tenant leak.** Tenant isolation itself held: tenant B
  could not read or act on A's orders (404, no side effect).
- **Description:** the seller-scope rule of `sales.orders.view_all` is enforced on READS only. `OrdersService.getById` and the
  notifications read call `canSeeSellerOf(...)`; `confirm` and `cancel` do not — they apply only the location check. A seller
  without `view_all` cannot even see another seller's order (404) yet can **cancel** it (needs `sales.orders.cancel`) or
  **confirm** it (needs `sales.orders.create`, which every default Vendedor holds), recording payments and committing stock.
- **Reproduction (real PostgreSQL, before the fix, `iso-run3`):** s1 (no `view_all`) `GET /orders/{s2 order}` → 404, but
  `POST /orders/{s2 pending order}/cancel` → **200 `status: cancelled`** (`ISO-VA-03a`) and `POST /orders/{s2 pending
  order}/confirm` with a cash payment → **200 `status: confirmed`** (`ISO-VA-03b`). Source: `orders.service.ts` `confirm`
  (l.421) / `cancel` (l.535) — no `canSeeSellerOf` call.
- **Impact:** a seller can cancel a colleague's pending sale or close it under their own session (the order keeps the original
  `placedByUserId`; the audit row records the actor). Integrity and attribution risk (commission/fraud), not data disclosure.
- **Fix (commit in this block):** both methods hide an order the caller may not see, exactly as the read does (404, before any other
  work, including before the idempotent "already confirmed/cancelled" return that used to expose the order body).
- **Evidence after the fix:** `ISO-VA-03a/b` pass (404, order still pending, no payment row, no movement), `ISO-VA-03c` keeps the
  legitimate paths (owner confirms; `view_all` holder cancels); 4 new unit tests in `orders.service.spec.ts`. Two existing
  integration tests relied on a non-owner reaching the *location* check (`outbox-transactional` rollback, `T3/T4`); their actor now
  also holds `view_all` so the failure under test is still the location authorization — intent kept, nothing weakened.
- **Status:** `closed-with-evidence`. **Behaviour change to note:** a seller without `view_all` can no longer confirm/cancel an
  order another seller placed (default Vendedor included); the Administrador (holds `view_all`) is unaffected.
- **Not covered / still to verify:** other order-id write routes that may need the same scope — `POST /price-approvals`
  (request for a line of another seller's order) and `POST /sales-returns` (return of another seller's order) — were not
  exercised in this sweep.

### FINDING-SELLER-SCOPE-APPROVALS-RETURNS *(new, found by the 2026-10-26 seller-scope follow-up — 4 sub-findings)*

Follow-up to `FINDING-VA-WRITE-SCOPE`: the two order-id write routes the first sweep left open. All are **intra-tenant**
authorization gaps (tenant isolation held: another tenant got 404 and no side effect). Reproduced on 2026-10-26 against real
PostgreSQL **before any fix** with `apps/api/test/security/isolation-seller-scope-approvals-returns.integration.test.ts`
(a seller without `sales.orders.view_all` gets **404** reading the order, yet:)

| ID | Severity | Observed before the fix | Root cause |
| --- | --- | --- | --- |
| `FINDING-APR-REQUEST-SCOPE` | **P2** | `POST /price-approvals` by another seller → **201** (pending approval created under their name, event + audit written), also with `newPrice: 95` (`ISO-APR-02`) | `PriceApprovalsService.request` locks the order but never applies the seller scope; the optional `newPrice` path (`applyPriceEdit`) can **rewrite the unit price and totals of the line**. |
| `FINDING-RET-CREATE-SCOPE` | **P2** | `POST /sales-returns` by another seller → **201**; the default **Supervisor** (`sales.returns.create`, no `view_all`) → **201** (`ISO-RET-02`, `ISO-RET-05`) | `ReturnsService.create` applies only the location check. |
| `FINDING-RET-CANCEL-SCOPE` | **P2** | `POST /sales-returns/:id/cancel` by another seller → **200** (return cancelled, event + audit) (`ISO-RET-11`) | `ReturnsService.cancel` has no scope check at all. |
| `FINDING-RET-IDEMPOTENCY-REPLAY` | P3 | the same `Idempotency-Key` + payload sent by another seller → **201** instead of being refused (`ISO-RET-07`) | the idempotency record is keyed by tenant + scope + key, not by actor, and its lookup runs before any scope check. |

**Impact:** a seller can file price-approval requests (and attempt price edits) on a colleague's sale, and register or cancel
returns of orders they cannot even see — integrity/attribution risk and noise for approvers/warehouse; no data disclosure
across tenants. **What already held (positive controls, all passed before the fix):** `view_all` alone grants no functional
permission (403 without `pricing.discount.request` / `sales.returns.create`); anonymous 401; no-permission 403; malformed and
foreign ids; non-pending / non-confirmed orders (409), non-exceptional line (422), over-return (409); duplicate and concurrent
requests; the owner, the Administrador and a `view_all`+functional role keep working; approvers approve, the warehouse
inspects/resolves.

**Evidence after the fix (23 cases, `ISO-APR-01…11`, `ISO-RET-01…12`, all pass):** the three refusals are 404 with the database
read back unchanged (no approval / return / item row, line price and total, payments, stock, `RETURN` movements, outbox events, audit);
the cross-user idempotency replay is refused; races end 201 + 409 / 201 + 404 with exactly one row and one event; the owner, the
Administrador, a `view_all` + functional role, approvers (approve/reject, confirm) and the warehouse flow (inspect/resolve → one
`RETURN` movement) keep working. Unit specs added in `price-approvals.service.spec.ts` and `returns.service.spec.ts`.

**Status:** `closed-with-evidence` for the four sub-findings.

**Fix (this block):** the seller rule of `FINDING-VA-WRITE-SCOPE` is now one shared function
(`orders/order-seller-scope.ts`) used by order confirm/cancel, `PriceApprovalsService.request` and
`ReturnsService.create`/`cancel` (404 first, before any status-dependent answer); the return idempotency hash now includes the
actor. **Behaviour change to note:** the default **Supervisor** can no longer register a return for another seller's order unless
granted `sales.orders.view_all` (same consequence as order confirm/cancel); approvers still approve/reject any request.

### FINDING-APR-RET-READ-SCOPE — **decided and fixed 2026-10-26 (owner)**

- **Severity: P3.** A seller without `view_all` could **read** another seller's price-approval request and sales return (by id and in the
  list) — those reads were scoped by location only (`ISO-APR-11` / `ISO-RET-12` observations).
- **Decision (owner):** approvals — **option B** with an exception for approvers; returns — **option C**. Recorded as
  [ADR-0040](../decisions/0040-seller-scope-for-order-derived-operations.md); **no new permission**.
  - Approval requests: a seller sees only the requests on their own orders; `pricing.discount.approve` keeps the queue across sellers
    (**within the holder's location scope** — see the 2026-11-06 amendment below); `view_all` widens the seller scope; `view_all` alone does
    not open the queue (still needs `pricing.discount.request` or `.approve`) and grants no action.
  - Sales returns: a seller sees the returns of their own orders; `inventory.returns.manage` (warehouse) keeps every return, bounded by its
    location scope; `view_all` widens it; it grants no inspect/resolve. The `returns-summary` aggregate carries the same predicate.
  - Common: the scope is a SQL predicate (list **and totals**) and a 404 by id with the **same body as a missing resource**; tenant
    isolation and the location scope still apply.
- **Evidence (`ISO-APR-11…14`, `ISO-RET-12…16`, all pass):** own-only lists/totals/by-id, hidden = missing (same body), filters cannot
  widen, list ⇔ by-id for every viewer, approvers / warehouse / `view_all` keep their views, an unassigned Bodega sees nothing, the
  aggregate matches the database truth per role. Unit specs in `returns.service.spec.ts`, `price-approvals.service.spec.ts`,
  `returns-report.service.spec.ts`.
- **Behaviour change / tests touched:** the default Supervisor keeps the queue and every return; sellers' screens show only their own
  documents. One existing test (`GET /price-approvals is gated by @RequireAnyPermission`) had the Administrador file the request and a
  Vendedor read it — it now has the Vendedor own the order, so it still proves the permission gate.
- **Amendment 2026-11-06 (F6-H1, owner decision — location scope of the approvers):** "keeps the queue" is about **sellers**, not locations.
  The founding **Administrador** reaches every location of its tenant (ADR-0035's exception); a **Supervisor** or any other holder of
  `pricing.discount.approve` reaches only the requests whose order's location is **among its assigned locations** (none = nothing), for
  list, by-id read, `approve`, `reject`, the price edit and `GET /reports/approvals-summary` alike; out of scope = 404 (403 for a foreign
  `locationId` filter on the report). A Vendedor may file requests but never approve/reject. Before this, `resolve` did not check the
  location while the reads did (finding H1 of the F6 audit). Code: `PriceApprovalsService.list/getById/resolve`. Tests rewritten:
  `f6-h1-approval-location-scope.integration.test.ts`; existing suites whose Supervisors approve now assign them the order's location. See the
  amendment of [ADR-0040](../decisions/0040-seller-scope-for-order-derived-operations.md).
- **Evidence (F6-H1, 2026-11-06):** `f6-h1-approval-location-scope.integration.test.ts` **8/8** — Administrador global within its tenant (list, detail,
  approve with price edit, reject at another location); Supervisor assigned to location 1 resolves location 1 and gets 404 (identical to a missing id,
  no write) on location 2; Supervisor with no assignment sees nothing; Vendedor 403 / anonymous 401; other tenant 404; `approvals-summary` follows the
  same scope — run with the F19 profile without reset (`vitest.integration.f19.noreset.f6.config.ts`) against `127.0.0.1:55460/saas_inventory_f19_test`
  (results supplied by the owner); `price-approvals.service.spec.ts` 41/41; ESLint and both `tsc` passes clean.
- **Regression evidence (executed by the owner, not by the assistant):** the five suites touched by the new location assignments —
  `sales-exceptional-pricing`, `sales-events`, `sales-summary-exceptional`, `sales-transition-concurrency`, `approvals-summary` — were run with the
  no-reset configuration `vitest.integration.f19.noreset.regression.config.ts` against the isolated F19 instance
  `127.0.0.1:55460/saas_inventory_f19_test`: **Test Files 5 passed (5); Tests 77 passed (77); 0 failed** (started 11:41:47, duration 39.20 s). The
  per-suite split was not reported; the result is the aggregate above.
- **Status:** `closed-with-evidence` (2026-10-26 part); the 2026-11-06 amendment is **reported as passing** `[C]`: H1 integration 8/8, five regression suites 77/77 (owner's runs),
  unit 41/41. This does not close FASE 19 nor `GAP-F19-RLS-IDOR-DEPTH`.

### FINDING-F6-H2-APPROVAL-LOCK-ORDER *(new, 2026-11-06 — F6 audit H2-A / H2-B; fixed; reported as passing `[C]`)*

- **Found (dynamic, before the fix):** two concurrent approvals editing different lines of one order left `orders.subtotal/discount_total/total`
  at 148 / 92 / 148 while the lines summed to 153 / 87 / 153 (lost update); an approval-with-edit racing `confirm` made PostgreSQL abort the
  confirmation with a deadlock (HTTP 500). Cause: `PriceApprovalsService.resolve` locked `price_approvals` first and rewrote the order totals without
  the `orders` lock, inverting the documented order of `confirm`.
- **Fix:** one canonical order for every writer, `orders` → `price_approvals` → `order_items` → `inventory_balances`; `resolve` reads the request
  unlocked, locks the order, locks the request and re-validates; `OrdersService.cancel` marks pending requests `cancelled` before releasing stock.
- **Evidence:** `f6-h2-approval-totals-concurrency.integration.test.ts` **8/8** (owner's run on the F19 profile without reset): both edits kept and
  totals equal the sums of the lines; `confirm` ‖ approval-with-edit with no deadlock (confirm 409, approval 200); a waiting approval holds neither the
  request nor the lines; approve ‖ approve and approve ‖ reject resolve exactly once (one event, one audit row). Unit 41/41.
- **Still open from the same audit (not touched):** H3 no default hard floor, H4 best-effort audit, H5 stale self-approval wording, H6 flat
  `.approve` grant. **`GAP-F19-RLS-IDOR-DEPTH` stays open; FASE 19 is not closed.**
- **Status:** `closed-with-evidence` for H2 (8/8); the regression suites of the previous entry passed (5 files, 77 tests, owner's run on F19).
  H3, H4, H5, H6 and `GAP-F19-RLS-IDOR-DEPTH` remain **open**.
  *[Update 2026-12-03: for H5, see the next entry. H3, H4, H6 and `GAP-F19-RLS-IDOR-DEPTH` are unchanged.]*

### FINDING-F6-H5-SELF-APPROVAL-WORDING *(F6 audit H5; review and correction of 2026-12-03)*

- **Found `[V]` (read from code and documents):** after the 2026-10-26 amendment of [ADR-0022](../decisions/0022-pricing-tiers-and-discount-approval.md) (no separation-of-duties block), three places still said otherwise or were out of date: the role-editor help of
  `pricing.discount.approve` in `apps/web/src/lib/core/permission-labels.ts` ("No puede aprobar las suyas"), the class comment of `price-approvals.service.ts`, and the `pricing.discount.approve` row of the permission table in
  [database.md](../architecture/database.md). The `pricing.discount.request` row still named `min_price` instead of `base_price` (amendment of 2026-10-05), and the comment of the price-edit method described the lock order used before F6-H2. The review is
  based on the label "stale self-approval wording"; no original F6 audit report was found in the repository, so the scope of H5 as read here is `[INF]`.
- **Correction:** the help text and the two comments in `a02db0240f8f5cdb02d907ed5910db70fe11ea28`; the two permission rows of `database.md` in the commit that records this entry. No behaviour changed.
- **Checks `[V]`** (run by the assistant on 2026-12-03, on the working tree later committed; output not preserved as a file): `price-approvals.service.spec.ts` 41/41; 8 web test files for permission labels and roles, 26/26; lint and typecheck of `apps/api` and `apps/web`, exit code 0.
  No integration test, full suite or browser check was run, and no test asserts the new wording.
- **Not changed:** older statements that already carry a 2026-10-26 update note (`security.md`, `modules.md`, the FASE 13 text of `database.md`, `f17-screen-catalog.md`) are kept as history. A new search for other stale wording beyond the places reviewed was not made.
- **Status:** `fixed-pending-validation`. Closing it is the owner's decision.

### FINDING-APR-NEWPRICE-ROLLBACK *(new, 2026-12-03 — found in the F6-APR H3–H6 review; not part of H3–H6)*

- **Found `[V]` by reading the code; not reproduced:** `PriceApprovalsService.request` writes `newPrice` to the line and then, if the line is no longer exceptional, throws `422` inside the same tenant transaction, so the write is rolled back. The comment there says the seller correctly
  lands on "no approval needed". The unit test of that case (`price-approvals.service.spec.ts`) asserts the write call on a test double, which rolls nothing back; no integration test of the case was found.
- **Impact `[INF]`:** after a rejection, "Editar precio" with a value at or above `base_price` returns an error and the line keeps the rejected price. The order-detail screen (`order-actions.tsx`) also offers no cancel while an exceptional line lacks approval.
- **Options (proposed, none approved):** persist the price and answer successfully without creating a request (changes the response contract); a separate price-edit endpoint; or restrict the screen to prices below `base_price` and allow cancelling.
- **Needed:** the owner's decision on the contract, then a change and an integration test that reads the line back after the request.
- **Severity:** P2 (proposed). Not classified by the owner as blocking or not blocking for FASE 19.
- **Status:** `open`.
- **Update 2026-12-03 — reproduced `[V]`** (this supersedes "not reproduced" and "no integration test of the case was found" above): integration test `apps/api/test/sales/price-approval-defects-characterization.integration.test.ts`, embedded `pg-verify verify`
  (PostgreSQL 18.4, port 55490), filtered to that file, on `da10b23` plus the then untracked test: 1 file, 2/2 passed, `COMPLETED`, exit 0. After a rejection, `newPrice` 100 (= `base_price`) answered `422`; read back from the database, the order stayed `pending` with line and total at 70, still exceptional,
  the request `rejected@70`, and `confirm` answered `409`. Control: `newPrice` 85 answered `201` and was persisted. Evidence (assistant's run): `%USERPROFILE%\Documents\saas-inventory-evidence\apr-defects-20261203-112604\`,
  `SHA256SUMS.txt` sha256 `c5c015618617c3cf909c705a7a2191bdbbe885f438c571157f2c23efc0d065aa`. The test passes **because** the defect is present: it is not a regression guard of a correct behaviour. It reproduced again in the run recorded in the next entry. The defect is **not** fixed. *[Superseded by the next update.]*
- **Update 2026-12-03 — contract decided and implemented** (owner; [ADR-0022](../decisions/0022-pricing-tiers-and-discount-approval.md), amendment of 2026-12-03, which holds the contract; no earlier rejection required). `request` saves an exceptional line raised to `base_price` or above and answers `200` `price_updated`;
  `409` before any write while a request is pending; `422` without writing for a regular line; the line is read after the order lock; every `newPrice` change is audited (`order.line_price_changed`), not best-effort.
- **Also corrected in the same work** (found in the N-1 review): the order screen kept the payment amount it had when mounted, so a total changed by a refresh would have left Confirm blocked (inferred from the code, not reproduced before the fix); the line was read before the order lock; the price change had no audit of the previous price; the DTO text implied a prior rejection.
- **Checks `[V]`** (assistant's runs, 2026-12-03, on the uncommitted working tree over `ce70ae9`; only the `pg-verify` output was preserved as files): `apps/web` unit tests **138 files, 1012/1012**; `apps/api` `src/sales/pricing` unit tests 65/65; lint and typecheck of both apps, exit code 0.
  The whole `apps/api` unit suite: **1669/1670, one failure** in `src/database/migration-integrity/ci-workflow.spec.ts` (expects 5 `node-version` entries in `ci.yml`, finds 6). Neither file is modified by this work; the Git history shows `ci.yml` last changed in `4874f43` and the spec before it, so it is read as pre-existing `[INF]` (not re-run on a clean tree). Not fixed here. *[Update 2026-12-03: see `FINDING-CI-WORKFLOW-NODE-COUNT`.]*
  Embedded `pg-verify verify` (PostgreSQL 18.4, port 55490) filtered to `approval sales-exceptional-pricing sales-transition-concurrency sales-summary-exceptional isolation-seller-scope`: **Test Files 11 passed (11); Tests 141 passed (141)**; the serial phase matched no file; `COMPLETED`, exit 0.
  Evidence: `%USERPROFILE%\Documents\saas-inventory-evidence\apr-newprice-fix-20261203-115011\` (copies of the changed files, diff and output), `SHA256SUMS.txt` sha256 `23865bbe9d7a0e528abdf550d21cd40e936039bef5d6d2fcd19c8c0dbf0e132b`. The documents were edited after that run.
- **Limits:** one run, PostgreSQL 18.4 only; not the full integration suite; no browser check. The read-after-lock test was not run against the previous code. API clients other than the web were not searched for.
- **Not changed:** the order screen still hides Cancel while an exceptional line lacks approval (owner decision pending), and its notice still says "precio mínimo" although the trigger is `base_price`.
- **Status:** `fixed-pending-validation`. Closing it, and whether it blocks FASE 19, are the owner's decisions.

### FINDING-APR-REQUEST-LOCATION-SCOPE *(new, 2026-12-03 — L-1 of the N-1 review; not reproduced)*

*[Update 2026-12-16: corrected and verified — see section L.]*

- **Found `[V]` by reading the code:** `PriceApprovalsService.request` applies the seller scope (ADR-0040) but does not call `LocationAuthorizationService`, while `OrdersService.confirm` does; no such call was seen in `OrdersService.cancel` either. The F6-H1 amendment of ADR-0040 lists the reads, `approve` and `reject`, not `POST /price-approvals`.
- **Potential impact `[INF]`, `[NV]` in execution:** a holder of `pricing.discount.request` without the order's location among its assignments could file a request, or change the price with `newPrice` (now also up to `max_price` without approval), on an order it can see. ADR-0024 and ADR-0035 were not reviewed in depth.
- **Options (proposed, none approved):** `request` requires access to the order's location; review `cancel` in the same decision; or record that these routes are governed by the seller scope only.
- **Needed:** the owner's decision, then an integration test and, if so decided, the check.
- **Severity:** P2 (proposed). Not classified by the owner as blocking or not blocking for FASE 19.
- **Status:** `open` (decision pending).

### FINDING-APR-RESOLVE-ORDER-STATUS *(new, 2026-12-03 — found while correcting H5; potential risk, not part of H3–H6)*

- **Found `[V]` by reading the code:** `PriceApprovalsService.resolve` locks the parent order but does not check its status; `OrderItemsRepository.updatePriceWhilePending` leaves that check to the service; and `OrdersService.confirm` skips the approval gate when
  `tenant_price_policies.exceptional_discount_requires_approval` is `false`.
- **Potential impact `[INF]`, `[NV]` in execution:** with that policy off, an order could be confirmed while a request is still `pending`; approving it afterwards with another price would rewrite the line and the totals of a confirmed sale. No endpoint to turn the policy off was found in the API.
  Whether a database constraint, trigger or grant prevents the write was not checked.
- **Options (proposed, none approved):** `resolve` requires a `pending` order; `confirm` cancels pending requests; or both.
- **Needed:** an integration test with the policy off, and a correction if it reproduces.
- **Severity:** P2 (proposed). Not classified by the owner as blocking or not blocking for FASE 19.
- **Status:** `open` (`to-verify`). *[Superseded by the updates below.]*
- **Update 2026-12-03 — reproduced before the fix `[V]`:** same run and evidence as the reproduction of the previous entry (`apr-defects-20261203-112604`; the policy row was written directly to the disposable database). With the policy off, `confirm` answered `200` with a request still `pending`; approving it with
  price 75 answered `200`, and the confirmed order read back with line, subtotal and total at 75, payments at 70 and the request `approved@75`. So no constraint, trigger or grant prevented the write in that run.
- **Update 2026-12-03 — correction:** `resolve` now answers `409` to an **approval** when the locked order is not `pending`, before computing or writing anything. Rejecting stays allowed, and re-approving an already approved request stays idempotent. `confirm` and the policy were not changed, so an order can still be
  confirmed with a request left `pending` when the policy is off. Unit tests added to `price-approvals.service.spec.ts`; the case in the integration test above now asserts the corrected behaviour (the file name still says "characterization", which now applies only to `FINDING-APR-NEWPRICE-ROLLBACK`).
- **Checks `[V]`** (assistant's runs, 2026-12-03, on the uncommitted working tree over `da10b23`): `price-approvals.service.spec.ts` 45/45; lint and typecheck of `apps/api`, exit code 0 (output of these three not preserved as a file). Embedded `pg-verify verify` (port 55490) filtered to
  `price-approval sales-exceptional-pricing sales-transition-concurrency f6-h2`: **Test Files 4 passed (4); Tests 45 passed (45)** (2 + 20 + 15 + 8); the serial phase matched no file; `COMPLETED`, exit 0. With the policy off, approving after `confirm`, with and without a price, answered `409` and changed nothing;
  rejecting answered `200` and left the order unchanged. Evidence: `%USERPROFILE%\Documents\saas-inventory-evidence\apr-resolve-status-fix-20261203-113408\` (tested files, diff and output), `SHA256SUMS.txt` sha256 `71ee029d053ee4ef07d11798c0ed9bc2cc78fa54fbd84486afe394f1cf65b950`.
  After that run, one alignment space was restored in a class comment of `price-approvals.service.ts`; the unit spec, lint and typecheck were run again (45/45, exit 0), `pg-verify` was not.
- **Limits:** one run, PostgreSQL 18.4 only; not the full suite. The reproduction did not read events, audit rows or inventory movements, and the integration case does not either (the unit test asserts that no domain event is appended). A cancelled order is covered by the unit test only. No data was searched for sales already altered this way.
- **Status:** `fixed-pending-validation`. Closing it is the owner's decision.

### FINDING-APPROVER-WAREHOUSE-WORKFLOWS *(new — result of the cross-seller attack matrix, no defect)*

- `approve` / `reject` (`ISO-APV-01…07`) and `inspect` / `resolve` (`ISO-RTW-01…07`) were attacked by the owner, another seller, `view_all`
  alone, `view_all` + seller permissions, no-permission and anonymous callers, other-tenant and malformed ids, invalid states and
  concurrent requests, with a database read-back after every refusal (status, dispositions, line price / totals, payments, stock,
  `RETURN` movements, outbox events, audit). **No defect found:** sellers and `view_all` get 403 with nothing changed; approvers and
  the warehouse (Supervisor, Administrador, Bodega with its location) act across sellers by design; races end with exactly one decision
  event / one `RETURN` movement. **Limits:** the unassigned-location Bodega is refused by the location scope; price edits beyond the
  approver edit were not attacked. (The ledger document labels were audited afterwards: `FINDING-LEDGER-REFERENCE-LEAK`.)
- **Status:** `closed-with-evidence` (no finding).

### FINDING-LEDGER-IMPORT-JOB-ID *(new — found and fixed 2026-10-26, FASE 19 ledger second pass)*

- **Severity: P4.** `referenceId` of an Excel-import movement = the import job uuid, returned to every `inventory.view` holder; the job routes need
  `import.execute`, so the reader cannot open it. Reproduced (`ISO-LED-10`, first run) and fixed in `MovementsService.toResponse`; the Kardex never carried it.
- **Status:** `closed-with-evidence` (`ISO-LED-10`, unit spec).

### FINDING-LEDGER-REFERENCE-LEAK *(new — found and fixed 2026-10-26, FASE 19 ledger audit)*

- **Severity: P3 (intra-tenant disclosure of commercial metadata).** Any `inventory.view` holder — the default Vendedor included — read, in
  `GET /inventory/movements`, another seller's **order number** (`Venta #ORD-…`, `Pedido #…`), the **order uuid**, the free-text
  reason and the **actor**; the Kardex JSON and its xlsx / pdf export carried the order number (also on return rows) and the return
  number appeared in the movement list. Found by reading the services/repositories, then **reproduced before fixing**: `ISO-LED-01/02/03/06`
  failed on the first run ("owner sees the other seller's order number"). No stock figure or cost was involved and no other tenant's data.
- **Fix (no new permission, no migration):** ADR-0040 point 5 — the reference is resolved under the seller scope of the order
  (`ledgerOrderReferenceScope` / `ledgerReturnReferenceScope` in `sales/orders/order-seller-scope.ts`): own orders unless
  `sales.orders.view_all`; returns also for the warehouse (`inventory.returns.manage`). Rows and stock arithmetic stay for everyone;
  an out-of-scope reference shows a generic label and no number / uuid / reason / actor. The export inherits it (built from the same response).
- **Behaviour change:** the default Supervisor and Bodega no longer see order numbers in the ledger (they keep return numbers).
- **Evidence:** `ISO-LED-01…07` pass after the fix (matrix section "inventory ledger"); unit specs in `movements.service.spec.ts` and
  `kardex-report.service.spec.ts`. The xlsx case (`LED-04`) failed on the first run only because of a case-sensitivity slip in the
  test itself (the helper lower-cases the sheet text); the leak it covers goes through the same `getKardex` response as the JSON case.
- **Second pass (transfers, imports, typed text):** attacked over HTTP (`ISO-LED-08…12`, incl. xlsx cells and real PDF text). Transfer
  codes are not restricted information (the transfers list serves them to every `inventory.view` holder) and transfer movements carry no
  free text: no leak. Import movements leaked the **import job uuid** through `referenceId` — `FINDING-LEDGER-IMPORT-JOB-ID` (P4, opaque id of
  an `import.execute` object), reproduced then fixed by dropping `referenceId` on `import_job` rows. The typed `reason` of receipts / adjustments
  is shown to every ledger reader **by decision** (operator audit trail; masking it would defeat the ledger) — accepted risk, pinned by `LED-11`.
- **Third pass (reports and transfer notes) — `closed-with-evidence`, no defect:** `ISO-LED-13…18` attacked `sales-summary`, `payments` (+ export), `movements-summary`,
  `transfers-summary`, `imports-summary`, the transfers list / detail / xlsx / pdf export and the transfer `notes` over HTTP with two tenants. Seller scope
  holds on `sales-summary` and `payments` (a seller's `placedByUserId` / customer / seller filters cannot widen it); the inventory aggregates are
  tenant-wide by design and carry no order reference or free text; `imports-summary` is `import.execute` only and tenant-isolated; create-time transfer
  `notes` are served to `inventory.view` holders by the transfers list / detail (warehouse text, **accepted risk**, like the typed ledger reasons) and are in
  no download or ledger row; receive-time `notes` are persisted and returned by no route.
- **Fourth pass (`ISO-LED-19…21`) — `closed-with-evidence`, no defect:** `inventory-summary` (exact per-tenant totals 40 / 70; tenant-wide for `inventory.view` holders by design;
  cost totals field-gated on `pricing.cost.view`; a foreign warehouse / location / category id answers exactly like a non-existent one), `product-catalog` (own tenant only;
  a foreign id or search is indistinguishable from "nobody has it"; no cost / floor price in any row; unknown steering parameters are 400; the total of a page past the end
  is 0 by documented design) and **transfer cancel** (the route has no body: `notes` and any other field are ignored — 200, never stored; read back from the transfer, receipt
  and audit tables; seller 403, other tenant 404, double cancel 409).
- **Still open / not verified:** a tenant owner may want a switch to hide typed reasons / transfer notes from sellers (not built, no evidence it is needed).
- **Test fragility CONFIRMED and FIXED (test only) — `platform-summary`:** › "suspending a tenant moves it from the active bucket to the suspended bucket (delta assertion)" failed once in a
  full parallel run (`expected +0 to be -1`) and passed alone and in later full runs. **Reproduced deterministically** (a temporary copy of the test, since deleted, that registers ONE tenant
  between its two snapshots, as another file does in parallel) with the identical signature `expected +0 to be -1`. Cause: the test compares deltas of GLOBAL tenant counts
  (`byStatus.active`, `totalCount`) over a table every parallel file inserts into; the product (`count(*) filter …`) is correct. Not a product defect. The exact assertions must stay exact —
  the semantic ("this suspension moves one tenant from active to suspended") needs a quiet table, so the faithful fix is to run this file in the **serial** phase, not to loosen the comparison. **Done:** the file is now `platform-summary.serial.integration.test.ts`, which the existing
  `vitest.integration.config.ts` excludes from the parallel phase (`exclude: **/*.serial.integration.test.ts`) and `vitest.integration.serial.config.ts` includes — no script change. Assertions unchanged
  and exact. Verified: it ran in the serial phase only, alone 8/8, and in the full run (774 parallel + 31 serial = 805, 0 failed). Production untouched.
- **Test fragility CONFIRMED and FIXED (test only) — `bulk-receipts`:** › "DOUBLE SUBMIT: the same Idempotency-Key loads the stock once" failed once in a full parallel run (409 "clave … ya se usó con un
  archivo … distintos") and passed alone and in later full runs. **Reproduced at the cause:** two ExcelJS builds of the same rows are byte-identical within a second
  (`0190902686f10b27` = `0190902686f10b27`) and differ across a second boundary (`bca4ef83b9a17147`), because the workbook's `created` / `modified` properties are stamped at
  second precision (read back: `…:17.000Z` vs `…:18.000Z`). The request hash is `sha256(file bytes | location | date)`, so the contract is "same FILE" — which the real retry satisfies —
  and the test builds the file twice. Not a product defect; the idempotency semantics are right. **Done:** the `post` helper accepts a prebuilt `Buffer`; the DOUBLE SUBMIT test and the concurrent-submits test (three builds raced the same way) build the workbook once and send those exact bytes (the first also asserts the
  hash is unchanged); the deliberately different file stays a separate build. Verified: 9/9 three times, and with a 1.2 s pause forced between the two submissions (a temporary copy, deleted) the test still passes — it no
  longer depends on crossing a second boundary. The idempotency assertions are untouched; production untouched.
- **Status:** `closed-with-evidence` for order / return references; the points above stay pending.

### FINDING-IMP-FOREIGN-REF-500 *(new)*

- **Severity: P3 (low) — robustness; the database blocked the cross-tenant reference.**
- **Description:** `POST /imports` accepts `defaultLocationId` / `mappingTemplateId` as multipart text fields and passes them to
  the job update without checking that they belong to the caller's tenant (or are UUIDs). The composite foreign keys
  `(tenant_id, default_location_id)` reject a foreign id, but as an **unhandled `500`** — after the uploaded file was already
  written to object storage (orphan object).
- **Reproduction (before the fix, `iso-run3`, `ISO-IMP-05`):** tenant B uploads with `defaultLocationId` = A's location id →
  `500 INTERNAL_ERROR`; server log: `Failed query: update "import_jobs" set "default_location_id" = … ` (FK violation). No A
  data was written or returned, and the same 500 occurs for any non-owned id, so it is not an existence oracle.
- **Fix (commit in this block):** `ImportJobService.assertReferencedIdsBelongToTenant` — UUID format → 400, must exist in the tenant
  → 404 — runs before the file is stored.
- **Evidence after the fix:** `ISO-IMP-05` — foreign / unknown / malformed ids are refused (404 / 400), no job is created in A or B,
  own ids still work. **Status:** `closed-with-evidence`.

### DECISION-SELF-APPROVAL — **decided 2026-10-26 (owner)**

> **Decision:** anyone holding `pricing.discount.approve` may resolve a price request, their own
> included. Recorded as an amendment to ADR-0022. Code, UI and tests changed to match in a separate
> commit (the service no longer special-cases `pricing.policy.manage`; the ApprovalActions UI no longer
> hides the buttons for the requester). **Status: `fixed-pending-validation`** — API unit 778/778 and
> web unit pass; the real-PostgreSQL proof is in `PG-VERIFY-FULL-RUN`. Note for FASE 19: by default
> only the Administrador holds both `.request` and `.approve`; treat `.approve` as privileged.
> The entry below is the original finding, kept for history.

- **Description (original finding):** `PriceApprovalsService.resolve` now lets a holder of `pricing.policy.manage`
  resolve **their own** exceptional-discount request (`price-approvals.service.ts:304-310`, comment:
  "owner decision"). At least six documents still state the requester can **never** resolve their own
  request (`CLAUDE.md`, `roadmap.md` FASE 13, `security.md:164`, `modules.md:216`,
  `f17-screen-catalog.md:622`, `frontend-screen-specs.md:275`). No ADR records the exception:
  ADR-0022 was amended on 2026-10-05 (see `DOC-ADR0022-TRIGGER-DRIFT`) but that amendment says
  nothing about who may resolve a request.
- **Evidence:** *static* — introduced in `b198a7d` (2026-10-23); test `P7` (requester blocked) and
  `P25` (tenant admin allowed) both exist and are consistent with the code; migration `0049`
  backfills the permissions to admins.
- **Severity / risk:** P2. It diverges from the documented separation-of-duties rule without a
  recorded decision. Whether it stays, is narrowed (e.g. extra audit or a second approver) or is
  reverted is the owner's call; this register does not prejudge it.
- **Proposed phase:** before FASE 19 (decision), then docs.
- **Dependencies:** owner decision.
- **Acceptance:** an ADR (or ADR-0022 amendment) states the exception, its audit requirement and
  scope; the six documents are aligned.
  *Review of 2026-11-25:* **first clause MET `[V]`** — the amendment "no separation-of-duties block on resolving a request" (2026-10-26) in
  `docs/decisions/0022-pricing-tiers-and-discount-approval.md` states the exception, its scope (by default the Administrador) and its audit trail (`requested_by == approved_by` in `audit_log`).
  **Second clause NOT demonstrated** — no evidence that the six documents were aligned; the wording drift is tracked as F6 audit item H5 (`H3-H6-LABELS`, open).
- **Status:** `fixed-pending-validation` (was `open — needs an owner decision`).

### FINDING-CI-WORKFLOW-NODE-COUNT *(new, 2026-12-03 — found while checking `FINDING-APR-NEWPRICE-ROLLBACK`)*

- **Found `[V]`:** `apps/api/src/database/migration-integrity/ci-workflow.spec.ts` expected 5 `node-version: 20` entries in `ci.yml` and found 6, so the `apps/api` unit suite failed (1669/1670 on the working tree of that finding).
- **Cause `[V]` (Git history):** `4874f43` added the `privacy-guard` job to `ci.yml` and did not update the spec; the workflow had 5 entries in its parent and has 6 at `b6556a6`. The job is intentional: the commit message announces it and the workflow comments its purpose. It installs nothing, so the count of frozen installs stays 4.
- **Correction:** the expectation is 6 and its comment names both jobs that install nothing. `ci.yml` was not changed.
- **Checks `[V]`** (assistant's runs, 2026-12-03, on the uncommitted working tree over `b6556a6`; output not preserved as a file): `apps/api` unit suite **105 files, 1670/1670**; lint and typecheck of `apps/api`, exit code 0.
- **Limits:** local run only. No GitHub Actions run was made or consulted, so nothing changes about the CI job of `PRIVACY-GUARD`, and that entry keeps its status.
- **Status:** `fixed-pending-validation`. Closing it is the owner's decision.

### PRIVACY-GUARD *(new, 2026-12-01; updated 2026-12-02 — local pre-push guard against publishing protected strings; implemented; tests, real-pattern audits and a real `git push` in a disposable environment recorded; CI not run; `open`; **classified by the owner as BLOCKING for closing FASE 19** — **closed 2026-12-03 by owner decision with accepted limits**; see "Closure" at the end of the entry)*

*Identifier note:* the guard's own documents call it "REV-05 / U1". That "U1" has nothing to do with the "U1–U4" of the reset-guard series (`F19-RESET-GUARD`). This entry is named `PRIVACY-GUARD` to avoid the collision; `REV-05` is not defined anywhere else in the repository.

- **What exists `[V]`** (`git`, code and documents): commit `4874f430cdfc1a9d419c7fbcd51c1e0e989f4aef` (2026-12-01; `eaf7984245ff0ed79c32c79277b03fe70c0271c5` since the history rewrite of 2026-12-03), `security(privacy-guard): add a pre-push guard against publishing protected strings`, 11 files: `.githooks/pre-push` (executable bit `100755` in the index), `tools/privacy-guard/` (`cli.mjs`, `guard.mjs`, `guard.test.mjs`, `push.test.mjs`, `test-helpers.mjs`, `README.md`), a job `privacy-guard` in `.github/workflows/ci.yml`, three scripts in `package.json`, `CONTRIBUTING.md` and `docs/security/privacy-guard.md`. It is the only commit that touches the tool.
- **What it does, and no more:** the hook refuses a push when an object it would send contains one of a set of protected strings, and refuses a non-fast-forward update of `refs/heads/develop`. It fails closed. The strings are held outside the repository (`<git-common-dir>/privacy-guard/`) and are deliberately not written in this register. It removes nothing from the history. Operations, limits and bypasses: [privacy-guard.md](../security/privacy-guard.md) (they are not repeated here).
- **Local configuration `[V]`** (read-only `git config --get core.hooksPath`, 2026-12-01; read again on 2026-12-02 in the preflight of U-C with the same result, `.githooks` — that second reading is preserved: `00-preflight.txt` of the U-C evidence, line 7, `main core.hooksPath (unchanged)=.githooks`): `core.hooksPath` is `.githooks` in the main clone. This shows that the hook is **configured** there; it does **not** show that it works. It says nothing about other clones or worktrees (at the time of writing, 2026-12-01, the three linked worktrees contain no `.githooks/pre-push`; a read-only listing made in the session on 2026-12-02, **after** U-C, **not preserved** and therefore not archived evidence, showed that they still contain only `pre-commit` and no `.githooks/pre-push`). *[Update 2026-12-02: the `core.hooksPath` reading is unchanged (`.githooks`). That Git does invoke the hook through a relative `core.hooksPath` is now shown in a disposable repository (U-C, below); the main clone has not been used for a real push.]*
- **Test evidence `[C]` — historical, 2026-12-01:** the message of `4874f43` reports **145 tests, 144 passed locally and 1 skipped** (the symbolic-link case, which the development account cannot create). The figure comes from that commit message. **No output of that run is preserved** (no log, no exit code, no evidence directory) and it has not been reproduced since. A static count of test declarations is not comparable with the figure and is not used against it. It is a communicated result, not a reproducible proof, and it closes no control. *[Update 2026-12-02: reproduced with preserved output — U-A below: the same totals, 145 / 144 / 0 failed / 1 skipped.]*
- **NOT VERIFIED `[NV]`** *(state at 2026-12-01, kept as history; what changed on 2026-12-02 is in brackets)*:
  - **Effective behaviour of the hook on a real push:** no push to the real remote has been made. The documents report that the audit mode and the real shim, fed with the description of a push, **rejected the 59 local commits that existed at that moment** and accepted the clean prefix and the published base; that check has no preserved output (`[C]`, not a reproducible proof). *[Update 2026-12-02: the audit and the shim check was repeated with preserved output on the real patterns (U-B); a real `git push` that invokes the hook was shown in a disposable environment with synthetic patterns (U-C). Still **not** done: a push from the main clone to the real remote.]*
  - **The CI job `privacy-guard`:** the commit message says it "has not run yet"; no later evidence exists. *[Unchanged on 2026-12-02: still not run.]*
  - Reproducible execution of the tests (`pnpm test:privacy-guard`); other clients, clones and machines; the three linked worktrees. *[Update 2026-12-02: the reproducible execution of the tests is done (U-A). Other clients, clones, machines, operating systems and the three linked worktrees remain unverified.]*
- **Validation units run on 2026-12-02** `[V]` — each was executed in the Claude Code session at the owner's request and under the owner's separate, exact authorization; the output is preserved **outside the repository** (not reproducible from it alone) and is evidence kept under that authorization, **not** an independent verification by a third party. Each is **one execution per case**; none closes the entry. HEAD of the main repository for all three: `f3f3adbb2a48a4bff9c43c721aad53382c8061ac`, branch `develop`, clean tree, nothing staged, before and after.
  - **U-A — the suite.** `pnpm test:privacy-guard` (that is `node --test --test-reporter=spec tools/privacy-guard/guard.test.mjs tools/privacy-guard/push.test.mjs`): **145 tests in 21 suites, 144 passed, 0 failed, 0 cancelled, 1 skipped**, exit code 0, 53.2 s, empty standard error. The skipped test is "the patterns file replaced by a symbolic link", skipped because the Windows development account cannot create a symbolic link (the output says "symbolic links cannot be created here"); it is the case that would run on the Linux runner. Evidence: `%USERPROFILE%\Documents\saas-inventory-evidence\privacy-guard-ua-20261202-093324\`; SHA-256 of its `SHA256SUMS.txt`: `92b68611d99f8052cd49685bd30bfd9aeb3e7a6db6875d57346bb0c43541976d`; of `00-preflight.txt`: `f0c6702d10cd198d30fce2df27dc6e871a7fa92a09a8da489a77689f61a749f9`; of `10-stdout.txt`: `af7589640ad18b6ba8933e11172ceefd60c3b3b8271121ff36f4247930f1629c`; of `12-exitcode.txt`: `9a271f2a916b0b6ee6cecb2426f0b3206ef074578be55d9bc94f6f3fe3ab86aa`.
  - **U-B — the real patterns, read-only, no push and no remote.** Integrity of the real patterns first: `check-patterns` exit code 0, 2 patterns, 3 byte sequences, digest `b966c53d5a54d057695122df23871d4962a388a3daf73fe40ad048e59f07d19c` (the digest is an integrity check, not authentication; the tool processed the content of the patterns to check their integrity and to run the audits, that content was not displayed or copied to any output or document, and the patterns file and its integrity file were not modified). Base `913ae6a872ba5966fbf12c94ad16379fe4084867`; clean prefix `03087f26154ccac16117e154a6407ef079ef1db6` (a descendant of that base).
    1. Audit, negative: `node tools/privacy-guard/cli.mjs audit --tip HEAD --against 913ae6a --remote-ref refs/heads/develop` → `FINDINGS`, **27 findings: 20 listed, all of type blob, and 7 additional ones whose type does not appear in the output**, exit code 1 (patterns #1 and #2 both appear among the 20 listed). The report shows at most 20 findings per update and counts the rest as "… and 7 more", so the type of those 7 is **not known**. *(The 2026-12-01 documents counted 23 distinct file versions `[C]` with 59 local commits; the local history has grown to 66 commits. The two figures are **not directly comparable**: one counts file versions and the other counts findings, which are different units of count. The difference was not investigated.)*
    2. Audit, positive: the same command with `--tip 03087f2` → `CLEAN`, 119 objects, 2 750 797 bytes, exit code 0.
    3. The real shim `.githooks/pre-push`, run with `sh` and the description of a push on stdin (`refs/heads/develop <HEAD> refs/heads/develop <base>`), a fictitious local URL, no `git push`, no connection: negative → "the push was REJECTED and nothing was sent", exit code 1.
    4. Same shim with `<03087f2>` instead of HEAD → "no protected content found; the push may continue", exit code 0.
    Reports name object ids, types and pattern indexes only. Evidence: `%USERPROFILE%\Documents\saas-inventory-evidence\privacy-guard-ub-20261202-094053\`; SHA-256 of its `SHA256SUMS.txt`: `ba2be80de1712ec6a1295c5b86d31d0beb69815ac55092980d0db607a50b645b`; of `00-preflight.txt`: `4fdd9b382df71a5ec4161e4285ed54c66c0a6ff0ed0f91dccb47fd7621921519`; of `11-audit-negative.stdout.txt`: `8617267bea107e60f6fe37f6fc17c874a1b4a839d9a85065fcc526124311aff6`; of `21-audit-positive.stdout.txt`: `95e2c410f1235a675b2565cfb9d46132245ae9d06c44eb4fb5378dfc1096f986`; of `32-shim-negative.stderr.txt`: `50052a7a393b8cb6240f61b387d78bd336199cd56322c1ff459d1930df315f28`; of `42-shim-positive.stderr.txt`: `7e84bf2c0cdbbe643ba01e841b94adcf3b8f374d656741e00ded1ed33c328903`; of `50-summary.txt`: `f953631aace28fc064fa6609d70f90fbdd56c5f08a34a513bec0dea04798ef5e`. The evidence file `50-summary.txt` (written in the session, unchanged) says "27 blobs: 20 listed + 7 more"; that headline is superseded by this entry: only the 20 listed are known to be blobs, and the type of the other 7 is not known. *(Correction: the folder name `…-094213` was cited in error in an earlier communication; the folder that exists, and whose manifest was checked, is `…-094053`.)*
  - **U-C — a real `git push` against a disposable bare remote.** Git for Windows 2.55.0, Node 24.19.0. A new repository with `core.hooksPath=.githooks` (**relative**, set in its own `.git/config`; global configuration empty, system configuration disabled), the real `.githooks/pre-push`, `cli.mjs` and `guard.mjs` copied from the blobs of the main `HEAD` and **identical byte for byte** (blob ids and SHA-256 compared), **synthetic patterns only** written to that repository's own git directory (digest `82f603e14643fe8268341419079de0c324122d68278d0fa91089297c8848b926`; no real pattern was read or copied), and a bare repository in a new local directory as the only remote. The real `origin` was never used.
    1. Negative: `git push uc-remote bad:refs/heads/bad` → the hook ran ("privacy-guard: the push was REJECTED and nothing was sent", the blob with the synthetic string reported), exit code 1; the remote had **no references and 0 objects** before and after, and the protected blob was not in it.
    2. Positive: `git push uc-remote clean:refs/heads/clean` → the hook ran ("no protected content found; the push may continue", 11 objects), exit code 0; `refs/heads/clean` arrived in the remote equal to the local commit `ecb8d72494ba22fd2363f4046d6d203d87ef15eb`; the protected blob stayed absent.
    **Limits: Windows only; one run of each push; synthetic patterns; it does not cover Linux, macOS, graphical clients or IDE buttons, a push from the main clone, or the real remote.** The temporary environment was **kept** (not deleted): `%USERPROFILE%\Documents\saas-inventory-evidence\privacy-guard-uc-20261202-094353\` (`work\` and `remote.git\` inside). SHA-256 of its `SHA256SUMS.txt`: `5d511d1694b4dfcfbcffc3498876345ac5cf11a7c0e67d641a3715d45bc9a51a`; of `00-preflight.txt`: `2fccc4a29529871d98fc1c491c448a93e9df93721e7b78ce5002c8c1cef324b2`; of `02-copied-files.sha256`: `3a8fd576b08f6d3c1f7ba4c28ff1c9470029c9e743b8efb5d109089daffa70d3`; of `12-negative.stderr.txt`: `adc877c9f33710dfddffe5cea5192040f0d2e0563425ef24dc892f994ba97527`; of `22-positive.stderr.txt`: `9e85d39063418e523d7989e2f5fd638e0da7c701a990b9d6169ea9c9cc1ccde1`; of `50-summary.txt`: `aaf1f3413191c16f47bd243ba666a099739838ce1d70b5d13934e21b46842da2`.
- **Hook and CI are complementary layers, not equivalent** (the roles are described in [privacy-guard.md](../security/privacy-guard.md), "Layers"): the local hook applies the real patterns to what a push would send; the CI job `privacy-guard` only runs the tool's own tests with synthetic fixtures on Linux. CI **cannot** show that the real history of a branch is clean, because the protected strings are not in the repository.
- **Consequence to keep visible `[C]`, from `privacy-guard.md`:** with the patterns installed, the local history of `develop` is reported as rejected by the guard, so a push of `develop` would be refused until the owner decides what to do with the history. Cleaning the history is a separate decision, not authorized and not part of this control.
- **No ADR** records this control or its branch policy (no non-fast-forward on `develop`). Whether it needs one is the owner's decision.
- **Owner decision D6 — scope of a future history cleanup (2026-12-01; communicated by the owner `[C]`; a scope decision, NOT an authorization to rewrite, and no rewrite has been done):**
  1. A future rewrite affects **only the local commits that are not yet published** on the remote; published history is kept intact (no rewriting of published commits).
  2. No `push --force`, `push --force-with-lease` or equivalent.
  3. `origin/develop` is **not** assumed to be the current state of the remote. The real state of the remote must be verified by a separately authorized procedure **before U3**; until then which commits are published is not established (the local ref is only a hint, and no `fetch` has been run).
  4. The local and the published commits must be identified exactly from that verified state before anything is rewritten.
  5. Evidence of the old-hash to new-hash mapping is kept for every local commit that is eventually rewritten.
  6. The documents that cite a hash that changes (`CLAUDE.md`, this register, `roadmap.md`) must be updated.
  7. The backups created in U2 (outside the repository) stay untouched.
  - **Relation to earlier decisions:** the decision to keep the already published history (no `git filter-repo`/BFG) recorded in [qa-credential-rotation.md](../security/qa-credential-rotation.md) is neither revoked nor extended; D6 also preserves published history. D6 does **not** decide what to do if a protected string were found in already published history (that would need a new owner decision), and it does not decide **whether or when** to rewrite. U3 stays blocked until its own conditions are met (an independent second copy with compared hashes, a restoration rehearsal, the verified state of the remote, and the owner's other pending decisions).
- **Status (2026-12-02):** `open` — implemented; the tests, the real-pattern audits and a real `git push` in a disposable environment are recorded above; **the CI job has never run**. **Not closed.** The owner classified it as **BLOCKING for closing FASE 19** (communicated by the owner on 2026-12-02 `[C]`; no document of the repository recorded that before this entry), and it stays blocking until **every** acceptance criterion below is met. FASE 19 remains in progress and not complete; FASE 20 is not authorized to start. *[Update 2026-12-03: "the CI job has never run" describes 2026-12-02; it has run since (note "Publications and CI", below). The status is not changed.]* *[Superseded by "Closure — owner decision, 2026-12-03", at the end of this entry.]*
  *[Superseded 2026-12-01 text, kept as history: "The owner has **not** classified it as blocking or not blocking for FASE 19".]*
- **Acceptance criteria and their state (2026-12-02).** These are the seven criteria of the 2026-12-02 review plus an eighth that the review added; the owner's instruction of 2026-12-02 treats them as the acceptance criteria and asks that none be declared met without evidence. The four-item list that stood here on 2026-12-01 ("evidence and owner decisions proposed for considering closure") is replaced by this table; its four items correspond to rows 1, 3 and 8 and to the owner decisions listed after the table (the classification as blocking is now recorded in the status above).

  | # | Criterion | State |
  |---|---|---|
  | 1 | Full suite run, results preserved | **Verified** by U-A (145 / 144 / 0 failed / 1 skipped, exit 0), preserved outside the repository |
  | 2 | Local hook proven with a rejection and an acceptance | **Verified** by U-B (real patterns, read-only audit and shim by stdin) and U-C (a real `git push`, disposable environment, synthetic patterns) |
  | 3 | CI run with a visible, successful result | **Met with limits — owner decision of 2026-12-03** (see "Closure" below). *Earlier state, kept:* **Pending** — the job has never run; it can only run after a publication (see the owner decisions below) *[Update 2026-12-03 `[V]`: "has never run" is superseded — the job ran with `success` in four push runs (`PUBLICATIONS-CI-20261203`). Whether the criterion is met is the owner's to declare; the state of the row is not changed here]* |
  | 4 | A negative case demonstrated in CI | **Met with limits — owner decision of 2026-12-03**: accepted on the synthetic rejection cases; no run shows the job failing on protected content (see "Closure" below). *Earlier state, kept:* **Pending** — it depends on item 3; the negative cases of the suite are synthetic and are what CI would run *[Update 2026-12-03 `[V]`: the log of the job in run `47258675141` shows the synthetic suite, with its rejection cases, passing on Linux. Whether that is the demonstration this row asks for is the owner's to declare; no run was made in which the job itself failed on protected content]* |
  | 5 | Policy coherent between hook and CI | **Verified as documentation** by the documentation update of 2026-12-02 (U-D): the two layers and their different scope are written in [privacy-guard.md](../security/privacy-guard.md), "Layers", and above. It is a statement of roles; it does not make CI apply the real patterns, and it does not mean the two controls are equivalent |
  | 6 | Exceptions and limits documented | **Met with limits — owner decision of 2026-12-03**: the documented limits and residual risks are expressly accepted (see "Closure" below). *Earlier state, kept:* **Documented** in [privacy-guard.md](../security/privacy-guard.md) ("Bypass and limits", "Worktrees"); it was not changed by the documentation update of 2026-12-02 (U-D) and its closing stays with the owner |
  | 7 | Evidence reproducible and tied to the commit | **Verified** for U-A, U-B and U-C: HEAD, command, output and exit code preserved, with SHA-256 manifests (not reproducible from the repository alone) |
  | 8 | Git invokes the hook in a real push | **Met with limits — owner decision of 2026-12-03**: verified rejection and acceptance only against a disposable remote; against the real remote only `[C]` evidence of acceptance (see "Closure" below). *Earlier state, kept:* **Verified** by U-C, in a disposable repository on Windows, one run per case; **not** shown from the main clone, on another operating system, in other clients or against the real remote *[Update 2026-12-03 `[C]`: two push outputs from the main clone to the real remote, pasted by the owner, show the hook's message (`PUBLICATIONS-CI-20261203`)]* |

  **Still open outside the table, and each one an owner decision:** whether and when to run a history cleanup (scope fixed by D6: only local, unpublished commits); how the CI job is to run for the first time (after that cleanup, or from a branch that carries the guard on top of the published base, which would need the remote verified first and is an operation on the real remote); and the other items the register already keeps (the three linked worktrees, other clients and machines). **A passing result in any single row does not close the entry.**
- **Audits of 2026-12-03 with the real patterns, read-only** `[V]` (run by the assistant, each under the owner's authorization for it; output read; kept **outside the repository**, not reproducible from it; one preserved run of each; **this note changes no status and meets no further criterion**). No push, no `fetch` and no database were involved. The patterns were not displayed or copied; findings are cited by object type and pattern index only.
  - **Segmented audit of `32e4d087ab4aa2b46eb5bcabde53cf3614a43495` against the base `913ae6a872ba5966fbf12c94ad16379fe4084867`** (12:37, -05:00; clean tree before and after). `check-patterns` exit code 0: 2 patterns, 3 byte sequences, the same digest as in U-B. The audit of the whole range with `--remote-ref refs/heads/develop`: `FINDINGS`, exit code 1, 20 listed and 21 more. The same command for each of the 90 commits of the range against its parent (no merge commit): 35 with findings, 55 clean, none truncated or unverified. Together they give **41 distinct findings, all of type blob** (pattern #1 only: 5; #2 only: 22; both: 14), and they include the 20 listed by the whole-range audit. No finding on a tree, a commit or a tag.
  - **Where they start:** the 10 commits from the base up to `03087f2` are clean; the first commit with a finding is `d1339bc`. Up to `f3f3adb` there are 27 distinct findings, the same count as U-B, all blobs: this supersedes the statement above that the type of 7 of those findings is not known. The other 14 appear in later commits.
  - **Files whose version at `32e4d08` matches (7); the other 34 blobs are only in earlier commits:**

    | File | Patterns of the version at `32e4d08` | First commit with a finding | Flagged blobs in the range |
    |---|---|---|---:|
    | `tools/pg-verify/embedded-shutdown-os.ts` | #1 | `d1339bc` | 2 |
    | `tools/pg-verify/embedded-shutdown.test.ts` | #1 | `d1339bc` | 2 |
    | `tools/pg-verify/embedded-shutdown.process.test.ts` | #1 | `d1339bc` | 1 |
    | `tools/nest-watch-diagnostics/test/helpers.cjs` | #2 | `dcb6ec8` | 2 |
    | `tools/nest-watch-diagnostics/test/preload-static.test.cjs` | #2 | `dcb6ec8` | 4 |
    | `tools/nest-watch-diagnostics/lib/log.cjs` | #2 | `94addb6` | 1 |
    | `docs/roadmap/pending-register.md` | #1, #2 | `13aaf58` (#2); #1 from `355020e` | 29 |

  - **Evidence:** `%USERPROFILE%\Documents\saas-inventory-evidence\privacy-guard-audit-32e4d08-20261203-123735\`. `SHA256SUMS.txt` (193 entries, re-verified with 0 mismatches) has SHA-256 `94a1935c29fa6556382a94227a79d1db8c388a402120425a8744ecd23a92c8a2`; of `00-preflight.txt`: `3157dc015d6158623285dfa66d1879fe0329f6791505cacfda46f25035f6088d`; of `20-audit-full.stdout.txt`: `2384e6c481f3b41de9554b39b2fd41eb7e2b46b47a070d1b9ef2c7a7bdfcfea1`; of `30-segments.tsv`: `2e715d8e021d441e74cbde96d489c81d6d5126cc176c3786d65401742e27dbdd`; of `50-findings-map.tsv` (blob, commit and path): `30271c311f0b87fd9a9412df56e859fb3f226998646615c7eb1fb6aade5eca05`. A second execution of the segmented audit was started the same day and its call was rejected by the owner while it was running; it was not compared and has no manifest (folder `…-124223`), and **it is not used as evidence**.
  - **Published history, whole:** `node tools/privacy-guard/cli.mjs audit --tip 913ae6a872ba5966fbf12c94ad16379fe4084867 --remote-ref refs/heads/develop`, without `--against` (12:43, -05:00): **`CLEAN`**, exit code 0, empty standard error, 6110 objects, 51 167 667 bytes (178 commits and 6110 objects reachable from that tip according to `git rev-list`). Evidence: `%USERPROFILE%\Documents\saas-inventory-evidence\privacy-guard-history-913ae6a-20261203-124259\`; `SHA256SUMS.txt` (5 entries, re-verified with 0 mismatches) has SHA-256 `ee0be61cf46c8b7ae65833517a1e20454ac22ff013b214ec432e004cdb67648d`; of `00-preflight.txt`: `2f218d369f0b7019f9f9d189cc44679ba84e695917242187acaa05711182cc00`; of `10-audit.stdout.txt`: `3dc64c948961bff0cc7f6e16a2608e4c96e5bc8126d2712ba1388319e3124224`; of `12-exitcode.txt`: `9a271f2a916b0b6ee6cecb2426f0b3206ef074578be55d9bc94f6f3fe3ab86aa`.
  - **Reading:** with respect to the local ref `origin/develop` (`913ae6a`), every finding is in commits that are not published `[INF]`, which is the scope D6 allows to rewrite. D6 is still not an authorization to rewrite. A push of the history up to `32e4d08` is still expected to be refused. Correcting the 7 files would not remove the earlier blobs from the history.
  - **Limits `[NV]`:** the real state of the remote (other refs included) was not consulted; "clean" means no exact, case-sensitive match of those 2 patterns, and compressed or encoded content is not decoded; the stash, the commits that are only in `work/pg-verify-a2` or in the linked worktrees, and the backups were not audited (`d1339bc` is an ancestor of that branch and of the three worktree heads); the manifests live beside the files they list and no second copy of these two folders is recorded; the evidence holds local paths and is not to be shared without review. This entry was written after both audits: the text added here has not been audited, and the commit that records it creates a new version of this file, which any cleanup has to cover.
  - **Status:** unchanged — `open`, blocking for closing FASE 19.
- **Correction of the current files, 2026-12-03** `[V]` (made by the assistant under the owner's authorization; **this note changes no status, meets no further criterion and does not clean the history**). It was made after the audits above, whose "files whose version at `32e4d08` matches" describes that commit.
  - **Commits:** `08562a8e11b25fe0816b106c0b8058028e7154f7` (6 files under `tools/pg-verify` and `tools/nest-watch-diagnostics`) and `5cf22c0bb249f9ddad0ca8d2646a45e5f24914fd` (this register). Together 11 lines in the 7 files listed above; nothing under `apps/` changed. Comments were reworded; two tests use a fictitious non-ASCII path segment; three evidence paths of this entry are written with `%USERPROFILE%` (the evidence hashes are unchanged); a Windows 8.3 short-name example in comments and prose was replaced by a fictitious one.
  - **Working-tree scan** (a script kept outside the repository that uses the guard's own engine and prints only file, line and pattern index): before the change, 11 matching lines in those 7 files out of 1544 files scanned; after it, and again after the tests, no match. The script and its output are not preserved as evidence.
  - **Tests**, run on the uncommitted tree on top of `ccf950f62673a5b9e8252faa84c17a764e5f164f`, before both commits, with no further edit of those files in between: `pnpm --filter @saas-inventory/pg-verify test` 615/615, 0 failed, 0 skipped; its `typecheck` and `lint`, exit code 0; `node --test "tools/nest-watch-diagnostics/test/*.test.cjs"` 259 tests, 257 passed, 0 failed, 2 skipped (`F-10.16` and `P11`: this account cannot create the links they need, so those two cases are not covered here). Output **not preserved as evidence**. Not run: a full `verify`, `test:embedded`, the `privacy-guard` suite, and lint or type check of `nest-watch-diagnostics`.
  - **Audit of the two commits, preserved:** `node tools/privacy-guard/cli.mjs audit --tip 5cf22c0bb249f9ddad0ca8d2646a45e5f24914fd --against ccf950f62673a5b9e8252faa84c17a764e5f164f --remote-ref refs/heads/develop` (2026-12-03 13:04, -05:00; clean tree before and after): **`CLEAN`**, exit code 0, empty standard error, 18 objects, 444 939 bytes. Evidence: `%USERPROFILE%\Documents\saas-inventory-evidence\privacy-guard-audit-5cf22c0-20261203-130408\`; `SHA256SUMS.txt` (5 entries, 0 mismatches) has SHA-256 `f4184499228bc0f28ebde500e74682fc7b4638aa1fa9702e23be2ba667b9bf1a`; of `00-preflight.txt`: `75482e0ab26b96a85427367341861a5393f1545f8ee6be790d944ec39cfa60a2`; of `10-audit.stdout.txt`: `13f486bd0c0686a8f10708e572c8b507b3a18f734c6da737c847b69cb5dd6aa2`; of `12-exitcode.txt`: `9a271f2a916b0b6ee6cecb2426f0b3206ef074578be55d9bc94f6f3fe3ab86aa`.
  - **Earlier runs without preserved output** `[V]` (output read in the session): the audit of `ccf950f` against its parent reported one finding, the version of this register that it introduced (patterns #1 and #2); the audits of each of the two correction commits against its parent were `CLEAN`.
  - **What it does not show:** the earlier blobs stay in the history, so a push of `develop` is still expected to be refused. Counting the 41 findings up to `32e4d08` and the one of `ccf950f` gives 42 flagged blobs `[INF]`; the whole range was not audited again. A rewrite from `d1339bc` would cover 83 commits as of `5cf22c0`, plus any later one. The stash, `work/pg-verify-a2`, the linked worktrees and the backups were not changed or audited. "Clean" has the limits stated above. The text of this note had not been audited when it was written.
  - **Status:** unchanged — `open`, blocking for closing FASE 19.
- **Remote verification of 2026-12-03** `[V]` (made by the assistant under the owner's authorization; one run; **it changes no status and authorizes no rewrite or push**). It supersedes, for the moment of that run only, the earlier statements that the state of the remote had not been consulted.
  - **Run:** `git ls-remote origin` (`origin` is the only configured remote), finished 2026-12-03T19:16:51Z with local HEAD `d85ff5addb33e5b0408f97fff546d3d3fd64d6e1`; exit code 0, empty standard error. No `fetch` or `push`; HEAD, refs, `FETCH_HEAD` and status compared equal before and after.
  - **Advertised refs:** two, `HEAD` and `refs/heads/develop`, both `913ae6a872ba5966fbf12c94ad16379fe4084867`, equal to the local ref `origin/develop`. No other branch, tag or ref was listed.
  - **Containment** (computed locally with `git merge-base` and `git rev-list`): `d1339bc` is not an ancestor of the advertised commit, and that commit reaches none of the 86 local commits made of `d1339bc` and its descendants (84 on `develop`, plus the stash commit and its index commit), nor any of the 97 local commits on any ref that `913ae6a` does not reach (94 on `develop`, plus the 3 stash commits).
  - **Reading for D6:** from this verified state, the published history reachable from the advertised refs ends at `913ae6a` and the 94 commits of `develop` after it are not published `[INF]`. Whether this run satisfies point 3 of D6 for U3 is an owner decision, **not taken**.
  - **Evidence:** `%USERPROFILE%\Documents\saas-inventory-evidence\ls-remote-20261203T191650Z\`; `SHA256SUMS.txt` (7 entries, 0 mismatches) has SHA-256 `4ede8d374243b85cb8d3d2a5a6b6ff5764ae8bf5bba7b7ee4a4970fc00eed5d3`; of `10-ls-remote.stdout.txt`: `200ec08de0c3b9f99c26f75f62a478aeabdc28f5972dc047acdf6a287507a3b1`; of `20-containment.tsv`: `c91d86b11f187eef238beb373d47a488bf0ab3a4a20955067b9ffc7f8f4bd7b1`.
  - **Limits `[NV]`:** a snapshot; the remote can change afterwards, so it has to be repeated immediately before any rewrite. `ls-remote` lists only the refs the server advertises: it says nothing about objects kept on the server without a ref, hidden refs, forks, other clones or caches, nor whether something was published and removed earlier.
  - **Local backup before any cleanup:** see the note on `refs-d85ff5a-20261203T184758Z` under `LOCAL-BACKUP-20261203`.
  - **Status:** unchanged — `open`, blocking for closing FASE 19.
- **History-rewrite rehearsals of 2026-12-03** `[V]` (made by the assistant under the owner's authorizations; **rehearsals only: the history of the repository was not rewritten, no status changes, no further criterion is met and nothing authorizes the real rewrite or a push**).
  - **Method:** each run worked on two independent disposable mirror clones with the remote removed, with a script kept outside the repository that reads the guard's patterns from the main clone's Git common directory without printing or copying them, and writes commits with Git plumbing. Input HEAD of the four runs: `e45d423ffc54c987e5e95ef838506c9cab3590cb`. Scope: `develop`, `work/pg-verify-a2` and the stash (98 commits not reachable from `913ae6a`). Empty commits were kept. The clones were deleted after each run.
  - **Checks:** (1) main repository unchanged; (2) published base and clean prefix up to `03087f2` intact; (3) one-to-one map, same parents and order; (4) author, committer, dates and messages; (5) tree differences only in the 7 known files and only on lines that matched; (6) the rewritten tree of `ccf950f` equals the original tree of `5cf22c0`; (7) `08562a8` and `5cf22c0`, and no other commit, become empty; (8) final tree equal to the original one; (9) guard `CLEAN`; (10) negative control on the old history; (11) `git fsck --full`; (12) both clones give the same map and refs.
  - **Run 1** (21:50Z; commit hashes cited in messages substituted): **FAILED.** In each clone 20 checks OK and 4 FAIL, in checks 6 and 7: one replacement rule dropped the numeric suffix of the Windows 8.3 short-name example, so 4 lines differed from the hand-made correction. The guard was `CLEAN` all the same; only checks 6 and 7 showed it. Checks 1 and 12 passed.
  - **Run 2** (21:54Z; same variant, that rule corrected): **PASSED.** 24 checks OK and 0 FAIL in each clone; checks 1 and 12 OK. 14 messages changed. Rehearsed tip of `develop`: `1693417d08a42239c4209df948f105e6e7c34485`.
  - **Run 3** (22:22Z; **messages kept byte for byte**): **FAILED on check 1 only.** 25 checks OK and 0 FAIL in each clone and check 12 OK; the one difference in the main repository was the modification time of `FETCH_HEAD`, written by the editor's own fetch during the run (see below).
  - **Run 4** (22:27Z; same variant and scripts, started right after one of those fetches, criterion unchanged): **PASSED.** 25 checks OK and 0 FAIL in each clone; checks 1 and 12 OK; map identical to that of run 3.
  - **What run 4 showed:** 95 commits of `develop` before and after, no merges; 87 of the 98 commits change hash (the other 11: the 10 of the clean prefix and the stash commit of untracked files); author, committer, dates and messages identical; final tree `04aae83b19b1dbb9b7e917cadb4ca15b8811c5e4`, as the original; guard `CLEAN` for `913ae6a..` the new `develop` (894 objects), for its whole history (7,004 objects) and for the rewritten work branch and stash; negative control: 42 flagged blobs on the old `develop` (the figure given above as `[INF]`) and 21 findings on the old stash. Rehearsed tips: `develop` `433cba3c1187adba1c14f41d1f31f435e300ada0`, `work/pg-verify-a2` `fd023280cf40166f80599ba3f76ef05252d4c88f`, stash `078977774c88b7a8938790c471f91f4cce67dd2a`. **These objects existed only in the deleted clones; no hash above is a commit of this repository.**
  - **Consequence of keeping the messages:** 14 messages keep citing 23 commits whose hash would change; each citation resolves to one row of the map, so the map of a real rewrite has to be kept with the repository (D6, point 5). Substituting them instead makes dated statements cite commits that were never tested.
  - **Evidence**, under `%USERPROFILE%\Documents\saas-inventory-evidence\`; the four manifests were read back on 2026-12-03 with every entry matching (SHA-256 of each `SHA256SUMS.txt`, entries; of its `summary.txt`):
    - run 1, `rewrite-rehearsal-e45d423-20261203T215010Z\`: `c0cc984ef939d6fd226ecdd6fce6f48510a6e69ac7290c55678198261fcddbc4`, 17; `81d38521892daf396b60c62f6397b700ecf7c6c1e721f46dcc10667d9a838270`;
    - run 2, `rewrite-rehearsal-e45d423-20261203T215400Z\`: `3e9097ba858837cfa088b323b5346aaeaacb1bb6bc13997bcfcb930819d9ceaa`, 16; `208593a641630f50b4c01e9855deed3e1c5cf035b4d1d07b9d565bba4d4e13ed`;
    - run 3, `rewrite-rehearsal-keepmsg-e45d423-20261203T222209Z\`: `3480031e54cc742b2ad72847968f7f9ac13be16e786a05d904b668cc9f93130a`, 20; `a5afff822554cec29cd8643b54efa66c7cf0ccda93aedeef2c9320a1c9abf29c`;
    - run 4, `rewrite-rehearsal-keepmsg-e45d423-20261203T222726Z\`: `40316cbbb3c341487a2d03558b5f7b3be77771c095216bbdf24f9958e946096f`, 20; `a7501edcd3e3de3012cdac9e00c31d04248856ac3393a0d273e51e089c43ca4c`; its map `21-map.tsv`: `550dd7fc51adcfb41806ec5676f9493cb0148e684b1616f91a86ff8a400317c7`.
    The scripts used are preserved inside the folders. A scan of the evidence with the guard's engine found no match; in run 3 it did not cover the two files added after it (`50-check1-diff.txt`, `51-check1-cause.txt`).
  - **Limits `[NV]`:** the new intermediate commits were not built or tested; no push was simulated; the audits use the guard's own engine, not a second implementation; "clean" has the limits stated above; the linked worktrees were not reproduced (only the equivalents of their heads were computed) and their uncommitted changes are outside this; the evidence is on the internal disk only, with no second copy recorded; commits added after `e45d423`, including the one that records this note, were not part of any run.
  - **Not decided (owner):** whether to perform the rewrite and by which route; keeping or substituting the hashes in messages (the assistant recommends keeping them); how to meet point 6 of D6 in the documents; the fate of the stash, `work/pg-verify-a2` and the linked worktrees.
  - **Status:** unchanged — `open`, blocking for closing FASE 19.
- **Editor autofetch, observed on 2026-12-03** `[V]` (it changes no status). The editor's user settings have `git.autofetch` enabled and its Git log shows its own `git fetch` at 17:21:21 and 17:24:22 (-05:00), the instants at which `FETCH_HEAD` was written; another write followed at 17:27:23. Excerpt preserved in `51-check1-cause.txt` of run 3.
  - **Reading of the statements about `fetch`:** where this register or `CLAUDE.md` says that no `fetch` was run, it refers to **the actions of the work sessions and to the commands they ran**, not to the clone: the editor may have fetched, in those periods too. The comparisons that included `FETCH_HEAD` (the remote verification above and the rehearsals that passed check 1) hold for their own interval only.
  - **Not established `[NV]`:** since when the autofetch has been running and on which dates. The statements that the local ref `origin/develop` is not proof of the state of the remote stand.
  - **For a real rewrite:** automatic Git operations of the editor can interfere; disabling the autofetch for its duration is the owner's action (the assistant changed no setting).
- **History rewrite of 2026-12-03** `[V]` (made by the assistant under the owner's authorization; **local only: nothing was pushed, no status changes, no further criterion is declared met and the entry stays open**).
  - **Checks just before it**, on HEAD `bb0167480536054782df800aa73494c16972fa32` (23:10Z): a new bundle of every ref with a restoration rehearsal, 28 checks OK and 0 FAIL (`%USERPROFILE%\Documents\saas-inventory-evidence\bundle-bb01674-20261203T231010Z\`, SHA-256 of its `SHA256SUMS.txt`: `ba617068f5397adb0ad720318f7c2783f7fbcfc32a982b0cc495ddafbed7af7a`; the bundle, `D:\saas-inventory-backups\refs-bb01674-20261203T231010Z\saas-inventory-allrefs.bundle`, holds the original history and is not to be uploaded: SHA-256 `055e076a8585a7f726e3b5669b84c389eed10c83a135ed0ac681a0b9ebc4b4ac`); a copy of the rehearsal evidence on `D:\saas-inventory-backups\evidence-rehearsals-20261203T231010Z\` (77 entries, manifest `f20ab8031a4cb1983aee0991c29492e4440ca1e42839bf660c4ebbb9a48b6da8`); `git ls-remote origin` (23:10:40Z) advertised only `HEAD` and `refs/heads/develop` at `913ae6a`, which reaches none of the 99 unpublished local commits; secret scan in `range` mode, `913ae6a`..`bb01674`: exit code 0, 363 files, 0 confirmed, 4 suspect (literals in test files, presumably synthetic `[INF]`), 1 allowed. Evidence of both: `%USERPROFILE%\Documents\saas-inventory-evidence\prepush-checks-bb01674-20261203T231039Z\`, manifest `e70b352693e237fec050b473d7822a12584c3fa7fbf5817f6e90a9bc651ece80`.
  - **Editor autofetch:** disabled for the operation: in the editor's user settings `git.autofetch` was changed to `false` at 18:39:20 (-05:00), that line only, with a previous copy kept in the evidence. Its Git log showed no `git fetch` after the change at 18:44:54 nor after the swap, and `FETCH_HEAD` kept its 18:36:45 time. It was left disabled.
  - **Rewrite:** the scripts preserved from rehearsal run 4 (hashes checked against its manifest) on two disposable mirror clones without remote: `overall exit 0`, checks 1–12, 25 OK and 0 FAIL in each clone. 99 commits processed, 88 changed hash, 99 messages identical, 42 blobs rewritten, `08562a8` and `5cf22c0` empty. Guard `CLEAN` on the new history; the same guard reports 42 flagged blobs on the old `develop` and 21 findings on the old stash. The rows of the rehearsal map are all identical in this one.
  - **Replacement:** the new tip was brought from the first clone as `develop-clean` by a local fetch and checked before the swap (12 OK, 0 FAIL): hash equal to the map, tree `fce6f41068ddab72a7285ce21f7e6213306ad9b4` identical to the old tip's, 96 commits and no merges above `913ae6a`, `git fsck --full` without errors, guard `CLEAN` from `913ae6a` (899 objects) and on the whole history (7,009 objects). Then by renaming: new `develop` = `caff8c82d0c9e3cc46a74c8497736ece632f786d` tracking `origin/develop`; old `develop` kept as `develop-pre-rewrite` (`bb0167480536054782df800aa73494c16972fa32`) without upstream. Checks after the swap: **13 OK, 1 FAIL**; the failing one expected no configuration key for `develop-pre-rewrite` and found `vscode-merge-base` (editor metadata; there is no `remote` or `merge` key). It was left as is. Working tree clean; stash, `work/pg-verify-a2` and linked worktrees unchanged. The disposable clones were deleted.
  - **Map (D6, point 5):** [history-rewrite-map-2026-12-03.md](../security/history-rewrite-map-2026-12-03.md). For point 6 of D6 the owner asked on 2026-12-03 for the map plus updating only the references that describe the current state; dated narrative keeps the old hashes. Whether that fulfils point 6 is the owner's to confirm.
  - **Evidence:** `%USERPROFILE%\Documents\saas-inventory-evidence\history-rewrite-real-20261203T233919Z\`; `SHA256SUMS.txt` (31 entries, re-verified) has SHA-256 `bbc675653efb8d8198ad35e5da5251832291b6d81cc70c60b5a7ec753ed28786`; of `hash-map-old-new.tsv`: `33604bc7538cf5c68c15145d95963c1b66a5f4f9e765514df5c2fa76adbecbaf`; of `run/summary.txt`: `05875eb31b4e9ea98e6dac6bb5bfc901baac0cdfc921681ca9639c4da2374118`; of `54-develop-clean-checks.txt`: `aa85cac869fc3aec25a5349d452244b41d3bdd047497b7f5093c0eedd01ede41`; of `64-swap-checks.txt`: `8e325e6a678314a4d331f5c9c43338a5587b5cc22a01a17ed0c8251718841cb6`. A scan with the guard's engine matched one of 30 files, `50-local-fetch.txt` (pattern #2): the folder is not to be shared.
  - **Limits `[NV]`:** the remote check precedes the rewrite and is a snapshot; the secret scan and `ls-remote` were not repeated on the new history; no test, lint or type check was run on the new commits (only the final tree is identical); no push was simulated; "clean" has the limits stated above. `develop-pre-rewrite`, `work/pg-verify-a2`, the stash, the linked worktrees, the local object store and the backups still hold the protected strings.
  - **Pending (owner):** publishing (a push without force) and the verification of the remote around it; criteria 3 and 4 (CI); the fate of `develop-pre-rewrite`, the stash, `work/pg-verify-a2` and the worktrees.
  - **Status:** unchanged — `open`, blocking for closing FASE 19.

- **Publications and CI, 2026-12-03** (**no status changes, no criterion is declared met and the entry stays open**). It supersedes, as a description of the present, "nothing was pushed" and "Pending (owner): publishing … criteria 3 and 4 (CI)" in the note above.
  - **Publication `[V]`/`[C]`:** `develop` was pushed by the owner without force, as fast-forwards from `913ae6a` up to `cdc365d`; record, checks around the first push and evidence: `PUBLICATIONS-CI-20261203`.
  - **CI job `privacy-guard`:** it ran for the first time in run `47232912883` and was `success` in the four runs `[V]`. Log read only for run `47258675141` (`cdc365d`) `[V]`: Linux, Node 20.20.2, git 2.56.1; 145 tests in 21 suites, 145 passed, 0 failed, 0 skipped, so the symbolic-link case, which the Windows development account cannot create, ran and passed. It applies synthetic patterns only: it says nothing about the real history.
  - **Still open:** the owner's declaration on criteria 3, 4 and 8; the other owner decisions listed above; the fate of `develop-pre-rewrite`, the stash, `work/pg-verify-a2` and the linked worktrees, which keep the protected strings and must not be published.
  - **Status:** unchanged — `open`, blocking for closing FASE 19. *[At the time of this note; superseded by the closure below]*

- **Closure — owner decision, 2026-12-03** `[C]` (the owner's express instruction; recorded by documentation only: **no test, CI query, push or database was run for it**). The owner decided to close this entry with its limits written down and declared criteria **3, 4, 6 and 8 met with limits**. That declaration is an **acceptance of risk and a judgement that the documentation suffices**. It is **not** additional technical evidence and demonstrates no guarantee that was not verified before.
  - **Accepted by owner decision, criterion by criterion:**
    - **3 (CI and protected content).** Run `47258675141` passed 145/145 tests on Linux with synthetic patterns, rejection cases included. It has **not** been shown that the workflow fails on real protected content. No run shows the job failing because of protected content.
    - **4 (rejection behaviour in CI).** Accepted with limits on the basis of the synthetic rejection cases that pass on Linux in run `47258675141`. The rejection of real protected content inside the CI workflow was **not** verified.
    - **6 (limits and residual risks).** The documented limits are expressly accepted, those of [privacy-guard.md](../security/privacy-guard.md) ("Bypass and limits", "Worktrees") included. Historical references, worktrees, the stash and backups that keep protected strings remain **not publishable**.
    - **8 (push).** In the owner's wording: «La prueba verificada de rechazo y aceptación se hizo en Windows contra un remoto desechable, con patrones sintéticos. Contra el remoto real solo hay evidencia comunicada (`[C]`) de aceptación; no se ha demostrado un rechazo.»
  - **Technical evidence on which it rests, already recorded above (nothing new):** `[V]` U-A (criterion 1), U-B and U-C (criteria 2 and 8), the documentation of the two layers (criterion 5), the preserved outputs and manifests (criterion 7), and the CI job log of run `47258675141` (`PUBLICATIONS-CI-20261203`). `[C]` the two push outputs from the main clone to the real remote, pasted by the owner: communicated evidence of acceptance, not an independent verification. The limits recorded with each of these stay as written.
  - **Accepted limits and residual risks (`ACCEPTED_RISK`, owner, 2026-12-03):**
    1. CI applies synthetic patterns only; the real strings are not in the repository. A green job says nothing about whether a branch or its history is free of protected content, and no failure of the job on protected content has been observed.
    2. No rejection by the hook has been demonstrated in a push to the real remote. The verified push test covers Windows, a disposable remote, synthetic patterns and one run per case; other operating systems, clients, machines and clones are not demonstrated.
    3. The hook is local and can be bypassed or be absent; there is no server-side check.
    4. `develop-pre-rewrite`, `work/pg-verify-a2`, the stash, the linked worktrees, the local object store and the backups (bundles included) keep protected strings. Some evidence folders are marked above as not to be shared.
  - **What this closure does not do:** it does **not** authorize publishing, sharing, modifying or deleting any of the references, locations or folders of limit 4 (never `git push --all` or `--mirror`); their fate stays an owner decision, **not taken**. It does not guarantee that CI rejects real protected content. It does not retire the hook, the CI job or the branch policy. It does not decide whether this control needs an ADR, and it declares nothing about point 6 of D6.
  - **Effect on other items:** the blocking classification of this entry no longer applies. Earlier dated statements that `PRIVACY-GUARD` is open or an independent blocker are history. No other entry changes status: `GAP-F19-RLS-IDOR-DEPTH` stays `open`, FASE 19 stays in progress and **not complete**, and FASE 20 stays **blocked and not eligible**.
- **D6 point 6 — documentary resolution, owner decision 2026-12-08** `[C]` (recorded by documentation only: no command, test, fetch or push was run for it; **it changes no status**). The owner decided: (1) lines 1043, 1044, 1294, 1295 and 1319 of this register are kept unchanged; (2) `PROJECT-HISTORY.md:21` is kept intact; (3) no permanent resolution rule is added to the header of this register: the note of 2026-12-03 ("after the history rewrite") and the [old-to-new map](../security/history-rewrite-map-2026-12-03.md) are sufficient; (4) references that describe the current state already show the old hash and its new image where applicable; (5) historical, dated and evidence references keep their original hashes. On that basis the owner declared **point 6 of D6 met by this documentary resolution**. This is a decision, not new technical evidence; it supersedes only the statements that left point 6 undecided (the "Not decided" and "Whether that fulfils point 6" bullets and the last sentence of the "Closure" bullet), which stay as dated history.
  - **Reservation `[NV]`:** the SHA-256 of `hash-map-old-new.tsv` (`33604bc7538cf5c68c15145d95963c1b66a5f4f9e765514df5c2fa76adbecbaf`, kept outside the repository) was **not recomputed**; it is not verified here and does not block this decision.
- **Status:** `closed` (2026-12-03) — **by owner decision with accepted limits**; for criteria 3, 4, 6 and 8 this is a decision, not an evidence closure (not `closed-with-evidence`).

### WSR-H6-LOCATION-SCOPE *(new, 2026-12-08, policy approved by the owner `[C]`; implementation pending — nothing in this entry is implemented or verified at run time)*

*[Update 2026-12-16: WSR-H6-D1 surfaces and P-A…P-D implemented and verified; WSR-H6-D2 and P-E out of FASE 19 — see section L.]*

- **Status:** `open`. Policy approved by the owner `[C]`; implementation pending. Origin: `WSR-H6` (follow-up of `WEB-STALE-RESPONSES-20261207`, section D), which stays `open`. Normative text: [ADR-0044](../decisions/0044-stock-reads-respect-location-scope.md), committed in `5f107cb` together with its index row `[V]`. **The policy is approved, but the code does not implement it yet.**
- **Decided by the owner `[C]`** (no primary evidence preserved; a `[C]` result is not a reproducible proof): stock reads with `inventory.view` respect the user's location scope (P1–P5 of the ADR); with zero assignments, lists without an explicit location answer 200 empty, an explicit unauthorized location answers 403 and a balance by id out of scope answers 404; only the founding Administrador is global; transfer visibility V-B and the label rule E2; write responses and the replay of `receive` follow the reader's current scope; `/locations` and `/warehouses` stay unscoped as an `ACCEPTED_RISK` (below).
- **U3b owner decisions, 2026-12-08 `[C]`** (design only: nothing is implemented or verified): the owner approved D-U3B-1 (catalog without `inventory.view`), D-U3B-2 (`transfers-summary` with `groupBy=status`) and D-U3B-3 (uniform 403 for an explicit source or destination filter out of the assigned scope), and deferred D-U3B-4 (`groupBy=variant` for single-end readers) to **P-A, which stays `open`**. Normative text: the 2026-12-08 addendum of [ADR-0044](../decisions/0044-stock-reads-respect-location-scope.md). The delivery split `WSR-H6-D1` / `WSR-H6-D2` and the status of `WSR-H6` do not change.
- **Read directly `[V]`** (static reading of the files named, 2026-12-08; nothing was run): `balances.controller.ts` and `products-in-stock.controller.ts` call none of `resolveReadScope`, `assertAccess` or `canAccess`. For the idempotency of `receive`, in `transfers.service.ts` and `idempotency-keys.repository.ts`: the TTL constant is 48 h; the replay is served before the transfer is locked and before the destination access is checked; the stored body is the full response; the hash covers the request body only (the transfer id does not enter it); no key lock is taken in that file; and `IdempotencyKeysRepository.find` does not compare `expiresAt`. The other nine surfaces of D1 (#3–#11 of the ADR-0044 table) and extension 7b were read statically in the owner-requested REVIEWs; their per-surface evidence was **not re-read for this entry** `[NV]`.
- **Delivery split** (the two deliveries are the ADR's `WSR-H6-D1` and `WSR-H6-D2`; they are unrelated to D1–D5 of ADR-0043):
  - **`WSR-H6-D1`** — `open`, nothing implemented. Eleven surfaces, as in the ADR-0044 table: (1) balances and `/:id`; (2) products-in-stock and `/variants`; (3) movements; (4) kardex and its export, including `stockByLocation`; (5) inventory-summary; (6) movements-summary; (7) transfers list and `/:id`; (8) product-catalog; (9) transfers export; (10) product-catalog export; (11) transfers-summary. Plus **extension 7b**, distinct from those eleven: the write responses of `create`, `approve`, `prepare`, `dispatch`, `receive` and `cancel`, and the idempotent replay of `receive`.
  - **`WSR-H6-D2`** — `open`, **not exhaustive**: `GET /cart` (`availableAtLocation`) after an assignment is revoked; 409 messages that reveal tenant-wide physical stock; QR resolve; import template and endpoints; services and repositories not audited (customers, users, roles, categories, attributes, product-images, platform-tenants, tenant-settings); sales, returns and approvals queries not reviewed one by one; RLS of the inventory tables not inspected; other side channels. `WSR-H6` is not closed while D2 is open.
- **Implementation progress, 2026-12-08** (`IMPLEMENTADO` · `NO VERIFICADO`; read from Git `[V]`, the commit messages and their stats; no code was re-read and nothing was run for this note). Three units are committed on the local `develop` (I1 and I2 recorded on 2026-12-08, I3 on 2026-12-09) and **qualify the "nothing implemented" wording of this entry's header, of its Status line and of the `WSR-H6-D1` bullet** (those lines are not edited):
  - **I1 — `2f0415a`**, `feat(inventory): add explicit stock scope helper and resolver`. Adds `StockScope` (discriminated `all` | `locations`, where `ids: []` is an explicit "nothing visible" state), `scopeToSql` and `resolveStockScope` (`apps/api/src/inventory/stock-scope.ts`, `location-authorization.service.ts`, `stock-scope.spec.ts`). Common infrastructure only: no endpoint used it in that commit.
  - **I2 — `845da6f`**, `feat(reports): scope movements-summary to the reader's locations`. First consumer of the I1 infrastructure, on `GET /reports/movements-summary` (surface #6 of `WSR-H6-D1`): the service resolves the scope once per request, an explicit `locationId` outside the assignments answers 403, and the predicate on `inventory_movements.location_id` is applied in the shared `baseConditions` (`summaryByPeriod` and `summaryByType`). By its message: no assignments gives empty buckets and the founding Administrador keeps the tenant-wide result.
  - **I3 — `5657332`**, `feat(inventory): scope balances reads to reader locations` (committed on the local `develop` on 2026-12-09, per `git log`; read from Git `[V]`). `IMPLEMENTADO`. Surface #1 of `WSR-H6-D1`: `GET /inventory/balances` and `GET /inventory/balances/:id` resolve the scope once per request, inside the tenant transaction (`resolveStockScope`), and the repository applies it in the query itself (`findById` and `listByTenant` take a required `scope`; the count and the page share the same `WHERE`; an unresolved scope is rejected instead of read tenant-wide). By the code and its unit specs (mocks and rendered SQL): no assignments gives an empty `200` page; a balance by id out of scope, missing or of another tenant answers the same `404`; an explicit `locationId` outside the assignments answers `403` on the list; the founding Administrador keeps the tenant-wide result (I1). No public parameter was added; routes and response shape are unchanged.
  - **Evidence executed, 2026-12-09** (working session; unit tests with mocks and rendered SQL; the repository preserves **no output** of these runs, so they are not reproducible from here `[NV]`), `VERIFICADO` at that unit level only: I1 `stock-scope.spec` 14/14; I2 `movements-report` service 15/15 and repository 8/8; I3 `balances.service.spec` 11/11 and `inventory-balances.repository.spec` 9/9. Total 57/57, none failed or skipped. ESLint of the five I3 files and `tsc --noEmit` of `apps/api` and of `test/tsconfig.json` also passed (reported for I3; not attributed to I1 or I2).
  - **`NO VERIFICADO` for I3:** execution against PostgreSQL, RLS, real location and tenant isolation for restricted readers, HTTP and dependency-injection wiring, real pagination, and every integration suite. Mocks are not PostgreSQL or RLS evidence. Coverage reservations: no service-level test of an explicit authorized `locationId`; no `offset`/`limit` assertion; the `404` cases are vacuous at service level (the mock returns `undefined`); no integration test exercises a restricted reader (the existing HTTP tests read balances as the founding Administrador, or assert only `200`/`403`). `ISO-LED-13…19` do not read `/inventory/balances`, and none was run.
  - **Prerequisite to any publication or deployment of `develop` (owner `[C]`):** HTTP/PostgreSQL integration tests of (1) a restricted reader with assignments, (2) a reader with no assignments, (3) an explicit `locationId`, authorized and not authorized, and (4) a balance by id out of scope and of another tenant. They need a disposable PostgreSQL that has not been authorized.
  - **Support window — `ACCEPTED_RISK` (owner `[C]`), temporary:** until U-R2, a support session gets an empty `200`, a `404` or a `403` on these two reads (`CurrentReaderId` yields the platform admin id, which has no assignments; static reading, not run), and `develop` is not published or deployed before U-R2. It qualifies an accepted risk; it is not a lifecycle status (it is not redefined here; see the existing `ACCEPTED_RISK` bullet of this entry). *(Update 2026-12-09: the empty `200` / `404` / `403` described here for support is superseded in code by local commit `4f04e83`, and only for `GET /inventory/balances` (list and `/:id`) and `GET /reports/movements-summary`; the implemented exception covers no other surface. These surfaces stay `NO VERIFICADO` against PostgreSQL/RLS, real isolation between tenants and HTTP/DI integration. The `ACCEPTED_RISK` window is not declared resolved as a whole, and the restriction on publishing or deploying `develop` stays in force.)*
  - **Planned sequence (owner-approved `[C]`; design only, nothing implemented):** **U-R1** — `TenantGuard` builds `request.stockReader`, following the discriminated reader model; the user branch keeps its behaviour; the I2 and I3 consumers are migrated mechanically; `PENDIENTE`. **U-R2** — the explicit support branch: scope `all` limited to the session tenant and `GET` only; `adminId` is never read as a `users.id`; an explicit `locationId` is validated against the tenant's locations; the `support.tenant_read` scope marker is traced from the resolver through the controller to the interceptor's audit; `PENDIENTE`. Each gets its own entry when implemented.
  - **Decision — U-R1 uses option A (2026-12-09).** The project owner approved, and on 2026-12-09 expressly ratified, **option A: `TenantGuard` builds `request.stockReader`** after it has validated and set the identity and tenant context. The reader is built in the guard, once per request, and is then available to the authorized consumers. Status: **`APPROVED`** `[C]` (owner decision; no independent primary evidence is preserved). Implementation: **`PENDIENTE`**, awaiting its own, independent APPLY authorization; nothing is implemented or verified.
    - **Planned contract (a discriminated union):** `tenant-user` carries `tenantId` and the tenant's real `userId`; `platform-support` carries `tenantId`, `adminId` and `supportSessionId`. Rules: (1) `adminId` is never read as a `users.id`; (2) `tenantContext.userId` and `tenantContext.identityId` are not reused as the real identity of a support session; (3) the reader carries **no** precomputed scope; (4) the scope is resolved inside the service's transaction by `resolveStockScope`; (5) the founding Administrador remains a `tenant-user`, and its global reach is decided by the founding-role check inside `resolveStockScope`; (6) `CurrentReaderId()` stays for movements, kardex and the seller scope, and those surfaces are not migrated in U-R1; (7) `PermissionsGuard` keeps its current behaviour; (8) U-R1 does **not** yet grant `all` to support.
    - **Option B is `REJECTED_BY_OWNER_DECISION` for this design.** A later technical review (2026-12-09) recommended B, a shared pure function, for its smaller blast radius and cheaper tests. The owner weighed that recommendation and ratified A. A technical recommendation does not change an owner-approved decision. **The A/B comparison is closed: do not present it again as pending.** That review is kept as historical background; it is neither deleted nor rewritten.
    - **Relation to U-R2 (unchanged, `PENDIENTE`, no implementation authorized):** explicit support branch, `GET` only; scope `all` limited to the session tenant; an explicit `locationId` validated against the tenant's membership; `adminId` kept apart from `users.id`; the audit descriptor traced from the resolver to the controller to the interceptor. U-R1 does not change support behaviour: the temporary `ACCEPTED_RISK` window stays until U-R2, and U-R1 is not a partial U-R2.
  - **U-R1 implementation, 2026-12-09 — `IMPLEMENTADO` · `NO VERIFICADO` beyond unit level** (read from Git `[V]`: local commit **`0ff8741`**, `feat(inventory): build discriminated stock reader in TenantGuard`, on the local `develop`; it was **not** published, deployed or integrated remotely). It qualifies the "Implementation: `PENDIENTE`" wording of the "Decision — U-R1" bullet above (not edited) and the "planned sequence" bullet. Option A as decided: `TenantGuard` builds `request.stockReader`. Scope: 15 files, 9 production and 6 test.
    - **Implemented contract (summary; the code is the detail):** `StockReader` is a discriminated union `tenant-user | platform-support`, built in `TenantGuard` once per request. `platform-support` carries `adminId`, the session's `tenantId` and `supportSessionId`; `adminId` is never treated as a `users.id`. `resolveStockScope` accepts the reader and keeps the `string` form, marked `@deprecated`. For `tenant-user` the existing resolution by user and tenant is unchanged. For `platform-support`, U-R1 returns `locations []` (empty scope) and an explicit `locationId` answers 403; **`all` is not granted to support**. Balances (`list`, `getById`) and movements-summary consume `@CurrentStockReader()` and resolve the scope inside the transaction. `CurrentReaderId()` is unchanged for movements, kardex and the seller scope; `PermissionsGuard` is unchanged.
    - **Evidence inherited from the APPLY of 2026-12-09** (unit tests with mocks and rendered SQL; not re-run for the commit or for this note; the repository preserves **no output**, so it is not reproducible from here `[NV]`): targeted Vitest **129/129 tests, 10 files**; targeted ESLint PASS (15 files); `tsc --noEmit` of `apps/api` PASS; `tsc --noEmit -p test/tsconfig.json` PASS; `git diff --check` PASS. The 14 pre-existing I1 tests of `stock-scope.spec` stayed intact and 7 were added.
    - **`NO VERIFICADO`:** PostgreSQL and RLS; real isolation of restricted readers; real behaviour of support sessions; HTTP and dependency-injection wiring of the decorator; integration and real pagination. Unit evidence is not promoted to integration evidence.
    - **Still open, unchanged:** **U-R2** `PENDIENTE` (not implemented); the `ACCEPTED_RISK` support window stays until U-R2; `develop` is not published or deployed before U-R2; the four integration tests listed above remain a prerequisite; `WSR-H6`, `GAP-INV-LOCATION-SCOPE`, `WSR-H6-D1`, `WSR-H6-D2`, D1/D2, P-A–P-E and FASE 19 stay `open`.
  - **U-R2 Unit A implementation, 2026-12-09 — `IMPLEMENTADO` · `NO VERIFICADO` beyond unit level** (read from Git `[V]`: local commit **`4f04e83fca6834e7010fad95ed5c4bc707051da9`**, `feat(inventory): resolve tenant-wide support stock reads`, parent `cfaf680`, on the local `develop`; 16 files — 9 production and 7 test — 400 insertions and 33 deletions — these commit facts are checkable locally `[V]`). Publication is **not** claimed either way for the real remote: it was neither queried nor fetched; the only local evidence is that no local remote-tracking ref (`git branch -r --contains`) contains the commit, and the local `origin/develop` ref points at `e059f7d`. No deployment is recorded. It qualifies the "U-R2 `PENDIENTE` (not implemented)" wording of the U-R1 bullet above and of the planned-sequence bullet (neither is edited). The four owner decisions applied: a foreign or unknown `locationId` is a uniform `403`; an `inactive` location is accepted and a soft-deleted one rejected; an explicit write-once per-request collector carries the scope (the `StockReader` contract is **not** changed); the audit markers below.
    - **Behaviour (summary; the code is the detail):** a valid support session reads **GET** stock with scope `all` **inside the session's tenant only**; `adminId` is never a `users.id` (no `users`, `user_roles` or assignment query on the support branch); support stays distinct from the founding Administrador; the live platform-admin check and the session/tenant validation of U1 and U-R1 are unchanged. `resolveStockScope`, support reader: reader tenant must equal the operation tenant (else refused); without `locationId` → `ALL_LOCATIONS_SCOPE`; with `locationId` → one lookup inside the same transaction by `tenant_id`, `id` and `deleted_at IS NULL`, so a foreign, unknown or deleted location is the **same `403`**; a lookup error propagates and never degrades to `all`. `tenant-user`, the founding Administrador and the `@deprecated` `string` overload are unchanged. Effective tenant-wide isolation also depends on the `tenant_id` filters of the repositories and on RLS (the transaction sets `app.tenant_id`); that is **not demonstrated by execution** against PostgreSQL.
    - **Audit trace:** `@CurrentStockReadTrace()` creates a server-made, write-once collector per request; the controller passes it to the service and the service to the resolver (balances `list` and `getById`, movements-summary); the resolver records only a kind, after validation. `SupportReadAuditInterceptor` adds to `support.tenant_read` → `afterState`: `scope: 'all'` + `locationFiltered: false`; `scope: 'location'` + `locationFiltered: true`; `scope: 'unresolved'` + `locationFiltered: null`. No location id and no query value is stored in these markers (query keys remain names only). `unresolved` is also written for support reads whose route does not use the resolver (e.g. the curated `support/*` reads); it means "no scope was traced", **not** "unrestricted". The interceptor's order and its fail-closed behaviour (a success row that cannot be written withholds the data; one attempt; an error outcome never masks the caller's error) are unchanged.
    - **Evidence inherited from the Unit A APPLY of 2026-12-09** (unit tests with mocks and rendered SQL; not re-run for the commit or for this note; no output preserved, so not reproducible from here `[NV]`): targeted Vitest **13 files, 162/162 tests**; ESLint on the 15 original files PASS; `tsc --noEmit` of `apps/api` PASS; `tsc --noEmit -p test/tsconfig.json` PASS; `git diff --check` PASS. **`ISO-SUP-18`** (`test/security/isolation-support-read-audit.integration.test.ts`) was corrected in the same commit to expect the two new keys, but that integration test was **not run**: `NO VERIFICADO`.
    - **`NO VERIFICADO`:** PostgreSQL and RLS; real isolation between two tenants; the effect of the tenant filters on aggregates, counts and pagination; HTTP and dependency-injection wiring, including that the collector the interceptor reads is the one the resolver writes (inferred from the code, not run); the integration suites.
    - **Follow-ups, not defects:** a test that joins the refusal of the resolver with the interceptor writing `scope: 'unresolved'` over the same collector (recommended; at the time of this bullet the two halves were covered separately, and a test of `0bdd693`, `URS-13`, exercises the outcome since, limited to a soft-deleted, foreign-tenant or unknown `locationId` on `GET /inventory/balances` and `GET /reports/movements-summary` (list route only for balances, not `/:id`): see the "What the tests cover" bullet and the "Limitations" bullet of `WSR-H6-LOCATION-SCOPE`. Naming `URS-13` here does **not** mean that this register or the review that wrote this wording verified its execution, nor that it was validated on commits later than the tree run, which did not cover `6b82ba2`, `b34bec3` or `b0f7a3e`; the evidence of the run is outside the repository); **F2**, the stacked docblocks above `resolveStockScope` in `location-authorization.service.ts`, is **not fixed** and is not part of this unit.
    - **Still open:** U-R2 is **not complete** (Unit A committed; integration and the remaining work pending); the other `WSR-H6-D1` surfaces are not migrated (kardex, products-in-stock and the rest keep their current behaviour; `CurrentReaderId()` is unchanged); the four integration tests of the publication prerequisite remain pending; the restriction on publishing or deploying `develop` before U-R2 is complete stays in force; `WSR-H6`, `GAP-INV-LOCATION-SCOPE`, `WSR-H6-D1`, `WSR-H6-D2`, D1/D2, P-A–P-E and FASE 19 stay `open`.
  - **U-R2 technical closure criterion met, 2026-12-09 — `IMPLEMENTADO` · `VERIFICADO` for the three routes below, within the limits listed here.** This is the current state of U-R2. It supersedes, as historical wording (not edited): "U-R2 `PENDIENTE`" and "U-R2 is **not complete**" in the bullets above, and, **only for these routes and the cases run**, the `NO VERIFICADO` or "no evidence" statements of this entry (header, I3, U-R1, Unit A, "Evidence available", "Unchanged" and the closing "Evidence." bullets) and the "not implemented" / `open` wording on U-R2 pieces in the "Support sessions, 2026-12-08" bullet below.
    - **Owner decision — closure criterion, `APPROVED` `[C]` (ratified 2026-12-09; no independent primary evidence is preserved).** U-R2 closes technically when (1) support tenant-wide reads are implemented on `GET /inventory/balances` (list and `/:id`) and `GET /reports/movements-summary`, and (2) integration verification passes for: isolation between tenants; location authorization; inactive, deleted and foreign-tenant locations; audit and collector continuity; the HTTP/DI flow with real providers.
    - **Implementation `[V]`:** commit `4f04e83fca6834e7010fad95ed5c4bc707051da9`, `feat(inventory): resolve tenant-wide support stock reads` (behaviour in the Unit A bullet above: support reads are limited to the session's tenant, an explicit location is resolved against it, and `support.tenant_read` records the scope applied).
    - **Integration tests `[V]`:** commit `0bdd6931b7e69853b11e2cd8c0592d7c922a25fc`, `test(inventory): verify location-scoped support stock reads` (adds `isolation-location-scoped-stock-reads.integration.test.ts`, `URS-01…07` and `URS-10…22`; rewrites `ISO-LED-15`).
    - **Run, 2026-12-09 `[V]`** (working session): PostgreSQL **16.15**, disposable cluster on `127.0.0.1:55481`, stopped and deleted afterwards. **Nine integration files, 279 tests executed and passed; 0 failed, 0 skipped, 0 `todo`:** `isolation-location-scoped-stock-reads` 20, `isolation-reports-and-transfer-notes` 6, `isolation-support-read-audit` 5 (includes `ISO-SUP-18`, not run before), `isolation-support-export-audit` 3, `isolation-tenant-surfaces` 26, `movements-summary` 12, `inventory-stock` 12, `rls-own-row-direct` 181, `platform-support` 14. The tree under test was `f429142` plus the two test files not yet committed, with the same content (SHA-256) later committed as `0bdd693`. A first attempt stopped before `initdb` ran (a quoting error in the launch command): no cluster, no test. Static validation of the two test files before the run: `tsc --noEmit -p test/tsconfig.json` and ESLint passed.
    - **Evidence location — local only, outside the repository; not published and not CI:** `C:\Users\<you>\saas-inventory-evidence\wsr-h6-ur2-20261209T212139Z-59423f3d`; SHA-256 of its `SHA256SUMS.txt`: `7d3b9bea727402f9ad662d176f2efd533e8354ca8092e257da1f8be7c67d5411`. It cannot be reproduced or checked from the repository alone.
    - **What the tests cover:** tenant isolation (`URS-05`, `06`, `10`, `14`, `16`, `17`); location authorization (`URS-01…04`, `07`, `ISO-LED-15`); locations: inactive accepted for support (`URS-12`), soft-deleted, foreign-tenant or unknown refused to support with the same `403` (`URS-13`); audit and collector continuity (`URS-10…15`, `20`, `21`); HTTP/DI through `buildApp()` with no provider overridden (`URS-20` makes the audit write fail with a spy; `URS-22` uses call-through spies). The four integration cases listed above as a prerequisite to publishing correspond to `URS-01`, `02`, `03`/`04` and `05`. The follow-up of the Unit A bullet (a refused `locationId` → row says `unresolved`) is partly exercised by `URS-13`, with the same scope as in that bullet: soft-deleted, foreign-tenant or unknown `locationId`, on `GET /inventory/balances` (list) and `GET /reports/movements-summary` only, within the limits of the "Limitations" bullet below. `URS-13` asserts the `403` with code `FORBIDDEN` and the fixed message of the location refusal (the test names that constant `LOCATION_DENIED`) and the real `audit_log` row with `outcome: denied`, `scope: unresolved` and `locationFiltered: null`; it does **not** inspect the collector, so that the resolver fails before anything is recorded is an inference from the code, not shown by the test.
    - **Consequences for earlier conditions:** the temporary support window of the I3 bullet (`ACCEPTED_RISK` until U-R2) no longer describes the behaviour of these routes. The restriction on publishing or deploying `develop` was tied to this criterion, which is now met; this note authorizes **no** push or deployment (each stays an explicit, separate owner action). **Precision added 2026-12-11 (the date of the note above is unchanged):** meeting the U-R2 criterion does **not**, by itself, lift the publication restriction. [ADR-0036](../decisions/0036-tenant-onboarding-and-support.md) keeps that restriction in force under its documented decision (see the "Publication restriction — in force" note below), and the sentence "was tied to this criterion, which is now met" must not be read as lifting it. There is no implicit authorization to publish `develop`, open a pull request, push or deploy.
    - **Limitations (not guarantees):** only the nine files above were run, **not the full suite and not CI**; **one** run; an unfiltered support read (and the founding Administrador's) **currently includes stock of soft-deleted locations** (pinned by `URS-10`; changing it needs a product decision); a **suspended tenant during support is not covered**; the run does not separate what RLS contributes from the repositories' `tenant_id` filters; the evidence stays on the local machine; the run **did not cover `6b82ba2`, `b34bec3` or `b0f7a3e`** (all later than the tested tree: `6b82ba2` changes code in `core/roles` and `core/users`, the other two only documents) and is **not a validation of those commits**. **F2** (stacked docblocks) is not fixed.
    - **Outside U-R2 and still open:** the other `WSR-H6-D1` surfaces, extension 7b, `WSR-H6-D2` and P-A–P-E. **`WSR-H6`, `GAP-INV-LOCATION-SCOPE` and FASE 19 are not closed.**
    - **Publication restriction — in force (note of 2026-12-10, owner `[C]`; no independent primary evidence is preserved):** «No se publica ni despliega `develop`» ([ADR-0036](../decisions/0036-tenant-onboarding-and-support.md)) **remains in force**. It applies also to the rebuilt history, on any branch or pull request. Meeting the U-R2 closure criterion **does not lift it**; only a later, express owner decision does. This prevails over the earlier wording of this entry that bounds the restriction to U-R2, including "was tied to this criterion, which is now met" above (kept as history, not edited).
  - **Evidence available (I1 and I2, as recorded on 2026-12-08):** unit tests with mocks only (added by both commits). That note did **not** record that they were executed; their 2026-12-09 unit runs are in the I3 evidence bullet above. There is **no** integration evidence against a real PostgreSQL and **no** RLS evidence for either unit; the commit message of I2 states that the integration suite was not run. Mocks are not PostgreSQL or RLS evidence.
  - **Unchanged:** none of the three units is verified against PostgreSQL, RLS or HTTP. `WSR-H6`, `WSR-H6-D1` (nine of its eleven surfaces and extension 7b have no implementation recorded: #1 is covered by I3 and #6 by I2, both for the reader's own `users.id` only) and `WSR-H6-D2` stay `open`. P-A–P-E and D-U3B-4 are not touched.
- **Support sessions, 2026-12-08:** the approved support-session scope policy (`all` inside the session tenant, `GET` only, separate from the founding Administrador; ADR-0036 and ADR-0044 addenda, `[C]`) is **not implemented**. Only its security precondition (a live `platform_admins.status` check on every support-associated request) is, tracked in `WSR-H6-U1` below, `IMPLEMENTADO` · `NO VERIFICADO`. The reader infrastructure (`@CurrentStockReader()`, the explicit support branch of `resolveStockScope`, the `support.tenant_read` scope marker) and the migration of I2 and I3 to it are `open`; I3 is committed (`5657332`, 2026-12-09) but not migrated, so the temporary support window described in the I3 bullet above also affects balances.
- **Open decisions — none is resolved by ADR-0044 or by this entry:**

  | Id | Question | Status |
  |---|---|---|
  | P-A | Masking value of `sourceLocationId` / `destinationLocationId` and content of `items[]` for a single-end reader | `open` (decision pending) |
  | P-B | 404 or 403 when the reader sees the wrong end in `prepare`, `dispatch` and `receive` | `open` (decision pending) |
  | P-C | Treatment of the legacy `transfer.receive` idempotency rows (ADR-0044, P-C: during their 48 h TTL). Linked sub-finding (replay before authorization, below; precision added 2026-12-11): still open, no risk acceptance of its own, resolved within the correction of P-C | `open` (decision pending); `ACCEPTED_RISK` for publication only |
  | P-D (integrity) | Location-authorization residual of transfer `approve` and `cancel`: integrity risk from operations on transfers of other locations (`approve` inherits the source check through `doPrepare` only when the tenant's workflow skips the «Preparar» stage; `cancel` in state `preparing` releases the source's reservations; code reading, not a test) | `open`; `ACCEPTED_RISK` for publication only |
  | P-D (information exposure) | Information-exposure aspect of the same residual | `open`; `ACCEPTED_RISK` for publication only |
  | P-E | `GET /cart` (`availableAtLocation`) and the other D2 channels | `open` (decision pending) |

  Inferences behind **P-C**, from static reading only, **not reproduced** `[INF]`: (a) the replay is served without an expiry check on read, so it could continue for as long as the row exists, whatever the 48 h value stored in `expiresAt`; (b) the same key with the same body sent for another transfer could return the response stored for the first one, because the lookup is by tenant, scope and key, the hash does not include the transfer, and neither the transfer nor the actor is compared before the replay. No purge process of expired keys was located by a regex search over `*.ts`, `*.sql`, `*.sh`, `*.yml`, `*.json` and `*.mjs` of the repository (scheduling patterns only in `apps/api/src` and `tools`) `[NV]`; the search does not rule out a mechanism outside the repository. ADR-0044 (P-C) words two further inferred risks: a legitimate retry could receive a 409 because its hash differs, and a full old body could be replayed. The register keeps (a) and (b) as additional static inferences; none is reproduced. The absence of a key lock in `receive` is recorded above as `[V]`. No solution is proposed here.
- **Sub-finding of P-C — replay of a matching key before authorization** (added 2026-12-11, the date of recording; refined after owner decisions ratified `[C]`, whose exact ratification date is not established, with no independent primary evidence preserved). It is linked to **P-C**: it is **not** a separate entry, it has **no formal ID** and **no severity is assigned**. It is written inside the entry `WSR-H6-LOCATION-SCOPE` (heading above), in its P-C block; its position there is for traceability only and **does not imply any acceptance**. It is a different matter from the treatment of the legacy rows during their 48 h TTL (which stays as worded above). It complements inference (b) above (same key and body for another transfer; neither transfer nor actor is compared) with the angle of the order against the authorization, and neither restates nor replaces it. It belongs to the same idempotency scope of `receive`: the approved option A of [ADR-0044](../decisions/0044-stock-reads-respect-location-scope.md) ("Idempotencia de `receive` (opción A)") is a design decision documented in the ADR, **not** evidence of implementation, is unchanged, and requires checking the access to the destination **before** returning a replay.
  - **Read from the code (static reading, 2026-12-11; nothing was run):** the global guards are registered in this order: authentication, tenant validation, CSRF and route permission (`apps/api/src/common/common.module.ts:42-45`; the route permission `inventory.transfers.receive` is declared in `transfers.controller.ts:114`), so they run **before** the request reaches `TransfersService.receive`. In the service, the idempotency lookup by tenant, scope and key (`transfers.service.ts:414`) comes **before** `lockById` (`:422`) and before `assertAccess` on the destination location (`:430`). A matching key with a matching request hash returns the stored `responseBody` (`:419`); a matching key with a different hash throws a `409` (`:416-417`). The `idempotency_keys` table has no actor column and no transfer-identifier column (no ownership fields); its `responseBody` does contain the response of the first receipt, and a matching replay can return it (`apps/api/src/database/schema/11-idempotency.ts:10-19`). The request hash is `sha256(JSON.stringify(dto))` over the request body (`transfers.service.ts:33-35`, `:413`), not over the transfer of the URL, according to the implementation inspected. Consequence by reading: a matching key can return the stored response before the destination access is checked, before the requested transfer is resolved and without comparing the actor.
  - **Preconditions of the behaviour described, as read (not reproduced):** (1) the request is processed in the tenant context (`withTenantTransaction(tenantId, …)`, and the lookup also filters by `tenantId`: `transfers.service.ts:409`, `idempotency-keys.repository.ts:30`); (2) the request has already passed the global guards and the route permission; (3) the requester sends an `Idempotency-Key` already stored for the scope `transfer.receive` **and** a request body whose hash is identical, which presupposes knowing the key and the content of the first request; the code does not compare who created the key; (4) the lookup precedes `lockById` and `assertAccess` (lines above). A replay with the **same** hash returns the stored response; a **different** hash returns a `409` and no stored response.
  - **Declared tenant-isolation scope of the table (schema reading, plus a static reading of migrations `0011_idempotency.sql` and `0012_fix_tenant_isolation_nullif.sql` and of `11-idempotency.ts` and `_policies.ts`; no live database was inspected `[NV]`):** `idempotency_keys` has row-level security declared as enabled in the schema (effective state in the database `[NV]`) and a permissive policy `FOR ALL TO` the application role, with `USING` and `WITH CHECK` of `tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid` (the expression is at `apps/api/src/database/schema/_policies.ts:29-30`, inside the helper `tenantIsolationPolicy` at `_policies.ts:24-31`; `apps/api/src/database/schema/11-idempotency.ts:24` only invokes that helper and `:25` calls `.enableRLS()`, which declares RLS as enabled in the schema and is not evidence of FORCE RLS). By reading, the scope declared for that policy is to isolate rows **by tenant** only; whether it effectively isolates rows in a real database depends on the effective RLS state, which is `[NV]`, so no demonstrated effective isolation is claimed. The declared scope (the policy), the RLS configuration declared in the schema and in migrations, and the effective behaviour in a real database are three different things. It makes no decision by destination location or by actor, so it does not replace `assertAccess`, and nothing is claimed here about any other guarantee. **Static declaration of FORCE RLS (precision added 2026-12-11):** `database/migrations/0011_idempotency.sql:20` declares `ALTER TABLE "idempotency_keys" FORCE ROW LEVEL SECURITY`; this is a declaration in a migration file, read statically, and it does not show that the migration was applied in any concrete database. Whether FORCE RLS is effectively in force in a real database is `[NV]`. **Other static declarations of level (1), read directly in the same file (precision added 2026-12-14):** `0011_idempotency.sql:15` declares `ALTER TABLE "idempotency_keys" ENABLE ROW LEVEL SECURITY`; `0011_idempotency.sql:24` declares `GRANT SELECT, INSERT, DELETE ON idempotency_keys TO app_tenant` and `:26` declares `GRANT SELECT ON idempotency_keys TO app_platform`. They are declarations in a migration file: they do not show that the migration was applied, they say nothing about the real attributes of either role, and a `GRANT` is not evidence that RLS is active. The privileges declared for the two roles differ (`app_tenant`: SELECT, INSERT, DELETE; `app_platform`: SELECT only). The only policy that `0011_idempotency.sql` declares (`:17`) is `TO "app_tenant"`; a full read of that file shows no policy declared in it for `app_platform`. The isolation policy must not be attributed automatically to `app_platform`, and the absence of a policy for it in this migration does not by itself show how that role behaves: its effective access, attributes, memberships and behaviour against RLS are `[NV]`. **Static declaration of the role attribute (precision added 2026-12-14):** `database/migrations/0000_extensions_and_roles.sql:42` declares `CREATE ROLE app_platform WITH LOGIN BYPASSRLS` (read directly). It is a level (1) declaration in a migration file and nothing more: it does not show that the migration was applied, that the role exists with those attributes in any real database, that the application uses that role, or that any cross-tenant read has happened. **Scope of the creation declaration (precision added 2026-12-14):** that statement sits inside a `DO` block (`0000_extensions_and_roles.sql:39-45`) that creates `app_platform` with `LOGIN BYPASSRLS` only if no role with that name exists yet. If the role already exists, the `IF NOT EXISTS` guard runs no modification of its attributes: the block has no `ELSE` branch and no `ALTER ROLE` that would normalize a pre-existing role. The creation declaration therefore neither shows nor imposes the effective attributes, memberships, ownership or privileges of a pre-existing role, and the effective state has to be checked in the target PostgreSQL cluster (instance) for the attributes and memberships of roles, which are cluster-wide objects, and in the target database for the ACLs and the ownership of tables and other objects. None of these checks was made for this entry. These stay `[NV]`: `rolbypassrls`, `rolcanlogin`, `rolsuper` and the other effective attributes; memberships; ownership of objects; the ACLs of tables and columns; and the role that the platform credential actually authenticates as. Nothing here states that `app_platform` currently has, or lacks, `BYPASSRLS`. **Conditional consequence (not a finding of exposure):** *if* the `BYPASSRLS` attribute is effectively active for that role, PostgreSQL lets a role with that attribute skip the RLS policies that would otherwise apply to it; combined with the declared privilege `GRANT SELECT ON idempotency_keys TO app_platform` (`0011_idempotency.sql:26`), that would be a potential risk of reading `idempotency_keys` rows of different tenants, subject to the real access conditions and the real use of the role. Five things are kept apart: (i) the declared privilege (`0011_idempotency.sql:26`), (ii) the declared attribute (`0000_extensions_and_roles.sql:42`), (iii) the conditional behaviour of PostgreSQL, (iv) the effective state of the role and (v) its real use; (iv) and (v) are each `[NV]`. No effective exposure, exploitation, real access or incident has been demonstrated, and no change to code, roles, privileges, policies or migrations is proposed or made here. A text search of the migrations, limited to single lines naming `idempotency_keys` together with `GRANT` or `REVOKE`, found two explicit `GRANT` statements that name the table (`0011_idempotency.sql:24` and `:26`). That search and the direct reading that followed it also found comment lines in two other migrations, `0026_sales_permissions.sql:13-14` and `0027_sales_returns_permissions.sql:18-20` (all of these lines read directly), that refer to privileges established earlier. In each range, the first line (`0026:13`, `0027:18`) says, as a comment, that no new `GRANT` is added there, and the last line (`0026:14`, `0027:20`) mentions, as a comment, `idempotency_keys` together with migration 0011 in a sentence about privileges established earlier. That wording mentions `idempotency_keys` together with migration 0011 within a list of privileges established earlier. Separately, the content of `0011_idempotency.sql` does declare privileges on it (`:24` and `:26`), but a declaration in a migration file does not show that those statements were executed in any concrete database, and the effective privileges stay `[NV]`. The comments of `0026` and `0027` contain a textual statement about privileges established earlier, in which `idempotency_keys` is mentioned; that statement is not proof that the migration was executed, not an unequivocal identification of the role that holds those privileges, and not a check of effective privileges in any concrete database: the existence of privileges and the identification of their holder are different things. Those comments are elliptical: the phrase "idempotency_keys from migration 0011" (`0026:14`, `0027:20`) follows a list that includes the "app_tenant GRANT set". In `0026:13-14` the words "app_tenant GRANT set" cross a line break ("app_tenant" ends line 13 and "GRANT set" begins line 14), so they are not a quotation contained in a single line. In `0027:19` "app_tenant GRANT set" appears complete on a single line, and "idempotency_keys from migration 0011" is on line 20. In both cases, the grammar of the list could be read as attributing the `app_tenant` privilege set to `idempotency_keys`. This register does not take that reading as an unequivocal attribution: the comments do not say unequivocally which role holds which privileges on `idempotency_keys`, and they are not sufficient to attribute to `idempotency_keys` the privilege set of `app_tenant`. The privileges that `0011_idempotency.sql:24` declares for `app_tenant` on that table (`SELECT, INSERT, DELETE`) come from that statement itself, read directly, and not from these comments. The privilege declared for `app_platform` on that table is another, separate fact, `GRANT SELECT ON idempotency_keys TO app_platform` at `0011_idempotency.sql:26`, which these comments do not mention. They are comments, not `GRANT` statements, and they show neither the presence nor the absence of any privilege in force. That search, limited to lines naming the table together with `GRANT` or `REVOKE`, does not rule out `GRANT ... ON ALL TABLES`, `ALTER DEFAULT PRIVILEGES`, role memberships, statements split across several lines, or other forms of indirect privilege grant; it is not an audit of privileges, it is not a full read of migrations 0013-0051, and it does not show that no other privilege or access path exists `[NV]`. **Policy text across migrations (precision added 2026-12-11; expanded on 2026-12-14):** the policy declared in `0011_idempotency.sql:17` has no `nullif` (`tenant_id = current_setting('app.tenant_id', true)::uuid`); `database/migrations/0012_fix_tenant_isolation_nullif.sql:50` issues an `ALTER POLICY` on it that adds `nullif`, the form that `_policies.ts` also has. That `0012` statement is a static declaration in a migration file (level 1) and the `USING` / `WITH CHECK` expression of `_policies.ts:29-30` is schema configuration (level 2); the two coincide in text, but neither shows that the migration was applied to any database or that the policy in a real database matches the code `[NV]`. Reading in full (precision added 2026-12-11) `0012_fix_tenant_isolation_nullif.sql` (50 lines: 9 comment lines and 41 statements, all of them `ALTER POLICY` to the `nullif` form; line 50 is the only one naming `idempotency_keys`) and `0011_idempotency.sql`, no statement in 0012 touches FORCE, ENABLE or DISABLE row-level security, so, within these two files, 0012 does not alter the FORCE RLS declaration of `0011_idempotency.sql:20`. This statement covers only those two files; later migrations were not read in full for it `[NV]`. This difference between static declarations does not show a change in the effective RLS state, and it does not show that any migration was applied in a real database. Three levels stay separate: (1) static migration declarations, (2) schema configuration, (3) effective state in a real database, still `[NV]`. **Classification (precision added 2026-12-11; expanded on 2026-12-14):** the policy expression (`_policies.ts:29-30`), the helper (`_policies.ts:24-31`), its invocation (`11-idempotency.ts:24`) and `.enableRLS()` (`11-idempotency.ts:25`) are all elements of level (2), the configuration declared in the schema; they are described separately for traceability and are not additional levels. FORCE RLS declared at `0011_idempotency.sql:20` belongs to level (1) and is documented separately, as do `:15` (ENABLE), the policy declarations of `0011_idempotency.sql:17` and `0012_fix_tenant_isolation_nullif.sql:50`, the `GRANT` lines `0011_idempotency.sql:24` and `:26`, and the role declaration `0000_extensions_and_roles.sql:42` (`app_platform` with `BYPASSRLS`, a declared attribute whose effective state is `[NV]`); `.enableRLS()` does not demonstrate FORCE. The effective RLS state, the ownership of the table and the attributes of the real role remain `[NV]`.
  - **Existing test evidence (reading, 2026-12-11; no test was run in this entry and no execution evidence is attributed to it `[NV]`):** *Unit test with mocks:* `transfers.service.spec.ts:402-415` mocks the key lookup (`find`, `:406`) and asserts the returned result and that `lockById` is not called; it does **not** check that `assertAccess` rejects before the stored response is returned. `:417-423` covers the `409` for a different hash, also with a mocked lookup. *Integration tests:* `apps/api/test/inventory/inventory-transfers.integration.test.ts:368` retries the same key and body and returns the cached result, with no denied access; the authorization test at the destination (`:412`) uses a **new** key (`forbidden-attempt`), so it does not exercise a replay. **Scope of the negative statement:** no test combining a replay with a denied access was found in those two files, and a case-insensitive text search for `idempotency-key` over the `*test.ts` and `*spec.ts` files of `apps/api` matched 38 files, of which only the transfers unit spec and the transfers integration test above were read for this purpose; `transfers-summary.integration.test.ts` and `isolation-reports-and-transfer-notes.integration.test.ts` were **not** opened `[NV]`, and the remaining matches (sales, returns, orders, bulk receipts, reports, events) were not opened. Absence in that inspection does not prove that no such test exists anywhere in the repository. **Combined test (precision added 2026-12-11):** in the files reviewed (`transfers.service.spec.ts` and `inventory-transfers.integration.test.ts`, the only two files read for this purpose according to the "Scope of the negative statement" above; the other matched files were not opened `[NV]`) no test was found that combines all four of: (1) a replay of a receive request with an idempotency key; (2) a same-tenant requester without authorized scope over the destination; (3) a denial produced by `assertAccess`; (4) confirmation that the stored response is not returned to that requester. This is a lack of evidence found in that limited review, not a conclusion about the whole repository; it is not a statement that the behaviour was reproduced in this entry, and nothing was run. The controls stay distinct: RLS is tenant isolation, `assertAccess` is location authorization, and the global guards are route authorization.
  - **Inference `[INF]`, not reproduced:** reaching the replay requires a key already used and a request body with an identical hash. The replay writes nothing. This is a reading of the code, **not** a demonstrated impact and **not** a claim of universal exploitability.
  - **The two `409` behaviours are different and are not merged:** a `409` for a different request hash under the same key ("Idempotency-Key was already used for a different request body") is a key-reuse conflict and belongs to the idempotency analysis of **P-C** and is to be evaluated **within the correction of P-C**; it is not moved to the independent item below. [ADR-0044](../decisions/0044-stock-reads-respect-location-scope.md) records a general design rule (section "Regla de diseño", line 158 on 2026-12-11; the line number may change, the section name is the stable reference: no `409` that reveals internal state is emitted before the pertinent authorization). Whether and how that rule applies to this `409` (a key reused with a different hash) is **not resolved here**: it is to be evaluated within the correction of P-C, no interpretation is presented as ratified by the owner, and option A is neither widened nor given a new technical solution by this entry (precision added 2026-12-11). A `409` for the transfer status before the authorization check in `prepare`, `dispatch` and `receive` belongs to the independent item [pendiente independiente: 409 antes de autorización], stays outside P-D, and is not moved to P-C or to P-D.
  - **Acceptance, deployment and closure:** the `ACCEPTED_RISK` of P-C (publication only, as previously accepted) is **not extended** to this sub-finding, and the sub-finding has **no risk acceptance of its own**. P-C stays `open` and not fixed. Correcting this sub-finding is **mandatory before any real deployment, including staging and pilot**; this obligation does not change the publication-only acceptance of P-C, it is **not** a risk acceptance of the sub-finding for publication, and it is **not** a new general decision on publication. **Nomenclature (precision added 2026-12-11):** `[C] restricción de publicación de ADR-0036` is the owner's reference to the restriction on publishing or deploying `develop` documented in [ADR-0036](../decisions/0036-tenant-onboarding-and-support.md) ("No se publica ni despliega `develop`" until an express later decision); it is **not** the formal name of a D4 decision within ADR-0036, and it is unchanged and still in force. It must not be confused with the D4 of ADR-0043 (delivery of the initial invitation of the company), a different matter. **Effect on publication (precision added 2026-12-11; not a new decision on publication):** that restriction already prevents publishing or deploying `develop`, so this sub-finding creates no additional general block on publication; it has no risk acceptance of its own, and the acceptance of P-C does not extend to it; its correction remains mandatory before any real deployment, including staging and pilot; if the restriction of ADR-0036 is ever modified or lifted, the sub-finding must be expressly reviewed before deciding on publication, and lifting or modifying that restriction does not remove the obligation to correct it before any real deployment (precision added 2026-12-11; reconciled 2026-12-11). Under the current policy the sub-finding is considered resolved only by a verified correction; the word "resolved" is reserved here for that verified correction. Lifting the restriction and the acceptance of P-C are neither a correction, nor a resolution, nor an acceptance of the risk of this sub-finding, and a risk acceptance would not be a correction nor would it allow declaring the sub-finding resolved. Any future change of this policy would require a separate, express and documented owner decision, which this entry neither anticipates nor applies. **Traceable reference `[C]` (precision added 2026-12-11):** this policy (resolution only by verified correction; risk acceptance is not correction; the acceptance of P-C stays limited to publication and does not extend to the sub-finding; correction mandatory before any real deployment, staging and pilot included; lifting or modifying ADR-0036 does not remove that obligation; any future change requires an express, documented owner decision) is an **owner decision** communicated in the working session, with no primary evidence preserved `[C]`. Its exact ratification date is **not established** by the available evidence and is not replaced by the date of this entry, which is the date of recording. It is not a conclusion of the specialist reviewers. Silence is **not** authorization to publish. **No independent closure criterion is created:** it is resolved within the correction of P-C, with verifiable evidence; nothing is declared resolved, corrected or closed. **Minimum evidence required within that correction** (owner decision `[C]`; not implemented and not run; the expected level of the test is a separate owner decision, below): (i) a test that combines an idempotency replay with **denied access to the destination** and shows that the stored response is **not** returned (the denial must come from `assertAccess`, with a requester of the same tenant who lacks authorized scope over the destination; this location authorization is independent of the tenant isolation provided by RLS; this wording does not show that the test is implemented or was run); (ii) a **positive control** showing that the permitted replay still works for an authorized requester. This evidence is **necessary but not sufficient**: it does not by itself allow P-C to be declared corrected, it does not replace the other requirements approved in option A, and it is not a closure criterion of its own; it is part of the resolution of P-C. It does not change option A, P-D, P-B, `PREDEPLOY-01` or the restriction of [ADR-0036](../decisions/0036-tenant-onboarding-and-support.md).
  - **Expected level of the test — owner decision `[C]` (specified by the owner; the ratification date of this decision is not established, and 2026-12-11 is only the date under which this entry records it, not a ratification date; not implemented and not run):** an integration test against PostgreSQL; the tenant RLS must be effectively applied during the test; the application role used by the test must not have `BYPASSRLS`; unit tests with mocks may complement this integration evidence but do not replace it. A test database is not production. **Precision added 2026-12-11 (reconciled 2026-12-11; expanded on 2026-12-14):** three levels are kept apart, numbered (1), (2) and (3) as in the `idempotency_keys` bullet above (the labels (a), (b) and (c) that this paragraph used before 2026-12-14 name these same three levels, not additional ones). (1) *Static declarations (migrations):* `database/migrations/0011_idempotency.sql` declares, for `idempotency_keys`, ENABLE ROW LEVEL SECURITY (`:15`), the policy without `nullif` (`:17`), FORCE ROW LEVEL SECURITY (`:20`) and the `GRANT` lines (`:24`, `:26`); `database/migrations/0012_fix_tenant_isolation_nullif.sql:50` declares the policy with `nullif`; `database/migrations/0000_extensions_and_roles.sql:42` declares the role `app_platform` with `BYPASSRLS` (a declared attribute: it does not show that the role has it in any real database, nor that the application uses that role; see the paragraphs "Static declaration of the role attribute", "Scope of the creation declaration" and "Conditional consequence" in the bullet "Declared tenant-isolation scope of the table", a few lines above in this same block, register line 1185 when this was written). (2) *Schema configuration:* in `apps/api/src/database/schema`, `11-idempotency.ts:24` invokes the policy helper and `:25` calls `.enableRLS()`, which declares RLS as enabled in the schema and does not demonstrate FORCE RLS; `_policies.ts:24-31` is the helper and `_policies.ts:29-30` the policy expression; all of these belong to this level, not additional levels. (3) *Effective state in a real database:* whether FORCE RLS is in force there, the attributes of the application role, and the ownership of the table are **not verified** (`[NV]`); that the migration declares it does not show that it was applied in any concrete database. A role without `BYPASSRLS` is **not**, by itself, enough to show that RLS is effectively applied: if FORCE RLS is not effectively in force, the ownership of the table may affect that conclusion. A role with the `SUPERUSER` attribute also bypasses RLS even when FORCE RLS is in force. These are general PostgreSQL warnings, not evidence that any configuration is active or inactive. Nothing here states what the real role's attributes or ownership are (including whether it is `SUPERUSER`, owner or has `BYPASSRLS`). Who counts as an authorized requester is **not defined here**: it follows the permissions and destination scope approved in option A.
  - **Test design — distinctions ratified by the owner `[C]` (precision added 2026-12-11; no requirement is added):** three controls must not be confused: (1) tenant isolation, checked through the effective RLS; (2) authorization by location, where the test must verify the authorization behaviour of `assertAccess` and that control is **not** attributed to RLS (precision added 2026-12-11: for criterion (i) of the minimum evidence, see the precision placed next to it above; it states how the criterion is read and does not show that such a test exists or was run); (3) route authorization, which belongs to the global guards and the route permission. A case with a requester from another tenant may be added as an additional control, but it is **not** part of the mandatory minimum evidence ratified. The `409` for a different hash with a denied destination is to be evaluated within the correction of P-C, considering the general rule of ADR-0044 (section "Regla de diseño"); no authorization order and no technical solution that has not been ratified is imposed here.
- **Owner risk acceptance, 2026-12-10 — `ACCEPTED_RISK`, for publication only: P-C and both aspects of P-D** (owner `[C]`; no independent primary evidence is preserved):
  - **P-C.** The current behaviour affects **every `transfer.receive` idempotency key, not only legacy rows**, because what ADR-0044 approved for the idempotency of `receive` is not implemented (static reading, not reproduced). `open`, not fixed; fixing it is **mandatory before any real deployment, including staging and pilot**. **Precision added 2026-12-11 (the acceptance of 2026-12-10 is unchanged): this acceptance does not extend to the idempotency sub-finding of P-C** (replay of a matching key before authorization, above): the sub-finding has no risk acceptance of its own.
  - **P-D, integrity.** The **integrity risk** (operations on transfers of locations outside the caller's own). `open`, not fixed; fixing it is **mandatory before any real deployment, including staging and pilot**.
  - **P-D, information exposure.** `open`, not fixed; its **correction or resolution** is **mandatory before any real deployment, including staging and pilot**. The acceptance covers only the publication of the rebuilt history and its documents.
  - **For all three:** accepting is **not fixing** and is not evidence of a technical correction. The acceptance extends to no other risk, endpoint, operation or behaviour. It authorizes **no** deployment, and it neither lifts nor changes the publication restriction.
- **`ACCEPTED_RISK` (owner `[C]`):** `GET /locations` and `GET /warehouses` stay without location scope in this phase (structural metadata outside P1). The `address` of warehouses is to be limited to users with `warehouses.manage`: that is a requirement of the policy, not implemented, and the current behaviour was not verified. This grants no visibility of quantities, movements, transfers or stock. QR resolve and the import template stay in D2 and are **not** claimed safe. `ACCEPTED_RISK` is a **qualifier of a risk the owner expressly accepted**: it is not a lifecycle status and it does not mean resolved or mitigated (ADR-0044, "Convenciones de estado" and "Riesgo aceptado"). Section J of this register lists the label among the ADR-0043 vocabulary, which it groups under "estados" without distinguishing qualifiers from lifecycle statuses; this entry does not change that definition.
- **Evidence.** No test, lint, typecheck or run was executed for this entry, and none is attributed to it. The test matrix of ADR-0044 is a proposal `[NV]`; no figures are recorded. Integration and RLS tests would need a disposable PostgreSQL that has not been authorized.
- **Existing statements this entry does not edit.** The `ISO-LED-13…21` results of this register (the inventory aggregates "tenant-wide by design" and the transfer-notes "accepted risk") record the behaviour and the decisions of their time; they are neither reopened nor closed. Only `ISO-LED-15`, `ISO-LED-17` and `ISO-LED-19` carry "(pinned)" in their test titles; ADR-0044 lists `ISO-LED-19` and `ISO-LED-13…18` for review when the policy is implemented. `ISO-LED-20` (product-catalog) and `ISO-LED-21` (transfer cancel) could be affected by D1 #8 and by extension 7b, but their bodies were not read for this entry `[NV]`. The three pinned tests fix current tenant-wide behaviour; when P1–P5 are implemented they will fail or need rewriting, and that is not evidence of a defect.
- **Related:** `WSR-H6` (bullet of `WEB-STALE-RESPONSES-20261207`); ADR-0044; ADR-0024, ADR-0035 and ADR-0040 (not edited); `GAP-INV-LOCATION-SCOPE` in `docs/architecture/frontend/f17-gaps.md` (not updated by this entry; a later unit — updated for I3 on 2026-12-09, the gap stays `OPEN`).

### WSR-H6-U1 *(new, 2026-12-08 — code `IMPLEMENTADO`; `NO VERIFICADO` beyond unit tests with mocks)*

- **Naming note:** this "U1" is the first implementation unit of the support-session work of `WSR-H6`. It has **nothing to do** with the "U1–U4" of `F19-RESET-GUARD` nor with the "REV-05 / U1" of `PRIVACY-GUARD`.
- **Status:** `open`. The live admin-status check is implemented and committed on the local `develop`; it is **not verified** in HTTP/DI or against PostgreSQL/RLS. Nothing was pushed.
- **What it is.** The security precondition of the approved support-session scope policy (owner `[C]`; [ADR-0036](../decisions/0036-tenant-onboarding-and-support.md) and [ADR-0044](../decisions/0044-stock-reads-respect-location-scope.md), 2026-12-08 addenda): the current `platform_admins.status` is read on **every** support-associated request, **fail closed** (missing admin, any status other than `active`, or any lookup error ⇒ the same `403`, `Platform admin access is not active.`, without echoing the original error). A disabled admin no longer keeps support access until the JWT (default 900 s) or the support session (default 1800 s) expires. `platformPrincipal.adminId` is only a `platform_admins` key; it is never treated as a `users.id`.
- **Commits** (read from Git `[V]`; messages and stats only):

  | Commit | Message | Content |
  |---|---|---|
  | `b4a0738` | `fix(auth): enforce active platform admin for support sessions` | U1a + U1b: the helper `assertPlatformAdminActive`, its call in `TenantGuard` (support read-through) and `SupportSessionGuard` (curated routes), provider wiring in `CommonModule` and `AdministrationModule`, and the unit specs |
  | `69f9b42` | `test(auth): fix platform admin guard spec typing` | U1b-FIX: typing of one spec (three TS2339 errors) |
  | `d0be0a8` | `fix(auth): block support start for inactive admins` | U1c: first statement of `PlatformSupportSessionsService.start`, plus a new spec for the service |

- **Perimeter (owner D1 `[C]`).** Only requests associated with a support session. Covered, by static reading: (a) the `TenantGuard` support read-through branch (`GET` without a tenant JWT, which includes `GET /auth/me` → `meAsSupport`), before the session and tenant reads; (b) `SupportSessionGuard` on the `@RequireSupportSession` curated routes, **any method** (including the write `PATCH`), after the `:tenantId` uuid validation and before the session read; (c) `start`, as the first statement. `request.supportSession` is assigned only after the check in both guards.
- **Deliberately not covered (owner decisions `[C]`):** `GET /platform/support-sessions/current` and `POST /platform/support-sessions/current/end` stay allowed to a disabled admin (`end` only reduces access; `current` returns the admin's own session metadata); `meAsSupport` does **not** repeat the check (the guard is the authority); the admin offboarding procedure (revoking refresh tokens, closing active support sessions) is independent and **not implemented**; `start` does **not** additionally require the tenant to be active (not approved). All other `@PlatformOnly()` routes are `F19-PLATFORM-ADMIN-STATUS`.
- **Evidence executed** (in the working session of each unit; the repository preserves **no output** of these runs, so they are not reproducible from here `[NV]`): the three guard/helper specs reported 63/63 after U1b (12 + 18 + 33 tests); the `PlatformSupportSessionsService` spec 15/15; ESLint clean on the files touched by each unit; `tsc --noEmit` of `apps/api` exit code 0 after U1b-FIX with the U1c files present (it had failed once, on the U1b spec typing, before U1b-FIX). All of it is unit tests with mocks and static checks.
- **Not evidenced:** no HTTP-level run with a real guard chain or dependency injection; no integration test; **no PostgreSQL and no RLS evidence**; no mutation check of the new assertions; `test/tsconfig.json` typecheck not run for these units. Mocks are not PostgreSQL or RLS evidence. The disposable-PostgreSQL run needed for it has not been authorized.
- **What it does not change.** The support scope `all` for stock reads is **not** enabled: no surface grants it today, and the surfaces already adapted to the resolver (I2 and, since `5657332`, I3) are untouched, so a support session would still get an empty result there, a `404` by id on balances, or a `403` with an explicit `locationId` (static reading, not run). Accepted temporary window (`ACCEPTED_RISK`, see `WSR-H6-LOCATION-SCOPE`). *(Update 2026-12-09: "no surface grants it today" is superseded in code by local commit `4f04e83`, and only for `GET /inventory/balances` (list and `/:id`) and `GET /reports/movements-summary`, where a valid support session now reads `all` inside the session tenant; no other surface is covered. These surfaces stay `NO VERIFICADO` against PostgreSQL/RLS, real isolation between tenants and HTTP/DI integration. The `ACCEPTED_RISK` window is not declared resolved as a whole, and the restriction on publishing or deploying `develop` stays in force.)*
- **`U1e`** is the documentation update of this unit (ADR-0036, ADR-0044, this entry, `F19-PLATFORM-ADMIN-STATUS`, a note in `f17-gaps.md`). It records state; it verifies nothing.
- **Still open for the support work:** `@CurrentStockReader()`; the explicit support branch of `resolveStockScope`; the `support.tenant_read` scope marker; migrating I2 and I3 (both committed) to the new reader (U-R1, U-R2: `PENDIENTE`); integration evidence. See `WSR-H6-LOCATION-SCOPE`. *(U-R1 design decision recorded on 2026-12-09: option A, `APPROVED`; see the "Decision — U-R1" bullet of `WSR-H6-LOCATION-SCOPE`. Update: `@CurrentStockReader()` and the I2/I3 migration are `IMPLEMENTADO` · `NO VERIFICADO` in local commit `0ff8741` (see the "U-R1 implementation" bullet there); the support branch that grants `all` (U-R2), and the `support.tenant_read` marker stay `PENDIENTE`; U-R1 only returns an empty scope for support.)* *(Update 2026-12-09: the support branch granting `all` inside the session tenant, and the `support.tenant_read` scope markers, are `IMPLEMENTADO` · `NO VERIFICADO` for balances and movements-summary in local commit `4f04e83`; see the "U-R2 Unit A implementation" bullet of `WSR-H6-LOCATION-SCOPE`. At that point U-R2 was not yet complete.)* *(Update 2026-12-09, U-R2 closure: the technical closure criterion of U-R2 was met later, `IMPLEMENTADO` · `VERIFICADO` only for `GET /inventory/balances` (list and `/:id`) and `GET /reports/movements-summary`, within the limits of the "U-R2 technical closure criterion met" bullet of `WSR-H6-LOCATION-SCOPE`. For U-R2 on those routes it supersedes the earlier `PENDIENTE` and `NO VERIFICADO` wording of this entry (kept as history). It adds no verification claim for the live admin-status check of this entry, and `WSR-H6` is not closed.)*
- **Related:** `WSR-H6-LOCATION-SCOPE`; `F19-PLATFORM-ADMIN-STATUS`; ADR-0036 and ADR-0044 (addenda of 2026-12-08, *Actualización U1e*); ADR-0032 (not edited).

### F19-PLATFORM-ADMIN-STATUS *(new, 2026-12-08 — `open`, `PENDIENTE`; separate from `WSR-H6-U1`; called "H1" in the WSR-H6 review sessions)*

*[Update 2026-12-16: B1 ratified and verified — see section L.]*

- **Naming note:** "H1" in those sessions is unrelated to `F6-H1` and `WSR-H1` of this register. Use this identifier.
- **Status:** `open`. **No decision on a remedy**; nothing is implemented. The owner approved (2026-12-08 `[C]`) that this stays **independent** of `WSR-H6-U1`, that `ADR-0032` is not modified and that no fix is authorized yet.
- **Observation — static reading by the review sessions, not reproduced** `[INF]`: the `@PlatformOnly()` branch of `TenantGuard` only requires a `platformPrincipal`; `JwtAuthGuard` only verifies signature and expiry and makes no database call; `platform_admins.status` is read only at platform login, refresh and `GET /platform/auth/me`. So an admin set to `disabled` while holding a still-valid platform access token (default 900 s) keeps access to the general `@PlatformOnly()` surfaces: `platform-tenants` (list, detail, create tenant, admin-invitation read/resend/revoke, suspend, activate) and `platform-summary`, until that token expires. After `WSR-H6-U1`, support session `start` is no longer in this set; `current` and `end` remain allowed by decision.
- **Impact — reported by a read-only auditor, `NO VERIFICADO`:** control-plane writes by a disabled admin, among them tenant suspension/activation and, possibly, creating a tenant or re-issuing an administrator invitation whose link might come back in the response. Whether those responses carry the raw invitation token, and how long the resulting access would persist, were **not** confirmed.
- **Option raised, not approved, not authorized:** extending the live status check to the `@PlatformOnly()` branch of `TenantGuard` (one extra read per platform request; it would need an ADR amendment and an explicit exception for `end`/`current`). It is a candidate, not a decision.
- **Related, independent and also open:** the admin offboarding procedure (disable ⇒ revoke refresh tokens ⇒ close active support sessions). The review sessions found no admin-disable flow in the code (only the `CHECK` constraint on `platform_admins.status`); that absence is **not verified** beyond that reading.
- **Evidence.** None executed for this entry. No test would currently demonstrate it; a real-HTTP run with a disabled admin would need a disposable PostgreSQL that has not been authorized.
- **Related:** `WSR-H6-U1`; [ADR-0032](../decisions/0032-platform-admin-authentication.md) (not edited); [ADR-0036](../decisions/0036-tenant-onboarding-and-support.md).

### H-UUID *(new, 2026-12-09 — `open`; `IMPLEMENTADO` · `COMMIT LOCAL`; tests run on identical content, not on this commit; closure not declared; security defect)*

*[Update 2026-12-16: verified on the final tree — see section L.]*

- **Status:** `open`. The fix is implemented and committed locally. **Not run in CI, not closed** (publication and closure are owner decisions). Severity: **not assigned** (pending the owner's decision; the review proposed high).
- **Problem `[V]`:** two self-modification guards compared a client-supplied UUID as text. The same id written with different letter case was not recognised as the caller's own, while PostgreSQL matched the same row. The caller needed the permission of the route; no cross-tenant effect was found.
- **Fix `[V]`** — commit `6b82ba2ecc3f937b365011f2214899adf70ac0c6` (`security(core): make self-modification guards independent of UUID letter case`), local `develop`, 5 files (2 services, 3 test files), +342 −2:
  - own role's permissions (ADR-0034 guard, `roles.service.ts`): compared against the id of the loaded row (`before.id`);
  - own user's role or status (`users.service.ts`): both ids normalised to lower case before comparing.
- **Relation between the tests and this commit `[V]`:** the tests below ran on the change before this commit existed. The SHA-256 recorded by that run for the five files match the five files of `6b82ba2` byte for byte. **They have not been run again on `6b82ba2`** or on any later `HEAD`.
- **Local test evidence `[V]`** (run by the assistant and its output read, 2026-12-09). PostgreSQL 16.15 in a disposable, isolated cluster; Node 24.19.0 (`.github/workflows/ci.yml` sets Node 20). **This is not a CI run.**
  - integration: **70/70**, 5 files (the new `isolation-self-modification-uuid-case` plus four existing users/roles suites), 0 skipped;
  - unit: **23/23** (`roles.service.spec.ts`, `users.service.spec.ts`);
  - negative control, with the two services as before the fix: both routes answered `200` to the caller's own id written in upper case (the defect, reproduced), and **3** unit tests failed. The new integration file failed 12 of 14; beyond the two direct failures, later ones are not independent evidence (the successful attempt changes the shared test user): the mixed-case attempts, for example, answered `403` for that reason, so they do not show the defect by themselves.
- **Evidence location — local only, outside the repository; not published:** `C:\Users\<you>\saas-inventory-evidence\huuid-final-20261210T011553Z-7a9fae76`; SHA-256 of its `run-report.txt`: `a831a2cdccbe7e40aa50663ef10fec2aa5d21b956a8f805818a6ce0ee6061938`. The tests are in the repository and can be re-run against a disposable PostgreSQL.
- **Other checks:** ESLint on the five files and `tsc` (application and tests) were **reported as passing** by the implementation session; **no preserved artifact**, so they cannot be checked independently; not repeated on `6b82ba2`. `git diff --check` over `6b82ba2` reported no errors.
- **Secret scan:** `6b82ba2` was created with `git cherry-pick`, which does not invoke the `pre-commit` hook, so **the hook did not run for this commit**.
- **Reviews:** a final read-only review of the same content answered `PASS WITH LIMITATIONS`.
- **Limitations:**
  - CI has not run on this commit;
  - minor test weaknesses: the three legitimate role-change cases write the same permission set, so after the first one the stored-row check does not by itself prove a write; the cross-tenant before/after comparisons do not assert a non-empty starting state; in a failing run the persisted-effect assertions after the first failure do not execute; the status-change response message is not asserted, and the unit tests do not cover a mixed-case id;
  - some response fields still differ with the id's letter case (no effect on authorization);
  - whether the defect was ever used was **not checked** `[NV]`; the search for other guards of this kind was by pattern, not exhaustive.
- **Publication:** not published when this was written (2026-12-09; read from local refs, no `fetch`). Publishing is a separate, express owner action.
- **Related:** [ADR-0034](../decisions/0034-role-permission-self-escalation-prevention.md) (not edited).

### F19-SEC-RESERVED-01 *(new, 2026-12-09 — `open`; reserved security item; severity not assigned)*

- **Status:** `open`. Reserved security item whose detail is kept outside the repository (owner decision, 2026-12-09 `[C]`). Severity: **not assigned**.
- **FASE 19:** it stays open and, under the existing criteria of [roadmap.md](roadmap.md) ("Cierre de FASE 19 y criterios de entrada a FASE 20"), blocks like every other open FASE 19 item. This entry grants **no exception, waiver or accepted risk** and changes no criterion.

### [pendiente independiente: 409 antes de autorización] *(new, 2026-12-11 — `open`; `PENDIENTE`; security; severity not assigned; **not** covered by any risk acceptance)*

- **Status:** `open`, `PENDIENTE`. Independent security item. Severity: **not assigned** (pending the owner's decision). Registered on 2026-12-11 after an owner decision `[C]` (communicated by the owner; no independent primary evidence is preserved). The date of detection is **not recorded**. The heading is a **provisional descriptive reference**, not a formal identifier and not an approved ID; **no ID has been assigned**.
- **Observation (static reading of the code; not reproduced, not tested, not confirmed in execution):** in three transfer operations of `apps/api/src/inventory/transfers/transfers.service.ts`, a request on a transfer that exists in the caller's tenant but is in the wrong state is answered with a `409` whose message contains the current status of the transfer (`currently "<status>"`), **before** the location-authorization check (`assertAccess`) runs:
  - `prepare` — not found, then `409` on status, then `assertAccess` (called inside `doPrepare`);
  - `dispatch` — not found, then `409` on status, then `assertAccess` on the source location;
  - `receive` — not found, then `409` on status, then `assertAccess` on the destination location.
- **What it is and what it is not:**
  - it is the **emission** of a `409` that carries the status **before** the authorization check of the operation, in the three operations above;
  - it is **not** the indirect inference by the difference between `200`, `404` and `409` in `approve` and `cancel`, nor the status included in the `409` message of those two operations, nor the integrity aspect: those belong to **P-D** ([ADR-0044](../decisions/0044-stock-reads-respect-location-scope.md), pending-issues table and the "Nota (2026-12-10)") and are not changed here;
  - the idempotency handling of `receive` is **not** part of this item: it is a separate matter (P-C), neither described nor changed here;
  - it is related to the design rule of ADR-0044 ("no `409` that reveals internal state is emitted before the pertinent authorization"), which the code does not meet today in these three operations (reading, not a test).
- **Not included in P-D and not accepted:** this item is **outside the scope of P-D**, **outside the risk acceptances of 2026-12-10** (P-C and both aspects of P-D, which stay `open` and `ACCEPTED_RISK` for publication only, unchanged) and carries **no** risk acceptance of its own. It is **not** corrected, **not** resolved and **not** accepted. Keeping it outside P-D is an owner decision `[C]` (2026-12-11); it is not an acceptance and not an authorization of anything.
- **Independent evaluation:** pending, limited to the order of the authorization check and the exposure of the status in these `409` responses.
- **Tests `[INF]`:** no test that fixes this order was found. Basis: a reading of the test files of these operations, nothing was run. Limitation: a search by reading does not prove that no such test exists.
- **Closure criterion:** **none is set.** Setting it requires an explicit owner decision. Neither a related commit nor the closure of another item closes it.
- **Does not change:** `PREDEPLOY-01` (section K), the restriction on publishing or deploying `develop` ([ADR-0036](../decisions/0036-tenant-onboarding-and-support.md)), FASE 19 (not complete) or FASE 20 (not eligible). This entry grants no exception or waiver.

## B. Notifications / n8n

### GAP-NOTIF-RETRY-BACKEND

- **Description:** no endpoint lets an authorised admin re-enqueue a failed notification; the order
  detail card shows status only.
- **Evidence:** *static* — no retry/requeue/redeliver route in any `*.controller.ts`.
- **Severity / risk:** P3. Recovery today is a manual SQL requeue (used once in 5R-A).
- **Proposed phase:** FASE 20 (operations) or a dedicated block. **Dependencies:** ADR, a permission
  code, likely a migration (attempt/requeue audit).
- **Acceptance:** permissioned, audited endpoint that only requeues `dead_letter`/`pending` rows of
  the caller's tenant and never changes the payload or `eventId`; UI action on the order card.
- **Status:** `open`.

### FINDING-N8N-RESPOND-INVALID

- **Description:** in the operator's n8n workflow the `Respond Invalid` node answers HTTP 500 instead
  of 400 (its `responseCode` was `"=400"`, then `"400"`; an integer `400` is needed). Consequence: an
  invalid envelope is classified **retryable** by the backend instead of permanent. A dead
  `order.cancelled` rule in `Route eventType` is harmless.
- **Evidence:** *notes* only — the workflow lives in n8n, outside this repository, and the repo docs
  do not mention it.
- **Severity / risk:** P3 — the backend always sends a valid envelope, so it triggers only on a
  contract regression.
- **Proposed phase:** operator action before FASE 21. **Dependencies:** n8n access.
- **Acceptance:** a deliberately invalid POST to the webhook returns HTTP 400 and the event goes
  `dead_letter` immediately; `docs/integrations/n8n.md` records the workflow version checked.
- **Status:** `to-verify`.

### GAP-NOTIF-COVERAGE — **decided 2026-10-26 (owner): keep as is**

> **Decision:** the MVP keeps the current notification coverage; no new Telegram messages are added.
> `docs/integrations/n8n.md` records it. What remains `to-verify` is only whether the operator's n8n
> workflow really matches the documented table (it lives outside this repository).

- **Description (original finding):** only 3 of the 8 event types produce a Telegram message (`order.confirmed`,
  `price_approval.requested`, `order.cancelled`); the rest are delivered to n8n and ignored. This
  matches `n8n.md`'s "optional" rows but has never been confirmed as the intended MVP scope.
- **Evidence:** *notes* (5S) + *static* (`n8n.md:95-101`).
- **Reconciliation of 2026-11-25 `[V]` on the documents, `[NV]` on the workflow.** The two documents disagree on a count: this entry's description says **3** events notify
  (including `order.cancelled`), while `docs/integrations/n8n.md` marks **2** as "yes" (`order.confirmed`, `price_approval.requested`) and `order.cancelled` as "optional (workflow rule)",
  and its MVP-scope note says the optional rows are not being added. The entry `FINDING-N8N-RESPOND-INVALID` above says a rule for `order.cancelled` in the operator's `Route eventType` is "dead".
  What the real workflow does with `order.cancelled` is **`[NV]`**: it lives in n8n, outside this repository, and the only evidence is the 5S notes. **It is not recorded here that `order.cancelled`
  is enabled, nor that it is disabled.** The decision above (keep the current coverage; add no event) is preserved unchanged; no new event is proposed.
- **Pending (`PENDIENTE`):** verify against the **real n8n workflow** which event types produce a Telegram message, and then make this entry and `n8n.md` state the same list. Part of the owner's
  work order for closing FASE 19 ("revalidate the existing Telegram coverage", `roadmap.md`, "Estado vigente"); it does not widen the coverage.
- **Severity / risk:** P3. **Phase:** owner decision (taken), then n8n-side verification. **Dependencies:** access to the operator's n8n.
- **Acceptance:** `n8n.md` table, this entry and the real workflow list the same events.
- **Status:** `to-verify` — the scope decision (keep the coverage as is, 2026-10-26) stands; what is unverified is what the real workflow does.

### Telegram / notification state (informational)

- Backend default: `N8N_EVENTS_ENABLED=false` in `.env.example` (verified). With it false nothing is
  claimed and events stay `pending`. The effective value of a local `.env` is **not** recorded here.
- Last recorded outbox state (5S, 2026-09-10, notes): 26 delivered / 0 pending / 0 `dead_letter`.
  The 5 `dead_letter` rows of 5R were replayed in 5R-A (notes) and are **not** outstanding.
  Current database contents were **not** queried in this pass.

## C. Functional defects and limitations

### DEFECT-TZ-DEFAULT-UNSETTABLE

- **Description:** a tenant cannot set its timezone back to the default `UTC`.
- **Evidence:** *static + runtime* — `UpdateTenantSettingsDto.timezone` is
  `@IsIn(Intl.supportedValuesOf('timeZone'))` (`update-tenant-settings.dto.ts:21`) while
  `DEFAULT_TIMEZONE = 'UTC'` (`tenant-settings.service.ts:21`). On Node v24.19.0 that list has 418
  entries and **does not contain `UTC`** (checked 2026-10-26), so `PATCH {timezone:"UTC"}` must fail
  validation. HTTP-level reproduction not run.
- **Severity / risk:** P3 (workaround: any other zone). **Phase:** small fix, any block.
- **Acceptance:** `PATCH {timezone:"UTC"}` returns 200 and the same value on `GET`; test added.
- **Reproduction (2026-10-26):** over HTTP, before the fix, `PATCH /administration/tenant-settings {"timezone":"UTC"}` → **400**
  (`timezone must be one of the following values: …`), on Node v24.19.0 where the list has 418 names and no `UTC`. The web
  picker had the same gap (it also could not offer `UTC` to a tenant on another zone).
- **Fix (commit `7855019`):** API accepts every runtime name plus exactly `UTC`; the web helper offers `UTC` once.
- **Status:** `closed-with-evidence` — after the fix: `UTC` → 200 and read back; `America/Guayaquil` → 200 then back to `UTC`;
  `Mars/Phobos`, `utc `, ``, `UTC+5`, `Not/AZone`, `123` → 400. Unit tests on the DTO and the web helper/form. (`null` is
  treated by `@IsOptional` as "omitted" — unchanged, not part of this defect.)

### LIMIT-SERIALIZED-LOT-SALES — **decided 2026-10-26 (owner): MVP scope decision, not a defect**

> **Decision:** recorded in [ADR-0039](../decisions/0039-mvp-scope-serialized-lot-sales.md). Variants
> without serial/lot sell as today; serialized/lot-tracked variants keep being rejected with **422**
> and the rejection must have no side effects. No phase is assigned. **Code change:** the cart used to
> answer `409` for these variants; it now answers `422` like checkout. New integration suite
> `sales-serialized-lot-rejection.integration.test.ts` proves, against the database, that a rejection
> leaves no cart item, order, reservation, idempotency record, audit row or `event_outbox` row, and that
> the `Idempotency-Key` stays reusable. **Status: `closed-with-evidence`** for the 4 new tests (passed
> in the real-PostgreSQL run of 2026-10-26). Reopens only on an explicit scope change.

- **Description (original finding):** variants flagged serialized or lot-tracked cannot be sold: cart and order creation
  reject them (`carts.service.ts:322`, `orders.service.ts:714`). No approved model links
  `order_items` to `product_serials`/`product_lots`, and `inventory_movements` has no serial/lot
  column.
- **Evidence:** *static*, in code and in `database.md`.
- **Severity / risk:** P3 for a generic MVP, **P1 if the first customers sell serial-numbered
  appliances** — owner to confirm. **Phase:** not assigned. **Dependencies:** ADR + schema.
- **Acceptance:** an ADR defines the order↔serial/lot link and movement traceability; the 422 is
  replaced by a tested flow.
- **Status:** `open` (known limitation, unscheduled).

### DEFECT-WEB-TEST-UNHANDLED *(new)*

- **Description:** `pnpm test` in `apps/web` exits non-zero although all tests pass: Vitest catches
  one unhandled `TypeError: Cannot read properties of undefined (reading 'then')` at
  `products-mobile.tsx:183`, triggered by a click in `products-mobile.test.tsx`.
- **Evidence:** *runtime* — 138 files, 1009 tests passed, 1 error, exit non-zero (2026-10-26,
  reproduced twice). Production code awaits `apiFetch(...)`, so the likely cause is a test mock that
  returns `undefined`; not confirmed.
- **Severity / risk:** P2 for CI (a red `test` job), P3 for runtime.
- **Phase:** before FASE 19. **Acceptance:** `pnpm --filter @saas-inventory/web test` exits 0.
- **Resolution (D-8E.3, 2026-10-29):** confirmed by reproducing it for the single file; the cause was the test, not production code — the "Generar QR" test clicked a card with inventory access enabled while the `apiFetch` mock returned `undefined`, so `.then` ran on `undefined`. Fixed with `mockResolvedValueOnce({ data: [] })` in that test. Local: `products-mobile.test.tsx` 15/15 with no unhandled error; full `apps/web` suite 138 files / 1010 tests, exit 0 (D-8E.15). Not separately observed in CI beyond the green run `40975871156`.
- **Status:** `closed` (locally verified; see `CI-WEB-INTERMITTENT-TESTS` for the other web test issues).

### INC-B54-02 — API process recreated during `nest start --watch` with no observed file change *(new, 2026-11-13 — to-verify, pending diagnosis)*

- **Description:** during `nest start --watch` the API process was reported as recreated although no watched file was identified as having
  changed. The statement is the **symptom under investigation, not an established fact**: nothing in the repository demonstrates it.
- **What is NOT known:** the root cause; which process or component originated the recreation; whether the recreation follows a real file
  change, a rebuild that TypeScript started by itself, a configuration-file event, or something outside the watcher. The incident is **not
  resolved**.
- **What was added (commit `dcb6ec8`, 2026-11-13, not pushed):** `tools/nest-watch-diagnostics/` — 15 files, an *observation* preload
  (`node --require …/preload.cjs …/nest.js start --watch`) plus tests and a log summariser. It records TypeScript's compilation status codes,
  the events delivered to its watchers and to `fs.watch`, and the spawn / `taskkill` / exit of the API shell, as JSONL under
  `scratchpad/diagnostics/nest-watch/` (git-ignored). It **does not fix or mitigate the incident**; it is in-process instrumentation (it patches shared
  hooks, see F-6) and the only thing the commit contains. Per the review of 2026-11-13, nothing outside the directory references it (no package
  script, no CI job, no other document until this entry).
- **Interpretation limits (stated by the tool's own README):** the file that triggered a rebuild is not given by TypeScript; `triggerPathKnown`
  is a temporal association (a path delivered after initialization and before the compilation), **not** causality; `ON_SUCCESS_CALLED` is inferred
  from the status text; the node process of the API (grandchild) is not visible. Any association the tool reports must not be recorded here as a
  demonstrated cause.
- **Activation:** it needs its own explicit authorization (README, "Activation"). It is not a background check: a `nest start --watch` process would have
  to be started with `node --require …/preload.cjs`, which loads the hooks into **that same process before Nest starts**. It does **not** replace Nest's
  watcher; it patches `Module._load`, `fs.watch` (unless `NEST_WATCH_DIAG_RAW_FS=0`) and `child_process` in-process (see F-6). Activation conditions (`preload.cjs:11-16, 90`): `argv[1]` ends
  with `@nestjs/cli/bin/nest.js` and `start` plus `--watch`/`-w` are among the remaining arguments, **or** `NEST_WATCH_DIAG_FORCE=1` is set in the
  environment, which activates it in any process that loads the preload. `NEST_WATCH_DIAG_FORCE` exists in the code and is **not documented in the
  README** (F-11).
- **README/test references to earlier real executions (unverified):** the README and `test/initialization.test.cjs` mention earlier real runs
  ("Block 5.8", 142 records, event bursts, `package.json` rebuilds). These are references found in those files only. **The original logs are not in
  the repository and were not verified again in this review.** They do not demonstrate that the version committed in `dcb6ec8` (which includes the
  F-8 correction) was ever run against a real `nest start --watch`; no such evidence exists in the repository.
- **Reservations on the tool (review of 2026-11-13; severities are not equal). Three of them bear on whether the tool can disturb the observed process,
  in different ways — F-8: a concrete failure path was identified (a possible double `spawn`) and fixed; F-6: an observer effect that applies to every run,
  shown statically and **not measured**; F-10: a **potential** path for the log to be written inside the watched graph, **not demonstrated**. None of
  these effects has been observed to occur:**

| ID | State | Note |
| --- | --- | --- |
| F-8 | **Fixed and locally validated with isolated tests (test doubles, no real process); not validated against a real Nest** | `lib/hooks.cjs`, `wrapChildProcessFunction`: direct risk of invoking `spawn` twice when the observation after the process creation failed (the `catch` fell through to a second call to the original, so two API processes could be created). Now the original is called once, outside the observation `try/catch`. `hooks.test.cjs` 19/19, including six specific cases (F-8.1–F-8.6) run against a simulated `child_process`. Not compared against the previous version. The observation *before* the call is still synchronous and can delay it (see F-6). |
| F-9 | open | `test/preload-static.test.cjs:7` `require`s the preload in the test process; it would activate there only if `NEST_WATCH_DIAG_FORCE=1` is exported. |
| F-10 | open | `log.cjs:28-45`: `logDirProblem` is a textual **denylist** (`apps/api`, `packages`, `database`, `tools/pg-verify`, `node_modules`), not a security boundary. `realpathSync` is applied to the whole path but its failure is ignored when any component does not yet exist (the default directory is assumed not to exist yet on a first run), so the check falls back to the textual path: a symlink / junction in an existing ancestor, a Windows 8.3 alias (e.g. `LONGNA~1`) or a `\\?\` spelling is not resolved or compared. Statically shown: the guard can be bypassed that way and `mkdirSync({recursive:true})` would then create the directory at the target. **Plausible, not demonstrated:** a log written inside the watched graph could generate events the watcher observes. Whether the watched graph is limited to the four listed directories is not shown. The operator chooses the directory, so it is not a privilege boundary. |
| F-6 | open (documentation and behaviour) | README (`:4`) and code comments say it "never changes" / "delays" nothing. Statically shown: it patches **shared** hooks in the instrumented process — `Module._load`, `fs.watch` (unless `NEST_WATCH_DIAG_RAW_FS=0`), the seven `child_process` functions, the instance `emit` of the child returned by Nest's `spawn(..., {shell:true})` of `--enable-source-maps`, and `sys.watchFile` / `watchDirectory` on the real `ts.sys` — hands Nest (the caller of `require('typescript')`) an `Object.create(ts)` wrapper, and does **synchronous** `stat` / `appendFileSync` inside the event callbacks and before the original `taskkill` / `spawn`. This is an **observer effect** that contradicts an absolute "does not change behaviour" statement. Its effect on timing or on the watched process was **not measured** and has **not been observed**. |
| F-11 | open (documentation) | `NEST_WATCH_DIAG_FORCE` is not documented and contradicts the "activates only in `nest.js start --watch`" statement when set. |
| F-5 | **fixed in `a943598` (2026-11-17); locally verified with unit tests, not against a real run** | *Original finding (kept as history):* `summarize.cjs:11-12` dangling `else`: a directory with a non-`.jsonl` entry fails with `EISDIR`; a `.jsonl` passed directly is never read. *Fix:* `load()` now has unambiguous branches: a directory reads only its `.jsonl` entries and ignores the rest; a `.jsonl` given directly is read; a missing path, a direct file that is not `.jsonl`, and a file that cannot be read are reported as problems and never stop the other inputs. *Evidence:* `test/summarize-load.test.cjs` (24 tests, L1-L24, calling `load()` and `run()` directly; when the 19 tests of the Block 4 APPLY were run against the previous code, 18 failed (L19, which checks that a summary without problems is unchanged, passed); L20-L24 were added afterwards and were **not** run against the previous code; the mutations of the branches were detected); the related `summarize*` suites and `child-env-static` pass (local run, not CI). |
| F-13 | **fixed in `a943598` (2026-11-17); locally verified with unit tests, not against a real run** | *Finding (identified in the README of the tool, recorded here for the first time):* in `summarize.cjs`, one damaged JSONL line made `JSON.parse` abort the whole summary; the raw message of that exception and of file-system errors (they carry paths) was printed; and a line that is valid JSON but not an object, or a record without a usable `ts`/`seq`, could make the sort throw depending on the other records. *Fix:* a damaged line costs only that line (`invalid-json`, with its count and first line numbers), a non-object line is `not-a-record`, errors of reading are `file-error` and never a damaged line, the sort never throws, no message of an error and no text of a line is printed (only kind, file, error code from a whitelist, line numbers), and the command line exits with `1` when anything went wrong (`2` for usage, `0` clean). Contract changes are listed in the README of the tool ("Reading a run"). *Evidence:* `test/summarize-load.test.cjs`; the output for a clean log is identical to the previous one (checked in memory against HEAD of that moment). *Not covered:* `load()` called programmatically with a `Buffer`/URL path, and `summarize()` called directly with a `problems` array that contains `null` or `undefined` entries (the only invalid entries identified as throwing by reading the code; entries of other types were not found to throw, and none of this was tested), can still throw (the command line cannot reach them). |
| F-7 | open | the suite is wired to no package script or CI job (manual command only). |
| F-2 | open | `disk-state.test.cjs:154-176` depends on `apps/api/tsconfig.json` not having been written in the last 60 s (false red after checkout / pull / save). |
| F-3 | open | `typescript-real.test.cjs`: fixed sleeps with real watchers (a negative assertion after a fixed wait can false-pass on a slow machine); temporary directories are never removed. |
| F-4 | **RESOLVED (2026-11-24) — limited to the technical and documentary scope described in this row; limitations below are kept** | weak or dead assertions and unused code in `disk-state.test.cjs`; heuristic regex checks in `preload-static.test.cjs`. **Update 2026-11-24 (commits `7ddf535`, `f3b93aa` and `b599f8e`, all local, none pushed; the closing evidence is at the end of this row):** (1) `7ddf535` — `burst.test.cjs` only (below); (2) `f3b93aa56932294932007c07c498de42328dbbb6`, subject `test(diagnostics): remove dead assertions in F-4 tests`, findings **D1-D4** in `disk-state.test.cjs` (the no-effect expression `s.w.diag;`, the throw-away worlds `start({})` that only produced paths — replaced by fixed fixture paths `F(...)` outside the receiving world's `repoRoot`, as before —, the unused `const a` / `void a` and `void s`, and a scope note on the file-system test stating that it checks the file system's read semantics and is not a direct test of `hooks.cjs`) and **P1-P2** in `preload-static.test.cjs` (the redundant `CHILD_TERMINATION_REQUESTED` assertion, already implied by the exact event list, removed; `limitations.length >= 3` replaced by a check that a limitation mentions each of `triggerPathKnown`, `ON_SUCCESS_CALLED` and `WATCHER_STOPPED` — the fourth limitation, about the API's grandchild process, names no stable identifier and is not asserted individually). *Evidence of (2):* `node --test` run once locally per file, results communicated: `disk-state.test.cjs` 8/8, `preload-static.test.cjs` 8/8, exit 0 each, 16/16 in total (the second command starts child Node processes in temporary directories). **These are single local runs: they are not CI, not a repeat for stability, not mutation testing, and not validation of the behaviour against a real `nest start --watch`; they show that the tests pass, not that they would catch a regression.** **Resolved (burst):** the dead assertion `burst.test.cjs:58` (`f.typescriptLevelEvents ?? 0`, a property `lib/hooks.cjs` never emitted — `git log -S` shows it only in `dcb6ec8` and its removal in `7ddf535`) was replaced in commit `7ddf535` by `typescriptLevelByClass` equal to `{}` and `realByLayer` equal to `{ raw: 1, typescript: 0 }` (`hooks.cjs` L321/L341). *Evidence:* `node --test tools/nest-watch-diagnostics/test/burst.test.cjs` — 2 tests passed, 0 failed, exit 0, run once locally (not CI, not against a real `nest start --watch`). The link between F-4 and that line rests on the line number and the content; the original finding did not name the property. **Closure of the remaining findings (2026-11-24; numbered as in the 2026-11-24 review, whose classification rests on static reading plus the runs below):** **P5 — resolved** in `b599f8e`: the test of `isNestStartWatch` uses fixed literals for the three separator forms (POSIX, Windows with forward slashes, Windows with backslashes; each path contains `@nestjs/cli`, which the real regex requires) with `start --watch` and `start -w`, no `path.join` or `replace`. **P6 — resolved as an extended static heuristic** in `b599f8e`: `scan()` now also covers the asynchronous file calls, `createWriteStream`, `fs.promises`, `O_TRUNC`, `openSync` for writing and `taskkill` in one-line calls to the `exec*`, `spawn*` and `fork` family; whole-line comments are the only thing skipped; the `taskkill` allowlist of `lib/hooks.cjs` is anchored to whole lines; test 12 checks the four real sources (`preload.cjs`, `lib/hooks.cjs`, `lib/log.cjs`, `lib/sanitize.cjs`) and test 12b adds synthetic positive and negative controls. **P6 remains a heuristic, not a security control:** it does not see aliases, commands built at run time or calls split over several lines. **D6 — closed as already covered:** `lib/hooks.cjs:173` yields `'error'` for a thrown value without a `code`, and the `disk-state.test.cjs` test that injects an `Error` without `code` asserts that fallback (statically traced; it passed in the run below). **P3 — accepted as cosmetic** (the geometry assertions are true by construction; the discriminating assertions are elsewhere in the same test), no further change. **P4 — accepted as a cosmetic limitation of the guard** (it only guards against the environment being written to the log; it is not a positive control of the sanitiser), no further change. **Cross-references, not part of F-4 and not resolved here:** **D5** belongs to **F-2** (the real-file-system test depends on the age of `apps/api/tsconfig.json`; it passed in the run below, the risk stays with F-2); **P7** belongs to **F-9**. The F-2, F-7 and F-9 rows are unchanged, including their line references and wording. *Final validation (one local run per file, in this order, exit code 0 each, with no failures, skips, cancellations or pending tests):* `burst.test.cjs` 2/2, `disk-state.test.cjs` 8/8, `preload-static.test.cjs` 9/9, **19/19 in total**, at HEAD `b599f8e`. **What F-4 does NOT demonstrate:** stability over repeated runs; that the tests would detect a regression (no mutation testing was done); the behaviour of a real `nest start --watch`; integration or execution in CI (the suite is wired to no script or workflow, F-7). The closure is limited to the technical and documentary scope described above. |
| F-1 | closed for the case tested | `preload-static.test.cjs:52-76`: a log directory inside the watched graph is refused, exercised on a copy of the preload inside a fake repository so the real `apps/api/src` is never touched. Not extended to symlink / junction / 8.3 variants (see F-10). |

  **Test-coverage observations on the F-5 / F-13 fix (2026-11-17; observations about the tests, not functional defects):**
  - **B-1** — the test titled as covering the unexpected-failure branch of `run()` (L18) only exercised a `directory-error`; **resolved in `a943598`:** L18 was retitled and L20 reaches the real `catch` of `run()` (five cases: output, exit code and no raw message).
  - **B-2** — the whitelist of error codes (`codeOf`) was not tested; **resolved in `a943598`:** L21 covers 27 cases, including the limits and hostile values.
  - **B-3** — the limits of the problem section (5 line numbers per file, 50 problems) were not tested; **resolved in `a943598`:** L22 and L23.
  - **Still open, low (found by the review that followed; none changes behaviour):** in L21 the removal of the temporary path from the serialized problems does not work (it ignores the doubled backslashes of `JSON.stringify`), so on a machine whose temporary path contains `private` (macOS `/private/var`) or `someone` the final assertion could fail without a defect; no test checks the singular `1 line` of the problem section (a mutation that always prints `lines` survives); L24 relies on being the last test of its file. Duplicate inputs duplicating records is a documented limit, not a defect.
  - Not changed by this entry: **F-3, F-4, L1-L3, EPIPE, `error.code`, `childEnv`** keep their previous states, and **INC-B54-02 stays `to-verify`**.

  Also open, from the same review: README claims that read as causal or stronger than the code supports (e.g. that `none-observed` separates "a file
  changed" from "TypeScript rebuilt on its own" — it only covers the hooked channels and excludes the initialization window and self-events; that
  config-file events rebuild "without comparing content" — an observation of specific runs, not shown in the repository; "no environment variable is
  ever logged" — the environment is not dumped, but the value of `NEST_WATCH_DIAG_DIR` is logged as `logDir`, and paths, `cwd` and stack frames are logged).
  The sanitiser is heuristic (name-, pattern- and length-based), so short positional values or secrets after options whose name is not secret-like are not
  guaranteed to be redacted; the log is local data and the secret scan does not show absence of secrets.

- **Evidence of tests (local, 2026-11-13, this session; not CI, not repeated on another machine):** the 8 test files of the tool: **66/66** passing
  (`hooks.test.cjs` 19; the other 7 files 47); the F-1 test with the fake repository passed; local secret scan
  `--mode working-tree --paths tools/nest-watch-diagnostics`: **15 files, 0 confirmed, 0 suspect** (it does not show absence of secrets). The raw output is
  not stored in the repository (same limitation as `QA-EVIDENCE-PERSISTENCE`). The CI `secret-scan` job has not run on `dcb6ec8`.
- **Not done:** no real `nest start --watch` run of this version; no stability measurement; no run on another machine or Node version; nothing pushed.
- **Next steps (none authorized by this entry):** a decision on whether and when to activate the preload; to keep a summary of any real run
  in the repository; and the follow-up fixes above, each needing its own authorization.
- **Relation to other items:** none established. This entry does not modify, resolve, block or unblock `RP-1.P1`, `RP-1.P2`, `D2`, `PG-VERIFY-FULL-RUN`
  or any other item, and no evidence links them.
- **Status:** `to-verify` — **pending diagnosis**. The incident was reported earlier and is **not reproducible or demonstrable from the repository alone**
  (see the glossary of this register): confirming it needs a real run, an operator or further evidence, none of which exists here. The reservations
  on the tool above keep their own states. Not closed; the root cause is unknown.

## D. Verification gaps

### PG-VERIFY-FULL-RUN

*[Update 2026-12-16: full run on the final tree — see section L.]*

> **First full run on the current tree — 2026-10-26** (isolated instance on port 55433 by temporarily
> editing the tool's `PORT`, reverted afterwards; the development database on :55432 was not touched).
> Result: **635 tests — 582 passed, 45 failed, 8 skipped; 53 files, 14 failed** (+2 failed suites in
> `multi-tenancy-rls`), and 5 structural checks failed (`52 tables exist — found 54`,
> `43 tenant-owned tables — found 45`, …). **Not green.** The `EBUSY` teardown error did not occur this
> time. Diagnosis (see `DEFECT-INTEGRATION-STALE-TESTS`): the failures look like **tests and fixtures
> that were not updated** after the October rework (migrations 0031–0050, customer/taxId validation,
> default-role permissions, read-scope), not product regressions — but that is a reading of the error
> messages, not a proof; no baseline run of the previous commit was made.
> The 8 skipped tests are all in `multi-tenancy-rls` (they depend on its two aborted suites). Passed in
> that run: `sales-serialized-lot-rejection` (4/4, new), `sales-transition-concurrency` (15/15),
> `roles-crud` (12), `users-rbac` (21), `platform-support` (14), `platform-tenant-onboarding` (9),
> `tenant-logo` (5), `bulk-receipts` (9), `import` (27) and `import-worker` (8). A second, targeted run of
> the four sales suites touched by this work confirmed the fixed `P7` and the same 6 outdated tests.
> Raw log: `scratchpad/pgverify-run.log` (git-ignored, not preserved by the repository).

- **Description (original finding):** no complete, green real-PostgreSQL integration run exists for the current tree.
- **Evidence:** *static* — 52 integration test files now. Last recorded totals: 503/40 files
  (F18-10) → 557/43 files (Login+Usuarios block, **5 and 7 failures on two runs**, attributed to
  contention under `fileParallelism` without proof). Roles and onboarding/support suites were
  reported passing on an isolated instance (:55433). Everything since (split payments, Kardex
  changes, view_all, logos, bulk load, exports, approval numbers…) has **no recorded run**. Not run
  in this pass: a development PostgreSQL is live on :55432, which `tools/pg-verify` needs.
- **Severity / risk:** P1 — it is the only proof of RLS/tenant behaviour.
- **Phase:** first step of FASE 19. **Dependencies:** exclusive port, or the temporary port override
  used in earlier blocks (revert afterwards).
- **Acceptance:** one run reports 0 failed / 0 skipped; the "flaky under contention" claim is either
  demonstrated (isolated reruns of failing tests pass) or the deadlock is fixed.
- **Status, scope-qualified (2026-11-25):** `closed-with-evidence` **only for the 2026-10-26 tree** (below) — and even that closure rests on figures whose raw log is
  `scratchpad/pgverify-run.log`, git-ignored and not preserved by the repository, so it is a historical record `[C]`, not a re-runnable proof. For the **current tree** the status is
  **`PENDIENTE`**: the run of 2026-11-10 is `[C]` (entry below, no outputs or exit codes preserved), no run with the commits `fee511a` / `955a2b2` or with `PGV-HARDEN-A` is recorded in the repository `[NV]` (that does not establish that none was ever made), and the last real `verify` run reported by the owner `[C]` ended with two `[FAIL]` lines whose detail was lost; the date and commit of that run are unknown `[NV]` and its failures have no identified cause (see "Lost failures of the last real run"). This header is **not** a current closure of every run.
  **Historical record of the 2026-10-26 closure:** `closed-with-evidence` (2026-10-26). **Before:** 635 tests, 45 failed, 8 skipped, 2 aborted suites, 4 structural
  checks failed. **After** (commits `7855019` + `3e86244`): `pnpm … verify` on an isolated instance — **parallel phase 52
  files / 662 tests passed; serial phase 2 files / 23 tests passed; 0 failed, 0 skipped; "All checks PASSED"** (54 tables,
  45 tenant-owned all with RLS + FORCE + policy, 43 permissions, role/grant audits). **Not** proven: stability over repeated
  runs — two intermediate runs each showed one failure, both root-caused to the deadlock described in
  `TEST-FLAKY-DEADLOCKS`; the final run was a single clean pass.
- **Known environmental noise:** the harness's `EBUSY` on `.verify-pgdata` teardown (documented
  since F18-04) and the web build's Windows `EPERM` symlink step (documented since FASE 12) were
  **not re-checked** here.
- **Update 2026-11-10 — FASE 19 full run on the isolated F19 instance (`COMUNICADO` by the owner; NOT executed by Claude; this entry changes no status).**
  *Reference state (`VERIFICADO` by Claude, read-only):* branch `develop`, HEAD `913ae6a872ba5966fbf12c94ad16379fe4084867`; the run used the **uncommitted** working tree
  (47 tracked files modified + 60 untracked, 107 files; migrations unchanged); global SHA-256 of the file manifest `1af266d8861fae64fd5fbaf6c1a388333108e6bf69d62b64615dcc4ecdbc5b59`
  (format: `<sha256>  <relative path>` sorted ordinally, UTF-8 no BOM, LF). Claude recomputed it before and after the four phases: identical, HEAD and `git status` unchanged. Evidence outside the
  repository: `C:\saas-inventory-f19-evidence-20261110` (`tree-manifest.sha256`, `tree-inventory.csv`, `backup-manifest.sha256`, `backup-inventory.csv`, `pg_controldata-backup.txt`, `REPORT.txt`,
  `fullrun-results-communicated.txt`). Destination as authorized: `127.0.0.1:55460` / `saas_inventory_f19_test`, profile `f19` (not independently observed by Claude). Commands (`pnpm.cmd`):
  `--filter @saas-inventory/api test:integration:f19` (parallel) and `…:f19:serial` (serial), phases 1-4 in that order.

  | Phase | Run | Files | Passed | Failed | Skipped | Duration |
  |---|---|---:|---:|---:|---:|---:|
  | 1 | Parallel | 74/74 | 1470 | 0 | 48 | 192.17 s |
  | 2 | Serial | 3/3 | 31 | 0 | 0 | 24.21 s |
  | 3 | Parallel (repeat) | 74/74 | 1470 | 0 | 48 | 190.42 s |
  | 4 | Serial (repeat) | 3/3 | 31 | 0 | 0 | 23.24 s |

  Totals (arithmetic of the table): **3,002 passed, 96 skipped, 0 failed** (3,098 test executions) and **154** suite-file executions (74 + 3 + 74 + 3). Two figures in the instruction that asked for
  this update differ from the communicated outputs and are recorded here as corrected: the file executions are **154, not 308**, and phase 4 lasted **23.24 s**, not 23.23 s.
  *Reading:* the integration directory has 77 files (74 parallel + 3 `*.serial.*`; `VERIFICADO` statically — an earlier audit message that said 71 + 3 was a miscount); the two parallel runs and the
  two serial runs report identical counts; the 31 serial tests equal the 31 of the 2026-10-26 baseline (`documental`); no aborted or pending suites were reported. The 48 skips equal the 12 tables × 4
  scenarios of `rls-update-check` — **`INFERENCIA`, not an identification** (no nominal list of skipped tests exists). The earlier RLS results (UPDATE 139 passed / 48 skipped, SELECT/DELETE 45, INSERT 189;
  373 passed / 48 skipped / 0 failed, `COMUNICADO`, recorded in `REPORT.txt`) are part of these runs but cannot be separated from the totals without the full output.
  *[Reconciliation 2026-11-25, `[NV]`: the consolidation of 2026-11-06 in `GAP-F19-RLS-IDOR-DEPTH` records UPDATE 138 passed, SELECT/DELETE 44/44 and INSERT 187/187; the figures quoted from `REPORT.txt`
  differ by +1, +1 and +2 and no document reconciles them (different runs or a different way of counting are possible, neither is demonstrated). Do not add them together or compare them. Likewise, the
  baseline suite of 2026-10-26 is quoted as 781 + 31 in the roadmap's historical block and as 784 + 31 in `MIG-IDENTITY-HISTORY` (a 16.15 run): different runs, both `[C]`.]*
  *Backup (`VERIFICADO` by Claude, read-only):* `C:\saas-inventory-f19-backup-20261110` has 1,691 files, 131,541,626 bytes, global SHA-256 `45f2d6b2d706dc1115f23bd6ccd7e2cd0081ef96ec402fe45bf8ac6f35ceb062`;
  `pg_controldata` (backup only) exit 0, state shut down, checkpoint = REDO `0/C1667B8`, timeline 1, data checksums disabled (version 0), so `pg_checksums --check` does not apply. **Restorability is NOT demonstrated.**
  *Not available / not verified:* the complete Vitest output of the four phases; the exit codes of the four phases; absence of migration, guard or infrastructure errors in those outputs (nothing independent shows it);
  the nominal list of the 48 skipped tests; the F19 database state after the runs (no external SQL has been run). These results are **communicated by the owner and are not verified original outputs.**
  *Status:* `PG-VERIFY-FULL-RUN` keeps the status written above for the 2026-10-26 tree; the 2026-11-10 re-validation on the current tree on F19 is **`COMUNICADO` favourable and `PENDIENTE` of verification**.
  `GAP-F19-RLS-IDOR-DEPTH` stays **open** (see its entry). **FASE 19 is NOT complete.** Open items, none closed by a green run:
  *A. Evidence:* `PENDIENTE` preserving the original outputs and exit codes of the four phases; `PENDIENTE` nominal identification of the 48 skips; `PENDIENTE` read-only external SQL (incl. `rls.insert.` / `rls.seldel.` markers
  and rows with `tenant_id IS NULL`), needs a separate authorization; `PENDIENTE` a formal decision on whether the available evidence suffices for `GAP-F19-RLS-IDOR-DEPTH`.
  *B. Owner decisions (`PENDIENTE`, none taken):* F6-APR-H3…H6 (price approvals) and IMG-H3…H6 (**SIN DEFINIR**: origen desconocido; no se asigna significado ni alcance; see `H3-H6-LABELS`) — the labels H3–H6 are shared by unrelated groups —, tables protected only by GRANT,
  HTTP surfaces without a nominal test, and `pricing.discount.approve` as a privileged permission. No technical recommendation is recorded as an approved decision; nothing is `ACEPTADO_RISK`.
  *C. Audits (`PENDIENTE`):* dependencies and vulnerabilities, threat model, RBAC, mass assignment, workers and imports/exports, platform support, HTTP surfaces without accredited nominal coverage.
  *D. Preservation (`PENDIENTE`):* bring the F19 infrastructure and the untracked RLS/HTTP suites into Git through a separate process; verify restoring the backup in an isolated, authorized procedure; assess the integrity and
  reproducibility of the F19 environment (the manual provisioning of the instance is not documented in the repository).

- **Note 2026-11-24 — the `test:integration:f19*` scripts are no longer usable against F19 (see `F19-RESET-GUARD`).** The scripts `test:integration:f19` and
  `test:integration:f19:serial` remain in `apps/api/package.json`, but since commit `08bb9e8` the global setup (`test/database/global-setup.ts`) calls
  `assertDestructiveResetAllowed()` as its first statement and rejects the `f19` profile before any connection, so those scripts cannot currently run the suite
  against F19. **Code before `08bb9e8` (static reading, `git show 08bb9e8^`):** that global setup ran `assertTestDatabaseTargets()` and then, if
  `integrationTestsEnabled` was true, `resetAndMigrate()` (`DROP SCHEMA` / `DROP ROLE` …). **What is NOT demonstrated:** that `integrationTestsEnabled` was active in the
  2026-11-10 runs, or that a reset was effectively executed in each of them; no original output exists. The real state of the F19 database after those runs remains without
  independent verification (unchanged from the entry above). The communicated results of 2026-11-10 are neither removed nor altered by this note. The configurations
  intended for non-destructive runs on F19 are `apps/api/vitest.integration.f19.noreset*.config.ts`.

- **Note 2026-12-01 — later real `verify` runs (this note changes no status).** The statement above that no run with `fee511a`, `955a2b2` or `PGV-HARDEN-A` is recorded in the repository is **historical (2026-11-25)**: two real `verify` runs on trees that contain
  those commits are now recorded in `PGV-HARDEN-A`, "Real runs" (2026-11-30 `FAIL`, 2026-12-01 `PASS`), with their figures and limits; the figures are not repeated here. Both used the disposable embedded PostgreSQL 18.4 under the baseline profile, which **excludes by
  design the four F19-only suites** (`F19_ONLY_SUITES` in `apps/api/vitest.integration.config.ts`: `rls-update-check`, `rls-select-delete-check`, `f5-identity-membership`, `register-abuse-characterization`), and neither touched F19. They say nothing about the lost
  failures of the next entry. Whether the 2026-12-01 run meets this entry's acceptance criterion is **not decided here**: the status written above is unchanged and is the owner's decision.

- **Full embedded `verify` run of 2026-12-03 on `ce30671` — `PASS`, one run** `[V]` (run by the assistant under the owner's authorization for exactly this run; output read; kept **outside the repository**, not reproducible from it; **this note changes no status**).
  - **Tree and command:** branch `develop`, HEAD `ce30671c313180ec6b80664384955eb0fceb231e`, clean tree before and after. `pnpm.cmd --filter @saas-inventory/pg-verify verify` with `PG_VERIFY_PORT=55490`, embedded mode (`PG_VERIFY_PG_BIN`, `PG_VERIFY_SERVER_URL` and `PG_VERIFY_TEST_FILTER` unset), Node 24.19.0, pnpm 9.15.0, Windows.
  - **Result:** disposable embedded **PostgreSQL 18.4**, baseline profile; 2026-12-03 10:49:23 to 10:54:05 (-05:00), 282 s; `Status: COMPLETED`, "Failures recorded: 0", "All checks PASSED", exit code 0. The three `db:migrate` runs (from empty, second, incremental), `db:bootstrap-dev-roles`, `db:seed` and `db:reset-demo` exited 0; the structural checks reported 55 tables, 45 tenant-owned tables with RLS, FORCE and a policy, and 43 permissions.

    | Phase | Files | Tests | Failed |
    |---|---:|---:|---:|
    | Parallel (`test:integration`) | 73/73 | 1472/1472 | 0 |
    | Serial (`test:integration:serial`) | 3/3 | 31/31 | 0 |
    | Total | 76 | 1503 | 0 |

    No skipped test appears in the vitest summaries or file lines.
  - **Files read in the log** (all tests of each passed): `rls-own-row-direct` 181, `rls-ownership-catalog` 9, `rls-insert-check` 189, `isolation-support-export-audit` 3, `isolation-support-kardex-pdf` 3.
  - **Relation to the 2026-12-01 run:** that run recorded 71 files and 1282 tests in the parallel phase; the difference, 2 files and 190 tests, equals the two suites added since (181 + 9) `[INF]`. Between `97d423b` and `ce30671` the only change under `tools/pg-verify` is its `README.md` (`git diff --stat`).
  - **Error output:** the `ERROR` lines of the standard error stream are failures that tests provoke on purpose ("simulated audit outage", "simulated outbox INSERT failure"); a search of that stream found no `deadlock`, `unhandled` or `EBUSY`. It also holds a Node `DEP0190` deprecation warning (arguments passed to a child process with `shell: true`); its origin and risk were not examined.
  - **State after the run:** `.verify-pgdata` absent, no listener on `55490`, no new `postgres` process; the processes of the installed PostgreSQL service were the same as before. The run was directed only at `55490`; nothing was listening on `55432` at the preflight; F19 was not used.
  - **Evidence:** `%USERPROFILE%\Documents\saas-inventory-evidence\pg-verify-full-ce30671-20261203-104921\`. `SHA256SUMS.txt` (5 entries, re-verified with 0 mismatches) has SHA-256 `55bc95f320814b4e939a6eb63dc162fb417cf40db2ed3396e31e9dc0421d376f`; of `10-stdout.txt`: `1f9cffa51aabc383606892df287da20c0e192b2a01acaf6f5ad651b847e0cf77`; of `11-stderr.txt`: `069aafbd726c6465d8ef9d15bd44941a3c40dd89cc0c4080fba2fc2670bd30c0`. No backup that includes this directory is recorded.
  - **Not covered `[NV]`:** unit tests, lint, typecheck, the `privacy-guard` tests and CI (not part of this command); the four F19-only suites that the baseline profile excludes (`rls-update-check`, `rls-select-delete-check`, `f5-identity-membership`, `register-abuse-characterization`); PostgreSQL 16.15 and F19; the addresses on which `55490` listened during the run.
  - **What it does not show:** one run on this tree does not demonstrate repeatability or the cause of any earlier failure, the lost ones of the next entry included. Whether it meets this entry's acceptance criterion (which also asks that the contention claim be demonstrated or the deadlock fixed) is **not decided here**: it is the owner's decision. FASE 19 remains in progress and not complete.

- **Full embedded `verify` run of 2026-12-03 on `cf4355e` — `PASS`, one run** `[V]` (run by the assistant under the owner's authorization for exactly this run; its preserved output re-read and re-counted in a later read-only review the same day; kept **outside the repository**, not reproducible from it; **this note changes no status**).
  - **Tree and command:** branch `develop`, HEAD `cf4355e179695e61ff8cdbb0ab98b3f37f2c8314` (tree `6a1aba311b0ce50539ac30ece08f6aec9a810511`), clean tree before and after. `pnpm --filter @saas-inventory/pg-verify verify` with `PG_VERIFY_PORT=55490`, embedded mode, no test filter, Node 24.19.0, pnpm 9.15.0, Windows. The preserved preflight does not record the state of `PG_VERIFY_PG_BIN`, `PG_VERIFY_SERVER_URL` or `PG_VERIFY_TEST_FILTER` as environment variables `[NV from the evidence]`; the embedded start in the output and the list of executed files are consistent with none of them being in effect `[INF]`.
  - **Result:** disposable embedded **PostgreSQL 18.4**, listening on `127.0.0.1` and `::1`, port `55490`; baseline profile; 2026-12-03 12:11:41 to 12:16:07 (-05:00), 266 s; `Status: COMPLETED`, "Failures recorded: 0", "All checks PASSED", exit code 0; 69 `[PASS]` and no `[FAIL]` lines. The structural checks reported 55 tables, 45 tenant-owned tables with RLS, FORCE and a policy, and 43 permissions; the SQL lint reported 53 pending migrations, 0 errors and 212 warnings.

    | Phase | Files | Tests | Failed |
    |---|---:|---:|---:|
    | Parallel (`test:integration`) | 74/74 | 1476/1476 | 0 |
    | Serial (`test:integration:serial`) | 3/3 | 31/31 | 0 |
    | Total | 77 | 1507 | 0 |

    The figures of each phase equal the sum of its per-file lines, and no file appears in both phases. No skipped test appears in the vitest summaries or file lines.
  - **File list:** of the 81 integration test files tracked at `cf4355e`, the 4 not executed are exactly the F19-only suites that the baseline profile excludes (`rls-update-check`, `rls-select-delete-check`, `f5-identity-membership`, `register-abuse-characterization`). The blobs of the 6 files noted in the preflight (manifests, harness and both vitest integration configs) equal those of the commit.
  - **Relation to the run on `ce30671`:** one more file and 4 more tests in the parallel phase; under `apps/api/test` and `tools/pg-verify` the only difference between both commits is the new `price-approval-defects-characterization` suite (4 tests) `[INF]`. Production code also differs between them (price approvals).
  - **Error output:** the `ERROR` entries of the application in the standard error stream are 6 "simulated audit outage" and 1 "simulated outbox INSERT failure", provoked on purpose by tests; a search of that stream found no `deadlock`, `unhandled` or `EBUSY`. It also holds a Node `DEP0190` deprecation warning (not examined) and Vite's CJS API deprecation notice. The standard output was reviewed by searches and sections, not line by line; the `ERROR` messages of the PostgreSQL server log it contains were not audited one by one.
  - **State after the run** (written by the wrapper script): HEAD unchanged, 0 dirty entries, `.verify-pgdata` absent, no listener on `55490`, no new `postgres` process. The run was directed only at `55490`; F19 was not used. The preflight does not record which other ports were listening.
  - **Evidence:** `%USERPROFILE%\Documents\saas-inventory-evidence\pg-verify-full-cf4355e-20261203-121139\`. `SHA256SUMS.txt` (5 entries, re-verified with 0 mismatches) has SHA-256 `0bbf07b8f9eb83dbe4c2f6b2906df3686998478c801d35ee7a188e8162e3e9ff`; of `10-stdout.txt`: `bd4050279cd7201f311fa9d54e671c41a05bf2116cac3bdcf9214f93363762d9`; of `11-stderr.txt`: `1eaf24efbdb1dc305589379f7c8040148fae79228821a401f4332132801cfbbe`. No second copy or backup that includes this directory is recorded; the manifest lives beside the files it lists, so by itself it shows consistency, not protection against a joint alteration.
  - **Not covered `[NV]`:** unit tests, lint, typecheck, web, the `privacy-guard` tests and CI (not part of this command); the four F19-only suites; PostgreSQL 16.15 and F19; any browser check.
  - **What it does not show:** one run on this tree does not demonstrate repeatability or the cause of any earlier failure, the lost ones of the next entry included. It preserves complete output and exit code outside the repository. Whether it meets this entry's acceptance criterion (the baseline exclusions and the contention claim included) is **not decided here**: it is the owner's decision. FASE 19 remains in progress and not complete.

### Lost failures of the last real run of `verify` *(new, 2026-11-25 — `[C]`, detail not recoverable)*

- **What is known `[C]`:** the owner reported that the last real run of `pnpm --filter @saas-inventory/pg-verify verify` finished with **two** `[FAIL]` lines ("2 check(s) FAILED", non-zero exit). The terminal output was
  cleared and **was not saved**; the repository does not contain it. The run is not identified by a commit or a date in any document.
- **What is NOT known `[NV]`:** which two checks failed and why. **No cause is recorded, and none may be attributed** to `PGV-HARDEN-A`, to `fee511a`, to `955a2b2` or to any other component: nothing shows it.
  The earlier, different failure of an even earlier run (creating the database failed with "cannot execute CREATE DATABASE in a read-only transaction", inferred `[INF]` to be a `PGOPTIONS` in the shell reaching the in-process
  client, and addressed by `fee511a`) is a separate fact; whether the two lost lines are related to it is not known.
- **Why it matters:** an unexplained failure is an open verification gap for `PG-VERIFY-FULL-RUN`.
- **What fixes the situation going forward:** since `955a2b2` the run prints a structured summary that lists every failed check, step and cleanup; a later, separately authorized run must **save its complete output
  and exit code outside the repository** (for example by teeing the output to a file) and record it here.
- **Status:** `open` (`to-verify`).

### PGV-HARDEN-A *(2026-11-25; updated 2026-11-30 and 2026-12-01 — hardening of the `pg-verify` harness; code committed in `develop`; real embedded runs: 2026-11-30 `FAIL`, 2026-12-01 `PASS`; open)*

*Identifier note:* "Unit A" in `F19-RESET-GUARD` below means commit `08bb9e8` (the destructive-reset veto) and has nothing to do with this entry. The hardening of `tools/pg-verify` is named **`PGV-HARDEN-A`** to avoid the collision; the
words "Unit A" are not used for it.

- **Committed predecessors `[V]` (local commits, 2026-11-25, `git log`; not pushed):**
  - `fee511a` — `fix(pg-verify): isolate PGOPTIONS during database creation` (files: `verify-real-postgres.ts`, `launcher-isolation.test.ts`): the in-process client that creates the database now runs inside the
    PostgreSQL allow-list wrapper, so a `PGOPTIONS` left in the shell cannot reach its session. This supersedes the "uncommitted" wording about the launchers' isolation in `OBS-DEV-CREDENTIAL-IN-SPEC` (`913ae6a` committed the isolation of the other launchers).
  - `955a2b2` — `feat(pg-verify): add structured failure summary` (files: `failure-log.ts`, `failure-log.test.ts`, `verify-real-postgres.ts`, `package.json`): one record of what failed (checks, steps, cleanups) and a summary at the end or on abort.
  - Evidence of both: unit tests of the harness (`launcher-isolation.test.ts`, `failure-log.test.ts`). **No run with either commit is recorded in the repository; the date and commit of the lost run are unknown `[NV]`.**
- **Commits of the hardening `[V]` (`git log`, all local, not pushed), all in `develop` since 2026-11-30:**
  - Committed directly on `develop`, in this order:
    - `b059041` — `security(pg-verify): harden embedded shutdown ownership` (`embedded-shutdown.ts`, `embedded-shutdown-os.ts`, `embedded-shutdown.test.ts`): a PID alone never claims a process, and an exclusive, non-recursive directory-creation primitive for the claim.
    - `3775456` — `feat(pg-verify): add embedded lifecycle with bounded exit confirmation` (`embedded-lifecycle.ts` and its test, a comment in `exit-code.ts`): the lifecycle module. It was **not wired into the verifier** until `ea2b8fe`, and its test was not registered in the package `test` script until then.
    - `a89f139` — `security(pg-verify): refuse a pre-existing data directory and busy loopback ports` (**A1**: `env-guard.ts`, `env-guard.test.ts` and the two guards in `main()`).
    - `bb31068` — `security(pg-verify): allow-list the environment of the verifier steps` (**UA-10**: `pg-verify-step` profile in `child-env.ts`, `run()` in `verify-real-postgres.ts`, tests).
  - Developed on the local branch `work/pg-verify-a2` and integrated in `develop` by a fast-forward (2026-11-30):
    - `ba2133b` — `security(pg-verify): verify the server identity before creating the database` (**A2**: `server-identity.ts`, `server-identity.test.ts`, and their wiring in `verify-real-postgres.ts`).
    - `ea2b8fe` — `fix(pg-verify): wire EmbeddedLifecycle into the embedded start` (**G-1**: `startEmbedded` claims the directory and stops through `EmbeddedLifecycle`; registers `embedded-lifecycle.test.ts`).
    - `0b770b3` — `fix(pg-verify): clean up after a failed external start` (completed unit, **no `UA-xx` identifier**: `startExternal` stops its server if one may be running and removes its own temporary directory when the start fails).
  - Behaviour, from the code (not from a run):
    - **A1 (embedded mode only):** refuse any pre-existing `tools/pg-verify/.verify-pgdata` (directory, file or link, even broken; unknown state included) instead of deleting it, and require both loopback families (`127.0.0.1`, `::1`) of the port to be free (`::1` may also be unsupported by the machine), before anything starts.
    - **A2 (embedded mode only):** create the database only after the server's identity is verified on one `127.0.0.1` connection (data directory, port, login, `rolsuper`, `default_transaction_read_only`, the exact set of databases and its `datistemplate` flags, the exact set of non-`pg_` roles, user tables).
    - **G-1 (embedded mode only):** the directory is claimed with one exclusive `mkdir`; `initialise`, `start`, the check of the server's process, its identification and the identity check sit inside the protected block; a failed start goes through the same guarded shutdown, and a kept directory is reported with a recovery hint.
    - The `external` mode no longer deletes `.verify-pgdata` at start (it works in its own temporary directory; `assertTestingTarget` still reads its markers in every mode), and the `attached` mode is unchanged; neither is covered by A1 or A2.
- **Evidence (2026-11-30) — unit and static only:** run in the Claude Code session, on `develop` at `0b770b3`, with the commands of the package (`node --import tsx --test <file>`, `tsc --noEmit`, `eslint .`): `env-guard.test.ts` 34, `child-env.test.ts` 50, `embedded-lifecycle.test.ts` 93, `server-identity.test.ts` 51, `failure-log.test.ts` 29 and `launcher-isolation.test.ts` 18 — **275 passed, 0 failed, 0 skipped** — and `tsc --noEmit` and `eslint .` with exit code 0. The tests mostly use fake clients, fake probes and fake operating systems, plus static reads of `verify-real-postgres.ts`; a few touch the real system without starting PostgreSQL (`env-guard.test.ts`: temporary directories and an ephemeral loopback socket; `embedded-lifecycle.test.ts`: the real `mkdir` in a temporary directory; `child-env.test.ts`: short `node -e` and `pnpm --version` probes). **Scope: these six files are 6 of the 16 test files of the package `test` script; the `*.process.test.ts` files and the rest of the suite were not part of this run.** **Limits of these tests: G-1, the cleanup of a failed external start and the wiring of `startEmbedded` have no behavioural test — they are covered by static checks of the source text and its order (`launcher-isolation.test.ts`, `server-identity.test.ts`); the emitter counts of `failure-log.test.ts` are textual counts of `recordFailure(` calls in the source; to repeat `child-env.test.ts`, `pnpm` must be on the `PATH` and the installed `embedded-postgres` source is read (`child-env.test.ts`, ~lines 311-313).** **Label: `[V]` here is the legend's "run by the assistant and its output read", in the session; the result is `[NV]` as reproducible evidence because the raw output was not preserved in the repository. The total of 275 reconciles by reading the test files (literal `it(` plus the loops that generate tests); what cannot be re-derived from the files is the outcome — passed and skipped — including the "0 skipped" of each run (`env-guard.test.ts` and `embedded-lifecycle.test.ts` have a conditional skip for the symbolic-link case that did not trigger). Treat the figures as reported, not as a reproducible proof.** They do not close any security control by themselves. The 76 + 12 figures of 2026-11-25 (owner-reported, on uncommitted versions of the tests) are superseded by these.
  *[Historical, true on 2026-11-30 **before the runs**; superseded in part by "Real runs" below — the bullet above and the rest of this paragraph are kept as written.]* **No run of `PGV-HARDEN-A` against a real PostgreSQL server is recorded in the repository `[NV]`**: there is no evidence that the library's `getPgClient`, the eight identity queries, the close path, the exclusive `mkdir` on Windows, the identification of the server's processes, the library's exit hook, `initdb` on the pre-created empty directory, or the cleanup of a failed external start were ever executed. No `pnpm` step has been run with the `pg-verify-step` environment. `verify`, `test:embedded` and the process tests were not run.
- **Asynchronous `run()` (`97d423b`, 2026-12-01) — code and local validation:**
  - `[V]` (`git`, code): `97d423b2f4f41378fed3abd49ae534a441d58785`, `fix(pg-verify): keep draining the server log while a step runs` (`verify-real-postgres.ts`, `step-runner.ts`, `step-runner.process.test.ts`, `launcher-isolation.test.ts`, `failure-log.test.ts`, `package.json`).
    `run()` used `spawnSync`, which froze the event loop for the whole step. It now awaits `runStep`, which uses `spawn`: Node keeps serving the event loop while a step runs, so the embedded server's log pipe (read only by the verifier's own process, through the
    `embedded-postgres` handler) is drained during the steps, integration included. `max_connections`, test concurrency and pools were not changed by this commit.
  - Local validation of the code: **326 tests passed in eight suites; `tsc --noEmit` and lint clean — `[C]`** (communicated by the owner on 2026-12-01; not run for this documentation update, no output preserved in the repository, and the eight suites are not
    named here). This is validation of the code, **not** a real run. *[Update 2026-12-01: the `[C]` figure above is kept as communicated. A separate validation of the whole `test` script, with its output preserved, was run later the same day on `4874f43`: see "Reproducible local validation (2026-12-01)" below.]*
- **Real runs (embedded mode, disposable server, port 55480)** — `[V]`: figures read on 2026-12-01 by the assistant from the preserved outputs, which are **outside the repository** (not reproducible from the repository alone).
  - **2026-11-30 — `FAIL`** (HEAD `7cae976`, before the asynchronous `run()`). Exit code 1; `verify` completed with two failed steps, `test:integration` and `test:integration:serial`. Parallel phase: 71 integration files, 66 passed and 5 failed; 1282 tests:
    1241 passed, 13 failed, 28 skipped. The 13 failures were 30 s timeouts (`sales-customers` 3, `multi-tenancy-rls` 7, `event-processor` 1, `migrations` 1, `roles-crud` 1); the 28 skipped belong to `multi-tenancy-rls`, where a hook also timed out. The serial phase
    ended with `no tests`. The server log has 17 `FATAL` lines: 9 `sorry, too many clients already`, 3 reserved connection slots and 5 `connection to client lost`. The embedded shutdown and the cleanup **did** finish correctly. This record is not replaced by the later
    run. It does **not** establish that embedded PostgreSQL failed, nor that the blocked event loop was the only cause. Evidence: `C:\Users\<you>\Documents\saas-inventory-evidence\pgv-harden-a-20261130-171640\`.
  - **2026-12-01 — `PASS`** (branch `develop`, HEAD `97d423b2f4f41378fed3abd49ae534a441d58785`). Node 24.19.0, pnpm 9.15.0, embedded PostgreSQL 18.4, exclusive port 55480, embedded mode, no test filter (the baseline profile still excludes its four F19-only suites).
    `pnpm --filter @saas-inventory/pg-verify verify`: exit code 0, 230 s in total; 69 `[PASS]` lines (checks and steps) and no `[FAIL]`. **Parallel phase:** 71/71 files, 1282/1282 tests, 169.64 s. **Serial phase (separate figures):** 3/3 files, 31/31 tests, 22.76 s.
    No timeout, no `too many clients`, no server `FATAL`. The embedded shutdown was correct; `.verify-pgdata` and its markers did not exist at the end; neither the code nor Git changed during the run. One run only. Evidence (complete, outside the repository):
    `C:\Users\<you>\Documents\saas-inventory-evidence\pgv-harden-a-postcommit-20261201-121028\`; `04-verify-stdout.txt` is the reference copy of the complete captured log (embedded mode has no separate server log file).
  - **Comparison** (the serial phase is counted apart from the 1282 parallel tests):

    | Indicator | 2026-11-30 | 2026-12-01 |
    |---|---:|---:|
    | Parallel files passed | 66/71 | 71/71 |
    | Parallel tests passed | 1241/1282 | 1282/1282 |
    | Failed tests (parallel phase) | 13 | 0 |
    | Skipped tests (parallel phase) | 28 | 0 |
    | Serial files run | Not completed | 3/3 |
    | Serial tests | Not completed | 31/31 |
    | Timeouts (failed tests; on 2026-11-30 a hook also timed out) | 13 | 0 |
    | `too many clients` | 9 | 0 |
    | `FATAL` events | 17 | 0 |
    | Exit code | 1 | 0 |

  - **Confirmed:** the 2026-12-01 run completed every phase; the timeouts, the `too many clients` events and the `no tests` result of the earlier run did not appear; server log lines were observed during the steps (633 inside the `test:integration` section of the
    captured output, against none on 2026-11-30; the periodic samples of the output also grew during that phase); `max_connections`, concurrency and pools were not modified.
  - **Probable, not demonstrated:** the blocked event loop and the undrained server log explain the failures of 2026-11-30.
  - **Not demonstrated:** causality through a controlled A/B test; repeatability of the result; the real peak of connections (a passive observer sampled every 10 s and its observed maximum was 19 established connections, which is not the peak; that observer was
    added on 2026-12-01, with the same command and launch method otherwise). A single `PASS` does not show general stability.
  - **What the two runs exercised, and what they did not:** both went through the A1 guards, the directory claim, `initdb` and start, the creation of the database behind the identity check, the `pnpm` steps with the `pg-verify-step` environment, and the guarded
    shutdown with the removal of the directory; the server's startup, database creation and shutdown went through their success path. No log line names the identity queries or the creation: that they ran is `[INF]` from the code path and the fact that each run went on to the migrations.
    - **2026-11-30** (earlier synchronous `run()`): two steps failed, the summary reported two failures and the process ended with exit code 1. The recording of failed steps, the failure summary, exit code 1 and the shutdown that followed **were exercised**.
    - **2026-12-01** (asynchronous `run()`): every step finished correctly; only the success path was exercised and no step failed in this real run. With the asynchronous `run()`, the failed-step path has not been exercised in a real run.
    - A failed step is not a failure of the server's lifecycle. **No failure of startup, identity verification, database creation or shutdown, and no timeout of a step or of the server's lifecycle, was exercised** (the 30 s timeouts of 2026-11-30 are test timeouts inside a step that ended with a non-zero status).
  - **Open after the 2026-12-01 run** (none closed, none `ACCEPTED_RISK`):
    1. Timeout with `shell: true` on Windows: it can kill the shell and leave descendant processes alive (limit stated in `step-runner.ts`; not exercised).
    2. Ctrl+C during a step: it has not been shown that the embedded shutdown cycle completes.
    3. Failures of startup, identity verification, database creation and shutdown.
    4. `HANDLE_STILL_ALIVE`.
    5. Exclusivity of the `mkdir` claim between simultaneous runs.
    6. The external and attached modes.
    7. POSIX compatibility.
    8. PostgreSQL 16.15: the successful real run used PostgreSQL 18.4.
    9. Repeatability: there is only one real `PASS` run after the change.
    10. Separate investigation of the `FastifyError` recorded in `OBS-FASTIFY-INVALID-PAYLOAD` (it is not part of this entry's hardening).
- **Reproducible local validation (2026-12-01) — unit tests, typecheck and lint** `[V]`: run by the assistant in the Claude Code session, authorized by the owner for exactly these three commands, one by one and in this order, on branch `develop`, HEAD
  `4874f430cdfc1a9d419c7fbcd51c1e0e989f4aef`. Git state before and after: clean tree, nothing staged, same refs, stash and worktrees (the two snapshots are identical). This is **not** a real run and **not** a validation against PostgreSQL: no PostgreSQL, SQL, `verify` or integration suite was started.

  | Command | Exit | Result |
  |---|---:|---|
  | `pnpm --filter @saas-inventory/pg-verify test` | 0 | 615 tests in 92 suites: 615 passed, 0 failed, 0 cancelled, 0 skipped, 0 todo (68.4 s) |
  | `pnpm --filter @saas-inventory/pg-verify typecheck` (`tsc --noEmit`) | 0 | no errors |
  | `pnpm --filter @saas-inventory/pg-verify lint` (`eslint .`) | 0 | no findings |

  - **Scope:** exclusively the 17 test files listed in the `test` script of `tools/pg-verify/package.json` (read on 2026-12-01; the script had 16 files on 2026-11-30 at `0b770b3`, of which that run executed only 6; the 17th, `step-runner.process.test.ts`, was added by `97d423b` on 2026-12-01). The opt-in commands (`test:embedded`, `test:qa-readonly`) were **not** run, and neither was `verify`.
  - **How the unit tests were checked beforehand:** a full text search of the 17 files for calls that open a connection (database clients, embedded PostgreSQL, sockets, HTTP) found only one textual assertion about the source code (`env-guard.test.ts`); the tests start only local helper processes. This is a reading of the code, not a monitoring of the system.
  - **Observation, without conclusion:** the three outputs begin with the line `No projects matched the filters "<repository root>"`, and the package's own script then ran in each case (its `> @saas-inventory/pg-verify@0.0.0 <script>` header is in the output). It was not investigated. pnpm may run its own update notice; **no network monitoring was done, so the absence of network activity by that notice was not verified**, and no claim is made either way.
  - **Evidence outside the repository:** `C:\Users\<you>\Documents\saas-inventory-evidence\pgv-harden-a-unit-20261201-170136\` — snapshots before and after, and stdout, stderr and exit code of each command (stderr was empty in all three).
  - **Replaces and does not replace:** it is reproducible evidence (preserved output) for the unit, typecheck and lint level, which the `[C]` figure of `97d423b` and the 275 figures of 2026-11-30 were not. It closes no security control and does not show that the findings below are resolved.
  - **Coverage that still does not exist:** failures of startup, identity verification, database creation and shutdown; timeout of a step or of the lifecycle; Ctrl+C during a step; exclusivity of the `mkdir` claim between simultaneous runs; the external and attached modes; POSIX; PostgreSQL 16.15; the opt-in embedded suites; repeatability. (See the next bullet for which of these are, or are not, closing criteria.)
  - **About the closing criteria:** repeatability beyond the single 2026-12-01 `PASS`, fault injection, and runs in the external and attached modes **were not among the closing criteria written on 2026-11-30** (see "Status"). They are recorded here as known limits and are **not turned into requirements** by this note; whether any of them becomes one is the owner's decision.
  - **Owner decisions that remain pending (unchanged by this validation):** the disposition of `UA-01` to `UA-10`; the ten open points listed below; and the classification of `PGV-HARDEN-A` and of `UA-10` as blocking or not blocking for FASE 19. The entry stays `open`.
- **Later full run (note of 2026-12-03; it changes no status or finding):** a second embedded `PASS` run is recorded, on `ce30671`, whose only change under `tools/pg-verify` since `97d423b` is the `README.md`; figures, evidence and limits are in `PG-VERIFY-FULL-RUN`, "Full embedded `verify` run of 2026-12-03". It supersedes, as a count, the statements above that there is only one real `PASS` run after the change. The two runs were made on different trees, and no failure, timeout, external or attached mode was exercised; whether this counts as repeatability is not decided.
- **Another full run (note of 2026-12-03; it changes no status or finding):** an embedded `PASS` run on `cf4355e` is recorded in `PG-VERIFY-FULL-RUN`, "Full embedded `verify` run of 2026-12-03 on `cf4355e`". `git diff --stat ce30671 cf4355e` lists no file under `tools/pg-verify`. It is one run on a different tree and it exercised no failure, timeout, external or attached mode: it does not demonstrate repeatability.
- **Findings of the independent review of 2026-11-25** (a review, not a validation). The text of each finding is the original one; **"Status 2026-11-30"** records what the integrated code does, from reading and unit tests, **never from a real run**. No finding is closed.
  *[Update 2026-12-01: the "Status 2026-11-30" texts are kept as written. In the two real runs (see "Real runs") the server's startup, database creation and shutdown went only through their success path; on 2026-11-30 (synchronous `run()`) the failed-step record, the summary, exit code 1 and the following shutdown were also exercised, while on 2026-12-01 (asynchronous `run()`) no step failed. For `UA-01` the exact-set check let a real fresh server through; for `UA-02` and `UA-03` neither a failing start nor two simultaneous runs happened; for `UA-10` the `pnpm` steps **did** run with the `pg-verify-step` environment, which supersedes "no step has been run with that environment". No rejection by the identity check, no failure of the server's lifecycle and no timeout of a step or of that lifecycle was exercised. **No status changes and no finding is closed.**]*
  - `UA-01` (MEDIA): the freshness criterion for databases and roles is a **subset** check (it accepts a missing standard database, duplicates and an empty role list), not an exact-set check, and a unit test encodes that behaviour. *Status 2026-11-30:* `fixed-pending-validation` (not closed) — **implemented in A2 (`ba2133b`) as an exact-set check**: the databases must equal `postgres`, `template0` and `template1` with their `datistemplate` flags, and the non-`pg_` roles must be exactly the bootstrap superuser; a missing, extra or duplicated entry is refused, and the unit tests no longer encode the subset behaviour. Not exercised against a real server `[NV]`.
  - `UA-02` (MEDIA, pre-existing, `[INF]`): a failure of `initialise`/`start` sits outside the cleanup `try` of `startEmbedded`; a stale library handle and an orphan directory are possible, and A1 turns an orphan directory into a blocker for the next run. *Status 2026-11-30:* `fixed-pending-validation` (not closed) — **addressed in the code by G-1 (`ea2b8fe`)**: `initialise`, `start`, the check of the server's process, its identification and the identity check are inside the protected block, the shutdown goes through `EmbeddedLifecycle` and the library handle is cleared through its accessor. The dynamic demonstration (a real failing `initdb`/`start` on Windows, the exit hook of the library, a kept directory) is **open** `[NV]`.
  - `UA-03` (MEDIA, hypothesis): two simultaneous `verify` runs would share the same directory, port and credentials (no atomic claim). *Status 2026-11-30:* `fixed-pending-validation` (not closed) — **mitigated in the code**: the directory is claimed with one exclusive, non-recursive `mkdir` outside the protected block (`b059041` primitive, `ea2b8fe` use), and A1 refuses an existing directory and busy ports earlier. The real `mkdir` primitive is only tested one call at a time in a temporary directory (`embedded-lifecycle.test.ts`); that the claim is exclusive between concurrent runs on every platform, and the behaviour of two real simultaneous runs, are **not demonstrated** `[NV]`.
  - `UA-04` (MEDIA): the real directory and port probes' error branches have no unit test (they would open sockets). *Status 2026-11-30:* **open**: `realPortProbe` has no test; `realDirProbe` is exercised on real temporary paths (absent, directory, file, broken link) and its `unknown` branch only through a fake probe. Hypothesis `[NV]`, not a demonstrated fact: on Windows a wildcard (`0.0.0.0`) listener might not make the bind to `127.0.0.1` fail; the probe is also a bind-and-close check that does not reserve the port.
  - `UA-05` (BAJA): some static tests are fragile, some names mislead, and some negative cases are missing (duplicates, empty lists, a superuser other than `postgres`, a failing `CREATE` together with a failing `end()`). *Status 2026-11-30:* `open` (note: partially addressed). The negative cases now have unit tests (`server-identity.test.ts`: duplicates, empty lists, a login other than the superuser, a failing `CREATE` on its own, and a failing read of the roles (`IDENTITY_SQL.roles`) together with a failing `end()`), but the combination of a failing `CREATE` **and** a failing `end()` is not tested as such: the test that combines a failure with a failing `end()` makes the roles read fail, not `CREATE` (`server-identity.test.ts`), and the two `CREATE`/`end()` cases are tested separately. The fragility remains, because several tests read the text of `verify-real-postgres.ts` and are coupled to its wording.
  - `UA-06` (BAJA): `test:db:reset` probes IPv4 only and deletes; A1's refusal message deliberately recommends no recovery action (the README documents `test:db:reset` as the directory-deletion command, with the IPv4-only check above), so the refusal itself points to no route for clearing a leftover directory. *Status 2026-11-30:* **open**: the behaviour is unchanged; the README now says that a free port does not prove that nobody uses the directory, to check `postmaster.pid` and the processes whose `-D` names that path before clearing it by hand, and that `test:db:reset` does not identify a process that uses the directory (it refuses only if `127.0.0.1:<port>` is busy) and must not be used while a `verify` may be running.
  - `UA-07` (BAJA, hypothesis): the in-process client has no connection or query timeout. *Status 2026-11-30:* **open**: the identity client of A2 has none either.
  - `UA-08` (BAJA): `external` mode still deletes without a process check, and `removeDisposableDir` compares lexical paths. *Status 2026-11-30:* `open`. Note: `external` mode no longer deletes `.verify-pgdata` at start (it uses its own temporary directory; `assertTestingTarget` still reads its markers); `removeDisposableDir` still compares lexical paths, and `test:db:reset` still deletes without identifying a process that uses the directory. The removal of the temporary directory of an `external` run follows a stop whose result is not checked, so it does not show that the server stopped.
  - *Numbering:* this list has no `UA-09`; no item with that identifier is defined in the repository.
  - `UA-10` (MEDIA; the inheritance itself is `[V]` — `run()` spreads `process.env` into the `pnpm` child steps — and only its impact is hypothetical; outside this hardening, **not yet classified by the owner as blocking or not**): `run()` passes the whole `process.env` to the `pnpm` child steps. *Status 2026-11-30:* `fixed-pending-validation` (not closed) — **implemented (`bb31068`)**: `run()` builds the environment of each step with the `pg-verify-step` allow-list (operating-system and toolchain essentials plus the variables `verify` sets for that step; no `PG*` variable is passed; `NODE_OPTIONS` and `NODE_PATH` are excluded), verified with unit and static tests only; no step has been run with that environment `[NV]`, and the owner's classification of the finding is still pending.
- **Not part of any `UA-xx`:** the cleanup of a failed `external` start (`0b770b3`) is a completed unit of this hardening without a finding identifier; no identifier is assigned here.
- **Documentation (2026-11-30):** the behaviour above is now described in `tools/pg-verify/README.md` ("Modes of `verify`" and its limits), whose earlier statements (embedded `verify` deleting a pre-existing `.verify-pgdata`, identity checked after creation, nothing removing a failed external start) no longer matched the code. `environments.md` only links to the README for start, stop and recovery (its line 48; its line 16 points to `env-guard.ts`) and was not changed; its line 8 ("Rebuilt on every run") is not reconciled with the refusal of a pre-existing directory and is left to the owner's decision. This synchronization is **not committed yet**. *[Update 2026-12-01 `[V]` on Git: it was committed in `7cae976`. The later update of this entry, of the README and of `CLAUDE.md` with the two real runs was written before its own commit: see `git status` / `git log`.]*
- **Does not advance** limit 2 ("live identity verification") of `F19-RESET-GUARD`: that limit concerns the `apps/api` reset veto, not this harness.
- **Status (2026-12-01):** `open` — code committed in `develop` (through `97d423b`); unit and static validation (2026-11-30 figures above; 2026-12-01 figures `[C]`); real embedded runs **2026-11-30 `FAIL`** and **2026-12-01 `PASS`**; documentation synchronized with both. **Not closed.** The findings keep the statuses written above (`fixed-pending-validation` or `open`).
  *[Update 2026-12-01, later `[V]`: the unit validation above is now reproducible — `test` (615/615, 17 files), `typecheck` and `lint` all exit 0 on `4874f43`, output preserved outside the repository ("Reproducible local validation (2026-12-01)"). It supersedes the `[C]` figure of `97d423b` as the reference for that level and changes no finding and no status. The entry remains `open`: the owner's dispositions of `UA-01` to `UA-10`, the ten open points and the classification of `PGV-HARDEN-A` and `UA-10` as blocking or not blocking for FASE 19 are still pending.]*
  **Closing it requires** (criteria written on 2026-11-30, unchanged; their state is added in brackets): the owner's decision on the findings above [pending], the commit of the documentation synchronization [the 2026-11-30 one is `7cae976`; for the 2026-12-01 update see `git log`], and a real run authorized separately on a disposable instance (embedded mode; the external-mode cleanup needs an installed PostgreSQL `bin`) with its complete output and exit code preserved outside the repository [an authorized embedded run with preserved output and exit code exists, 2026-12-01; no external-mode run exists; whether this satisfies the criterion has not been decided by the owner].

### OBS-FASTIFY-INVALID-PAYLOAD *(2026-12-01; updated 2026-12-02 — **confirmed defect, severity LOW (C-03)**; correction committed locally in `develop` (`adfd265`, 2026-12-02; publication state not verified); integration verified after it in one run; `open`; not part of `PGV-HARDEN-A`)*

- **Observed on 2026-12-01 `[V]`** (standard error of both real runs of `PGV-HARDEN-A`, 2026-11-30 and 2026-12-01, kept outside the repository): three `FastifyError: Attempted to send payload of invalid type 'object'. Expected a string or Buffer.` in each run, with `apps/api/src/common/filters/http-exception.filter.ts:32` (`response.status(statusCode).send(body)`) in the stack, next to the injected `simulated audit outage` of the support export-audit and Kardex-PDF suites.
- **Reproduction of 2026-12-02 `[V]`** (HEAD `ca8dc09f3e288d048fdd47ae47cf75b4b52e58e9`, authorized by the owner; one run only): `pnpm --filter @saas-inventory/pg-verify verify`, embedded mode, disposable server on `127.0.0.1:55490`, restricted to the two suites `isolation-support-kardex-pdf` and `isolation-support-export-audit` (6 tests, 6 passed; `verify` exit code 0, status `COMPLETED`, 0 failures). Responses were recorded by an external recorder outside the repository (status 500 or above only; no request headers or bodies).
  - **Mechanism, confirmed:** the controller sets `Content-Type` (file) and `Content-Disposition` before returning its `Buffer`; the global `SupportReadAuditInterceptor` then rejects (fail-closed, by design); `HttpExceptionFilter` sends its JSON object under the file `Content-Type`; Fastify 4.28.1 does not serialise it and throws `FST_ERR_REP_INVALID_PAYLOAD_TYPE` (`reply.js:680`, reached through the `onSend` hook of `@fastify/cookie`). Nest's own error handler (`RoutesResolver.registerExceptionHandler`) routes that error back to the same filter, which answers a second time with the generic `INTERNAL_ERROR` envelope after Fastify has dropped the `Content-Type`.
  - **Three affected downloads observed:** `GET /api/v1/reports/kardex/export` (PDF), `GET /api/v1/customers/export` (XLSX) and `GET /api/v1/reports/product-catalog/export` (XLSX). The control `GET /api/v1/customers` (JSON) answered the same 500 without the problem.
  - **What the client received (observed):** status 500, `Content-Type: application/json; charset=utf-8`, the correct `ApiErrorShape` body (`INTERNAL_ERROR`, fixed message, `correlationId`), the `Correlation-Id` header — **and `Content-Disposition: attachment; filename="…"` still present**. No tenant data, no framework text and no cause in the body. The fail-closed behaviour held. The earlier `[INF]` that the client would receive Fastify's default error body was **refuted** by this run.
  - **Consequence:** a JSON error labelled as an attachment, plus two error-level log records per affected download (the audit failure and the `FastifyError`). Severity LOW: no data exposure and no change in who is served.
  - **Not reproduced `[INF]`:** the logo (`GET /tenant/logo`) and product-image (`GET …/images/:imageId`) routes set `Cache-Control: private, max-age=86400` before returning their `Buffer` and go through the same interceptor under a support session, so the 500 may inherit that cache policy. That case was **not** exercised (it is not in the two authorized suites) and is **not resolved**. Whether the support session reaches the other download routes (payments report, import and bulk-receipt templates) was not checked either.
- **Correction implemented 2026-12-02 (committed locally in `adfd265`; this entry was recorded by `84f2cb5`):** `http-exception.filter.ts` removes `Content-Disposition` and `Cache-Control` and sets `Content-Type: application/json; charset=utf-8` before sending; the status, the `ApiErrorShape` body and every other header (`Correlation-Id` included) are unchanged; no interceptor or controller was touched; no handling of `headersSent` or streaming was added. Tests: seven new unit cases in `http-exception.filter.spec.ts` (a reply double whose `send` applies Fastify's rule), and extended assertions (JSON content type, no `Content-Disposition`, `Correlation-Id`, exact `ApiErrorShape`) in the two integration cases `ISO-SUP-31` and `ISO-SUP-21`. Validation run: the filter spec (16 passed), `tsc --noEmit` for `src` and for `test`, and `eslint` on the four files — all exit 0. The two integration suites were then run after the correction: see "Verification after the correction" below.
- **Evidence (outside the repository, not reproducible from it):** `C:\Users\<you>\Documents\saas-inventory-evidence\fastify-invalid-payload-20261202-085423\`. SHA-256: `00-preflight.txt` `7b8990771d21f0689c6c5360835a6bebd32cb39b0013f39242316df83cbb6df7`; `10-verify-stdout.txt` `5c0cb197dd8611d30c2eefdc37f9f77797651a0cfe17b2395de2e3a75e6723ed`; `11-verify-stderr.txt` `08d80e9d4c1c590999236aaff1217e8c76d6f42904a1ff1c2dd52b1b382681fe`; `12-verify-exitcode.txt` `9a271f2a916b0b6ee6cecb2426f0b3206ef074578be55d9bc94f6f3fe3ab86aa`; `20-capture-module.cjs` `79205448a65c3433cc1333b582b417e0d29764371f60b2e78dfe49defc79cfae`; `30-summary.txt` `3c3d06d9ba2d8d7c5f9809627570a0ad4c77d1ec3a106b0bf2b7866390e3506a`; `captured-5xx-responses.jsonl` `284742f1465ff06ed1854020e848a8c342d92d6245bd62194a49770d243ead27`. The files hold no passwords or secrets; the directory was restricted to the user account.
- **Verification after the correction (2026-12-02) `[V]`** (HEAD `ca8dc09`, working tree with the five files of the correction uncommitted and nothing staged; run authorized by the owner; one run only) *[Update: the correction was committed afterwards, in `adfd265`.]*:
  - **Command and scope:** `pnpm --filter @saas-inventory/pg-verify verify`, embedded mode, `PG_VERIFY_PORT=55490`, `PG_VERIFY_TEST_FILTER` limited to `test/security/isolation-support-kardex-pdf.integration.test.ts` and `test/security/isolation-support-export-audit.integration.test.ts`. **No external instrumentation and no additional arguments** were used (unlike the reproduction above).
  - **Result:** `verify` exit code 0, status `COMPLETED`, 0 failures recorded, all checks passed. `isolation-support-export-audit`: 3/3 passed (includes `ISO-SUP-21`); `isolation-support-kardex-pdf`: 3/3 passed (includes `ISO-SUP-31`). Total **6/6 passed, 0 failed, 0 skipped**. The serial phase had no matching file and ended with exit code 0.
  - **Functional result, observed through the new assertions of the two failed-audit cases:** the error responses have a JSON `Content-Type`, carry no `Content-Disposition`, keep the `Correlation-Id` header and match the exact `ApiErrorShape` body (`statusCode` 500, `INTERNAL_ERROR`, the fixed message and the same `correlationId`).
  - **Regression:** no `FastifyError … invalid type 'object'` appeared in the standard output or the standard error of this run (0 occurrences); the reproduction before the correction showed three.
  - **Isolation:** independent embedded server on `127.0.0.1:55490`, database `saas_inventory_verify` (a name fixed by `pg-verify`, in its own cluster; unrelated to the protected server on 55450). The harness' own check that the server that answered owns the disposable data directory passed. The protected databases (`saas_inventory_dev` on 55432, `saas_inventory_verify` on 55450, the F19 server on 55460) were **not used**: nothing was listening on those ports before or after, and no connection or query was made to them. The shutdown was confirmed (the server log shows the fast shutdown request and "database system is shut down"; nothing listened on 55490 afterwards). **`.verify-pgdata` was removed automatically by the harness at that shutdown, which the owner expressly authorized for this run;** no other directory or file was deleted.
  - **Evidence (outside the repository, not reproducible from it):** `C:\Users\<you>\Documents\saas-inventory-evidence\fastify-fix-verify-20261202-090800\`. SHA-256: `00-preflight.txt` `8fe8a18c9b7320d5a13e65602852d6963bc453dff913e2964fa232b4e7400b1b`; `10-verify-stdout.txt` `2d5828a47a0ce42ed8e356c332573849b59159ffc2a6ff5007a5d0d948167f8a`; `11-verify-stderr.txt` `a6ffd5185d7024f45dbbe83f479eb5b1bb4adf28c0c45b2d079a2d9079000201`; `12-verify-exitcode.txt` `9a271f2a916b0b6ee6cecb2426f0b3206ef074578be55d9bc94f6f3fe3ab86aa` (the same value as in the reproduction because the file holds the same content, the exit code 0). The files hold no passwords or secrets; the directory was restricted to the user account.
  - **Limits of this verification:** one run only — it does not show repeatability. There is **no negative control**: the new assertions were not run against the filter without the correction, so what is shown is that the corrected code satisfies them; that they would fail without it is argued from the earlier reproduction (which showed the `Content-Disposition` in the response) and from the construction of the unit double, not demonstrated. It covers the three download routes of those two suites only.
- **Deviations of that reproduction:**
  1. **Automatic removal of `.verify-pgdata`.** The owner had asked that the temporary data directory not be deleted without separate authorization. `pg-verify` in embedded mode removes `.verify-pgdata` by design after a verified shutdown (README, "Modes of `verify`"); it did so on this disposable instance. It was not an action outside the harness, and the evidence was not affected, but it should have been warned about before the run. The directory no longer exists.
  2. **Non-conventional use of `PG_VERIFY_TEST_FILTER`.** No existing mechanism records response headers and bodies, so two vitest arguments (`--poolOptions.forks.execArgv=--require=<recorder>` and `--poolOptions.forks.execArgv=--no-warnings`) were appended to the variable, which is meant for file filters. It worked on the first attempt. It must not be repeated without separate authorization.
- **Limits:** one reproduction run (with the filter **before** the correction) and one verification run (**after** it); neither shows repeatability, and there is no negative control of the new assertions (see "Verification after the correction"). Besides the integration assertions, the behaviour after the correction is covered by unit tests with a reply double.
- **Status (2026-12-02):** `open` — defect confirmed, severity LOW; correction implemented and validated by unit tests, `tsc --noEmit`, `eslint` and one integration run of the two authorized suites (6/6, exit code 0); **committed locally in `adfd265` (publication state not verified)**. **Pending risk, not resolved:** the logo and product-image routes, which set `Cache-Control` before returning their `Buffer` and go through the same interceptor, have not been reproduced or verified, and the other download routes (payments report, import and bulk-receipt templates) were not checked for reachability from a support session.
- **Status:** `open` (`to-verify`).

### F19-RESET-GUARD *(2026-11-24; updated 2026-11-25 — Units A and B and block U1–U4 implemented; Model A, limits 1, 2 and 6 and real-execution verification pending)*

*Provenance note (2026-11-25):* the original entry does not say who ran the counts it quotes for Unit B (142/142, 29/29) and U1–U4 (161, 37, 11, 25, 19, 16); read them as `[NV]` / unattributed, and the Unit A figures as `[C]` (it says so).

*Naming note (2026-11-25):* "Unit A", "Unit B" and "U1–U4" in this entry are the reset-guard series (`08bb9e8`, `a1857f5`, `c4ead1a`/`a1714cd`/`8e6e9cb`/`55fcd23`; the documentation commit `323a29d` records the U1–U4 block in
`database/seeds/README.md` and in this register). The `tools/pg-verify` hardening is a different thing: `PGV-HARDEN-A`. Where this entry says `IMPLEMENTADO` **and** `NO VERIFICADO` in real execution, read `fixed-pending-validation`.

- **Description:** the integration suite's destructive path (`resetAndMigrate()` → `DROP SCHEMA public/drizzle CASCADE`, `DROP ROLE app_*`, direct migration,
  `ALTER ROLE … PASSWORD`) must never reach the isolated F19 server (`127.0.0.1:55460` / `saas_inventory_f19_test`, see [environments.md](../architecture/environments.md)).
- **Unit A — `IMPLEMENTADO`.** Commit `08bb9e8300a5a5c68e51857eda8b98d9fc92fff9`, subject `test(api): refuse the destructive reset against the F19 server`;
  files: `apps/api/test/database/target-guard.ts`, `global-setup.ts`, `helpers.ts`, `target-guard.spec.ts`, `target-guard-wiring.spec.ts`. No documentation was part of that commit.
  - Pure veto `assertDestructiveResetAllowed(env)` (no I/O, errors name the variable and the rule, never a value), wired as the first statement of `global-setup.ts` and, through the
    private `assertResetAllowed()`, at the start of `resetAndMigrate()` and `dropEverything()` in `helpers.ts`. The getters used by the `noreset` suites do not call it.
    *Clarification (U1, 2026-11-25):* the function and `TargetGuardError` are now defined in `apps/api/src/database/f19-reset-veto.ts` and re-exported, as the same references, by `target-guard.ts`; the
    text of Unit A above describes where it is called from, which did not change.
  - It refuses: (1) `TEST_DB_PROFILE=f19`; (2) any `TEST_*` URL, or any inherited connection URL that can be parsed, whose port is `55460` (whatever host, alias or database name); a `TEST_*`
    URL that cannot be parsed; (3) any `TEST_*` URL that authenticates as `f19_admin` (percent-encoding decoded first).
  - Port `55460` is also in the baseline profile's protected ports (`BASELINE_PROHIBITED_PORTS`), so the baseline rules refuse it too; the `f19` profile alone may name it, and only for non-destructive runs.
  - Scope covered by Unit A alone: the destructive path of the `apps/api` integration suite. The four operational commands were wired afterwards (block U1–U4 below).
- **Validation state (kept separate).** `COMUNICADO` by the owner, not executed or reproduced by Claude in the APPLY that wrote this entry (nor in the REVIEW before it): 171 tests passed across the
  two specific Vitest files (`target-guard.spec.ts`, `target-guard-wiring.spec.ts`); lint without errors or warnings; typecheck without errors. These are the owner's figures, not an independent
  verification by the agent. **No validation against the real F19 PostgreSQL server is claimed**: nothing here shows a refused reset observed against that server.
- **Known limitations — items 1, 2 and 6 remain `PENDIENTE`; items 3–5 were `PENDIENTE` when Unit A was written and are `IMPLEMENTADO` since block U1–U4 (2026-11-25; their residual limits are in that block).
  None is `ACCEPTED_RISK`; no expressly accepted risk exists.** The list below keeps the original Unit A numbering (the Unit A veto alone did not cover these paths):
  1. **Tunnels, port forwarding or redirections** that reach F19 from a port other than `55460`: the guard compares ports and user names in the environment; it cannot see through them
     (`target-guard.ts` states it). `PENDIENTE`.
  2. **Live identity verification** of the connection (asking the server what it is after connecting): not part of the guard. `PENDIENTE`.
  3. **`reset-demo`** (`database/scripts/reset-demo-tenant.ts` and its `db:reset-demo` script): was not wired to the veto. **`IMPLEMENTADO` in U3** (commit `8e6e9cbc945250ace6b19390a517b1f7cedc425e`) — see block U1–U4.
  4. **Seeds** (`db:seed`, `seed:platform-admin`): were not wired. **`IMPLEMENTADO` in U3** (`8e6e9cbc945250ace6b19390a517b1f7cedc425e`, `db:seed`) **and U4** (`55fcd237e1f87df391f38835ac3965e325c9cdbb`, `seed:platform-admin`) — see block U1–U4.
  5. **`bootstrap-dev-roles`**: was not wired. **`IMPLEMENTADO` in U2** (commit `a1714cdb114f37c295ea95f17da9da5e0104681b`) — see block U1–U4.
  6. **Drizzle operations** (`db:migrate` wrapper, `drizzle-kit`, a hand-written `migrate()`): not wired to this veto; the migration-integrity wrapper has its own, different checks
     ([migration-integrity.md](../architecture/migration-integrity.md)). `PENDIENTE`.
  Related, also `PENDIENTE` and outside this entry's scope: the protected-port lists of `tools/pg-verify/env-guard.ts`, `apps/api/test/database/target-guard.ts` and
  `apps/api/test/migration-harness/cluster.ts` are independent and not synchronised (see [qa-readonly-role.md](../security/qa-readonly-role.md) §7).
  **Unit B — `IMPLEMENTADO` (static code change; commit `a1857f5`, `test(api): complete F19 reset guard port protection`):** `55460` was added to `PROTECTED_PORTS` of
  `apps/api/test/migration-harness/cluster.ts` and to the error message of `parseExternalEndpoint` (earlier statements that `55460` is absent from that list are superseded); the
  `vitest.integration.f19.config.ts` / `.serial.config.ts` headers now state that those configurations fail closed and are not an operational way to run against F19, and the
  `target-guard.ts` header comment was corrected. Figures quoted by the original entry, **communicated and unattributed `[NV]`** (no execution or provenance attributable to anyone in the available evidence; they are not verified evidence nor a reproducible run): `target-guard.spec.ts` 142/142 and `target-guard-wiring.spec.ts` 29/29, `typecheck` and `lint` clean.
  **`NO VERIFICADO`:** the `cluster.ts` change was **not** executed with the migration harness; nothing was run against the real F19 server nor through the `f19` vitest configuration path.
  At the time of Unit B, the independence of the three port lists, limits 1–6 above and `F19-MODEL-A-D4`/`D5` remained `PENDIENTE`. Limits 3–5 were subsequently implemented by block U1–U4, as documented below;
  limits 1, 2 and 6 remain pending. This entry is **not** resolved.
- **Block U1–U4 — code `IMPLEMENTADO` (2026-11-25); covered by unit tests with doubles; `NO VERIFICADO` in real execution.** A series independent of Units A and B (the letters and the `U` numbers
  are different series). It wires the same veto into the four operational commands, as the first statement of the function that starts each command:
  - **U1** — `c4ead1a5562ea685056d00a9fa64c5ff927ac52c`, `refactor(api): extract F19 destructive reset veto`. The veto was moved verbatim to the neutral module
    `apps/api/src/database/f19-reset-veto.ts` (no imports, pure, no I/O, no `.env`, does not modify the environment it reads): `TEST_DB_PROFILE_VARIABLE`, `F19_TARGET`, `F19_TEST_URL_ROLES`,
    `INHERITED_URL_ROLES`, `F19_ADMIN_USER`, `TargetEnvironment`, `TargetGuardError` and `assertDestructiveResetAllowed(env: TargetEnvironment = process.env): void`. `test/database/target-guard.ts` imports it and
    re-exports the same references (identity tested), so `helpers.ts`, `global-setup.ts`, `setup-guard.ts` and the vitest configs keep their imports.
  - **U2** — `a1714cdb114f37c295ea95f17da9da5e0104681b`, `security(api): refuse the F19 server in bootstrap-dev-roles`. Veto as the first statement of `main()` in
    `apps/api/src/database/bootstrap-dev-roles.ts`, before any configuration lookup and before the client is created, so no `ALTER ROLE ... PASSWORD` is reachable for an environment that names F19.
  - **U3** — `8e6e9cbc945250ace6b19390a517b1f7cedc425e`, `security(database): refuse the F19 server in reset-demo and demo seed`. Veto as the first statement of `resetDemoTenant()`
    (`database/scripts/reset-demo-tenant.ts`, before the tenant is resolved, any connection or any `DELETE`) and of `seedDemoTenant()` (`database/seeds/demo-tenant.ts`, before the tenant upsert and every seed write),
    the latter shared by `db:seed` (`run.ts`) and `db:reset-demo`; `db:reset-demo` therefore runs the veto twice, by design.
  - **U4** — `55fcd237e1f87df391f38835ac3965e325c9cdbb`, `security(database): refuse the F19 server in seed:platform-admin`. Veto as the first statement of `seedPlatformAdmin()`
    (`database/seeds/platform-admin.ts`), before the configuration is read, the Argon2 hash is computed or the client is created, so neither the `INSERT` nor the password/status `UPDATE` of an existing administrator
    is reachable for an environment that names F19.
  - **What the veto actually does (scope).** It checks what the environment *declares*: it refuses port `55460` in the recognised connection variables (`TEST_*` and the inherited `DATABASE_URL`,
    `APP_*_DATABASE_URL`, `MIGRATOR_*`) and `TEST_DB_PROFILE=f19`. The `f19_admin` login rule applies to `TEST_*` variables only. It may refuse conservatively because of an inherited variable the command does not use.
    It does **not** verify which server a connection really reaches, and it is **not** a guarantee against indirect destinations.
  - **Evidence — implemented and covered by unit tests with doubles (no PostgreSQL), as reported in the APPLY sessions of each unit and not repeated in U5:** U1 `target-guard.spec.ts` 161 tests and
    `target-guard-wiring.spec.ts` 37 tests; U2 `bootstrap-dev-roles.spec.ts` 11 tests; U3 25 tests (11 for the seed, 14 for `reset-demo`); U4 19 tests; `env-contract.spec.ts` 16/16 in the validations of U2 and U3;
    `typecheck` and `lint` without errors for the packages each unit touched.
  - **Evidence — inspected statically only:** `tools/pg-verify/verify-real-postgres.ts` runs `db:bootstrap-dev-roles`, `db:seed` and `db:reset-demo` as child processes with an allow-listed environment that never carries
    `TEST_DB_PROFILE`, so those steps are expected to be unaffected; `pg-verify` does not run `seed:platform-admin`; the package scripts of the four commands invoke the sources through `tsx` (a stale built copy under `dist`, if one exists, was not inspected).
  - **`NO VERIFICADO` in real execution:** none of the four commands was run with `tsx` against these imports, against PostgreSQL, or through `pg-verify`; nothing here shows a refusal observed against the
    real F19 server.
  - **Still `PENDIENTE`:** tunnels, port forwarding and redirections that reach F19 from another port; `PG*` environment variables (not read); live identity of the server (limit 2); real `tsx` compatibility; real
    `pg-verify` compatibility; `F19-MODEL-A-D4`/`D5`; other destinations, including `55432`, which are outside this veto; and observation **O1** (`BAJA`–`MEDIA`, potential risk, not verified): `seed:platform-admin`
    prints the whole error from its `.catch`, and Drizzle query errors may include the query parameters (email, Argon2 hash) — pre-existing, not addressed by U4. `seed-test-product-images` keeps its own guard
    (development database only) and was not changed.
- **Model A decisions — `APROBADA COMO DIRECCIÓN — NO IMPLEMENTADA`.** These identifiers belong to the F19 reset-protection track and are unrelated to the ADR-0043 decisions D4/D5 of section J.
  Their approval is a direction, **not** authorization to implement them; nothing below exists in code.
  - `F19-MODEL-A-D4`: bind the approval hash to a date, in the form `sha256:AAAA-MM-DD`, with strict validation.
  - `F19-MODEL-A-D5`: read the approval variable from the environment and delete it at the start of the setup, so it is not propagated to workers.
  - The rest of Model A remains `PENDIENTE` (no other element of it has been specified in the repository; its only source so far is the owner's communication).
- **Status:** Unit A `IMPLEMENTADO` (owner-reported validation only); Unit B and block U1–U4 `IMPLEMENTADO` (evidence levels above, `NO VERIFICADO` in real execution); limits 1, 2 and 6, `PG*`, real-execution
  verification, O1 and `F19-MODEL-A-D4`/`D5` `PENDIENTE`. The entry stays **open**. Does not change the status of `PG-VERIFY-FULL-RUN` or `GAP-F19-RLS-IDOR-DEPTH`; FASE 19 is not complete.

### H3-H6-LABELS *(new, 2026-11-25 — disambiguation; no status is changed by this entry)*

Three unrelated groups share the labels "H3…H6" (the IMG group has no known definition). Wherever this register (or `roadmap.md`) writes a bare "H3–H6", read it with the series stated here.

| Series | Origin | Meaning of H3…H6 | State (as recorded in this register) |
| --- | --- | --- | --- |
| **F6-APR** | F6 audit of price approvals, 2026-11-06 (`FINDING-F6-H2-APPROVAL-LOCK-ORDER`, ADR-0040 amendment) | H3 no default hard floor · H4 best-effort audit · H5 stale self-approval wording · H6 flat `.approve` grant | **`open`; no owner decision and no fix are recorded in this register**. H1 (location scope) and H2 (lock order) are labelled `closed-with-evidence` but their evidence is `[C]` (owner’s runs, no primary output preserved): under the legend above that is not a reproducible proof. *[Update 2026-12-03: H5 corrected, `fixed-pending-validation` (`FINDING-F6-H5-SELF-APPROVAL-WORDING`); H3, H4 and H6 stay `open`.]* |
| **MIG** | migration-integrity audit, 2026-10-28 (`MIG-IDENTITY-HISTORY`, D-8A…D-8E) | e.g. H3 post-run owner/RLS invariants, H6 concurrency lock | handled in the `MIG-*` entries; **not** part of this entry nor of the F19 owner decisions |
| **IMG** | **unknown** (origen desconocido) | **SIN DEFINIR** | **`open`, `[NV]`**: IMG-H3, IMG-H4, IMG-H5 and IMG-H6 appear only as names (in `PG-VERIFY-FULL-RUN`, in the pointer inside `GAP-F19-RLS-IDOR-DEPTH` and in the historical block of `roadmap.md`); no document gives their text, their origin or their status. **IMG-H3…H6: SIN DEFINIR. Origen desconocido. No se asigna significado ni alcance.** |

IMG-H3…H6 stay open until the owner identifies their origin and scope. They are counted among the open F19 owner decisions, and they are not to be confused with the F6-APR or MIG items.

### DEFECT-INTEGRATION-STALE-TESTS *(new)*

- **Description:** in the 2026-10-26 run, 45 integration tests and 2 suites fail in 14 files; the
  messages point at outdated expectations rather than behaviour regressions:
  `inventory-stock` (11), `movements-summary` (7), `inventory-movements-date-filter` (4),
  `sales-customers` (4), `sales-exceptional-pricing` (3 + my P7, since fixed), `sales-cart-orders` (3),
  `sales-returns-approvals-history` (3), `inventory-summary` (3), `transfers-summary` (2),
  `inventory-transfers` (1), `platform-summary` (1), `sales-returns` (1), `migrations` (1 — counts 52
  tables, now 54), and `multi-tenancy-rls` (2 suites aborted: its fixtures insert into a `categories.slug`
  column that no longer exists and a now-generated `customers.display_name`).
  Representative causes seen: the `Vendedor` template now holds `inventory.view` (tests expect 403);
  `taxId` must be 10 digits for `cedula`; customer names are standardised/upper-cased; GET-by-id of an
  approval returns 404 to a Supervisor/Vendedor with no location assignment (ADR-0035 read scope).
- **Severity / risk:** P2 for FASE 19 — **the per-table cross-tenant isolation test for `categories` and
  `customers` did not run**, so that proof is currently missing (other tables in that suite passed).
- **Phase:** first step of FASE 19. **Acceptance:** each failing test is either updated to the current
  rules (with the rule it now encodes stated) or the product bug is fixed; a full run reports 0 failed.
- **Status:** `closed-with-evidence` — all 45 tests updated to the current schema/rules (intent kept, no test removed or
  weakened; one count assertion relaxed with a stated reason: `platform-summary`, parallel files register tenants), green in
  the 2026-10-26 full run. Details in commit `3e86244`.

### DEFECT-API-TEST-TYPECHECK *(new)*

- **Description:** `tsc --noEmit -p test/tsconfig.json` reports 2 errors in files this work did not
  touch: `test/inventory/bulk-receipts.integration.test.ts(65)` (`body` is not a known option of the
  inject helper) and `test/sales/sales-order-transitions.integration.test.ts(203)` (`import.meta`
  needs a newer `module` setting). `pnpm --filter … typecheck` therefore cannot pass.
- **Evidence:** *runtime*, 2026-10-26. **Severity:** P3 (CI hygiene). **Phase:** before FASE 19.
- **Acceptance:** the API `typecheck` script exits 0. **Status:** `closed-with-evidence` (commit `3e86244`; `tsc --noEmit -p test/tsconfig.json` exits 0).

### TEST-FLAKY-DEADLOCKS *(new)* — root cause found

- **Description:** earlier notes (CLAUDE.md, the 557/43 run) attributed random integration failures to "contention under
  `fileParallelism`" without proof. On 2026-10-26 the PostgreSQL log of three consecutive full runs showed the real cause:
  `deadlock detected` between ordinary test queries and statements that **replay migration SQL over the whole shared
  database** — `ALTER TABLE "audit_log" NO FORCE ROW LEVEL SECURITY` / `ALTER TABLE "orders" …` (the migration-0047 backfill test)
  and `INSERT INTO tenant_memberships … SELECT … FROM users` (the migration-0029 backfill test). The victim was an unrelated
  test each time (R15, U9, the migrations RLS check): a 500 or a flipped `relforcerowsecurity`.
- **Fix (commit `3e86244`):** those two files are renamed `*.serial.integration.test.ts`, excluded from the parallel phase
  and run afterwards, one file at a time (`vitest.integration.serial.config.ts`; `pnpm test:integration:all` runs both;
  `pg-verify` runs both). The 0047 replay is faithful again (full SQL, with its ALTERs).
- **Evidence:** run with the two phases → 662 + 23 tests passed, no `deadlock detected` in the log.
  **Limit:** one clean run, not a statistical proof of stability.
- **Status:** `closed-with-evidence`. Any new test that replays migration SQL or does DDL on shared tables must use the
  `.serial.` suffix.

### OBS-DEV-CREDENTIAL-IN-SPEC *(new, informational)*

- `docs/ui-ux/UI-UX-SPEC-001.md` contained a QA login and password for the local development tenant
  (introduced by commit `1283de8`, one occurrence in tracked files). CLAUDE.md §7.4 forbids committing
  credentials.
- **Action 2026-10-26:** the literals were replaced by the placeholders `<QA_ADMIN_EMAIL>` /
  `<QA_ADMIN_PASSWORD>`; `git grep` finds no remaining occurrence in the working tree.
- **Exposure assessment (written 2026-10-26; SUPERSEDED — see the 2026-10-29 update and the B4.11.5.5/B4.11.5.6 corrections below):** the account
  belongs to the local development database `saas_inventory_dev` (`qa-dev-tenant`, a non-routable `@dev.local` address). When this was written the
  repository had no remote; that stopped being true on 2026-10-29. The value was **not** tested by logging in.
- **Correction 2026-10-30 (D-8E.26-B4) — identity of the QA tenant.** The entry above (written 2026-10-26) named the tenant `qa-tenant`. In the
  restored copy of `saas_inventory_dev` (validated 2026-10-29, D-8E.26-B) there is **no tenant with that slug**: the active QA tenant is
  **`qa-dev-tenant`** (name "QA Dev Tenant", active; account `qa-admin@dev.local`, 1 identity, 5 users, 58 products, 60 variants, 2 warehouses, 4 locations,
  47 balances, 298 movements, 54 orders, 4 customers, 28 images). A second tenant of the same name, `qa-dev-tenant-3d3920`, is **suspended**, its
  membership is disabled and it holds no operational data — it most likely comes from a second registration of the same email by the earlier
  `dev-server.ts` (which registered the QA admin on every start; `register` reuses the identity and creates a new tenant). `muebleria-elegante`
  ("MUEBLERIA ELEGANTE", active) is a separate tenant whose identities are not shared with QA. Also inaccurate in the 2026-10-26 text: "the ephemeral local
  database" (the file-level data is persistent) and "`git grep` finds no remaining occurrence in the working tree" (`dev-server.ts` and `seed-qa-data.ts` still
  carried the literal until D-8E.24). The older mentions of `qa-tenant` / `qa-tenant-2` elsewhere (`roadmap.md` QA campaign 5A–5S, `UI-UX-SPEC-001.md`) are kept as
  history of the September campaign; they are not the tenant of the current database.
- **Update 2026-10-29 — the exposure assessment above is outdated.** The repository has since been pushed to GitHub with its whole
  history and made public by the owner, so the literal in `1283de8` and later commits is now **publicly readable**, not
  confined to this machine. It is still unknown whether that password was ever used for anything real (it was not tested).
  Treat it as exposed: rotate it if it was reused anywhere, and rotate the local QA account's password regardless. The
  history was **not** rewritten and rewriting a now-public history needs an explicit decision (it would not un-publish what
  was already fetched). Other secrets in history were not searched for in this pass.
- **Correction 2026-10-30 (D-8E.26-B4.11.5.5, local Git audit; refined in B4.11.5.6).** Findings from the local history (no value reproduced here):
  - There is a remote, `origin` (GitHub). The local reflog of `origin/develop` records six pushes on 2026-10-29 (first recorded tip `2734363`, pushed 14:47 -05, 155 commits;
    the last, `2db993f`). Earlier pushes, if any, are not visible in that reflog. Every commit named below is an ancestor of `origin/develop`.
  - **Two distinct dev-only password literals** are in the history, not one: **A** in `docs/ui-ux/UI-UX-SPEC-001.md` (added in `1283de8`, 2026-09-23; replaced by placeholders in
    `2ccdd1b`, 2026-10-26; not in HEAD) and **B** in `tools/pg-verify/dev-server.ts` and `tools/pg-verify/seed-qa-data.ts` (added in `4c1e31a`, 2026-10-01; still in those files at
    HEAD, last committed in `b6b83e7` and `57d5963`; also transcribed in the text of this register since `2ccdd1b`, which still shows it in HEAD). The local working tree contains neither,
    but that clean-up is **uncommitted** and does not alter the history.
  - **Visibility of the GitHub repository:** the 2026-10-29 update above records that the owner made it public; that statement was **not verified from the local repository**
    (no network access was used) and is kept as a documentary fact attributed to that update. **Vigency** of A and B, and whether either was reused elsewhere, are **unknown**
    (neither was tested by logging in). *(As written in B4.11.5.6: **no rotation had been performed**; it was completed on 2026-10-30 — see the Status below.)*
  - **Rotation constraint found in B4.11.5.6:** the application has **no change-password or reset-password endpoint** for an existing active identity (`UpdateUserDto` excludes the
    password by design; a credential is only set at registration or through an invitation). "Rotate through the normal application flow" therefore needs one of the options in
    [docs/security/qa-credential-rotation.md](../security/qa-credential-rotation.md); it is **not** a single action today.
  - *(As written in B4.11.5.6)* the exposure stays open until the QA account is rotated and the owner decides on the history question. The rotation was completed (Status below); the
    history question is unchanged: history is preserved by decision and no rewrite is authorised.
- Not rewritten: Git history (needs explicit authorization). Informational: `tools/pg-verify` seeds
  use fixed, documented dev-only passwords for throwaway instances (`<redacted — was a fixed dev literal; removed from the code in D-8E.24, still in Git history>` in
  `seed-qa-data.ts` / `dev-server.ts`) — not changed.
- **Status (2026-10-30, B4.11.5.14/B4.11.5.15): `closed-with-evidence` for the rotation of the QA administrator's access to `qa-dev-tenant` — NOT for the historical exposure.**
  - **Done** (procedure and detail: [qa-credential-rotation.md §8](../security/qa-credential-rotation.md)): a new administrator was created through the application (Usuarios → Nuevo, Option 1) with an
    identifier that had never been used and a new password chosen by the owner; the previous tenant user was then disabled by the new administrator; the git-ignored local `.env` now holds the new
    `QA_ADMIN_EMAIL` / `QA_ADMIN_PASSWORD`. No hash was edited, no SQL was run, no history was rewritten, and no credential value appears in the repository or in this register.
  - **Evidence (runtime, 2026-10-30):** `seed:qa --check` with the new configuration logged in and verified that the session and `GET /tenant` both report `qa-dev-tenant`, active (the tenant the
    seed was told to act on); the same run read the business totals unchanged (58 products, 298 movements, 54 orders). The login updated `last_login_at` and created a session (stated by the tool);
    it wrote no business data. **Reported by the owner, not independently verified by a tool:** the new user is active with the **Administrador** role, and the previous user is **disabled** in the
    tenant. The retired credential was deliberately never used to log in.
  - **Still true, and still open — do not read the status above as "the exposure is gone":**
    - Both historical literals remain in commits that were **already published** to `origin/develop` (the repository was made public per the owner); rotation reduces their usefulness against this
      tenant, it does not remove them from Git, forks, caches or clones. History was not rewritten and no rewrite is authorised.
    - The old identity and its password hash still exist in the database and in every backup. **Restoring an earlier backup brings the old tenant user back as active**: repeat the disabling after any restore.
    - If either historical password was **reused for anything else**, change it there. Whether that happened is unknown.
    - Preventive controls (scanner, CI job, opt-in pre-commit hook, tests, per-process environments — `docs/security/secret-scanning.md`) are implemented locally; the CI job has not run on GitHub, the
      hook is opt-in per clone, and `_dev-start-postgres-only.mjs`, `verify-real-postgres.ts` and the embedded tests started PostgreSQL with the shell environment *(as written then; B4.11.5.18 isolates them in the working tree, uncommitted — still inheriting it: the pnpm steps of `verify-real-postgres.ts`, the API integration tests, and the `taskkill` of the `dev-server.ts` shutdown; Linux/Node 20 unvalidated)*.
      *[Update 2026-11-25 `[V]` on Git: the launchers' isolation **is committed** — `913ae6a` "isolate remaining PostgreSQL launchers" (B4.11.5.18) — and `fee511a` extended it to the in-process client that creates the database; so "uncommitted" in the parenthesis above is superseded. What still inherits the shell environment is the `pnpm` child steps of `verify-real-postgres.ts` (`run()`), as the parenthesis says; see `PGV-HARDEN-A`, finding `UA-10`.]*
      *[Update 2026-11-30 `[V]` on Git: for the `pnpm` steps of `verify-real-postgres.ts` (`run()`) the two updates above describe the state of 2026-11-25. `UA-10` is implemented in `bb31068`: those steps now receive the `pg-verify-step` allow-list (operating-system and toolchain essentials plus the variables `verify` sets for the step; `NODE_OPTIONS` and `NODE_PATH` excluded) instead of the whole `process.env`. The evidence is unit and static only and no step has been run with that environment `[NV]` (`UA-10`, in `PGV-HARDEN-A`, covers only this change to `run()`). The API integration tests run by hand outside `verify` and the `taskkill` of the `dev-server.ts` shutdown are **not** covered by `UA-10`: their residual scope stays in this entry (`OBS-DEV-CREDENTIAL-IN-SPEC`), with no identifier of its own. The `postgres(...)` clients that `verify` creates in its own process also run with the process environment (whether that driver honours `PG*` variables is `[NV]`), except the embedded identity/creation client, which is created inside the PostgreSQL allow-list wrapper (`withPostgresProcessEnv`); that exception is not part of `UA-10`, which stays limited to `run()`.]*
      *[Update 2026-12-01: "no step has been run with that environment" is superseded — the `pnpm` steps ran with it in the two real runs recorded in `PGV-HARDEN-A`, "Real runs" (2026-11-30 and 2026-12-01). `UA-10` is not closed, and the residual scope described above is unchanged.]*
    - The twelve local commits that carry these corrections are **not published**. *[2026-11-25 `[NV]`: that sentence is dated 2026-10-30. `git` now shows `develop` 48 commits ahead of `origin/develop`; which of those twelve commits, if any, were published since is not established here.]*

### Unit-test baseline (verified 2026-10-26)

| Suite | Result |
| --- | --- |
| `apps/api` unit | 72 files, **790 passed**, exit 0 (was 70 / 778; +12 = UUID guard, filter, DTO) |
| `apps/web` unit | 138 files, **1010 passed**, 1 unhandled error, exit non-zero (`DEFECT-WEB-TEST-UNHANDLED`, still open **at that date** — fixed on 2026-10-29, D-8E.3: 138 files / 1010 tests, exit 0) |
| `apps/api` typecheck (src + `test/tsconfig.json`) / eslint | pass / pass (2026-10-26, after the fixes) |
| `apps/web` typecheck / eslint | pass / pass |
| Web build | not run (known Windows `EPERM` at the trace step, unchanged) |

### QA-EVIDENCE-PERSISTENCE

- **Description:** the QA 5A–5S campaign's raw evidence (snapshot and result files, QA tenant
  fixtures) is not in the repository. `scratchpad/` is git-ignored and now contains only dev logs.
  The campaign results survive in `roadmap.md` prose and in session notes.
- **Severity / risk:** P3 — results cannot be re-audited. **Phase:** FASE 19 (re-run the isolation
  probes as committed tests) and FASE 23.
- **Acceptance:** the isolation/IDOR probes exist as repeatable integration tests in the repo.
- **Status:** `open`.

### QA-VISUAL-REGRESSION

- **Description:** 5S verified frontend pages at HTTP level only; visual, responsive and interaction
  regression was never executed, and the FASE 18 reports were validated by jsdom tests only.
- **Evidence:** *notes* (5S, `5S-UI-05` in UI-UX-SPEC-001). **Phase:** FASE 23.
- **Status:** `open`.

### MIG-IDENTITY-HISTORY *(new, 2026-10-28 — S3 adopted; deliveries 2a and 2b implemented and run on disposable 16.15 clusters)*

- **Description:** `migrate.ts` runs as whatever role `MIGRATOR_DATABASE_URL` authenticates as (the compose files use the image's
  superuser), never sets a role or checks `current_user`, and relies on Drizzle, which reads only the registry row with the highest
  `created_at` and never compares the hash of an applied migration. Consequences observed on synthetic clusters: an incremental run
  by a superuser login creates objects owned by that login; a missing/reordered/altered history ends in a silent no-op "success".
  [ADR-0041](../decisions/0041-migration-identity-and-history-integrity.md) records the approved direction (privileged bootstrap +
  limited incremental login with `SET ROLE`, manifest of privileged migrations `0000`/`0019`, no `CREATEROLE` on the incremental
  login, `drizzle` kept under the bootstrap owner with reduced grants, abort without repair on an inconsistent state).
- **Evidence:** *static* — `migrate.ts`, `0000` (l.42, 78, 83, 98–108), `0019`, `drizzle-orm@0.45.2` `dialect.js` l.44–71.
  *runtime (synthetic, not in the repository)* — PostgreSQL 16.15 disposable clusters: 39 scenarios passed (identity, `RESET ROLE`,
  `0019` with the role missing/existing, 11 inconsistent-history states, `drizzle` grants, RLS contract, `lock_timeout`), plus the
  repository's own `migrate.ts` and three integration files (56 tests) on a fresh 16.15 cluster.
- **Severity / risk:** P2 (integrity of the deployment path; no cross-tenant exposure is claimed).
- **Dependencies:** owner approval of each delivery; a way to run PostgreSQL 16.15 from the repository (see `MIG-PG16-HARNESS`); a
  configuration change for development setups whose migrator login is a superuser (names and compatibility rules documented in
  [migration-integrity.md](../architecture/migration-integrity.md) §9, not implemented). The permanent `GRANT CREATE ON DATABASE` to
  `app_migrator` is approved only as an implementation proposal, applied exclusively by the bootstrap procedure; scope and risk are in
  §8 of that document, and it is applied nowhere. No production database exists.
- **Acceptance:** a fresh install and an incremental update both leave every `public` object owned by `app_migrator`; a wrong
  identity, a pending privileged migration and each inconsistent state abort before any statement that changes anything and leave
  the catalog identical; a limited session cannot escalate with `RESET ROLE`; the narrowed `drizzle` grants complete an update and
  forbid `UPDATE`/`DELETE`/`TRUNCATE` of the history; all of it reproducible from the repository on 16.15.
- **Progress (delivery 2a, 2026-10-28):** pure checks of the journal, the registry-vs-journal state (exact prefix, forged `created_at`,
  skipped/unrecorded privileged migrations), the mode and the identity facts; `history-manifest.json` and `privileged-manifest.json` (`0000`,
  `0019`); a generator/check CLI that only appends.
- **Progress (delivery 2b, D-7.2, 2026-10-28):** the wrapper is wired into `migrate.ts` (`migration-runner/`): configuration contract
  (`MIGRATOR_*` variables, `--mode`, `--provision-only`), read-only fact gathering, `SET ROLE app_migrator`, Drizzle runs only after every check,
  final verification, and the bootstrap procedure for the incremental login (`NOINHERIT`, `SET`-only membership, `CREATE ON DATABASE`, narrowed
  `drizzle` grants). The history manifest is version 2 with an explicit `classification` and `reviewedIn` per migration (existing entries:
  `retroactive-review:D-7.2:2026-10-28`, no historic approval claimed); the generator plans and validates before writing; `.gitattributes` pins
  migrations to LF; `rls-window.ts` provides the checked `NO FORCE`/`FORCE` window for new data migrations. Verified on PostgreSQL **16.15**
  disposable clusters only: the harness `test:migration-harness` (37 tests, exit 0, cluster removed) and `tools/pg-verify` on a 16.15 server built with `initdb`/`pg_ctl` (bootstrap from empty, bootstrap again, incremental as the limited login: all exit 0; then the existing integration suite, 784 + 31 serial tests, 0 failed; "All checks PASSED", exit 0). Unit suite 1021 tests / 83 files,
  `tsc` and `eslint` pass. Details and observed behaviour: [migration-integrity.md](../architecture/migration-integrity.md) §6b, §8, §10.
- **Progress (D-8A, 2026-10-28):** audit findings H1, H2, H8, H9, H10 addressed. One contract for every consumer (`MIGRATOR_BOOTSTRAP_DATABASE_URL`, shared rule in
  `@saas-inventory/config`; `.env.example` copyable as it is, checked by `env-contract.spec.ts`); the deprecated `MIGRATOR_DATABASE_URL` documented as bootstrap-only with its exact
  scope (it cannot apply ordinary migrations to an existing database); strict argument parsing before any read or connection (pnpm 9.15 delivery of `--` measured); explicit
  `--provision-only` preconditions (`PROVISION_PRECONDITION_FAILED`); an actionable `TEMPLATE`/adoption diagnostic; and a new refusal found by the harness: bootstrap mode on a
  never-provisioned existing database. H3 (post-run owner/RLS invariants), H6 (concurrency lock), the linter and CI remain open (D-8B…E). H5 stays a separate analysis.
- **Progress (D-8B, 2026-10-28) — H3:** owner and RLS invariants. A pre-commit hook runs inside Drizzle's own transaction (`current_user`, registry = journal, owners of `public` objects,
  RLS enabled ⇒ FORCEd, RLS not disabled, history not owned by `app_migrator`) and rolls the whole batch back; a post-commit audit re-checks and reports what cannot be undone. Limits, stated
  once: (1) only violations the batch introduces are blocking — pre-existing ones are warned about; (2) after a post-commit finding the violation is committed and becomes baseline, only a
  corrective migration fixes it; (3) Drizzle's pre-transaction `CREATE SCHEMA/TABLE IF NOT EXISTS drizzle` and the provisioning step are outside the guarded transaction; (4) the hook relies on
  `drizzle-orm@0.45.2` calling `client.begin` once (`INVARIANT_GUARD_NOT_INVOKED` otherwise); (5) privileges, policies and function bodies are not audited. H5 stays separate.
- **Progress (D-8C, 2026-10-28) — H6:** mutual exclusion. A session-level advisory lock (`pg_try_advisory_lock`, key `(0x53494d47, 1)`, per database) is taken after the connection and database check and held through the
  identity re-read, the history/baseline evaluation, the batch, the final checks, the post-commit audit and the provisioning transaction; configurable timeout (`MIGRATOR_LOCK_TIMEOUT_SECONDS`, default 60) with the stable
  `LOCK_NOT_ACQUIRED`. Proven on 16.15 with two independent OS processes (second waits and then sees `pending=0`; timeout; zero; provision-only; release after success and failure; SIGKILL of the holder). Limits:
  runs outside the wrapper (`drizzle-kit migrate`/`push`, hand-written `migrate()`, the test globalSetup, `psql`) do not take it; untested through a pooler; after a client crash the server keeps the lock until its
  current statement ends; waiters are not ordered.
- **Progress (D-8D.1, 2026-10-29):** the parser-unavailable path is tested (refuses before Drizzle, lock released, next run succeeds); the exceptions file is defined (schema v1), loaded by the wrapper before Drizzle and validated in two layers, shipped empty — no
  exception for the 51 historical migrations; the PL/pgSQL policy (ordinary = ERROR, privileged = WARNING, never "validated", low certainty reported apart) is documented in ADR-0041 decision 14 and pinned by tests. Still open: PL/pgSQL and dynamic SQL remain unanalysable;
  the paths that bypass the wrapper (`drizzle-kit migrate`/`push`, hand-written `migrate()`, the test globalSetup, `psql`); H5; CI (D-8E: implemented, awaiting a first real run).
- **Progress (D-8E, 2026-10-29):** an obsolete exception is no longer ignored when nothing is pending or under `--provision-only` (found by new harness tests, fixed in `run-migrations.ts`); CI added (see `MIG-PG16-HARNESS`).
- **Progress (D-8D, 2026-10-28):** the SQL/RLS linter (see `MIG-SQL-RLS-LINTER`), wired as step 6b of the wrapper. New runtime dependency: `libpg-query@16.8.1` (+ `@pgsql/types`, types only). Open decisions: the exceptions file
  format; whether a PL/pgSQL-aware tool (none exists in this ecosystem as WebAssembly) is worth adding; whether new migrations may use PL/pgSQL at all (today: only if declared privileged).
- **Status:** `open` (P2) — **implemented, not closed**. Remaining: the SQL/RLS linter (`MIG-SQL-RLS-LINTER`); the ownership audit
  (`MIG-OWNERSHIP-AUDIT`, independent); the Docker/CI path pinned to 16.15; moving `bootstrap-dev-roles`, the seeds and `reset-demo` off the legacy
  variable; the `ALTER ROLE … SET role` experiment (not run); validation against any database that really exists (none was touched).
  Developers must add `MIGRATOR_EXPECTED_DATABASE` to their environment (a clear `CONFIG_VARIABLE_MISSING` otherwise).

### MIG-SQL-RLS-LINTER *(new, D-7.2 — implemented in D-8D with documented limits)*

- **Description:** the wrapper does not understand the SQL it runs. Its text scan only finds `CREATE/ALTER/DROP ROLE`, `CREATE EXTENSION`,
  `RESET ROLE`, `SET [LOCAL|SESSION] ROLE` and `SET SESSION AUTHORIZATION`, and an explicit `ordinary` classification only records who decided.
  Observed in the harness: a migration with `GRANT ALL ON ALL TABLES IN SCHEMA public TO app_tenant` and another with `ALTER TABLE warehouses
  DISABLE ROW LEVEL SECURITY`, both classified `ordinary`, are executed by an incremental run, and RLS is left disabled.
- **After D-8B:** `DISABLE ROW LEVEL SECURITY` on a table that had RLS enabled, an unforced RLS table and a wrong owner are now refused before the commit by the owner / RLS invariants (a catalogue check of the RESULT, not of the SQL). `GRANT`/`REVOKE`, `SECURITY DEFINER`, `ALTER DEFAULT PRIVILEGES`, `CREATE DATABASE`, `COPY … PROGRAM`, dynamic SQL and the rest are still not seen; the harness still shows a `GRANT ALL … TO app_tenant` being executed.
- **D-8D (2026-10-28):** implemented — a linter over the PostgreSQL 16 grammar (`libpg-query@16.8.1`, WebAssembly, pinned), 45 rules with stable ids and severities by migration context, run by the wrapper on pending
  migrations before Drizzle and as a CLI. On the 51 existing migrations: 0 ERROR, 181 WARNING, 168 INFO, every file parses. **Not closed**: the parser has no PL/pgSQL support, so DO blocks and function bodies are reported as
  unanalysed (ERROR if ordinary, WARNING if declared privileged), dynamic SQL cannot be analysed at all, and a GRANT to a project role is only a WARNING. The exceptions file (`database/migrations/sql-lint-exceptions.json`, schema version 1) is now loaded and strictly validated by the wrapper and ships EMPTY (D-8D.1); the PL/pgSQL policy is fixed and tested. Details: [migration-integrity.md](../architecture/migration-integrity.md) §6e.
- **Owner decision (D-7.2):** this risk is accepted temporarily; the wrapper must not be presented as complete protection against privileged or
  RLS-affecting SQL.
- **Acceptance (minimum scope of the linter delivery):** it evaluates `GRANT`, `REVOKE`, `ALTER … OWNER`, `DISABLE ROW LEVEL SECURITY`, `NO FORCE ROW
  LEVEL SECURITY` (unrestored), `SECURITY DEFINER`, `ALTER DEFAULT PRIVILEGES`, `CREATE DATABASE` and `COPY … PROGRAM`, with a parser rather than a text
  scan, an explicit exception list for the twelve existing migrations with windows, and tests that fail on each of the nine; it runs in the
  history-manifest check and in `assessExecution`.
- **Status:** `open`.

### MIG-RLS-CONTRACT-NOT-ENFORCED *(new)*

- **Description:** a data migration run by an identity subject to RLS over `FORCE ROW LEVEL SECURITY` tables changes nothing and
  raises nothing, and is recorded as applied (observed; also described in `database.md`). Twelve applied migrations open a
  `NO FORCE` window (`0029`, `0035`, `0037`, `0041`–`0047`, `0049`, `0050`); none uses `row_security_active` or a raising guard.
  `0032` has no window. The contract in ADR-0041 (declared window, guards, set-based postcondition, explicit `FORCE`
  restoration and verification, `lock_timeout` with `RESET`) is documented only; no linter or test enforces it in the repository.
- **Evidence:** *static* — grep of `database/migrations/*.sql`. *runtime (synthetic, 16.15)* — contract scenarios R1–R10 and two
  controls (a naive migration is recorded with zero effect; an unrestored `FORCE` is committed).
- **Severity / risk:** P2 for future data migrations; the earlier twelve are applied and are not rewritten.
- **Acceptance:** a linter flags `NO FORCE` without a verified `FORCE`, `DISABLE ROW LEVEL SECURITY`, `row_security` changes,
  `SET SESSION AUTHORIZATION`, `SET/RESET ROLE` outside the manifest, top-level `BEGIN`/`COMMIT`, ownership changes, undeclared
  privileged statements and DML on forced tables outside a declared window, with an explicit exception list for the twelve; R1–R10
  run as integration tests.
- **Progress (D-7.2):** `migration-runner/rls-window.ts` implements the checked window (identity, initial `FORCE` state, `row_security_active`, caller's
  DML, independent postcondition, `FORCE` restored and verified, rollback on any failure) and is tested on 16.15, including the zero-effect trap. It is
  not applied to any existing migration, and no linter enforces its use.
- **Status:** `open`.

### MIG-0032-HISTORY-INCONCLUSIVE *(new)*

- **Description:** whether `0032_core_roles_manage_permission` (two `INSERT`s, no window) took effect in any particular existing
  database was never verified. A synthetic run shows that, under an identity subject to RLS, it inserts zero `role_permissions`
  rows without error; that observation does not show it happened anywhere real, and no existing database was inspected.
- **Evidence:** *runtime (synthetic)* only. No claim about any real environment is made or implied.
- **Status:** `to-verify` — would need an expressly approved, read-only inspection of the target database. Nothing is corrected.

### MIG-OWNERSHIP-AUDIT *(new)*

- **Description:** in a synthetic incremental run by a superuser login, four tables (`order_payments`,
  `platform_support_sessions`, `tenant_admin_invitations`, `tenant_logos`) ended up owned by that login instead of `app_migrator`.
  Whether any existing database has mixed owners is unknown. ADR-0041 forbids correcting ownership of an existing database before
  an expressly approved audit; any fix would be a **new** migration, never an edit of an applied one.
- **Audit scope (specification, not run):** owner of every relation, function, type and schema in `public`; the `drizzle` schema,
  its table and sequence; extension objects excluded; expected owner `app_migrator` (and the bootstrap owner for `drizzle`).
- **Independence:** a separate activity that does **not** block defining or building the new environment. It needs the owner's express
  authorisation naming a concrete database, read-only access (catalog queries only, no tenant data) and its result is a report; no
  existing database is marked as audited today, and none is connected to.
- **Status:** `to-verify`.

### MIG-EOL-HASH *(new)*

- **Description:** the repository has no `.gitattributes` and a Windows clone with `core.autocrlf=true` (set on the development
  machine) checks migrations out with CRLF line endings. That changes the raw SHA-256 Drizzle registers for each migration, and feeds
  Drizzle different text (for example newlines inside dollar-quoted function bodies). The migration-integrity manifests hold
  CRLF-normalised hashes and the registry is compared against raw/LF/CRLF variants, so the *checks* do not depend on the checkout; the
  text Drizzle executes still can.
- **Evidence:** *static* — no `.gitattributes`; `git ls-files --eol` shows the index and the working copy as LF on this machine;
  `git config core.autocrlf` is `true`.
- **Decision and change (D-7.2):** `database/migrations/** text eol=lf` added to a new `.gitattributes` (owner decision). It rewrites no history
  and changed no existing file here (100 tracked files already `i/lf w/lf`).
- **Severity / risk:** P3.
- **Status:** `resolved-pending-verification` — not yet checked on a Linux checkout or a fresh Windows clone with `core.autocrlf=true`; the
  canonical hash and the raw/LF/CRLF candidate set stay, because files can still travel outside git.

### MIG-PG16-HARNESS *(new — decision pending)*

- **Description:** the repository's real-PostgreSQL harness (`tools/pg-verify`) starts `embedded-postgres` **18.4.0-beta.17** on a
  fixed default port, while the compose files pin `postgres:16-alpine`. ADR-0041 takes 16.15 as the reference; the repository has no
  supported way to run its integration suite on 16.15. The 16.15 binaries used so far came from the EDB zip; their executables are
  not Authenticode-signed (they are byte-identical to those installed by the signed, hash-matched EDB installer).
- **Recommendation approved for design (2026-10-28):** two disposable paths kept **apart** from `tools/pg-verify` until parity is shown —
  local `initdb`/`pg_ctl` from a configurable 16.15 `bin` directory, and a Docker image pinned to 16.15 for CI (the compose files use
  the floating `postgres:16-alpine`). `embedded-postgres` is not a 16.15 source: the npm registry lists only betas for 16.x (newest
  seen `16.14.0-beta.17`). Docker is not installed on the development machine. Nothing is built yet.
- **Progress (D-7.2):** the local path exists: `apps/api/test/migration-harness/` (`MIGRATION_HARNESS_PG_BIN`) and `tools/pg-verify`
  (`PG_VERIFY_PG_BIN` + `PG_VERIFY_PORT`) build a disposable cluster with `initdb`/`pg_ctl` in a new temp directory (found and fixed: `pg_ctl start`
  with piped stdio never returns on Windows). The Docker image pinned to 16.15 for CI is **not** built.
- **Progress (D-8E, 2026-10-29):** `.github/workflows/ci.yml` has two new jobs (`migration-harness`, `pg-verify`), each with its own container `postgres:16.15@sha256:1beaa308...c61c` on 127.0.0.1, a per-run masked password and a mandatory `server_version_num = 160015` check; the harness and pg-verify attach to it by URL (`MIGRATION_HARNESS_SERVER_URL`, `PG_VERIFY_SERVER_URL`) after proving it fresh and loopback. Validated locally against a disposable 16.15 server (harness 141/141, pg-verify 59 checks and 815 integration tests). **Not observed:** a real GitHub Actions run, Docker, Node 20. See migration-integrity.md 10b.
- **Progress (2026-10-29, run finished 2026-10-30 00:06 UTC):** first completely green run on GitHub Actions — run `40975871156`, commit `9a53cc5`, push to `develop`: `ci` PASS (lint, typecheck, `Test` and, for the first time in CI, `Build`), `migration-harness` PASS, `pg-verify` PASS. This validates the container steps, the `server_version_num = 160015` check, the harness and `pg-verify` on a real Linux runner with Node 20. It is a **single** run (job/step statuses only; the logs were not readable, HTTP 403). The earlier runs of `2734363`, `1eec094` and `5d3ca26` failed or were cancelled for the reasons in `CI-TYPES-NODE`, `CI-WEB-INTERMITTENT-TESTS` and `MIG-CI-PGVERIFY-HANG`. See migration-integrity.md 10b.
- **Status:** `open` — implemented, locally validated and observed **once** fully green on a real runner; stability over several runs is not established. `tools/pg-verify` still defaults to the embedded 18.x beta when neither `PG_VERIFY_PG_BIN` nor `PG_VERIFY_SERVER_URL` is set.
- **Note 2026-12-03 (the status above is not changed):** a later run, `47258675141` on `cdc365d`, was also fully green, after three failed ones: see `PUBLICATIONS-CI-20261203`. Two green runs on different trees do not establish stability.

### CI-TYPES-NODE *(new — fixed, 2026-10-29)*

- **Description:** `tsc` in `apps/api` failed on the first CI runs with TS2345 in `common/export/tabular-export.service.ts`, `reports/kardex/kardex-export.service.ts` and `reports/payments/payments-export.service.ts` (`doc.on('data'|'end'|'error', …)` "not assignable to parameter of type `'limit'`"). The failure pre-dates D-8E (the run of `2734363` failed at `Typecheck`).
- **Evidence:** *reproduced locally* in a clean clone by pointing the hoisted `.pnpm/node_modules/@types/node` at 20.17.6 (9 errors, identical message; 22.20.1 and 26.2.0 give 0). `apps/api` declared no `@types/node`; `@fastify/busboy` declares the only `'limit'` overload on `stream.Readable`. **Not observed:** the hoisting that the original runner really used (the logs were not readable), so that part is an inference.
- **Fix:** D-8E.11, commit `5d3ca26` — `@types/node@^22.10.0` declared in `apps/api` (lockfile 22.20.1, the clone typechecks even with the 20.17.6 link). Confirmed green in run `40975871156` (one run).
- **Status:** `closed` for the observed failure; watch the typecheck in later runs.

### CI-WEB-INTERMITTENT-TESTS *(new — fixed, stability not demonstrated)*

- **Description:** the `ci` job's `Test` step failed with a different `apps/web` test in two consecutive runs: `product-cart-modal.test.tsx › increments/decrements quantity via PATCH` (run of `5d3ca26`) and `kardex-explorer.test.tsx › clicking a row in "Ver todos" jumps…` (run of `8d55547`).
- **Evidence:** cause **from code analysis, not reproduced** (13 sequential and 16 parallel local runs of the two files, all passing, before the fix). Kardex: the heading "Todos los movimientos" renders at once while the rows arrive after two awaited calls, but the test read the row synchronously. Cart: the quantity buttons are `disabled` while a PATCH is in flight (`busy`), but the test clicked again as soon as the PATCH had been *called*.
- **Fix:** D-8E.15, commit `9a53cc5` — `findByText` / `waitFor(…toBeEnabled())`; tests only, no production code. Local: full `apps/web` suite 138 files / 1010 tests green. CI: green in run `40975871156`.
- **Status:** `open` (monitoring) — **one** green run does not show the flakiness is gone. Other tests with the same "wait for the heading, read the content synchronously" pattern were not searched for.
  *[Update 2026-12-07: still `open` (monitoring), unchanged. Four later production fixes for superseded asynchronous responses are recorded in `WEB-STALE-RESPONSES-20261207`. The Kardex flake could be related to the Kardex change of `b0c17f9` `[INF]`; the cause of the cart flake remains unexplained `[INF]`. Both are inferences from code analysis, not reproduced or verified causes, and none of this concludes this monitoring.]*

### WEB-STALE-RESPONSES-20261207 *(new, 2026-12-07, informational — four production fixes in `apps/web` and their follow-ups; it closes nothing and changes no status)*

- **What.** Four commits in `develop` make a screen ignore asynchronous responses that a later selection has superseded, so the result of an earlier selection (another almacén, product, variant or category) cannot overwrite the current view. `[V]` only that the commit messages and diffs read show an implementation designed to discard superseded responses; reading a diff is not proof of behaviour at run time (see the evidence by commit below):

  | Area | Commit | Change |
  |---|---|---|
  | New-QR form | `25fc160` | numbered list requests; success, error and loading end of superseded ones ignored; the printed price is captured at submit |
  | Add / Adjust stock forms | `99c9110` | numbered product changes; superseded variant responses ignored; the previous load error is cleared on product change |
  | Kardex explorer | `b0c17f9` | one counter per kind of request (picker, variants, almacenes, kardex); dropping the selection invalidates what was in flight |
  | Transfer form ("F-6c") | `ff28972` | per-line sequence of the stock lookup; the stock of the previous origin is forgotten in the same render the origin changes or is cleared; picking a variant or removing a line invalidates the lookup in flight |

  `1613f07` is **not** a fifth production fix: it only makes a QR test wait for the variant auto-selection (test only). The "F-6c" label comes from the owner's instruction `[C]`; it is kept as the identifier of the transfer-form work and nothing is renamed. The prefix "F-6" already had an earlier use in this register, for `INC-B54-02` (observer effect of the hooks, status `to-verify` as recorded there); the two are unrelated. No F-6a/b/d label of this series is defined in this register, and none of them is closed or reopened here.
- **Evidence by commit — not interchangeable.**
  - `25fc160`, `99c9110`, `b0c17f9`: their messages state five, ten and seven tests (the ten of `99c9110` are 5 + 5, one group in each of the two files of the add-stock and adjustment forms) that settle the requests by hand, and for the first two that all failed against the previous component `[C]` (the author's statement in the message; the run output was not preserved and was not re-run for this entry). Full-suite, lint and typecheck results of these three commits are **not recorded here** `[NV]`; their CI results are in the CI evidence bullet below (overall result only for `99c9110` and `25fc160`).
  - `ff28972` (F-6c) — **`[NV]` as reproducible evidence**: the figures below were observed in the working session that produced the commit and their output was **not preserved**; settling them needs a re-run with the output saved (not done here): APPLY — before the fix the 14 existing tests passed and, of the 6 new ones, exactly 2 failed (a slower answer of a previous origin; a late answer overwriting a variant picked at the new origin) and 4 passed; after it 20/20 passed in `transfer-form.test.tsx`; `apps/web` full suite 138 files / 1,040 tests, lint and typecheck without errors; `git diff --check` clean. The checks were run during APPLY and inherited by COMMIT, which ran none. REVIEW (read-only, four specialists, no execution): `PASS CON RESERVAS` — the outcome of that code review `[NV]` as a stored artefact (the review output was not preserved). The total of 1,040 tests is `[NV]` and is **not reconciled** with the 1,010 of `CI-WEB-INTERMITTENT-TESTS`: other `apps/web` commits lie between the two, and no breakdown was made.
  - **CI evidence (read 2026-12-07, after the owner's push).** Source: a read-only query to the public GitHub API (workflow runs of `develop` and, for the first two, their jobs) `[V]` as to what the API returned at that moment. The logs and the individual steps of the `ci` job were **not** inspected, so this does not directly verify lint, typecheck or any particular suite. The runs cover the committed tree of each commit; the run of `c8a5bde` does not cover later edits to this file.

    | Commit | Run | Evidence |
    |---|---|---|
    | `c8a5bde` (this register) | `47940810907` | `success`; six jobs, all `success`: `ci`, `pg-verify`, `secret-scan`, `privacy-guard`, `migration-harness`, `qa-readonly-isolation` |
    | `b0c17f9` | `47858657251` | `success`; the same six jobs, all `success` |
    | `99c9110` | `47535633472` | overall result `success` only; jobs not inspected |
    | `25fc160` | `47469833218` | overall result `success` only; jobs not inspected |
    | `1613f07` | `47437155113` | overall result `success` only; jobs not inspected |

    - `ff28972` has **no run of its own identified**. It is covered only **indirectly**: it is part of the tree validated by `47940810907`, triggered by the push that ended at `c8a5bde`. That is coverage of the tree, not an individual run of `ff28972`.
    - Antecedent, not investigated: run `47412125910` of `ee3f528` (a docs commit, 2026-12-04) ended in `failure`. No cause is attributed.
    - A green run does **not** show the absence of browser races and does **not** resolve WSR-H1 (A→B→A); the tests that detect the stale-response defect are the ones described above, not an end-to-end check.
    - A green run does not conclude the monitoring of `CI-WEB-INTERMITTENT-TESTS` (intermittent by nature; it stays `open`), and it closes none of F-6a/b/c/d.
- **Scope of `ff28972`.** Only `transfer-form.tsx` and its test. No API, permission, DTO or backend validation changed `[V]`. The displayed stock stays a UX mirror: `TransfersService.create` asserts the caller's access to the source location and re-checks stock (409) on its own `[V]` by reading, not executed here.
- **Limits.** These fixes do not eliminate every possible race in `apps/web`; only the screens named above were changed, and a search for other screens with the same pattern was not made (`product-cart-modal.tsx` has two `.finally(() => setX(false))` without a sequence guard; whether a race exists there was not analysed `[NV]`).
- **Follow-ups, all open (none resolved by this entry):**
  - **WSR-H1** (the REVIEW's "H-1"; prefixed because ADR-0043 uses H-1…H-6 for unrelated design decisions) — `transfer-form.tsx` `onSourceLocationChange` compares with the `sourceLocationId` of the render closure; A→B→A inside one batch would leave a line on "Consultando…". By code reading `[INF]`; not reproduced with real `<select>` events, where each change is its own batch; no specific test.
  - **WSR-H2** (REVIEW "H-2") — `canSubmit` does not wait for the stock lookup and `validate()` skips the cap while the stock is unknown (loading or failed); the backend re-validates. Behaviour/UX follow-up, inherited, enlarged slightly by `ff28972`.
  - **WSR-H6** (REVIEW "H-6"; scope limited to these endpoints) — `GET /inventory/balances` and `GET /inventory/products-in-stock[/variants]` require `inventory.view` and neither `balances.controller.ts` nor `products-in-stock.controller.ts` calls `assertAccess` nor `resolveReadScope` `[V]` by search of those two files. No claim is made about where else `assertAccess` appears (a partial list is not given as exhaustive). A user with a restricted location scope can therefore read stock of other locations of the same tenant through these endpoints (intra-tenant; tenant isolation is a separate control, not examined here). Other modules (reports of sales, payments, returns and approvals; sales orders, returns and price approvals) already narrow reads with `LocationAuthorizationService.resolveReadScope`, documented as the read side of ADR-0024/0035 and never tenant-wide for a restricted caller `[V]`; ADR-0035 supersedes the default-semantics paragraph of ADR-0024. The comment of `products-in-stock.controller.ts` says "Reads are tenant-wide, not location-scoped by ADR-0024"; ADR-0024 has no explicit clause on reads `[V]` by reading, and the comment of `balances.controller.ts` was read `[V]`: it says the reads are "within the caller's own tenant only" with `tenantId` from `CurrentTenant`, and says nothing about location scope, so it is not evidence of location-level authorization. Whether it was ever scoped before was not checked `[NV]`. **Not introduced by these commits; it needs an independent decision, and tenant-wide read access is not assumed approved.** *[Update 2026-12-08: the owner approved a policy for this finding, recorded in ADR-0044 `[C]`; implementation pending — see `WSR-H6-LOCATION-SCOPE` (section A). The sentence above, that tenant-wide read access "is not assumed approved", is kept as written: it recorded the state before that decision. Nothing was implemented and `WSR-H6` stays `open`.]* *[Pointer 2026-12-09: `GET /inventory/balances` was later addressed by I3 (`5657332`, unit evidence only); the other surfaces remain pending — see `WSR-H6-LOCATION-SCOPE`.]*
  - Test-quality notes of the REVIEW of `ff28972`: three of its six tests (the origin it was picked at, the drop with "Consultando…", the empty `0`) also pass against the previous code and are behaviour controls, not race detectors; the in-session run counted four passing without the fix `[NV]` (same unpreserved session figures as the `ff28972` bullet above), the fourth being "clearing the origin forgets its stock", whose value as a detector is uncertain; the two tail-end waits of 20 ms do not assert that the stale promise settled; uncovered: stale error answer, `removeLine` with a lookup in flight, unmount, same-variant A→B→A out of order.
- **Documentary review of this entry (2026-12-07, read-only):** `PASS CON RESERVAS` `[NV]` as a stored artefact; its seven findings (R-1…R-7) are corrected in this text. It is a review of the wording, not evidence about the code.
- **Related:** `CI-WEB-INTERMITTENT-TESTS` (stays `open`, monitoring not concluded).

### PUBLICATIONS-CI-20261203 *(new, 2026-12-03, informational — publications of `develop` and their CI runs; it opens, closes and changes no status)*

Dates are local (-05:00) unless they end in `Z`. This is the single record of these publications and runs; other entries link here.

- **Publications.** Four pushes of `develop` to `origin`, made by the owner `[C]` (the work sessions pushed nothing). The reflog of `origin/develop` records each as "update by push" `[V]`: `913ae6a` → `8a0f191` (19:03:18), → `58f32e8` (19:31:34), → `db76444` (21:09:27), → `cdc365d` (22:22:19). *[A fifth publication followed: see below.]*
  After each of them a `git ls-remote origin`, run under the owner's authorization, showed `refs/heads/develop` at the pushed commit `[V]`. Two earlier checks of `8a0f191` (23:59:45Z and 00:00:53Z) still showed `913ae6a`, before the time of the push in the reflog.
- **Hook on the real remote `[C]`:** the push outputs of `8a0f191` and `58f32e8`, pasted by the owner and preserved, show "privacy-guard: no protected content found; the push may continue". No output of the other two pushes is preserved.
- **Checks before the first push `[V]`** (HEAD `8a0f1914f85bd889c4bd8b4376bf238295e3d683`): `git ls-remote origin` advertised only `913ae6a`; 97 commits and no merge in `913ae6a..8a0f191`; `privacy-guard` audit of that range: `CLEAN` (917 objects, 19,933,742 bytes); secret scan in `range` mode: 365 files, 0 confirmed, 4 suspect (literals in test files, presumably synthetic `[INF]`), 1 allowed.
  A new bundle of every ref with a restoration rehearsal, 30 checks OK and 0 FAIL; the bundle, `D:\saas-inventory-backups\refs-8a0f191-20261203T235807Z\saas-inventory-allrefs.bundle` (4,909,715 bytes), SHA-256 `aaa2b992b9935795e0d3401380c60e22cbfe5b0883725c03143c7cf7194eca1e`, holds the original history and is not to be uploaded.
- **Old history after the first push `[V]`:** of the objects reachable only from the old refs (343) none is reachable from `8a0f191`, and none of the 89 commits of the old history alone is its ancestor. The figure in `14-check.txt` of that folder (465) came from a wrong method and is corrected in `15-containment-correction.txt`. This says nothing about objects kept on the server without a ref, forks, clones or caches.
- **CI runs** (workflow `CI`, push to `develop`, attempt 1; read through the public API; job logs and artifacts, where read, were downloaded by the owner and treated as untrusted data):

  | Commit | Run | Result | Jobs that failed |
  |---|---|---|---|
  | `8a0f191` | `47232912883` | failure | `ci` (step `Test`) and `migration-harness` (step "API unit tests"): the annotations name `route-authorization-static.spec.ts`; `pg-verify` (step 8; **its log was not read**; that it is the hang below is `[INF]`, from its duration) |
  | `58f32e8` | `47236944946` | failure | only `pg-verify`: `db:seed` printed its last line and was killed at the 15-minute step limit |
  | `db76444` | `47249384418` | failure | only `pg-verify`: the same, now with the `[debug]` lines (see `MIG-CI-PGVERIFY-HANG`) |
  | `cdc365d` | `47258675141` | **success** | none: `ci`, `migration-harness`, `pg-verify`, `privacy-guard`, `secret-scan` and `qa-readonly-isolation` all `success` `[V]` (diagnostics steps skipped, no artifacts; annotations: only the Node 20 deprecation warning) |
  | `53e9ac7` | `47262440601` | **success** | none: the same six jobs, all `success` `[V]` (diagnostics steps skipped, no artifacts; annotations: only the Node 20 deprecation warning). **Job logs not read** |

  `privacy-guard`, `secret-scan` and `qa-readonly-isolation` were `success` in all four. The route-specification failure of `8a0f191` was corrected in `5745ab5` (published with `58f32e8`, whose `ci` and `migration-harness` jobs were `success`): see [f17-gaps.md](../architecture/frontend/f17-gaps.md).
- **Fifth publication and its run (added 2026-12-03).** The owner pushed `cdc365d` → `53e9ac72ed80007d2ee7fac9243e1ffd45b7214f` `[C]`; the reflog of `origin/develop` records "update by push" at 22:52:56 `[V]`. Two `git ls-remote origin` checks before it (03:49:49Z and 03:52:30Z) still showed `cdc365d`; the one at 03:57:42Z showed `53e9ac7` `[V]`.
  Run `47262440601` (created 03:52:58Z, updated 03:57:24Z, attempt 1): `success`; `pg-verify` job 174 s, its main step 138 s. `git diff --name-only cdc365d 53e9ac7` lists only five `.md` files, so it is a second run over the same code. Its job logs were not downloaded: test totals and `[debug]` lines of this run are `[NV]`.
  Evidence (SHA-256 of each `SHA256SUMS.txt`): `ci-53e9ac7-20261204T034948Z\`: `da05c4b65c0ee74f3b1729aa8f5ac034cd2ad2844e1ad512281a457d7b7cdb42`; `ci-53e9ac7-20261204T035229Z\`: `91aa603b5bf3b680386c00b3b69f290113f734ffcd7e7dc20179d5b4365e7a53` (both: not yet published); `ci-53e9ac7-20261204T035741Z\`: `192ca49f26c605bff8319f05cdf842cebea50bcb67e7f09f60cf789e5b6c476d`.
- **Evidence**, under `%USERPROFILE%\Documents\saas-inventory-evidence\`, SHA-256 of each `SHA256SUMS.txt` (manifests re-read on 2026-12-03 with no mismatch):
  - `bundle-8a0f191-20261203T235807Z\`: `ddd486ef1528caf35e6ffed9d94cc8051327cfd224ac49182b459b57ee230584`; `prepush-checks-8a0f191-20261203T235807Z\`: `53dbb149e49921a9dc6cd82caad22c57d2fcfb8af46a1e465087ff995f85e0fe`;
  - `post-push-8a0f191-20261203T235945Z\`: `271c23e5e6e1a74ca08a5a9dda6a29739b8fdd02367d6577c23c1e64bff69c41`; `post-push-8a0f191-20261204T000053Z\`: `4c9b00d5dc0a527cd0894e670021f732ae2f6050c8d596685d2c5715e6eb8045`;
  - `ci-8a0f191-20261204T000412Z\`: `d8822e0d93f8fc32d0d336c4c18fffc724cd78035a80a48bb2a8857265bb78f1`; `ci-58f32e8-20261204T003208Z\`: `1bb6b1fe57c84f167142445f24eaa423831c41aeffcaf727658eacba97feedfc`;
  - `ci-db76444-20261204T024925Z\`: `e0fd41637a7f599d644a19777fd2b1b09e97a02933a608746ca4bd6c6e5c4525`; `ci-cdc365d-20261204T032928Z\`: `b72363c9a1e0d43c0ec05e5f93c310405734f09bb974a932fb94a434ad94fe19`.
  Not to be shared: the `05-push-output-pasted-by-owner.txt` of `ci-8a0f191-…` and of `ci-58f32e8-…` match a protected pattern (index #1); the bundle holds protected strings.
- **Limits `[V]`/`[NV]`:** one run per commit; `ls-remote` results are snapshots; the evidence is on the internal disk only, with no second copy recorded. These runs do not change the status of `CI-TYPES-NODE`, `CI-WEB-INTERMITTENT-TESTS`, `MIG-PG16-HARNESS`, `PG-VERIFY-FULL-RUN`, `PRIVACY-GUARD` or FASE 19.

### MIG-CI-PGVERIFY-HANG *(closed 2026-12-03 by owner decision — limits below)*

- **Description:** the `pg-verify` job stalled in step 10 (`db:reset-demo`), after the script printed `Demo tenant reset complete`, so `[PASS] "db:reset-demo" exited 0` never appeared. It happened in the runs of `1eec094` and `5d3ca26` (both ended `cancelled`, after about 46 minutes and 1 h 18 min). The runs of `8d55547` and `9a53cc5` finished (about 16 minutes each).
- **Evidence:** job/step statuses and a log excerpt pasted by the owner; the job logs themselves were not readable (HTTP 403). In local runs on Windows/Node 24 the same step always returned. **Cause not determined**: it could be a client or handle that does not close on Linux/Node 20, an intermittent condition, or something in PostgreSQL; none was shown.
- **Done (commit `8d55547`):** a time budget per `pg-verify` step (`PG_VERIFY_STEP_TIMEOUT_MINUTES`, default 15; `PG_VERIFY_INTEGRATION_TIMEOUT_MINUTES`, default 60) — a timeout is a FAIL that aborts the run; the diagnostic steps also run on `cancelled()`; temporary `[debug]` lines in `database/scripts/reset-demo-tenant.ts` activated by `RESET_DEMO_DEBUG_ACTIVE_RESOURCES=1` (`closing`, `returned`, and `process.getActiveResourcesInfo()` if the process is still alive 15 s later).
- **Open:** the `[debug]` output of the green runs was **not checked** (no log access), so it is unknown whether `closing` and `returned` appeared. **Do not remove the instrumentation yet** and do not declare the hang resolved: two stalls and two completions do not establish a cause or a fix.
- **Follow-up needed:** more runs of `pg-verify`, and the `[debug]` lines from the step log (readable in the browser), before deciding whether to remove the instrumentation or fix a real defect.
- **Status:** `open`. *[2026-10-29; superseded by the closure of 2026-12-03 below]*
- **Update 2026-12-03 — cause, correction and evidence.** It supersedes, as a description of the present, "root cause unknown" in the former title of this entry and the "Open" and "Follow-up needed" lines above, which are kept as history. Runs and publications: `PUBLICATIONS-CI-20261203`.
  - **Recurrence `[V]`:** in the runs of `58f32e8` and `db76444` the stall was in **`db:seed`**: "Demo tenant ready" was printed and the process was killed at the 15-minute step limit; the later steps did not run. `db76444` added to `database/seeds/run.ts` the same diagnostic that `reset-demo-tenant.ts` had (`SEED_DEBUG_ACTIVE_RESOURCES`, passed by `tools/pg-verify`). Its log (Node 20.20.2) shows `closing` and `returned` about 55 µs apart and, 15 s later, the process still alive with a `TCPSocketWrap` among its active resources.
  - **Cause:** the seed script (ESM, package `database`) imported `closePostgresClient` from `apps/api/src/database/client.ts` itself, while the pool is opened by `tenant-context.ts` (CommonJS), which requires the same file. **With Node 20.20.2 and `tsx` these are two distinct instances of the module**, so the script closed one that had no client and the pool stayed open; with Node 24.19.0 they are the same instance, which is why local runs returned. `[V]` by a probe outside the repository (official Node 20.20.2, checksum compared; two runs per version; fictitious loopback URL; 0 connection attempts) on **Windows**; that this is what happened on the Linux runner is `[INF]`, consistent with the log and with the result of the correction.
  - **`db:reset-demo`:** it imported the close the same way, so the same cause for the stalls of `1eec094` and `5d3ca26` is `[INF]`; their trees were not probed.
  - **Correction `[V]`:** commit `cdc365d4381c80d1bb977d90ae7af35cf7306366`: `closeTenantClient()` in `tenant-context.ts`, used by `database/seeds/run.ts` and `database/scripts/reset-demo-tenant.ts`; unit tests (`tenant-context.spec.ts`, `database/seeds/run.test.ts`), including a source rule that no non-test script of `database/seeds` or `database/scripts` imports `client.ts` directly. No timeout was changed.
  - **Local checks before the commit `[V]`** (uncommitted tree on `db76444`, no database): package `database` 60/60 tests; `apps/api` unit 1672/1672 (106 files); lint and typecheck of both, exit code 0. Probe with the import order of each script: `closeTenantClient()` closes the client that `tenant-context.ts` uses with Node 20.20.2 and 24.19.0; the control with the former order does not close it with Node 20.20.2; 0 connection attempts.
  - **CI on `cdc365d` `[V]`** (run `47258675141`, `pg-verify` `success`, 164 s, PostgreSQL 16.15, Node 20): in `db:seed` and `db:reset-demo` the `closing` and `closeTenantClient() returned` lines are about 3 ms apart, no "still alive" line appears and both exit 0; `test:integration` 74/74 files, 1476/1476 tests; `test:integration:serial` 3/3 files, 31/31 tests; status `COMPLETED`, 0 failures recorded. That CI profile does not include the F19-only suites.
  - **Evidence**, under `%USERPROFILE%\Documents\saas-inventory-evidence\` (SHA-256 of each `SHA256SUMS.txt`): `pg-verify-artifact-58f32e8\analysis-20261204T015405Z\`: `3c27f383acfc311defd2d08c43baa7d5bcc970ad39b3f49f54b747e87fe9b90b`; `module-identity-db76444-20261204T025350Z\`: `3583ca3f993e92c353462ede0b9503e715ebefb8a65b2b06dc34e0253d405953`; `tenant-close-fix-20261204T025906Z\`: `a9118e45acfce3be79e7197821938618952cf7a898e49281f811555e8568f7ec`; the CI folders and their hashes are in `PUBLICATIONS-CI-20261203`.
    Downloaded inputs: `logs_127749018885.zip` `df2d70fdc8aec434c91991a3c2994a02d78628c8a82762d73efdcebd5b8917ea`; `pg-verify-diagnostics.zip` `9d36a2ad895d25581d14985ad4ace9ab97df5d4fd8eebd8a60ff5e2b683f18bb`; `logs_127781507460.zip` `bb5e39fb0a56b961ccb45ca048a3275fd3d4903abf44956c3b5a02a4b7076a11`; `logs_127805243655.zip` `eabaa6b0dc8c8c70f87e0b56d5491e05cc284372ae7a7ea0e2a7b8107a8f24db`.
    Some files of the module-identity folder (index #2) and of the fix folder (index #1) match a protected pattern: those folders are not to be shared.
  - **Not established `[NV]`:** why the runs of `8d55547` and `9a53cc5` finished on Node 20; which change, if any, made the stall appear again; repeatability (one green run after the correction); other load paths that could duplicate that module outside the two source folders the rule covers.
  - **Open (owner):** whether and when to close this entry, and whether to keep or remove the `[debug]` instrumentation, which is still in both scripts. *[Decided: see the closure below.]*
  - **Status:** unchanged — `open`. *[At the time of this update; superseded by the closure below]*
- **Closure — owner decision, 2026-12-03.** The owner decided to close this entry, with its limits written down and the `[debug]` output **kept** `[C]`. It rests on: the cause reproduced by the probe, the correction `cdc365d`, and two green runs after it, `47258675141` (`cdc365d`, log read) and `47262440601` (`53e9ac7`, log not read) `[V]`: `PUBLICATIONS-CI-20261203`.
  - **Limits that the closure does not remove:**
    1. The duplication of the module was shown on **Windows** with Node 20.20.2; that it is what happened on the Linux runner is `[INF]`.
    2. That the October stalls of `db:reset-demo` (`1eec094`, `5d3ca26`) had the same cause is `[INF]`; their trees were not probed.
    3. Why `8d55547` and `9a53cc5` finished on Node 20, and which change made the stall appear again, are `[NV]`.
    4. The two green runs are over the same code (between them only `.md` files changed) and only the log of the first was read: they are not a proof of long-term stability.
    5. The source rule covers the non-test scripts of `database/seeds` and `database/scripts` only; another path that loads `client.ts` from ESM is not covered. A change of the Node or `tsx` version changes the loading behaviour involved and has not been tried.
    6. The CI profile does not include the F19-only suites.
  - **Kept by decision:** the `[debug]` output of `database/seeds/run.ts` and `database/scripts/reset-demo-tenant.ts`, with the variables that `tools/pg-verify` passes, and the step time limits.
  - **Scope:** this closes only this entry. It does not change the status of `MIG-PG16-HARNESS`, `PG-VERIFY-FULL-RUN`, `PGV-HARDEN-A`, `CI-WEB-INTERMITTENT-TESTS`, `PRIVACY-GUARD` or FASE 19.
- **Status:** `closed-with-evidence` (2026-12-03, owner decision; limits above).

### MIG-R1-SNAPSHOT *(new — closed 2026-10-28)*

- **Description:** the snapshot chain ended at `0048` while the schema (`price_approvals.approval_number`) had moved on with the
  hand-written `0050`, so `db:generate` would have proposed a duplicate `ADD COLUMN`.
- **Resolution:** (1) `database/migrations/meta/0050_snapshot.json` added (content generated by `drizzle-kit`, which named it
  `0051_snapshot.json`; `prevId` = `id` of `0048`). (2) The unique constraint `price_approvals_tenant_approval_number_key
  (tenant_id, approval_number)`, which the SQL of `0050` creates but neither the TypeScript schema nor the snapshots modelled
  (unlike its siblings `orders_tenant_id_order_number_key` and `sales_returns_tenant_return_number_key`), was added to
  `apps/api/src/database/schema/09-sales.ts` and to `0050_snapshot.json` **together** (a TypeScript-only change would make
  `db:generate` propose a duplicate `ADD CONSTRAINT`). Journal, SQL files (including `0050`) and other snapshots untouched.
- **Evidence:** *runtime* — on a temporary copy of the resulting state: the previous files unchanged by hash, no duplicated
  snapshot `id`, `drizzle-kit generate` reports "No schema changes, nothing to migrate" and creates no file; `git diff --check`
  clean. No database was involved.
- **Application checks (2026-10-28, no database):** with the changed `09-sales.ts` in place, the full API unit suite passes (951 tests
  in 80 files), `tsc --noEmit` (src and test projects) passes and `eslint .` is clean. Integration tests were **not** run for this
  change.
- **Status:** `closed-with-evidence` — **schema/snapshot synchronisation only**. Not covered by this closure: the integration suite
  against a real database for the changed schema file, and everything under `MIG-IDENTITY-HISTORY`, which is unrelated to this item.

### LOCAL-BACKUP-20261203 *(new, 2026-12-03, informational — a local backup and one restore test; it opens, closes and changes no status)*

- **What was made `[V]`** (preserved summary, `%USERPROFILE%\Documents\saas-inventory-evidence\backup-u3-20261203T140458Z\`; finished 2026-12-03T14:08:49Z; HEAD
  `ce8f0ef8a98d549667b7fcb297a50c1c9fac7df8`), on an external disk, under `D:\saas-inventory-backups\`:
  - snapshot `u3-20261203T140458Z`: 8,131 files, 122,011,588 bytes; SHA-256 of its `INVENTORY.sha256`: `196e8b5b18a15f004b2de6f2d4bb0223a99398f9ac1c1677ef38abb368e6a14b`. It holds the Git common directory,
    bundles (refs and stash), the four worktrees, the approved scratchpad scripts, patches of uncommitted changes and a copy of earlier evidence (245 files);
  - copy of the earlier backup `u2-20261202T022959Z` (original on `H:\saas-inventory-backups\`), without its four `.env.example` files: 7,807 files, 117,073,250 bytes; SHA-256 of
    `u2-20261202T022959Z.inventory.sha256`: `afa9101b32c9ede8a9143bc455cf4bf895f2eb6414ec0a7db7dcf67a015fe237`. SHA-256 of the original `SHA256SUMS` of that backup, as listed in that inventory:
    `164ee4baeaa1b645cb237f53be27da572a63ee19540e1256ffb9cd6bb3e93486`;
  - the summary records 0 failed checks and 0 evidence files excluded by the secret review (a heuristic: this does not prove the copy is free of secrets).
  - SHA-256 of that `summary.txt`: `94ef89e8447de3c0f96f1fc273d2dac7d0fdfdd377daa2f7b92d30110c97696a`; of the script `backup-u3.mjs`: `d1acb9e851e1d5f113c29ed1d1e4f73593d0ce5d9173b4b29945c1c922ed634f`. That folder has no `SHA256SUMS` of its own.
- **Re-verification after locking and remounting the disk `[V]`, output not preserved as a file:** u3 8,131/8,131 and u2 7,807/7,807, with no different, missing or unlisted file.
- **Restore test of u3, first attempt: FAILED `[V]`** (`...\restore-test-20261203T141941Z\`; SHA-256 of `summary.txt`: `6036c2fb3ab1eb3cedd3176fe37537314c0a14bfca7886e1c5ae3844d0fd6b23`). The test script stopped while recording the original state,
  on a `node_modules` junction of a temporary worktree (4 checks OK); the restore folder was not created. The script's pruning rule was corrected and the test was run again under a new authorization.
- **Restore test of u3, second attempt: PASSED `[V]`** (one run; `...\restore-test-20261203T143034Z\`; finished 2026-12-03T14:31:11Z; 57 checks OK, 0 FAIL; SHA-256 of `summary.txt`: `6aa5117b503f99fb59474e75ef225f3e14e0f451c4319eb42697369296bcef4b`,
  of `SHA256SUMS.txt`: `1233f942e45c730123aa49244a908b8a7ea13c4f4a0c2338e27e3b7dedf09337`). It showed: 8,102 files copied into the restore folder from the selected folders of the backup (not all of its 8,131 files), equal to the inventory before any edit; the four restored worktrees resolve inside the restore folder;
  refs and stash equal to the recorded ones; `git fsck --full` without errors; statuses equal to the recorded ones plus the expected `.env.example` deletion; the saved patches byte-exact; a clone from the bundle and recovery of the stash from its bundle;
  8 earlier evidence folders verified (115/115 entries); the original repository unchanged. The restore folder was deleted afterwards under a separate authorization; its absence was checked on 2026-12-03 `[V]`.
- **Disk protection and health `[C]`** (output pasted or reported by the owner, not preserved as a file): the external disk was fully encrypted with BitLocker (XTS-AES 256, protection on); unlocking with the password and with the recovery key was reported as working;
  custody of the recovery key was reported by the owner. SMART information was partial (reallocated and pending sectors unknown); the owner accepted that limit.
- **Limits `[V]`/`[NV]`:** covers files and Git only. Not included: `.env*` files and secrets, databases, object storage, regenerable folders such as `node_modules`, the rest of the session scratchpad. Not tested `[NV]`: dependency install, build, tests or application start from the
  restored copy; restoring the u2 folder; Git operations inside the restored evidence repositories; another machine. The three evidence folders named above are not inside the u3 snapshot; no other copy of them is recorded.
- **Warnings.** Do **not** run steps 2 and 3 of the `RESTORE.md` of `u2-20261202T022959Z` (on either disk): its temporary-worktree `.git` pointers point into the original repository. The original on `H:` is unencrypted and on the same physical disk as the working copy.
  Both backups contain the original history, including protected strings: they must not be uploaded to any cloud service or published.
- **What this does not do.** It is **not** the F19 backup of `PG-VERIFY-FULL-RUN` and does not satisfy its `PENDIENTE` item *D. Preservation*. The `u3-...` snapshot name is unrelated to step `U3` of `PRIVACY-GUARD`; whether this copy and this restore test count towards the
  conditions of that step is an owner decision, **not taken**. FASE 19 remains in progress and not complete.
- **Note 2026-12-03, later — second copy of the three evidence folders (it changes no status).** It supersedes the sentence above saying that no other copy of them is recorded. `[V]`: the folders `backup-u3-20261203T140458Z`, `restore-test-20261203T141941Z` and `restore-test-20261203T143034Z`
  (10 files, 2,204,231 bytes) were copied once, under a separate authorization, to `D:\saas-inventory-backups\evidence-u3-20261203\` (36 checks passed). SHA-256 of its `SHA256SUMS.txt`: `bdf580dfcad893613d9cea334c9f3053a3b983d2b731b52a58c49f4e3310ee9a`.
  Read back later the same day `[V]`, output not preserved as a file: 12/12 manifest entries equal, none different, missing or unlisted; the 10 evidence files equal to their sources. That the disk was reconnected between the copy and the read-back is `[INF]`, from the times of Windows partition events.
  `copy-record.txt` inside that folder records only the checks made before it was written. The repository backup `u3` does not include commits later than `ce8f0ef`. Whether the external disk is kept in a different physical location from the working copy is `[NV]`; none is recorded. FASE 19 remains in progress and not complete.
- **Note 2026-12-03, later — bundle of all refs, `refs-d85ff5a-20261203T184758Z` (it changes no status).** It adds a later repository backup; the sentence above about `u3` stays true of `u3`.
  - **What was made `[V]`** (under a separate authorization): `git bundle create --all` at HEAD `d85ff5addb33e5b0408f97fff546d3d3fd64d6e1`, in `D:\saas-inventory-backups\refs-d85ff5a-20261203T184758Z\`: `saas-inventory-allrefs.bundle` (4,859,056 bytes), SHA-256 `f25657035575b368f921632dc96660047ca3451080d3c4ca493035aade0bf194`; of the `SHA256SUMS.txt` beside it: `473ba129e01e339d0d4356fc3cf836fdc6a2b151fd3da85b1d03db00cc519f22`.
    It holds `develop`, `work/pg-verify-a2`, `origin/HEAD`, `origin/develop`, `refs/stash` and the heads of the three linked worktrees. `git bundle verify`: complete history.
  - **Restore rehearsal `[V]`** (one run, in a disposable clone deleted afterwards): **23 checks OK, 1 FAIL**. The FAIL was a wrong expectation of the script, which required the bundle heads to equal `git for-each-ref`; the bundle also lists the three worktree heads. A separate follow-up found the `refs/*` heads equal, the three extra entries equal to those worktree heads and their commits reachable from the restored branches; the original summary was not altered.
    The rehearsal showed: restored refs equal to the original ones; `git fsck --full` exit code 0; the same reachable objects (7,027) and commits (275); checkout of `develop` (same commit, tree and file count, clean) and of `work/pg-verify-a2` (clean); the stash applied on its base, with its index, tracked changes and number of untracked files; the original repository unchanged.
  - **Evidence:** `%USERPROFILE%\Documents\saas-inventory-evidence\bundle-d85ff5a-20261203T184758Z\`; `SHA256SUMS.txt` (16 entries, 0 mismatches) has SHA-256 `d753cda6fe86435db13cf32a2d6b4ea648d611f69eb1ce84b82d61e32ce57426`; of `summary.txt`: `7a021f3ffbdbfa903b1d8c58be36dd2f31ea2626818863687611a402a4098c5a`; of `50-followup.txt`: `8a256ffac8153b373f820bf6f280f3ecda601b17f18a4d5977dad784c243b372`.
  - **Limits `[V]`/`[NV]`:** refs and their history only. Not included: uncommitted changes (`wt-a1` had 3 status entries and `wt-ua10` 4), ignored files such as `.env*`, local Git configuration, reflogs, the guard's pattern file, databases, object storage; 547 blobs of the original store that no ref reaches (no commit or tree among them; contents not inspected).
    Not tested `[NV]`: dependency install, build, tests or application start from the restored copy; another machine; a read-back after reconnecting the disk. The evidence folder is on the internal disk only and the bundle on the external one only.
  - **Warning.** The bundle contains the original history, including protected strings: it must not be uploaded to any cloud service or published. Whether it counts towards the conditions of step U3 of `PRIVACY-GUARD` is an owner decision, **not taken**.

## E. UI/UX redesign — declared finished, not matched to the written spec

### UIUX-SPEC-VS-IMPLEMENTATION — **decided 2026-10-26 (owner): option B**

> **Decision:** close `UI-UX-SPEC-001` with a delivered / deferred table (now its §0) and schedule a
> small *UI tokens + primary blue* block **after FASE 19 and before FASE 22**. The spec is no longer
> "in progress", and it is explicitly **not** "UI finished". **Status: `open`** until that block runs
> (scheduled in `roadmap.md`, not started).
>
> *Position within those bounds (2026-11-25):* the decision text — here, in `UI-UX-SPEC-001` §0 and in `roadmap.md`, all written in the same commit `b6d535c` of 2026-10-26 — fixes only the two bounds
> (after FASE 19, before FASE 22). `roadmap.md` places the block "between FASE 21 and FASE 22", which is inside those bounds but is **not stated by the decision text**; no source determines it, so the exact position
> (before FASE 20, between 20 and 21, or between 21 and 22) is a **pending owner decision `[NV]`**. Nothing was chosen between them.

- **Description (original finding):** `UI-UX-SPEC-001` is still marked "EN CURSO — LOTE 1 de 3"; Lotes 2 and 3 were
  never produced. Verified state of its approved decisions in `apps/web`:

  | Spec decision | Verified state |
  | --- | --- |
  | Spanish UI (`DECISION-LANG`) | **Implemented** (login and shell are Spanish) |
  | Compact nav rail (`DECISION-NAV-RAIL`, 68 px, hover/focus → 232 px) | **Partly**: rail exists at 64 px, expanding on hover to 256 px; `focus-within`, tablet pin and `--nav-bg = primary` not verified/absent |
  | Blue primary `#2F6FED` (`DECISION-PRIMARY`) | **Absent**: no match in `apps/web`; `tailwind.config.ts` has an empty `extend` |
  | Design tokens in `:root` (`DS-01/02`) | **Absent**: `globals.css` defines no custom properties |
  | Phone layouts, mobile tab bar | **Implemented** (≈35 web commits, 2026-10-22…26) — this is what the "redesign" delivered; not specified in the spec |

- **Severity / risk:** P3 (no security impact) but a documentation-integrity problem: the spec
  describes work that was not done and omits work that was.
- **Phase:** owner decision now; tokens/theme in a later UI block. **Acceptance:** the spec is either
  closed with a "delivered / won't do / deferred" table per decision, or the missing items are
  scheduled.
- **Status:** `open`.

## F. Roadmap and documentation

### ROADMAP-F22-F23-SPLIT

- **Description:** the owner proposed redefining FASE 22 as scenario-based demo preparation
  (`DEMO-01…DEMO-12` + "Reset Demo") and FASE 23 as owner-driven "use and destroy/repeat" QA over it.
  Recorded in `UI-UX-SPEC-001.md` §22.3 as "registered, **not applied**".
- **Status:** `closed-with-evidence` — **approved by the owner on 2026-10-26** and applied: the FASE 22
  and FASE 23 rows of `roadmap.md` now carry the new definitions, and `UI-UX-SPEC-001` §22.3 says so.
  Still open and small: decide whether `DEMO-01…DEMO-12` needs its own short ADR when FASE 22 starts.

### DOC-STALE

- `CHANGELOG.md` still lists only the project-foundation entry under `[Unreleased]`.
- `CLAUDE.md` "Current project status" had no entry for work after the Login+Usuarios block; its
  opening paragraphs still say "No role/permission CRUD exists yet" and "No other business
  functionality exists yet" (historical, now flagged as such).
- `roadmap.md` "Current status" stopped at FASE 18 + QA (fixed in this pass).
- **Update 2026-11-25 `[V]`:** the whole "Current project status" narrative of `CLAUDE.md` was moved **verbatim** to `PROJECT-HISTORY.md` (repository root) and replaced by a short, dated banner that links to the
  normative home of each kind of information; `roadmap.md` gained an "Estado vigente — 2026-11-25" section and the 2026-10-26 block is labelled historical. Documents that cite "a paragraph of `CLAUDE.md`" by title now find it in `PROJECT-HISTORY.md`.
  Documents outside that pass (ADRs and `docs/architecture/*`) that cite `CLAUDE.md` for narrative content were **not** edited (`[NV]`: not enumerated one by one).
- **Status:** `fixed-pending-validation` for roadmap and `CLAUDE.md`; `CHANGELOG.md` `open`.

### DOC-ADR0022-TRIGGER-DRIFT *(new)*

- **Description:** ADR-0022 carries an amendment dated 2026-10-05: the exceptional-discount approval
  trigger moved from `min_price` to **`base_price`** (`min_price` stays the hard floor
  `max_discount_below_min_percent`). The code matches the amendment
  (`SalesPricingService.classify` → `below_base`, `unitPrice < ctx.basePrice`). At least nine other
  documents still describe the trigger as "below `min_price`": `database.md`, `modules.md`,
  `security.md`, `threat-model.md`, `information-inventory.md`, `f17-gaps.md`,
  `f17-screen-catalog.md`, the FASE 12/13 paragraphs of `CLAUDE.md` and of `roadmap.md`.
- **Evidence:** *static* — ADR-0022 amendment, `sales-pricing.service.ts:10,40`, grep of the docs.
  The other documents were **not** edited here: they are historical per-phase text and aligning them
  is its own review.
- **Severity / risk:** P3 (documentation integrity; pricing rules are security-relevant, so a reader
  following the older text would misjudge when approval is required).
- **Owner confirmation (2026-10-26):** `base_price` is the current rule.
- **Resolution:** a dated "Update (2026-10-26)" pointer to the ADR-0022 amendments was added — not a
  rewrite, the phase text is kept as history — to `modules.md`, `security.md`, `database.md` (2
  places), `f17-screen-catalog.md` (2), `f17-gaps.md`, `frontend-screen-specs.md` (2), `roadmap.md`
  (FASE 13) and `CLAUDE.md` (status banner + catch-up). Reviewed, **no edit needed**: `threat-model.md`
  and `information-inventory.md` only mention the hard floor `max_discount_below_min_percent`, which
  is still keyed to `min_price`. Not annotated: `database.md` ~l.1052 (a general rationale sentence).
- **Acceptance:** each listed document either states the current trigger or carries a pointer.
- **Status:** `fixed-pending-validation` (docs only; no tooling checks prose).

## G. Items already tracked elsewhere (not duplicated)

- Reporting gaps — [`architecture/reporting/data-gaps.md`](../architecture/reporting/data-gaps.md)
  (e.g. `GAP-TRANSFER-CYCLE-TIME`, `GAP-MULTI-STATUS`, `GAP-PLATFORM-AGGREGATE`, `GAP-SA-BILLING`).
- Frontend gaps — [`architecture/frontend/f17-gaps.md`](../architecture/frontend/f17-gaps.md)
  (e.g. `GAP-SUSPENDED-TENANT-UX`, `GAP-IMPORT-PROGRESS`, `GAP-QR-PRINT`).
- Deferred refund registry — [`future-refunds.md`](future-refunds.md).
- Their current status was **not** re-audited in this pass.

## H. Closed, with the evidence level stated

| ID | What | Evidence |
| --- | --- | --- |
| `GAP-ROLE-CRUD` | custom-role CRUD, ADR-0034 | *static*: `roles.controller.ts`, migration `0032`, `roles-crud.integration.test.ts`; passing run reported in notes, not re-run |
| `GAP-SA-CREATE-TENANT` / `GAP-SA-IMPERSONATION` | onboarding + support sessions, ADR-0036 | *static*: `platform-tenants/`, `platform-support/`, migration `0033`, 2 integration files; passing run reported in notes, not re-run |
| `GAP-COST` | weighted-average cost, ADR-0037 | *static*: `reports/kardex/kardex-report.controller.ts`, migration `0034` |
| `FINDING-5R-N8N-UNROUTABLE-ORDER-CANCELLED` | n8n 422 on `sales.order.cancelled` | *notes* only: operator fixed the workflow; 5R-A replayed 5/5 to `delivered` |
| `GAP-5RA-DEDUPE-MARK-COMPLETED` | missing "Mark Completed" node | *notes* only: re-validated with a fresh cancellation |

A `closed` row whose evidence is *notes* only should be re-confirmed during FASE 19 / FASE 23.

## I. Verification log — pre-FASE 19 closure (2026-10-26)

**Environment.** Windows 11, Node v24.19.0, pnpm workspace, `embedded-postgres` 18.4.0-beta.17. Integration runs used
`tools/pg-verify` with **`PG_VERIFY_PORT=55433`** — a throwaway instance whose data directory is deleted at the end. No
real customer data: every fixture is generated by the tests.

**Nature of this section (precision added 2026-12-14):** this section records a historical run of tests against a throwaway `pg-verify` PostgreSQL instance on port 55433, as communicated by the owner `[C]`. The current availability of that run's output, logs and preserved artifacts is **not verified** `[NV]`: the owner does not remember whether they were kept. Nothing here states that they exist or that the results can be reproduced, no result is reconstructed, and statements below about those logs are as recorded on 2026-10-26. That a historical run took place and whether its artifacts are still available are two different questions. Its results do not show the effective RLS state of any other database, and a throwaway test instance is not a validation of a real database. The figures and the original dates of this section are unchanged. **Classification under the provenance legend of this register (precision added 2026-12-14):** that the run took place, on a throwaway instance on port 55433, is `[C]` (communicated by the owner; no primary output is preserved in this register). The output, the logs and any artifact are not inspected for this entry, and their availability and content are `[NV]`. Every figure and every statement below about that run is therefore a record as written on 2026-10-26, not `[V]`; none of it is a re-run, a reproducible proof, or a validation of a real database. Two records of the same run disagree on how many structural checks failed (5 in the entry "First full run on the current tree — 2026-10-26", 4 in this section and in the closure record of 2026-10-26); that discrepancy is unresolved `[NV]` and no figure is chosen here.

**The development database `saas_inventory_dev` on port 55432 was not modified.** Basis as recorded on 2026-10-26 (owner-communicated `[C]`; the run logs are not inspected here and their availability is `[NV]`): every connection string the
runs used is built from the 55433 port (the run logs contain no reference to 55432); the same process (PID 19128) was
listening on 55432 before, during and after; the tool's default is unchanged and its data directory
(`tools/pg-verify/.verify-pgdata`) did not remain. This is a record of non-use as written on 2026-10-26 (`[C]`), not a before/after dump of that database.

| Step | Command | Before | After |
| --- | --- | --- | --- |
| Full integration (reproduction) | `pnpm --filter @saas-inventory/pg-verify verify` (port 55433) | 635 tests: 582 pass / 45 fail / 8 skipped, 2 aborted suites, 4 structural checks failed (as recorded in this row; the entry "First full run on the current tree — 2026-10-26" records 5 for the same run; unresolved `[NV]`) | — |
| HTTP defects (reproduction) | same, `PG_VERIFY_TEST_FILTER="test/http/http-input-validation"`, controllers reverted | 50 tests: 24 pass / 26 fail (UUID 500 ×20, empty body 500 ×2, `UTC` 400 ×2, 2 wrong expectations of mine) | — |
| Full integration (final) | `PG_VERIFY_PORT=55433 pnpm --filter @saas-inventory/pg-verify verify` | — | parallel 52 files / 662 pass; serial 2 files / 23 pass; **0 failed, 0 skipped; All checks PASSED** (result as recorded for that run on 2026-10-26, `[C]`; not an independent verification made now) |
| API unit | `pnpm --filter @saas-inventory/api test` | 778 | 790 |
| Web unit | `pnpm --filter @saas-inventory/web test` | 1009 (+1 unhandled error) | 1010 (+1 unhandled error, unchanged) |
| API typecheck / lint | `tsc --noEmit` (+ `-p test/tsconfig.json`), `eslint .` | 2 test type errors | 0 / clean |

**Effective coverage of the isolation question** — see `GAP-F19-RLS-IDOR-DEPTH`: database-level isolation was observed in the integration tests of this log (a throwaway test instance, section I; it is not a check of the effective RLS state of any other database, which stays `[NV]` — precision added 2026-12-14) for the
representative tables (incl. `categories`, `customers`) and every tenant-owned table is statically declared to have RLS + FORCE + a policy; HTTP-level
cross-tenant probing of the post-5S surface is **not** done. FASE 19 is **not** complete and tenant isolation is **not**
declared fully validated.

**Open risks after this pass:** `GAP-F19-RLS-IDOR-DEPTH` (new surface unprobed); `DEFECT-WEB-TEST-UNHANDLED`;
`GAP-NOTIF-RETRY-BACKEND`; `FINDING-N8N-RESPOND-INVALID` and `GAP-NOTIF-COVERAGE` (n8n side, unverifiable from the repo);
`QA-EVIDENCE-PERSISTENCE` / `QA-VISUAL-REGRESSION`; `UIUX-SPEC-VS-IMPLEMENTATION`; the credential still present in Git
history (`OBS-DEV-CREDENTIAL-IN-SPEC`: QA access rotated on 2026-10-30; the exposure in published history remains); repeated-run stability of the integration suite not demonstrated.

---

## J. Identity, credentials and memberships (ADR-0043) — decided, documented, not implemented

*(Nueva sección, 2026-11-11.)* Fuente normativa:
[ADR-0043](../decisions/0043-global-identity-and-tenant-memberships.md). Esta sección es **seguimiento**:
no repite la norma. **Ninguna de estas decisiones está implementada como tal ni verificada en ejecución** (donde el código ya hace algo equivalente, como la entrega manual del enlace de D4, se indica en su fila); ninguna fase se
marca como completada por haberse documentado. FASE 19 **no** está completa. Ningún hallazgo F19 se
cierra por este registro, salvo la reclasificación de F19-RBAC-002 decidida expresamente por el
propietario (ver la tabla F19 de esta sección).

Los estados usan el vocabulario del ADR-0043 (`ACCEPTED_RISK`, `APPROVED`, `DECIDED`,
`FUNCTIONAL_RULE_APPROVED`, `IMPLEMENTATION_PENDING`, `TECHNICAL_REVIEW_PENDING`, `FUTURE_WORK`,
`DOCUMENTATION_DRIFT`); `FUTURE_WORK` es trabajo aplazado por decisión expresa del propietario, que no
es requisito de la etapa actual. El resto equivalen a `open` del vocabulario de este registro salvo las
decisiones cerradas, que no requieren evidencia de cierre sino de implementación.

### Decisiones funcionales aprobadas (cerradas, implementación pendiente)

| Decisión | Resumen | Estado |
| --- | --- | --- |
| D1 | Vinculación directa y unilateral de una identidad existente por el administrador; directorio y administración tenant-scoped; el nombre no identifica | Aprobada · `IMPLEMENTATION_PENDING` |
| D2 | Restablecimiento global con contraseña temporal, cambio obligatorio y revocación de sesiones en todas las empresas; permiso `core.users.reset_global_password`. Diseño técnico D2-T1 a D2-T7 aprobado el 2026-11-11 (ver «Diseño técnico de D2» más abajo y ADR-0043); bloqueado por la rotación atómica del refresh (D2-T7 / D2-F1) | Aprobada · `IMPLEMENTATION_PENDING` · no cerrada · **con un bloqueo adicional por aprovisionamiento no autorizado (decisión 2026-11-12; condiciones en RP-1.d)** |
| D3 | Revisión bilateral por empresa de membresías heredadas ambiguas; SuperAdmin no interviene | Aprobada · `IMPLEMENTATION_PENDING` |
| D4 | Invitación inicial del administrador: **entrega manual vigente** (el SuperAdmin genera la invitación y entrega el enlace por un medio externo; la API genera y custodia el token; una invitación por empresa). La automatización por n8n queda **aplazada** como trabajo futuro (decisión expresa del propietario, 2026-11-11) | Aprobada (entrega manual) · parcialmente existente en código según lectura estática; brechas en ADR-0043 D4 · no verificado en runtime |
| D5 | Identificador global único, inmutable, ≥5 caracteres en nuevos, correo solo si está verificado | Aprobada · `IMPLEMENTATION_PENDING` |

### C-1 a C-10

| ID | Prioridad | Observación | Decisión | Estado | Siguiente acción |
| --- | --- | --- | --- | --- | --- |
| C-1 | Alta | Toma de control de identidad global por D1 + D2 | D1, D2 | **`ACCEPTED_RISK`** (no resuelto) | Implementar y probar los controles compensatorios aprobados: notificación al correo verificado, auditoría visible a las empresas afectadas, límites de frecuencia, alerta tras vinculación reciente, permiso dedicado, bloqueo del autorrestablecimiento |
| C-2 | Alta | Permiso `core.users.reset_global_password`, solo Administrador, sin autorrestablecimiento | D2 | `APPROVED` / `IMPLEMENTATION_PENDING` | Alta, concesión (empresas existentes incluidas) y pruebas |
| C-3 | Media | Alcance de D3 limitado a membresías heredadas ambiguas sin procedencia demostrable | D3 | `DECIDED` | Criterios exactos tras una auditoría de datos autorizada |
| C-4 | Alta | Red privada n8n–API y credencial dedicada, distinta de `N8N_EVENTS_AUTH_TOKEN` | D4 | `APPROVED` / `IMPLEMENTATION_PENDING` | Diseño de topología; hoy Caddy publica `/api/*` y n8n es externo |
| C-5 | Alta | **Automatización futura (n8n):** enlace compartido con n8n, custodia de `K_link`, reobtención controlada, destinatario del correo, expiración y un solo uso en esa integración. **No bloquea la entrega manual** (ver ADR-0043, D4) | D4 | `FUTURE_WORK` | Aplazado por decisión expresa del propietario (2026-11-11); retomar solo si se reactiva la automatización |
| C-6 | Media | **Automatización futura (n8n):** evento de invitación en el catálogo, contratos, pruebas y workflow n8n versionado (no hay workflow de correo en el repositorio, revisado 2026-11-11). **No bloquea la entrega manual** | D4 | `FUTURE_WORK` | Aplazado por decisión expresa del propietario (2026-11-11); retomar solo si se reactiva la automatización |
| C-7 | Alta | Colisión identificador / correo verificado de otra identidad; canonicalización, constraints, concurrencia | D5 | `FUNCTIONAL_RULE_APPROVED` / `IMPLEMENTATION_PENDING` | Diseño de la restricción de unicidad |
| C-8 | Media | Respuestas que no revelen si una identidad existe (alta nueva frente a vinculación) | D1, D5 | `IMPLEMENTATION_PENDING` | Normalizar respuestas, límites y auditoría |
| C-9 | Media | Auditoría global del restablecimiento visible a cada empresa afectada sin exponer datos entre empresas | D2 | `IMPLEMENTATION_PENDING` | Diseñar el mecanismo (el servicio de auditoría de plataforma fija el actor como administrador de plataforma). Diseño aprobado en D2-T5 (actor administrador de empresa, registro aislado por empresa); el mecanismo sigue pendiente |
| C-10 | Baja | Contradicciones entre ADR-0033, ADR-0036, ADR-0030 y `database.md`/`security.md`/`api.md` | — | `DOCUMENTATION_DRIFT` | **Anotado** con addenda y notas de vigencia el 2026-11-11; los textos históricos no se reescribieron |

### T1 a T11

| ID | Estado | Nota breve |
| --- | --- | --- |
| T1 | `FUTURE_WORK` | El dispatcher valida el catálogo antes del handler; el evento de invitación deberá integrarse al catálogo. Aplica solo a la automatización futura de D4 |
| T2 | `DECIDED` | Sin superconjuntos ni jerarquías de permisos (ADR-0031/0034) |
| T3 | `TECHNICAL_REVIEW_PENDING` | Una membresía pendiente no debe verse como usuario activo; coordinar `users.status` y `tenant_memberships.status` |
| T4 | `FUNCTIONAL_RULE_APPROVED` | Ningún identificador pasa a correo verificado sin verificación |
| T5 | `DECIDED` | La confirmación de la persona no activa una membresía ambigua |
| T6 | Informativo | `SameSite=Lax` verificado en código; sin cambios |
| T7 | `IMPLEMENTATION_PENDING` | `purpose` en `JwtAuthGuard`; `createdAt` ausente en la consulta de refresh (para D2 la revocación global es la versión, D2-T1, no `createdAt`) |
| T8 | `DOCUMENTATION_DRIFT` | Anotado; la migración `0029` no se modifica |
| T9 | `DECIDED` | Permiso exacto `core.users.reset_global_password` |
| T10 | `DOCUMENTATION_DRIFT` | Aclarado con addendum en ADR-0012; el workflow de correo no está construido |
| T11 | `TECHNICAL_REVIEW_PENDING` | MASS-001 (`variant.cost`, recibos masivos, importaciones): fase independiente, **no** resuelto aquí |

### Otros pendientes técnicos derivados de D1–D5

| Pendiente | Estado |
| --- | --- |
| No se asume atomicidad entre la escritura de plataforma y la de tenant; idempotencia, reparación y consistencia ante fallos parciales (para el evento de invitación, solo si se retoma la automatización de D4) | `TECHNICAL_REVIEW_PENDING` |
| TTL de la contraseña temporal y almacenamiento seguro de su hash | `TECHNICAL_REVIEW_PENDING` |
| Revocación global: `identities.session_version` aprobada como fuente única el 2026-11-11 (D2-T1 a D2-T7); quedan pendientes los detalles de diseño de la sección «Diseño técnico de D2» | `APPROVED` — `IMPLEMENTATION_PENDING` (detalles `TECHNICAL_REVIEW_PENDING`) |
| Visibilidad de la auditoría global para cada empresa sin leer `tenant_memberships` ajenas (D2-T5, C-9) | `TECHNICAL_REVIEW_PENDING` |
| **D2-F1:** doble uso concurrente del refresh token (`auth.service.ts:277,307-327`; `refresh-tokens.repository.ts:42-47`): dos solicitudes simultáneas con el mismo token pueden emitir dos sesiones. Hallazgo técnico independiente, bloqueo y prerrequisito de D2 (D2-T7). **No corregido ni probado.** Diseño técnico aprobado (ver «Diseño técnico aprobado de D2-F1»); implementación pendiente | `OPEN` |
| Distinguir reutilización confirmada de un refresh de dos solicitudes legítimas concurrentes (D2-T6); se diseña junto con D2-T7. Diseño técnico aprobado (clasificación `SUSPICIOUS_UNCONFIRMED` / `REUSE_CONFIRMED`, condiciones de confirmación); implementación pendiente | `APPROVED` — `IMPLEMENTATION_PENDING` |
| Propuestas de diseño detallado de D2-F1 **no aprobadas**, pendientes de revisión del propietario (13 puntos —las 4 preguntas de revisión ya tienen resolución o regla desde el 2026-11-11: (a) resuelta en sentido contrario, (b) y (d) aprobadas como diseño, (c) regida por J-1; ver ADR-0043—: modelo físico, nombres, restricciones e índices, orden de bloqueos, preparación de tokens candidatos y cifrado, RLS o funciones restringidas, privilegios, transición de sesiones existentes, auditoría y retención, limpieza, fingerprint, concurrencia, KMS); detalle en ADR-0043. La frontera de base de datos quedó resuelta a nivel de arquitectura (arquitectura A aprobada), no su realización física | `TECHNICAL_REVIEW_PENDING` |
| `identity_id` en `auth_refresh_tokens` (D2-T1): se evalúa; tratamiento de filas históricas y migración de datos sin estrategia aprobada ni evidencia que la fundamente | `TECHNICAL_REVIEW_PENDING` |
| Canonicalización, mayúsculas y caracteres permitidos del identificador; separar `login_identifier` de `verified_email`; `users.email NOT NULL`; verificación del correo | `TECHNICAL_REVIEW_PENDING` |
| Backfill `0029`: no copiar hashes ni fusionar identidades; tratamiento de `unset:*`, identidades sin correo y membresías ambiguas | `TECHNICAL_REVIEW_PENDING` |
| Estado `pending_review` (o equivalente) sin acceso y permiso con el que cada administrador decide su membresía | `TECHNICAL_REVIEW_PENDING` |
| Reobtener el mismo enlace de invitación (D4, reglas 2 y 6): hoy el enlace se devuelve solo al crear o reenviar y reenviar crea una invitación nueva; mecanismo no diseñado; según la lectura estática no impide la entrega inicial | `TECHNICAL_REVIEW_PENDING` |
| Emitir siempre la invitación al crear la empresa (D4, regla 1): hoy no se emite si la identidad del correo del administrador ya está activa | `IMPLEMENTATION_PENDING` |
| Destinatario del correo de la invitación (C-5 / C-6): no está definido cómo n8n obtendría la dirección sin que el Outbox la contenga. Pertenece a la automatización futura; no se decide solución ni se inventa endpoint, contrato, campo o mecanismo. Deberá garantizar las cinco condiciones de ADR-0043 (D4) | `FUTURE_WORK` |
| Código interno de empleado por empresa | Idea **no aprobada**; no es un requisito |

### Diseño técnico de D2 (aprobado el 2026-11-11)

Fuente normativa: [ADR-0043](../decisions/0043-global-identity-and-tenant-memberships.md), «Diseño técnico de
D2». Se designan **D2-T1 a D2-T7** para no confundirlos con la tabla «T1 a T11». Todos: `APPROVED` —
`IMPLEMENTATION_PENDING`. **Ninguno está implementado ni verificado:** el esquema y los mecanismos descritos
no existen en el repositorio (lectura estática del 2026-11-11). Los nombres de columnas y claims son
propuestos. D2 **no** se cierra por este registro.

| ID | Resumen | Estado | Pendiente de diseño |
| --- | --- | --- | --- |
| D2-T1 | `identities.session_version` fuente única de revocación global; cada refresh guarda la versión al emitirse y la renovación rechaza si no coincide; `credentials_changed_at` solo complementario; se evalúa `identity_id` en el refresh | `APPROVED` — `IMPLEMENTATION_PENDING` | Forma de `identity_id`, filas históricas (sin estrategia de backfill aprobada), tokens existentes, migración |
| D2-T2 | Reactivar identidad sube la versión global; reactivar membresía sube una versión propia (solo esa empresa); la local no sustituye a la global; ~~los tokens permiten comprobar ambas~~ (**anotación 2026-11-11, H-3:** ahora tres versiones independientes —`gv`, `mv`, `uv`, nombres propuestos—; H-1 (protección frente al replay y estado de la sesión) hace depender la invalidación efectiva de los access tokens de que los puntos de aceptación protegidos comprueben en vivo `sid`; H-3 aprueba el modelo de tres versiones, pero el alcance exacto de su comprobación en cada punto de aceptación está pendiente de definición (no consta una decisión que exija comprobar las tres en cada punto) *[nota de vigencia 2026-11-12: el alcance quedó aprobado como diseño en D-6]*; su cobertura técnica en el código está pendiente de verificación y no se afirma que exista hoy; y M17 se limita a la revalidación autoritativa del tenant tras la rotación en plataforma; ver ADR-0043); reactivar nunca revive tokens anteriores | `APPROVED` — `IMPLEMENTATION_PENDING` | Dónde se guarda la versión local en el refresh y los claims (sigue pendiente); ~~si deshabilitar también incrementa~~ (resuelto a nivel de diseño por H-3, 2026-11-11: deshabilitar y reactivar incrementan las versiones correspondientes) |
| D2-T3 | El token de selección lleva la versión global y se valida al canjearlo; uno anterior al restablecimiento se rechaza | `APPROVED` — `IMPLEMENTATION_PENDING` | Claim y momento de lectura |
| D2-T4 | Sin borrado físico obligatorio; la comparación de versiones es el mecanismo efectivo; marcar filas es solo complementario | `APPROVED` — `IMPLEMENTATION_PENDING` | Si se marcan filas al restablecer |
| D2-T5 | Actor administrador de empresa (no `platform_admin`); auditoría distingue ambos actores; un registro aislado por empresa afectada; cada empresa solo ve el suyo; el registro global conserva el contexto | `APPROVED` — `IMPLEMENTATION_PENDING` | Escritura sin transacción común, consulta, notificación (C-9); hoy `AuditLogService` y `PlatformAuditLogService` no ofrecen auditoría de actor de tenant desde una operación de plataforma |
| D2-T6 | Reutilización confirmada de un refresh consumido → incremento de `identities.session_version` y registro del incidente; detección a escala de identidad (**precisión J-1, 2026-11-11:** «confirmada» exige evidencia criptográfica verificable; un replay bearer ambiguo se trata conforme a H-1, con revocación de la familia, y no incrementa por sí solo la versión global) | `APPROVED` — `IMPLEMENTATION_PENDING` | Diseño técnico aprobado (D2-F1); decisiones de implementación abiertas, ver más abajo |
| D2-T7 | Rotación atómica: exactamente una solicitud consume un refresh; reclamación atómica y condicional a vigente y no revocado. **Prerrequisito de implementación de D2** | `APPROVED` — `IMPLEMENTATION_PENDING` | Diseño técnico y arquitectura A aprobados (D2-F1); forma física de la reclamación y del registro sin decidir |
| D2-F1 | Defecto actual de doble uso concurrente del refresh; hallazgo independiente, bloqueo de D2 | `OPEN` (no corregido) | Diseño técnico aprobado; falta implementación, corrección y pruebas |

*[Actualización 2026-12-16: corrección **provisional** de D2-F1 implementada y verificada (reclamación atómica y condicional;
véanse la sección L y la nota de ADR-0043 del 2026-12-16). La arquitectura A de abajo sigue `IMPLEMENTATION_PENDING` y pasa a FASE 20+.]*

#### Diseño técnico aprobado de D2-F1 (rotación atómica e idempotente del refresh)

Fuente normativa: ADR-0043, apartado «Diseño técnico aprobado de D2-F1». **Diseño aprobado por el
propietario (requisitos A a G y arquitectura A); consolidación documental realizada; D2-F1 sigue `OPEN` con
el diseño detallado pendiente de completar; implementación pendiente de autorización; migraciones no
autorizadas; D2 no completado; FASE 19 no completa.** Nada de lo siguiente existe en el repositorio (la búsqueda de cifrado AES-GCM, KMS,
`rotation_request_id`, Web Locks y `BroadcastChannel` en `apps/` no dio resultados). Los nombres son
propuestos.

| Bloque | Decisión aprobada (resumen) | Estado |
| --- | --- | --- |
| Arquitectura A | `app_platform` (**plano lógico de autoridad de plataforma**, no una credencial compartida; en la arquitectura objetivo cada servicio tiene su rol, K9/J-3 — **anotación 2026-11-11**) es la autoridad transaccional de la renovación: refresh tokens y registros de idempotencia en el plano de plataforma; identidad y membresía validadas contra sus registros autoritativos allí; una única transacción PostgreSQL en el plano de plataforma para consumo del token de origen, token sustituto, registro idempotente y resultado principal; `app_tenant` conserva perfiles, roles y permisos y no es la autoridad de renovación; sin transacciones distribuidas; la auditoría secundaria entre bases usa mecanismos durables, recuperables e idempotentes; la renovación nunca restaura una sesión revocada. **No aprueba** esquema, índices, restricciones, privilegios ni código. Hoy `auth_refresh_tokens` es una tabla de tenant con RLS (lectura estática) | `APPROVED` (arquitectura) — `IMPLEMENTATION_PENDING` |
| A. Rotación | `rotation_request_id` UUID aleatorio por renovación lógica; los reintentos lo reutilizan; ligado a identidad y token de origen; no reutilizable con datos diferentes; un token de origen, una rotación exitosa; consumo, nuevo refresh y registro idempotente atómicos; la base de datos decide el único ganador | `APPROVED` — `IMPLEMENTATION_PENDING` |
| B. Registro cifrado | Registro idempotente vinculado a `rotation_request_id`, identidad y token de origen; access y refresh cifrados conjuntamente, nunca en claro; cifrado autenticado con AAD (identidad, token de origen, operación, propósito; incluir explícitamente `rotation_request_id` es una **recomendación pendiente de confirmación, no aprobada**); recuperación 2 min; margen operativo inicial **provisional** de 5 min para purgar el contenido cifrado (J-2, 2026-11-11; sustituye «retención máxima 5 min»; no es retención forense); el contenido cifrado incluye también el `csrf_token` (H-2); la seguridad no depende de la limpieza física | `APPROVED` — `IMPLEMENTATION_PENDING` |
| C. Revocación en la ventana | Antes de devolver la respuesta: identidad activa, membresía activa, `identities.session_version` y versión local sin cambios; si falla, no se devuelve e invalida el registro; si no se puede comprobar, falla seguro con error operativo; una respuesta idempotente nunca restaura una sesión revocada | `APPROVED` — `IMPLEMENTATION_PENDING` |
| D. Reutilización | `SUSPICIOUS_UNCONFIRMED` (**actualizado 2026-11-11, H-1/M15:** rechaza y revoca la familia de la sesión, sin incrementar por sí solo la versión global; texto original: «rechaza y registra, sin incrementar la versión») frente a `REUSE_CONFIRMED` (**reservado, J-1:** exige evidencia criptográfica verificable; con ella rechaza, audita e incrementa `session_version`); cinco condiciones de confirmación; IP/navegador/User-Agent no bastan; los fallos de infraestructura, base de datos o KMS no se clasifican como reutilización confirmada | `APPROVED` — `IMPLEMENTATION_PENDING` |
| E. Pestañas | Una renovación activa por sesión; Web Locks + BroadcastChannel; sin `localStorage` como sustituto de seguridad; sin BroadcastChannel se verifica el estado de autenticación; es una optimización, la garantía es del servidor y de la base de datos | `APPROVED` — `IMPLEMENTATION_PENDING` |
| F. Criptografía | AES-256-GCM, nonce único por cifrado; KMS o gestor administrado, claves fuera de PostgreSQL/repositorio/logs; una clave activa y las anteriores solo de descifrado mientras haya registros vigentes; clave no disponible al inicio revierte sin consumir el token; en un reintento, error temporal sin incrementar la versión | `APPROVED` — `IMPLEMENTATION_PENDING` |
| G. Auditoría y limpieza | Eventos con correlación (creación, recuperación, expiración, invalidación, rechazos, clasificación, ciclo de vida de claves, errores operativos); nunca claves, tokens ni respuestas descifradas; la limpieza física no determina la validez | `APPROVED` — `IMPLEMENTATION_PENDING` |

La frontera de base de datos que este diseño había dejado abierta quedó **resuelta a nivel de arquitectura**
(arquitectura A). **Siguen abiertas y no aprobadas** las propuestas de diseño detallado (fila «Propuestas de
diseño detallado de D2-F1 no aprobadas» de «Otros pendientes técnicos»; lista completa en ADR-0043), y las
cuatro preguntas de revisión: una sesión por identidad y membresía; revocar todas las sesiones de una
identidad en una empresa al revocar su membresía; los detalles adicionales del incremento global ante
reutilización (el incremento ante reutilización **confirmada** sí está aprobado, D2-T6); y el servicio de
autenticación como único con privilegios de modificación sobre sesiones y refresh tokens.

**Actualización (2026-11-11):** la primera (una sesión por identidad y membresía) quedó **resuelta en sentido
contrario** (se aprueban varias sesiones simultáneas por identidad y membresía); la segunda y la cuarta quedaron
**aprobadas como diseño** (la cuarta mediante K9, sujeta a la validación futura del esquema; la exclusividad se refiere a las operaciones de autenticación, emisión, rotación, revocación lógica y gestión ordinaria de sesiones y no impide el mantenimiento y la purga física del Cleanup Worker); la tercera se rige
por J-1. Ver la consolidación más abajo y ADR-0043.

Reglas de consistencia (ADR-0043): la contraseña, la versión global, el cambio obligatorio y la auditoría
global son atómicos en la conexión de plataforma (hoy `app_platform`; en el diseño objetivo, la del servicio correspondiente, K9/J-3); esa conexión y `app_tenant` no comparten transacción; la auditoría y
la notificación por empresa requieren consistencia recuperable, idempotencia y reparación; un fallo de
notificación no revierte el cambio confirmado; una solicitud con una versión obsoleta no puede producir una
sesión utilizable tras un restablecimiento confirmado; D2-T6 y D2-T7 se diseñan juntas.

**Entradas que no se modificaron por no vincularse a este diseño:** C-1 (riesgo aceptado), C-2 (el permiso no
cambia), D1, D3, D4 y D5, y la tabla F19.

#### Consolidación de decisiones J-1 a J-5 y decisiones de diseño asociadas (2026-11-11)

Fuente normativa: [ADR-0043](../decisions/0043-global-identity-and-tenant-memberships.md), apartado «Consolidación
documental de las decisiones J-1 a J-5…». Los informes de revisión (R9, R10 y anteriores) se presentaron en la
conversación y **no están persistidos en el repositorio**.

> **La aprobación de estas decisiones es exclusivamente de diseño. No autoriza implementación, cambios de código, DDL, SQL, roles, grants, migraciones, acceso o modificación de bases de datos, despliegue ni operaciones de infraestructura.**

| ID | Resumen | Estado · fecha | Pendientes asociados |
| --- | --- | --- | --- |
| J-1 | `REUSE_CONFIRMED` reservado a evidencia criptográfica verificable de incumplimiento de una vinculación de emisor; un replay bearer ambiguo no demuestra quién actuó, revoca la familia (H-1) y no incrementa por sí solo `gv`; la revocación de familia no invalida access tokens sin validación activa de `sid` y versiones | `APROBADA — DISEÑO` · 2026-11-11 | Mecanismo de prueba de posesión (no decidido); validación de aceptación del estado de la sesión `sid` (H-1); alcance exacto de la comprobación de versiones por punto de aceptación (modelo en H-3) pendiente de definición *[nota de vigencia 2026-11-12: aprobado como diseño en D-6]* |
| J-2 | Ventana de recuperación de 2 min; margen operativo **provisional** de 5 min para purgar ciphertext, a validar técnicamente; no es retención forense; el contenido cifrado incluye access, refresh y `csrf_token` (H-2) | `APROBADA — DISEÑO` · 2026-11-11 | M11 y M13 etapa 2 (los 5 min no las resuelven) *[nota de vigencia 2026-11-12: M11 aprobado como diseño en D-3]*; validación técnica del margen |
| J-3 | Catálogo **conceptual** de roles por servicio: `app_tenant`, `app_auth`, `app_import_worker` + lector de plataforma específico, `app_auth_cleanup`, `app_public_resolver`, `app_event_processor`, `app_migrator`; credenciales, conexiones y pools separados; roles de ejecución no propietarios; sin `BYPASSRLS`/`SUPERUSER`/`CREATEROLE` por conveniencia; `app_auth` autoridad de las operaciones de autenticación, emisión, rotación, revocación lógica y gestión ordinaria de sesiones (su exclusividad se refiere a esas operaciones y no impide el mantenimiento y la purga física aprobados asignados al Cleanup Worker); `app_auth_cleanup` limitado a mantenimiento y purga física aprobados (M8/M13), restringida a los registros y familias que cumplan los criterios de elegibilidad aprobados en M8/M13 (purga del ciphertext y eliminación posterior de familias son etapas distintas; una familia solo se elimina cumplidas la expiración y el margen aplicables y si no es una familia activa; plazos definitivos y retención forense pendientes de M11 *[nota de vigencia 2026-11-12: M11 aprobado como diseño en D-3]*), que no constituyen emisión, rotación ni revocación lógica de sesiones, y sin modificar versiones de seguridad; grants exactos pendientes (M9), ningún privilegio descrito como existente ni aprobado; todo sujeto a la validación del esquema; verificación del rol efectivo en tiempo de ejecución como requisito pendiente | `APROBADA — DISEÑO` · 2026-11-11 | **Grants exactos pendientes** (M9); privilegios del reclamo `SELECT … FOR UPDATE SKIP LOCKED` en PostgreSQL 16 por verificar; K3. `app_auth`, `app_auth_cleanup` y el lector **no existen** |
| J-4 | RID: UUID generado por el cliente por operación lógica, en el encabezado `X-Rotation-Request-Id`; los reintentos reutilizan RID y refresh token de origen; operación nueva, RID nuevo; no es una credencial; sin RID no hay rotación nueva y el servidor no lo genera. Tokens heredados: solo se migran los verificables sin ambigüedad (cadenas independientes), el resto se invalida y exige reautenticación; no se conserva un protocolo sin RID | `APROBADA — DISEÑO` · 2026-11-11 | Detalle y plazo de la migración de datos (sin backfill aprobado); H-5 *[nota de vigencia 2026-11-12: aprobada como diseño en D-7; la designación de la pestaña líder sigue pendiente de diseño]* |
| J-5 | PostgreSQL gestionada es el modelo **previsto** para producción; Docker Compose con PostgreSQL es andamiaje local o de desarrollo | `APROBADA — DISEÑO` · 2026-11-11 | Proveedor, configuración, credenciales, copias, restauración y despliegue: pendientes de evidencia (J-8, K3). Staging y producción siguen «no configurados» |
| H-1, H-2, H-3, H-6, K9, C-4, M3, M8, M10, M12, M13, M15, M16, M17 | Conservadas; ver el detalle y su relación con el texto anterior en ADR-0043 | `APROBADA — DISEÑO` · 2026-11-11 | Ver la tabla siguiente |

**Pendientes abiertos — no aprobados**

| ID | Asunto | Estado |
| --- | --- | --- |
| J-6 / M11 | Retención forense en tres niveles (D-3, 2026-11-12): F = 90 días tras expirar el último token, eventos de seguridad y de purga 24 meses, auditoría fuera de D-3; decisiones de ingeniería, **no** requisitos legales | `APROBADA — DISEÑO` · 2026-11-12 (validación legal, retención legal y quién purga los eventos: pendientes) |
| J-7 / M2, M4, M5 | Catálogo de restricciones; orden de bloqueos «sesión primero»; relectura tras bloquear — **aprobados como diseño (D-1 y D-2, 2026-11-12)**; D-1.e sujeta a M6; DDL, nombres e índices exactos pendientes | `APROBADA — DISEÑO` · 2026-11-12 (M6 y M7 siguen `PENDIENTE DE PRUEBAS`) |
| J-8 | Versión de PostgreSQL objetivo (16.x, ≥ 16.15) y orden de despliegue por fases — **aprobados como diseño (D-4, 2026-11-12)**; proveedor y versión de producción sin definir | `APROBADA — DISEÑO` · 2026-11-12 |
| J-9 / H-5 | Coordinación entre pestañas sin Web Locks — **aprobada como diseño (D-7, 2026-11-12)**; verificación multi-pestaña pendiente | `APROBADA — DISEÑO` · 2026-11-12 |
| H-4 | Revalidación de la autorización de actores en workers — **aprobada como diseño (D-5, 2026-11-12)**; lista de operaciones sensibles, estado de pausa exacto y columnas del lector en M9 pendientes | `APROBADA — DISEÑO` · 2026-11-12 |
| M6, M7 | Validación técnica de FK (`RESTRICT`/`NO ACTION`) y de la compatibilidad de bloqueos | `PENDIENTE DE PRUEBAS` |
| M9 | Método, reglas (R1–R7), matriz conceptual y tabla dedicada de eventos de purga — **aprobados como diseño (D-8, 2026-11-12)**; **grants exactos y privilegio de bloqueo del Cleanup Worker pendientes** de verificación en PostgreSQL 16.15 (K3-B); **pendiente de aclaración:** plano de lectura del estado del perfil y de `uv` | `APROBADA — DISEÑO` (método) · 2026-11-12; grants exactos `PENDIENTE DE PRUEBAS` |
| Alcance de la validación de aceptación | Aprobado como diseño (D-6, 2026-11-12): guard, refresh y recuperación comprueban estado, `sid` y `gv`/`mv`/`uv`; sellos en la sesión, JWT con `sid`; lector de aceptación (principio); rechazo de access tokens sin `sid`. Cobertura técnica en el código **sin verificar**; lista exhaustiva fuera de la cadena de autenticación, grants (M9) y contrato de API pendientes | `APROBADA — DISEÑO` · 2026-11-12 |
| K3 | **Dividido en K3-A (especificación documental) y K3-B (evidencia de entorno)** — D-9, 2026-11-12. K3-A: requisitos y especificaciones sin evidencia de entorno. K3-B: topología, propiedad de objetos, ACL, privilegios efectivos, verificación de rol en ejecución, copias, restauración, rollback; **no hay entorno destino configurado** | **K3 no cerrado** — K3-A `PENDIENTE DE DECISIÓN` (especificaciones por aprobar; J-8 ya aprobado como diseño en D-4, 2026-11-12, con proveedor y versión de producción sin definir); K3-B `BLOQUEADO POR EVIDENCIA` / ausencia de entorno |
| K8 | DDL, M9, M11 *(aprobado como diseño en D-3, 2026-11-12; validación legal y eliminación de eventos vencidos —D-3.P1/P2— siguen pendientes)*, pruebas | **No cerrado** |

**Correcciones documentales de esta consolidación:** ADR-0043 (clasificación de reutilización, 5 minutos,
Arquitectura A, preguntas de revisión, RID), este registro (filas B y D, D2-T6, preguntas de revisión),
ADR-0013, `environments.md`, `docker.md`, `database.md` (roles), ADR-0029, ADR-0030, ADR-0033 y ADR-0036
(anexos). **Contradicciones no resueltas por falta de evidencia:** el contenido real del catálogo de PostgreSQL
de cualquier entorno y la configuración de despliegue real. Esta consolidación **no** cierra K3 ni K8 y **no** modifica código ni configuración.

**Nomenclatura (2026-11-12).** `D-n.x` es la regla `x` de la decisión `D-n`; `P1`–`P3` (sin prefijo) son las precisiones aprobadas sobre
D-1/D-2; `D-3.P1`–`D-3.P4` y `D-8.P1` son **pendientes abiertos, no decisiones**.

#### Decisiones D-1 y D-2 (J-7) — 2026-11-12

Fuente normativa: [ADR-0043](../decisions/0043-global-identity-and-tenant-memberships.md), apartado «Decisiones D-1 y D-2…».

> **La aprobación de estas decisiones es exclusivamente de diseño. No autoriza implementación, cambios de código, DDL, SQL, roles, grants, migraciones, acceso o modificación de bases de datos, despliegue ni operaciones de infraestructura.**

| ID | Resumen | Estado · fecha | Pendientes asociados |
| --- | --- | --- | --- |
| D-1.a | FK de la sesión a la clave única existente de la membresía; sin unicidad adicional por identidad y empresa | `APROBADA — DISEÑO` · 2026-11-12 | DDL |
| D-1.b | Token: un sucesor por origen, un token no consumido ni revocado por sesión, linaje dentro de la misma sesión | `APROBADA — DISEÑO` · 2026-11-12 | DDL; orden de D-2 |
| D-1.c | Rotación: RID obligatorio y único por identidad, una rotación por origen, resultado vinculado a un sucesor; el margen provisional de 5 min no se graba en el esquema | `APROBADA — DISEÑO` · 2026-11-12 | DDL |
| D-1.d | Eventos de seguridad sin FK a sesiones, con datos suficientes para interpretarlos tras la purga | `APROBADA — DISEÑO` · 2026-11-12 | DDL |
| D-1.e | `NO ACTION` y sin `CASCADE`; purga de la familia completa por tablas y en orden | `APROBADA — DISEÑO` (diseño preferente) · 2026-11-12 | **Sujeta a M6**; si M6 lo refuta, se vuelve a decidir |
| D-2 (M4, M5) | «Sesión primero»; la rotación no bloquea identidad, membresía ni perfil; relectura tras bloquear; `READ COMMITTED` | `APROBADA — DISEÑO` · 2026-11-12 | M6 y M7; sin valores de `lock_timeout` ni `statement_timeout` |
| P1 | Una revocación posterior a la validación y anterior al commit deja un sucesor inservible, no revertido | `APROBADA — DISEÑO` · 2026-11-12 | Alcance de la validación de aceptación (pendiente en la fecha de esta fila; aprobado como diseño en D-6, 2026-11-12; sin verificar en el código) |
| P2 | Aplicación de M17: rechazo si el perfil no autoriza; permisos vigentes si solo cambian; rechazo sin revocar si la autoridad no está disponible | `APROBADA — DISEÑO` · 2026-11-12 | Contrato de API |
| P3 | En la recuperación tras una revocación prima el estado de la sesión sobre la clasificación de replay | `APROBADA — DISEÑO` · 2026-11-12 | Contrato de API |

Siguen abiertos y sin cambios: M6, M7, M9, M11, J-6, J-8, J-9, H-5, K3 (dividido, D-9), K8 y D2-F1 (H-4 y el alcance de la validación de aceptación pasaron a aprobados como diseño en D-6/D-5, abajo; *nota de vigencia 2026-11-12:* J-6/M11, J-8, J-9 y H-5 pasaron después a aprobados como diseño en D-3, D-4 y D-7). M9 puede concretar columnas
sobre este catálogo; sigue pendiente además la verificación en PostgreSQL 16 del privilegio que exige `FOR UPDATE SKIP LOCKED`.

#### Decisiones D-6 y D-5 (alcance de la validación de aceptación; H-4) — 2026-11-12

Fuente normativa: [ADR-0043](../decisions/0043-global-identity-and-tenant-memberships.md), apartado «Decisiones D-6 y D-5…».

> **La aprobación de estas decisiones es exclusivamente de diseño. No autoriza implementación, cambios de código, DDL, SQL, roles, grants, migraciones, acceso o modificación de bases de datos, despliegue ni operaciones de infraestructura.**

| ID | Resumen | Estado · fecha | Pendientes asociados |
| --- | --- | --- | --- |
| D-6.a | Guard, refresh y recuperación: estado vivo + `sid` + `gv`/`mv`/`uv`; selection token: identidad + `gv`; creación de sesión sella; `/auth/me` hereda | `APROBADA — DISEÑO` · 2026-11-12 | Verificación en el código; puntos fuera de la cadena de autenticación |
| D-6.b | Sellos fijados al crear la sesión (inmutables), la sesión es la autoridad de `gv`/`mv`/`uv`; JWT con `sid`. **D2-T1 no se modifica**: el refresh token sigue guardando `gv` al emitirse (corrección del 2026-11-12: se retira la lectura «por derivación»; suprimir ese requisito exigiría una modificación expresa de D2-T1, no aprobada) | `APROBADA — DISEÑO` · 2026-11-12 | DDL, contrato de API |
| D-6.c | Principio de un lector de aceptación de solo lectura, distinto de `app_auth` y del lector de workers | `APROBADA — DISEÑO` (solo principio) · 2026-11-12 | Nombre y grants (M9) |
| D-6.d | Rechazar access tokens sin `sid`; se activa en la fase 4 de D-4.b | `APROBADA — DISEÑO` · 2026-11-12 | Implementación del orden por fases |
| D-5.a | Revalidación por lote de tenant, perfil, membresía e identidad; pausa reanudable; sin sellos al encolar | `APROBADA — DISEÑO` · 2026-11-12 | Implementación |
| D-5.b | Revalidar el permiso exigido al encolar | `APROBADA — DISEÑO` · 2026-11-12 | |
| D-5.c | Pausa reanudable y automática; cancelación por administrador; indisponibilidad = pausa; eventos | `APROBADA — DISEÑO` · 2026-11-12 | Criterio de elegibilidad del reclamo |
| D-5.d | Regla general para todo trabajo que actúe por un actor | `APROBADA — DISEÑO` · 2026-11-12 | |
| D-5.e | Lector de C-4: solo estado (identidad y membresía), sin versiones | `APROBADA — DISEÑO` · 2026-11-12 | Columnas exactas (M9) |
| D-5.f | Principio `FOR SHARE` sobre el perfil en operaciones sensibles; lista diferida | `APROBADA — DISEÑO` (principio) · 2026-11-12 | Lista de operaciones sensibles |

**P1** deja de depender de un alcance pendiente a nivel de diseño; su verificación en el código y M6/M7 siguen pendientes. K3, K8 y D2-F1 no cambian (H-5 pasó a aprobada en D-7, abajo).

#### Decisiones D-4 y D-7 (J-8; J-9 / H-5) — 2026-11-12

Fuente normativa: [ADR-0043](../decisions/0043-global-identity-and-tenant-memberships.md), apartado «Decisiones D-4 y D-7…».

> **La aprobación de estas decisiones es exclusivamente de diseño. No autoriza implementación, cambios de código, DDL, SQL, roles, grants, migraciones, acceso o modificación de bases de datos, despliegue ni operaciones de infraestructura.**

| ID | Resumen | Estado · fecha | Pendientes asociados |
| --- | --- | --- | --- |
| D-4.a | Objetivo PostgreSQL 16.x, parche mínimo 16.15; 18.x solo compatibilidad futura; sin proveedor ni versión de producción | `APROBADA — DISEÑO` · 2026-11-12 | Proveedor (J-5, K3-B); M6/M7 en 16.15 |
| D-4.b | Orden por fases con usuarios reales (aditivo → emisión de `sid` con tolerancia → migración de refresh heredados → guard exige `sid` y versiones → retirada del refresh antiguo); corte directo permitido antes | `APROBADA — DISEÑO` · 2026-11-12 | Implementación |
| D-4.c | Compatibilidad y rollback: requisitos para K3-A, sin evidencia | `APROBADA — DISEÑO` · 2026-11-12 | K3-B (copias, restauración) |
| D-7.a | Pestaña designada con BroadcastChannel; sin él, renovar solo ante un 401 con vuelo único | `APROBADA — DISEÑO` · 2026-11-12 | **Pendiente de diseño:** cómo se designa la pestaña líder y cómo se resuelven las carreras sin Web Locks; no se afirma que BroadcastChannel reduzca el riesgo ni se aprueba un mecanismo de designación |
| D-7.b | Sin matriz de navegadores; solo degradación | `APROBADA — DISEÑO` · 2026-11-12 | Matriz soportada |
| D-7.c | Verificación multi-pestaña como requisito | `APROBADA — DISEÑO` · 2026-11-12 | Navegador real |

Siguen abiertos: J-6/M11, M6, M7, M9, K3 (dividido), K8 y D2-F1 *(nota de vigencia 2026-11-12: J-6/M11 pasó a aprobado como diseño en D-3, más abajo)*.

#### Decisión D-8 (M9) — 2026-11-12

Fuente normativa: [ADR-0043](../decisions/0043-global-identity-and-tenant-memberships.md), apartado «Decisión D-8…».

> **La aprobación de esta decisión es exclusivamente de diseño. No autoriza implementación, cambios de código, DDL, SQL, roles, grants, migraciones, acceso o modificación de bases de datos, despliegue ni operaciones de infraestructura.**

| ID | Resumen | Estado · fecha | Pendientes asociados |
| --- | --- | --- | --- |
| D-8.a | Método: reglas y matriz conceptual ahora; grants exactos tras verificar en PostgreSQL 16.15 | `APROBADA — DISEÑO` · 2026-11-12 | Entorno desechable y autorización expresa |
| D-8.b | Reglas R1–R7 (denegación por defecto, por columna, sellos inmutables, separación escritura/purga, sin lectura de identidades por mantenimiento, lectores sin escritura, justificación por operación) | `APROBADA — DISEÑO` · 2026-11-12 | |
| D-8.c | Matriz conceptual como mínimo y límite; sin columnas ni privilegio de bloqueo | `APROBADA — DISEÑO` · 2026-11-12 | Privilegio de bloqueo (verificación 1 de D-8.f) |
| D-8.d | Tabla dedicada de eventos de purga, sin FK, misma transacción que la purga | `APROBADA — DISEÑO` · 2026-11-12 | Nombre, DDL; retención (M11; fijada después en D-3: 24 meses; quién elimina esos eventos vencidos sigue abierto, D-3.P2) |
| D-8.e | Evento y purga atómicos; no se purga si el evento falla; migración privilegiada u ordinaria en K3-A | `APROBADA — DISEÑO` · 2026-11-12 | K3-A |
| D-8.f | Siete verificaciones requeridas | `APROBADA — DISEÑO` (requisito) · 2026-11-12 | K3-B, M6, M7 |
| D-8.P1 | **Pendiente de aclaración (M9 / K3-A):** dónde se leen el estado del perfil y `uv`, distinguido de la validación de permisos del perfil en el plano tenant (D-2 M5, D-6.a/c, P2). No se afirma plataforma ni tenant sin evidencia; sin transacciones distribuidas ni cambios a la Arquitectura A; sin permisos nuevos | `PENDIENTE DE DECISIÓN` · 2026-11-12 | M9, K3-A |

Siguen abiertos: J-6/M11, M6, M7, grants exactos de M9, K3, K8 y D2-F1 *(nota de 2026-11-12: J-6/M11 pasó a aprobado como diseño en D-3, abajo)*.

#### Decisión D-3 (J-6 / M11) — 2026-11-12

Fuente normativa: [ADR-0043](../decisions/0043-global-identity-and-tenant-memberships.md), apartado «Decisión D-3…».

> **La aprobación de esta decisión es exclusivamente de diseño. No autoriza implementación, cambios de código, DDL, SQL, roles, grants, migraciones, acceso o modificación de bases de datos, despliegue, activación del borrado real ni operaciones de infraestructura. Tampoco autoriza implementar el Cleanup Worker.**

> **Los plazos son decisiones de ingeniería del diseño, no requisitos legales ni una afirmación de cumplimiento normativo; la política requiere validación legal antes de producción.**

| ID | Resumen | Estado · fecha | Pendientes asociados |
| --- | --- | --- | --- |
| D-3.a | Tres niveles: operativo (ciphertext, J-2: 2 min + 5 min provisionales); forense de sesión (hashes, linaje, sesiones, metadatos; ancla = expiración del último token de la familia); evidencia (eventos de seguridad y de purga, retención propia desde su creación). Invariantes: no purgar antes de expiración + F; eventos interpretables tras la purga; eventos de purga ≥ retención de lo que documentan; plazos = mínimos garantizados; el borrado automático aplica solo a los niveles 1 y 2 (el nivel 3 sigue sujeto a D-3.P1/P2, sin responsable ni mecanismo designado) | `APROBADA — DISEÑO` · 2026-11-12 | DDL, implementación |
| D-3.b | F = 90 días tras expirar el último token; eventos de seguridad = 24 meses; eventos de purga = 24 meses; auditoría general y de plataforma fuera de D-3 | `APROBADA — DISEÑO` · 2026-11-12 | Validación legal; política de auditoría (propuesta no aprobada) |
| D-3.c | Sin IP ni user-agent en eventos de seguridad por defecto (añadirlos exige justificación y revisión de plazos); retención legal: principio de suspender la purga con decisión auditable; supresión de titulares fuera de alcance; cambio de plazos no retroactivo a la baja | `APROBADA — DISEÑO` · 2026-11-12 | Mecanismo, permisos y liberación de la retención legal |
| D-3.d | Primera ejecución en simulación; borrado real con activación explícita y separada; evento de purga en la misma transacción; si falla el evento no se confirma la purga | `APROBADA — DISEÑO` · 2026-11-12 | Implementación del worker (no autorizada) |

**Punto abierto detectado:** la matriz conceptual de D-8.c no da al Cleanup Worker acceso a los eventos de seguridad ni permite borrar eventos de purga, y D-3 exige eliminarlos a los 24 meses. Quién los purga y con qué privilegios queda pendiente en M9/K3-A; D-8 no se modifica.

**Decisión expresa del propietario (2026-11-12): D-8.c NO se amplía; el Cleanup Worker NO recibe permisos adicionales para eliminar eventos de seguridad ni de purga. La contradicción permanece ABIERTA; no se designa responsable ni mecanismo.**

| ID | Pendiente | Estado |
| --- | --- | --- |
| D-3.P1 | Quién elimina los eventos de seguridad vencidos | `PENDIENTE DE DECISIÓN` |
| D-3.P2 | Quién elimina los eventos de purga vencidos | `PENDIENTE DE DECISIÓN` |
| D-3.P3 | Permisos mínimos que requiere esa operación | `PENDIENTE DE DECISIÓN` |
| D-3.P4 | Verificación de su compatibilidad con M9 y PostgreSQL 16.15 | `PENDIENTE DE PRUEBAS` |

Siguen abiertos: M6, M7, grants exactos de M9, verificación en PostgreSQL 16.15, mecanismo de retención legal, validación legal, política de auditoría, K3 (dividido), K8 y D2-F1.

#### Decisión RP-1 — Retirada del registro público de empresas — 2026-11-12

Fuente normativa: addenda de 2026-11-12 de [ADR-0030](../decisions/0030-authentication-foundation.md) y
[ADR-0036](../decisions/0036-tenant-onboarding-and-support.md).

> **La aprobación es exclusivamente de diseño. No autoriza implementación, cambios de código, pruebas, configuración ni despliegue.**

**Nomenclatura:** `RP-1.x` son reglas de esta decisión; `RP-1.Pn` son pendientes abiertos, no decisiones.

| ID | Resumen | Estado · fecha |
| --- | --- | --- |
| RP-1.a | Retirada definitiva de `POST /auth/register` | `APROBADA — DISEÑO` · 2026-11-12 |
| RP-1.b | Invariante de aprovisionamiento (texto en los addenda): ninguna ruta sin autenticar crea empresas, usuarios ni membresías; la aceptación de invitación solo establece la credencial de una identidad pendiente cuya membresía se creó previamente (y abre la sesión inmediata del onboarding) y no es una excepción a esa prohibición | `APROBADA — DISEÑO` · 2026-11-12 |
| RP-1.c | F5-2 y F5-3 se conservan como caracterización de D1; F5-3 no se invierte; F5-4 se sustituirá por una prueba de ruta retirada | `APROBADA — DISEÑO` · 2026-11-12 |
| RP-1.d | **Bloqueo adicional de D2**: se mantiene hasta que (a) `POST /auth/register` haya sido retirado, (b) su retirada haya sido verificada mediante pruebas en un entorno desechable y (c) se haya comprobado que no existe otra ruta pública alternativa de aprovisionamiento no autorizado. Cumplirlas **no desbloquea automáticamente D2**: D2-T7, D2-F1 y los demás pendientes de D2 conservan sus propias condiciones de cierre. D1 y C-1 no son condiciones para resolver este bloqueo adicional | `APROBADA — DISEÑO` · 2026-11-12 |

| ID | Pendiente | Estado |
| --- | --- | --- |
| RP-1.P1 | Implementación de la retirada (controlador, servicio, DTO, frontend) | `PENDIENTE` — no autorizada |
| RP-1.P2 | Helper de pruebas de aprovisionamiento y migración de los archivos que usan `/auth/register` | `PENDIENTE` — no autorizada |
| RP-1.P3 | Sustitución del arranque del administrador QA (`tools/pg-verify/dev-server.ts`) y revisión del demo seed | `PENDIENTE` |
| RP-1.P4 | Documentos `f17-*` con referencias al registro | `PENDIENTE` — fuera de esta unidad |
| RP-1.P5 | Medida transitoria de contención por configuración | **No aprobada ni implementada** |
| RP-1.P6 | Verificación en entorno desechable de la retirada y comprobación de que no existe otra ruta pública de aprovisionamiento no autorizado (condiciones (b) y (c) de RP-1.d) | `PENDIENTE DE PRUEBAS` |

**No verificado:** el comportamiento en ejecución del endpoint, los resultados de la suite F5, PostgreSQL 16.15 y cualquier contención.
**Riesgo residual:** D1/C-1 (`ACCEPTED_RISK`), la rama de identidad activa del onboarding y la ausencia de verificación de propiedad de
identificadores nuevos. No cambian FASE 19, que no está completa, ni F19-RBAC-001/003, que siguen abiertos.

*[Actualización 2026-12-16: RP-1.P1, P2, P3 y P6 **implementados y verificados**. La ruta responde 404 (F5-4); el helper es
`apps/api/test/provision-tenant.ts`; `dev-server.ts` imprime los pasos fuera de banda; el demo seed ya creaba su empresa fuera de
HTTP y no cambia. El barrido de controladores no encontró otra ruta pública que cree empresas, usuarios o membresías (la
aceptación de invitación solo fija la credencial). RP-1.P4: los documentos `f17-*` son instantáneas históricas y la página
`/register` ya no existe. RP-1.P5 pierde objeto. F19-RBAC-001/003 quedan `fixed-verified`. Véase la sección L.]*

### Trabajo futuro — automatización de invitaciones por n8n (aplazada)

**Decisión expresa del propietario, 2026-11-11:** la entrega de invitaciones es **manual por ahora**
([ADR-0043](../decisions/0043-global-identity-and-tenant-memberships.md), D4). Queda como trabajo futuro
(`FUTURE_WORK`), sin diseño ni fecha, y **no** es requisito de la etapa actual:

- envío automático de invitaciones por correo mediante n8n;
- integración de eventos Outbox para notificar la creación de invitaciones;
- comunicación autenticada entre n8n y la API;
- recuperación autorizada del enlace y determinación del destinatario;
- resolución de C-5 y C-6 y de los detalles técnicos que requiera esa integración.

Deberá respetar la misma invitación y las mismas garantías del flujo manual, y no creará una invitación
nueva por reintento. Elementos relacionados: C-5, C-6, T1 y la fila del destinatario del correo; la fila
C-4 no se modificó. No afecta a las notificaciones comerciales de Telegram, que son independientes.

### F19 relacionados (definiciones comunicadas por el propietario; no documentadas de otro modo)

| Hallazgo | Estado en este registro |
| --- | --- |
| F19-RBAC-001, 003 | Abiertos. El registro público contradice el diseño aprobado (solo SuperAdmin crea empresas; invitación para el administrador inicial) *[Nota 2026-11-12: retirada de `POST /auth/register` aprobada como diseño (addenda de ADR-0030/ADR-0036); implementación pendiente; siguen abiertos]* |
| F19-RBAC-002 | **Cerrado como hallazgo de seguridad por comportamiento autorizado, por decisión expresa del propietario (2026-11-11):** D1 autoriza la vinculación unilateral de identidades globales existentes, por lo que ese comportamiento no constituye por sí mismo una vulnerabilidad de autorización. Cierre por **reclasificación**, no por corrección de código ni pruebas ejecutadas. Conserva riesgos a gestionar, que siguen abiertos: C-1 (`ACCEPTED_RISK`; controles compensatorios pendientes de implementación y verificación), C-8, auditoría de la vinculación (D1) y límites/auditoría de la búsqueda por identificador (D5). Ver ADR-0043 |
| F19-RBAC-004, 005, 006, 007 | Abiertos; sin cambios por esta documentación |
| F19-MASS-001 | Abierto; ver T11 |

Salvo la reclasificación expresa de F19-RBAC-002 por decisión del propietario, ningún hallazgo F19 se
cierra por diseño ni por este documento; cerrarlos requiere implementación y pruebas ejecutadas.
FASE 19 sigue sin estar completa.

## K. Pre-deployment conditions

### PREDEPLOY-01 *(new, 2026-12-10 — `open`)*

- **Status:** `open`.
- «Condición previa a cualquier despliegue real, incluidos staging y piloto, fijada por el owner `[C]`; detalle fuera del repositorio. No es una dispensa ni modifica los criterios de FASE 19 o FASE 20.»
- **Regla de cierre (owner `[C]`, 2026-12-10):** «PREDEPLOY-01 solo podrá cerrarse mediante declaración expresa del propietario, una vez verificadas las condiciones previas al despliegue. El cierre de otros pendientes, riesgos o fases no implica su cierre ni constituye una dispensa.»
- **Related items (link added 2026-12-11 at the owner's instruction `[C]`; no independent primary evidence is preserved):**
  - **P-C**, **P-D (integrity)** and **P-D (information exposure)** — see the owner risk acceptance of 2026-12-10 in `WSR-H6-LOCATION-SCOPE` and the note of that date in [ADR-0044](../decisions/0044-stock-reads-respect-location-scope.md): each stays `open` and not fixed, and ADR-0044 declares its correction (for the exposure aspect, correction or resolution) mandatory before any real deployment, including staging and pilot. The `ACCEPTED_RISK` of each covers **publication only**, never deployment.
  - **U-R2** — related: its technical closure criterion is met only within the limits recorded in `WSR-H6-LOCATION-SCOPE` (one local run, not CI, not the full suite). That closure is not a pre-deployment clearance and does not close this entry.
  - This link changes no status, extends no acceptance, closes nothing and lifts neither the restriction of [ADR-0036](../decisions/0036-tenant-onboarding-and-support.md) nor any FASE 19 or FASE 20 criterion.

## L. Cierre técnico de FASE 19 (2026-12-16)

**Decisión.** El 2026-12-16 el propietario aprobó en la sesión de trabajo `[C]` un paquete de decisiones para cerrar FASE 19 y
autorizó implementarlo, probarlo en PostgreSQL desechable y hacer commit, **sin push**. Las decisiones normativas quedaron en
[ADR-0044](../decisions/0044-stock-reads-respect-location-scope.md) (addendum 2026-12-16),
[ADR-0032](../decisions/0032-platform-admin-authentication.md) (addendum 2026-12-16),
[ADR-0043](../decisions/0043-global-identity-and-tenant-memberships.md), [ADR-0036](../decisions/0036-tenant-onboarding-and-support.md)
y [ADR-0040](../decisions/0040-seller-scope-for-order-derived-operations.md) (notas 2026-12-16). Esta sección es el hogar de su
estado y de su evidencia. **Niveles** ([f19-closure-plan.md](f19-closure-plan.md) §2): C, P y E se cumplen para lo que aquí figura
como `fixed-verified`. **F, el cierre formal de FASE 19, es una declaración del propietario y no se infiere de esta sección: el propietario la declaró el 2026-12-17 `[C]`, sin comunicar condiciones adicionales.** Los pendientes `deferred` de L.1 siguen abiertos para FASE 20+.

### L.1 Estado de cada pendiente

| Pendiente | Decisión 2026-12-16 | Estado |
| --- | --- | --- |
| `F19-PLATFORM-ADMIN-STATUS` y baja de administradores (B1) | Se ratifica el remedio ya comprometido (`f27ab35..afaab5f`, addenda de ADR-0032 del 2026-12-15) | `fixed-verified` |
| `P-C`, su subhallazgo de replay previo a la autorización y el hash de `receive` (B2) | Opción A de idempotencia; el hash incluye transferencia y actor; replay solo tras autorizar y reconstruido; filas heredadas nunca se reproducen (409 hasta caducar); claves caducadas ignoradas | `fixed-verified`; el `ACCEPTED_RISK` de publicación pierde objeto |
| 409 previo a la autorización en `prepare`, `dispatch`, `receive` (B2) | Autorizar antes de cualquier comprobación de estado | `fixed-verified` |
| `P-D` integridad y exposición, `approve` y `cancel` (B3) | Exigen acceso al origen; si no, 404 | `fixed-verified`; el `ACCEPTED_RISK` pierde objeto |
| `P-B` | Extremo equivocado o invisible → 404 | `fixed-verified` |
| `P-A` | Id del extremo invisible → `null`; se conserva `items[]`; código, actores y notas solo con el origen visible | `fixed-verified` |
| `WSR-H6-LOCATION-SCOPE`, superficies `WSR-H6-D1` (B7) | Superficies 1, 2, 3, 4, 5, 8, 10 y 11 (inventario en el addendum de ADR-0044) | `fixed-verified` para D1. `WSR-H6-D2` y `P-E` **fuera de FASE 19**, sin cambios |
| `D2-F1` / `D2-T7` (B4) | Corrección provisional: reclamación atómica y condicional; la perdedora se rechaza y revoca las sesiones del usuario | corrección provisional `fixed-verified`; la arquitectura A sigue `IMPLEMENTATION_PENDING` (FASE 20+) |
| `RP-1` (`POST /auth/register`), `F19-RBAC-001`, `F19-RBAC-003` | Retirada ahora; helper de pruebas; arranque QA sin registro público | `fixed-verified` (F5-4: 404). La suite `register-abuse-characterization` se eliminó, como exigía su propia nota de ciclo de vida, y F5 volvió al perfil base |
| `FINDING-APR-REQUEST-LOCATION-SCOPE` | `request` (incluido `newPrice`) y `cancel` de pedidos exigen la ubicación del pedido; 404 | `fixed-verified` |
| `FINDING-APR-NEWPRICE-ROLLBACK`, `FINDING-APR-RESOLVE-ORDER-STATUS` | Su corrección del 2026-12-03 se valida dentro de la ejecución completa | `fixed-verified` (las suites de ventas y aprobaciones pasan en la ejecución completa) |
| F6-APR H3 (sin suelo duro por defecto), H4 (auditoría *best-effort*), H6 (permiso `.approve` plano) | **Diferidos con decisión escrita**: son endurecimiento de diseño, no rupturas de aislamiento. H1 ya limita las aprobaciones por ubicación. H4 es una convención compartida por unos diez servicios que corresponde a la política de auditoría, aún abierta | `deferred` (FASE 20+) |
| `IMG-H3…H6`, `H11` | **Descartados con nota**: no tienen origen, texto ni alcance en ningún documento; si reaparece su definición, se registran como nuevos | `discarded` |
| ADR-0043 `D2`, `D3`, `D4` | Fuera de FASE 19 | `deferred` (FASE 20+) |
| `H-UUID` (B5) | Verificación sobre el árbol final | `fixed-verified` (`isolation-self-modification-uuid-case`, `platform-support-uuid`) |
| `GAP-F19-RLS-IDOR-DEPTH`, suites `rls-update-check` / `rls-select-delete-check` (B6) | Ejecutadas en el arnés aislado (emulación: login `f19_admin` creado solo en el clúster desechable del arnés, no en el servidor F19) | `fixed-verified` dentro de esos límites |
| `PG-VERIFY-FULL-RUN` | Ejecución completa sobre el árbol final | véase L.2; la ejecución sobre el commit final se anota en L.3 |

### L.2 Observaciones de la sección 3.5 de `f19-closure-plan.md` — clasificadas

| Área | Resultado | Decisión |
| --- | --- | --- |
| Autorización de la asignación de ubicaciones | Exige `core.users.locations.manage` (plantilla Administrador), valida que cada ubicación sea del tenant y se audita. Quien tiene el permiso puede asignarse ubicaciones a sí mismo: el permiso **es** el control del alcance | por diseño; sin cambio |
| Limitación de intentos y proxy | Limitador por `ip:email` en login, `select-tenant` y aceptación de invitaciones; el alta pública ya no existe. Sin `trustProxy` | límite de despliegue → `PREDEPLOY-01` |
| CSRF en rutas con cookie | Guard global; solo están exentas las rutas marcadas `@SkipCsrf()` | sin hallazgo |
| Guard de permisos en rutas sin decorador | Barrido de los controladores: solo `GET /auth/me`, `GET /tenant`, `GET /tenant/logo` y `GET /qr-codes/resolve/:code` no declaran permiso; todos son lecturas propias del usuario o del tenant | sin hallazgo |
| Atributos del rol de aplicación frente a RLS | Comprobado en ejecución: `app_tenant` tiene `rolbypassrls = false` (`transfers-location-authorization`) | sin hallazgo |
| Concurrencia de `receive` con la misma clave | Bloqueo antes de buscar la clave; prueba concurrente con un solo recibo | corregido (`fixed-verified`) |

### L.3 Evidencia

Todas las ejecuciones son del asistente, en Windows, contra PostgreSQL **16.15 desechable** (`pg-verify verify` en modo externo,
puerto 55491; arnés RLS en su propio clúster, puerto 55481). **Nunca contra la base protegida.** La salida completa está fuera del
repositorio, en `C:/saas-inventory-f19-evidence-closure/`.

| Ejecución | Árbol | Resultado |
| --- | --- | --- |
| `full-rp1-b4-1.out.txt` (verify completo) | `1bf9837` + cambios sin commitear (todo menos el arreglo de pedidos y aprobaciones) | paralelo **84/84 archivos, 1583/1583 pruebas**; serie **4/4, 32/32**; `COMPLETED`, `Failures recorded: 0`, exit 0 |
| `iter-apr-loc-1.out.txt` (filtrado: ventas, aprobaciones, alcance de pedidos) | ídem + arreglo de pedidos y aprobaciones | **11/11, 136/136**, exit 0 |
| `iter-d1-fix-1/2.out.txt` | arreglos de D1 | 6 archivos y 50 pruebas, más ISO-SUP 3/3 |
| `rls-baseline-final-1/` (arnés, `--baseline-only`) | ídem | suites base **664/664**; F19-only **184 pasadas, 48 omitidas por sus propias condiciones, 0 fallos**; limpieza `verified` |
| Unitarias, lint y typecheck (`apps/api`, `apps/web`, `tools/pg-verify`) | ídem | API: `src/auth` 102/102, `src/sales` 159/159, `src/reports` 157/157, transferencias 42/42; web: 138 archivos, 1040/1040; `pg-verify`: 615/615; lint y typecheck con exit 0 |

**Commits** (locales, sin push): `e2806a6` (documentación B0 y decisiones del 2026-12-10/11/15), `3503697` (ADR-0044 P-A…P-D,
idempotencia de `receive` y superficies `WSR-H6-D1`), `8e1f548` (web: campos enmascarados), `eeab8aa` (D2-F1 provisional),
`5885c8a` (RP-1), `284f037` (prueba de concurrencia del refresh), `2afcc7d` (alcance de ubicación en escrituras de pedidos) y el
commit documental que registra esta sección.

**Ejecución sobre el commit final `63d9544`** (árbol limpio; salida en la misma carpeta, `final-*`):

| Comprobación | Resultado |
| --- | --- |
| `pg-verify verify` completo (`final-verify.out.txt`) | paralelo **85/85 archivos, 1585/1585 pruebas**; serie **4/4, 32/32**; `COMPLETED`, `Failures recorded: 0`, exit 0 |
| Arnés RLS `--baseline-only` (`rls-baseline-final-commit/`) | base **664/664**; F19-only **184 pasadas, 48 omitidas, 0 fallos**; limpieza `verified` |
| `pnpm lint`, `pnpm typecheck` (7 paquetes) | exit 0 |
| Unitarias | `apps/api` **2000/2000** (`final-unit-api-rerun.out.txt`); `apps/web` **1040/1040**; `pg-verify` **615/615**; `database` 65/65; `config`, `shared` y `types` en verde |

Nota sobre las unitarias: la primera pasada de `pnpm test` (`final-unit.out.txt`), lanzada **a la vez** que el verify completo,
tuvo 2 timeouts de 5 s en `test/database/target-guard-wiring.spec.ts`, un archivo que este trabajo no tocó. Turbo detuvo además
las tareas de `web` y `pg-verify`. Repetidas sin esa carga, `apps/api` dio 2000/2000 y `web` y `pg-verify` pasaron completas. Se
interpreta como una sensibilidad a la carga `[INF]`, no como un fallo de código; queda anotada.

**Correcciones encontradas por las propias pruebas** (para que conste): (1) en el Kardex y los movimientos, el código de la
transferencia se decidía con el alcance **ya filtrado** por `locationId`, así que un lector que ve ambos extremos lo perdía al mirar
el destino. Se decide ahora con el alcance completo del lector. (2) Tres pruebas de caracterización fijaban el comportamiento
anterior a P4 (ISO-LED-19, ISO-SUP-30, ISO-LED-21) y se actualizaron al contrato aprobado.

**Límites:** no es CI ni GitHub Actions; es una sola ejecución por suite. La interfaz web no se probó en un navegador. La
arquitectura A de D2-F1, `WSR-H6-D2`, P-E y los pendientes diferidos de L.1 siguen abiertos fuera de FASE 19. `PREDEPLOY-01`
sigue abierto.
