import { and, eq, isNotNull, sql } from 'drizzle-orm';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { RolesRepository } from '../../src/auth/repositories/roles.repository';
import type { TenantTransaction, withTenantTransaction } from '../../src/database/tenant-context';
import * as schema from '../../src/database/schema';
import { appPlatformIntegrationTestsEnabled, getMigratorDb } from '../database/helpers';
import { makeClient, setIntegrationEnv, type Session } from '../sales/sales-harness';
import { uniq, withDb } from '../security/iso-helpers';

/**
 * FASE 19 — F3: role DELETE vs role ASSIGNMENT. Two defects, one fix each:
 *  (A) `loadEffectivePermissions` / `roleNamesForUsers` ignored `roles.deleted_at`, so a residual `user_roles` row towards a
 *      soft-deleted role kept conferring that role's permissions;
 *  (B) the existence check of the role and the `user_roles` insert were not under any lock compatible with the soft delete
 *      (`FOR KEY SHARE` from the FK vs. the `FOR NO KEY UPDATE` of an `UPDATE deleted_at`), so both could commit.
 * The protocol under test: `RolesService.remove` takes `SELECT ... FOR UPDATE` on the role row FIRST and keeps it through the count,
 * the soft delete and the commit; `UsersService.create`/`update` take `SELECT ... FOR SHARE` on the role row FIRST and keep it through
 * the `user_roles` insert and the commit.
 *
 * How the concurrent cases are coordinated (no sleeps as a correctness assumption, no probabilistic Promise.all):
 *  1. one side is a HELD transaction opened by the test through the production repository methods (`findByIdForShare` + `setUserRole`
 *     for an assignment; `findByIdForUpdate` + `countUsersAssigned` + `softDelete` for a deletion), parked on an explicit gate;
 *  2. the other side is the REAL HTTP endpoint, started but not awaited;
 *  3. the test waits for an OBSERVABLE fact — `pg_locks` shows a backend with an ungranted `transactionid` lock on the held
 *     transaction's xid, i.e. the request is provably blocked behind it (bounded by a deadline; the poll interval is not a timing
 *     assumption);
 *  4. it asserts the request has not settled and nothing changed, then opens the gate (commit, or rollback for the controls);
 *  5. it asserts the outcome and re-reads the final state through the migrator.
 * A fix that does not take the locks makes step 3 time out, so these tests fail loudly instead of passing by luck.
 */
