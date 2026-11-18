import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { HTTPMethods, InjectOptions, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appPlatformIntegrationTestsEnabled, getAppPlatformDatabaseUrl, getAppPublicResolverDatabaseUrl } from '../database/helpers';

/**
 * B1-03 — CHARACTERIZATION of the public company registration under repeated requests from ONE IP (FASE 19, F19-RBAC-001/003).
 *
 * What this file is: it records how `POST /auth/register` behaves TODAY. The expectations below describe the CURRENT behaviour, derived from the
 * current code; they are NOT a statement that the behaviour is acceptable and they are not a security guarantee. A green run of this file is evidence
 * that the abuse path exists, not that it is closed.
 *
 * What the code does (read before writing this file):
 *  - `auth.controller.ts`: `register` is `@Public() @SkipCsrf() @UseGuards(AuthThrottlerGuard)`; it creates a company, its first Administrador and a session.
 *  - `auth/guards/auth-throttler.guard.ts`: the throttle key is `${request.ip}:${body.email trimmed and lower-cased}`, so the limit is per (IP, email) pair.
 *    Consequence under test: a client that sends a DIFFERENT email in every request never meets the limit.
 *  - the limit itself comes from `getAuthConfig().rateLimit` (`AUTH_RATE_LIMIT_MAX`, default 5, per `AUTH_RATE_LIMIT_TTL_SECONDS`, default 60).
 *    This file deletes those two variables before the app is built so the CODE DEFAULT is what is characterized, and reads the effective values back.
 *
 * Two scenarios:
 *  1. 20 requests, 20 distinct (synthetic) emails, one source IP: each one is classified as accepted (201), rejected by validation (400/422) or rejected
 *     by throttling (429), and the counts are reported. Precondition guard: the number of requests must exceed the effective limit, otherwise "0 throttled"
 *     would prove nothing.
 *  2. CONTROL (non-vacuity): the SAME email from the same IP is throttled once the limit is reached, which shows the limiter is active and keyed as read.
 *     It uses payloads that fail validation on purpose, so no tenant is created; the guard runs before the validation pipe, so those requests still count.
 *
 * Source IP: `inject({ remoteAddress })` (light-my-request). The app sets no `trustProxy` (main.ts), so `request.ip` is the socket peer, which is exactly
 * this value; no header is spoofed. Addresses are from TEST-NET-3 (RFC 5737). Emails use the reserved `.example` domain and a per-run id.
 *
 * Side effects: scenario 1 creates 20 tenants (with users, roles, identities and memberships) in the test database. There is no HTTP way to remove them.
 * The file needs a DISPOSABLE PostgreSQL (see test/database/target-guard.ts); it is skipped, not failed, when the TEST_* variables are not set.
 *
 * Lifecycle: this characterizes a route whose RETIREMENT is decided (RP-1, design 2026-11-12). The owner's decision to retire the public registration and to
 * adapt the tests and helpers that use it is authorized; the IMPLEMENTATION (U4 / RP-1.P1, RP-1.P2) is still pending a specific APPLY and is NOT done: the route
 * is still public today. That decision is not an authorization to commit this file or to run it. When the route is retired (it will answer 404) scenarios 1 and 2
 * stop holding by design, so this file must be removed or replaced in the same change that retires the route (U4).
 * Profile placement: since commit 5732f7d025f6a4c55b300223abb80c12b2c02dfb this suite is listed in `F19_ONLY_SUITES` of `vitest.integration.config.ts`, like
 * `f5-identity-membership`. It is EXCLUDED from the baseline profile (pg-verify, CI, a plain `pnpm test:integration`) and INCLUDED in the `f19` profile, where it
 * stays for as long as `POST /auth/register` exists.
 */
const DISTINCT_EMAILS = 20;
const ATTACKER_IP = '203.0.113.10';
const CONTROL_IP = '203.0.113.20';

type Outcome = 'accepted' | 'rejectedByValidation' | 'rejectedByThrottle' | 'other';

function classify(statusCode: number): Outcome {
  if (statusCode === 201) {
    return 'accepted';
  }
  if (statusCode === 400 || statusCode === 422) {
    return 'rejectedByValidation';
  }
  if (statusCode === 429) {
    return 'rejectedByThrottle';
  }
  return 'other';
}

