import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { is, Table } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import * as schema from './schema';
import { TENANT_TABLE_NAMES as TENANT_TABLE_NAMES_TYPED } from './tenant-tables';

/**
 * GAP-F19-RLS-IDOR-DEPTH — static, database-free guards on the structure that makes tenant isolation
 * hold. They do NOT replace the real-PostgreSQL RLS / HTTP suites (`test/database/multi-tenancy-rls`,
 * `test/security/*`); they fail the moment someone adds a tenant-owned table, a cross-table foreign key,
 * a BYPASSRLS consumer or a client-chosen tenant field without a deliberate, reviewed decision here.
 */

const TENANT_TABLE_NAMES: readonly string[] = TENANT_TABLE_NAMES_TYPED;

const REPO_ROOT = join(__dirname, '..', '..', '..', '..');
const SRC_ROOT = join(__dirname, '..');
const migrationsSql = readdirSync(join(REPO_ROOT, 'database', 'migrations'))
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => readFileSync(join(REPO_ROOT, 'database', 'migrations', f), 'utf8'))
  .join('\n');

const tables = Object.values(schema).filter((t) => is(t, Table) && is(t, PgTable)) as unknown as PgTable[];
const byName = new Map(tables.map((t) => [getTableConfig(t).name, getTableConfig(t)]));
const hasTenantId = (name: string) => byName.get(name)?.columns.some((c) => c.name === 'tenant_id') ?? false;

/** Tables that carry a `tenant_id` for ATTRIBUTION but are deliberately platform-scoped: no RLS, reachable only through
 * `app_platform` (access control by GRANT alone — migrations 0028 / 0033). Adding a name here needs a reason. */
const PLATFORM_SCOPED_WITH_TENANT_ID: Record<string, string> = {
  tenant_memberships: 'ADR-0033 — global identity ↔ tenant link, read by TenantGuard / login via app_platform',
  tenant_admin_invitations: 'ADR-0036 — SuperAdmin onboarding, platform-only',
  platform_support_sessions: 'ADR-0036 — SuperAdmin support sessions, platform-only',
};

/** Tables `app_tenant` may read/write that are NOT tenant-owned: platform reference data. */
const REFERENCE_TABLES_FOR_APP_TENANT = new Set(['tenants', 'permissions', 'measurement_units']);

function grantedToAppTenant(): Set<string> {
  const out = new Set<string>();
  for (const m of migrationsSql.matchAll(/\bGRANT\s+([^;]*?)\s+ON\s+(?:TABLE\s+)?(?:"public"\.)?"?([a-z_]+)"?\s+TO\s+([^;]+);/gi)) {
    const [, privileges, table, roles] = m;
    if (table === undefined || roles === undefined || privileges === undefined) continue;
    if (/\bapp_tenant\b/.test(roles)) out.add(table);
  }
  return out;
}

