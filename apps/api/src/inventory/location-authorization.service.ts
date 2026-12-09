import { ForbiddenException, Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import type { StockReadTrace } from '../common/context/stock-read-trace';
import type { StockReader } from '../common/context/stock-reader';
import { locations, roles, userLocationAssignments, userRoles } from '../database/schema';
import type { TenantTransaction } from '../database/tenant-context';
import { ALL_LOCATIONS_SCOPE, locationsScope, type StockScope } from './stock-scope';

/**
 * ADR-0024 / database.md#location-scoped-authorization's guard, deliberately deferred by FASE 7
 * ("this phase only manages the assignment data itself") and built now. A permission check
 * (RequirePermissions on the route) answers "can this user do this kind of thing at all" — this
 * answers "can this user do it *at this specific location*." Both are required; neither substitutes
 * for the other.
 *
 * Implemented as a plain injectable rather than a route guard: several FASE 8 operations (transfer
 * dispatch/receive) only know the target location after the entity (the transfer) has been loaded
 * and locked inside the service's own transaction — a route-level guard would have to re-derive that
 * same lookup from the raw, not-yet-validated request body ahead of the service, duplicating work and
 * losing the transaction/lock context. Called explicitly, at the point the target location is known,
 * by every FASE 8 write path that touches a specific physical location (adjustments, transfer
 * prepare/dispatch/receive).
 *
 * **ADR-0035** (supersedes ADR-0024's original default): a `user_location_assignments` row is now
 * required — zero rows denies, it does not mean unrestricted — with one narrow, explicit exception:
 * a caller currently holding the tenant's founding, system-default "Administrador" role
 * (`roles.name = 'Administrador' AND roles.is_system_default = true`) is always allowed, regardless
 * of assignment rows. That exception exists solely to avoid a bootstrap deadlock — a freshly
 * registered tenant has zero warehouses/locations, so its founding admin could never receive the
 * first stock if they also needed a pre-existing assignment. See ADR-0035 for the full rationale,
 * including the deliberately accepted fragility (renaming that role away from the literal string
 * "Administrador" loses the exception for whoever holds it).
 */
/** What a *read* of location-bound data (orders, returns, approvals and their reports) may see. */
export interface ReadScope {
  /** A single location to filter by (the caller asked for one and may see it). */
  locationId?: string;
  /** The caller's whole assigned set — present only for a restricted caller who asked for no
   * specific location. An empty array legitimately means "nothing is visible". */
  locationIds?: string[];
}

@Injectable()
export class LocationAuthorizationService {
  /**
   * Read-side of ADR-0024/0035 for list and report endpoints: the same scope `assertAccess` enforces
   * for writes, applied to what a caller may *see*. An unrestricted caller (founding Administrador)
   * sees everything, narrowed only by the location they ask for. A restricted caller asking for a
   * location outside their assignments gets a 403 (the same answer a write would give); asking for
   * none is narrowed to their assigned set — never tenant-wide.
   */
  async resolveReadScope(
    tx: TenantTransaction,
    tenantId: string,
    userId: string,
    requestedLocationId?: string,
  ): Promise<ReadScope> {
    const scope = await this.getOperatingScope(tx, tenantId, userId);
    if (scope.unrestricted) {
      return requestedLocationId ? { locationId: requestedLocationId } : {};
    }
    if (requestedLocationId) {
      if (!scope.locationIds.includes(requestedLocationId)) {
        throw new ForbiddenException('You are not authorized to view data of this location.');
      }
      return { locationId: requestedLocationId };
    }
    return { locationIds: scope.locationIds };
  }

  /**
   * WSR-H6 / ADR-0044: the explicit, discriminated form of `resolveReadScope` for stock reads. Same
   * rule and the same source of truth (`getOperatingScope`), different shape: it never answers `{}`.
   * Call it once per request, inside the service's transaction, and pass the result down.
   *  - unrestricted (founding Administrador) → `all`, or `locations [requested]` if one was asked for;
   *  - restricted + requested location outside the assignments → 403 (same as `resolveReadScope`);
   *  - restricted + requested inside → `locations [requested]`;
   *  - restricted, nothing requested → `locations <assigned>`, which may be `[]` (nothing visible).
   * A failing lookup propagates its error; there is no catch that could degrade to `all`.
   */
  /**
   * U-R1: also accepts the discriminated `StockReader` built by `TenantGuard`.
   *  - `tenant-user` → the rule above, keyed by `reader.userId` (a real `users.id` of `tenantId`; the founding
   *    Administrador check stays inside this method);
   *  - `platform-support` → `reader.adminId` is a platform admin id and is NEVER looked up as a `users.id` (see U-R2 below).
   * A reader of another tenant, or any malformed reader, is refused (fail closed).
   */
  /**
   * U-R2 (`platform-support`): a valid support session reads `all` INSIDE the session's tenant (`reader.tenantId` must equal
   * `tenantId`). With an explicit `locationId` the location must exist in THIS tenant and not be soft-deleted (an `inactive`
   * one is accepted — historical reads); a foreign, unknown or deleted id gets the same 403, so existence in another tenant is
   * never revealed. The lookup is a plain `locations` read by tenant and id: no `users`, `user_roles` or assignment query, and
   * `adminId` is never used as a `users.id`. Any failure propagates; nothing degrades to `all`. The optional `trace` receives
   * the scope really applied (support only) for `support.tenant_read`.
   */
  resolveStockScope(tx: TenantTransaction, tenantId: string, reader: StockReader, requestedLocationId?: string, trace?: StockReadTrace): Promise<StockScope>;
  /** @deprecated Pass the `StockReader` (`@CurrentStockReader()`); a bare id can be mistaken for a platform admin id. Kept for I1/I2 callers. */
  resolveStockScope(tx: TenantTransaction, tenantId: string, userId: string, requestedLocationId?: string): Promise<StockScope>;
  async resolveStockScope(
    tx: TenantTransaction,
    tenantId: string,
    reader: string | StockReader,
    requestedLocationId?: string,
    trace?: StockReadTrace,
  ): Promise<StockScope> {
    let userId: string;
    if (typeof reader === 'string') {
      userId = reader;
    } else {
      if (reader === null || typeof reader !== 'object' || reader.tenantId !== tenantId) {
        throw new ForbiddenException('No resolvable tenant context.');
      }
      if (reader.kind === 'platform-support') {
        if (!requestedLocationId) {
          trace?.record('all');
          return ALL_LOCATIONS_SCOPE;
        }
        const rows = await tx
          .select({ id: locations.id })
          .from(locations)
          .where(and(eq(locations.tenantId, tenantId), eq(locations.id, requestedLocationId), isNull(locations.deletedAt)))
          .limit(1);
        if (rows.length === 0) {
          throw new ForbiddenException('You are not authorized to view data of this location.');
        }
        trace?.record('location');
        return locationsScope([requestedLocationId]);
      }
      if (reader.kind !== 'tenant-user' || typeof reader.userId !== 'string' || reader.userId.length === 0) {
        throw new ForbiddenException('No resolvable tenant context.');
      }
      userId = reader.userId;
    }
    const scope = await this.getOperatingScope(tx, tenantId, userId);
    if (scope.unrestricted) {
      return requestedLocationId ? locationsScope([requestedLocationId]) : ALL_LOCATIONS_SCOPE;
    }
    if (requestedLocationId) {
      if (!scope.locationIds.includes(requestedLocationId)) {
        throw new ForbiddenException('You are not authorized to view data of this location.');
      }
      return locationsScope([requestedLocationId]);
    }
    return locationsScope(scope.locationIds);
  }

  /** Whether a single record's location is visible to the caller — used by `GET /:id` reads, which
   * answer 404 (never 403) so a hidden record's existence is not revealed. */
  async canAccess(tx: TenantTransaction, tenantId: string, userId: string, locationId: string): Promise<boolean> {
    const scope = await this.getOperatingScope(tx, tenantId, userId);
    return scope.unrestricted || scope.locationIds.includes(locationId);
  }

  async assertAccess(tx: TenantTransaction, tenantId: string, userId: string, locationId: string): Promise<void> {
    if (await this.isFoundingAdministrador(tx, tenantId, userId)) {
      return;
    }

    const rows = await tx
      .select({ locationId: userLocationAssignments.locationId })
      .from(userLocationAssignments)
      .where(and(eq(userLocationAssignments.tenantId, tenantId), eq(userLocationAssignments.userId, userId)));

    const allowed = rows.some((row) => row.locationId === locationId);
    if (!allowed) {
      throw new ForbiddenException('You are not authorized to operate on this location.');
    }
  }

  /** The caller's own operating scope — same rule `assertAccess` enforces, exposed read-only so a
   * form (e.g. `S-INV-TRANSFER-NEW`'s origin pickers) can pre-filter its own options to what the
   * user could actually submit, instead of letting them pick a location and only finding out from a
   * 403 after submitting (spec §6: "no basta con ocultar opciones en frontend" — this is the
   * opposite direction, giving the frontend the *real* scope to filter by, not a frontend-only
   * guess). `unrestricted: true` (the founding Administrador exception) means every location in the
   * tenant is in scope; `locationIds` is only meaningful when `unrestricted` is false. */
  async getOperatingScope(tx: TenantTransaction, tenantId: string, userId: string): Promise<{ unrestricted: boolean; locationIds: string[] }> {
    if (await this.isFoundingAdministrador(tx, tenantId, userId)) {
      return { unrestricted: true, locationIds: [] };
    }
    const rows = await tx
      .select({ locationId: userLocationAssignments.locationId })
      .from(userLocationAssignments)
      .where(and(eq(userLocationAssignments.tenantId, tenantId), eq(userLocationAssignments.userId, userId)));
    return { unrestricted: false, locationIds: rows.map((row) => row.locationId) };
  }

  /** ADR-0035's bootstrap exception — checked live against `user_roles`/`roles` on every call,
   * never cached. Keyed to the fixed role name `tenant-provisioning.service.ts`'s `ADMIN_ROLE_NAME`
   * constant already uses for "the role a fresh tenant's founding user gets", combined with
   * `is_system_default` so a tenant-created custom role named "Administrador" never qualifies. */
  private async isFoundingAdministrador(tx: TenantTransaction, tenantId: string, userId: string): Promise<boolean> {
    const rows = await tx
      .select({ roleId: userRoles.roleId })
      .from(userRoles)
      .innerJoin(roles, and(eq(roles.id, userRoles.roleId), eq(roles.tenantId, tenantId)))
      .where(
        and(
          eq(userRoles.tenantId, tenantId),
          eq(userRoles.userId, userId),
          eq(roles.name, 'Administrador'),
          eq(roles.isSystemDefault, true),
        ),
      );
    return rows.length > 0;
  }
}
