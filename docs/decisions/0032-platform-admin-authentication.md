# ADR-0032: Platform-Admin (SuperAdmin) Authentication

## Status

Accepted.

## Context

[multi-tenancy.md#superadmin-vs-tenant](../architecture/multi-tenancy.md#superadmin-vs-tenant) and
[modules.md#administration](../architecture/modules.md#administration) already establish that a
SuperAdmin is a structurally separate identity (`platform_admins`, not a role inside `users`) and
that ADMINISTRATION owns "system-level configuration that only a SuperAdmin can change." Prompt 04
(ADR-0030) built the full tenant-user authentication stack — JWT access tokens, opaque
server-tracked refresh tokens with rotation/reuse-detection, CSRF double-submit — but deliberately
left `platform_admins` unauthenticated: `auth_refresh_tokens.tenant_id`/`user_id` are `NOT NULL`,
and that schema file's own header comment says "platform_admins have no login endpoint yet (not
requested)... a future platform_admin auth pass adds its own table/migration rather than
retrofitting nullability onto this one."

FASE 11 (roadmap.md) is the first phase whose scope actually requires a SuperAdmin to authenticate
— system-level tenant-lifecycle management (list/suspend/activate a company) needs an actor to act
as. This is that "future pass." No ADR previously specified the mechanism, and the roadmap's
FASE 11 prompt explicitly requires proposing one rather than inventing it silently (§13/§56 of that
prompt).

## Decision

**Platform-admin authentication is a second, structurally independent instance of the exact same
session pattern ADR-0030 established for tenant users — never a shared code path, and never gated
by tenant RBAC.**

1. **Distinct JWT payload shape, one shared secret.** A tenant access token carries `tenantId`/
   `tenantSlug`; a platform access token carries `context: 'global'` and never a `tenantId` —
   `common/tokens/access-token-payload.ts`'s `AccessTokenPayload` union. Both are verified by the
   same `JwtAuthGuard` call (one JWT secret, `AUTH_CONFIG.jwtSecret`) — the separation is the
   payload's own shape, not a second secret, matching multi-tenancy.md's "distinct token
   type/claim" language literally. `JwtAuthGuard` sets `request.platformPrincipal` (never
   `request.authPrincipal`) when it verifies a platform-shaped payload.
2. **`platform_admin_refresh_tokens`, not `auth_refresh_tokens`.** A new, platform-scoped table
   (migration `0022`, no `tenant_id`, no RLS — same access-by-`GRANT`-only posture as
   `platform_admins` itself) stores the opaque refresh token, so a platform-admin session can be
   revoked (logout, reuse-detection) exactly like a tenant session, without touching the
   `NOT NULL` tenant columns ADR-0030 fixed on `auth_refresh_tokens`.
3. **Distinct cookies, distinct path scope.** `platform_access_token`/`platform_refresh_token`/
   `platform_csrf_token` (never `access_token`/`refresh_token`/`csrf_token`) — a browser holding
   both a tenant session and a platform-admin session (an operator testing locally) can never have
   one silently overwrite or get sent alongside the other. The refresh cookie is scoped to
   `/api/v1/platform/auth` (mirroring `auth-cookies.util.ts`'s own `/api/v1/auth` scoping for the
   tenant cookie).
4. **`TenantGuard` routes `@PlatformOnly()` routes to a third path, not `PermissionsGuard`.** A
   route marked `@PlatformOnly()` requires `request.platformPrincipal` and returns immediately —
   it never resolves `tenantContext`, never calls `loadEffectivePermissions`, and is never gated by
   `@RequirePermissions()` (there is no tenant permission catalog entry for a platform route, by
   design). This is the literal mechanism behind rule 13's "never protect platform operations with
   the tenant PermissionsGuard": there is nothing for that guard to check on these requests, by
   construction, not by convention alone.
5. **No self-service platform-admin registration.** `PlatformAdminsRepository` has no `create`
   method and `PlatformAuthController` has no `register` route — multi-tenancy.md's "narrow,
   explicit... not 'log in as any tenant user' by default" posture applied to the admin's own
   identity: a public endpoint that could mint a SuperAdmin account would itself be the P0
   privilege-escalation risk threat-model.md already names. The first platform admin is provisioned
   out-of-band — a bootstrap seed script (`database/seeds/platform-admin.ts`, opt-in via
   `PLATFORM_ADMIN_EMAIL`/`PLATFORM_ADMIN_PASSWORD` env vars, never run as part of the default demo
   seed) or a direct database insert.
