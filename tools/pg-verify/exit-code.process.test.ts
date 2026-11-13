import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { SYSTEM_BASELINE } from './child-env';

/**
 * Real child processes (no PostgreSQL, no database, no server, nothing written to disk): `exit-code.fixture.mjs` imports `embedded-postgres` — whose async-exit-hook turned
 * failures into status 0 — and ends through the helpers of exit-code.ts. The effective exit status is read by the parent, through plain Node, tsx and pnpm.
 *
 * Every child runs under a time limit; on expiry the WHOLE process tree is killed (taskkill /T on Windows, the process group elsewhere), the scenario is named in the failure,
 * and a null status is never read as success. One test also runs the REAL verify-real-postgres.ts, but only with a configuration its own guard rejects before anything is
 * started or contacted.
 */
const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, 'exit-code.fixture.mjs');
const REAL_VERIFIER = path.join(HERE, 'verify-real-postgres.ts');
const fakeSecret = `Zq9-${randomBytes(6).toString('hex')}-fake`;

/** Limits (milliseconds). Plain Node starts in well under a second; pnpm needs a few seconds on a cold Windows or CI runner. */
const DIRECT_TIMEOUT_MS = 30_000;
const PNPM_TIMEOUT_MS = 60_000;

interface Outcome {
  readonly label: string;
  readonly pid: number | undefined;
  /** The exit status; ALWAYS null when the limit expired (a killed process reports 1 on Windows and a signal elsewhere: neither may be read as the scenario's result). */
  readonly status: number | null;
  /** What the operating system reported, kept for diagnostics only. */
  readonly rawStatus: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly timedOut: boolean;
  readonly timeoutMs: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly output: string;
  readonly elapsedMs: number;
}

/** Ends `child` and everything it started. */
function killTree(child: ChildProcess): void {
  if (child.pid === undefined) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    return;
  }
  try {
    process.kill(-child.pid, 'SIGKILL'); // the child leads its own process group (detached)
  } catch {
    child.kill('SIGKILL');
  }
}

interface ExecuteOptions {
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly timeoutMs: number;
  /** `command` is a complete command line run through the shell (needed for pnpm on Windows); `args` must then be empty. */
  readonly shell?: boolean;
}

function execute(label: string, command: string, args: readonly string[], options: ExecuteOptions): Promise<Outcome> {
  return new Promise<Outcome>((resolve) => {
    const started = Date.now();
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;
    const child = spawn(command, [...args], {
      cwd: options.cwd,
      env: options.env,
      shell: options.shell === true,
      detached: process.platform !== 'win32',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => { stdout += chunk; });
    child.stderr?.on('data', (chunk: string) => { stderr += chunk; });
    const finish = (status: number | null, signal: NodeJS.Signals | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(limit);
      resolve({ label, pid: child.pid, status: timedOut ? null : status, rawStatus: status, signal, timedOut, timeoutMs: options.timeoutMs, stdout, stderr, output: `${stdout}\n${stderr}`, elapsedMs: Date.now() - started });
    };
    const limit = setTimeout(() => {
      timedOut = true;
      killTree(child);
      setTimeout(() => finish(null, 'SIGKILL'), 5000).unref(); // if 'close' never comes after the kill, report anyway
    }, options.timeoutMs);
    child.on('error', (error) => {
      stderr += `spawn error: ${error.message}\n`;
      finish(null, null);
    });
    child.on('close', (status, signal) => finish(status, signal));
  });
}

const tail = (text: string, characters = 1500): string => (text.length > characters ? `…${text.slice(-characters)}` : text);

/** A clear failure for a scenario that did not finish in time. */
function timeoutMessage(o: Outcome): string {
  return `scenario "${o.label}" did not finish within ${String(o.timeoutMs)} ms and was killed together with its child processes. Raw status reported by the system: ${String(o.rawStatus)}. Output so far:\n${tail(o.output)}`;
}
function assertFinished(o: Outcome): void {
  assert.equal(o.timedOut, false, timeoutMessage(o));
}

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
};
async function assertGone(pid: number, what: string): Promise<void> {
  for (let i = 0; i < 40 && isAlive(pid); i += 1) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(isAlive(pid), false, `${what} (pid ${String(pid)}) is still running after the timeout`);
}

