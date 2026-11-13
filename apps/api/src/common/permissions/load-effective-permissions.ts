import { sql } from 'drizzle-orm';
import type { TenantTransaction } from '../../database/tenant-context';

/**
 * A user's effective permissions = the union of every permission granted to every role assigned
 * to them (ADR-0009's role -> permission bundle model). Runs inside the caller's tenant
 * transaction (RLS-scoped) — never a cross-tenant read.
 *
 * A soft-deleted role (`roles.deleted_at IS NOT NULL`) grants nothing: `RolesService.remove` only
 * soft-deletes (its `role_permissions` rows stay), so without this join a residual `user_roles`
 * row pointing at a deleted role would keep conferring that role's permissions (F3). The join
 * also matches on `tenant_id`, so the role must belong to the same tenant as the assignment.
 */
export async function loadEffectivePermissions(tx: TenantTransaction, userId: string): Promise<string[]> {
  const rows = await tx.execute<{ permission_code: string }>(sql`
    select distinct rp.permission_code
    from user_roles ur
    join roles r on r.id = ur.role_id and r.tenant_id = ur.tenant_id and r.deleted_at is null
    join role_permissions rp on rp.role_id = ur.role_id
    where ur.user_id = ${userId}
  `);
  return rows.map((row) => row.permission_code);
}