6. **Auditing platform actions required a real, narrow grant addition.** `app_platform` had
   `SELECT`-only on `audit_log` (migration `0002`) because no platform-level write path existed
   before this phase. Migration `0022` adds `GRANT INSERT ON audit_log TO app_platform`, and
   `PlatformAuditLogService` (parallel to the existing tenant-scoped `AuditLogService`) is the first
   code to use it — writing `actor_type = 'platform_admin'`, `tenant_id` set only when the action
   targets one tenant.

## Alternatives considered

- **Model a SuperAdmin as a `users` row with a special role/flag.** Rejected outright — this is
  exactly what ADR-0004/multi-tenancy.md already rejected for the identity table itself; doing it
  only at the session layer while `platform_admins` stays a separate table would reintroduce the
  same confusable-shape risk one level up (a tenant session token structurally indistinguishable
  from a platform one).
- **A second JWT signing secret for platform tokens.** Rejected as unnecessary complexity: the
  payload shape (`context: 'global'`, no `tenantId`) is already how multi-tenancy.md describes the
  distinction ("distinct token type/claim"), and every consumer of the token (`JwtAuthGuard`,
  `TenantGuard`) inspects the payload's shape, never the secret it was signed with. A second secret
  would add an env var and a rotation surface without closing a gap the payload shape doesn't
  already close.
- **Gate `@PlatformOnly()` routes with a "platform" pseudo-permission checked by the existing
  `PermissionsGuard`.** Rejected — this is precisely the anti-pattern rule 13 warns against: it
  would put a tenant-RBAC-shaped permission code inside the same catalog `core.roles.assign` can
  grant, creating a path (however indirect) from tenant role configuration toward platform access.
  Structural separation (a different guard branch, reading a different request field populated by a
  different token shape) cannot be bridged by editing `role_permissions`.
- **Reuse `auth_refresh_tokens` with a nullable `tenant_id`/`user_id`.** Rejected per `12-auth.ts`'s
  own header comment anticipating exactly this decision: retrofitting nullability onto an already-
  applied, RLS-`NOT NULL`-tenant-scoped table for a fundamentally different actor type is worse than
  a new, purpose-shaped table with no RLS to begin with.

## Consequences

- `common/tokens/access-token-payload.ts`'s `AccessTokenPayload` is a discriminated union; any
  future code reading a verified payload must narrow it (`isPlatformAccessTokenPayload`) before
  assuming tenant fields exist.
- Every future SuperAdmin-only capability (platform metrics, global configuration/plans — none
  built this phase) reuses this exact mechanism: `@PlatformOnly()` + `CurrentPlatformAdmin()` +
  `PlatformAuditLogService`, never a bespoke authorization path.
- "Impersonate a tenant for support" remains the explicit, separate, `PENDING DECISION` item
  multi-tenancy.md already flagged — this phase's platform-admin identity has no mechanism to
  assume a tenant user's session, by construction (a platform token never carries a `tenantId`, and
  `TenantGuard` never resolves one from it).

## Addendum 2026-12-15 — live admin-status check on `@PlatformOnly()` routes (`F19-PLATFORM-ADMIN-STATUS`, FASE 19 B1a)

*Addendum, not a rewrite: the Decision above stays as written and is read together with this section. Where this section
differs from point 4 of the Decision, this section governs from the date shown.*

**Origin and authority.** Decision of the owner communicated in the working session of 2026-12-15 `[C]` (no primary
evidence preserved; 2026-12-15 is the date of recording). It resolves the remedy question left open by
`F19-PLATFORM-ADMIN-STATUS` in the [pending register](../roadmap/pending-register.md), which recorded that the
`@PlatformOnly()` branch only required a `platformPrincipal` and that `platform_admins.status` was read only at login,
refresh and `GET /platform/auth/me`.

**What changes with respect to point 4 of the Decision.** The `@PlatformOnly()` branch of `TenantGuard` no longer
"returns immediately". After checking that a `platformPrincipal` exists, it reads `platform_admins.status` for that
`adminId` **on every request** (no cache, never the JWT) through the existing `assertPlatformAdminActive` helper.