/** The environment of a test child: the operating-system and toolchain essentials only, plus what the scenario adds. Never the whole environment of this process. */
function childEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const allowed = new Set(SYSTEM_BASELINE.map((name) => name.toUpperCase()));
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(process.env)) if (value !== undefined && allowed.has(name.toUpperCase())) env[name] = value;
  return { ...env, ...extra };
}

/** Plain Node can only load the TypeScript helper where type stripping exists (Node >= 22.18 / 24); elsewhere that runner is skipped, loudly. */
const NATIVE_TYPESCRIPT = Boolean((process.features as unknown as { typescript?: unknown }).typescript);

type Runner = 'node (native type stripping)' | 'node --import tsx' | 'tsx CLI through pnpm exec' | 'pnpm exec node --import tsx';

function launch(runner: Runner, mode: string): Promise<Outcome> {
  const env = childEnv({ FIXTURE_FAKE_SECRET: fakeSecret });
  const label = `${runner} / ${mode}`;
  const quoted = `"${FIXTURE}"`;
  switch (runner) {
    case 'node (native type stripping)':
      return execute(label, process.execPath, [FIXTURE, mode], { cwd: HERE, env, timeoutMs: DIRECT_TIMEOUT_MS });
    case 'node --import tsx':
      return execute(label, process.execPath, ['--import', 'tsx', FIXTURE, mode], { cwd: HERE, env, timeoutMs: DIRECT_TIMEOUT_MS });
    case 'tsx CLI through pnpm exec':
      return execute(label, `pnpm exec tsx ${quoted} ${mode}`, [], { cwd: HERE, env, shell: true, timeoutMs: PNPM_TIMEOUT_MS });
    case 'pnpm exec node --import tsx':
      return execute(label, `pnpm exec node --import tsx ${quoted} ${mode}`, [], { cwd: HERE, env, shell: true, timeoutMs: PNPM_TIMEOUT_MS });
  }
}

const ALL_RUNNERS: readonly Runner[] = ['node (native type stripping)', 'node --import tsx', 'tsx CLI through pnpm exec', 'pnpm exec node --import tsx'];
const DIRECT_RUNNERS: readonly Runner[] = ['node (native type stripping)', 'node --import tsx'];
const itRunner = (runner: Runner, name: string, body: () => Promise<void>): void => {
  it(`[${runner}] ${name}`, { skip: runner === 'node (native type stripping)' && !NATIVE_TYPESCRIPT ? 'this Node has no type stripping' : false }, body);
};

