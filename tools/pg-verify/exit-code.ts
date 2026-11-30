/**
 * How `verify-real-postgres.ts` ends (FASE 19, blocks 3 and 3.2).
 *
 * THE PROBLEM (diagnosed in block 2): importing `embedded-postgres` registers an `async-exit-hook` (v2.0.1) handler on `beforeExit` that, once the event loop is empty, runs
 * `process.nextTick(process.exit.bind(null, 0))`. An explicit `process.exit(0)` wins over `process.exitCode`, so a verifier that only SET `process.exitCode = 1` and let the
 * program drain ended with status 0 — in every mode, including the CI mode that attaches to an external server (the import is static).
 *
 * THE FIX, part 1 (block 3): `runVerifier` decides the code from the real outcome (failed checks, an exception, or an exit code somebody already set), waits until the pending
 * output of stdout/stderr has been handed to the operating system, and ends the process EXPLICITLY with that code. `beforeExit` never fires after an explicit `process.exit`.
 *
 * THE FIX, part 2 (block 3.2) — the COMPLETION SENTINEL. Part 1 only helps if the program REACHES its ending. If `main()` awaits a promise that never settles (for instance
 * `embedded-postgres`'s `stop()` after the server already died: it waits for an `exit` event that was already emitted), the event loop empties, `beforeExit` fires, the library's
 * hook runs and the process ends with status 0 without ever having decided anything. `runVerifier` therefore arms a `beforeExit` listener of its own for as long as the run lasts:
 *
 *   - If it fires while the verifier is still RUNNING, the loop is empty and nothing can ever resume `main()` (every resumption needs a timer, I/O or a child process, and none is
 *     left), so the run is certainly abandoned. It writes a message to stderr and ends the process with status 1. No arbitrary time limit is involved: a slow but alive run keeps
 *     the loop non-empty and never reaches `beforeExit`.
 *   - If it fires while the verifier is FINISHING (the code is already decided and only the output flush is pending), it ends the process with that decided code.
 *
 * Why this cannot be overtaken by the library's hook: `process.emit('beforeExit')` calls its listeners one after the other in a single synchronous pass. The library's handler only
 * SCHEDULES `process.exit(0)` (`process.nextTick`, after its own async hooks), and the sentinel calls `process.exit` SYNCHRONOUSLY inside its listener, so it takes effect before any of
 * that runs, whichever listener was registered first (verified by experiment in both orders). A deferred exit in the sentinel would depend on how many ticks the library needs, so
 * the sentinel never defers. The library's hooks run ONCE (async-exit-hook's `called` flag), on the first of `exit`, `beforeExit` or a signal. After the sentinel's `process.exit` the library's `exit`
 * handler finds its hooks already called (its `beforeExit` listener ran first) and does nothing. On the NORMAL path (`finishProcess` -> `process.exit`, no `beforeExit` before it) that is NOT the case: the
 * hooks run inside the `exit` event, synchronously, and only their synchronous part: `embedded-postgres` then acts on the `process` handle it still holds — on Windows it LAUNCHES `taskkill /pid P /f /t`
 * without waiting for it (elsewhere it sends SIGINT to that PID; read from the installed async-exit-hook 2.0.1 / embedded-postgres sources, not from a run). On the sentinel path that hook has already run
 * before the sentinel's `process.exit`. See the header of embedded-lifecycle.ts for when that handle is still set.
 *
 * The sentinel is disarmed when `runVerifier` returns (the real `finish` never returns: it ends the process). It is not a watchdog: it does nothing while the loop is alive.
 * Limits: it cannot help a run whose loop never empties (a live timer or socket that never resolves `main()`); that case is a hang, not a false success, and is bounded by the
 * time limit of whoever started the process (CI job timeout, the `timeout` of each step in `verify-real-postgres.ts`).
 *
 * Kept free of relative imports and of syntax that Node cannot strip (no enums, no parameter properties), so the process tests can also load it with plain `node` (>= 22.18)
 * and not only through `tsx`. Nothing is imported from `async-exit-hook` (no new dependency).
 */
import { writeSync } from 'node:fs';

/** The part of a Node stream this module needs: a write whose callback fires once everything written before it has been flushed. */
export interface FlushableStream {
  write(chunk: string, callback?: (error?: Error | null) => void): unknown;
  readonly destroyed?: boolean;
  readonly writable?: boolean;
}

