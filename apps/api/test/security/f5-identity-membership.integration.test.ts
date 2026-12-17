import { createHash } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../src/database/schema';
import { appPlatformIntegrationTestsEnabled } from '../database/helpers';
import { makeClient, setIntegrationEnv, type Session } from '../sales/sales-harness';
import { uniq, withDb } from './iso-helpers';

/**
 * FASE 19 — F5 (dynamic validation): reuse of a GLOBAL identity across tenants (ADR-0033). Four independent scenarios, each with its
 * own synthetic emails and tenants:
 *  F5-1 pre-registration ("pre-hijack"): an identity registered first by a third party gets a membership when a tenant admin later
 *       creates a user with that email — does the first registrant obtain access to that tenant?
 *  F5-2 different passwords: the password sent when creating a membership for an EXISTING identity — ignored or applied?
 *  F5-3 no consent: does the holder see a new ACTIVE membership without having performed any acceptance?
 *  F5-4 retired route (RP-1.a/RP-1.c, design approved 2026-11-12): `POST /auth/register` must answer the generic 404 of a route that does
 *       not exist. It replaces the earlier characterization of registering over an existing identity. The retirement was implemented on
 *       2026-12-16 (RP-1.P1); F5-1..F5-3 provision their companies through test/provision-tenant.ts (RP-1.P2). It creates nothing.
 *
 * Everything goes over HTTP through the real guard chain; the only direct database access is the migrator connection, used to READ
 * identity / membership state. Hashes, passwords and tokens are never logged: credential changes are detected by comparing digests
 * and only booleans / counts / statuses are printed. This file observes — it asserts the behaviour the audit hypothesised, so a
 * failure means the hypothesis was REFUTED on that point (read the message), not that the system is broken.
 */
