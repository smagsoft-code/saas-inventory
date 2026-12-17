# CLAUDE.md

This file is the technical contract for any work Claude Code performs in this repository.
It takes precedence over convenience or speed. If a request conflicts with this file, flag the
conflict and propose an ADR (see [docs/decisions/](docs/decisions/)) instead of silently deviating.

## 7.1 Objective

SaaS Inventory is a multi-tenant inventory management platform. It is initially aimed at
businesses selling white goods, furniture, appliances, and similar physical products, but the
architecture must stay generic enough to support any product/category later — no design should
hard-code assumptions specific to the initial verticals.

## 7.2 Architecture

```text
Next.js (Web) / future Mobile
        ↓
     REST API
        ↓
     NestJS
        ↓
 Domain / Application layer
        ↓
    Drizzle ORM
        ↓
   PostgreSQL
```

Web and mobile clients never access PostgreSQL directly. All business operations go through the
REST API. The backend is the only component with database credentials.

Detailed design lives in [docs/architecture/](docs/architecture/) (start at
[system-overview.md](docs/architecture/system-overview.md)), with the reasoning behind each major
choice recorded in [docs/decisions/](docs/decisions/). This section (§7.2–§7.9) states the binding
rules; those documents explain the *why* and the parts still open (`PENDING DECISION`).

## 7.3 Multi-tenancy

- All data belonging to a company must be isolated by tenant.
- A client can never freely choose which tenant it operates on — the tenant is derived from the
  authenticated context (never from a client-supplied header/body/query param taken at face value).
