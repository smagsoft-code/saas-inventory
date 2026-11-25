# Seeds

Idempotent data-seeding scripts (reference/lookup data, demo tenants) run after migrations.

Rules:

- No real customer or production data is ever seeded.
- Demo/seed credentials are never reused in production.

## Contents

- `default-role-templates.ts` — the fixed application-level role template
  (Administrador/Supervisor/Vendedor/Bodega) copied into a newly-created tenant's
  `roles`/`role_permissions` — see
  [docs/architecture/database.md#rbac-roles-permissions](../../docs/architecture/database.md#rbac-roles-permissions).
- `demo-tenant.ts` — the demo tenant seed (ADR-0014), keyed by `tenants.slug = 'demo'`. Every
  starting inventory quantity is written as an `INITIAL_STOCK` ledger row first, never a bare
  `inventory_balances` insert.
- `run.ts` — entrypoint. `permissions`/`measurement_units` are **not** seeded here — they are
  migration-managed data (see `database/migrations/0001_platform_tables.sql` and
  `0003_catalog.sql`), not environment-dependent seeds.
- `platform-admin.ts` — FASE 11 / ADR-0032's opt-in SuperAdmin bootstrap. **Not** wired into
  `run.ts`/`db:seed` — a platform admin is not demo data and must never be created as a side effect
  of routine seeding. Run explicitly, once per environment (idempotent — re-running with the same
  email rotates its password instead of erroring).

## Running

```sh
pnpm --filter @saas-inventory/api db:seed
```

Requires `MIGRATOR_DATABASE_URL` (writes the `tenants` row) and `DATABASE_URL` (writes every
tenant-scoped row through `app_tenant` + `SET LOCAL app.tenant_id` — RLS is a live guarantee for
seed data too, not bypassed). See `database/scripts/reset-demo-tenant.ts` to reset and reseed.

## Platform-admin bootstrap

```sh
PLATFORM_ADMIN_EMAIL=root@example.com PLATFORM_ADMIN_PASSWORD=a-very-long-password \
  APP_PLATFORM_DATABASE_URL=... pnpm --filter @saas-inventory/database seed:platform-admin
```

`platform_admins` has no self-service registration endpoint (multi-tenancy.md's "narrow, explicit"
SuperAdmin posture — see ADR-0032) — this is the only way to provision the first SuperAdmin
account. `PLATFORM_ADMIN_PASSWORD` must be at least 12 characters; the script refuses to seed a
weaker credential.

## Protection against the isolated F19 server

`db:seed`, `db:reset-demo` (`../scripts/reset-demo-tenant.ts`), `seed:platform-admin` and `db:bootstrap-dev-roles`
(`apps/api/src/database/bootstrap-dev-roles.ts`) invoke the shared veto at the start of their protected entry functions
`assertDestructiveResetAllowed` (`apps/api/src/database/f19-reset-veto.ts`), before reading their own configuration or opening any connection. A command
refuses to run when the environment names the isolated FASE 19 server — a recognised connection variable (`DATABASE_URL`,
`APP_*_DATABASE_URL`, `MIGRATOR_*`, `TEST_*`) with port `55460` — or sets `TEST_DB_PROFILE=f19`.

This is a preventive check on the variables the environment declares, not a verification of which server a connection actually
reaches: it does not check the identity of the server, it does not see tunnels, port forwards or redirections to another port,
and it does not read `PG*` variables. It does not replace choosing the right database URL before running these commands, and it
does not protect other destinations (for example the development database). For the full status and the open limits see
`docs/roadmap/pending-register.md`, entry `F19-RESET-GUARD`.
