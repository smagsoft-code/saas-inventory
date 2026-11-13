/**
 * Optional last check on the URL a database client is about to connect with (GAP-F19 / PG-VERIFY-FULL-RUN).
 *
 * Every Postgres client of the application (`client.ts`, `platform-client.ts`, `public-resolver-client.ts`, `import-worker-client.ts`,
 * `event-processor-client.ts`) reads its URL from the environment the first time it is used and passes it through
 * `verifyConnectionUrl()` immediately before `postgres(...)`. By default NOTHING is registered and the call returns the URL unchanged,
 * so production, development and the unit tests behave exactly as before. The integration suites register a verifier
 * (`test/database/setup-guard.ts`) that compares the URL with the one the test destination guard already validated and refuses any
 * difference — so a `process.env` that changes after the guard ran can never steer a connection the application opens.
 *
 * The registration lives on `globalThis` under a `Symbol.for` key so it survives a module-registry reset; the verifier may throw,
 * and its error must name the variable only, never the URL.
 */
export type ConnectionUrlVerifier = (variableName: string, url: string) => void;

const VERIFIER_KEY = Symbol.for('saas-inventory.database.connectionUrlVerifier');

type Registry = { [VERIFIER_KEY]?: ConnectionUrlVerifier | undefined };

/** Registers (or, with `undefined`, removes) the verifier. Test infrastructure only. */
export function setConnectionUrlVerifier(verifier: ConnectionUrlVerifier | undefined): void {
  (globalThis as Registry)[VERIFIER_KEY] = verifier;
}

/** Returns `url` unchanged, after the registered verifier (if any) has accepted it. Throws whatever the verifier throws. */
export function verifyConnectionUrl(variableName: string, url: string): string {
  const verifier = (globalThis as Registry)[VERIFIER_KEY];
  if (typeof verifier === 'function') verifier(variableName, url);
  return url;
}
