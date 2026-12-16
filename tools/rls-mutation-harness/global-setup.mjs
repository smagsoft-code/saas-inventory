// Vitest globalSetup of the RLS mutation harness: VALIDATES the destination, never resets, migrates or connects.
// The harness passes RLSMUT_PORT / RLSMUT_DB; every TEST_*_DATABASE_URL must point to exactly 127.0.0.1:RLSMUT_PORT/RLSMUT_DB.
const NAMES = [
  'TEST_MIGRATOR_DATABASE_URL',
  'TEST_APP_TENANT_DATABASE_URL',
  'TEST_APP_PLATFORM_DATABASE_URL',
  'TEST_APP_PUBLIC_RESOLVER_DATABASE_URL',
  'TEST_APP_IMPORT_WORKER_DATABASE_URL',
  'TEST_APP_EVENT_PROCESSOR_DATABASE_URL',
];

export default function setup() {
  const port = Number(process.env.RLSMUT_PORT);
  const db = process.env.RLSMUT_DB ?? '';
  if (!(port >= 55461 && port <= 55499) || port === 55470) throw new Error('rls-mutation-harness: RLSMUT_PORT outside 55461-55499 (or reserved)');
  if (!/^saas_inventory_test_rm_[a-z0-9_]+$/.test(db)) throw new Error('rls-mutation-harness: RLSMUT_DB is not a harness database');
  if ((process.env.TEST_DB_PROFILE ?? '') !== '') throw new Error('rls-mutation-harness: TEST_DB_PROFILE must be unset (baseline profile only)');
  for (const name of NAMES) {
    const url = new URL(process.env[name] ?? 'postgres://invalid');
    if (url.hostname !== '127.0.0.1' || Number(url.port) !== port || url.pathname !== `/${db}`) throw new Error(`rls-mutation-harness: ${name} does not point to 127.0.0.1:${String(port)}/${db}`);
  }
}
