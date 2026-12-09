import { ForbiddenException } from '@nestjs/common';

/**
 * WSR-H6 U-R1 / ADR-0044: who is reading stock, as a discriminated union built ONCE per request by
 * `TenantGuard` (owner decision 2026-12-09, option A) and read by the stock consumers through
 * `@CurrentStockReader()`.
 *
 *  - `tenant-user`: an authenticated tenant user. `userId` is a real `users.id` of `tenantId`.
 *  - `platform-support`: a platform admin reading the tenant under an active support session.
 *    `adminId` is a `platform_admins.id`; it is NEVER a `users.id` and no variant carries it under a
 *    `userId` field, so the type itself rules out the confusion.
 *
 * The reader deliberately carries NO scope. The location scope is resolved inside the service's own
 * transaction by `LocationAuthorizationService.resolveStockScope`, once per request.
 */
export type StockReader =
  | { readonly kind: 'tenant-user'; readonly tenantId: string; readonly userId: string }
  | { readonly kind: 'platform-support'; readonly tenantId: string; readonly adminId: string; readonly supportSessionId: string };

function assertNonEmpty(value: unknown): asserts value is string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new ForbiddenException('No resolvable tenant context.');
  }
}

/** A tenant user reader. Every field must be a non-empty string; anything else is refused (fail closed). */
export function tenantUserReader(tenantId: string, userId: string): StockReader {
  assertNonEmpty(tenantId);
  assertNonEmpty(userId);
  return Object.freeze({ kind: 'tenant-user', tenantId, userId });
}

/** A support-session reader. `adminId` is a platform admin id, never a tenant user id. */
export function platformSupportReader(tenantId: string, adminId: string, supportSessionId: string): StockReader {
  assertNonEmpty(tenantId);
  assertNonEmpty(adminId);
  assertNonEmpty(supportSessionId);
  return Object.freeze({ kind: 'platform-support', tenantId, adminId, supportSessionId });
}