- Authorization is checked in the backend, not the frontend.
- The data-access layer must enforce tenant isolation, not just the service layer.
- PostgreSQL Row-Level Security (RLS) is implemented and active from the first migration
  (Prompt 03) — see [docs/architecture/database.md#row-level-security](docs/architecture/database.md#row-level-security).
  It is a defense-in-depth backstop, not a replacement for the guard/repository-layer checks
  above.

## 7.4 Security

- Never store secrets in the frontend.
- Never send database credentials to the frontend.
- Never access PostgreSQL directly from the frontend.
- Never commit secrets to Git.
- Never trust data coming from the client — validate everything server-side.
- Validate all inputs (DTOs + validation pipes).
- Validate authorization in the backend for every request.
- Actively guard against cross-tenant access (a valid session for tenant A must never read/write
  tenant B's data).
- Use database transactions for operations that require atomicity.
- Never log secrets or credentials.
- Never use real data in tests.
- Never use real credentials in the DEMO environment.
- The backend never talks to Telegram directly and never stores a Telegram bot token — that
  integration is owned entirely by n8n (`Backend → Outbox/Webhook → n8n → Telegram`).

## 7.5 Backend

- Controllers stay thin — they parse/validate input and delegate, no business logic inline.
- Business logic lives in services, not controllers.
- Services are decoupled from transport concerns (HTTP-specific types stay out of services).
- All inputs use DTOs with class-validator decorators.
- Repository/data-access is a separate layer from services when the domain warrants it.
- Errors are handled centrally (a global exception filter), not ad hoc per controller.
- Logs are structured and never contain secrets or full request bodies with sensitive fields.
- Every endpoint is documented via OpenAPI (NestJS Swagger module).

## 7.6 Frontend

- Components are reusable; shared UI logic is not duplicated across pages.
- No secrets, API keys, or credentials live in frontend code or bundles.
- The frontend never enforces authorization on its own — it reflects what the API allows but the
  API is the actual authority.
- The API is the only source of truth for business operations; the frontend does not compute
  business logic that belongs server-side.
- Every data-driven view handles loading, error, and empty states explicitly.
- UI is accessible (semantic HTML, labeled controls, keyboard navigation) and responsive.

## 7.7 Database

- Every schema change is a new, versioned Drizzle migration.
- An applied migration is never edited — a later change is a new migration.
- Constraints (NOT NULL, foreign keys, unique, checks) are used to enforce data integrity, not
  just application-level checks.
- Indexes are added deliberately, based on actual query patterns — not speculatively.
- Avoid N+1 queries; use joins/batched loading.
- Use transactions for multi-statement operations that must be atomic.
- Every new table/query involving tenant data is reviewed for tenant isolation.
- Historical data is never deleted without an explicit, documented decision (soft-delete or
  archival strategy, not silent hard deletes).

## 7.8 Git

Conventional Commits are mandatory:

```text
feat:     fix:      refactor:  docs:   test:
chore:    build:    ci:        perf:   security:
```

- No giant commits — each commit represents one logical change.
- Never push automatically. Pushing is always an explicit, separate action the user requests.

## 7.9 Definition of Done

A task is only done when:

- Code is implemented within the requested scope (nothing extra).
- Tests are written.
- Tests are executed and pass.
- Lint is executed and passes.
- Typecheck is executed and passes.
- Security has been reviewed (tenant isolation, input validation, secrets).
- Documentation is updated (README/docs/ADR as relevant).
- No secrets are present anywhere in the diff.
- Existing architecture is not broken.
- The git diff has been reviewed before considering the task complete.

## 7.10 Mandatory Claude Code process

Before modifying code:

1. Read this file (CLAUDE.md).
2. Inspect related files.
3. Review the architecture.
4. Review relevant ADRs (`docs/decisions/`).
5. Review existing tests.
6. Create a plan.
7. Implement only the requested scope.
8. Run tests.
9. Run lint.
10. Run typecheck.
11. Review security.
12. Update documentation.
13. Show a summary.
14. Show modified files.
15. Show risks.

Claude must not implement functionality that was not requested. Claude must not change the
architecture unilaterally — if an architectural decision needs to change, propose an ADR first
and get it agreed before implementing.

## Current project status

> **Verified status — 2026-12-03, after the publications** `[V]` (read from Git and from the documents below; **a snapshot, not a source: `git` is the source for the repository state**). Branch `develop`, HEAD `53e9ac72ed80007d2ee7fac9243e1ffd45b7214f` at the time
> of reading (before any commit that records this snapshot), equal to the **local** ref `origin/develop`; a `git ls-remote` of that day (2026-12-04T03:57:42Z) advertised only `HEAD` and `refs/heads/develop` at that commit (a snapshot of that moment). The owner published
> `develop` `[C]`, without force; the work sessions pushed nothing, and nothing is pushed automatically — §7.8. Before publishing, the then unpublished local commits had been rewritten to remove protected strings: **hashes cited before that rewrite are old ones**; resolve them
> with the [old-to-new map](docs/security/history-rewrite-map-2026-12-03.md). `develop-pre-rewrite` and the other old refs keep the old history and **must not be published** (never `git push --all` or `--mirror`).
> **CI:** the runs of `8a0f191`, `58f32e8` and `db76444` failed; the runs of `cdc365d` (`47258675141`) and `53e9ac7` (`47262440601`) were **green in their six jobs** — two runs over the same code, not a long-term stability proof. `cdc365d` corrects the identified cause of the
> `pg-verify` stall; the owner **closed** `MIG-CI-PGVERIFY-HANG` with written limits and kept its `[debug]` output. The local `pre-push` guard `PRIVACY-GUARD` was **closed by owner decision on 2026-12-03 with accepted limits** (criteria 3, 4, 6 and 8 declared met with limits: a decision, not new evidence; no CI run shows the job failing on protected content, no rejection is demonstrated against the real remote, and the old refs, worktrees, stash and backups stay unpublishable); this does not complete FASE 19.
> Real embedded runs of `verify` against a disposable PostgreSQL are also recorded (**2026-11-30 `FAIL`**, **2026-12-01 `PASS`**, **2026-12-03 `PASS`**); `PGV-HARDEN-A` and `PG-VERIFY-FULL-RUN` **keep their status**. Figures, evidence, limits and open items: only in the
> register. Whether the update that records this snapshot is committed: see `git status` / `git log`.

**Phases.** FASE 0–18 are implemented. **FASE 19 (Security Hardening & Testing) was formally declared CLOSED by the owner on 2026-12-17 `[C]`** (level F).
FASE 20–24 are not started. FASE 20 stays **not started** until its own acceptance criteria exist and the owner decides to begin it.
Items deferred out of FASE 19 (register, section L.1) remain open for FASE 20+; `PREDEPLOY-01` and the ADR-0036 publication restriction stay in force.

**FASE 19 technical closure (2026-12-16).** The owner's closure decision package `[C]` was implemented and verified on a disposable
PostgreSQL 16.15 (B1–B8 of [f19-closure-plan.md](docs/roadmap/f19-closure-plan.md); status and evidence only in the register, **section L**).
The owner formally declared FASE 19 closed (level F) on 2026-12-17 `[C]`; that declaration is the owner's decision, not a test result.

**Where each kind of information lives** (one home each; the other documents link, they do not copy):

| Information | Normative home |
| --- | --- |
| Technical contract and working rules | this file, §7.1–§7.10 |
| Phase status, order and the FASE 20 entry criteria | [docs/roadmap/roadmap.md](docs/roadmap/roadmap.md) |
| Pending items, test evidence, figures and their provenance, commits | [docs/roadmap/pending-register.md](docs/roadmap/pending-register.md) |
| Architectural decisions | [docs/decisions/README.md](docs/decisions/README.md) (index of the ADRs) |
| Telegram / n8n coverage and configuration | [docs/integrations/n8n.md](docs/integrations/n8n.md) |
| Environments and operational procedures | [docs/architecture/environments.md](docs/architecture/environments.md), [tools/pg-verify/README.md](tools/pg-verify/README.md) |
| Historical narrative (every earlier status paragraph of this file, verbatim) | [PROJECT-HISTORY.md](PROJECT-HISTORY.md) |

Read, in this order: the roadmap's "Current status", then the register, then the ADR index. **The register's evidence labels
(`[V]` verified, `[X]` cross-checked, `[C]` communicated by the owner without preserved primary evidence, `[INF]`
inference, `[NV]` not verified) apply to every status claim; a `[C]` result is not a reproducible proof and never closes a
security control by itself.**

**Still true and easy to miss:** `POST /auth/register` is **retired** since 2026-12-16 (RP-1; it answers 404). Companies are created
only by a platform admin (`POST /platform/tenants`) and their administrator joins through an invitation; tests use
`apps/api/test/provision-tenant.ts`. ADR-0043 D2 stays blocked by the architecture A of D2-F1 (only its interim atomic-claim fix is
implemented; see the 2026-12-16 note of [ADR-0043](docs/decisions/0043-global-identity-and-tenant-memberships.md)).

> The historical narrative that used to follow here (Prompts 03–11, FASE 11–18, the post-FASE 18 blocks, the F19 evidence
> paragraphs) was moved **without changes** to [PROJECT-HISTORY.md](PROJECT-HISTORY.md) on 2026-11-25. Its statements are
> dated; do not read them as the present state.
