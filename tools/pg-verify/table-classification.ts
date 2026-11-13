/**
 * Declared classification of the database tables and the RLS state each class must have (FASE 19, block 5.3 / F19-B5-03).
 *
 * THREE NUMBERS, ONE DECLARATION. The schema has 55 physical tables: 45 TENANT-OWNED (rows belong to one tenant: RLS enabled + FORCE + at least one policy) and 10
 * PLATFORM-SCOPED / TECHNICAL (no tenant dimension to filter by: NO RLS, access by role and GRANT alone). The ten are declared here, one by one, each with the evidence that
 * justifies its class. The tenant-owned set is the complement of this declaration (every other physical table), and `apps/api/src/database/tenant-tables.ts`
 * (TENANT_TABLE_NAMES, derived from the Drizzle schema) is tied to it by the static test `table-inventory.test.ts`. A table that is in none of the two sets, or in both, fails that test:
 * adding a table forces its author to declare its class — and therefore its expected RLS state — in the same change.
 *
 * `verify-real-postgres.ts` reads the REAL catalog (pg_class / pg_policies) and applies `checkRls` to every table; nothing here is trusted as a substitute for that query.
 *
 * Why the platform class expects ZERO policies and not only `relrowsecurity = false`: a policy on a table without RLS does nothing, so its presence would mean someone meant
 * to protect the table with RLS and did not finish; it must be a visible failure, not a silent no-op. The migrations contain no CREATE POLICY and no ENABLE/FORCE/DISABLE
 * ROW LEVEL SECURITY statement on any of these ten tables (checked statically: exactly the 45 tenant-owned tables have them).
 *
 * This package deliberately has no drizzle-orm dependency, so the tenant-owned list is not imported here.
 */

export type TableKind = 'platform-scoped' | 'privileged-configuration';
export type RlsExpectation = 'enforced' | 'absent';

export interface PlatformTableDeclaration {
  readonly kind: TableKind;
  readonly rls: 'absent';
  /** Where the decision is recorded (migration / ADR / document). Required: an undocumented class is not a declaration. */
  readonly evidence: string;
}

export const PLATFORM_TABLES = {
  tenants: { kind: 'platform-scoped', rls: 'absent', evidence: 'database.md#data-classification; migration 0001 — the list of tenants has no tenant dimension; app_platform only' },
  platform_admins: { kind: 'platform-scoped', rls: 'absent', evidence: 'database.md#data-classification; ADR-0032 — global SuperAdmin accounts; app_platform only' },
  permissions: { kind: 'platform-scoped', rls: 'absent', evidence: 'database.md#data-classification — global catalog, readable by every role, writable only by app_migrator (migrations)' },
  measurement_units: { kind: 'platform-scoped', rls: 'absent', evidence: 'database.md#data-classification — platform-owned catalog, same shape as permissions' },
  platform_admin_refresh_tokens: { kind: 'platform-scoped', rls: 'absent', evidence: 'ADR-0032, migration 0022 — platform-admin session store; app_platform only' },
  identities: { kind: 'platform-scoped', rls: 'absent', evidence: 'ADR-0033, migration 0028 header — "NO ENABLE ROW LEVEL SECURITY, NO policy"; global person record, no tenant dimension' },
  tenant_memberships: { kind: 'platform-scoped', rls: 'absent', evidence: 'ADR-0033, migration 0028 header — tenant_id is only a foreign key, never an RLS key; app_tenant has no grant' },
  tenant_admin_invitations: { kind: 'platform-scoped', rls: 'absent', evidence: 'ADR-0036, migration 0033; database.md#data-classification — invitation store, tenant_id only as a foreign key; app_platform only' },
  platform_support_sessions: { kind: 'platform-scoped', rls: 'absent', evidence: 'ADR-0036, migration 0033; database.md#data-classification — support-session store, tenant_id only as a foreign key; app_platform only' },
  qa_readonly_tenant_config: { kind: 'privileged-configuration', rls: 'absent', evidence: 'ADR-0042, migration 0052 header — "No RLS: access is by GRANT alone"; NO role has any privilege on it; harness asserts relrowsecurity = false' },
} as const satisfies Record<string, PlatformTableDeclaration>;

export type PlatformTableName = keyof typeof PLATFORM_TABLES;
export const PLATFORM_TABLE_NAMES: readonly string[] = Object.keys(PLATFORM_TABLES).sort();
export const isPlatformTable = (name: string): name is PlatformTableName => Object.hasOwn(PLATFORM_TABLES, name);

/** One row of the real catalog: pg_class flags and the number of rows of pg_policies for the table. */
export interface CatalogRow {
  readonly relname: string;
  readonly relrowsecurity: boolean;
  readonly relforcerowsecurity: boolean;
  readonly policy_count: number;
}

export type RlsViolation = 'missing' | 'rls-off' | 'force-off' | 'no-policy' | 'rls-on' | 'force-on' | 'has-policies';

/**
 * The deviations of one table from the RLS state its class requires; empty = as expected.
 *  - `enforced` (tenant-owned): ENABLE + FORCE + at least one policy.
 *  - `absent` (platform-scoped / privileged configuration): no ENABLE, no FORCE, no policy.
 * A table that is not in the catalog at all is a violation too (`missing`), so a declared table that disappears cannot pass vacuously.
 */
export function checkRls(row: CatalogRow | undefined, expected: RlsExpectation): RlsViolation[] {
  if (row === undefined) return ['missing'];
  const violations: RlsViolation[] = [];
  if (expected === 'enforced') {
    if (!row.relrowsecurity) violations.push('rls-off');
    if (!row.relforcerowsecurity) violations.push('force-off');
    if (row.policy_count < 1) violations.push('no-policy');
  } else {
    if (row.relrowsecurity) violations.push('rls-on');
    if (row.relforcerowsecurity) violations.push('force-on');
    if (row.policy_count > 0) violations.push('has-policies');
  }
  return violations;
}

/** Splits the catalog rows into the declared platform tables and everything else (the tenant-owned set), and reports declared tables the catalog does not have. */
export function splitCatalog(rows: readonly CatalogRow[]): { platform: CatalogRow[]; tenantOwned: CatalogRow[]; missingPlatform: string[] } {
  const platform = rows.filter((r) => isPlatformTable(r.relname));
  const tenantOwned = rows.filter((r) => !isPlatformTable(r.relname));
  const present = new Set(platform.map((r) => r.relname));
  return { platform, tenantOwned, missingPlatform: PLATFORM_TABLE_NAMES.filter((name) => !present.has(name)) };
}

export interface InventoryProblems {
  /** Physical tables that are neither tenant-owned nor declared platform tables: a new table nobody classified. */
  readonly unclassified: string[];
  /** Tables claimed by both classes. */
  readonly doubleClassified: string[];
  /** Declared (platform or tenant-owned) names that no physical table has. */
  readonly declaredButAbsent: string[];
}

/** Pure consistency check between the physical tables and the two declarations. */
export function inventoryProblems(physical: readonly string[], tenantOwned: readonly string[], platform: readonly string[] = PLATFORM_TABLE_NAMES): InventoryProblems {
  const tenantSet = new Set(tenantOwned);
  const platformSet = new Set(platform);
  const physicalSet = new Set(physical);
  return {
    unclassified: physical.filter((name) => !tenantSet.has(name) && !platformSet.has(name)).sort(),
    doubleClassified: [...platformSet].filter((name) => tenantSet.has(name)).sort(),
    declaredButAbsent: [...tenantSet, ...platformSet].filter((name) => !physicalSet.has(name)).sort(),
  };
}
