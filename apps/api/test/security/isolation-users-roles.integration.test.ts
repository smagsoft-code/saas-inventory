import { createHash } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../src/database/schema';
import { appPlatformIntegrationTestsEnabled } from '../database/helpers';
import { makeClient, setIntegrationEnv, type Session } from '../sales/sales-harness';
import { expectDenied, expectNoLeak, uniq, withDb } from './iso-helpers';

/**
 * FASE 19 — GAP-F19-RLS-IDOR-DEPTH: HTTP isolation of USERS, ROLES and USER LOCATION ASSIGNMENTS between two real tenants, plus the
 * privilege rules of ADR-0031 / ADR-0034 that the earlier suites (test/core/users-rbac, test/core/roles-crud, test/inventory) leave
 * unproven over HTTP. Gaps covered here: G1 role id of another tenant on create/update user; G2 GET/PUT permissions/DELETE on a
 * role of another tenant; G3 list isolation; G4 `core.roles.assign` enforced by the SERVICE (not only the route guard); G5 user of
 * another tenant on `/users/:id/locations`; G6 ADR-0034 evaluated against the caller's CURRENT role; G7 a deleted role cannot be
 * assigned; G8 mass assignment on PATCH /users, POST/PATCH /roles.
 *
 * Not repeated here (already covered with valid evidence): PATCH /roles/:id of another tenant (roles-crud), GET /users/:id of another
 * tenant and PATCH /users/:id of another tenant's user (users-rbac), `tenantId` in POST /users (users-rbac), a foreign locationId on
 * PUT /users/:id/locations (inventory), self role/status change (users-rbac, user-status U9), basic ADR-0034 self-block (roles-crud).
 * Out of scope on purpose: G9 (last administrator), F1-F6 (the audit's findings) — nothing here pins or changes those behaviours.
 *
 * Every "denied" call is followed by a read-back of both tenants (users, roles, role_permissions, user_roles,
 * user_location_assignments) through the migrator connection: a negative status code alone is never taken as proof of no side effect.
 * A refusal here comes from application code (404/403/400), never from GRANT/FK/trigger/RLS — the tenant is fixed by the server — so
 * those layers are deliberately not asserted by this file (the RLS sweep covers them).
 */
