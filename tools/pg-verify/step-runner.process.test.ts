import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { postgresBinaryEnv } from './child-env';
import { runStep, type StepOptions } from './step-runner';

/**
 * REAL processes, all of them plain `node` (or the system shell): no PostgreSQL, no network, no connection. Everything happens in a temporary directory this file creates and removes.
 */
const root = mkdtempSync(path.join(tmpdir(), 'pgv-step-'));
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

const env = (extra: Record<string, string> = {}): Record<string, string | undefined> => ({ ...postgresBinaryEnv(), ...extra });
const options = (over: Partial<StepOptions> = {}): StepOptions => ({ cwd: root, env: env(), stdio: 'ignore', shell: false, timeoutMs: 60_000, killSignal: 'SIGKILL', ...over });
const nodeArgs = (script: string, ...args: string[]): string[] => ['-e', script, ...args];

// ---- the drain ---------------------------------------------------------------------------------------------------------------------------------------------------------------

/** 128 chunks of 64 KiB (8 MiB): far more than any operating-system pipe buffer plus what a stream keeps in memory when nobody reads it. */
const CHUNKS = 128;
const CHUNK_BYTES = 64 * 1024;
const TOTAL_BYTES = CHUNKS * CHUNK_BYTES;

/** Stands for the server: writes its "log" to stderr, one chunk after the previous one was handed to the pipe, and creates the marker ONLY after the last one. */
const SERVER = `
const fs = require('node:fs');
const chunk = Buffer.alloc(${String(CHUNK_BYTES)}, 'x');
let left = ${String(CHUNKS)};
const next = () => {
  if (left === 0) { fs.writeFileSync(process.argv[1], 'done'); return; }
  left -= 1;
  process.stderr.write(chunk, next);
};
next();
`;

/** Stands for the step: succeeds only if the server manages to write everything WHILE the step is still running; exits 3 otherwise. */
const STEP_WAITS_FOR_SERVER = `
const fs = require('node:fs');
const [marker, limit] = [process.argv[1], Number(process.argv[2])];
const started = Date.now();
setInterval(() => {
  if (fs.existsSync(marker)) process.exit(0);
  if (Date.now() - started > limit) process.exit(3);
}, 20);
`;

interface Server {
  readonly child: ChildProcess;
  readonly consumed: () => number;
  readonly closed: Promise<void>;
}

/** Starts the server and drains its pipe the way `embedded-postgres` does: a `data` handler of THIS process, which only runs while the event loop is free. */
function startServer(marker: string): Server {
  const child = spawn(process.execPath, nodeArgs(SERVER, marker), { cwd: root, env: env() as NodeJS.ProcessEnv, stdio: ['ignore', 'ignore', 'pipe'] });
  let consumed = 0;
  child.stderr?.on('data', (data: Buffer) => {
    consumed += data.length;
  });
  const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));
  return { child, consumed: () => consumed, closed };
}

async function endServer(server: Server): Promise<void> {
  if (server.child.exitCode === null && server.child.signalCode === null) server.child.kill('SIGKILL');
  await server.closed;
}

describe("draining the server's pipe while a step runs (the defect of the real run of 2026-11-30)", () => {
  it('runStep leaves the event loop free: the server writes 8 MiB and finishes WHILE the step is still running', { timeout: 60_000 }, async () => {
    const marker = path.join(root, 'drained.marker');
    const server = startServer(marker);
    try {
      const result = await runStep(process.execPath, nodeArgs(STEP_WAITS_FOR_SERVER, marker, '30000'), options());
      const consumedWhenTheStepEnded = server.consumed();
      assert.deepEqual(result, { status: 0, signal: null, errorCode: undefined }, 'the step saw the server finish while it was running');
      // what is still unread when the step ends can only be what fits in the pipe, never most of the log
      assert.ok(consumedWhenTheStepEnded > TOTAL_BYTES / 2, `only ${String(consumedWhenTheStepEnded)} bytes had been read when the step ended`);
      await server.closed;
      assert.equal(server.consumed(), TOTAL_BYTES, 'nothing of the log is lost');
    } finally {
      await endServer(server);
    }
  });

  it('CONTROL: the same arrangement with a blocking call (spawnSync) is detected: nothing is read, the server cannot finish and the step fails', { timeout: 60_000 }, async () => {
    const marker = path.join(root, 'blocked.marker');
    const server = startServer(marker);
    try {
      const before = server.consumed();
      const blocked = spawnSync(process.execPath, nodeArgs(STEP_WAITS_FOR_SERVER, marker, '4000'), { cwd: root, env: env() as NodeJS.ProcessEnv, stdio: 'ignore', timeout: 30_000 });
      // read synchronously, before the event loop gets a turn
      assert.equal(server.consumed(), before, 'no byte can be read while the event loop is blocked');
      assert.equal(existsSync(marker), false, 'the server is stuck writing into a pipe nobody reads');
      assert.equal(blocked.status, 3, 'the step gave up waiting for the server');
    } finally {
      await endServer(server);
    }
  });
});