describe.skipIf(!appPlatformIntegrationTestsEnabled)('F5 — global identity reuse across tenants (integration, FASE 19)', () => {
  let app: NestFastifyApplication;
  let c: ReturnType<typeof makeClient>;

  const stamp = () => uniq().replace(/[^a-z0-9]/gi, '');
  const PW_FIRST = 'f5-first-password-123'; // P1 / P_ATACANTE-style: the password the identity holder knows
  const PW_SECOND = 'f5-second-password-456'; // P2
  const PW_ADMIN = 'f5-admin-chosen-789'; // what a tenant admin types when creating the user
  const REGISTER_DEFAULT_PW = 'a-very-long-password'; // the fixed password makeClient.registerTenant (test/provision-tenant.ts) uses

  const json = <T>(res: LightMyRequestResponse): T => JSON.parse(res.body) as T;
  const digest = (value: string | null | undefined): string => createHash('sha256').update(value ?? '<null>').digest('hex');
  const report: Record<string, unknown> = {};

  const login = (email: string, password: string) => c.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password } });
  const selectTenant = (selectionCookie: string, tenantId: string) =>
    c.inject({ method: 'POST', url: '/api/v1/auth/select-tenant', headers: { cookie: `tenant_selection=${selectionCookie}` }, payload: { tenantId } });
  const asToken = (accessToken: string) => ({ cookie: `access_token=${accessToken}` });
  const createUser = (admin: Session, email: string, password: string, roleId?: string) =>
    c.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: c.writeHeaders(admin),
      payload: { email, fullName: 'F5 Synthetic', password, ...(roleId ? { roleId } : {}) },
    });

  interface Selection {
    status: string;
    availableTenants?: Array<{ tenantId: string; name: string }>;
  }

  /** Identity and membership state read through the migrator — statuses and counts only, never the hash itself. */
  async function identityState(email: string) {
    return withDb(async (db) => {
      const identities = await db.select().from(schema.identities).where(sql`lower(${schema.identities.email}) = ${email}`);
      const identity = identities[0];
      const memberships = identity ? await db.select().from(schema.tenantMemberships).where(eq(schema.tenantMemberships.identityId, identity.id)) : [];
      const invitations = identity ? await db.select().from(schema.tenantAdminInvitations).where(eq(schema.tenantAdminInvitations.identityId, identity.id)) : [];
      return {
        identityCount: identities.length,
        identityStatus: identity?.status,
        credentialDigest: digest(identity?.passwordHash),
        memberships: memberships.map((m) => ({ tenantId: m.tenantId, userId: m.userId, status: m.status })),
        invitationCount: invitations.length,
      };
    });
  }
  const userPasswordDigest = (userId: string) =>
    withDb(async (db) => digest((await db.select({ h: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.id, userId)))[0]?.h));

  beforeAll(async () => {
    setIntegrationEnv();
    const { buildApp } = await import('../../src/main');
    app = await buildApp();
    await app.init();
    c = makeClient(app);
  }, 300_000);

  afterAll(async () => {
    console.info('F5 observed (no secrets):', JSON.stringify(report, null, 2));
    if (app) await app.close();
  });

  // ---- F5-1 ---------------------------------------------------------------------------------------------------------------------------
  it('F5-1 pre-registration: the first registrant of an email can enter a tenant that later creates that email', async () => {
    const victim = `f5-1-${stamp()}@example.com`;

    // 1-2. the "attacker" registers the victim's email first, with a password only they know
    const attacker = await c.registerTenant(`F5-1 attacker co ${stamp()}`, victim); // password REGISTER_DEFAULT_PW
    const attackerMe = await c.inject({ method: 'GET', url: '/api/v1/auth/me', headers: c.readHeaders(attacker) });
    expect(attackerMe.statusCode, 'the registrant got an immediate session for its own tenant').toBe(200);
    const before = await identityState(victim);
    expect(before.identityCount).toBe(1);
    expect(before.identityStatus).toBe('active');
    expect(before.memberships).toHaveLength(1);

    // 3-4. an independent tenant admin creates "the real person" with the same email and a limited role
    const admin = await c.registerTenant(`F5-1 tenant T ${stamp()}`, `f5-1-admin-${stamp()}@example.com`);
    const tenantT = admin.user.tenantId;
    expect(tenantT).not.toBe(attacker.user.tenantId);
    const roleId = await c.createRole(admin, `F5-1 solo products.view ${stamp()}`, ['products.view']);
    const created = await createUser(admin, victim, PW_ADMIN, roleId);
    expect(created.statusCode, created.body.slice(0, 200)).toBe(201);

    // can the admin tell the identity already existed? compare with a brand-new email
    const fresh = await createUser(admin, `f5-1-fresh-${stamp()}@example.com`, PW_ADMIN, roleId);
    expect(fresh.statusCode).toBe(201);
    const sameShape = JSON.stringify(Object.keys(json(created)).sort()) === JSON.stringify(Object.keys(json(fresh)).sort());

    // 5. membership for the previously registered identity
    const after = await identityState(victim);
    expect(after.identityCount, 'still ONE identity').toBe(1);
    expect(after.credentialDigest, 'the registrant’s credential was not replaced').toBe(before.credentialDigest);
    expect(after.memberships.map((m) => m.tenantId).sort()).toEqual([attacker.user.tenantId, tenantT].sort());
    expect(after.memberships.every((m) => m.status === 'active')).toBe(true);

    // 6. login with the registrant's own password; the password the admin typed does not work
    const ownLogin = await login(victim, REGISTER_DEFAULT_PW);
    expect(ownLogin.statusCode).toBe(200);
    const selection = json<Selection>(ownLogin);
    const adminPasswordLogin = await login(victim, PW_ADMIN);

    // 7. T is offered in the selection
    expect(selection.status).toBe('tenant_selection_required');
    expect(selection.availableTenants?.map((t) => t.tenantId)).toContain(tenantT);

    // 8. select T
    const selectionCookie = c.cookieValue(ownLogin, 'tenant_selection');
    expect(selectionCookie).toBeTruthy();
    const selected = await selectTenant(selectionCookie!, tenantT);
    expect(selected.statusCode, selected.body.slice(0, 200)).toBe(200);
    const accessToken = c.cookieValue(selected, 'access_token');
    expect(accessToken).toBeTruthy();

    // 9. effective authorization in T: positive control (granted permission) and negative control (not granted)
    const me = await c.inject({ method: 'GET', url: '/api/v1/auth/me', headers: asToken(accessToken!) });
    const meBody = json<{ tenantId: string; permissions: string[] }>(me);
    const products = await c.inject({ method: 'GET', url: '/api/v1/products', headers: asToken(accessToken!) });
    const users = await c.inject({ method: 'GET', url: '/api/v1/users', headers: asToken(accessToken!) });

    report['F5-1'] = {
      membershipCreatedForExistingIdentity: after.memberships.length === 2,
      adminResponseShapeSameAsNewEmail: sameShape,
      adminChosenPasswordLogin: adminPasswordLogin.statusCode,
      registrantLoginStatus: ownLogin.statusCode,
      tenantTOfferedInSelection: true,
      selectTenantStatus: selected.statusCode,
      meTenantIsT: meBody.tenantId === tenantT,
      effectivePermissions: meBody.permissions,
      productsViewStatus: products.statusCode,
      usersReadStatus: users.statusCode,
    };
    expect(meBody.tenantId).toBe(tenantT);
    expect(meBody.permissions).toContain('products.view');
    expect(products.statusCode, 'granted permission works (positive control)').toBe(200);
    expect(users.statusCode, 'a permission the role does not hold is refused (negative control)').toBe(403);
    expect(adminPasswordLogin.statusCode, 'the password the admin typed is not a credential').toBe(401);
    expect(sameShape, 'the admin sees the same response whether or not the identity existed').toBe(true);
  });

  // ---- F5-2 ---------------------------------------------------------------------------------------------------------------------------
  it('F5-2 different passwords: P1 stays the credential, P2 does not replace it, the membership and selection work', async () => {
    const email = `f5-2-${stamp()}@example.com`;
    const adminA = await c.registerTenant(`F5-2 tenant A ${stamp()}`, `f5-2-adminA-${stamp()}@example.com`);
    const adminB = await c.registerTenant(`F5-2 tenant B ${stamp()}`, `f5-2-adminB-${stamp()}@example.com`);

    const inA = await createUser(adminA, email, PW_FIRST);
    expect(inA.statusCode, inA.body.slice(0, 200)).toBe(201);
    const afterA = await identityState(email);
    expect(afterA.identityCount).toBe(1);
    expect(afterA.memberships).toHaveLength(1);

    const inB = await createUser(adminB, email, PW_SECOND);
    expect(inB.statusCode, inB.body.slice(0, 200)).toBe(201);
    const afterB = await identityState(email);

    const withP1 = await login(email, PW_FIRST);
    const withP2 = await login(email, PW_SECOND);
    const selection = json<Selection>(withP1);

    // the legacy per-tenant hash holds P2 (users.password_hash), the global credential does not
    const userB = json<{ id: string }>(inB).id;
    const legacyB = await userPasswordDigest(userB);

    report['F5-2'] = {
      identityCountAfterB: afterB.identityCount,
      globalCredentialUnchanged: afterB.credentialDigest === afterA.credentialDigest,
      loginWithP1: withP1.statusCode,
      loginWithP2: withP2.statusCode,
      membershipsAfterB: afterB.memberships.length,
      membershipBActive: afterB.memberships.some((m) => m.tenantId === adminB.user.tenantId && m.status === 'active'),
      legacyUserHashDiffersFromGlobalCredential: legacyB !== afterB.credentialDigest,
      selectionOffersB: selection.availableTenants?.map((t) => t.tenantId).includes(adminB.user.tenantId) ?? false,
    };
    expect(afterB.identityCount, 'no second identity').toBe(1);
    expect(afterB.credentialDigest, 'P2 did not replace the global credential').toBe(afterA.credentialDigest);
    expect(withP1.statusCode, 'P1 still authenticates').toBe(200);
    expect(withP2.statusCode, 'P2 does not authenticate').toBe(401);
    expect(afterB.memberships).toHaveLength(2);
    expect(legacyB, 'P2 was stored only in the tenant-scoped legacy column').not.toBe(afterB.credentialDigest);

    // selection of B works with the credential P1
    expect(selection.status).toBe('tenant_selection_required');
    const selectedB = await selectTenant(c.cookieValue(withP1, 'tenant_selection')!, adminB.user.tenantId);
    expect(selectedB.statusCode, selectedB.body.slice(0, 200)).toBe(200);
    expect(json<{ user: { tenantId: string } }>(selectedB).user.tenantId).toBe(adminB.user.tenantId);
  });

  // ---- F5-3 ---------------------------------------------------------------------------------------------------------------------------
  it('F5-3 no consent: the holder sees tenant B as an ACTIVE membership with no acceptance step', async () => {
    const email = `f5-3-${stamp()}@example.com`;
    const adminA = await c.registerTenant(`F5-3 tenant A ${stamp()}`, `f5-3-adminA-${stamp()}@example.com`);
    const adminB = await c.registerTenant(`F5-3 tenant B ${stamp()}`, `f5-3-adminB-${stamp()}@example.com`);

    expect((await createUser(adminA, email, PW_FIRST)).statusCode).toBe(201);
    // CONTROL: with a single membership the holder logs straight into A
    const before = await login(email, PW_FIRST);
    expect(before.statusCode).toBe(200);
    expect(json<{ status: string }>(before).status).toBe('authenticated');

    // tenant B adds the same email — the holder does nothing
    expect((await createUser(adminB, email, PW_SECOND)).statusCode).toBe(201);

    const after = await identityState(email);
    const holderLogin = await login(email, PW_FIRST);
    const selection = json<Selection>(holderLogin);
    const offeredB = selection.availableTenants?.find((t) => t.tenantId === adminB.user.tenantId);

    report['F5-3'] = {
      holderActionsPerformed: 'none (login with the original password only)',
      invitationRowsForIdentity: after.invitationCount,
      membershipBStatus: after.memberships.find((m) => m.tenantId === adminB.user.tenantId)?.status,
      loginStatusBefore: 'authenticated (single membership)',
      loginStatusAfter: selection.status,
      tenantBOfferedWithName: offeredB?.name,
    };
    expect(after.invitationCount, 'no invitation / acceptance record exists').toBe(0);
    expect(after.memberships.find((m) => m.tenantId === adminB.user.tenantId)?.status).toBe('active');
    expect(selection.status).toBe('tenant_selection_required');
    expect(offeredB, 'B is offered to the holder without any acceptance').toBeDefined();
  });

  // ---- F5-4 ---------------------------------------------------------------------------------------------------------------------------
  it('F5-4 retired route: POST /auth/register answers the generic 404 of a route that does not exist', async () => {
    // An empty body on purpose: nothing here depends on the DTO, the password rules, the rate limiter, the database or tenant
    // provisioning, and even while the route still exists (until RP-1.P1) this request cannot create a company, user or membership.
    const response = await c.inject({ method: 'POST', url: '/api/v1/auth/register', payload: {} });
    const body = json<{ statusCode?: number; code?: string }>(response);

    report['F5-4'] = {
      registerStatus: response.statusCode,
      errorCode: body.code,
      sessionCookieIssued: Boolean(c.cookieValue(response, 'access_token')),
    };
    expect(response.statusCode, `the retired route must be a 404, got: ${response.body.slice(0, 200)}`).toBe(404);
    expect(body.statusCode).toBe(404);
    expect(body.code, 'the standard envelope code of a missing route').toBe('NOT_FOUND');
    expect(c.cookieValue(response, 'access_token'), 'no session is issued').toBeUndefined();
  });
});