describe('the exit status of a program that imports embedded-postgres follows its real outcome', () => {
  for (const runner of ALL_RUNNERS) {
    itRunner(runner, 'no failures -> status 0', async () => {
      const r = await launch(runner, 'success');
      assertFinished(r);
      assert.equal(r.status, 0, r.output);
      assert.match(r.stdout, /all good/);
    });
    itRunner(runner, 'a failed check -> status 1, and the failure line was printed', async () => {
      const r = await launch(runner, 'failure');
      assertFinished(r);
      assert.equal(r.status, 1, r.output);
      assert.match(r.stdout, /\[FAIL\] a check failed/);
    });
    itRunner(runner, 'an exception -> status 1, and the error is reported', async () => {
      const r = await launch(runner, 'throws');
      assertFinished(r);
      assert.equal(r.status, 1, r.output);
      assert.match(r.stderr, /Verification harness crashed: Error: primary boom/);
    });
  }

  for (const runner of DIRECT_RUNNERS) {
    itRunner(runner, 'a failing pg.stop() on its own -> status 1 and the cleanup failure is reported', async () => {
      const r = await launch(runner, 'cleanup-fails');
      assertFinished(r);
      assert.equal(r.status, 1, r.output);
      assert.match(r.stdout, /\[FAIL\] stopping PostgreSQL failed — Error: cleanup boom/);
    });

    itRunner(runner, 'a primary error AND a cleanup error at once -> status 1 and BOTH are reported, the primary one not replaced', async () => {
      const r = await launch(runner, 'both');
      assertFinished(r);
      assert.equal(r.status, 1, r.output);
      assert.match(r.stdout, /stopping PostgreSQL failed — Error: cleanup boom/);
      assert.match(r.stderr, /Verification harness crashed: Error: primary boom/);
    });

    itRunner(runner, 'an exit code somebody already set is never turned into success', async () => {
      const r = await launch(runner, 'preset-exitcode');
      assertFinished(r);
      assert.equal(r.status, 1, r.output);
    });

    itRunner(runner, 'secrets in an error message (URL credentials, PGPASSWORD=…, JSON "JWT_SECRET":"…", password=…) never reach stdout or stderr', async () => {
      const r = await launch(runner, 'secret');
      assertFinished(r);
      assert.equal(r.status, 1, r.output);
      assert.ok(!r.output.includes(fakeSecret), 'the fake secret leaked');
      assert.match(r.output, /postgresql:\/\/user:\*\*\*@127\.0\.0\.1/);
      assert.match(r.output, /PGPASSWORD=\*\*\*/);
      assert.match(r.output, /"JWT_SECRET":"\*\*\*"/);
      assert.match(r.output, /stop failed password=\*\*\*/);
    });

    itRunner(runner, 'a large amount of pending output arrives complete: 3 MB written to a pipe, last line included (this shows nothing is LOST, not that the flush is indispensable)', async () => {
      const r = await launch(runner, 'logs');
      assertFinished(r);
      assert.equal(r.status, 1, r.output.slice(-300));
      const lines = r.stdout.split('\n');
      assert.equal(lines[lines.length - 2], 'LAST-LINE-MARKER', 'the last line was lost');
      assert.equal(lines.length, 40000 + 2, 'lines went missing'); // 40000 data lines + the marker + the empty piece after the final newline
      assert.equal(lines[39999]?.slice(0, 11), 'line 039999');
    });

    itRunner(runner, 'failuresOf() throwing -> status 1, reported, no unhandled rejection, no secret', async () => {
      const r = await launch(runner, 'failure-count-throws');
      assertFinished(r);
      assert.equal(r.status, 1, r.output);
      assert.match(r.stderr, /could not read the failure count: Error: counter broke password=\*\*\*/);
      assert.ok(!/unhandled|UnhandledPromiseRejection/i.test(r.output), 'an unhandled rejection reached the output');
      assert.ok(!r.output.includes(fakeSecret));
    });

    itRunner(runner, 'pendingExitCode() throwing -> status 1, reported, no secret', async () => {
      const r = await launch(runner, 'pending-exit-code-throws');
      assertFinished(r);
      assert.equal(r.status, 1, r.output);
      assert.match(r.stderr, /could not read the pending exit code: Error: exit code unreadable token=\*\*\*/);
      assert.ok(!r.output.includes(fakeSecret));
    });

    itRunner(runner, 'SENTINEL: a main() that never settles and an empty event loop -> status 1 with an explanation, quickly, and the process is gone', async () => {
      const r = await launch(runner, 'hang');
      assertFinished(r);
      assert.equal(r.status, 1, `a hung verifier must never end with 0.\n${r.output}`);
      assert.match(r.stderr, /Verification harness abandoned: the event loop emptied while the verifier was still running/);
      assert.ok(r.elapsedMs < DIRECT_TIMEOUT_MS / 2, `the sentinel acted only after ${String(r.elapsedMs)} ms`);
      if (r.pid !== undefined) await assertGone(r.pid, 'the hung scenario');
    });
  }
});

describe('CANARIES — the dependency still behaves as diagnosed', () => {
  it('the OLD ending (only process.exitCode = 1) still yields status 0 when embedded-postgres is imported; if this starts returning 1, review exit-code.ts', async () => {
    const r = await launch('node --import tsx', 'legacy-bug-canary');
    assertFinished(r);
    assert.equal(r.status, 0, `async-exit-hook no longer overrides the exit code (status ${String(r.status)}): exit-code.ts may be simplified. ${r.output}`);
  });

  it('the same hang WITHOUT the sentinel still ends with status 0 (the false success the sentinel exists to prevent)', async () => {
    const r = await launch('node --import tsx', 'hang-without-sentinel');
    assertFinished(r);
    assert.equal(r.status, 0, `without the sentinel a hung run no longer ends with 0 (status ${String(r.status)}): review whether the sentinel is still needed. ${r.output}`);
  });

  it('the installed embedded-postgres still loads async-exit-hook and registers it at import', () => {
    const lib = readFileSync(path.join(HERE, 'node_modules', 'embedded-postgres', 'dist', 'index.js'), 'utf8');
    assert.match(lib, /import AsyncExitHook from 'async-exit-hook';/);
    assert.match(lib, /AsyncExitHook\(gracefulShutdown\);/);
  });
});

