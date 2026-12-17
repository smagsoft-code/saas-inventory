# Architecture Decision Records (ADRs)

An ADR is a short document that records a significant architectural decision: the context that
forced it, the decision itself, the alternatives considered, and the consequences of choosing it.

## Why we use them

- They give future contributors (human or Claude Code) the *why* behind a decision, not just the *what*.
- They prevent re-litigating settled decisions without new information.
- They create an audit trail for decisions that affect security, multi-tenancy, or data integrity.

## When to write one

An ADR is warranted when a decision:

- Changes the approved architecture or stack (see [CLAUDE.md](../../CLAUDE.md)).
- Affects multi-tenancy, security, or data model boundaries.
- Introduces a new external dependency or infrastructure component.
- Would be expensive to reverse later.

Routine implementation choices within an already-approved design do not need an ADR.

## Format

Each ADR lives in this directory as `NNNN-short-title.md` (four-digit sequence number) and covers:

1. **Status** — proposed / accepted / superseded.
2. **Context** — the problem and constraints.
3. **Decision** — what was decided.
4. **Alternatives considered** — and why they were rejected.
5. **Consequences** — trade-offs, follow-up work, risks.

## Index

| ADR | Title | Status |
| --- | --- | --- |
| [0001](0001-modular-monolith.md) | Modular Monolith over Microservices | Accepted |
| [0002](0002-postgresql.md) | PostgreSQL as the Primary Database | Accepted |
| [0003](0003-single-database-multi-tenant.md) | Single Database, Multi-Tenant | Accepted |
| [0004](0004-tenant-isolation-strategy.md) | Tenant Isolation Strategy | Accepted (RLS timing resolved in Prompt 02) |
| [0005](0005-rest-api.md) | REST API (not GraphQL) | Accepted |
| [0006](0006-nextjs.md) | Next.js for the Web Frontend | Accepted |
| [0007](0007-nestjs.md) | NestJS for the Backend | Accepted |
| [0008](0008-drizzle-orm.md) | Drizzle ORM | Accepted |
| [0009](0009-rbac-permissions.md) | RBAC with Granular, Toggleable Permissions | Accepted |
| [0010](0010-outbox-pattern.md) | Transactional Outbox Pattern for Domain Events | Accepted — addendum: [ADR-0043](0043-global-identity-and-tenant-memberships.md) |
| [0011](0011-n8n-external-automation.md) | n8n as an External, Decoupled Automation Layer | Accepted — addendum: [ADR-0043](0043-global-identity-and-tenant-memberships.md) |
| [0012](0012-telegram-through-n8n.md) | Telegram Notifications Exclusively Through n8n | Accepted — addendum: [ADR-0043](0043-global-identity-and-tenant-memberships.md) |
| [0013](0013-docker-deployment.md) | Docker-based Deployment | Accepted (hosting provider pending) |
| [0014](0014-demo-tenant-strategy.md) | Demo Tenant Strategy | Accepted (reset mechanism resolved in Prompt 02, cadence pending) |
| [0015](0015-audit-log.md) | Audit Log | Accepted |
| [0016](0016-uuid-identifier-strategy.md) | UUIDv7 Primary Keys, Generated in the Application | Accepted |
| [0017](0017-product-variant-attribute-model.md) | Product Model — Hybrid Relational + JSONB, Product/Variant Split | Accepted |
| [0018](0018-tenant-aware-referential-integrity.md) | Tenant-Aware Referential Integrity (Composite Foreign Keys) | Accepted |
| [0019](0019-suppliers-ownership.md) | Suppliers as a CATALOG-Owned Reference Entity | Accepted |
| [0020](0020-multi-location-inventory-transfers.md) | Multi-Location Inventory Transfers and In-Transit Representation | Accepted |
| [0021](0021-sales-returns-disposition.md) | Sales Returns and Disposition via Non-Sellable Locations | Accepted |
| [0022](0022-pricing-tiers-and-discount-approval.md) | Three-Tier Pricing, Price History, and Exceptional-Discount Approval | Accepted — amended 2026-10-05 (trigger `base_price`), 2026-10-26 (no separation-of-duties block on resolving a request) and 2026-12-03 (`newPrice` contract of `POST /price-approvals`) |
| [0023](0023-document-type-and-external-invoicing.md) | Document Type Selection (Invoice / Sales Note) and the External-Invoicing Boundary | Accepted |
| [0024](0024-location-scoped-authorization.md) | Location-Scoped Authorization as an RBAC Extension | Accepted |
| [0025](0025-flutter-for-mobile.md) | Flutter for Mobile Applications | Accepted |
| [0026](0026-dynamic-attribute-system.md) | Dynamic Attribute System (`attribute_definitions`, `category_attributes`) | Accepted |
| [0027](0027-staged-excel-import-pipeline.md) | Staged Excel Import Pipeline | Accepted |
| [0028](0028-field-level-price-authorization.md) | Field-Level Authorization for `cost` and `min_price` | Accepted |
| [0029](0029-import-worker-separation.md) | Import Worker as a Separate Process from the Event Processor | Accepted |
| [0030](0030-authentication-foundation.md) | Authentication Foundation — Session Transport, Token Model, and Login/Registration Contract | Accepted — the tenant-slug login is superseded by [ADR-0033](0033-global-identity-tenant-memberships.md); addenda of 2026-11-11 and 2026-11-12 (public company registration retirement, design only): [ADR-0043](0043-global-identity-and-tenant-memberships.md); Addendum of 2026-12-16 in ADR-0036: the retirement is implemented (RP-1, `POST /auth/register` answers 404). |
| [0031](0031-role-assignment-escalation-prevention.md) | Role-Assignment Authorization and Self-Escalation Prevention | Accepted — addendum: [ADR-0043](0043-global-identity-and-tenant-memberships.md) |
| [0032](0032-platform-admin-authentication.md) | Platform-Admin (SuperAdmin) Authentication | Accepted; Addendum 2026-12-16: the B1 remedy (2026-12-15 addenda) ratified and verified. |
| [0033](0033-global-identity-tenant-memberships.md) | Global Identity + Tenant Memberships (database layer) | Accepted — addendum: [ADR-0043](0043-global-identity-and-tenant-memberships.md) |
| [0034](0034-role-permission-self-escalation-prevention.md) | Role-Permission Self-Escalation Prevention | Accepted — addendum: [ADR-0043](0043-global-identity-and-tenant-memberships.md) |
| [0035](0035-location-scope-deny-by-default.md) | Location-Scoped Authorization Defaults to Deny, with a Founding-Administrador Exception | Accepted |
| [0036](0036-tenant-onboarding-and-support.md) | Tenant Onboarding (No SuperAdmin-Set Password) and Tenant Support (Audited, Non-Impersonating Access) | Accepted — amendment: per-read audit of the support read-through (FASE 19); addenda of 2026-11-11 and 2026-11-12: [ADR-0043](0043-global-identity-and-tenant-memberships.md); Note 2026-12-16: RP-1 implemented — public company registration retired. |
| [0037](0037-inventory-moving-average-cost.md) | Inventory Costing — Weighted-Average, Computed Never Stored | Accepted |
| [0038](0038-order-pdf-export.md) | Order PDF Export — Browser Print Now, Server-Side Generation Deferred | Accepted |
| [0039](0039-mvp-scope-serialized-lot-sales.md) | MVP Scope — Serialized and Lot-Tracked Variants Are Not Sellable | Accepted |
| [0040](0040-seller-scope-for-order-derived-operations.md) | Seller Scope for Order-Derived Operations and Reads | Accepted — amended 2026-11-06 (F6-H1: price approvals follow the user's assigned locations); Amendment 2026-12-16: order writes (`POST /price-approvals`, order `cancel`) follow the order location. |
| [0041](0041-migration-identity-and-history-integrity.md) | Migration Identity, History Integrity and Data Migrations under RLS | Proposed (snapshot, pure checks, the migration wrapper and the SQL/RLS linter implemented; verified on disposable 16.15 clusters only; wrapper-bypass paths and PL/pgSQL analysis limits remain open) |
| [0042](0042-readonly-qa-diagnostic-role.md) | A read-only, tenant-pinned PostgreSQL role for diagnosing the QA tenant | Proposed (migration `0051` prepared and tested on a disposable PostgreSQL; **not applied** anywhere) — review B4.11.2 and amendment B4.11.3 (2026-10-30, still Proposed) |
| [0043](0043-global-identity-and-tenant-memberships.md) | Identidad global, membresías por empresa y ciclo de vida de credenciales (D1–D5) | Aprobado funcionalmente — **implementación pendiente**; Note 2026-12-16: D2-F1 interim atomic refresh claim implemented; D2, D3 and D4 moved to FASE 20+. |
| [0044](0044-stock-reads-respect-location-scope.md) | Stock Reads Respect the User's Authorized Location Scope; Inventory Truth Is Tenant-Wide, Visibility Is Not | Accepted — policy approved; implementation partial (I1, I2 and I3 committed locally; also U-R1, `0ff8741`, and U-R2 Unit A, `4f04e83`, the implementation of support tenant-wide reads). Execution evidence is limited: the U-R2 closure run (2026-12-09, one local run, not CI, not the full suite) used the tree of `f429142` plus the two test files later committed as `0bdd693`; `4f04e83` and `0bdd693` are the code and the tests it exercised, not verifications by themselves. It covers only `GET /inventory/balances` (list and `/:id`) and `GET /reports/movements-summary`; it was not run on `6b82ba2`, `b34bec3` or `b0f7a3e` (reference HEAD of this index: `b0f7a3e`). U-R1 has no evidence of its own recorded beyond unit level; Addendum 2026-12-16: P-A…P-D decided and implemented; `WSR-H6-D1` surfaces resolved and verified (WSR-H6-D2 and P-E out of FASE 19). |

ADRs 0001–0015 were produced in Prompt 01 (architecture phase) alongside
[docs/architecture/](../architecture/) and [docs/security/threat-model.md](../security/threat-model.md).
ADRs 0016–0019 were produced in Prompt 02 (database design phase), which also resolved the RLS-timing
and demo-reset-mechanism pending items on 0004 and 0014 — see
[docs/architecture/database.md](../architecture/database.md). ADRs 0020–0024 were produced in
Prompt 02-A (an audit/extension pass over the Prompt 02 design), which also revised `product_variants`'
single `price` column into three tiers (`max_price`/`base_price`/`min_price`) — see
[discrepancy #5](../architecture/database.md#discrepancies-found-and-how-they-were-resolved) in
`database.md`. ADRs 0025–0027 were produced in Prompt 02-B, which closed the dynamic per-tenant/
per-category product attribute system governing Prompt 02's `attributes` JSONB columns, the staged
Excel import pipeline (adding the `INITIAL_STOCK` movement type), and the mobile architecture — see
[docs/architecture/mobile.md](../architecture/mobile.md) and
[discrepancies #7–8](../architecture/database.md#discrepancies-found-and-how-they-were-resolved) in
`database.md`. ADRs 0028–0029 were produced in Prompt 02-D, a controlled correction pass closing the
required (HIGH) findings from the Prompt 02-C consistency audit — see
[discrepancies #9–13](../architecture/database.md#discrepancies-found-and-how-they-were-resolved) in
`database.md`. That pass also standardized every Prompt 02-A/02-B enum/status value to lowercase (no
new ADR — a `CHECK`-list content correction, not a mechanism change) and corrected the
`INITIAL_STOCK`/`ADJUSTMENT_IN` mapping in [ADR-0027](0027-staged-excel-import-pipeline.md)'s design
without reopening that ADR's core decision. ADR-0030 was produced in Prompt 04 (authentication),
which also resolved the web session-transport `PENDING DECISION` on
[frontend.md](../architecture/frontend.md#authentication-and-route-protection) and the
refresh-token-storage `PENDING DECISION` on
[security.md](../architecture/security.md#authentication). ADR-0031 was produced in Prompt 05-A
(tenant/user/role administration), fixing the role-assignment authorization rule
(`core.roles.assign`, unconditional self-role/status block) that RBAC's permission mechanism
([ADR-0009](0009-rbac-permissions.md)) never itself defined. ADR-0032 was produced in FASE 11
(ADMINISTRATION — tenant configuration and system-level administration), closing the
platform-admin (SuperAdmin) authentication mechanism ADR-0030/Prompt 04 deliberately left
unbuilt — see [modules.md#administration](../architecture/modules.md#administration). ADR-0033 was
produced in 016-B (database layer for global identity + tenant memberships), following the
016-AUDIT/016-A audit and architectural-design pass over FASE 16's `tenantSlug`-based login — see
[database.md#global-identity-and-tenant-memberships](../architecture/database.md#global-identity-and-tenant-memberships).
ADR-0034 and ADR-0035 were produced in the ROLES/ALCANCE block (custom-role CRUD and
location-scope UX), closing a self-escalation gap RBAC's permission-editing surface left open and
revising ADR-0024's zero-assignment default from unrestricted to deny-by-default (with a narrow,
named exception for the tenant's founding Administrador role) — see
[f17-gaps.md#gap-role-crud](../architecture/frontend/f17-gaps.md). ADR-0036 was produced in the
TENANT ONBOARDING + TENANT SUPPORT block, closing `GAP-SA-CREATE-TENANT` and resolving
`GAP-SA-IMPERSONATION` — see
[f17-super-admin.md](../architecture/frontend/f17-super-admin.md). ADR-0037 was produced for the
Inventario/Kardex block, resolving `GAP-COST`
([data-gaps.md](../architecture/reporting/data-gaps.md)) — a weighted-average costing engine
(`apps/api/src/inventory/kardex/kardex-costing.ts`) feeding the new `GET /reports/kardex` endpoint.
ADR-0041 (**Proposed**) was produced by the 2026-10-28 migration-safety analysis: which database role runs a migration, how the
Drizzle history is validated before it is trusted, and how data migrations behave under row-level security. Its snapshot
reconciliation, the pure checks (delivery 2a) and the migration wrapper in `migrate.ts` (delivery 2b, D-7.2) are implemented and were exercised
only on disposable PostgreSQL 16.15 clusters. The SQL/RLS linter (D-8D) is also implemented, within the documented limits (PL/pgSQL and dynamic SQL cannot be analysed; paths that bypass the wrapper and historical RLS windows remain open) — see
[migration-integrity.md](../architecture/migration-integrity.md).

ADR-0043 consolida las decisiones funcionales D1–D5 aprobadas por el propietario (vinculación directa de empleados y
directorio por empresa, restablecimiento global de contraseña con el riesgo aceptado C-1, revisión de membresías heredadas
ambiguas, invitación inicial del administrador entregada manualmente por el SuperAdmin —la automatización por n8n queda
aplazada como trabajo futuro— e identificador global). Es la **fuente normativa** de esas
decisiones; los ADR 0010, 0011, 0012, 0030, 0031, 0033, 0034 y 0036 llevan un *addendum* que remite a él y conservan su texto
histórico. Es un documento de diseño: **ninguna** de sus decisiones está implementada ni verificada en ejecución.

ADR-0044 recoge la política aprobada por el propietario para el hallazgo `WSR-H6`: las lecturas de existencias con `inventory.view`
respetan el alcance de ubicación del usuario (la verdad del inventario sigue siendo tenant-wide; la visibilidad no). Aclara ADR-0040
y completa la semántica de lectura que ADR-0024 no definió, sin editarlos. **La política está aprobada y su implementación es parcial**
(I1, I2 e I3, y también U-R1, `0ff8741`, y U-R2 unidad A, `4f04e83`, están comprometidos localmente; I1–I3 tenían evidencia unitaria
solamente al registrarse I3; el resto de las superficies sigue pendiente); las entregas `WSR-H6-D1` y `WSR-H6-D2` y las cuestiones pendientes P-A–P-E se detallan en el propio ADR.
*Actualización del 2026-12-09, anotada el 2026-12-10:* el cierre técnico de U-R2 es `VERIFICADO` **solo** para `GET /inventory/balances`
(lista y `/:id`) y `GET /reports/movements-summary`, y solo en los casos ejecutados: una ejecución local sobre `f429142` más los dos
archivos de pruebas después comprometidos en `0bdd693` (esos commits son el código y las pruebas ejercitados, no verificaciones por sí
mismos), sin CI ni suite completa. **No hay evidencia equivalente sobre `6b82ba2`, `b34bec3` ni `b0f7a3e`.** Límites en el [registro de pendientes](../roadmap/pending-register.md), entrada `WSR-H6-LOCATION-SCOPE`.

**Nota sobre las columnas de estado (2026-11-25).** Las celdas de estado de los ADR 0022, 0030, 0036, 0040 y 0042 citan ahora las enmiendas/addenda cuyo encabezado existe en el propio ADR (comprobado por lectura de sus títulos); el contenido de los ADR no se modificó. **Relación ADR-0043 / ADR-0033 — `NO VERIFICADO`:** el índice llama "addendum" a ADR-0043 respecto de ADR-0033, y ADR-0043 se declara fuente normativa de D1–D5; **no se ha determinado** (pendiente de leer ambos textos completos) hasta dónde llega esa prevalencia sobre ADR-0033, por lo que este índice no afirma que un ADR prevalezca sobre otro fuera de lo que cada texto dice de sí mismo. **No existe ADR** sobre observabilidad (FASE 20) ni sobre la prueba integral de QA: son temas del roadmap (`docs/roadmap/roadmap.md`), no decisiones de arquitectura registradas.