describe.skipIf(!appPlatformIntegrationTestsEnabled)('users, roles and location assignments — tenant isolation and privilege rules over HTTP (integration, FASE 19)', () => {
  let app: NestFastifyApplication;
  let c: ReturnType<typeof makeClient>;

  const stamp = () => uniq().replace(/[^a-z0-9]/gi, '');
  const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';
  const PASSWORD = 'a-very-long-password';

  interface RoleDto {
    id: string;
    name: string;
    permissionCodes: string[];
    isAssignedToCaller: boolean;
  }
  interface UserDto {
    id: string;
    email: string;
    fullName: string;
    status: string;
    roleNames: string[];
  }
  interface Tenant {
    admin: Session;
    tenantId: string;
    /** a custom role, with its name */
    role: { id: string; name: string };
    /** a plain user holding `role` */
    user: Session;
    locationId: string;
  }
  let A: Tenant;
  let B: Tenant;

  type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  const req = (method: Method, s: Session | undefined, url: string, payload?: unknown): Promise<LightMyRequestResponse> =>
    c.inject({
      method,
      url,
      headers: s ? (method === 'GET' ? c.readHeaders(s) : c.writeHeaders(s)) : {},
      ...(payload !== undefined ? { payload } : {}),
    });
  const json = <T>(res: LightMyRequestResponse): T => JSON.parse(res.body) as T;
  const messageOf = (res: LightMyRequestResponse): unknown => json<{ message?: unknown }>(res).message;
  const expectStatus = (res: LightMyRequestResponse, status: number, label: string): void => {
    expect(res.statusCode, `${label}: ${res.body.slice(0, 240)}`).toBe(status);
  };

  const newUser = (admin: Session, roleName: string): Promise<Session> => c.createAndLoginAs(admin, `${stamp()}-u@example.com`, roleName);
  async function userWithPermissions(admin: Session, label: string, codes: string[]): Promise<{ session: Session; roleId: string; roleName: string }> {
    const roleName = `${label} ${stamp()}`;
    const roleId = await c.createRole(admin, roleName, codes);
    return { session: await newUser(admin, roleName), roleId, roleName };
  }
  const getUser = async (s: Session, id: string): Promise<UserDto> => {
    const res = await req('GET', s, `/api/v1/users/${id}`);
    expectStatus(res, 200, `GET user ${id}`);
    return json<UserDto>(res);
  };
  const getRole = async (s: Session, id: string): Promise<RoleDto> => {
    const res = await req('GET', s, `/api/v1/roles/${id}`);
    expectStatus(res, 200, `GET role ${id}`);
    const role = json<RoleDto>(res);
    return { ...role, permissionCodes: [...role.permissionCodes].sort() };
  };

  // ---- read-back (migrator, RLS-free) ---------------------------------------------------------------------------------------------
  const digest = (rows: unknown[]): string => createHash('md5').update(rows.map((r) => JSON.stringify(r)).sort().join('|')).digest('hex');

  /** A digest per table for one tenant — everything these routes can write. */
  async function state(tenantId: string): Promise<Record<string, string>> {
    return withDb(async (db) => ({
      users: digest(await db.select().from(schema.users).where(eq(schema.users.tenantId, tenantId))),
      roles: digest(await db.select().from(schema.roles).where(eq(schema.roles.tenantId, tenantId))),
      rolePermissions: digest(await db.select().from(schema.rolePermissions).where(eq(schema.rolePermissions.tenantId, tenantId))),
      userRoles: digest(await db.select().from(schema.userRoles).where(eq(schema.userRoles.tenantId, tenantId))),
      userLocations: digest(await db.select().from(schema.userLocationAssignments).where(eq(schema.userLocationAssignments.tenantId, tenantId))),
    }));
  }
  const usersWithEmail = (email: string) => withDb((db) => db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email)));
  const rolesWithName = (name: string) => withDb((db) => db.select({ id: schema.roles.id }).from(schema.roles).where(eq(schema.roles.name, name)));

  /** A foreign id must be answered exactly like a non-existent one: same status, same message. */
  function expectSameAsUnknown(foreign: LightMyRequestResponse, unknown: LightMyRequestResponse, label: string): void {
    expect({ label, status: foreign.statusCode, message: messageOf(foreign) }).toEqual({ label, status: unknown.statusCode, message: messageOf(unknown) });
  }

  beforeAll(async () => {
    setIntegrationEnv();
    const { buildApp } = await import('../../src/main');
    app = await buildApp();
    await app.init();
    c = makeClient(app);

    const seed = async (label: string): Promise<Tenant> => {
      const admin = await c.registerTenant(`Iso UR ${label} ${stamp()}`, `iso-ur-${label.toLowerCase()}-${stamp()}@example.com`);
      const roleName = `Rol ${label} ${stamp()}`.slice(0, 90);
      const roleId = await c.createRole(admin, roleName, ['products.view']);
      const user = await newUser(admin, roleName);
      const warehouseId = await c.createWarehouse(admin, `ISOUR${label}-${stamp()}`);
      const locationId = await c.createLocation(admin, warehouseId, `ISOURL${label}-${stamp()}`);
      await c.setUserLocations(admin, user.user.id, [locationId]);
      return { admin, tenantId: admin.user.tenantId, role: { id: roleId, name: roleName }, user, locationId };
    };
    A = await seed('A');
    B = await seed('B');
  }, 300_000);

  afterAll(async () => {
    if (app) await app.close();
  });

  // ---- 401 anonymous: authentication, as opposed to the 403/404 below -----------------------------------------------------------------
  it('anonymous requests are 401 on every route exercised here (authentication, not authorization, not existence)', async () => {
    const calls: Array<[Method, string, unknown?]> = [
      ['GET', `/api/v1/roles/${B.role.id}`],
      ['PUT', `/api/v1/roles/${B.role.id}/permissions`, { permissionCodes: [] }],
      ['DELETE', `/api/v1/roles/${B.role.id}`],
      ['POST', '/api/v1/roles', { name: 'anon role' }],
      ['PATCH', `/api/v1/roles/${B.role.id}`, { name: 'anon rename' }],
      ['GET', '/api/v1/roles'],
      ['GET', '/api/v1/users'],
      ['POST', '/api/v1/users', { email: `${stamp()}@example.com`, fullName: 'Anon', password: PASSWORD }],
      ['PATCH', `/api/v1/users/${B.user.user.id}`, { fullName: 'Anon' }],
      ['GET', `/api/v1/users/${B.user.user.id}/locations`],
      ['PUT', `/api/v1/users/${B.user.user.id}/locations`, { locationIds: [] }],
    ];
    const before = await state(B.tenantId);
    for (const [method, url, payload] of calls) expectDenied(await req(method, undefined, url, payload), [401], `anonymous ${method} ${url}`);
    expect(await state(B.tenantId)).toEqual(before);
  });

  // ---- G1 ------------------------------------------------------------------------------------------------------------------------
  describe('G1 — a role of another tenant can never be assigned', () => {
    it('POST /users and PATCH /users/:id by A with a role id of B -> 404, nothing is created or modified in either tenant', async () => {
      const email = `g1-${stamp()}@example.com`;
      const beforeA = await state(A.tenantId);
      const beforeB = await state(B.tenantId);
      const userBefore = await getUser(A.admin, A.user.user.id);

      const create = await req('POST', A.admin, '/api/v1/users', { email, fullName: 'G1 Attacker', password: PASSWORD, roleId: B.role.id });
      expectDenied(create, [404], 'POST /users with B role');
      expectNoLeak(create.body, [B.tenantId, B.role.name], 'POST /users error body');
      expect(await usersWithEmail(email), 'no user was created in any tenant').toHaveLength(0);

      // a profile change in the same request must not be applied either: the whole call is refused
      const patch = await req('PATCH', A.admin, `/api/v1/users/${A.user.user.id}`, { fullName: 'G1 Renamed', roleId: B.role.id });
      expectDenied(patch, [404], 'PATCH /users/:id with B role');
      expectNoLeak(patch.body, [B.tenantId, B.role.name], 'PATCH /users/:id error body');
      expect(await getUser(A.admin, A.user.user.id), 'target user unchanged (name and role)').toEqual(userBefore);

      // a foreign role id is indistinguishable from a non-existent one
      expectSameAsUnknown(create, await req('POST', A.admin, '/api/v1/users', { email: `g1b-${stamp()}@example.com`, fullName: 'G1 Unknown', password: PASSWORD, roleId: UNKNOWN_ID }), 'POST /users');
      expectSameAsUnknown(patch, await req('PATCH', A.admin, `/api/v1/users/${A.user.user.id}`, { fullName: 'G1 Renamed', roleId: UNKNOWN_ID }), 'PATCH /users/:id');

      expect(await state(A.tenantId)).toEqual(beforeA);
      expect(await state(B.tenantId)).toEqual(beforeB);
    });

    it('CONTROL — the same calls with a role of the caller’s own tenant succeed (so the 404s above hinge on the foreign role)', async () => {
      const email = `g1c-${stamp()}@example.com`;
      const created = await req('POST', A.admin, '/api/v1/users', { email, fullName: 'G1 Control', password: PASSWORD, roleId: A.role.id });
      expectStatus(created, 201, 'POST /users with own role');
      expect(json<UserDto>(created).roleNames).toEqual([A.role.name]);
      const patched = await req('PATCH', A.admin, `/api/v1/users/${json<UserDto>(created).id}`, { fullName: 'G1 Control Renamed', roleId: A.role.id });
      expectStatus(patched, 200, 'PATCH /users/:id with own role');
      expect(json<UserDto>(patched).fullName).toBe('G1 Control Renamed');
    });
  });

  // ---- G2 ------------------------------------------------------------------------------------------------------------------------
  describe('G2 — roles of another tenant are neither readable, nor editable, nor deletable', () => {
    it('GET /roles/:id, PUT /roles/:id/permissions and DELETE /roles/:id by A on a role of B -> 404, and B keeps name, permissions and state', async () => {
      const beforeA = await state(A.tenantId);
      const beforeB = await state(B.tenantId);
      const roleBefore = await getRole(B.admin, B.role.id);
      expect(roleBefore.permissionCodes, 'fixture: B role has permissions').toEqual(['products.view']);

      const read = await req('GET', A.admin, `/api/v1/roles/${B.role.id}`);
      expectDenied(read, [404], 'A GET B role');
      expectNoLeak(read.body, [B.role.name, B.tenantId], 'A GET B role body');

      const put = await req('PUT', A.admin, `/api/v1/roles/${B.role.id}/permissions`, { permissionCodes: ['core.roles.manage', 'core.users.update'] });
      expectDenied(put, [404], 'A PUT B role permissions');

      const del = await req('DELETE', A.admin, `/api/v1/roles/${B.role.id}`);
      expectDenied(del, [404], 'A DELETE B role');

      // indistinguishable from a non-existent role
      expectSameAsUnknown(read, await req('GET', A.admin, `/api/v1/roles/${UNKNOWN_ID}`), 'GET');
      expectSameAsUnknown(put, await req('PUT', A.admin, `/api/v1/roles/${UNKNOWN_ID}/permissions`, { permissionCodes: ['core.roles.manage', 'core.users.update'] }), 'PUT');
      expectSameAsUnknown(del, await req('DELETE', A.admin, `/api/v1/roles/${UNKNOWN_ID}`), 'DELETE');

      expect(await getRole(B.admin, B.role.id), 'B role as B sees it: same name, same permissions').toEqual(roleBefore);
      const rows = await withDb((db) => db.select().from(schema.roles).where(eq(schema.roles.id, B.role.id)));
      expect(rows).toHaveLength(1);
      expect(rows[0]?.deletedAt, 'B role not soft-deleted').toBeNull();
      expect(await state(B.tenantId)).toEqual(beforeB);
      expect(await state(A.tenantId)).toEqual(beforeA);
    });

    it('CONTROL — A can read, re-permission and delete roles of its own tenant', async () => {
      const own = await getRole(A.admin, A.role.id);
      expect(own.permissionCodes).toEqual(['products.view']);
      const scratch = await c.createRole(A.admin, `G2 scratch ${stamp()}`, ['products.view']);
      const put = await req('PUT', A.admin, `/api/v1/roles/${scratch}/permissions`, { permissionCodes: ['products.view', 'categories.view'] });
      expectStatus(put, 200, 'PUT own other role');
      expect((await getRole(A.admin, scratch)).permissionCodes).toEqual(['categories.view', 'products.view']);
      expectStatus(await req('DELETE', A.admin, `/api/v1/roles/${scratch}`), 204, 'DELETE own unused role');
      expectStatus(await req('GET', A.admin, `/api/v1/roles/${scratch}`), 404, 'deleted role is gone');
    });
  });

  // ---- G3 ------------------------------------------------------------------------------------------------------------------------
  describe('G3 — listings contain only the caller’s tenant', () => {
    it('GET /roles and GET /users return exactly the rows of the caller’s tenant, in both directions', async () => {
      for (const [me, other] of [[A, B], [B, A]] as const) {
        const roles = await req('GET', me.admin, '/api/v1/roles');
        expectStatus(roles, 200, 'GET /roles');
        const listedRoleIds = json<RoleDto[]>(roles).map((r) => r.id).sort();
        const dbRoleIds = (await withDb((db) => db.select({ id: schema.roles.id }).from(schema.roles).where(and(eq(schema.roles.tenantId, me.tenantId), isNull(schema.roles.deletedAt))))).map((r) => r.id).sort();
        expect(listedRoleIds, 'exactly the tenant’s live roles').toEqual(dbRoleIds);
        expect(listedRoleIds).toContain(me.role.id);
        expect(listedRoleIds, 'none of the other tenant’s roles').not.toContain(other.role.id);
        expectNoLeak(roles.body, [other.role.name, other.role.id], 'GET /roles');

        const users = await req('GET', me.admin, '/api/v1/users?pageSize=100');
        expectStatus(users, 200, 'GET /users');
        const page = json<{ data: UserDto[]; meta: { total: number } }>(users);
        const dbUsers = await withDb((db) => db.select({ id: schema.users.id }).from(schema.users).where(and(eq(schema.users.tenantId, me.tenantId), isNull(schema.users.deletedAt))));
        expect(page.data.map((u) => u.id).sort(), 'exactly the tenant’s live users').toEqual(dbUsers.map((u) => u.id).sort());
        expect(page.meta.total).toBe(dbUsers.length);
        expect(page.data.map((u) => u.id)).toContain(me.user.user.id);
        expectNoLeak(users.body, [other.user.user.id, other.admin.user.id, other.tenantId], 'GET /users');
      }
    });
  });

  // ---- G4 ------------------------------------------------------------------------------------------------------------------------
  describe('G4 — core.roles.assign is enforced by the service on top of the route permission', () => {
    it('PATCH /users/:id with roleId by a caller with core.users.update but without core.roles.assign -> 403, nothing written', async () => {
      const actor = await userWithPermissions(A.admin, 'Solo users.update', ['core.users.read', 'core.users.update']);
      const target = await newUser(A.admin, A.role.name);
      const other = await c.createRole(A.admin, `G4 otro ${stamp()}`, ['products.view']);
      const before = await state(A.tenantId);
      const targetBefore = await getUser(A.admin, target.user.id);

      const denied = await req('PATCH', actor.session, `/api/v1/users/${target.user.id}`, { roleId: other });
      expectStatus(denied, 403, 'users.update without roles.assign, roleId');
      expect(denied.body, 'the refusal comes from UsersService, not from the route guard').toContain('Missing permission to assign a role');
      const withName = await req('PATCH', actor.session, `/api/v1/users/${target.user.id}`, { fullName: 'G4 mixed', roleId: other });
      expectStatus(withName, 403, 'users.update without roles.assign, roleId and fullName together');

      expect(await getUser(A.admin, target.user.id), 'target unchanged (neither role nor name)').toEqual(targetBefore);
      expect(await state(A.tenantId)).toEqual(before);

      // CONTROL: the same actor passes the route permission for fields that do not need roles.assign
      const allowed = await req('PATCH', actor.session, `/api/v1/users/${target.user.id}`, { fullName: 'G4 allowed rename' });
      expectStatus(allowed, 200, 'users.update, fullName only');
      expect((await getUser(A.admin, target.user.id)).roleNames, 'role still unchanged').toEqual(targetBefore.roleNames);
    });

    it('POST /users with roleId by a caller with core.users.create but without core.roles.assign -> 403, no user is created', async () => {
      const actor = await userWithPermissions(A.admin, 'Solo users.create', ['core.users.read', 'core.users.create']);
      const before = await state(A.tenantId);
      const deniedEmail = `g4-denied-${stamp()}@example.com`;

      const denied = await req('POST', actor.session, '/api/v1/users', { email: deniedEmail, fullName: 'G4 Denied', password: PASSWORD, roleId: A.role.id });
      expectStatus(denied, 403, 'users.create without roles.assign, roleId');
      expect(denied.body).toContain('Missing permission to assign a role');
      expect(await usersWithEmail(deniedEmail)).toHaveLength(0);
      expect(await state(A.tenantId)).toEqual(before);

      // CONTROL: without a roleId the same actor can create a user
      const okEmail = `g4-ok-${stamp()}@example.com`;
      const created = await req('POST', actor.session, '/api/v1/users', { email: okEmail, fullName: 'G4 Ok', password: PASSWORD });
      expectStatus(created, 201, 'users.create without roleId');
      expect(json<UserDto>(created).roleNames).toEqual([]);
      expect(await usersWithEmail(okEmail)).toHaveLength(1);
    });

    it('CONTROL — with core.roles.assign the same two operations succeed', async () => {
      const updater = await userWithPermissions(A.admin, 'users.update + roles.assign', ['core.users.read', 'core.users.update', 'core.roles.assign']);
      const creator = await userWithPermissions(A.admin, 'users.create + roles.assign', ['core.users.read', 'core.users.create', 'core.roles.assign']);
      const target = await newUser(A.admin, A.role.name);
      const other = await c.createRole(A.admin, `G4 destino ${stamp()}`, ['products.view']);
      const otherName = (await getRole(A.admin, other)).name;

      const patched = await req('PATCH', updater.session, `/api/v1/users/${target.user.id}`, { roleId: other });
      expectStatus(patched, 200, 'PATCH roleId with roles.assign');
      expect(json<UserDto>(patched).roleNames).toEqual([otherName]);

      const created = await req('POST', creator.session, '/api/v1/users', { email: `g4-c-${stamp()}@example.com`, fullName: 'G4 Creator', password: PASSWORD, roleId: other });
      expectStatus(created, 201, 'POST with roleId and roles.assign');
      expect(json<UserDto>(created).roleNames).toEqual([otherName]);
    });
  });

  // ---- G5 ------------------------------------------------------------------------------------------------------------------------
  describe('G5 — location assignments of a user of another tenant', () => {
    it('GET and PUT /users/:id/locations by A on a user of B -> 404, and the assignments of B do not change', async () => {
      const bUser = B.user.user.id;
      const assignmentsBefore = json<Array<{ locationId: string }>>(await req('GET', B.admin, `/api/v1/users/${bUser}/locations`));
      expect(assignmentsBefore.map((x) => x.locationId), 'fixture: B user has exactly its location').toEqual([B.locationId]);
      const beforeA = await state(A.tenantId);
      const beforeB = await state(B.tenantId);

      const read = await req('GET', A.admin, `/api/v1/users/${bUser}/locations`);
      expectDenied(read, [404], 'A GET B user locations');
      const clear = await req('PUT', A.admin, `/api/v1/users/${bUser}/locations`, { locationIds: [] });
      expectDenied(clear, [404], 'A PUT [] on B user');
      const ownLocation = await req('PUT', A.admin, `/api/v1/users/${bUser}/locations`, { locationIds: [A.locationId] });
      expectDenied(ownLocation, [404], 'A PUT own location on B user');
      const foreignBoth = await req('PUT', A.admin, `/api/v1/users/${bUser}/locations`, { locationIds: [B.locationId] });
      expectDenied(foreignBoth, [404], 'A PUT B location on B user');
      for (const res of [read, clear, ownLocation, foreignBoth]) expectNoLeak(res.body, [B.locationId, B.tenantId], 'locations error body');

      expectSameAsUnknown(read, await req('GET', A.admin, `/api/v1/users/${UNKNOWN_ID}/locations`), 'GET');
      expectSameAsUnknown(clear, await req('PUT', A.admin, `/api/v1/users/${UNKNOWN_ID}/locations`, { locationIds: [] }), 'PUT');

      const assignmentsAfter = json<Array<{ locationId: string }>>(await req('GET', B.admin, `/api/v1/users/${bUser}/locations`));
      expect(assignmentsAfter.map((x) => x.locationId)).toEqual([B.locationId]);
      expect(await state(B.tenantId)).toEqual(beforeB);
      expect(await state(A.tenantId)).toEqual(beforeA);
    });

    it('CONTROL — A manages the assignments of its own users', async () => {
      const aUser = A.user.user.id;
      const listed = await req('GET', A.admin, `/api/v1/users/${aUser}/locations`);
      expectStatus(listed, 200, 'GET own user locations');
      expect(json<Array<{ locationId: string }>>(listed).map((x) => x.locationId)).toEqual([A.locationId]);
      const replaced = await req('PUT', A.admin, `/api/v1/users/${aUser}/locations`, { locationIds: [A.locationId] });
      expectStatus(replaced, 200, 'PUT own user locations');
    });
  });

  // ---- G6 ------------------------------------------------------------------------------------------------------------------------
  describe('G6 — ADR-0034 is evaluated against the caller’s CURRENT role', () => {
    it('own role is protected; after another account moves the caller to a different role, that new role is protected and the old one is not', async () => {
      const codes = ['core.roles.read', 'core.roles.manage'];
      const name1 = `G6 rol uno ${stamp()}`;
      const name2 = `G6 rol dos ${stamp()}`;
      const role1 = await c.createRole(A.admin, name1, codes);
      const role2 = await c.createRole(A.admin, name2, codes);
      const actor = await newUser(A.admin, name1);
      const sorted = [...codes].sort();
      const put = (roleId: string, permissionCodes: string[]) => req('PUT', actor, `/api/v1/roles/${roleId}/permissions`, { permissionCodes });
      const escalated = [...codes, 'core.roles.assign'];

      // 1. the actor holds role1: it is protected (the code distinguishes it from a generic 403), role2 is not
      const own = await put(role1, codes);
      expectStatus(own, 403, 'PUT permissions of the role currently held');
      expect(json<{ code: string }>(own).code).toBe('ROLE_SELF_PERMISSION_ESCALATION');
      expectStatus(await put(role1, escalated), 403, 'escalating PUT on the role currently held');
      expect((await getRole(A.admin, role1)).permissionCodes, 'role1 permissions untouched').toEqual(sorted);
      expectStatus(await put(role2, codes), 200, 'CONTROL: PUT on a role the actor does not hold');
      expect(json<RoleDto>(await req('GET', actor, `/api/v1/roles/${role1}`)).isAssignedToCaller).toBe(true);

      // 2. ANOTHER account (the admin) moves the actor from role1 to role2
      const moved = await req('PATCH', A.admin, `/api/v1/users/${actor.user.id}`, { roleId: role2 });
      expectStatus(moved, 200, 'admin reassigns the actor');

      // 3. the SAME session (same token) is now judged by role2, not by role1
      expectStatus(await put(role1, codes), 200, 'PUT on the previously held role is now allowed');
      const blocked = await put(role2, escalated);
      expectStatus(blocked, 403, 'escalating PUT on the newly held role');
      expect(json<{ code: string }>(blocked).code).toBe('ROLE_SELF_PERMISSION_ESCALATION');
      expectStatus(await put(role2, codes), 403, 'PUT on the newly held role');
      expect((await getRole(A.admin, role2)).permissionCodes, 'role2 permissions untouched by the blocked calls').toEqual(sorted);
      expect(json<RoleDto>(await req('GET', actor, `/api/v1/roles/${role2}`)).isAssignedToCaller).toBe(true);
      expect(json<RoleDto>(await req('GET', actor, `/api/v1/roles/${role1}`)).isAssignedToCaller).toBe(false);
    });
  });

  // ---- G7 ------------------------------------------------------------------------------------------------------------------------
  describe('G7 — a deleted role cannot be assigned', () => {
    it('create, delete, then POST /users and PATCH /users/:id with that role -> 404 and no change', async () => {
      const name = `G7 efimero ${stamp()}`;
      const roleId = await c.createRole(A.admin, name, ['products.view']);
      expectStatus(await req('DELETE', A.admin, `/api/v1/roles/${roleId}`), 204, 'delete the unused role');
      const row = await withDb((db) => db.select().from(schema.roles).where(eq(schema.roles.id, roleId)));
      expect(row[0]?.deletedAt, 'the role is soft-deleted').not.toBeNull();

      const target = await newUser(A.admin, A.role.name);
      const targetBefore = await getUser(A.admin, target.user.id);
      const before = await state(A.tenantId);
      const email = `g7-${stamp()}@example.com`;

      expectDenied(await req('POST', A.admin, '/api/v1/users', { email, fullName: 'G7', password: PASSWORD, roleId }), [404], 'POST /users with deleted role');
      expect(await usersWithEmail(email)).toHaveLength(0);
      expectDenied(await req('PATCH', A.admin, `/api/v1/users/${target.user.id}`, { fullName: 'G7 renamed', roleId }), [404], 'PATCH /users/:id with deleted role');
      expect(await getUser(A.admin, target.user.id)).toEqual(targetBefore);
      expect(await state(A.tenantId)).toEqual(before);
      expectDenied(await req('GET', A.admin, `/api/v1/roles/${roleId}`), [404], 'GET deleted role');
      const listed = json<RoleDto[]>(await req('GET', A.admin, '/api/v1/roles')).map((r) => r.id);
      expect(listed).not.toContain(roleId);
    });
  });

  // ---- G8 ------------------------------------------------------------------------------------------------------------------------
  describe('G8 — mass assignment is rejected (400) and nothing is written', () => {
    it('PATCH /users/:id: only fullName, status and roleId exist in UpdateUserDto — anything else, even next to a valid field, is refused', async () => {
      const target = await newUser(A.admin, A.role.name);
      const before = await state(A.tenantId);
      const beforeB = await state(B.tenantId);
      const targetBefore = await getUser(A.admin, target.user.id);
      const attempts: Array<Record<string, unknown>> = [
        { tenantId: B.tenantId },
        { fullName: 'G8 renamed', tenantId: B.tenantId },
        { email: `g8-${stamp()}@example.com` },
        { passwordHash: 'x' },
        { id: UNKNOWN_ID },
        { deletedAt: null },
        { isSystemDefault: true },
      ];
      for (const payload of attempts) {
        const res = await req('PATCH', A.admin, `/api/v1/users/${target.user.id}`, payload);
        expectDenied(res, [400], `PATCH /users/:id ${JSON.stringify(Object.keys(payload))}`);
      }
      // value validation is a 400 too, and distinct from any 403/404 above
      expectDenied(await req('PATCH', A.admin, `/api/v1/users/${target.user.id}`, { status: 'superadmin' }), [400], 'invalid status value');
      expectDenied(await req('PATCH', A.admin, `/api/v1/users/${target.user.id}`, { roleId: 'not-a-uuid' }), [400], 'invalid roleId value');
      expect(await getUser(A.admin, target.user.id)).toEqual(targetBefore);
      expect(await state(A.tenantId)).toEqual(before);
      expect(await state(B.tenantId)).toEqual(beforeB);

      // CONTROL: the DTO's own fields are accepted
      expectStatus(await req('PATCH', A.admin, `/api/v1/users/${target.user.id}`, { fullName: 'G8 valid rename' }), 200, 'valid PATCH');
    });

    it('POST /roles: tenantId, isSystemDefault and id are not part of CreateRoleDto — refused, no role is created in either tenant', async () => {
      const name = `G8 rol ${stamp()}`;
      const beforeA = await state(A.tenantId);
      const beforeB = await state(B.tenantId);
      const attempts: Array<Record<string, unknown>> = [
        { name, tenantId: B.tenantId },
        { name, isSystemDefault: true },
        { name, id: UNKNOWN_ID },
        { name, deletedAt: null },
      ];
      for (const payload of attempts) expectDenied(await req('POST', A.admin, '/api/v1/roles', payload), [400], `POST /roles ${JSON.stringify(Object.keys(payload))}`);
      expect(await rolesWithName(name), 'no role under that name anywhere').toHaveLength(0);
      expect(await state(A.tenantId)).toEqual(beforeA);
      expect(await state(B.tenantId)).toEqual(beforeB);

      // CONTROL: the valid payload creates a custom (non-system-default) role in the CALLER's tenant
      const created = await req('POST', A.admin, '/api/v1/roles', { name, permissionCodes: ['products.view'] });
      expectStatus(created, 201, 'valid POST /roles');
      expect(json<{ isSystemDefault: boolean }>(created).isSystemDefault).toBe(false);
      const rows = await withDb((db) => db.select().from(schema.roles).where(eq(schema.roles.name, name)));
      expect(rows.map((r) => r.tenantId)).toEqual([A.tenantId]);
    });

    it('PATCH /roles/:id: name/description only — tenantId, isSystemDefault and permissionCodes (which would bypass PUT and ADR-0034) are refused', async () => {
      const roleId = await c.createRole(A.admin, `G8 patch ${stamp()}`, ['products.view']);
      const before = await state(A.tenantId);
      const roleBefore = await getRole(A.admin, roleId);
      const attempts: Array<Record<string, unknown>> = [
        { tenantId: B.tenantId },
        { name: 'G8 renamed', tenantId: B.tenantId },
        { isSystemDefault: true },
        { permissionCodes: ['core.roles.manage'] },
        { description: 'valid but accompanied', permissionCodes: ['core.roles.manage'] },
      ];
      for (const payload of attempts) expectDenied(await req('PATCH', A.admin, `/api/v1/roles/${roleId}`, payload), [400], `PATCH /roles/:id ${JSON.stringify(Object.keys(payload))}`);
      expect(await getRole(A.admin, roleId)).toEqual(roleBefore);
      expect(await state(A.tenantId)).toEqual(before);

      // PUT permissions has its own DTO: an extra property is refused too
      expectDenied(await req('PUT', A.admin, `/api/v1/roles/${roleId}/permissions`, { permissionCodes: ['products.view'], tenantId: B.tenantId }), [400], 'PUT with extra property');
      expect(await state(A.tenantId)).toEqual(before);

      // CONTROL
      const ok = await req('PATCH', A.admin, `/api/v1/roles/${roleId}`, { description: 'G8 valid description' });
      expectStatus(ok, 200, 'valid PATCH /roles/:id');
    });
  });
});
