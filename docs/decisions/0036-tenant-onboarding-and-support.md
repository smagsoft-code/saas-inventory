# ADR-0036: Tenant Onboarding (No SuperAdmin-Set Password) and Tenant Support (Audited, Non-Impersonating Access)

## Status

Accepted. Closes [`GAP-SA-CREATE-TENANT`](../architecture/frontend/f17-gaps.md#gap-sa-create-tenant),
resolves `GAP-SA-IMPERSONATION` (see
[f17-super-admin.md](../architecture/frontend/f17-super-admin.md)) with a deliberately different
mechanism than literal impersonation, and partially resolves
[`GAP-SA-TENANT-ADMINS`](../architecture/frontend/f17-gaps.md#gap-sa-tenant-admins) — opening a new,
narrower [`GAP-SUPPORT-READ-SCOPE`](../architecture/frontend/f17-gaps.md#gap-support-read-scope) for
the curated surface's own future growth. Builds on
[ADR-0032](0032-platform-admin-authentication.md) (Platform Admin identity, `@PlatformOnly()`,
`TenantGuard`'s never-resolve-a-tenant branch) and
[ADR-0033](0033-global-identity-tenant-memberships.md) (`identities` / `tenant_memberships`,
including the `pending_credential` identity status this ADR is the first caller to actually reach).
Does not modify either ADR.

## Context

The owner requested two related SuperAdmin-side capabilities, with an explicit, non-negotiable
constraint set (paraphrased from the executing prompt):

1. **Tenant Onboarding** — a SuperAdmin creates a company and its founding admin, but never
   collects, sets, or sees that admin's password. The admin must set their own credential via an
   invitation.
2. **Tenant Support** — a SuperAdmin can temporarily act on a specific tenant for support purposes,
   with an explicit, auditable mode (read vs. write), while **never** creating a phantom/default
   tenant admin, a `support@tenant`-style account, or a shared password, and **never** having the
   SuperAdmin know, set, reset, or reuse the tenant admin's own credential. The actor must remain
   the Platform Admin throughout — never converted into, or disguised as, a tenant user.

A pre-implementation audit (this block's own §2, and two earlier read-only audit passes in this
session) confirmed:
- `POST /auth/register` and `POST /users` both always supply a real, immediately-usable password —
  neither path had ever exercised `identities.status = 'pending_credential'` before this ADR, even
  though ADR-0033 already defined that status.
- `TenantGuard`'s `@PlatformOnly()` branch makes it **structurally impossible** for a platform
  principal to resolve a tenant context today — there is no code path by which a Platform Admin
  request could accidentally acquire tenant RBAC.
- Zero impersonation code exists anywhere in the codebase.
- `app_platform` already holds `SELECT` grants on `users`/`roles`/`warehouses` (migrations 0002,
  0005) — the database role anticipated a read like this; only the endpoint layer was missing.
- Reusing `@RequirePermissions()` / tenant RBAC for support gating was explicitly ruled out by the
  prompt (§20): "No implementar el acceso de soporte mediante los permisos del Tenant."

## Decision

### Tenant Onboarding

`POST /platform/tenants` (`PlatformTenantOnboardingService.createTenant`, thin orchestration —
every step below reuses an existing service verbatim, no domain logic duplicated):

1. **`TenantProvisioningService.provision()`** creates the tenant + roles + user, exactly as it
   already does for self-registration — with a throwaway, structurally-valid-but-unusable
   `password_hash` (`unset:<32 random bytes>`, the same convention `database/seeds/demo-tenant.ts`
   already uses for its own placeholder admins). `users.password_hash` is NOT NULL but is never read
   by the login path (`identities.password_hash` is), so this satisfies the column without
   asserting a hashing algorithm this code path never runs.
2. **`IdentityProvisioningService.resolveOrCreatePendingIdentity(email, fullName)`** — a new method,
   split deliberately from membership creation so the three-way branch below can be decided first:
   - `active` — the email already has a working global identity (ADR-0033). **No invitation is
     issued.** The response says `identityReused: true`; the admin logs in immediately with their
     existing credential and is offered this tenant alongside whatever others they already belong
     to (ADR-0033's existing multi-tenant-membership UX, unchanged).
   - `pending_credential` (new or a pre-existing but never-activated identity) — an invitation is
     issued (below).
   - `disabled` — refused. The tenant and user just created in step 1 are compensated (see below)
     and a `409 Conflict` is returned. **Never** silently provision an admin who cannot ever log in.
3. **`IdentityProvisioningService.linkMembership()`** — only reached once the identity is known
   `active` or `pending_credential` — creates the `tenant_memberships` row.
4. **Invitation** (`pending_credential` branch only): a new `tenant_admin_invitations` table
   (platform-scoped, no RLS — this ADR's one schema addition alongside `platform_support_sessions`,
   migration 0033) stores `token_hash` (never the raw token), `expires_at`
   (`INVITATION_TOKEN_TTL_SECONDS`, default 7 days), and `status`
   (`pending → sent → accepted | expired | revoked`). The raw token is generated by a new
   `InvitationTokenService` — the exact same opaque-token-plus-HMAC-SHA256-pepper shape
   `RefreshTokenService` already uses (a deliberate second class, not a reuse of
   `RefreshTokenService` itself, because a refresh token and an invitation token have different
   lifetimes and different revocation semantics — but the same pepper, `JWT_REFRESH_SECRET`, so no
   new secret is introduced). The link (`buildInvitationUrl`, `${APP_URL}/accept-invitation/:token`)
   is returned to the SuperAdmin **exactly once**, in the creation response — never persisted,
   never re-derivable from a later read.
5. **Compensation.** Any failure after step 1 (the disabled-identity refusal, or any later
   exception) calls `compensate(tenantId, userId)`: marks the tenant `suspended`
   (`TenantsPlatformRepository.markSuspended`, the same mechanism `TenantProvisioningService` itself
   uses for its own rollback) and soft-deletes the orphaned user
   (`UsersRepository.softDelete`, the same mechanism `UsersService.create` uses). This combines two
   existing, separately-tested compensation patterns rather than inventing a third — and explicitly
   does **not** retroactively fix `/auth/register`'s own equivalent gap (out of scope; flagged, not
   silently carried over).

The invitee's own flow: `GET /auth/invitations/:token` (`@Public`, **always `200`** — validity is
carried in the response body as `{valid, reason?, tenantName?, email?}`, `reason` one of
`not_found | accepted | revoked | expired`, so a dead link renders a normal page, never a raw
404/410) followed by `POST /auth/accept-invitation` (`@Public`, `{token, password}`): hashes the
token, re-validates (not accepted, not revoked, not expired), then — in ONE platform transaction — marks the invitation `accepted` (a CAS that fails if the invitation was revoked or
accepted meanwhile, which aborts the request with a generic `401`) and only then activates the identity (a second CAS on `identities.activateCredential`, which only guards the
identity's own status and says nothing about the invitation — ADR-0032 addendum 2026-12-15 (second), B1b residual A1); it sets the identity's real
`password_hash`, flips `identities.status → active`, and — after the commit — logs the
admin in immediately by reusing `AuthService`'s own private `issueTenantSession` helper — the exact
same session-cookie issuance `register()` already performs. No separate login step.

**Resend / revoke** (`GET/POST /platform/tenants/:tenantId/admin-invitation[/resend|/revoke]`):
resend invalidates the prior live token before issuing a new one (never two simultaneously-valid
tokens for the same admin — enforced by both a partial unique index,
`tenant_admin_invitations_user_live_key` on `user_id` WHERE `status IN ('pending','sent')`, and
application-level revoke-then-create sequencing); revoke is a CAS that only succeeds while the
invitation is still `pending`/`sent`.

### Tenant Support

A new `platform_support_sessions` table (platform-scoped, no RLS, migration 0033):
`platform_admin_id`, `tenant_id`, `mode` (`read | write`), `reason` (**NOT NULL** — every session,
read or write, carries a stated justification), `status` (`active | ended | expired`),
`started_at`, `expires_at` (`SUPPORT_SESSION_TTL_SECONDS`, default 1800s), `ended_at`. A partial
unique index (`platform_support_sessions_admin_active_key` on `platform_admin_id` WHERE
`status = 'active'`) enforces **one live session per admin at the database level**; starting a new
session on a different tenant gracefully **supersedes** the old one (ends it, then creates the new
one) rather than erroring — a UX choice layered on top of the hard DB constraint.

`POST /platform/tenants/:tenantId/support-sessions` (`{mode, reason}`) creates the row and writes a
`support_session.started` platform-audit entry (`PlatformAuditLogService`, `actor_type =
'platform_admin'` — the actor recorded is **always** the Platform Admin, never a tenant identity).
`POST /platform/support-sessions/current/end` ends it explicitly (also audited,
`support_session.ended`); `GET .../current` reads it (and lazily flips a stale `active` row to
`expired` on read, the same "derive rather than rely on a cron" posture the invitation-status DTO
uses).

**Enforcement is a new, additional guard, layered strictly beside `@PlatformOnly()` — never inside
tenant RBAC, per the prompt's explicit §20 instruction:**

```
JwtAuthGuard → TenantGuard(@PlatformOnly branch — unchanged from ADR-0032)
             → SupportSessionGuard(@RequireSupportSession(mode))
```

`SupportSessionGuard` reads `@RequireSupportSession('read'|'write')` metadata; if present, it
requires an already-established `request.platformPrincipal` (from `@PlatformOnly()`, checked first),
extracts `:tenantId` from the route, and does a **live** DB lookup
(`PlatformSupportSessionsRepository.findActiveForAdminAndTenant`) — never a JWT claim, never a
cache. No active session for that exact `(admin, tenant)` pair, or a `read` session hit against a
`@RequireSupportSession('write')` route, is `403`. This guard **never touches `users`, `roles`, or
any tenant-RBAC table** — a tenant Administrador role can no more grant support access than support
access can grant tenant RBAC; the two systems remain structurally disjoint, the same separation
ADR-0032 already established between Platform Admin auth and tenant auth generally.

The curated `PlatformSupportController` (`platform/tenants/:tenantId/support/*`, a **separate**
controller from every tenant-facing one) exposes exactly:
- `GET users` (`SUPPORT_READ`) — `id, email, fullName, status, roleNames, createdAt`, **explicit
  field list, never `passwordHash`** (mirrors the discipline ADR-0028 established for `cost`/
  `min_price`).
- `GET warehouses` (`SUPPORT_READ`) — `id, name, code, status`.
- `PATCH warehouses/:warehouseId/status` (`SUPPORT_WRITE`) — the one curated write action,
  deliberately narrow: the DTO accepts only `{status: 'active'|'inactive'}`, matching a **new
  column-level grant** (`GRANT UPDATE (status) ON warehouses TO app_platform`, migration 0033) —
  the database connection itself cannot write anything this DTO doesn't already allow. Every call,
  including a no-op status toggle, writes a `support.warehouse_status_changed` audit entry with
  `beforeState`/`afterState` that include the `supportSessionId` and the session's `reason`, so a
  later audit read can tie every write back to the session and stated justification that authorized
  it.

Nothing beyond these three routes is reachable **for a mutation** from a support session (see the
`SUPPORT_WRITE` extension note immediately below for why this sentence now says "for a mutation"
rather than "at all" — a later controlled correction found the original MVP boundary too narrow for
`SUPPORT_READ`'s own stated purpose and widened it, without touching `SUPPORT_WRITE` or any
enforcement mechanism above).

#### `SUPPORT_READ` extension: general tenant-API read-through (post-launch correction)

A later manual-QA pass (not the original implementation) found that the curated 3-endpoint surface
above did not actually satisfy this ADR's own stated goal for `SUPPORT_READ` — "navigate the Tenant
as an internal user would, for visualization purposes" (§1) — since a Platform Admin with an active
`read` session could not open Productos, Inventario, Ventas, or any other ordinary Tenant screen;
only the two curated `support/*` routes worked. This was a real implementation gap against this
ADR's own intent, not a change of architectural decision, so it was fixed by **extending**, not
replacing, the existing mechanism:

`TenantGuard` (`common/guards/tenant.guard.ts`) — the same guard every ordinary tenant route already
passes through — gained one additional branch: when a request carries no tenant JWT but does carry a
verified `platformPrincipal` (from `@PlatformOnly()`'s own JWT verification) **and the method is
`GET`**, it looks up that admin's own active `platform_support_sessions` row
(`PlatformSupportSessionsRepository.findActiveForAdmin` — the same repository this ADR's
`SupportSessionGuard` already uses, just called from a second place) and, if one exists for a still-
`active` tenant, resolves `request.tenantContext` from it — exactly as if a real tenant session had
resolved it, except every identity field (`userId`/`identityId`) is set to the platform admin's own
id (a sentinel, never a real `users`/`identities` row) and `permissions: []` (unused — see below).
Any non-`GET` method, or no active session, falls through to the guard's existing "no resolvable
tenant context" `403` — structurally identical to before this change for every write.

`PermissionsGuard` gained a matching short-circuit, checked first: a request carrying
`request.supportSession` (set only by the branch above) passes every `GET` unconditionally — never
evaluated against whichever `@RequirePermissions()` code the route happens to declare, per this
ADR's own §20 rule that support access is never gated by tenant RBAC — and **rejects every non-`GET`
outright**, regardless of the session's `mode`. This is the actual enforcement point that keeps
`SUPPORT_WRITE` from silently becoming "full tenant access to whatever the route declares": a
`write`-mode session gets zero additional route reach from this extension — its one write action
remains exactly `PATCH support/warehouses/:id/status`, unchanged, via the original curated
controller and its original `SupportSessionGuard`. `GET /auth/me` (`AuthService.meAsSupport`)
returns a synthetic session view carrying the full permission catalog so `checker.can(...)` UX gates
do not blank the screen — a display-only convenience, never the authorization boundary (CLAUDE.md
§7.6); the two guards above are what actually decide every request, server-side, regardless of what
that response contains.

**What did not change:** the actor is still always the Platform Admin (never a tenant identity —
`request.authPrincipal` is never set by this branch, so any route still keyed off `@CurrentUser()`
correctly `401`s for a support principal instead of silently using a fake user); no tenant JWT is
ever issued; `SUPPORT_WRITE`'s write surface is still exactly the one curated endpoint; tenant
cannot be changed by URL/query/header manipulation (`@CurrentTenant()` reads only
`request.tenantContext.tenantId`, never client input); every session still expires, still requires a
`reason`, and is still ended by the same `POST /platform/support-sessions/current/end` this ADR
already defined. **What changed:** `SUPPORT_READ`'s reachable surface, from 2 curated GET endpoints
to the ordinary Tenant API's GET routes generally — read visibility only, resolved through the
guard every tenant route already had, not a new bypass mechanism.

**Frontend:** a persistent, high-contrast "MODO SOPORTE" banner (never a tooltip) renders on every
`(superadmin)/` page while the caller's own session is `active` (`PlatformShell` composes it
unconditionally, reading `GET .../current` server-side on each layout render), showing the mode,
minutes remaining, and an explicit "Salir del modo soporte" action. The banner's own countdown is
informational only — the backend's live DB check is the actual authority on expiry, re-verified on
every request regardless of what the banner displays.

> **Nota (2026-12-08):** el texto anterior no define qué ve una sesión de soporte en las lecturas de stock que ADR-0044 acota por
> ubicación. Véase el addendum de 2026-12-08 al final de este documento («Alcance de lectura de stock bajo sesión de soporte»).
> Texto histórico sin cambios.

## Alternatives considered

- **A phantom/default "support" admin per tenant, or a SuperAdmin-known shared password.**
  Rejected outright — this is exactly what the prompt's §25 "NO HACER" list forbids, and it would
  mean a credential the SuperAdmin controls acting *as* a tenant user, indistinguishable in the
  tenant's own audit trail from a real admin action. The actor-identity requirement (§1/§20) rules
  this out categorically, not just as a design preference.
- **True impersonation — mint a tenant JWT for the SuperAdmin, "log in as" the tenant admin.**
  Rejected: `GAP-SA-IMPERSONATION` was explicitly framed as "not modelled; would be a significant
  security decision" and the prompt asks for the actor to **remain** the Platform Admin. A minted
  tenant session would make every downstream write attributable to the tenant admin's own user id,
  destroying the audit distinction between "the tenant admin did this" and "support did this on the
  tenant admin's behalf." The chosen design keeps the platform token as the sole auth transport
  throughout — no tenant JWT is ever issued for support.
- **Support access via a synthetic tenant role/permission the SuperAdmin is granted.** Rejected by
  the prompt's own §20/§15: reusing `@RequirePermissions()` would put support gating inside the
  tenant's own RBAC surface, which a tenant admin can edit (rename roles, change permission
  bundles) — an unacceptable coupling between a platform-security boundary and tenant-controlled
  data. `SupportSessionGuard` is deliberately its own, tenant-RBAC-blind mechanism.
- **A generic "the tenant admin resets their password, SuperAdmin relays it out of band."**
  Rejected: this still routes a live credential through the SuperAdmin, violating "no SuperAdmin
  using client credentials" even if only transiently, and has no clean audit story for who actually
  set it.
- **SUPPORT_WRITE = the Administrador role's full permission set.** Rejected per the prompt's own
  explicit rule (§25: "no SUPPORT_WRITE automatically equaling Admin"). The curated-endpoint
  approach (an allow-list of specific, deliberately chosen operations) was chosen over any
  permission-bundle equivalence so the write surface can only ever grow by an explicit, reviewed
  decision — never implicitly, by a tenant-side role change.
- **A full "browse any company's users" endpoint, ungated by a session.** Rejected: this would
  reopen `GAP-SA-TENANT-ADMINS` exactly as originally described — unconditional cross-tenant reads
  — which multi-tenancy.md requires to be an explicit, audited, narrowly-scoped path, not a general
  list. The session-gated curated read is the narrower alternative that was chosen instead; the gap
  is marked **partially** resolved, not closed, for this reason.

### Amendment — per-read audit of the support read-through (FASE 19, `SUP-READ-NOT-AUDITED`)

The read-through above audited only the session (`support_session.started/ended`) and the one curated write; **what** support read left no
trace, and the tenant cannot later learn it. Every `GET` served under an active support session — the general tenant-API read-through
(`TenantGuard`) and the curated `support/*` reads (`SupportSessionGuard`) — now writes one `audit_log` row `support.tenant_read`
through the existing `PlatformAuditLogService` (no new table, migration or permission), from one global interceptor
(`SupportReadAuditInterceptor`). Actor = the platform admin (`actor_type = 'platform_admin'`), tenant = the session's tenant, entity = the
support session. The row holds only the method, the route **template**, the outcome and HTTP status, the session mode, the **names** of the
query parameters (never values), and the uuid of the addressed resource when the route has one — no tokens, cookies, headers, bodies or
response data. On success the row is written **before** the response leaves and a failure to write it fails the request (the data is
withheld: a read that cannot be accounted for is not served); on an error outcome a failed audit write is only logged, so the caller still gets
the real error. Requests the guards refuse (no session, expired session, suspended tenant, a non-GET verb) never reach a handler, touch no
tenant data and are not read rows. Cost: one row per request, so a busy support session writes many rows; retention and a tenant-facing view
of these rows are not decided here.

## Consequences

- **Two new tables, both platform-scoped (no RLS), migration 0033:** `tenant_admin_invitations`,
  `platform_support_sessions`. `app_platform` gets `SELECT/INSERT/UPDATE` on both plus the new
  narrow `UPDATE (status)` column grant on `warehouses`. No existing table's schema changes.
- **`identities.status = 'pending_credential'` is now a live, reachable state** — previously defined
  by ADR-0033 but never actually produced by any code path. Any future code touching identity status
  transitions must account for it (this ADR's `activateCredential` CAS is the only writer that moves
  a `pending_credential` identity to `active`).
- **A known, accepted, unfixed prior gap:** `/auth/register`'s own equivalent compensation gap (a
  failure partway through self-registration can leave an orphaned tenant/user) is **not** fixed by
  this ADR — only this new onboarding path gets the new `compensate()` logic. Flagged here so it is
  not mistaken for having been silently addressed.
- **`GAP-SUPPORT-READ-SCOPE` is now resolved for reads, and unchanged for writes.** The
  post-launch correction above gives an active `SUPPORT_READ` (or `SUPPORT_WRITE`) session GET-only
  visibility into the ordinary Tenant API generally — products, inventory, sales, customers, and
  every other tenant resource an internal user could view — via `TenantGuard`, not a new bypass
  mechanism. `SUPPORT_WRITE`'s actual write surface remains exactly the one curated
  `PATCH support/warehouses/:id/status` action; no mutation reaches any other route regardless of
  session mode (`PermissionsGuard`'s short-circuit rejects every non-`GET` for a support principal
  unconditionally). A future resource that needs its own **write** support action is still its own
  deliberate, one-at-a-time decision, exactly as originally scoped.

  > **Nota (2026-12-08):** ese «resolved for reads» no cubre el alcance por ubicación de ADR-0044. Véase el addendum de 2026-12-08 al final
  > de este documento: su implementación está `PENDIENTE`.
- **A tenant that renames or restructures its roles has no effect on support access** — `mode` is
  purely `read`/`write` on the session row, entirely independent of tenant RBAC content, by
  construction (this was a design goal, not an incidental property).
- Every integration test added for this block runs against an isolated, disposable
  `embedded-postgres` instance (port 55433, single-fork), never the developer's own persistent
  dev-server — consistent with this project's standing testing discipline.

## Addendum (2026-11-11) — D3 y D4 consolidadas en ADR-0043

Fuente normativa: [ADR-0043](0043-global-identity-and-tenant-memberships.md). Este addendum anota el
texto histórico anterior sin reescribirlo. Implementación de lo nuevo: **pendiente** (no verificado
en runtime). El código actual sigue comportándose como describe el texto anterior.

**Se mantiene:** creación de empresa sin que el SuperAdmin fije ni vea la contraseña del
administrador, el rechazo (`409`) cuando la identidad está `disabled`, la compensación ante fallos y
**todo el apartado de Tenant Support** (sesiones, lectura, escritura curada, auditoría de lecturas).

**Texto histórico que se sustituye por ADR-0043:**
- Decisión de Onboarding, paso 2: «si la identidad ya es `active`, no se emite invitación y la
  membresía queda activa de inmediato». Para el administrador inicial la invitación es **obligatoria
  y se acepta** (D4).
- «El enlace se devuelve al SuperAdmin exactamente una vez, nunca re-derivable». Con D4 el SuperAdmin
  puede **copiar el mismo enlace** de la invitación inicial y la API lo custodia; el enlace se acepta
  **una sola vez** y su reobtención autorizada para entrega no consume la invitación. La entrega es
  **manual**: el SuperAdmin entrega el enlace fuera de la plataforma; n8n **no** es responsable de la
  entrega vigente (su automatización queda como trabajo futuro, `FUTURE_WORK`). Se conservan la custodia
  por la API, la caducidad y el uso único; copiar o entregar el enlace no crea otra invitación.
- «No modifica ADR-0033» (Estado): ya no es cierto; ADR-0043 enmienda ambos.

**Tres bloques que no deben confundirse:**

| Bloque | Quién actúa | Norma |
| --- | --- | --- |
| Invitación inicial del administrador de una empresa | SuperAdmin (genera el enlace y lo entrega manualmente); n8n solo como automatización futura, aplazada | ADR-0043 D4 |
| Vinculación ordinaria de empleados | Administrador de la empresa | ADR-0043 D1 |
| Revisión de membresías heredadas ambiguas | Persona + administrador de cada empresa | ADR-0043 D3 |

**Límite de autoridad (D3, D4):** el SuperAdmin **no** aprueba, rechaza ni modifica la pertenencia de
empleados a empresas, ni puede sustituir la decisión de una empresa. Gestionar o copiar la invitación
inicial no le otorga esa autoridad. La suspensión de una empresa (`tenants.status`) es una operación
preexistente sobre la empresa y no es una decisión de pertenencia.

**Riesgo preexistente que se conserva y se documenta:** quien posee el enlace puede aceptarlo y fijar
la contraseña del administrador (hoy el enlace se entrega al SuperAdmin al crearlo). Se mitiga con
caducidad, un solo uso y auditoría de solicitudes, copias, entregas y aceptación (pendiente).

Que cada `GET` servido bajo una sesión de soporte sea realmente de solo lectura **no está
verificado** (F19-RBAC-007, según la definición comunicada por el propietario; pendiente).

## Addendum (2026-11-11) — Pepper de los tokens de invitación (H-6; ADR-0043)

Fuente normativa: [ADR-0043](0043-global-identity-and-tenant-memberships.md), «Consolidación documental de las decisiones
J-1 a J-5…». **`APROBADA — DISEÑO`, exclusivamente de diseño: no autoriza implementación, DDL ni migraciones.**

- La decisión de este ADR de reutilizar el mismo pepper (`JWT_REFRESH_SECRET`) para los tokens de invitación queda
  **sustituida como diseño objetivo** por H-6: peppers separados por propósito (refresh de tenant, refresh de plataforma,
  invitaciones), con `pepper_version` como puerta de esquema (sin `DEFAULT` y `NOT NULL` tras la transición), peppers antiguos
  deshabilitados salvo necesidad forense concreta y **doble aceptación temporal de invitaciones** durante la transición, como
  preferencia. El código vigente sigue usando el pepper único descrito arriba.

## Addendum (2026-11-12) — Aprovisionamiento autenticado y retirada del registro público (ADR-0030)

**`APROBADA — DISEÑO` por el propietario el 2026-11-12, exclusivamente de diseño: no autoriza implementación.** Fuente: addendum
de la misma fecha en [ADR-0030](0030-authentication-foundation.md). Texto histórico conservado arriba.

- El onboarding de este ADR es el camino autorizado de creación de empresas. **Invariante de aprovisionamiento (dirección de
  diseño).** (1) Ninguna ruta sin autenticar permite crear empresas, usuarios ni membresías. (2) La aceptación pública de una
  invitación válida, de un solo uso y con caducidad permite establecer la credencial de una identidad pendiente cuya membresía
  fue creada previamente y abrir la sesión inmediata prevista en el onboarding; no crea empresas, usuarios ni membresías y, por
  tanto, no es una excepción a (1). (3) Las vías que sí crean empresas, usuarios o membresías requieren autorización
  autenticada: el SuperAdmin para el onboarding, incluida su rama de identidad activa, y el administrador de la empresa para la
  vinculación unilateral de identidades conforme a D1, que conserva el riesgo aceptado C-1.
- **Precisión sobre este ADR:** `POST /auth/accept-invitation` **no crea la membresía**: esta se crea en el paso 3 del
  onboarding, antes de la invitación. La rama `active` (sin invitación) sigue siendo una actuación del SuperAdmin y **no se
  modifica**.
- Las referencias de este ADR a `register()` (Decisión, y la brecha de compensación de `/auth/register` en Consecuencias) se
  conservan como histórico. Esa brecha solo dejará de ser aplicable cuando la retirada esté implementada y verificada; **hoy no
  lo está**.
- **No cambian:** los addenda de D3/D4 y H-6 de 2026-11-11 ni la decisión de Tenant Support. D2 permanece bloqueado: ver el
  addendum de 2026-11-12 de ADR-0030 y el registro de pendientes.

## Addendum (2026-12-08) — Alcance de lectura de stock bajo sesión de soporte (WSR-H6; ADR-0044)

**`APROBADA — DISEÑO` por el propietario el 2026-12-08 `[C]`** (comunicada por el propietario, **sin evidencia primaria preservada**:
un `[C]` no es una prueba reproducible), exclusivamente de diseño. **No autoriza ni describe código, pruebas, migraciones,
infraestructura ni despliegue, y nada de lo que sigue está `IMPLEMENTADO` ni `VERIFICADO`, salvo lo que la sección «Actualización U1e» de este addendum registra como implementado en U1 (y aun eso, no verificado en ejecución).** Texto histórico conservado arriba. Fuente
normativa de la parte de alcance por ubicación: el addendum de la misma fecha en
[ADR-0044](0044-stock-reads-respect-location-scope.md) («Excepción de alcance propio de las sesiones de soporte»); ambos addenda se
leen juntos.

### Por qué se documenta

Observación técnica del REVIEW (lectura estática del 2026-12-08; **no se ejecutó nada**): bajo el *read-through* de la extensión
`SUPPORT_READ`, `TenantGuard` fija `tenantContext.userId` al `adminId` del administrador de plataforma como centinela y
`@CurrentReaderId()` devuelve ese mismo id. El resolutor de alcance por ubicación de WSR-H6 lo busca entre los usuarios del tenant, no lo
encuentra y lo trataría como un usuario sin asignaciones (ADR-0035: cero filas = denegar), de modo que las lecturas de stock con alcance
quedarían vacías, o `403` si se pide una ubicación. Ningún ADR definía qué debe ver soporte ahí: este ADR promete visibilidad «como un
usuario interno» sin tratar el alcance por ubicación, y ADR-0044 no mencionaba el soporte antes de su addendum de la misma fecha. Este addendum lo define. No se constató fuga
entre tenants ni escalada de privilegios.

### Decisiones aprobadas — `APROBADO` `[C]`

1. Una sesión de soporte **válida** puede consultar, en las lecturas de existencias de `WSR-H6` que adopten esta excepción (véase «Alcance
   que no se extiende»), el inventario del tenant asociado a la sesión, **exclusivamente mediante
   operaciones `GET`**. Se conserva el carácter *GET-only* de este ADR; la excepción **no concede ningún permiso de escritura**, y el único
   camino de escritura de soporte sigue siendo el curado descrito arriba.
2. El alcance es `all` **dentro del tenant fijado por la sesión**. No hay selección de subconjuntos de ubicaciones al abrir la sesión.
3. El tenant es la frontera obligatoria y **no puede cambiarse** mediante parámetros, identificadores, filtros ni datos enviados por el
   cliente: sigue saliendo exclusivamente de la sesión de soporte activa, como establece este ADR.
4. Es una **excepción propia, explícita y separada del Administrador fundador** (ADR-0035). No convierte al administrador de plataforma
   en Administrador fundador ni modifica `isFoundingAdministrador`; un rol personalizado llamado «Administrador» sigue restringido.
5. **No hay identidad delegada ni suplantación.** No se utiliza la identidad del usuario asistido y `platformPrincipal.adminId` **no se
   interpreta como un `users.id`**. Esto confirma, para esta lectura, la decisión de este ADR de no suplantar al usuario.
6. La excepción depende de una **señal explícita de sesión de soporte, validada**, nunca de la ausencia de asignaciones de ubicación ni del
   valor del `adminId`.
7. `support.tenant_read` registrará el **alcance aplicado** (requisito de auditoría más abajo).

### Condición de seguridad previa: administrador de plataforma habilitado — `APROBADO` `[C]`; `IMPLEMENTADO` en U1 (`NO VERIFICADO`, véase «Actualización U1e»)

El nuevo alcance **no puede habilitarse** hasta cerrar este hueco:

- El estado vigente del administrador de plataforma debe comprobarse **al autorizar cada petición de soporte**. Un administrador
  deshabilitado no puede conservar acceso de lectura por tener todavía un JWT vigente o una sesión de soporte sin expirar.
- El mecanismo **falla cerrado**, y la sesión activa se rechaza o se invalida conforme al mecanismo de sesiones existente. Fallar cerrado
  se entiende así: administrador inexistente, con estado distinto de `active` o fallo de la consulta ⇒ la petición se rechaza.
- Observación técnica del REVIEW (lectura estática, no verificada en ejecución): hoy la rama de soporte de `TenantGuard` comprueba la
  sesión activa y el estado del tenant, pero no `platform_admins.status`, y la verificación del JWT no consulta la base de datos; el estado del
  administrador solo se comprueba en el inicio de sesión, el refresco y `me`. **Esta descripción corresponde al estado previo a U1** y se conserva como histórico; la condición se implementó en U1 (véase «Actualización U1e»).
- La misma laguna existe en las rutas curadas de soporte: `SupportSessionGuard` tampoco comprueba `platform_admins.status` (lectura
  estática, no verificada en ejecución). Este addendum **no decidía** si U1 las cubre; el propietario lo resolvió después: **sí las cubre** (véase «Actualización U1e»).

### Auditoría — requisito `PENDIENTE` de implementación

- `support.tenant_read` (enmienda «per-read audit» de este ADR) debe distinguir una lectura realizada bajo soporte y registrar el **alcance
  aplicado**, sin confundir el alcance `all` de soporte con el del Administrador fundador.
- Se conserva como actor al administrador de plataforma, y se mantiene la privacidad actual: solo los **nombres** de los parámetros de query,
  nunca sus valores.
- Conforme a esa privacidad, el marcador no incluirá valores de query ni identificadores de ubicación; las filas actuales ya incluyen `mode`
  y `resourceId`, que se conservan.
- El marcador de alcance se implementará en una unidad posterior. Este addendum solo documenta la obligación.

### Observaciones técnicas para la implementación (no son decisiones)

- `request.supportSession` también la fija `SupportSessionGuard` en rutas curadas `@PlatformOnly()` con modo `write` y verbos que no son
  `GET`, donde no hay `tenantContext`. La unidad de implementación habrá de decidir cómo delimitar la señal a la rama de lectura general de
  `TenantGuard` (`GET`, administrador de plataforma verificado y `tenantContext` resuelto con el tenant de la sesión), sin tratar la mera
  presencia de `supportSession` como suficiente: también la fijan los `GET` de las rutas curadas, que no son esa rama. Es un detalle de
  diseño por confirmar, no una decisión de este addendum.
- Que cada `GET` servido bajo soporte sea realmente de solo lectura **sigue sin verificarse** (F19-RBAC-007, ver el addendum de 2026-11-11).
  Una revisión exhaustiva de `GET` con efectos secundarios no se ha hecho; esta excepción amplía lo que esos `GET` pueden leer, no lo que
  pueden escribir. Se deja como **riesgo abierto**: este addendum no lo convierte en precondición, decisión que corresponde al propietario.
- La extensión de lectura de este ADR trata igual las sesiones `read` y `write` para los `GET`; este addendum tampoco distingue el modo.

### Alcance que no se extiende — `PENDIENTE`

Esta política **no se extiende por inferencia** a las superficies o aspectos que requieren decisión propia. Quedan expresamente pendientes:

- Referencias comerciales de vendedores en movimientos y kardex.
- Visibilidad de `notes` y de los actores de las transferencias.
- Exportaciones durante soporte.
- Semántica de soporte para `product-catalog` y su relación con D-U3B-1 de ADR-0044.
- `GET /inventory/location-scope`.
- `transfers-summary` con `groupBy=variant`, bloqueado por P-A.
- Cualquier superficie D1 de ADR-0044 que no tenga decisión explícita (por ejemplo, si la ubicación obligatoria de P4 en `products-in-stock`
  rige para soporte). Qué superficies adoptan la excepción lo fija el propietario antes de cada unidad de implementación.
- Mientras no se decida, **ninguna superficie pendiente cambia su comportamiento actual** (no verificado en ejecución).

### Qué no cambia

- Este ADR en todo lo demás: sesiones con motivo, caducidad y fin explícito; actor siempre el administrador de plataforma; ningún JWT de
  tenant emitido; `PermissionsGuard` rechaza toda petición que no sea `GET` bajo soporte; la escritura curada sigue siendo única.
- ADR-0035, ADR-0040 y ADR-0043 (no se editan), y las decisiones U3b y P-A–P-E de ADR-0044.

### Estado

**Política aprobada; implementación pendiente, salvo la condición previa implementada en U1 (véase «Actualización U1e» a continuación).** Este addendum no describe código escrito para estas decisiones. Según la lectura estática
del REVIEW, no existe hoy una rama de soporte en el resolutor de alcance, por lo que las lecturas de stock con alcance por ubicación ya
adaptadas al resolutor darían a soporte un resultado vacío (`NO VERIFICADO` en ejecución). Las unidades de implementación (U1 en adelante) requieren
autorización independiente.

### Actualización U1e (2026-12-08) — estado tras U1

Esta sección **actualiza sin reescribir** las afirmaciones anteriores de este addendum («no implementada», «no decide si U1 las cubre»), que se
conservan como histórico del estado previo a U1. Se separan cuatro planos: **decisión**, **código**, **evidencia ejecutada** y **verificación pendiente**.

**Decisiones posteriores del propietario — `APROBADO` `[C]`** (2026-12-08; comunicadas por el propietario, **sin evidencia primaria preservada**):

- **Perímetro de U1.** Solo las peticiones asociadas a una sesión de soporte. La comprobación del estado del administrador **no se extiende** a toda
  la API de plataforma. Las demás rutas `@PlatformOnly()` generales (`platform-tenants`, `platform-summary`…) son un problema **independiente** (registro:
  `F19-PLATFORM-ADMIN-STATUS`). Esto **no modifica ADR-0032** ni amplía la política general de administración de plataforma.
- **Rutas curadas.** U1 **sí** las cubre (resuelve la duda anterior de este addendum).
- **`start`** exige `platform_admins.status === 'active'` (exactamente ese valor).
- **`current` y `end`** siguen permitidos a un administrador deshabilitado: `end` solo reduce el acceso y `current` devuelve metadatos de la propia sesión.
- **`meAsSupport`** no duplica la comprobación: la autoridad es el guard.
- El **procedimiento de baja** de un administrador (revocar sus refresh tokens y cerrar sus sesiones de soporte) es independiente y **no está implementado**.

**Código — `IMPLEMENTADO`** (commits locales de `develop`; no se hizo ningún push):

- `b4a0738` — `assertPlatformAdminActive` (`apps/api/src/common/guards/assert-platform-admin-active.ts`): lee `platform_admins.status` mediante
  `PlatformAdminsRepository.findById` **en cada llamada** (sin caché) y **falla cerrado**: administrador inexistente, estado distinto de `active` o
  error de la consulta ⇒ el mismo `403` («Platform admin access is not active.»), sin filtrar el error original. Se invoca en la rama de lectura
  de soporte de `TenantGuard` (`GET` sin JWT de tenant, lo que incluye `GET /auth/me` hacia `meAsSupport`), antes de leer la sesión y el tenant, y en
  `SupportSessionGuard` (rutas `@RequireSupportSession`, **cualquier método**, tras validar `:tenantId` y antes de leer la sesión). Incluye las pruebas unitarias iniciales.
- `69f9b42` — corrección de tipado de la spec del helper.
- `d0be0a8` — `PlatformSupportSessionsService.start`: la comprobación es la **primera** sentencia, antes de consultar el tenant, cerrar la sesión previa,
  crear la nueva o auditar.
- `platformPrincipal.adminId` se usa solo como clave de `platform_admins` (y de la sesión de soporte); **no** se interpreta como `users.id`. No hay identidad delegada.

**Evidencia ejecutada.** En las sesiones de trabajo de cada unidad se ejecutaron pruebas unitarias **con mocks** (specs de `TenantGuard`,
`SupportSessionGuard`, el helper y `PlatformSupportSessionsService`), ESLint sobre los archivos tocados y `tsc --noEmit` de `apps/api`. **El repositorio no
conserva su salida**, por lo que no es una prueba reproducible desde aquí (`[NV]`); las cifras figuran en el registro, entrada `WSR-H6-U1`.

**Verificación pendiente — `NO VERIFICADO`.** No hay verificación HTTP ni de la inyección de dependencias real, ni contra PostgreSQL, ni de RLS: unas
pruebas con mocks **no** son evidencia de ello. U1c y la extensión de las rutas curadas tampoco se han comprobado en ejecución.

**Sigue sin implementarse** (trabajo posterior, cada unidad con autorización propia): el alcance `all` de soporte en las lecturas de stock
(`@CurrentStockReader()` y una rama explícita de soporte en `resolveStockScope`); el marcador de alcance aplicado en `support.tenant_read`; la migración de las
superficies ya adaptadas al resolutor. **U1 no cambia lo que soporte ve en las lecturas de stock:** con la infraestructura actual seguirían devolviendo un
resultado vacío (lectura estática del REVIEW, `NO VERIFICADO` en ejecución). Tampoco se resuelven P-A–P-E.

### Actualización U-R2 Unidad A (2026-12-09) — alcance `all` de soporte y marcador de auditoría, `IMPLEMENTADO` · `NO VERIFICADO`

Se conserva el texto anterior como histórico. Estado de implementación, solo para las lecturas de balances y `movements-summary`, en el commit local
`4f04e83fca6834e7010fad95ed5c4bc707051da9` (`feat(inventory): resolve tenant-wide support stock reads`; 16 archivos, 400 inserciones y 33 eliminaciones; sin publicar):

- **Lectura de soporte.** Una sesión de soporte válida lee por `GET` con alcance `all` **solo dentro del tenant de la sesión**; `platformPrincipal.adminId` nunca se
  usa como `users.id`; la comprobación viva del estado del administrador y la validación de sesión y tenant (U1, U-R1) no cambian. Una `locationId` explícita se valida
  en la misma transacción por tenant, identificador y `deleted_at IS NULL`; una ubicación ajena, inexistente o eliminada responde el mismo `403`; una inactiva no eliminada
  se acepta. Un fallo de resolución nunca degrada a `all`.
- **Auditoría.** `support.tenant_read` incorpora en `afterState` `scope` y `locationFiltered` (`all`/`false`, `location`/`true`, `unresolved`/`null`), a partir de un colector
  explícito, de escritura única y por petición, propagado controlador → servicio → resolutor. No almacena identificadores de ubicación ni valores de query. `unresolved`
  significa «no se trazó alcance», no «sin restricción». Se conserva el comportamiento fail-closed del interceptor y el contrato de `StockReader`.
- **Evidencia.** Heredada del APPLY de la unidad (pruebas unitarias con mocks: 162/162, ESLint y ambos `tsc` en verde); no se repitió al hacer el commit y el repositorio no
  conserva su salida (`[NV]`). La integración `ISO-SUP-18` se corrigió en el mismo commit pero **no se ejecutó**.
- **`NO VERIFICADO`:** PostgreSQL y RLS, aislamiento real entre dos tenants, filtros por tenant en agregados y paginación, integración HTTP y de inyección (incluido que el
  colector leído por el interceptor es el escrito por el resolutor).
- **Sigue abierto:** U-R2 no está completa; las demás superficies de `WSR-H6-D1` no están migradas; las decisiones P-A–P-E no se resuelven. No se publica ni despliega `develop`.

### Nota (2026-12-10) — restricción de publicación y despliegue: vigente — `APROBADO` `[C]`

Decisión comunicada por el propietario el 2026-12-10, sin evidencia primaria preservada. Se conserva sin editar el texto anterior.

- «No se publica ni despliega `develop`» **sigue vigente**.
- Se aplica **también a la historia reconstruida**, en cualquier rama o pull request.
- Haber cumplido el criterio de cierre técnico de U-R2 **no la levanta**.
- **Solo una decisión posterior y expresa del propietario** puede levantarla.
- El «U-R2 no está completa» del apartado anterior es histórico: el cierre técnico de U-R2, con sus límites, está en
  [ADR-0044](0044-stock-reads-respect-location-scope.md) y en el [registro de pendientes](../roadmap/pending-register.md).

## Nota de redacción (2026-12-10)

El 2026-12-10 se añadió una nota fechada sobre la restricción de publicación y despliegue; el texto anterior de este ADR se conserva sin editar.

**Secuencia local ya realizada** (leída del registro local de Git `[V]`; solo en local, sin publicar; no se hizo `fetch`): el 2026-12-09 la rama local `develop` se renombró a una referencia local que no se publica; se creó una nueva `develop` local en `b6d63c5`; se aplicó a ella un único cherry-pick, cuyo resultado es `6b82ba2`; y después se añadieron `b34bec3` y `b0f7a3e` (2026-12-10). **La reconstrucción definitiva del rango no publicado** (commits posteriores a `e059f7d`, con commits nuevos) **sigue pendiente y no se ha ejecutado:** esos commits conservan sus hashes originales. Cuando se ejecute, **solo los hashes de ese rango** se resolverán con el [mapa de la reescritura](../security/history-rewrite-map-2026-12-10.md); la actualización integral de ese mapa se difiere hasta entonces. Nada de esto autoriza publicar: la restricción de esta nota sigue vigente.


## Nota (2026-12-16) — RP-1 implementado: `POST /auth/register` retirado — `IMPLEMENTADO` · `VERIFICADO`

La retirada aprobada como diseño el 2026-11-12 se implementó el 2026-12-16 (paquete de cierre de FASE 19, `[C]`). La ruta ya no
existe (404 genérico; prueba F5-4), la página web `/register` y su ruta pública del middleware se eliminaron, y las pruebas
crean empresas con un helper de pruebas que usa los mismos servicios de aprovisionamiento (`apps/api/test/provision-tenant.ts`),
nunca una ruta HTTP. El arranque de desarrollo (`tools/pg-verify/dev-server.ts`) imprime los pasos fuera de banda (seed del
administrador de plataforma, creación de la empresa e invitación) en lugar de llamar a la ruta. La única vía de alta de empresas
es la de este ADR: el administrador de plataforma crea la empresa y su administrador entra por invitación.
