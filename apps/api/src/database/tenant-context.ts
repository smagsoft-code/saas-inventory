import { sql } from 'drizzle-orm';
import { closePostgresClient, getDb } from './client';

/**
 * The mandatory tenant-context pattern from database.md#setting-tenant-context-set-local-transactions-and-connection-pooling.
 *
 * Every database operation the API performs — including a single read — happens inside an
 * explicit transaction, specifically so there is always a transaction for SET LOCAL to be scoped
 * to. app.tenant_id is set via `set_config(..., true)` with a bound parameter (never
 * string-interpolated SQL) so it survives Drizzle's query builder unchanged, and is
 * transaction-local: it is unconditionally cleared on COMMIT/ROLLBACK, even if the physical
 * connection is reused afterward by the driver's pool — this is what makes RLS safe under
 * connection pooling. A bare session-level SET would NOT have this property and must never be
 * used here.
 */

export type TenantTransaction = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];

/**
 * Closes the client that `withTenantTransaction()` uses, so that a script can let its process exit.
 *
 * Scripts of the ESM `database` package must close it through HERE, never by importing `closePostgresClient` from `./client` themselves:
 * under Node 20 with tsx their own import of `./client` is a SECOND instance of that CommonJS module, so closing it left this module's pool
 * open and the process never exited (MIG-CI-PGVERIFY-HANG).
 */
export async function closeTenantClient(): Promise<void> {
  await closePostgresClient();
}

export async function withTenantTransaction<T>(
  tenantId: string,
  fn: (tx: TenantTransaction) => Promise<T>,
): Promise<T> {
  const db = getDb();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`);
    return fn(tx);
  });
}