/** An upper bound so a closed or blocked pipe can never keep a finished verifier alive. */
export const FLUSH_TIMEOUT_MS = 5000;

// secret-scan:allow regular-expression source listing the NAMES whose values are redacted; it is not a credential
const SECRET_KEY = '[A-Za-z0-9_.-]*(?:password|passwd|pwd|secret|token|api[_-]?key)';

/**
 * Hides credentials that may appear inside an error message. Only the VALUE is replaced; the name, the separator and the rest of the message stay. Covered:
 *  - `scheme://user:password@host` URLs;
 *  - `Bearer <token>` / `Basic <token>` (only when the token looks like one: it has a digit or a symbol, so the prose "Bearer authentication" survives);
 *  - `NAME=value`, `NAME: value`, `?name=value&…` and JSON `"name":"value"` where NAME ends in password, passwd, pwd, secret, token, api_key or apikey — which includes PGPASSWORD,
 *    APP_TENANT_PASSWORD, JWT_SECRET, JWT_REFRESH_SECRET, access_token, client_secret, … (the keyword must END the name and be followed by a separator, so "password authentication
 *    failed", "no password supplied", "tokenizer" and "secretary=Ana" are left untouched).
 * It is a best-effort filter for diagnostics, not a guarantee: a secret written in a form not listed here is not recognised.
 */
export function redactSecrets(text: string): string {
  return text
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]*):[^\s@/]+@/gi, '$1:***@')
    .replace(/\b(Bearer|Basic)\s+(?=[A-Za-z0-9._~+/=-]*[0-9._~+/=-])[A-Za-z0-9._~+/=-]{8,}/gi, '$1 ***')
    .replace(new RegExp(`(${SECRET_KEY})(["']?\\s*[=:]\\s*)("[^"]*"|'[^']*'|[^\\s,;&'"]+)`, 'gi'), (_match, key: string, separator: string, value: string) => {
      const quote = value.startsWith('"') ? '"' : value.startsWith("'") ? "'" : '';
      return `${key}${separator}${quote}***${quote}`;
    });
}

/**
 * A printable, secret-free description of anything that can be thrown or used to reject a promise. `embedded-postgres` rejects `start()` with `undefined` when the server exits
 * early, so a missing error object is a case, not an accident.
 */
export function describeError(error: unknown, withStack = false): string {
  if (error === undefined || error === null) return 'rejected without an error object (embedded-postgres rejects with undefined when the server exits early)';
  if (error instanceof Error) {
    const head = `${error.name}: ${error.message}`;
    const stack = withStack && error.stack !== undefined ? error.stack.split('\n').slice(1, 6).join('\n') : '';
    return redactSecrets(stack === '' ? head : `${head}\n${stack}`).slice(0, 4000);
  }
  return redactSecrets(String(error)).slice(0, 4000);
}