describe.skipIf(!appPlatformIntegrationTestsEnabled)('roles: DELETE vs assignment — lock protocol and deleted roles (integration, FASE 19, F3)', () => {
  let app: NestFastifyApplication;
  let c: ReturnType<typeof makeClient>;
  let migrator: ReturnType<typeof getMigratorDb>['client'];
  let rolesRepo: RolesRepository;
  let tenantTx: typeof withTenantTransaction;
  let admin: Session;
  let tenantId: string;
  let baseRoleName: string;

  const stamp = () => uniq().replace(/[^a-z0-9]/gi, '');
  const PASSWORD = 'a-very-long-password';
  const json = <T>(res: LightMyRequestResponse): T => JSON.parse(res.body) as T;
  const expectStatus = (res: LightMyRequestResponse, status: number, label: string): void => {
    expect(res.statusCode, `${label}: ${res.body.slice(0, 240)}`).toBe(status);
  };

  interface UserDto {
    id: string;
    fullName: string;
    roleNames: string[];
  }
  type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';
  const req = (method: Method, s: Session, url: string, payload?: unknown): Promise<LightMyRequestResponse> =>
    c.inject({ method, url, headers: method === 'GET' ? c.readHeaders(s) : c.writeHeaders(s), ...(payload !== undefined ? { payload } : {}) });
  const getUser = async (s: Session, id: string): Promise<UserDto> => {
    const res = await req('GET', s, `/api/v1/users/${id}`);
    expectStatus(res, 200, `GET user ${id}`);
    return json<UserDto>(res);
  };
  const newUser = (s: Session, roleName: string): Promise<Session> => c.createAndLoginAs(s, `${stamp()}-u@example.com`, roleName);
  const newRole = (s: Session, label: string, codes: string[] = ['products.view']): Promise<{ id: string; name: string }> => {
    const name = `${label} ${stamp()}`;
    return c.createRole(s, name, codes).then((id) => ({ id, name }));
  };

  // ---- read-back through the migrator (RLS-free) -------------------------------------------------------------------------------------
  const roleRow = async (roleId: string) => (await withDb((db) => db.select().from(schema.roles).where(eq(schema.roles.id, roleId))))[0];
  const assignmentsOf = (roleId: string) => withDb((db) => db.select().from(schema.userRoles).where(eq(schema.userRoles.roleId, roleId)));
  const usersWithEmail = (email: string) => withDb((db) => db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email)));
  /** The invariant: no user_roles row of this tenant points at a soft-deleted role. */
  const assignmentsToDeletedRoles = (forTenant: string) =>
    withDb(async (db) =>
      (
        await db
          .select({ userId: schema.userRoles.userId })
          .from(schema.userRoles)
          .innerJoin(schema.roles, and(eq(schema.roles.id, schema.userRoles.roleId), eq(schema.roles.tenantId, schema.userRoles.tenantId)))
          .where(and(eq(schema.userRoles.tenantId, forTenant), isNotNull(schema.roles.deletedAt)))
      ).length,
    );

  // ---- coordination ------------------------------------------------------------------------------------------------------------------
  class RollbackRequested extends Error {}
  /** Held transactions not yet released — rolled back by `afterEach` so a failed assertion can never leave a request blocked forever. */
  const openHolds = new Set<{ release(outcome: 'commit' | 'rollback'): Promise<void> }>();
  interface Hold {
    /** xid of the held transaction — what a blocked request waits on. */
    xid: string;
    /** Opens the gate; resolves once the held transaction has ended. */
    release(outcome: 'commit' | 'rollback'): Promise<void>;
  }

  /** Runs `work` inside a real tenant transaction (the production `withTenantTransaction`), then parks it until released. */
  async function hold(forTenant: string, work: (tx: TenantTransaction) => Promise<void>): Promise<Hold> {
    let open!: (outcome: 'commit' | 'rollback') => void;
    const gate = new Promise<'commit' | 'rollback'>((resolve) => {
      open = resolve;
    });
    let ready!: (xid: string) => void;
    let failed!: (error: unknown) => void;
    const started = new Promise<string>((resolve, reject) => {
      ready = resolve;
      failed = reject;
    });
    const finished = tenantTx(forTenant, async (tx) => {
      await work(tx);
      const rows = await tx.execute<{ xid: string }>(sql`select pg_current_xact_id()::xid::text as xid`);
      ready(String(rows[0]?.xid));
      if ((await gate) === 'rollback') throw new RollbackRequested();
    }).catch((error: unknown) => {
      if (error instanceof RollbackRequested) return;
      failed(error);
      throw error;
    });
    finished.catch(() => undefined); // a failure is surfaced through `started`/`release`, never as an unhandled rejection
    const xid = await started;
    const held: Hold = {
      xid,
      release: async (outcome) => {
        openHolds.delete(held);
        open(outcome);
        await finished;
      },
    };
    openHolds.add(held);
    return held;
  }

  /** Starts a request without awaiting it and records whether it has settled. */
  function begin(call: Promise<LightMyRequestResponse>) {
    const state = { settled: false };
    const promise = call.then((res) => {
      state.settled = true;
      return res;
    });
    return { state, promise };
  }

  /** Waits (bounded) until some backend is blocked on the given transaction — the observable proof that the request is waiting on its lock. */
  async function waitUntilBlockedOn(xid: string, timeoutMs = 20_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const rows = await migrator`select 1 from pg_locks where locktype = 'transactionid' and not granted and transactionid::text = ${xid} limit 1`;
      if (rows.length > 0) return;
      if (Date.now() > deadline) throw new Error(`no backend became blocked on transaction ${xid} within ${timeoutMs} ms — the expected row lock is not being taken`);
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }

  /** Lock sequence of RolesService.remove, performed by the test through the same repository methods. */
  const deleteHold = (roleId: string) =>
    hold(tenantId, async (tx) => {
      expect(await rolesRepo.findByIdForUpdate(tx, tenantId, roleId), 'role is lockable').toBeDefined();
      expect(await rolesRepo.countUsersAssigned(tx, tenantId, roleId), 'unused at the time of the delete').toBe(0);
      await rolesRepo.softDelete(tx, tenantId, roleId);
    });
  /** Lock sequence of UsersService.create/update (role check + user_roles insert), performed by the test. */
  const assignHold = (roleId: string, userId: string) =>
    hold(tenantId, async (tx) => {
      expect(await rolesRepo.findByIdForShare(tx, tenantId, roleId), 'role is lockable').toBeDefined();
      await rolesRepo.setUserRole(tx, tenantId, userId, roleId, admin.user.id);
    });

  beforeAll(async () => {
    setIntegrationEnv();
    const { buildApp } = await import('../../src/main');
    app = await buildApp();
    await app.init();
    c = makeClient(app);
    migrator = getMigratorDb().client;
    const { RolesRepository: RolesRepositoryClass } = await import('../../src/auth/repositories/roles.repository');
    rolesRepo = app.get(RolesRepositoryClass, { strict: false });
    ({ withTenantTransaction: tenantTx } = await import('../../src/database/tenant-context'));

    admin = await c.registerTenant(`Iso Lock ${stamp()}`, `iso-lock-${stamp()}@example.com`);
    tenantId = admin.user.tenantId;
    baseRoleName = (await newRole(admin, 'Rol base')).name;
  }, 300_000);

  afterEach(async () => {
    for (const held of [...openHolds]) await held.release('rollback').catch(() => undefined);
  });

  afterAll(async () => {
    await migrator?.end();
    if (app) await app.close();
  });

  // ---- (A) deleted roles grant nothing ---------------------------------------------------------------------------------------------------
  describe('A — a residual assignment to a soft-deleted role confers nothing', () => {
    it('permissions and the role name disappear as soon as the role is soft-deleted, while an active role keeps working (control)', async () => {
      // This test leaves a residual user_roles row towards a deleted role ON PURPOSE. It therefore gets its OWN tenant (own admin, own
      // role, own user): the invariant `assignmentsToDeletedRoles(tenantId) === 0` asserted by every test below is about the MAIN
      // tenant and must never see this residue.
      const owner = await c.registerTenant(`Iso Lock residual ${stamp()}`, `iso-lock-residual-${stamp()}@example.com`);
      const residualTenantId = owner.user.tenantId;
      expect(residualTenantId, 'fixture: a tenant of its own').not.toBe(tenantId);
      const role = await newRole(owner, 'Rol residual', ['products.view']);
      const user = await newUser(owner, role.name);

      // CONTROL: the active role grants products.view and is listed
      expectStatus(await req('GET', user, '/api/v1/products'), 200, 'active role grants products.view');
      expect((await getUser(owner, user.user.id)).roleNames).toEqual([role.name]);
      const listedBefore = json<{ data: UserDto[] }>(await req('GET', owner, '/api/v1/users?pageSize=100')).data.find((u) => u.id === user.user.id);
      expect(listedBefore?.roleNames).toEqual([role.name]);

      // the residual state a lost race would leave: the role soft-deleted while its user_roles row is still there
      await withDb((db) => db.update(schema.roles).set({ deletedAt: new Date() }).where(eq(schema.roles.id, role.id)));
      expect(await assignmentsOf(role.id), 'fixture: the residual user_roles row exists').toHaveLength(1);

      // the same (still valid) access token no longer carries the deleted role's permissions
      expectStatus(await req('GET', user, '/api/v1/products'), 403, 'deleted role grants nothing');
      expect((await getUser(owner, user.user.id)).roleNames, 'GET /users/:id does not show the deleted role').toEqual([]);
      const listedAfter = json<{ data: UserDto[] }>(await req('GET', owner, '/api/v1/users?pageSize=100')).data.find((u) => u.id === user.user.id);
      expect(listedAfter?.roleNames, 'GET /users does not show the deleted role as an active one').toEqual([]);

      // isolation of the residue: it exists only in this test's tenant, never in the main one
      expect(await assignmentsToDeletedRoles(residualTenantId), 'the residue lives in the residual tenant').toBe(1);
      expect(await assignmentsToDeletedRoles(tenantId), 'the main tenant stays free of it').toBe(0);
    });
  });

  // ---- (B) the lock protocol --------------------------------------------------------------------------------------------------------------
  describe('B1 — an assignment holds the role: DELETE waits, then re-evaluates the number of assigned users', () => {
    it('DELETE /roles/:id blocks behind the assignment, and once it commits answers 409 (role in use) — the role is not deleted', async () => {
      const role = await newRole(admin, 'B1 rol');
      const target = await newUser(admin, baseRoleName);
      const holder = await assignHold(role.id, target.user.id);

      const del = begin(req('DELETE', admin, `/api/v1/roles/${role.id}`));
      await waitUntilBlockedOn(holder.xid);
      expect(del.state.settled, 'the DELETE is waiting, not finished').toBe(false);
      expect((await roleRow(role.id))?.deletedAt, 'nothing deleted while it waits').toBeNull();

      await holder.release('commit');
      expectStatus(await del.promise, 409, 'DELETE re-counted after the assignment committed');
      expect((await roleRow(role.id))?.deletedAt).toBeNull();
      expect((await assignmentsOf(role.id)).map((a) => a.userId)).toEqual([target.user.id]);
      expect((await getUser(admin, target.user.id)).roleNames).toEqual([role.name]);
      expect(await assignmentsToDeletedRoles(tenantId)).toBe(0);
    });

    it('CONTROL — if the assignment rolls back instead, the waiting DELETE proceeds (204) and the role is deleted with no assignment left', async () => {
      const role = await newRole(admin, 'B1 control');
      const target = await newUser(admin, baseRoleName);
      const holder = await assignHold(role.id, target.user.id);

      const del = begin(req('DELETE', admin, `/api/v1/roles/${role.id}`));
      await waitUntilBlockedOn(holder.xid);
      expect(del.state.settled).toBe(false);

      await holder.release('rollback');
      expectStatus(await del.promise, 204, 'DELETE after the assignment rolled back');
      expect((await roleRow(role.id))?.deletedAt).not.toBeNull();
      expect(await assignmentsOf(role.id)).toHaveLength(0);
      expect((await getUser(admin, target.user.id)).roleNames, 'the target kept its original role').toEqual([baseRoleName]);
      expect(await assignmentsToDeletedRoles(tenantId)).toBe(0);
    });
  });

  describe('B2 — a deletion holds the role: POST /users and PATCH /users/:id wait, then reject the deleted role', () => {
    it('POST /users with the role blocks behind the deletion and, once it commits, answers 404 — no user is created', async () => {
      const role = await newRole(admin, 'B2 crear');
      const holder = await deleteHold(role.id);
      const email = `b2-create-${stamp()}@example.com`;

      const create = begin(req('POST', admin, '/api/v1/users', { email, fullName: 'B2 Create', password: PASSWORD, roleId: role.id }));
      await waitUntilBlockedOn(holder.xid);
      expect(create.state.settled, 'the POST is waiting, not finished').toBe(false);
      expect(await usersWithEmail(email), 'nothing created while it waits').toHaveLength(0);

      await holder.release('commit');
      expectStatus(await create.promise, 404, 'POST after the deletion committed');
      expect(await usersWithEmail(email)).toHaveLength(0);
      expect((await roleRow(role.id))?.deletedAt).not.toBeNull();
      expect(await assignmentsOf(role.id)).toHaveLength(0);
      expect(await assignmentsToDeletedRoles(tenantId)).toBe(0);
    });

    it('PATCH /users/:id with the role blocks behind the deletion and, once it commits, answers 404 — the user is unchanged', async () => {
      const role = await newRole(admin, 'B2 actualizar');
      const target = await newUser(admin, baseRoleName);
      const before = await getUser(admin, target.user.id);
      const holder = await deleteHold(role.id);

      const patch = begin(req('PATCH', admin, `/api/v1/users/${target.user.id}`, { fullName: 'B2 renamed', roleId: role.id }));
      await waitUntilBlockedOn(holder.xid);
      expect(patch.state.settled, 'the PATCH is waiting, not finished').toBe(false);
      expect(await getUser(admin, target.user.id), 'nothing changed while it waits').toEqual(before);

      await holder.release('commit');
      expectStatus(await patch.promise, 404, 'PATCH after the deletion committed');
      expect(await getUser(admin, target.user.id), 'neither the name nor the role changed').toEqual(before);
      expect(await assignmentsOf(role.id)).toHaveLength(0);
      expect(await assignmentsToDeletedRoles(tenantId)).toBe(0);
    });

    it('CONTROL — if the deletion rolls back, the waiting POST and PATCH proceed with the (still active) role', async () => {
      const role = await newRole(admin, 'B2 control');
      const target = await newUser(admin, baseRoleName);
      const holder = await deleteHold(role.id);
      const email = `b2-control-${stamp()}@example.com`;

      const create = begin(req('POST', admin, '/api/v1/users', { email, fullName: 'B2 Control', password: PASSWORD, roleId: role.id }));
      const patch = begin(req('PATCH', admin, `/api/v1/users/${target.user.id}`, { fullName: 'B2 control renamed', roleId: role.id }));
      await waitUntilBlockedOn(holder.xid);
      expect(create.state.settled || patch.state.settled).toBe(false);

      await holder.release('rollback');
      const created = await create.promise;
      expectStatus(created, 201, 'POST after the deletion rolled back');
      expect(json<UserDto>(created).roleNames).toEqual([role.name]);
      const patched = await patch.promise;
      expectStatus(patched, 200, 'PATCH after the deletion rolled back');
      expect(json<UserDto>(patched).roleNames).toEqual([role.name]);
      expect((await roleRow(role.id))?.deletedAt, 'the role is still active').toBeNull();
      expect((await assignmentsOf(role.id)).length).toBe(2);
      expect(await assignmentsToDeletedRoles(tenantId)).toBe(0);
    });
  });

  // ---- controls without concurrency ---------------------------------------------------------------------------------------------------------
  describe('controls — the locking does not change the sequential behaviour', () => {
    it('assigning an active role (POST and PATCH) works; deleting an unused role is 204; deleting a role in use is 409', async () => {
      const role = await newRole(admin, 'Secuencial');
      const created = await req('POST', admin, '/api/v1/users', { email: `seq-${stamp()}@example.com`, fullName: 'Seq', password: PASSWORD, roleId: role.id });
      expectStatus(created, 201, 'POST with an active role');
      const target = await newUser(admin, baseRoleName);
      expectStatus(await req('PATCH', admin, `/api/v1/users/${target.user.id}`, { roleId: role.id }), 200, 'PATCH with an active role');

      expectStatus(await req('DELETE', admin, `/api/v1/roles/${role.id}`), 409, 'role in use');
      expect((await roleRow(role.id))?.deletedAt).toBeNull();

      const unused = await newRole(admin, 'Sin uso');
      expectStatus(await req('DELETE', admin, `/api/v1/roles/${unused.id}`), 204, 'unused role');
      expect((await roleRow(unused.id))?.deletedAt).not.toBeNull();
      expectStatus(await req('DELETE', admin, `/api/v1/roles/${unused.id}`), 404, 'already deleted');
      expect(await assignmentsToDeletedRoles(tenantId)).toBe(0);
    });
  });
});