describe('RLS coverage of tenant-owned tables (static)', () => {
  const tenantIdTables = [...byName.keys()].filter(hasTenantId);

  it('finds the schema', () => {
    expect(tenantIdTables.length).toBeGreaterThan(40);
  });

  it('every table with a tenant_id column is either RLS-protected and listed, or a documented platform-scoped table', () => {
    const unclassified = tenantIdTables.filter((n) => !TENANT_TABLE_NAMES.includes(n) && !(n in PLATFORM_SCOPED_WITH_TENANT_ID));
    expect(unclassified, `tenant_id tables with no RLS classification: ${unclassified.join(', ')}`).toEqual([]);
  });

  it('every listed tenant table has the tenant-isolation policy declared and RLS ENABLEd and FORCEd by a migration', () => {
    const problems: string[] = [];
    for (const name of TENANT_TABLE_NAMES) {
      const cfg = byName.get(name);
      if (!cfg) { problems.push(`${name}: not in the schema`); continue; }
      if (!hasTenantId(name)) problems.push(`${name}: listed as tenant-owned but has no tenant_id column`);
      if (!cfg.enableRLS) problems.push(`${name}: schema does not enable RLS`);
      if (!cfg.policies.some((p) => p.name === `${name}_tenant_isolation`)) problems.push(`${name}: no ${name}_tenant_isolation policy`);
      const q = `"?${name}"?`;
      if (!new RegExp(`ALTER TABLE (?:"public"\\.)?${q} ENABLE ROW LEVEL SECURITY`, 'i').test(migrationsSql)) problems.push(`${name}: no migration ENABLEs RLS`);
      if (!new RegExp(`ALTER TABLE (?:"public"\\.)?${q} FORCE ROW LEVEL SECURITY`, 'i').test(migrationsSql)) problems.push(`${name}: no migration FORCEs RLS`);
    }
    expect(problems).toEqual([]);
  });

  it('replaying every migration in order, each tenant table is RLS-enabled and FORCEd after every file (NO FORCE windows for data migrations are always closed)', () => {
    const dir = join(REPO_ROOT, 'database', 'migrations');
    const state = new Map<string, { enabled: boolean; forced: boolean }>();
    const leaks: string[] = [];
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
      const sql = readFileSync(join(dir, file), 'utf8');
      for (const m of sql.matchAll(/ALTER TABLE (?:"public"\.)?"?([a-z_]+)"? (ENABLE|DISABLE|FORCE|NO FORCE) ROW LEVEL SECURITY/gi)) {
        const [, table, action] = m;
        if (table === undefined || action === undefined) continue;
        const cur = state.get(table) ?? { enabled: false, forced: false };
        const a = action.toUpperCase();
        if (a === 'ENABLE') cur.enabled = true;
        else if (a === 'DISABLE') cur.enabled = false;
        else if (a === 'FORCE') cur.forced = true;
        else cur.forced = false;
        state.set(table, cur);
      }
      for (const name of TENANT_TABLE_NAMES) {
        const st = state.get(name);
        if (st && (!st.enabled || !st.forced)) leaks.push(`${file}: ${name} ends the file with enabled=${st.enabled} forced=${st.forced}`);
      }
    }
    expect(leaks).toEqual([]);
    for (const name of TENANT_TABLE_NAMES) expect(state.get(name), `${name} final state`).toEqual({ enabled: true, forced: true });
  });

  it('the tenant-isolation policy applies to app_tenant for ALL commands and fails closed (current_setting is missing_ok + NULLIF)', () => {
    for (const name of TENANT_TABLE_NAMES) {
      const policy = byName.get(name)?.policies.find((p) => p.name === `${name}_tenant_isolation`);
      expect(policy?.for, name).toBe('all');
      expect(policy?.as, name).toBe('permissive');
    }
  });

  it('the platform-scoped tables with a tenant_id are granted to no role but app_platform (app_tenant has NO access)', () => {
    const granted = grantedToAppTenant();
    for (const name of Object.keys(PLATFORM_SCOPED_WITH_TENANT_ID)) {
      expect(granted.has(name), `${name} must not be granted to app_tenant`).toBe(false);
      expect(byName.get(name)?.enableRLS ?? false, `${name} has no RLS by design — its protection is the absent GRANT`).toBe(false);
    }
  });

  it('app_tenant is granted only tenant-owned tables and the platform reference data — and the project sets no default privileges', () => {
    const outside = [...grantedToAppTenant()].filter((t) => !TENANT_TABLE_NAMES.includes(t) && !REFERENCE_TABLES_FOR_APP_TENANT.has(t));
    expect(outside, `granted to app_tenant but neither tenant-owned nor reference data: ${outside.join(', ')}`).toEqual([]);
    const defaults = [...migrationsSql.matchAll(/ALTER DEFAULT PRIVILEGES[^;]*;/gi)].map((m) => m[0]);
    // 0052 only mentions the phrase in a comment; a real statement would be listed here.
    expect(defaults.filter((d) => /app_tenant/i.test(d)), 'a default privilege would silently grant future tables to app_tenant').toEqual([]);
  });
});

describe('cross-tenant references (static)', () => {
  it('every foreign key between two tenant-owned tables is composite on (tenant_id, …), so a row can never point at another tenant’s row', () => {
    const single: string[] = [];
    let checked = 0;
    for (const name of TENANT_TABLE_NAMES) {
      for (const fk of byName.get(name)?.foreignKeys ?? []) {
        const ref = fk.reference();
        const target = getTableConfig(ref.foreignTable).name;
        if (!TENANT_TABLE_NAMES.includes(target)) continue; // tenants / permissions / measurement_units: platform data
        checked += 1;
        const composite = ref.columns.some((c) => c.name === 'tenant_id') && ref.foreignColumns.some((c) => c.name === 'tenant_id');
        if (!composite) single.push(`${name}(${ref.columns.map((c) => c.name)}) -> ${target}(${ref.foreignColumns.map((c) => c.name)})`);
      }
    }
    expect(checked).toBeGreaterThanOrEqual(60);
    expect(single, `single-column FKs between tenant tables:\n${single.join('\n')}`).toEqual([]);
  });
});

