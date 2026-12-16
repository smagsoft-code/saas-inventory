import { generateId } from '@saas-inventory/shared';
import * as argon2 from 'argon2';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { HTTPMethods, InjectOptions, LightMyRequestResponse } from 'fastify';
import postgres from 'postgres';
import * as schema from '../../src/database/schema';
import { getAppPlatformDatabaseUrl, getAppPublicResolverDatabaseUrl, getMigratorDb } from '../database/helpers';

/** Shared harness of the B1b lifecycle integration + concurrency suites (HTTP through the real Nest app, PostgreSQL through the real roles). */
export const PASSWORD = 'a-very-long-platform-admin-password';

export interface Session {
  adminId: string;
  email: string;
  accessToken: string;
  csrfToken: string;
  refreshToken: string;
}

export interface Harness {
  app: NestFastifyApplication;
  /** A second, independent `app_platform` pool owned by the test (the app has its own): used to hold locks and run the lifecycle core. */
  platformClient: ReturnType<typeof postgres>;
  pdb: ReturnType<typeof drizzle>;
  close(): Promise<void>;
  inject(options: { method: HTTPMethods; url: string; payload?: unknown; headers?: Record<string, string> }): Promise<LightMyRequestResponse>;
  login(email: string, password?: string): Promise<LightMyRequestResponse>;
  seedAdmin(password?: string): Promise<{ adminId: string; email: string }>;
  seedAndLogin(): Promise<Session>;
  refresh(s: Pick<Session, 'refreshToken' | 'csrfToken'>): Promise<LightMyRequestResponse>;
  readHeaders(s: Pick<Session, 'accessToken'>): Record<string, string>;
  writeHeaders(s: Pick<Session, 'accessToken' | 'csrfToken'>): Record<string, string>;
  createTenant(s: Session, companyName: string): Promise<LightMyRequestResponse>;
  startSupport(s: Session, tenantId: string, mode: 'read' | 'write'): Promise<LightMyRequestResponse>;
  sessionFromLogin(adminId: string, email: string, response: LightMyRequestResponse): Session;
}

export function cookieValue(response: LightMyRequestResponse, name: string): string | undefined {
  const raw = response.headers['set-cookie'];
  const values = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  for (const entry of values) {
    const [pair] = entry.split(';');
    const [key, value] = (pair ?? '').split('=');
    if (key === name) return value;
  }
  return undefined;
}

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id, memoryCost: 8192, timeCost: 2, parallelism: 1 });
}