1. **Only `active` continues.** A missing admin row, any status other than `active`, or any error while reading it
   ends in the same generic `403`. The check fails closed.
2. **Where it runs.** Inside `TenantGuard`, which is global and runs before the CSRF guard, `PermissionsGuard`,
   interceptors and pipes. A rejected request therefore creates no `tenantContext`, reaches no controller, and produces
   no read-audit row or any other effect.
3. **Scope.** Every `@PlatformOnly()` route: `platform/tenants` (including the admin-invitation routes),
   `platform/summary`, `platform/support-sessions` (`start`, `current`) and the curated `platform/.../support`
   routes. `login`, `refresh` and `logout` are `@Public()` and never reach this branch; they keep their own status
   checks.
4. **One explicit exception.** `POST /platform/support-sessions/current/end` stays allowed for a non-active admin, so
   that an admin who has been disabled can still end their own support session. The exception is an explicit marker
   (`@AllowInactivePlatformAdmin()`), read from the **handler only** — never from the class, so a marker on a controller
   cannot silently open all its routes — and never a comparison of route paths. The exception waives **only** the
   status check: a verified access token, a `platformPrincipal`, CSRF and every other control still apply.
5. **`GET /platform/support-sessions/current` is not exempt.** This supersedes, for that route only, the sentence of
   [ADR-0036](0036-tenant-onboarding-and-support.md), section «Actualización U1e (2026-12-08)», that kept `current` and
   `end` allowed to a disabled admin; the exemption of `end` is kept. (Code comments that call that exemption "decision
   D3" use a label that does not match ADR-0036, where D3 refers to ADR-0043; the reference to follow is U1e.) ADR-0036
   is not edited by this addendum; the point is recorded here, and a one-line pointer from ADR-0036 is left to the
   documentary reconciliation block.

**Not changed, and out of scope.** No session-version mechanism, no change of token lifetimes, no change to the tenant
branch or to the support read-through branch (which already check the status). The administrative disable flow (`B1b`:
who may disable an admin, revoking refresh tokens, closing open support sessions) is **separate and not decided here**.
Until it exists, a disabled admin's open support session row stays `active` until it expires or is ended, although every
use of it is already refused; and existing refresh tokens are not revoked, although `refresh` already refuses a
non-active admin. If an admin is re-enabled, those refresh tokens and an unexpired open support session become usable
again without re-authentication; and the still-`active` session row may keep showing in listings or banners although
its use is refused. Both belong to `B1b`.

**Consequences.** One primary-key read of `platform_admins` per platform request (low-volume surface). A disabled admin
now receives `403` instead of continuing to operate until the access token expires (~15 minutes by default).
`GET /platform/auth/me` and the curated support routes check the status again in their own layer; that redundancy is
kept as defence in depth and is not removed by this addendum.

**Status of evidence.** This addendum records a design decision. Whether the implementation and its tests exist and what
was run are recorded in the pending register and the commit that implements it, not here.

## Addendum 2026-12-15 (second) — platform-admin lifecycle: disable, re-enable, password change and the credentials epoch (`F19-PLATFORM-ADMIN-STATUS`, FASE 19 B1b)

*Addendum, not a rewrite. It completes the previous addendum: the paragraph "Not changed, and out of scope" there left the disable flow to B1b; this section is that flow. From this date, three statements of that paragraph no longer hold and this section governs: "no session-version mechanism" (the epoch is one), "no change to the support read-through branch" (it now compares the session epoch), and that a re-enabled admin gets old refresh tokens and sessions back (it does not).*

**Origin and authority.** Five decisions of the owner, communicated in the working session of 2026-12-15 `[C]` (no primary evidence preserved): (1) a persisted credentials epoch plus transactional operations and row locks, with no residual 900 s window; (2) operator script only, **no HTTP endpoint** for disable, enable or any lifecycle administration; (3) the last active admin cannot be disabled and nobody can disable themselves (an operator script has no authenticated identity, so the self-disable refusal rests on the operator DECLARING who they are: the declaration is mandatory for disable and a declaration that matches no admin is an error — it is a declared, not authenticated, identity); (4) scope: pending invitations the admin issued are revoked, a password change invalidates credentials and sessions, and the seed script never re-enables a `disabled` admin by itself; (5) this brief addendum instead of a new ADR.

**Mechanism.**

1. **Epoch.** `platform_admins.credentials_valid_since` (`timestamptz NOT NULL DEFAULT now()`, migration `0053`, additive). It is set with the database clock in the same statement that disables, re-enables or changes the password: `GREATEST(date_trunc('milliseconds', clock_timestamp()), previous + 1 ms)`, so it is strictly increasing at millisecond precision and never depends on the application clock.
2. **Deviation from "compare `iat`".** A JWT `iat` has one-second precision and `timestamptz` finer. Any ordering comparison (`iat >= epoch`) must either let a token minted earlier in the same second as the cut-off survive, or reject one minted later in that second. Neither is acceptable, so the platform access token carries `cv` = the epoch in milliseconds and a credential is valid **only if it equals** the admin's current epoch (a claim, not a clock comparison). Refresh tokens and support sessions store the epoch they were issued under (nullable; `NULL` is never valid). No waiting window is needed: a login after the bump reads the new epoch at once; a request carrying an older one is refused. The same-second case is tested at the guard (`assert-platform-admin-active.spec.ts`: same second, one millisecond apart, refused; exact match accepted).
3. **Where it is checked.** Access token: `assertPlatformAdminActive` (every `@PlatformOnly()` request, the existing read, which now also compares `cv`); refresh: under the lock below; support session: `SupportSessionGuard` and the read-through in `TenantGuard` compare the session's epoch with the admin's. A credential older than the epoch stays rejected after re-enable.
4. **Locks and transactions.** `PlatformDatabase` is Drizzle over postgres-js, so `.transaction()` and `SELECT … FOR SHARE/UPDATE` are real (exercised in the integration suite). Login, refresh and support `start` read the admin row `FOR SHARE` inside the transaction that inserts their rows. Lifecycle operations lock every **active** admin row `FOR UPDATE` in id order and then the target (this also serialises two concurrent disables, so "the last active admin" cannot be raced). Refresh rotation is conditional (`UPDATE … WHERE revoked_at IS NULL`, affected rows checked); the loser of two concurrent refreshes is treated as token reuse.
5. **Operations** (`platform-admin-lifecycle.core.ts`, wrapped by `PlatformAdminLifecycleService`; one transaction each): *disable* sets `disabled`, bumps the epoch, revokes live refresh tokens, ends active support sessions (write mode included), revokes `pending`/`sent` invitations issued by the admin, and audits; *enable* sets `active`, bumps the epoch and re-asserts the same closures, never restores anything, and requires a new login (enabling an already active admin is a no-op); *password change* bumps the epoch and closes refresh tokens and sessions, and — **updated 2026-12-16 (residual R1; the first B1b commit `3ba039e` said "invitations stay", which this supersedes; owner decision `[C]`)** — also revokes the `pending`/`sent` invitations the admin issued, exactly as a disable does, in the same transaction and with the same mechanism (`revokePendingInvitationsIssuedBy`): an invitation revoked that way can no longer be accepted (an accept racing the change either commits first and stays `accepted`, or waits on the invitation row and is refused with a generic `401`), and invitations already `accepted` are never touched. Lock order is unchanged: the admin row first, then the invitations, as in A2 (A1 takes the invitation row first and never the admin row). Repeating an operation changes nothing: only live rows are touched and `revoked_at` is never overwritten. Any error rolls everything back.
6. **Audit.** `actor_type = 'system'`, `actor_id = NULL` (an operator script has no authenticated identity), reason in `after_state` (`admin_disabled`, `admin_enabled`, `password_changed`; the ended sessions carry the same reason), written inside the same transaction. A declared operator (`PLATFORM_ADMIN_OPERATOR_EMAIL`, required for disable) is used only to refuse a self-disable and is recorded as a *declaration*, never as the actor.
7. **Operator scripts.** `database/seeds/platform-admin-lifecycle.ts` (`disable` | `enable`) and `database/seeds/platform-admin.ts`, which now refuses a non-active admin unless `PLATFORM_ADMIN_REENABLE=true` is set deliberately, and treats its password update as a password change (epoch, revocations, audit). Neither prints a secret.

**Consequences and known limits.** The handler-level waiver of the previous addendum (`POST …/current/end`) now waives only the STATUS check: the admin row must exist and the token epoch must still match, so a stolen older token cannot end the legitimate new session. **Updated 2026-12-16 (residuals A1, A2, D of the first B1b commit; this supersedes the two statements of the same paragraph that read, in the earlier text, "Accepting an invitation and creating one are NOT serialised with a disable" and "A replayed, already-revoked refresh token closes the admin's whole refresh family"; the earlier wording is in Git, commit `3ba039e`).** Acceptance, creation and re-sending of invitations ARE serialised with a disable, through the invitation row and the issuer's row (owner decision `[C]`, no primary evidence preserved): *accepting* runs the invitation CAS and then the identity CAS in ONE `app_platform` transaction (the invitation first, because that is the row a disable also needs), so an acceptance that loses the race gets a generic `401`, activates nothing and issues no session, and one that commits first is never turned into a revocation; *creating or re-sending* takes `FOR SHARE` on the issuing admin's row, re-checks status and epoch and inserts (and, for a re-send, supersedes the previous invitation) in the same transaction, so a disabled or stale-epoch issuer gets `403` and leaves no live invitation (`createTenant` also checks the issuer before provisioning, and the existing compensation covers a refusal at the locked check). The lock order is `platform_admins` then the invitations, the same as the lifecycle, so the two cannot deadlock. The audit write of an issuance stays outside the transaction (best effort, as before). `GET …/support-sessions/current` does not compare the epoch (it can list a pre-migration session with a NULL epoch until it expires, although every use of it is refused). A disable of an admin already `disabled` does not bump the epoch, and nothing makes the epoch monotonic against a manual SQL write. One-time effect at deploy: tokens issued before the migration carry no `cv`, so every platform admin must log in once. Replaying an already-revoked refresh token depends on the epoch it was issued under (residual D, owner policy ratified 2026-12-16 `[C]`): a token revoked under an OLDER epoch than the admin's current one (revoked by a disable, re-enable or password change) gets `401`, closes nothing and is logged as a structured event (`platform_refresh_old_epoch_reuse`, admin id and token row id only — never a token or hash), so an old cookie cannot log the legitimate admin out; a token of the CURRENT epoch that is revoked — rotated, or revoked by a normal logout, both leave the epoch unchanged — and is replayed (including the loser of two concurrent refreshes) still closes every live refresh token of the admin as a compromise response, so a replayed logout cookie can still log the admin out. A missing admin or a NULL epoch counts as "not current" (no mass revocation; the log carries `reason`); a read error propagates and never becomes a decision. Known limits of this update: the already-active-identity branch of `createTenant` is protected only by the early, unlocked issuer check (it issues no invitation, so there is no locked step); a refusal at the locked check after provisioning compensates the tenant (suspended) and user but leaves the `tenant.created` / `tenant_admin.provisioned` audit rows and the pending identity and membership, with no compensation audit row; a resend does not check whether its supersede `revoke` matched a row; `revokeInvitation` takes no issuer lock (it only removes access). While a disable transaction is open it holds locks on all active admin rows, so platform logins queue briefly. A disable is effective from the NEXT request: a request already past the guards (e.g. an in-flight write-mode support request) can still complete after the disable commits. A status changed by hand with SQL (not through the lifecycle) is still gated by the B1a status check but does **not** bump the epoch: only the lifecycle operations are authoritative. `GET /platform/auth/me` keeps its double read. Audit rows of support-session start remain best effort outside the transaction (unchanged). The action codes of this flow are not yet in the audit-retention proposal.

**Status of evidence.** This addendum records the design and what it required. Which tests and runs exist is recorded in the commit and the pending register, not here.


## Addendum 2026-12-16 — ratification of the B1 remedy (`F19-PLATFORM-ADMIN-STATUS`)

The owner **ratified** the two 2026-12-15 addenda above (B1a: live admin-status check on `@PlatformOnly()` routes; B1b: disable,
re-enable, password change and the credentials epoch) as the remedy of `F19-PLATFORM-ADMIN-STATUS`, as part of the FASE 19 closure
decision package of 2026-12-16 `[C]`. The verification is recorded in the pending register ("Cierre técnico de FASE 19
(2026-12-16)"): the integration suites `platform-admin-status`, `platform-admin` and the serial lifecycle suites passed on a
disposable PostgreSQL 16.15. Nothing else in this ADR changes.
