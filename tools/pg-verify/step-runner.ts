/**
 * Runs ONE child step of the verifier WITHOUT blocking the event loop.
 *
 * WHY IT MUST BE ASYNCHRONOUS. In embedded mode the PostgreSQL server is a child of the verifier and `embedded-postgres` reads its log from a PIPE, through a `data` handler of this
 * process. A synchronous child call (`spawnSync`) freezes the event loop for the whole step, so nothing drains that pipe; the diagnosis of the real run of 2026-11-30 points to the
 * server's processes then blocking while writing their log (an inference, very strongly supported; what is demonstrated is that nothing was read during the steps). While this
 * function waits, the loop is free and the pipe keeps being read.
 *
 * THE STEP'S OWN OUTPUT is never captured here: `stdio` is `inherit` (it goes straight to wherever the verifier writes) or `ignore`. `pipe` is deliberately not accepted: it would
 * create a second pipe somebody has to drain, and step output must never reach the failure record.
 *
 * It keeps what the verifier relied on with `spawnSync`: the real exit status and signal; a time limit that kills the child with `killSignal` and is reported as `ETIMEDOUT`;
 * a failure to start reported as an error CODE (never the message, which can carry the command line); a limit of 0 meaning no limit; an invalid limit refused before anything starts.
 * LIMIT, unchanged: only the direct child is killed. With `shell: true` that is the shell; what the shell started may survive it.
 */
import { spawn, type ChildProcess } from 'node:child_process';

export interface StepOptions {
  readonly cwd: string;
  /** The COMPLETE environment of the child. Required: a child spawned without one inherits the whole `process.env` (UA-10). */
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly stdio: 'inherit' | 'ignore';
  readonly shell: boolean;
  /** Milliseconds; 0 means no limit. */
  readonly timeoutMs: number;
  readonly killSignal: NodeJS.Signals;
}

export interface StepResult {
  /** The exit status, or null when the child was ended by a signal or never started. */
  readonly status: number | null;
  readonly signal: NodeJS.Signals | null;
  /** `ETIMEDOUT` when the time limit expired; otherwise the code of the error that prevented or disturbed the execution; undefined when there was none. */
  readonly errorCode: string | undefined;
}

/** The largest delay a Node timer accepts; a larger one would fire almost at once. */
const MAX_TIMER_MS = 2_147_483_647;

export async function runStep(command: string, args: readonly string[], options: StepOptions): Promise<StepResult> {
  if (typeof options.env !== 'object' || options.env === null) throw new TypeError('runStep requires an explicit environment for the child.');
  if (!Number.isInteger(options.timeoutMs) || options.timeoutMs < 0) throw new RangeError('runStep requires a time limit in milliseconds that is a whole number, 0 or more.');

  return new Promise<StepResult>((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawn(command, [...args], { cwd: options.cwd, env: { ...options.env } as NodeJS.ProcessEnv, stdio: options.stdio, shell: options.shell });
    } catch (error) {
      // some system errors are thrown instead of emitted: they are results of the step, like the emitted ones; a programming error (ERR_*) is not
      const code = (error as NodeJS.ErrnoException).code;
      if (typeof code === 'string' && !code.startsWith('ERR_')) resolve({ status: null, signal: null, errorCode: code });
      else reject(error instanceof Error ? error : new Error('the step could not be started'));
      return;
    }

    let timer: NodeJS.Timeout | undefined;
    let errorCode: string | undefined;
    let settled = false;
    const settle = (status: number | null, signal: NodeJS.Signals | null): void => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      resolve({ status, signal, errorCode });
    };

    child.on('error', (error: NodeJS.ErrnoException) => {
      errorCode ??= error.code ?? 'UNKNOWN';
      // no process was created: no `exit` will follow. A later error (for instance a kill that failed) leaves the child running, so its exit is still awaited
      if (child.pid === undefined) settle(null, null);
    });
    child.once('exit', (status, signal) => settle(status, signal));

    if (options.timeoutMs > 0) {
      timer = setTimeout(() => {
        errorCode = 'ETIMEDOUT';
        child.kill(options.killSignal);
      }, Math.min(options.timeoutMs, MAX_TIMER_MS));
    }
  });
}