export async function buildHarness(): Promise<Harness> {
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
  const app = await buildApp();
  await app.init();
  const platformClient = postgres(getAppPlatformDatabaseUrl(), { max: 10 });
  const pdb = drizzle(platformClient);

  const inject: Harness['inject'] = (options) => app.getHttpAdapter().getInstance().inject(options as InjectOptions);
  const readHeaders: Harness['readHeaders'] = (s) => ({ cookie: `platform_access_token=${s.accessToken}` });
  const writeHeaders: Harness['writeHeaders'] = (s) => ({
    cookie: `platform_access_token=${s.accessToken}; platform_csrf_token=${s.csrfToken}`,
    'x-csrf-token': s.csrfToken,
  });
  const login: Harness['login'] = (email, password = PASSWORD) => inject({ method: 'POST', url: '/api/v1/platform/auth/login', payload: { email, password } });
  const sessionFromLogin: Harness['sessionFromLogin'] = (adminId, email, response) => ({
    adminId,
    email,
    accessToken: cookieValue(response, 'platform_access_token')!,
    csrfToken: cookieValue(response, 'platform_csrf_token')!,
    refreshToken: cookieValue(response, 'platform_refresh_token')!,
  });
  const seedAdmin: Harness['seedAdmin'] = async (password = PASSWORD) => {
    const email = `lifecycle-admin-${generateId()}@example.com`;
    const adminId = generateId();
    const passwordHash = await hashPassword(password);
    const { client, db } = getMigratorDb();
    try {
      await db.insert(schema.platformAdmins).values({ id: adminId, email, passwordHash, fullName: 'Lifecycle Test Admin' });
    } finally {
      await client.end();
    }
    return { adminId, email };
  };
  return {
    app,
    platformClient,
    pdb,
    async close() {
      await platformClient.end();
      await app.close();
    },
    inject,
    login,
    seedAdmin,
    async seedAndLogin() {
      const { adminId, email } = await seedAdmin();
      const response = await login(email);
      if (response.statusCode !== 200) throw new Error(`login failed: ${response.statusCode} ${response.body}`);
      return sessionFromLogin(adminId, email, response);
    },
    refresh: (s) =>
      inject({
        method: 'POST',
        url: '/api/v1/platform/auth/refresh',
        headers: { cookie: `platform_refresh_token=${s.refreshToken}; platform_csrf_token=${s.csrfToken}`, 'x-csrf-token': s.csrfToken },
        payload: {},
      }),
    readHeaders,
    writeHeaders,
    createTenant: (s, companyName) =>
      inject({
        method: 'POST',
        url: '/api/v1/platform/tenants',
        headers: writeHeaders(s),
        payload: { companyName, adminEmail: `tenant-admin-${generateId()}@example.com`, adminFullName: 'Tenant Admin' },
      }),
    startSupport: (s, tenantId, mode) =>
      inject({ method: 'POST', url: `/api/v1/platform/tenants/${tenantId}/support-sessions`, headers: writeHeaders(s), payload: { mode, reason: 'b1b lifecycle test' } }),
    sessionFromLogin,
  };
}

/** Polls (bounded, no fixed sleep) until `predicate` is true. Used to observe a REAL lock wait in pg_stat_activity, never to simulate an expiry. */
export async function waitFor(predicate: () => Promise<boolean>, what: string, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await predicate()) return;
    if (Date.now() > deadline) throw new Error(`timed out waiting for: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

/**
 * Backends that are waiting, directly OR transitively (a second waiter on the same row queues behind the first waiter, not behind the holder), on locks
 * held by `blockerPid` — from pg_stat_activity / pg_blocking_pids on the migrator connection. This observes REAL lock waits.
 */
export async function backendsBlockedBy(blockerPid: number): Promise<Array<{ pid: number; wait_event_type: string | null; query: string }>> {
  const { client } = getMigratorDb();
  try {
    return await client<Array<{ pid: number; wait_event_type: string | null; query: string }>>`
      with recursive waiting(pid) as (
        select a.pid from pg_stat_activity a where a.datname = current_database() and ${blockerPid} = any(pg_blocking_pids(a.pid))
        union
        select a.pid from pg_stat_activity a join waiting w on w.pid = any(pg_blocking_pids(a.pid)) where a.datname = current_database()
      )
      select a.pid, a.wait_event_type, a.query from pg_stat_activity a join waiting w on w.pid = a.pid`;
  } finally {
    await client.end();
  }
}

export interface HeldTransaction {
  pid: number;
  release(): void;
  done: Promise<unknown>;
}

/**
 * Opens a REAL transaction on its own `app_platform` connection, runs `work` inside it, then keeps it open (locks held) until `release()`.
 * Resolves once `work` finished, i.e. when the locks are definitely held.
 */
export async function holdTransaction(h: Harness, work: (tx: Parameters<Parameters<Harness['pdb']['transaction']>[0]>[0]) => Promise<void>): Promise<HeldTransaction> {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let ready!: (pid: number) => void;
  const readyPromise = new Promise<number>((resolve) => (ready = resolve));
  const done = h.pdb
    .transaction(async (tx) => {
      const [row] = (await tx.execute(sql`select pg_backend_pid() as pid`)) as unknown as Array<{ pid: number }>;
      await work(tx);
      ready(row!.pid);
      await gate;
    })
    .catch((error: unknown) => {
      ready(-1);
      throw error;
    });
  const pid = await readyPromise;
  if (pid === -1) await done; // surfaces the error
  return { pid, release, done };
}