describe('the time limit of these tests itself', () => {
  it('a child that never finishes is reported as timed out with its scenario name, its status is null (never read as success) and it is really gone', async () => {
    const o = await execute('controlled hang (setInterval)', process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { cwd: HERE, env: childEnv(), timeoutMs: 700 });
    assert.equal(o.timedOut, true);
    assert.equal(o.status, null);
    assert.match(timeoutMessage(o), /scenario "controlled hang \(setInterval\)" did not finish within 700 ms and was killed/);
    assert.throws(() => assertFinished(o), /did not finish within 700 ms/);
    assert.notEqual(o.pid, undefined);
    if (o.pid !== undefined) await assertGone(o.pid, 'the hung child');
  });

  it('the whole process TREE is killed: a grandchild started by the child does not survive the timeout', async () => {
    const parent = [
      "const { spawn } = require('node:child_process');",
      "const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });",
      "console.log('GRANDCHILD ' + grandchild.pid);",
      'setInterval(() => {}, 1000);',
    ].join('\n');
    const o = await execute('controlled hang with a grandchild', process.execPath, ['-e', parent], { cwd: HERE, env: childEnv(), timeoutMs: 2500 });
    assert.equal(o.timedOut, true);
    const grandchildPid = Number(/GRANDCHILD (\d+)/.exec(o.stdout)?.[1]);
    assert.ok(Number.isInteger(grandchildPid) && grandchildPid > 0, `the grandchild did not report its pid in time: ${o.output}`);
    if (o.pid !== undefined) await assertGone(o.pid, 'the child');
    await assertGone(grandchildPid, 'the grandchild');
  });

  it('a normal child is not touched by the limit', async () => {
    const o = await execute('quick child', process.execPath, ['-e', "console.log('ok'); process.exit(3)"], { cwd: HERE, env: childEnv(), timeoutMs: 20_000 });
    assert.equal(o.timedOut, false);
    assert.equal(o.status, 3);
    assert.match(o.stdout, /ok/);
  });
});

describe('the REAL verify-real-postgres.ts, with a configuration its own guard rejects BEFORE anything is started or contacted', () => {
  // assertTestingTarget() is the first statement of main(): a port that is not an integer in 1024..65535 is refused there, before the data directory is touched, before the QA
  // password is scrubbed, before any section is printed, before PostgreSQL is started or any connection is opened. NEVER add a valid port here: a valid port would start a server.
  const REJECTED_PORTS = ['80', 'abc'] as const;
  const isValidPort = (value: string): boolean => Number.isInteger(Number(value)) && Number(value) >= 1024 && Number(value) <= 65535;

  it('the test data itself is safe: every port used here is one the guard rejects', () => {
    for (const port of REJECTED_PORTS) assert.equal(isValidPort(port), false, `${port} would be accepted by the guard`);
  });

  for (const port of REJECTED_PORTS) {
    it(`PG_VERIFY_PORT=${port} -> status 1 (not the hook's 0), the guard's error is reported, and nothing was started`, async () => {
      const dataDirBefore = existsSync(path.join(HERE, '.verify-pgdata'));
      const o = await execute(`real verify-real-postgres.ts, PG_VERIFY_PORT=${port}`, process.execPath, ['--import', 'tsx', REAL_VERIFIER], {
        cwd: HERE,
        env: childEnv({ PG_VERIFY_PORT: port, FIXTURE_FAKE_SECRET: fakeSecret }),
        timeoutMs: DIRECT_TIMEOUT_MS,
      });
      assertFinished(o);
      assert.equal(o.status, 1, `the real verifier must fail with 1 when its guard rejects the configuration.\n${tail(o.output)}`);
      assert.match(o.stderr, /Verification harness crashed: EnvironmentGuardError: The testing port is not a valid unprivileged port\./);
      assert.ok(!o.output.includes(fakeSecret), 'the fake secret reached the output');
      assert.ok(!/1\. Starting a REAL PostgreSQL|Attaching to a REAL PostgreSQL|--- db:migrate|Running migrations/.test(o.output), 'the verifier got past the guard');
      assert.ok(!/All checks PASSED/.test(o.output));
      assert.equal(existsSync(path.join(HERE, '.verify-pgdata')), dataDirBefore, 'the disposable data directory was created or removed');
    });
  }
});