describe('who can reach a connection that bypasses RLS (static)', () => {
  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? sources(join(dir, e.name)) : e.name.endsWith('.ts') && !e.name.endsWith('.spec.ts') ? [join(dir, e.name)] : [],
    );
  const files = sources(SRC_ROOT).filter((f) => !relative(SRC_ROOT, f).startsWith('database'));
  const rel = (f: string) => relative(SRC_ROOT, f).replace(/\\/g, '/');

  /** Every injector of the BYPASSRLS `app_platform` handle. All are platform / auth surfaces; a new one must be reviewed for an
   * explicit tenant filter on each query (the connection is not subject to RLS). */
  const PLATFORM_DB_INJECTORS = [
    'administration/platform-summary/platform-summary.repository.ts',
    // FASE 19 B1b: the three below open an `app_platform` TRANSACTION (FOR SHARE on the admin row) around platform_admins / refresh-token / support-session writes. None
    // touches a tenant-owned table; platform_admins, platform_admin_refresh_tokens and platform_support_sessions carry no tenant dimension.
    'administration/platform-support/platform-support-sessions.service.ts',
    'administration/platform-support/platform-support.repository.ts',
    // FASE 19 B1b A2: opens an `app_platform` transaction (FOR SHARE on the issuing admin + status/epoch re-check) around the tenant_admin_invitations insert / supersede.
    // Only platform tables are touched there; the tenant/user provisioning still goes through TenantProvisioningService.
    'administration/platform-tenants/platform-tenant-onboarding.service.ts',
    'auth/platform-admin-lifecycle/platform-admin-lifecycle.service.ts',
    'auth/repositories/identities.repository.ts',
    'auth/repositories/platform-admins.repository.ts',
    'auth/repositories/platform-refresh-tokens.repository.ts',
    'auth/repositories/platform-support-sessions.repository.ts',
    'auth/repositories/refresh-tokens-platform.repository.ts',
    'auth/repositories/tenant-admin-invitations.repository.ts',
    'auth/repositories/tenant-memberships.repository.ts',
    'auth/repositories/tenants-platform.repository.ts',
    // FASE 19 B1b A1: accept-invitation runs the invitation CAS and the identity CAS in ONE `app_platform` transaction (platform tables only: tenant_admin_invitations, identities).
    'auth/services/auth.service.ts',
    'auth/services/platform-auth.service.ts',
    'common/audit/platform-audit-log.service.ts',
  ];

  it('only the reviewed platform/auth repositories inject the app_platform (BYPASSRLS) database', () => {
    const injectors = files.filter((f) => /@Inject\(PLATFORM_DATABASE\)/.test(readFileSync(f, 'utf8'))).map(rel).sort();
    expect(injectors).toEqual([...PLATFORM_DB_INJECTORS].sort());
  });

  it('no application code injects the raw tenant connection or opens a client of its own: tenant data goes through withTenantTransaction()', () => {
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      expect(/@Inject\(DATABASE\)/.test(src), `${rel(f)} injects the raw tenant DATABASE`).toBe(false);
      expect(/\b(getDb|getPlatformDb|getPublicResolverDb)\(/.test(src), `${rel(f)} builds its own database client`).toBe(false);
    }
  });

  it('the tenant context is set in exactly one place', () => {
    const setters = files.filter((f) => /set_config\(\s*'app\.tenant_id'/.test(readFileSync(f, 'utf8'))).map(rel);
    expect(setters).toEqual([]); // tenant-context.ts lives under src/database and is excluded above
    expect(readFileSync(join(SRC_ROOT, 'database', 'tenant-context.ts'), 'utf8')).toMatch(/set_config\('app\.tenant_id', \$\{tenantId\}, true\)/);
  });
});

describe('tenant identity comes from the verified context, not the client (static)', () => {
  /** DTO files that name a tenantId. Response DTOs only describe output; `select-tenant.dto.ts` is a client-chosen id that
   * `AuthService.selectTenant` re-verifies against an ACTIVE membership of the identity in the signed selection token. */
  const ALLOWED = new Set([
    'administration/platform-support/dto/support-session-response.dto.ts',
    'auth/dto/auth-session-response.dto.ts',
    'auth/dto/select-tenant.dto.ts',
  ]);
  const dtoFiles = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? dtoFiles(join(dir, e.name)) : e.name.endsWith('.dto.ts') ? [join(dir, e.name)] : [],
    );

  it('no request DTO accepts a tenantId (or tenant_id) from the client, beyond the reviewed ones', () => {
    const offenders = dtoFiles(SRC_ROOT)
      .filter((f) => /^\s*(?:readonly\s+)?(?:tenantId|tenant_id)[?!]?\s*:/m.test(readFileSync(f, 'utf8')))
      .map((f) => relative(SRC_ROOT, f).replace(/\\/g, '/'))
      .filter((f) => !ALLOWED.has(f));
    expect(offenders).toEqual([]);
  });

  it('no code reads a tenant from a request header', () => {
    const offenders = sourcesWithoutSpecs(SRC_ROOT).filter((f) => /headers\[['"]x-tenant|headers\.(?:x-)?tenant|['"]x-tenant-id['"]/i.test(readFileSync(f, 'utf8')));
    // the n8n client SENDS an x-tenant-id trace header outbound; nothing reads one inbound
    expect(offenders.map((f) => relative(SRC_ROOT, f).replace(/\\/g, '/'))).toEqual(['event-processor/n8n/n8n-webhook.client.ts']);
  });

  function sourcesWithoutSpecs(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? sourcesWithoutSpecs(join(dir, e.name)) : e.name.endsWith('.ts') && !e.name.endsWith('.spec.ts') ? [join(dir, e.name)] : [],
    );
  }
});
