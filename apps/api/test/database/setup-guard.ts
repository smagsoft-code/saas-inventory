import { setConnectionUrlVerifier } from '../../src/database/connection-url-verifier';
import { assertTestDatabaseTargets, createConnectionUrlVerifier } from './target-guard';

/**
 * Vitest `setupFiles` entry of the integration configs: runs inside EVERY test worker, before each test file's own code and
 * before any of its `beforeAll` hooks. `global-setup.ts` validates the destination once in the main process; this repeats the
 * check where the connections are actually made, so a worker can never reach a database that the main process did not validate
 * (workers inherit the environment, and the suites copy `TEST_*` into `DATABASE_URL` / `APP_*_DATABASE_URL` directly).
 *
 * It also registers the verifier that every client of `src/database/` consults right before it connects: the URL the application
 * is about to use must be exactly the one validated here, whatever `process.env` looks like by then (target-guard.ts,
 * src/database/connection-url-verifier.ts). Pure environment check — it opens no connection.
 */
assertTestDatabaseTargets();
setConnectionUrlVerifier(createConnectionUrlVerifier());
