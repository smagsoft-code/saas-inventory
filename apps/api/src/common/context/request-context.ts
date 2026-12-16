/**
 * Cross-cutting per-request context, made available via NestJS's request scope
 * (backend.md#cross-cutting-concerns): the verified identity from the JWT (AuthPrincipal, set by
 * JwtAuthGuard) and the resolved tenant scope + effective permissions (TenantRequestContext, set
 * by TenantGuard). Attached directly to the Fastify request object rather than an
 * AsyncLocalStorage store — simpler, and "request scope" is the architecture's own documented
 * alternative to ALS for this purpose.
 */
import type { FastifyRequest } from 'fastify';
import type { StockReadTrace } from './stock-read-trace';
import type { StockReader } from './stock-reader';

export interface AuthPrincipal {
  /** `users.id` — the tenant-scoped principal (unchanged by 016-C). */
  userId: string;
  /** `identities.id` — the global identity this user belongs to (016-C / ADR-0033). */
  identityId: string;
  tenantId: string;
  tenantSlug: string;
}

export interface TenantRequestContext extends AuthPrincipal {
  /** Effective permission codes for this user, resolved once per request by TenantGuard
   * (user_roles -> role_permissions), per ADR-0009. */
  permissions: string[];
}

/** The verified identity of a platform_admins row — structurally separate from AuthPrincipal
 * (never a `tenantId` field of any kind), per multi-tenancy.md#superadmin-vs-tenant. Set by
 * JwtAuthGuard when the verified token is a platform (SuperAdmin) token, never alongside
 * `authPrincipal` on the same request. */
export interface PlatformPrincipal {
  adminId: string;
  /** B1b: the `cv` claim of the verified platform access token (`undefined` when the token carries none, which is never valid). */
  credentialsVersion?: number | undefined;
}

/** ADR-0036 — set by `SupportSessionGuard` once a live `platform_support_sessions` row is
 * confirmed for the caller on the route's `:tenantId`. Absent on every route not marked
 * `@RequireSupportSession()`. This is what every support-scoped controller/audit write reads to
 * know "which session, which mode" — never re-derived from client input. */
export interface SupportSessionContext {
  supportSessionId: string;
  tenantId: string;
  mode: 'read' | 'write';
  reason: string;
  /** ADR-0036 extension — carried so `AuthService.meAsSupport()` can surface the "MODO SOPORTE"
   * banner's countdown on the tenant frontend without a second DB read. */
  startedAt: Date;
  expiresAt: Date;
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by JwtAuthGuard once a tenant-scoped access token is verified. Absent on public routes
     * and on platform-admin-authenticated requests. */
    authPrincipal?: AuthPrincipal;
    /** Set by JwtAuthGuard once a platform (SuperAdmin) access token is verified. Absent on every
     * other request. */
    platformPrincipal?: PlatformPrincipal;
    /** Set by TenantGuard once the tenant scope + permissions are resolved. Absent on public
     * routes, @PlatformOnly() routes, and on any route JwtAuthGuard already rejected. */
    tenantContext?: TenantRequestContext;
    /** Set by SupportSessionGuard — see SupportSessionContext. */
    supportSession?: SupportSessionContext;
    /** WSR-H6 U-R1 — set by TenantGuard, in the same step as `tenantContext`, only for a tenant user or a
     * support read-through request. Absent on public and `@PlatformOnly()` routes. Carries no scope. */
    stockReader?: StockReader;
    /** WSR-H6 U-R2 — server-made, write-once collector of the scope a stock read was resolved under; read by SupportReadAuditInterceptor. */
    stockReadTrace?: StockReadTrace;
    /** Set by the correlation-id hook (main.ts) on every request, including public ones. */
    correlationId: string;
  }
}

export function getAuthPrincipal(request: FastifyRequest): AuthPrincipal | undefined {
  return request.authPrincipal;
}

export function getTenantContext(request: FastifyRequest): TenantRequestContext | undefined {
  return request.tenantContext;
}

export function getPlatformPrincipal(request: FastifyRequest): PlatformPrincipal | undefined {
  return request.platformPrincipal;
}
