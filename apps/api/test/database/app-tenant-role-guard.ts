import type postgres from 'postgres';

/**
 * GAP-F19-RLS-IDOR-DEPTH — executable check of the security attributes of the `app_tenant` role (until now only observed by hand).
 *
 * RLS is only a boundary if the role the application runs as cannot step around it: a superuser or a `BYPASSRLS` role ignores every policy, and an
 * inherited membership in another role would bring that role's privileges (and possibly its own RLS exemptions) along. Migration 0000 creates the role
 * with `CREATE ROLE app_tenant WITH LOGIN` and declares nothing else, so these values are PostgreSQL defaults that nothing else pins down — this check does.
 *
 * READ-ONLY catalog queries (pg_roles, pg_auth_members, pg_has_role). It must be given the ADMIN connection (`f19_admin`, the migrator) of a suite that already
 * has one — never a connection authenticated as `app_tenant` and never a connection after `SET ROLE app_tenant`: the point is to read the role from the
 * outside, and the catalog result must not depend on the identity of the session that asks. Suites that connect directly as `app_tenant` keep doing so for
 * the behaviour under test; they use their own migrator connection (already open for seeding and snapshots) only to call this function. Nothing here
 * asserts `current_user` of any session.
 *
 * Returns the list of problems (empty = as expected). Each message names the attribute or the role that breaks the expectation.
 */
export const APP_TENANT_ROLE = 'app_tenant';

export const EXPECTED_APP_TENANT_ATTRIBUTES = {
  rolcanlogin: true,
  rolsuper: false,
  rolbypassrls: false,
  rolinherit: true,
  rolcreaterole: false,
  rolcreatedb: false,
} as const;

type AttributeName = keyof typeof EXPECTED_APP_TENANT_ATTRIBUTES;

export async function collectAppTenantRoleProblems(admin: postgres.Sql): Promise<string[]> {
  const problems: string[] = [];

  // 1. attributes — the role must exist, and every attribute must have its expected value
  const attributeRows = await admin<Record<AttributeName, boolean>[]>`
    select rolcanlogin, rolsuper, rolbypassrls, rolinherit, rolcreaterole, rolcreatedb
    from pg_roles where rolname = ${APP_TENANT_ROLE}`;
  const attributes = attributeRows[0];
  if (attributes === undefined) {
    problems.push(`role ${APP_TENANT_ROLE} does not exist in pg_roles`);
  } else {
    for (const name of Object.keys(EXPECTED_APP_TENANT_ATTRIBUTES) as AttributeName[]) {
      const expected = EXPECTED_APP_TENANT_ATTRIBUTES[name];
      const actual = attributes[name];
      if (actual !== expected) problems.push(`${APP_TENANT_ROLE}.${name} is ${String(actual)}, expected ${String(expected)}`);
    }
  }

  // 2. direct memberships — roles that app_tenant has been GRANTed (pg_auth_members.member = app_tenant); expected: none
  const direct = await admin<{ granted_role: string }[]>`
    select g.rolname as granted_role
    from pg_auth_members m
    join pg_roles g on g.oid = m.roleid
    join pg_roles u on u.oid = m.member
    where u.rolname = ${APP_TENANT_ROLE}
    order by g.rolname`;
  for (const row of direct) {
    problems.push(`${APP_TENANT_ROLE} is a DIRECT member of role "${row.granted_role}" (pg_auth_members), expected no memberships`);
  }

  // 3. effective membership — any role other than itself that pg_has_role(..., 'MEMBER') reports for app_tenant, through any chain of grants; expected: none
  const effective = await admin<{ role_name: string }[]>`
    select r.rolname as role_name
    from pg_roles r
    where r.rolname <> ${APP_TENANT_ROLE}
      and pg_has_role(${APP_TENANT_ROLE}::name, r.oid, 'MEMBER')
    order by r.rolname`;
  for (const row of effective) {
    problems.push(`${APP_TENANT_ROLE} is an EFFECTIVE member of role "${row.role_name}" (pg_has_role MEMBER), expected no effective membership`);
  }

  return problems;
}
