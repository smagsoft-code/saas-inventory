import { ForbiddenException, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { PlatformAdminsRepository } from '../../auth/repositories/platform-admins.repository';
import { PlatformSupportSessionsRepository } from '../../auth/repositories/platform-support-sessions.repository';
import { TenantMembershipsRepository } from '../../auth/repositories/tenant-memberships.repository';
import { TenantsPlatformRepository } from '../../auth/repositories/tenants-platform.repository';
import { withTenantTransaction } from '../../database/tenant-context';
import { IS_PLATFORM_ONLY_KEY } from '../decorators/platform-only.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { loadEffectivePermissions } from '../permissions/load-effective-permissions';
import { assertPlatformAdminActive } from './assert-platform-admin-active';

/**
 * "What tenant, and what can you do?" — api.md#request-flow's Tenant Guard. Resolves tenant scope
 * exclusively from the already-verified token claims (never client input — multi-tenancy.md), and
 * loads the caller's effective permissions (ADR-0009) for PermissionsGuard to check afterward.
 * Runs after JwtAuthGuard in the global guard chain (common.module.ts) — a route without a
 * resolvable tenant is rejected with 403, except @Public() routes.
 *
 * 016-C / ADR-0033: the token now carries both `sub` (users.id, unchanged) and `identityId`
 * (identities.id). Tenant scope is still resolved *only* from the verified token's `tenantId`
 * claim — never client input. What changed is the live-status check below: one JOINed
 * `app_platform` read (`TenantMembershipsRepository.findActiveForIdentityAndTenant`) now confirms,
 * in a single round trip, that the `(identityId, tenantId)` membership exists and is `active`,
 * that `tenants.status`, `identities.status` and `users.status` are all `active` and the user is
 * not soft-deleted, AND that the membership's `user_id` matches the token's `sub` (structurally
 * ruling out a tampered/stale token). This folds PROMPT 011-A (tenant status) and 011-B (user
 * status) into the same query and extends the identical "revoke without waiting for JWT expiry"
 * property to identity and membership status. One tenant transaction then loads effective
 * permissions (ADR-0009). A session's JWT is always scoped to exactly one tenant; changing tenant
 * requires a fresh login/selection (switch-tenant is a later prompt).
 *
 * @PlatformOnly() routes (FASE 11's SuperAdmin endpoints) take a third path, structurally
 * separate from both of the above: they require a verified `platformPrincipal` (set by
 * JwtAuthGuard from a platform-context token) and never touch tenant RBAC at all — no
 * `tenantContext`, no `loadEffectivePermissions` call, no permission catalog lookup. This is what
 * rule 13 of this phase means by "never protect platform operations with the tenant
 * PermissionsGuard" — there is nothing for that guard to check on these requests in the first
 * place, by construction.
 *
 * PROMPT 011-A: tenant scope is resolved from the verified token, but *whether that scope is
 * currently allowed to operate* is not a token claim — it is read fresh from `tenants.status` on
 * every request (never frozen into the JWT, which would leave a suspended tenant operable until
 * the access token's TTL naturally expired). A JWT issued while a tenant was `active` must stop
 * working the moment that tenant is suspended, not merely from its next login/refresh — this is
 * the single central enforcement point for that, so no controller anywhere re-checks
 * `tenants.status` on its own.
 *
 * PROMPT 011-B: the identical live-read principle applies to the *user*, not only the tenant.
 * `login()`/`refresh()`/`me()` (auth.service.ts) already re-fetch the user and check
 * `user.status === 'active'` on every one of those calls — but nothing previously did the same
 * for an already-issued access token's ordinary tenant-scoped requests: `loadEffectivePermissions`
 * only ever reads `user_roles`/`role_permissions`, never `users`, so a disabled user's still-valid
 * token kept working until it naturally expired. Fixed here, in the same transaction that already
 * loads permissions, via `UsersRepository.findById` (tenant- *and* user-id-scoped — this is also
 * what structurally guarantees `user.tenant_id == tenant.id`, per §15: a user row from a different
 * tenant can never match this WHERE clause, so nothing further is needed to rule that out) —
 * indexed on the same `(tenant_id, id)` primary key every other tenant-scoped lookup in this
 * codebase already uses, not a new query shape.
 */
@Injectable()
export class TenantGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tenantMembershipsRepository: TenantMembershipsRepository,
    private readonly platformSupportSessionsRepository: PlatformSupportSessionsRepository,
    private readonly tenantsPlatformRepository: TenantsPlatformRepository,
    private readonly platformAdminsRepository: PlatformAdminsRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<FastifyRequest>();

    const isPlatformOnly = this.reflector.getAllAndOverride<boolean>(IS_PLATFORM_ONLY_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPlatformOnly) {
      if (!request.platformPrincipal) {
        throw new ForbiddenException('Platform admin context required.');
      }
      return true;
    }

    const principal = request.authPrincipal;
    if (!principal?.tenantId || !principal.identityId) {
      // ADR-0036 extension: no tenant JWT, but this may be a Platform Admin browsing an ordinary
      // tenant route under an active support session (`extractAccessToken` already falls back to
      // `platform_access_token`, so JwtAuthGuard has already verified them and set
      // `platformPrincipal`). Deliberately GET-only — a support session never gets tenant-scoped
      // write access through the general tenant API; the curated `PlatformSupportController`
      // (its own separate `SupportSessionGuard`) is the only write surface (ADR-0036 §9/§20: never
      // gate support via tenant RBAC, never let SUPPORT_WRITE default to full tenant access).
      if (request.platformPrincipal && request.method === 'GET') {
        // WSR-H6 U1: live admin status on every support read-through request (fail closed), before any session read.
        await assertPlatformAdminActive(this.platformAdminsRepository, request.platformPrincipal.adminId);
        const session = await this.platformSupportSessionsRepository.findActiveForAdmin(
          request.platformPrincipal.adminId,
        );
        if (session) {
          const tenant = await this.tenantsPlatformRepository.findById(session.tenantId);
          if (tenant && tenant.status === 'active') {
            request.supportSession = {
              supportSessionId: session.id,
              tenantId: session.tenantId,
              mode: session.mode as 'read' | 'write',
              reason: session.reason,
              startedAt: session.startedAt,
              expiresAt: session.expiresAt,
            };
            request.tenantContext = {
              // Sentinels, never a real `users`/`identities` row — a support session has neither.
              // Nothing reads these for a GET-only request except `@CurrentTenant()` (tenantId
              // only); `@CurrentUser()` reads `authPrincipal`, which is never set here, so any
              // route still depending on it correctly 401s instead of silently using a fake user.
              userId: request.platformPrincipal.adminId,
              identityId: request.platformPrincipal.adminId,
              tenantId: session.tenantId,
              tenantSlug: tenant.slug,
              // Unused by PermissionsGuard for a support principal (it short-circuits on
              // `request.supportSession` before ever reading this) — left empty rather than
              // duplicating the full catalog computation TenantGuard has no other reason to do.
              permissions: [],
            };
            return true;
          }
        }
      }
      throw new ForbiddenException('No resolvable tenant context.');
    }

    // One live cross-tenant read via app_platform (BYPASSRLS): the `(identityId, tenantId)`
    // membership must exist and be `active`, and `tenants.status` / `identities.status` /
    // `users.status` must all be `active` with the user not soft-deleted. This gates *whether*
    // this identity may still operate in this tenant at all — deliberately separate from RLS,
    // which gates *isolation between* tenants. Folds PROMPT 011-A (tenant status) + 011-B (user
    // status) into one query and extends the same immediate-revocation property to identity and
    // membership status (ADR-0033). `context.userId !== principal.userId` catches a token whose
    // `sub` no longer matches its identity's membership for this tenant (tampering / staleness).
    const membership = await this.tenantMembershipsRepository.findActiveForIdentityAndTenant(
      principal.identityId,
      principal.tenantId,
    );
    if (!membership || membership.userId !== principal.userId) {
      throw new ForbiddenException('Tenant access is not active.');
    }

    const permissions = await withTenantTransaction(principal.tenantId, (tx) =>
      loadEffectivePermissions(tx, principal.userId),
    );

    request.tenantContext = {
      userId: principal.userId,
      identityId: principal.identityId,
      tenantId: principal.tenantId,
      tenantSlug: principal.tenantSlug,
      permissions,
    };
    return true;
  }
}