describe.skipIf(!appPlatformIntegrationTestsEnabled)('register abuse from one IP — characterization of the current behaviour (integration)', () => {
  let app: NestFastifyApplication;
  let effectiveLimit: { max: number; ttlSeconds: number };
  /** unique per run, so that a database that is not reset between runs never meets an email that already has an identity */
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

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
    // Unlike the other auth suites, the rate limit is NOT raised here: the code default is what is being characterized.
    delete process.env['AUTH_RATE_LIMIT_MAX'];
    delete process.env['AUTH_RATE_LIMIT_TTL_SECONDS'];

    const { resetAuthConfigCache, getAuthConfig } = await import('../../src/common/config/auth-config');
    resetAuthConfigCache();
    effectiveLimit = getAuthConfig().rateLimit;

    const { buildApp } = await import('../../src/main');
    app = await buildApp();
    await app.init();
  }, 60_000);

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  function inject(options: { method: HTTPMethods; url: string; payload?: unknown; remoteAddress: string }): Promise<LightMyRequestResponse> {
    return app.getHttpAdapter().getInstance().inject(options as InjectOptions);
  }

  function register(payload: Record<string, unknown>, remoteAddress: string): Promise<LightMyRequestResponse> {
    return inject({ method: 'POST', url: '/api/v1/auth/register', payload, remoteAddress });
  }

  it(`${String(DISTINCT_EMAILS)} requests with ${String(DISTINCT_EMAILS)} distinct emails from one IP: how many are accepted, rejected by validation and rejected by throttling`, async () => {
    // Without this, "nothing was throttled" would be trivially true: the requests must outnumber what a per-IP limit of this size would allow.
    expect(effectiveLimit.max, 'the effective limit (code default) must be lower than the number of requests for the result to mean anything').toBeLessThan(DISTINCT_EMAILS);

    const responses: { index: number; statusCode: number; outcome: Outcome; tenantId?: string; tenantSlug?: string }[] = [];
    for (let index = 1; index <= DISTINCT_EMAILS; index += 1) {
      const response = await register(
        {
          companyName: `Register Abuse ${runId} ${String(index)}`,
          email: `abuse-${runId}-${String(index)}@register-abuse-characterization.example`,
          password: 'a-very-long-password',
          fullName: 'Characterization Admin',
        },
        ATTACKER_IP,
      );
      const outcome = classify(response.statusCode);
      const entry: (typeof responses)[number] = { index, statusCode: response.statusCode, outcome };
      if (outcome === 'accepted') {
        const body = JSON.parse(response.body) as { user: { tenantId: string; tenantSlug: string } };
        entry.tenantId = body.user.tenantId;
        entry.tenantSlug = body.user.tenantSlug;
      }
      responses.push(entry);
    }

    const count = (outcome: Outcome): number => responses.filter((r) => r.outcome === outcome).length;
    const summary = {
      requests: responses.length,
      sourceIp: ATTACKER_IP,
      effectiveLimit,
      accepted: count('accepted'),
      rejectedByValidation: count('rejectedByValidation'),
      rejectedByThrottle: count('rejectedByThrottle'),
      other: responses.filter((r) => r.outcome === 'other').map((r) => ({ index: r.index, statusCode: r.statusCode })),
      distinctTenantsCreated: new Set(responses.map((r) => r.tenantId).filter((id): id is string => id !== undefined)).size,
      statusCodesInOrder: responses.map((r) => r.statusCode),
    };
    console.info(`[register-abuse] ${JSON.stringify(summary)}`);

    // CURRENT behaviour, as the code implies (key = ip:email, one distinct email per request): none of the requests meets the limiter,
    // every one is accepted and every one creates its own company.
    expect(summary.other, 'no status other than 201 / 400 / 422 / 429').toEqual([]);
    expect(summary.rejectedByThrottle).toBe(0);
    expect(summary.rejectedByValidation).toBe(0);
    expect(summary.accepted).toBe(DISTINCT_EMAILS);
    expect(summary.distinctTenantsCreated).toBe(DISTINCT_EMAILS);
    expect(new Set(responses.map((r) => r.tenantSlug)).size, 'each company got its own slug').toBe(DISTINCT_EMAILS);
  }, 180_000);

  it('control: the SAME email from the same IP IS throttled once the limit is reached (the limiter is active, and keyed by IP + email)', async () => {
    const email = `control-${runId}@register-abuse-characterization.example`;
    // Validation fails on purpose (companyName shorter than 2): no company is created, but the throttle guard runs BEFORE the validation pipe,
    // so every one of these requests still counts against the (IP, email) bucket.
    const invalidPayload = { companyName: 'x', email, password: 'a-very-long-password', fullName: 'Characterization Admin' };
    const attempts = effectiveLimit.max + 3;

    const statusCodes: number[] = [];
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      statusCodes.push((await register(invalidPayload, CONTROL_IP)).statusCode);
    }
    const firstThrottled = statusCodes.findIndex((code) => code === 429) + 1; // 1-based; 0 when none
    console.info(`[register-abuse] control ${JSON.stringify({ sourceIp: CONTROL_IP, effectiveLimit, statusCodesInOrder: statusCodes, firstThrottledAttempt: firstThrottled })}`);

    expect(firstThrottled, 'the limiter must throttle this (IP, email) pair at some point').toBeGreaterThan(0);
    // not before the limit is used up, and by the next attempt once it is (limit N allows N requests per window)
    expect(firstThrottled).toBeGreaterThan(effectiveLimit.max);
    expect(firstThrottled).toBeLessThanOrEqual(effectiveLimit.max + 1);
    // everything before the first throttled attempt was a plain validation rejection, never a created company
    expect(statusCodes.slice(0, firstThrottled - 1).every((code) => code === 400 || code === 422)).toBe(true);
    // once throttled, it stays throttled within the window
    expect(statusCodes.slice(firstThrottled - 1).every((code) => code === 429)).toBe(true);
  }, 60_000);
});
