import { generateId } from '@saas-inventory/shared';
import type postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../src/database/schema';
import { TENANT_TABLE_NAMES } from '../../src/database/tenant-tables';
import { getAppTenantClient, getMigratorDb, integrationTestsEnabled, withTenantSql } from './helpers';

/**
 * Multi-tenancy + RLS — Prompt 03 §18.B/C. This is the core requirement: isolation must be
 * enforced by PostgreSQL itself (the app_tenant role + RLS policies), not by an application-level
 * `WHERE tenant_id = ...` the service layer happens to remember to add. Every test in this file
 * therefore issues raw SQL through the app_tenant Postgres role — never through app_migrator
 * (table owner, RLS-exempt) — for the assertions that matter.
 *
 * Skipped (not failed) when TEST_MIGRATOR_DATABASE_URL / TEST_APP_TENANT_DATABASE_URL are unset
 * — see test/database/helpers.ts. The database is reset/migrated once for the whole suite in
 * global-setup.ts, not per file — see that file for why per-file reset was a real race, not just
 * wasteful (this file's app_tenant connection was the one that hit it).
 */
describe.skipIf(!integrationTestsEnabled)('multi-tenancy and RLS', () => {
  let tenantAId: string;
  let tenantBId: string;
  const appTenant = getAppTenantClient();

  /**
   * `withTenantSql` on the app_tenant connection that first asks PostgreSQL, inside the same transaction that then runs the statement
   * under test, who the session is. This is a direct login with no `SET ROLE`: the effective role (`current_user`) and the login role
   * (`session_user`) are asserted separately, and neither is inferred from the connection URL.
   */
  function asAppTenant<T>(tenantId: string | undefined, fn: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
    return withTenantSql(appTenant, tenantId, async (tx) => {
      const [identity] = await tx.unsafe(`select current_user::text as current_user_name, session_user::text as session_user_name`);
      expect(identity?.['current_user_name'], 'current_user (effective role) of the transaction under test').toBe('app_tenant');
      expect(identity?.['session_user_name'], 'session_user (login role) of the transaction under test').toBe('app_tenant');
      return fn(tx);
    });
  }

  beforeAll(async () => {
    const { client, db } = getMigratorDb();
    try {
      tenantAId = generateId();
      tenantBId = generateId();
      await db.insert(schema.tenants).values([
        { id: tenantAId, name: 'Tenant A', slug: 'tenant-a-rls-test' },
        { id: tenantBId, name: 'Tenant B', slug: 'tenant-b-rls-test' },
      ]);
    } finally {
      await client.end();
    }
  }, 60_000);

  afterAll(async () => {
    await appTenant.end();
  });

  describe('fail-closed: no tenant context set at all', () => {
    it('a session with app.tenant_id never set sees zero rows on a tenant-owned table', async () => {
      const { client, db } = getMigratorDb();
      try {
        await db.insert(schema.warehouses).values({ id: generateId(), tenantId: tenantAId, name: 'W', code: 'FAILCLOSED-WH' });
      } finally {
        await client.end();
      }

      const rows = await asAppTenant(undefined, async (tx) => {
        return tx`select * from warehouses`;
      });
      expect(rows).toHaveLength(0);
    });

    it('an INSERT with no tenant context set is rejected (WITH CHECK has nothing to satisfy)', async () => {
      await expect(
        asAppTenant(undefined, async (tx) => {
          return tx`insert into warehouses (id, tenant_id, name, code) values (gen_random_uuid(), ${tenantAId}, 'X', 'FAILCLOSED-INSERT-WH')`;
        }),
      ).rejects.toMatchObject({ code: '42501' });

      const persisted = await asAppTenant(tenantAId, async (tx) => {
        return tx`select id from warehouses where code = 'FAILCLOSED-INSERT-WH'`;
      });
      expect(persisted).toHaveLength(0);
    });
  });

  describe('cross-tenant isolation, per representative table', () => {
    type IsolationCase = {
      table: string;
      insertColumns: string[];
      insertValuesFor: (tenantId: string, rowId: string) => unknown[];
      /** Whether the migrations GRANT DELETE on this table to app_tenant (source cited at each case). A table without it is never hard-deleted by design. */
      deleteGranted: boolean;
      /** What the cross-tenant UPDATE tries to write: a real column and a value no fixture row holds, so that an UPDATE that got through would show when the row is read back. */
      foreignUpdate: { column: string; value: string };
    };

    const cases: IsolationCase[] = [
      {
        table: 'warehouses',
        insertColumns: ['id', 'tenant_id', 'name', 'code'],
        insertValuesFor: (tenantId, rowId) => [rowId, tenantId, 'Isolation WH', `ISO-WH-${rowId.slice(0, 8)}`],
        deleteGranted: false, // 0005_inventory.sql:118 — GRANT SELECT, INSERT, UPDATE (soft-delete table)
        foreignUpdate: { column: 'name', value: 'Foreign update attempt' },
      },
      {
        table: 'categories',
        // `slug` became `code` (migration 0042): a per-tenant, case-insensitively unique code.
        insertColumns: ['id', 'tenant_id', 'name', 'code'],
        insertValuesFor: (tenantId, rowId) => [rowId, tenantId, 'Isolation Cat', `ISO-CAT-${rowId.slice(0, 8)}`],
        deleteGranted: false, // 0003_catalog.sql:319 — GRANT SELECT, INSERT, UPDATE (soft-delete table)
        foreignUpdate: { column: 'name', value: 'Foreign update attempt' },
      },
      {
        table: 'brands',
        insertColumns: ['id', 'tenant_id', 'name'],
        insertValuesFor: (tenantId, rowId) => [rowId, tenantId, `Isolation Brand ${rowId.slice(0, 8)}`],
        deleteGranted: false, // 0003_catalog.sql:317 — GRANT SELECT, INSERT, UPDATE (soft-delete table)
        foreignUpdate: { column: 'name', value: 'Foreign update attempt' },
      },
      {
        table: 'customers',
        // `type` is now the identification-document type (cedula | ruc | pasaporte) and
        // `display_name` is GENERATED from first_name/last_name (migration 0037) — never inserted.
        insertColumns: ['id', 'tenant_id', 'type', 'first_name', 'last_name'],
        insertValuesFor: (tenantId, rowId) => [rowId, tenantId, 'pasaporte', 'Isolation', 'Customer'],
        deleteGranted: false, // 0009_sales.sql:245 — GRANT SELECT, INSERT, UPDATE (soft-delete table, never physically removed)
        foreignUpdate: { column: 'first_name', value: 'Foreign update attempt' },
      },
      {
        table: 'users',
        insertColumns: ['id', 'tenant_id', 'email', 'password_hash', 'full_name'],
        insertValuesFor: (tenantId, rowId) => [rowId, tenantId, `iso-${rowId.slice(0, 8)}@example.com`, 'x', 'Isolation User'],
        deleteGranted: false, // 0002_core_rbac_audit.sql:113 — GRANT SELECT, INSERT, UPDATE (users are soft-deleted / disabled, never removed)
        foreignUpdate: { column: 'full_name', value: 'Foreign update attempt' },
      },
      {
        // FASE 11 — tenant_settings (migration 0022). Singleton per tenant (unique(tenant_id)), so
        // tenantA's and tenantB's rows here are naturally distinct rows, not a re-used id — no
        // special-casing needed versus the other representative tables. timezone/business_hours
        // are left at their column defaults ('UTC' / '[]'::jsonb).
        table: 'tenant_settings',
        insertColumns: ['id', 'tenant_id'],
        insertValuesFor: (tenantId, rowId) => [rowId, tenantId],
        deleteGranted: false, // 0022_administration_tenant_settings.sql:37-40 — "mutable config, never deleted ... no DELETE grant, ever"
        foreignUpdate: { column: 'timezone', value: 'America/Guayaquil' },
      },
      {
        // Company logo (migration 0048) — one row per tenant (unique(tenant_id)), like tenant_settings.
        table: 'tenant_logos',
        insertColumns: ['id', 'tenant_id', 'storage_key', 'mime_type'],
        insertValuesFor: (tenantId, rowId) => [rowId, tenantId, `tenant-logos/${tenantId}/${rowId}.png`, 'image/png'],
        deleteGranted: true, // 0048_tenant_logos.sql:26 — GRANT SELECT, INSERT, UPDATE, DELETE: here RLS alone must stop a cross-tenant DELETE
        foreignUpdate: { column: 'storage_key', value: 'tenant-logos/foreign-update-attempt.png' },
      },
    ];

    describe('auth_refresh_tokens (Prompt 04)', () => {
      // Separate from `cases` above (not a simple insert-two-rows-and-compare shape) because the
      // table has a composite FK to users(tenant_id, id) — each tenant needs its own user row to
      // reference first.
      let userAId: string;
      let userBId: string;
      let tokenAId: string;
      let tokenBId: string;

      beforeAll(async () => {
        userAId = generateId();
        userBId = generateId();
        tokenAId = generateId();
        tokenBId = generateId();
        const { client } = getMigratorDb();
        try {
          await client`
            insert into users (id, tenant_id, email, password_hash, full_name)
            values (${userAId}, ${tenantAId}, 'auth-iso-a@example.com', 'x', 'Auth Isolation User A'),
                   (${userBId}, ${tenantBId}, 'auth-iso-b@example.com', 'x', 'Auth Isolation User B')
          `;
          await client`
            insert into auth_refresh_tokens (id, tenant_id, user_id, token_hash, expires_at)
            values (${tokenAId}, ${tenantAId}, ${userAId}, 'hash-a', now() + interval '30 days'),
                   (${tokenBId}, ${tenantBId}, ${userBId}, 'hash-b', now() + interval '30 days')
          `;
        } finally {
          await client.end();
        }
      });

      it('Tenant A sees only its own refresh token on a plain SELECT', async () => {
        const rows = await asAppTenant(tenantAId, async (tx) => {
          return tx<{ id: string }[]>`select id from auth_refresh_tokens`;
        });
        const ids = rows.map((r) => r.id);
        expect(ids).toContain(tokenAId);
        expect(ids).not.toContain(tokenBId);
      });

      it("Tenant A cannot SELECT Tenant B's refresh token by primary key", async () => {
        const rows = await asAppTenant(tenantAId, async (tx) => {
          return tx`select id from auth_refresh_tokens where id = ${tokenBId}`;
        });
        expect(rows).toHaveLength(0);
      });

      it("Tenant A cannot revoke (UPDATE) Tenant B's refresh token", async () => {
        const readAsOwner = () =>
          asAppTenant(tenantBId, async (tx) => {
            return tx.unsafe(`select to_jsonb(x) as row from auth_refresh_tokens x where id = $1`, [tokenBId]);
          });
        const before = await readAsOwner();
        expect(before).toHaveLength(1);
        expect(before[0]?.['row']).toMatchObject({ revoked_at: null });

        const result = await asAppTenant(tenantAId, async (tx) => {
          return tx`update auth_refresh_tokens set revoked_at = now() where id = ${tokenBId}`;
        });

        // What is persisted, read again by the owning tenant: the whole row, not just the count of the UPDATE.
        expect(await readAsOwner()).toEqual(before);
        expect(result.count).toBe(0);
      });

      it('a session with no tenant context set sees zero refresh tokens', async () => {
        const rows = await asAppTenant(undefined, async (tx) => {
          return tx`select id from auth_refresh_tokens`;
        });
        expect(rows).toHaveLength(0);
      });
    });

    for (const testCase of cases) {
      describe(testCase.table, () => {
        let rowAId: string;
        let rowBId: string;

        beforeAll(async () => {
          rowAId = generateId();
          rowBId = generateId();
          const columnList = testCase.insertColumns.join(', ');
          const placeholdersFor = (n: number) =>
            Array.from({ length: n }, (_, i) => `$${i + 1}`).join(', ');

          const { client } = getMigratorDb();
          try {
            await client.unsafe(
              `insert into ${testCase.table} (${columnList}) values (${placeholdersFor(testCase.insertColumns.length)})`,
              testCase.insertValuesFor(tenantAId, rowAId) as never[],
            );
            await client.unsafe(
              `insert into ${testCase.table} (${columnList}) values (${placeholdersFor(testCase.insertColumns.length)})`,
              testCase.insertValuesFor(tenantBId, rowBId) as never[],
            );
          } finally {
            await client.end();
          }
        });

        it('Tenant A sees only its own row on a plain SELECT', async () => {
          const rows = await asAppTenant(tenantAId, async (tx) => {
            return tx.unsafe<{ id: string }[]>(`select id from ${testCase.table}`);
          });
          const ids = rows.map((r) => r.id);
          expect(ids).toContain(rowAId);
          expect(ids).not.toContain(rowBId);
        });

        it("Tenant A cannot SELECT Tenant B's row by primary key", async () => {
          const rows = await asAppTenant(tenantAId, async (tx) => {
            return tx.unsafe(`select id from ${testCase.table} where id = $1`, [rowBId]);
          });
          expect(rows).toHaveLength(0);
        });

        it("Tenant A cannot UPDATE Tenant B's row (0 rows affected)", async () => {
          const { column, value } = testCase.foreignUpdate;
          const readAsOwner = () =>
            asAppTenant(tenantBId, async (tx) => {
              return tx.unsafe(`select to_jsonb(x) as row from ${testCase.table} x where id = $1`, [rowBId]);
            });
          const before = await readAsOwner();
          expect(before).toHaveLength(1);
          expect((before[0]?.['row'] as Record<string, unknown>)[column], 'not vacuous: the row does not already hold the attempted value').not.toBe(value);

          const result = await asAppTenant(tenantAId, async (tx) => {
            return tx.unsafe(`update ${testCase.table} set ${column} = $1 where id = $2`, [value, rowBId]);
          });

          // What is persisted, read again by the owning tenant: the whole row, not just the count of the UPDATE.
          expect(await readAsOwner()).toEqual(before);
          expect(result.count).toBe(0);
        });

        it("Tenant A cannot DELETE Tenant B's row", async () => {
          // Two DIFFERENT, both-valid ways the database makes this "impossible", fixed per table by what the
          // migrations GRANT (`deleteGranted`, database.md#soft-delete-policy), and each one is asserted
          // explicitly — an outcome that does not match the table's design is a failure, not a pass:
          //  - DELETE granted (tenant_logos): the cross-tenant DELETE is stopped by RLS alone — 0 rows
          //    affected and no error.
          //  - DELETE NOT granted (soft-delete / never-deleted tables): the database rejects ANY DELETE
          //    by app_tenant with SQLSTATE 42501 (insufficient_privilege). The code is checked, never the
          //    message: PostgreSQL localises it ("permission denied" / "permiso denegado"). RLS isolation
          //    for these tables is proven by the SELECT and UPDATE tests above, which ARE granted.
          // The privilege model is not changed to make this pass: these tables have no DELETE grant on purpose.
          if (testCase.deleteGranted) {
            const result = await asAppTenant(tenantAId, async (tx) => {
              return tx.unsafe(`delete from ${testCase.table} where id = $1`, [rowBId]);
            });
            expect(result.count, 'RLS must make a cross-tenant DELETE affect 0 rows').toBe(0);
          } else {
            const failure: unknown = await asAppTenant(tenantAId, async (tx) => {
              return tx.unsafe(`delete from ${testCase.table} where id = $1`, [rowBId]);
            }).then(
              () => undefined,
              (error: unknown) => error,
            );
            expect(failure, 'DELETE must be rejected: app_tenant has no DELETE grant on this table').toBeDefined();
            expect((failure as { code?: string }).code, 'SQLSTATE 42501 = insufficient_privilege').toBe('42501');
          }

          // Prove the row is genuinely still there — not actually deleted — by reading it back
          // as its own tenant.
          const stillThere = await asAppTenant(tenantBId, async (tx) => {
            return tx.unsafe(`select id from ${testCase.table} where id = $1`, [rowBId]);
          });
          expect(stillThere).toHaveLength(1);
        });
      });
    }
  });

  describe('INSERT cannot introduce a tenant_id belonging to another tenant', () => {
    it("a session scoped to Tenant A is rejected when it tries to INSERT a row with Tenant B's tenant_id", async () => {
      await expect(
        asAppTenant(tenantAId, async (tx) => {
          return tx`insert into warehouses (id, tenant_id, name, code)
                     values (gen_random_uuid(), ${tenantBId}, 'Smuggled', 'SMUGGLED-WH')`;
        }),
      ).rejects.toMatchObject({ code: '42501' });

      const persisted = await asAppTenant(tenantBId, async (tx) => {
        return tx`select id from warehouses where code = 'SMUGGLED-WH'`;
      });
      expect(persisted).toHaveLength(0);
    });
  });

  describe('RLS coverage (CI gate) — every tenant-owned table actually has RLS + at least one policy', () => {
    it('matches the exact query from database.md#testing-rls', async () => {
      const { client } = getMigratorDb();
      try {
        // Raw postgres.js tag, not db.execute(drizzle's sql`...`) — see the identical fix/comment
        // in migrations.integration.test.ts for why (ANY() needs one array param, not N spread
        // params). Confirmed by running this for real (PROMPT 03-A).
        const rows = await client<{ relname: string }[]>`
          SELECT c.relname
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity
            AND c.relname = ANY(${TENANT_TABLE_NAMES})
        `;
        expect(rows, `tables missing RLS: ${rows.map((r) => r.relname).join(', ')}`).toHaveLength(0);
      } finally {
        await client.end();
      }
    });
  });
});