/** Resolves when everything written to `stream` before this call has been flushed (or when the stream cannot take more writes, or after `timeoutMs`). */
export function flushStream(stream: FlushableStream, timeoutMs: number = FLUSH_TIMEOUT_MS): Promise<void> {
  return new Promise<void>((resolve) => {
    if (stream.destroyed === true || stream.writable === false) {
      resolve();
      return;
    }
    // A REFERENCED timer: it keeps the event loop alive until the write answers or the limit passes, so a lost callback ends here and not in `beforeExit`.
    const timer = setTimeout(resolve, timeoutMs);
    try {
      stream.write('', () => {
        clearTimeout(timer);
        resolve();
      });
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

export interface FinishDeps {
  readonly streams: readonly FlushableStream[];
  readonly exit: (code: number) => void;
  readonly flushTimeoutMs: number;
}

const realFinishDeps = (): FinishDeps => ({ streams: [process.stdout, process.stderr], exit: (code) => process.exit(code), flushTimeoutMs: FLUSH_TIMEOUT_MS });

/** Flushes the output, then ends the process with `code`. The explicit exit is what keeps an exit hook from replacing the code. */
export async function finishProcess(code: number, deps: FinishDeps = realFinishDeps()): Promise<void> {
  await Promise.all(deps.streams.map((stream) => flushStream(stream, deps.flushTimeoutMs)));
  deps.exit(code);
}

/** Stops a server in a `finally` block without ever throwing: a failure is reported to `onFailure` (secret-free text) so the caller can count it and keep the primary error intact. */
export async function stopReportingFailure(stop: () => Promise<void>, onFailure: (description: string) => void): Promise<void> {
  try {
    await stop();
  } catch (error) {
    onFailure(describeError(error));
  }
}

export interface RunDeps {
  readonly logError: (line: string) => void;
  readonly finish: (code: number) => Promise<void>;
  /** The exit code somebody already set (`process.exitCode`). */
  readonly pendingExitCode: () => number | string | null | undefined;
  /** Arms the completion sentinel: `onAbandoned` must run if the event loop empties before the process was ended. Returns the function that disarms it. */
  readonly armSentinel: (onAbandoned: () => void) => () => void;
  /** Ends the process AT ONCE (synchronously) with `code` after writing `message` to stderr. Only the sentinel and a failed `finish` use it. */
  readonly abandon: (code: number, message: string) => void;
}

export const SENTINEL_RUNNING_MESSAGE =
  'Verification harness abandoned: the event loop emptied while the verifier was still running (a promise never settled, e.g. stopping a server that had already died). Exiting with status 1.';
export const sentinelFinishingMessage = (code: number): string => `Verification harness: the event loop emptied while the output was being flushed; exiting with the decided status ${String(code)}.`;

/** The real dependencies: stderr/`console.error`, `finishProcess`, `process.exitCode`, a `beforeExit` listener and a synchronous `process.exit`. */
export const defaultRunDeps = (): RunDeps => ({
  logError: (line) => console.error(line),
  finish: (code) => finishProcess(code),
  pendingExitCode: () => process.exitCode,
  armSentinel: (onAbandoned) => {
    const listener = (): void => onAbandoned();
    process.on('beforeExit', listener);
    return () => {
      process.removeListener('beforeExit', listener);
    };
  },
  abandon: (code, message) => {
    try {
      writeSync(2, `${message}\n`);
    } catch {
      // stderr may be closed; the exit code is what matters
    }
    process.exit(code);
  },
});

/**
 * Runs the verifier and ends the process with the code its real outcome calls for: 1 when `main` throws or rejects, when any check failed (`failuresOf() > 0`, or not a finite
 * number), when an exit code other than 0 was already set, or when any of those inputs cannot be read; 0 otherwise. EVERY step is inside error handling and every message goes
 * through `describeError`/`redactSecrets`, so a problem in the machinery itself can only make the code non-zero, never zero, and never reject.
 */
export async function runVerifier(main: () => Promise<void>, failuresOf: () => number, deps: RunDeps = defaultRunDeps()): Promise<void> {
  let phase: 'running' | 'finishing' = 'running';
  let code = 1; // what a run that never reaches a decision must return
  const report = (line: string): void => {
    try {
      deps.logError(line);
    } catch {
      // reporting is best effort: the code is non-zero already or is about to be decided below
    }
  };

  let disarm: () => void = () => undefined;
  try {
    disarm = deps.armSentinel(() => deps.abandon(code, phase === 'running' ? SENTINEL_RUNNING_MESSAGE : sentinelFinishingMessage(code)));
  } catch (error) {
    report(`Verification harness: could not arm the completion sentinel: ${describeError(error)}`);
  }

  let outcome = 0;
  try {
    await main();
  } catch (error) {
    report(`Verification harness crashed: ${describeError(error, true)}`);
    outcome = 1;
  }
  try {
    const failures = failuresOf();
    if (typeof failures !== 'number' || !Number.isFinite(failures)) {
      report('Verification harness: the failure count is not a finite number; treating the run as failed.');
      outcome = 1;
    } else if (failures > 0) {
      outcome = 1;
    }
  } catch (error) {
    report(`Verification harness: could not read the failure count: ${describeError(error, true)}`);
    outcome = 1;
  }
  try {
    const pending = deps.pendingExitCode();
    if (pending !== undefined && pending !== null && Number(pending) !== 0) outcome = 1;
  } catch (error) {
    report(`Verification harness: could not read the pending exit code: ${describeError(error, true)}`);
    outcome = 1;
  }

  code = outcome;
  phase = 'finishing';
  try {
    await deps.finish(code);
  } catch (error) {
    report(`Verification harness: could not finish cleanly: ${describeError(error, true)}`);
    deps.abandon(code, sentinelFinishingMessage(code));
  } finally {
    disarm();
  }
}
