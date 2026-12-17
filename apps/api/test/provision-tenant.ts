/**
 * RP-1 (2026-12-16) — test-only tenant provisioning, replacing the retired public `POST /auth/register`.
 *
 * Creates a company and its first Administrador with the SAME backend services the retired route used
 * (`TenantProvisioningService.provision` + `IdentityProvisioningService.provisionMembership`), then signs in through the
 * real public flow (`POST /auth/login`, plus `POST /auth/select-tenant` when the identity already belongs to other
 * companies). The returned response therefore carries the same session cookies and `{ user }` body a test used to read
 * from the register response — with status 200 instead of 201.
 *
 * Never exposed over HTTP: it reaches the services through the Nest container of the test's own app, which runs only
 * against the disposable verification database (pg-verify). Production provisioning is the platform admin's
 * `POST /platform/tenants` + invitation (ADR-0036).
 */
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { LightMyRequestResponse } from 'fastify';

export interface ProvisionTenantPayload {
  companyName: string;
  email: string;
  password: string;
  fullName: string;
}

export async function provisionTenantSession(app: NestFastifyApplication, payload: ProvisionTenantPayload): Promise<LightMyRequestResponse> {
  // Imported lazily: the test sets its integration environment before the first `src` module is loaded.
  const [{ TenantProvisioningService }, { IdentityProvisioningService }, { PasswordService }, { normalizeEmail }] = await Promise.all([
    import('../src/auth/services/tenant-provisioning.service'),
    import('../src/auth/services/identity-provisioning.service'),
    import('../src/auth/password/password.service'),
    import('../src/auth/util/normalize'),
  ]);
  const email = normalizeEmail(payload.email);
  const passwordHash = await app.get(PasswordService, { strict: false }).hash(payload.password);
  const { tenantId, userId } = await app.get(TenantProvisioningService, { strict: false }).provision({
    companyName: payload.companyName,
    adminEmail: email,
    adminPasswordHash: passwordHash,
    adminFullName: payload.fullName,
  });
  await app.get(IdentityProvisioningService, { strict: false }).provisionMembership({ tenantId, userId, email, passwordHash, fullName: payload.fullName });

  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password: payload.password } });
  if (login.statusCode !== 200) return login;
  const body = JSON.parse(login.body) as { status?: string; selectionToken?: string };
  if (body.status !== 'tenant_selection_required') return login;
  return app.inject({ method: 'POST', url: '/api/v1/auth/select-tenant', payload: { tenantId, selectionToken: body.selectionToken } });
}
