# Environments

Status: local development and testing are implemented (D-8E.24). Staging and production are **contemplated, not configured**.

| Environment | Database | Data lifetime | Who may delete it | Credentials | Status |
|---|---|---|---|---|---|
| **Development** (local) | Persistent embedded PostgreSQL, `saas_inventory_dev` | Persistent: survives restarts and tool runs | Only the developer, deliberately, after a backup | Local `.env` (git-ignored); QA admin password from `QA_ADMIN_PASSWORD` | Implemented |
| **Testing** (local and CI) | Disposable: embedded server (`saas_inventory_verify`) locally, a fresh `postgres:16.15` container per CI job | Rebuilt on every run | Every `verify` run; `test:db:reset` | Throwaway values generated or fixed inside the harness; none is a real credential | Implemented |
| **FASE 19 isolated server** (local QA) | Persistent, isolated PostgreSQL 16.15 at `127.0.0.1:55460`, database `saas_inventory_f19_test`; the administrative login identified historically is `f19_admin` | Persistent: **not** a database to rebuild on every run; the manual provisioning of the instance is not documented in the repository | The owner, deliberately; the destructive reset of the integration suite is vetoed for it (`F19-RESET-GUARD`, with documented limits) | Local values supplied through the shell for the six `TEST_*_DATABASE_URL` variables; never in the repository | In use for FASE 19 QA (local) |
| **Staging** | A separate managed PostgreSQL | Persistent, restorable | Operators, by procedure | A secrets store; never `.env` files in Git | Not configured |
| **Production** | A separate managed PostgreSQL (the **planned** model, decision J-5, 2026-11-11; no provider selected) with backups and restore tests | Persistent, backed up | Nobody by script; changes through migrations | A secrets store; distinct from every other environment | Not configured (FASE 21) |

## Rules

1. **No script of the testing side may reach the development data.** The disposable target is checked, not assumed, before anything is created
   or deleted (`tools/pg-verify/env-guard.ts`): protected ports, database name pattern, directory name, overlap with the development
   directory and a `.persistent` marker. The `apps/api` integration suite has its own, independent guard,
   `apps/api/test/database/target-guard.ts`: it validates the destination of the `TEST_*` URLs per profile and, since commit `08bb9e8` (`1ab085f` since the [history rewrite of 2026-12-03](../security/history-rewrite-map-2026-12-03.md)), vetoes the
   destructive reset (`assertDestructiveResetAllowed`) for the `f19` profile, for any URL on port `55460` and for the `f19_admin` login. The two guards do
   **not** have the same scope or behaviour (different checks, different protected-port lists) and neither replaces the other. Limits of the veto
   (tunnels and port forwards, live identity check, `reset-demo`, seeds, `bootstrap-dev-roles`, Drizzle): `F19-RESET-GUARD` in
   [pending-register.md](../roadmap/pending-register.md), all `PENDIENTE`.

   **FASE 19 isolated server.** Tests aimed at it must use the `apps/api/vitest.integration.f19.noreset*.config.ts` configurations (profile `f19`,
   no `resetAndMigrate()`); the historical `test:integration:f19*` scripts are refused by the global setup and cannot be used against it. The database must already
   be migrated. Neither guard is validated here against the real server.
2. **No script deletes the development data.** `dev-server.ts` creates the data directory only when it is missing or empty and removes nothing,
   including after a failed start. A half-initialised or unmarked directory is refused until `dev --finish-init` / `dev --adopt` verifies it
   (markers `<dir>.initializing` / `<dir>.initialized` live next to the directory, not inside it).
3. **Seeds are explicit and per environment.** The QA seed runs only when you run it, through the real API, and only logs in.
4. **Credentials are never in the repository.** The QA password is required from the environment; there is no default and it is never printed.
   Rotating an existing account needs a supported mechanism (an authenticated change-password endpoint, or a reviewed one-off administrative
   script); neither exists yet. Recreating the account would destroy its data.
5. **Migrations run through the integrity wrapper** ([migration-integrity.md](migration-integrity.md)) against the database of the environment
   being worked on, selected by `MIGRATOR_EXPECTED_DATABASE`.
6. **CI uses only temporary databases.** It never connects to a developer's database.
7. Staging and production will use their own databases, secrets and backups; they share nothing with development or testing, and the
   `MIGRATOR_*` identities are distinct per environment.

8. **Production model (decision J-5, 2026-11-11 — design only).** Managed PostgreSQL is the planned production database. A
   Docker Compose `postgres` container is local/development scaffolding, not the production target
   ([ADR-0013](../decisions/0013-docker-deployment.md), addendum; [docker.md](../deployment/docker.md)). No provider has been selected
   and neither staging nor production is deployed; provider, configuration, credentials, backups, restore tests, deployment
   order and rollback are pending evidence (K3). No application connection uses the bootstrap login or a superuser; each service
   uses its own role (K9/J-3, conceptual catalogue in [ADR-0043](../decisions/0043-global-identity-and-tenant-memberships.md)).
   This decision does not authorise implementation, deployment or any infrastructure operation.

How to start, stop, rebuild and recover each local environment: [tools/pg-verify/README.md](../../tools/pg-verify/README.md).
