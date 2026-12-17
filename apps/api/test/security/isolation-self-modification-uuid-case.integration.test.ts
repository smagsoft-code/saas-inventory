import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { HTTPMethods, InjectOptions, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  appPlatformIntegrationTestsEnabled,
  getAppPlatformDatabaseUrl,
  getAppPublicResolverDatabaseUrl,
  getAppTenantClient,
  withTenantSql,
} from '../database/helpers';
import { provisionTenantSession } from '../provision-tenant';

/**
 * H-UUID: the self-modification guards must not depend on the letter case of a UUID in the URL. `ParseUUIDPipe` accepts upper
 * case and PostgreSQL matches it to the same row. Real HTTP, real DI container, real PostgreSQL; every outcome is checked on the
 * persisted rows. The attacker is a delegate on a custom role, not the founding Administrador. Same boot convention as
 * test/core/roles-crud.integration.test.ts; skipped unless the TEST_*_DATABASE_URL variables are set (test/database/helpers.ts).
 */
describe.skipIf(!appPlatformIntegrationTestsEnabled)('security: self-modification guards are UUID-case independent (H-UUID)', () => {
  let app: NestFastifyApplication;
  let sql: ReturnType<typeof getAppTenantClient>;

  const PASSWORD = 'a-very-long-password';
  const DELEGATE_PERMISSIONS = ['core.roles.assign', 'core.roles.manage', 'core.roles.read', 'core.users.read', 'core.users.update'];

  interface Session {
    user: { id: string; tenantId: string };
    accessToken: string;
    csrfToken: string;
  }

  interface Tenant {
    admin: Session;
    delegate: Session;
    adminRoleId: string;
    delegateRoleId: string;
    vendedorRoleId: string;
    otherUserId: string;
  }

  let a: Tenant;
  let b: Tenant;

  function inject(options: { method: HTTPMethods; url: string; payload?: unknown; headers?: Record<string, string> }): Promise<LightMyRequestResponse> {
    return app.getHttpAdapter().getInstance().inject(options as InjectOptions);
  }

  function cookieValue(response: LightMyRequestResponse, name: string): string {
    const raw = response.headers['set-cookie'];
    const values = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
    for (const entry of values) {
      const [key, value] = (entry.split(';')[0] ?? '').split('=');
      if (key === name && value !== undefined) return value;
    }
    throw new Error(`cookie ${name} missing`);
  }

  function sessionFrom(response: LightMyRequestResponse): Session {
    const body = JSON.parse(response.body) as { user: Session['user'] };
    return { user: body.user, accessToken: cookieValue(response, 'access_token'), csrfToken: cookieValue(response, 'csrf_token') };
  }

  function write(session: Session, method: HTTPMethods, url: string, payload: unknown): Promise<LightMyRequestResponse> {
    return inject({
      method,
      url,
      payload,
      headers: { cookie: `access_token=${session.accessToken}; csrf_token=${session.csrfToken}`, 'x-csrf-token': session.csrfToken },
    });
  }

  async function createUser(admin: Session, email: string, roleId: string): Promise<string> {
    const response = await write(admin, 'POST', '/api/v1/users', { email, fullName: 'Original Name', password: PASSWORD, roleId });
    expect(response.statusCode).toBe(201);
    return (JSON.parse(response.body) as { id: string }).id;
  }

  async function buildTenant(label: string): Promise<Tenant> {
    const registered = await provisionTenantSession(app, { companyName: `Uuid Case ${label} Co`, email: `admin@uuid-case-${label}.example`, password: PASSWORD, fullName: 'Test Admin' });
    expect(registered.statusCode).toBe(200);
    const admin = sessionFrom(registered);

    const listed = await inject({ method: 'GET', url: '/api/v1/roles', headers: { cookie: `access_token=${admin.accessToken}` } });
    expect(listed.statusCode).toBe(200);
    const roles = JSON.parse(listed.body) as { id: string; name: string }[];
    const roleId = (name: string): string => {
      const found = roles.find((role) => role.name === name);
      if (!found) throw new Error(`role ${name} missing`);
      return found.id;
    };

    const created = await write(admin, 'POST', '/api/v1/roles', { name: 'Delegado', permissionCodes: DELEGATE_PERMISSIONS });
    expect(created.statusCode).toBe(201);
    const delegateRoleId = (JSON.parse(created.body) as { id: string }).id;

    await createUser(admin, `delegate@uuid-case-${label}.example`, delegateRoleId);
    const otherUserId = await createUser(admin, `other@uuid-case-${label}.example`, roleId('Vendedor'));

    const login = await inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: `delegate@uuid-case-${label}.example`, password: PASSWORD } });
    expect(login.statusCode).toBe(200);

    return { admin, delegate: sessionFrom(login), adminRoleId: roleId('Administrador'), delegateRoleId, vendedorRoleId: roleId('Vendedor'), otherUserId };
  }

  async function rows(tenant: Tenant, query: string, params: string[]): Promise<Record<string, unknown>[]> {
    return withTenantSql(sql, tenant.admin.user.tenantId, async (tx) => [...(await tx.unsafe(query, params))]);
  }

  async function permissionsOf(tenant: Tenant, roleId: string): Promise<string[]> {
    const found = await rows(tenant, 'select permission_code from role_permissions where role_id = $1 order by permission_code', [roleId]);
    return found.map((row) => String(row['permission_code']));
  }

  async function userState(tenant: Tenant, userId: string): Promise<{ roles: string[]; status: string; fullName: string }> {
    const [user] = await rows(tenant, 'select status, full_name from users where id = $1', [userId]);
    const assigned = await rows(tenant, 'select role_id from user_roles where user_id = $1 order by role_id', [userId]);
    return { roles: assigned.map((row) => String(row['role_id'])), status: String(user?.['status']), fullName: String(user?.['full_name']) };
  }

  async function auditCount(tenant: Tenant, actionCode: string, entityId: string): Promise<number> {
    const [row] = await rows(tenant, 'select count(*)::int as total from audit_log where action_code = $1 and entity_id = $2', [actionCode, entityId]);
    return Number(row?.['total']);
  }

  beforeAll(async () => {
    process.env['DATABASE_URL'] = process.env['TEST_APP_TENANT_DATABASE_URL'];
    process.env['APP_PLATFORM_DATABASE_URL'] = getAppPlatformDatabaseUrl();
    process.env['APP_PUBLIC_RESOLVER_DATABASE_URL'] = getAppPublicResolverDatabaseUrl();
    process.env['JWT_SECRET'] = 'integration-test-jwt-secret';
    process.env['JWT_REFRESH_SECRET'] = 'integration-test-refresh-pepper';
    process.env['CORS_ORIGINS'] = 'http://localhost:3000';
    process.env['ARGON2_MEMORY_COST_KIB'] = '8192';
    process.env['ARGON2_TIME_COST'] = '2';
    process.env['ARGON2_PARALLELISM'] = '1';
    process.env['AUTH_RATE_LIMIT_MAX'] = '1000';
    process.env['AUTH_RATE_LIMIT_TTL_SECONDS'] = '60';

    const { buildApp } = await import('../../src/main');
    app = await buildApp();
    await app.init();
    sql = getAppTenantClient();
    a = await buildTenant('a');
    b = await buildTenant('b');
  }, 90_000);

  afterAll(async () => {
    if (sql) await sql.end();
    if (app) await app.close();
  });

  const CASES: [string, (id: string) => string][] = [
    ['lower case', (id) => id.toLowerCase()],
    ['upper case', (id) => id.toUpperCase()],
    ['mixed case', (id) => id.slice(0, 18).toUpperCase() + id.slice(18)],
  ];

  describe.each(CASES)('own ids sent in %s', (_label, format) => {
    it('PUT /roles/:id/permissions on the own role is refused and persists nothing', async () => {
      const before = await permissionsOf(a, a.delegateRoleId);

      const response = await write(a.delegate, 'PUT', `/api/v1/roles/${format(a.delegateRoleId)}/permissions`, {
        permissionCodes: [...DELEGATE_PERMISSIONS, 'core.users.create', 'inventory.view'],
      });

      expect(response.statusCode).toBe(403);
      expect((JSON.parse(response.body) as { code: string }).code).toBe('ROLE_SELF_PERMISSION_ESCALATION');
      expect(await permissionsOf(a, a.delegateRoleId)).toEqual(before);
      expect(before).toEqual(DELEGATE_PERMISSIONS);
      expect(await auditCount(a, 'role.permissions_changed', a.delegateRoleId)).toBe(0);
    });

    it('PATCH /users/:id cannot change the own role or status', async () => {
      const own = a.delegate.user.id;

      const role = await write(a.delegate, 'PATCH', `/api/v1/users/${format(own)}`, { roleId: a.adminRoleId });
      const status = await write(a.delegate, 'PATCH', `/api/v1/users/${format(own)}`, { status: 'disabled' });

      expect(role.statusCode).toBe(403);
      expect(status.statusCode).toBe(403);
      expect((JSON.parse(role.body) as { message: string }).message).toBe('You cannot change your own status or role.');
      expect(await userState(a, own)).toMatchObject({ roles: [a.delegateRoleId], status: 'active' });
      expect(await auditCount(a, 'user.role_changed', own)).toBe(0);
      expect(await auditCount(a, 'user.status_changed', own)).toBe(0);
    });
  });

  describe('legitimate operations keep working', () => {
    it.each(CASES)('replaces the permissions of another role sent in %s', async (_label, format) => {
      const auditedBefore = await auditCount(a, 'role.permissions_changed', a.vendedorRoleId);

      const response = await write(a.delegate, 'PUT', `/api/v1/roles/${format(a.vendedorRoleId)}/permissions`, {
        permissionCodes: ['sales.orders.view'],
      });

      expect(response.statusCode).toBe(200);
      expect(await permissionsOf(a, a.vendedorRoleId)).toEqual(['sales.orders.view']);
      // Positive control for the "no audit row" assertions of the refused attempts.
      expect(await auditCount(a, 'role.permissions_changed', a.vendedorRoleId)).toBe(auditedBefore + 1);
    });

    it('changes the role and status of another user addressed in upper case', async () => {
      const response = await write(a.delegate, 'PATCH', `/api/v1/users/${a.otherUserId.toUpperCase()}`, {
        roleId: a.delegateRoleId,
        status: 'disabled',
      });

      expect(response.statusCode).toBe(200);
      expect(await userState(a, a.otherUserId)).toMatchObject({ roles: [a.delegateRoleId], status: 'disabled' });
      expect(await auditCount(a, 'user.role_changed', a.otherUserId)).toBe(1);
      expect(await auditCount(a, 'user.status_changed', a.otherUserId)).toBe(1);
    });

    it('still lets a caller edit the own full name, in upper case too', async () => {
      const response = await write(a.delegate, 'PATCH', `/api/v1/users/${a.delegate.user.id.toUpperCase()}`, { fullName: 'New Own Name' });

      expect(response.statusCode).toBe(200);
      expect(await userState(a, a.delegate.user.id)).toMatchObject({ fullName: 'New Own Name', roles: [a.delegateRoleId], status: 'active' });
    });
  });

  describe.each(CASES)('tenant isolation with ids sent in %s', (_label, format) => {
    it('cannot touch a role or a user of another tenant, nor assign its role', async () => {
      const permissionsBefore = await permissionsOf(b, b.delegateRoleId);
      const userBefore = await userState(b, b.otherUserId);
      const localBefore = await userState(a, a.admin.user.id);

      const role = await write(a.delegate, 'PUT', `/api/v1/roles/${format(b.delegateRoleId)}/permissions`, { permissionCodes: [] });
      const user = await write(a.delegate, 'PATCH', `/api/v1/users/${format(b.otherUserId)}`, { status: 'disabled' });
      const foreignRole = await write(a.delegate, 'PATCH', `/api/v1/users/${format(a.admin.user.id)}`, { roleId: format(b.adminRoleId) });

      expect(role.statusCode).toBe(404);
      expect(user.statusCode).toBe(404);
      expect(foreignRole.statusCode).toBe(404);
      expect(await permissionsOf(b, b.delegateRoleId)).toEqual(permissionsBefore);
      expect(await userState(b, b.otherUserId)).toEqual(userBefore);
      expect(await userState(a, a.admin.user.id)).toEqual(localBefore);
    });
  });
});