// ---- what run() relies on --------------------------------------------------------------------------------------------------------------------------------------------------

describe('runStep keeps what the verifier relied on with spawnSync', () => {
  it('returns the real exit status, 0 and non-zero, with no error code', async () => {
    for (const code of [0, 7]) {
      assert.deepEqual(await runStep(process.execPath, nodeArgs(`process.exit(${String(code)})`), options()), { status: code, signal: null, errorCode: undefined });
    }
  });

  it('returns the exit status of a command run through the shell (the verifier uses shell: true)', async () => {
    const result = await runStep('exit 5', [], options({ shell: true }));
    assert.deepEqual(result, { status: 5, signal: null, errorCode: undefined });
  });

  it('resolves only after the child has ended', async () => {
    const marker = path.join(root, 'ended.marker');
    const result = await runStep(process.execPath, nodeArgs("setTimeout(() => require('node:fs').writeFileSync(process.argv[1], 'x'), 300)", marker), options());
    assert.equal(result.status, 0);
    assert.equal(existsSync(marker), true);
  });

  it('a step over its time limit is killed with the kill signal and reported as ETIMEDOUT, never as a success', { timeout: 60_000 }, async () => {
    const pidFile = path.join(root, 'timeout.pid');
    const result = await runStep(process.execPath, nodeArgs("require('node:fs').writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000)", pidFile), options({ timeoutMs: 5000 }));
    assert.equal(result.errorCode, 'ETIMEDOUT');
    assert.equal(result.status, null);
    assert.equal(result.signal, 'SIGKILL');
    const pid = Number(readFileSync(pidFile, 'utf8'));
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' }, 'the child is gone');
  });

  it('a time limit of 0 means no limit', async () => {
    const result = await runStep(process.execPath, nodeArgs('setTimeout(() => process.exit(0), 300)'), options({ timeoutMs: 0 }));
    assert.deepEqual(result, { status: 0, signal: null, errorCode: undefined });
  });

  it('a very large limit is not turned into an immediate one', async () => {
    const result = await runStep(process.execPath, nodeArgs('setTimeout(() => process.exit(0), 300)'), options({ timeoutMs: 10_000_000_000 }));
    assert.deepEqual(result, { status: 0, signal: null, errorCode: undefined });
  });

  it('a command that cannot start is a result with the error CODE only', async () => {
    const result = await runStep(path.join(root, 'no-such-command'), [], options());
    assert.deepEqual(result, { status: null, signal: null, errorCode: 'ENOENT' });
  });

  it('the child gets exactly the environment it is given: what only the parent has does not arrive', async () => {
    const out = path.join(root, 'env.json');
    const names = ['PGV_STEP_PARENT_ONLY', 'DATABASE_URL', 'PGOPTIONS'] as const;
    const previous = names.map((name) => process.env[name]);
    for (const name of names) process.env[name] = 'parent-only-fake';
    try {
      const script = "const e = process.env; require('node:fs').writeFileSync(process.argv[1], JSON.stringify([e.PGV_STEP_GIVEN ?? null, e.PGV_STEP_PARENT_ONLY ?? null, e.DATABASE_URL ?? null, e.PGOPTIONS ?? null]))";
      const result = await runStep(process.execPath, nodeArgs(script, out), options({ env: env({ PGV_STEP_GIVEN: 'given' }) }));
      assert.equal(result.status, 0);
      assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), ['given', null, null, null]);
    } finally {
      names.forEach((name, i) => {
        const value = previous[i];
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      });
    }
  });

  it('refuses a missing environment or an invalid time limit BEFORE starting anything', async () => {
    const marker = path.join(root, 'never.marker');
    const args = nodeArgs("require('node:fs').writeFileSync(process.argv[1], 'x')", marker);
    await assert.rejects(runStep(process.execPath, args, options({ env: undefined as unknown as StepOptions['env'] })), TypeError);
    for (const timeoutMs of [Number.NaN, -1, 1.5, Number.POSITIVE_INFINITY]) {
      await assert.rejects(runStep(process.execPath, args, options({ timeoutMs })), RangeError, String(timeoutMs));
    }
    assert.equal(existsSync(marker), false);
  });
});
