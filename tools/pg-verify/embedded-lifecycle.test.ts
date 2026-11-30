import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { stopReportingFailure } from './exit-code';
import { EmbeddedLifecycle, EXIT_CONFIRMATION_TIMEOUT_MS, HandleStillAliveError, handleHasExited, type HandleAccess, type ProcessHandleLike } from './embedded-lifecycle';
import { DEFAULT_TIMINGS, EmbeddedShutdownError, keyOf, type ProcessInfo, type ShutdownOs } from './embedded-shutdown';
import { createRealShutdownOs } from './embedded-shutdown-os';

/**
 * G-1: what happens when the start of the embedded server fails — against a SIMULATED process table and a simulated library handle (no PostgreSQL, no real process; a real directory only in the adapter describe, see below).
 * Each test is one failure of the start sequence (initdb, start, no PID, unreadable process table, failed stop, failed removal) and states what is stopped, what is removed, what is kept and
 * what is never touched. H-B (the library handle of a child that already exited) and UA-03 (the single-mkdir claim of the data directory) are tested the same way.
 * Three different kinds of evidence, not to be confused:
 *   1. Lifecycle tests on a SIMULATED file system (every describe except the adapter one): they show that the lifecycle honours the result of the acquisition and protects the winner. They do NOT show
 *      that the real mkdir is exclusive, and the simulated file system does not model directory contents (what initdb would write).
 *   2. Adapter tests on the REAL file system (the describe of `createDirectoryExclusive`): the real mkdir on a directory this file creates inside the system temp directory and removes itself,
 *      one process, no concurrency.
 *   3. Real concurrency between processes, and a real initdb on the claimed empty directory: NOT tested anywhere yet.
 */
const DIR = 'C:\\sandbox\\pg-verify\\.verify-pgdata';
const OTHER_DIR = 'C:\\sandbox\\scratchpad\\.dev-pgdata';
const PORT = 55481;
const ROOT = 1000;
const ROOT_CREATED = 1_000_000;

const proc = (pid: number, ppid: number, name: string, created: number, command: string): ProcessInfo => ({ pid, ppid, name, created, command });
const postmaster = (command = `"postgres.exe" -D ${DIR} -p ${String(PORT)}`): ProcessInfo => proc(ROOT, 1, 'postgres', ROOT_CREATED, command);

interface FakeTimer {
  readonly ms: number;
  /** The expiry was delivered (the timeout happened). */
  fired: boolean;
  /** Cancelled BEFORE it expired (a real cancelled timer never fires). */
  cancelled: boolean;
  /** `cancel()` was called after it had already fired: harmless, and NOT evidence that it was cancelled in time. */
  cancelledAfterFire: boolean;
  fire(): void;
}

/**
 * A simulated Node ChildProcess: plain state plus a minimal `exit` emitter. `emitExit` follows Node's order — exitCode/signalCode are filled FIRST, then `exit` is emitted. Tests that only need
 * the state (the older ones) keep assigning `exitCode` directly, which delivers no event.
 * By DEFAULT (`selfRemoving` false) the fake models the worst case for the code under test: a listener is NEVER removed by the emitter, only by `removeListener`, so `listenerCount === 0` after an
 * exit proves that the PRODUCTION code retired the listener (a real `once` would have removed it itself). With `selfRemoving` true it behaves like a real `once` (removed before it runs).
 * `emitExit` is synchronous: WHEN it is delivered is the test's choice (directly, inside a hook of the fake OS, or through `FakeLoop`).
 */
class FakeChild implements ProcessHandleLike {
  pid: number;
  exitCode: number | null = null;
  signalCode: string | null = null;
  /** How many times the production code asked to remove a listener. */
  removeCalls = 0;
  private listeners: Array<() => void> = [];
  private readonly selfRemoving: boolean;
  constructor(pid: number = ROOT, selfRemoving = false) {
    this.pid = pid;
    this.selfRemoving = selfRemoving;
  }
  once(_event: 'exit', listener: () => void): this {
    this.listeners.push(listener);
    return this;
  }
  removeListener(_event: 'exit', listener: () => void): this {
    this.removeCalls += 1;
    this.listeners = this.listeners.filter((l) => l !== listener);
    return this;
  }
  get listenerCount(): number {
    return this.listeners.length;
  }
  emitExit(code: number | null = 0, signal: string | null = null): void {
    if (signal !== null) this.signalCode = signal;
    else this.exitCode = code;
    const pending = [...this.listeners];
    if (this.selfRemoving) this.listeners = [];
    for (const listener of pending) listener();
  }
}

/**
 * A deterministic event loop for the asynchronous cases: work is QUEUED (an exit that has been emitted by the child but not delivered yet, a timeout that has expired but whose callback has not run)
 * and `flush()` delivers it one task at a time, FIFO, letting every microtask run between two tasks — as Node does after each callback (here: one `setImmediate` turn, which is only a stand-in for
 * "the microtasks of the previous callback have run"; the tests that rely on it assume that is enough). Two tasks queued together are therefore two separate callbacks, NOT two events inside the same
 * callback: that finer interleaving is not modelled. Nothing real is involved: no process, no timer.
 */
class FakeLoop {
  private tasks: Array<() => void> = [];
  schedule(task: () => void): void {
    this.tasks.push(task);
  }
  get queued(): number {
    return this.tasks.length;
  }
  async flush(): Promise<void> {
    for (let task = this.tasks.shift(); task !== undefined; task = this.tasks.shift()) {
      task();
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }
}

class FakeOs implements ShutdownOs {
  clock = 0;
  readonly procs = new Map<number, ProcessInfo>();
  readonly log: string[] = [];
  readonly killAttempts: number[] = [];
  readonly unkillable = new Set<number>();
  listFails = false;
  /** The ONE error a failing listing throws: tests check that THIS object (the original error) is what comes out of a failed stop(). */
  readonly listFailure = new Error('could not list the processes of the system');
  /** When set, the port probe itself fails with this error (an error that is not an EmbeddedShutdownError). */
  portError: Error | undefined;
  portBusy = false;
  dirExists = false;
  /** UA-03: when set, the exclusive creation of the directory fails with this error (EACCES, ENOENT, …) instead of creating anything. */
  claimError: Error | undefined;
  /** How many times a run really CREATED the directory (an exclusive claim that succeeded). */
  creations = 0;
  /**
   * One-shot: runs ANOTHER run's action inside this fake, in the middle of the current run's call — after an existence check (`directoryExists`) or at the start of the exclusive creation. It is
   * SEQUENTIAL simulation, not parallelism, and it says nothing about whether the real mkdir is atomic. Its only use here: the current run's creation finds the path already taken, so a lifecycle
   * that ignored the creation result would wrongly believe it owns the directory. `claimDirectory` never calls `directoryExists`, so only the second point is exercised by the claim.
   */
  interleave: (() => void) | undefined;
  removeFailures = 0;
  removeCalls = 0;
  graceful: () => void = () => undefined;
  /** Called when `killExact` ended a process: lets a test make the simulated ChildProcess report its exit, as Node would. */
  onKilled: (pid: number) => void = () => undefined;
  /** Runs INSIDE an await of the shutdown (the process listing / the port probe): lets a test deliver an `exit` event in the middle of it. */
  duringList: (() => void) | undefined;
  duringPortProbe: (() => void) | undefined;
  /** When set, creating a timer of exactly this duration throws. */
  timerFailsAt: number | undefined;
  /** Every timer ever requested. A test fires one with `fire()`; `cancel()` is recorded, so a leftover (neither fired nor cancelled) is visible. */
  readonly timers: FakeTimer[] = [];

  private runInterleave(): void {
    const other = this.interleave;
    this.interleave = undefined;
    other?.();
  }
  async listProcesses(): Promise<readonly ProcessInfo[]> {
    this.log.push('list');
    this.duringList?.();
    if (this.listFails) throw this.listFailure;
    return [...this.procs.values()];
  }
  async requestGracefulStop(): Promise<{ attempted: boolean; detail: string }> {
    this.log.push('graceful');
    this.graceful();
    return { attempted: true, detail: 'fake' };
  }
  async killExact(p: ProcessInfo): Promise<boolean> {
    this.killAttempts.push(p.pid);
    const current = this.procs.get(p.pid);
    if (current === undefined || keyOf(current) !== keyOf(p) || current.name !== p.name || this.unkillable.has(p.pid)) return false;
    this.procs.delete(p.pid);
    this.onKilled(p.pid);
    return true;
  }
  async portIsFree(): Promise<boolean> {
    this.duringPortProbe?.();
    if (this.portError !== undefined) throw this.portError;
    return !this.portBusy;
  }
  removeDirectory(): void {
    this.removeCalls += 1;
    this.log.push('remove');
    if (this.removeFailures > 0) {
      this.removeFailures -= 1;
      throw new Error('EBUSY: resource busy or locked');
    }
    this.dirExists = false;
  }
  directoryExists(): boolean {
    const answer = this.dirExists;
    this.runInterleave();
    return answer;
  }
  /** The real adapter's mkdir, modelled: one step that either creates the directory or reports that the path is occupied. It does not log (the order assertions below rely on the log). */
  createDirectoryExclusive(): 'created' | 'exists' {
    this.runInterleave();
    if (this.claimError !== undefined) throw this.claimError;
    if (this.dirExists) return 'exists';
    this.dirExists = true;
    this.creations += 1;
    return 'created';
  }
  async sleep(ms: number): Promise<void> {
    this.clock += ms;
  }
  timer(ms: number): { promise: Promise<void>; cancel(): void } {
    if (this.timerFailsAt === ms) throw new Error(`the timer of ${String(ms)} ms could not be created: simulated`);
    // never fires on its own (the fake graceful request always returns); a test fires one explicitly
    let release: () => void = () => undefined;
    const promise = new Promise<void>((resolve) => {
      release = resolve;
    });
    const timer: FakeTimer = {
      ms,
      fired: false,
      cancelled: false,
      cancelledAfterFire: false,
      fire: () => {
        timer.fired = true;
        release();
      },
    };
    this.timers.push(timer);
    return {
      promise,
      cancel: () => {
        if (timer.fired) timer.cancelledAfterFire = true;
        else timer.cancelled = true;
      },
    };
  }
  now(): number {
    return this.clock;
  }
}

/** The library's `process` property, as the lifecycle sees it. Clearing it is logged in the SAME log as the OS calls, so the order can be asserted. */
class FakeHandle {
  current: ProcessHandleLike | undefined;
  clears = 0;
  /** When set, `read()` throws it (a failing library accessor). */
  throwOnRead: Error | undefined;
  readonly access: HandleAccess;
  constructor(os: FakeOs, initial?: ProcessHandleLike) {
    this.current = initial;
    this.access = {
      read: () => {
        if (this.throwOnRead !== undefined) throw this.throwOnRead;
        return this.current;
      },
      clear: () => {
        this.clears += 1;
        os.log.push('clear');
        this.current = undefined;
      },
    };
  }
}

function setup(over: { baseline?: ReadonlySet<string>; handle?: ProcessHandleLike } = {}): { os: FakeOs; handle: FakeHandle; lifecycle: EmbeddedLifecycle } {
  const os = new FakeOs();
  const handle = new FakeHandle(os, over.handle);
  const lifecycle = new EmbeddedLifecycle({ ...DEFAULT_TIMINGS, dataDir: DIR, port: PORT, baseline: over.baseline ?? new Set(), processName: 'postgres' }, os, handle.access);
  return { os, handle, lifecycle };
}

/** Another independent run (its own lifecycle and its own library handle) on the SAME simulated machine. */
function runOn(os: FakeOs, initial?: ProcessHandleLike): { handle: FakeHandle; lifecycle: EmbeddedLifecycle } {
  const handle = new FakeHandle(os, initial);
  const lifecycle = new EmbeddedLifecycle({ ...DEFAULT_TIMINGS, dataDir: DIR, port: PORT, baseline: new Set(), processName: 'postgres' }, os, handle.access);
  return { handle, lifecycle };
}

const isShutdownError = (code: string, rootStillAlive?: boolean) => (e: unknown): boolean =>
  e instanceof EmbeddedShutdownError && e.code === code && (rootStillAlive === undefined || e.rootStillAlive === rootStillAlive);

describe('EmbeddedLifecycle — the directory must be proven to be this run’s own', () => {
  it('U6. claimDirectory refuses an existing directory: nothing is claimed and a later stop() touches nothing', async () => {
    const { os, lifecycle } = setup();
    os.dirExists = true; // somebody else's directory (or a leftover): it was NOT created by this run
    assert.throws(() => lifecycle.claimDirectory(), /already exists; it was not created by this run \(it may be a leftover of a failed run or belong to another run\)/);
    assert.equal(lifecycle.ownsDirectory, false);
    assert.equal(os.creations, 0, 'nothing was created');
    await assert.rejects(lifecycle.stop(), /did not claim the data directory/);
    assert.equal(os.removeCalls, 0);
    assert.deepEqual(os.log, [], 'not even the process table was read');
    assert.equal(os.dirExists, true);
  });

  it('U1. the first run acquires the directory: the claim CREATES it (one creation) and only then records ownership; it stops, lists and removes nothing', () => {
    const { os, lifecycle } = setup();
    assert.equal(os.dirExists, false);
    lifecycle.claimDirectory();
    assert.equal(lifecycle.ownsDirectory, true);
    assert.equal(os.dirExists, true, 'the claim created the directory');
    assert.equal(os.creations, 1);
    assert.deepEqual(os.log, []);
  });
});

describe('EmbeddedLifecycle — UA-03: the claim of the data directory honours the result of the acquisition (simulated file system)', () => {
  it('U2/U3/U10/U12. run B takes the directory while run A is claiming it (a sequential simulation, not real parallelism): A is refused, so it can neither stop B nor remove its directory; once B is done a new run can claim it', async () => {
    const os = new FakeOs(); // ONE simulated machine: the same directory, the same process table
    const a = runOn(os, { pid: 5000, exitCode: null, signalCode: null });
    const bChild = { pid: ROOT, exitCode: null as number | null, signalCode: null };
    const b = runOn(os, bChild);
    os.interleave = () => {
      b.lifecycle.claimDirectory(); // run B completes its whole claim inside A's call, before A's creation is evaluated
    };
    assert.throws(() => a.lifecycle.claimDirectory(), /already exists; it was not created by this run/);
    assert.equal(a.lifecycle.ownsDirectory, false, 'A was refused');
    assert.equal(b.lifecycle.ownsDirectory, true, 'B owns it');
    assert.equal(os.creations, 1, 'only B created the directory');

    // B's server is up in that directory; A, which lost, now tries its failure cleanup
    os.procs.set(ROOT, postmaster());
    await b.lifecycle.identifyRoot(ROOT);
    const logged = os.log.length;
    await assert.rejects(a.lifecycle.stop(), /did not claim the data directory/);
    assert.equal(os.log.length, logged, 'A did not even read the process table, ask for a stop or remove anything');
    assert.deepEqual(os.killAttempts, []);
    assert.equal(os.procs.has(ROOT), true, "B's server is untouched");
    assert.equal(os.removeCalls, 0);
    assert.equal(os.dirExists, true, "B's directory is untouched");
    assert.equal(a.handle.clears, 0);
    assert.equal(b.handle.clears, 0);

    // U10: B finishes normally (stop → verify → remove); afterwards the directory is free to be acquired again
    os.graceful = () => {
      os.procs.delete(ROOT);
      bChild.exitCode = 0; // Node reports the exit of B's postmaster
    };
    await b.lifecycle.stop();
    assert.equal(os.dirExists, false);
    const next = runOn(os);
    next.lifecycle.claimDirectory();
    assert.equal(next.lifecycle.ownsDirectory, true);
    assert.equal(os.creations, 2);
  });

  it('U4. initdb fails after the claim: the directory THIS run created is removed once nothing is running; nothing else is touched', async () => {
    const { os, lifecycle } = setup();
    lifecycle.claimDirectory(); // the claim itself created the directory; initdb then failed (no process exists)
    assert.equal(os.dirExists, true);
    await lifecycle.stop();
    assert.equal(os.dirExists, false);
    assert.equal(os.removeCalls, 1);
    assert.deepEqual(os.killAttempts, []);
  });

  it('U5. start() fails after the claim (the postmaster already exited): the stale handle is forgotten first, then the directory this run created is removed', async () => {
    const { os, handle, lifecycle } = setup({ handle: { pid: 4242, exitCode: 1, signalCode: null } });
    lifecycle.claimDirectory();
    await lifecycle.stop();
    assert.equal(os.log[0], 'clear');
    assert.equal(handle.current, undefined);
    assert.equal(os.dirExists, false);
    assert.deepEqual(os.killAttempts, []);
  });

  it('U7. a directory left by a run that died after its own claim is refused like any existing one and nothing cleans it. Same simulated case as U6 (the fake does not model contents or emptiness); the real mkdir on an existing path is only checked by the adapter tests below', async () => {
    const { os, lifecycle } = setup();
    os.dirExists = true; // a leftover: the simulated file system only knows that the path is occupied
    assert.throws(() => lifecycle.claimDirectory(), /already exists/);
    assert.equal(lifecycle.ownsDirectory, false);
    await assert.rejects(lifecycle.stop(), /did not claim the data directory/);
    assert.equal(os.dirExists, true, 'the leftover is still there: nothing cleans it automatically');
    assert.equal(os.removeCalls, 0);
    assert.equal(os.creations, 0);
    assert.deepEqual(os.log, []);
  });

  for (const code of ['EACCES', 'ENOENT', 'ENOTDIR']) {
    it(`U8/U9. a ${code} while creating the directory is propagated as it is: nothing is claimed, nothing is created, and stop() refuses before touching anything`, async () => {
      const { os, lifecycle } = setup();
      const failure = Object.assign(new Error(`${code}: simulated`), { code });
      os.claimError = failure;
      assert.throws(() => lifecycle.claimDirectory(), (error: unknown) => error === failure);
      assert.equal(lifecycle.ownsDirectory, false);
      assert.equal(os.creations, 0);
      assert.equal(os.dirExists, false);
      await assert.rejects(lifecycle.stop(), /did not claim the data directory/);
      assert.equal(os.removeCalls, 0);
      assert.deepEqual(os.log, []);
    });
  }

  it('U11. REMOVE_FAILED after the claim: the run keeps its ownership and the directory is kept, so the next run is refused', async () => {
    const { os, lifecycle } = setup();
    lifecycle.claimDirectory();
    os.removeFailures = 99;
    await assert.rejects(lifecycle.stop(), isShutdownError('REMOVE_FAILED'));
    assert.equal(lifecycle.ownsDirectory, true);
    assert.equal(os.dirExists, true);
    assert.equal(os.removeCalls, DEFAULT_TIMINGS.removeAttempts);
    const next = runOn(os);
    assert.throws(() => next.lifecycle.claimDirectory(), /already exists/);
    assert.equal(next.lifecycle.ownsDirectory, false);
  });
});

describe('EmbeddedLifecycle — failure of the start sequence', () => {
  it('1. initialise() fails and leaves a partial directory: no process exists, nothing is killed, the directory (proven ours) is removed', async () => {
    const { os, handle, lifecycle } = setup();
    lifecycle.claimDirectory();
    await lifecycle.stop();
    assert.equal(os.dirExists, false);
    assert.equal(os.removeCalls, 1);
    assert.deepEqual(os.killAttempts, []);
    assert.equal(handle.current, undefined);
  });

  it('2. start() rejected with undefined and the postmaster already exited: the stale handle is forgotten BEFORE anything else, then the directory is removed; nothing is killed', async () => {
    const { os, handle, lifecycle } = setup({ handle: { pid: 4242, exitCode: 1, signalCode: null } });
    lifecycle.claimDirectory();
    await lifecycle.stop();
    assert.equal(os.log[0], 'clear', 'the library must not be left with a handle of a dead child (its exit hook could act on a reused PID)');
    assert.equal(os.dirExists, false);
    assert.deepEqual(os.killAttempts, []);
    assert.equal(handle.current, undefined);
  });

  it('3. no PID is known, but a postgres process names the directory: it is identified through the directory, stopped gracefully, and only then is the directory removed', async () => {
    const { os, lifecycle } = setup();
    lifecycle.claimDirectory();
    os.procs.set(900, proc(900, 1, 'postgres', 2_000_000, `"postgres.exe" -D ${DIR} -p ${String(PORT)}`));
    os.graceful = () => os.procs.delete(900);
    await lifecycle.stop();
    assert.equal(os.procs.has(900), false);
    assert.equal(os.dirExists, false);
    assert.ok(os.log.indexOf('graceful') >= 0 && os.log.indexOf('graceful') < os.log.indexOf('remove'));
    assert.deepEqual(os.killAttempts, [], 'the graceful stop sufficed');
  });

  it('3b. no PID is known and the process ignores the graceful stop: it is ended by its exact PID (found through the directory), and only it', async () => {
    const { os, lifecycle } = setup();
    lifecycle.claimDirectory();
    os.procs.set(900, proc(900, 1, 'postgres', 2_000_000, `"postgres.exe" -D ${DIR}`));
    os.procs.set(901, proc(901, 1, 'node', 2_000_001, 'node some-other-tool.js'));
    await lifecycle.stop();
    assert.deepEqual(os.killAttempts, [900]);
    assert.equal(os.procs.has(901), true, 'a process that is not the server is untouched');
    assert.equal(os.dirExists, false);
  });

  it('4. no PID and the process table cannot be read: stopped-ness is not proven, so nothing is removed and the directory is kept; the error is the listing failure', async () => {
    const { os, handle, lifecycle } = setup({ handle: { pid: ROOT, exitCode: null, signalCode: null } });
    lifecycle.claimDirectory();
    os.listFails = true;
    await assert.rejects(lifecycle.stop(), (e: unknown) => e instanceof Error && !(e instanceof EmbeddedShutdownError) && /could not list/.test(e.message));
    assert.equal(os.removeCalls, 0);
    assert.equal(os.dirExists, true);
    assert.equal(handle.clears, 0, 'the library handle of a child that may still be alive stays (an open handle guarantees its PID was not reused)');
    assert.deepEqual(os.killAttempts, []);
  });

  it('4b. identifyRoot with an unreadable process table fails and removes nothing; the PID it was given is kept for the recovery hint, and the following stop() keeps the directory too', async () => {
    const { os, lifecycle } = setup();
    lifecycle.claimDirectory();
    os.listFails = true;
    await assert.rejects(lifecycle.identifyRoot(ROOT), /could not list/);
    assert.equal(os.removeCalls, 0);
    assert.match(lifecycle.recoveryHint(), /postmaster PID 1000/);
    await assert.rejects(lifecycle.stop(), /could not list/);
    assert.equal(os.removeCalls, 0);
    assert.equal(os.dirExists, true);
  });

  it('5c. an UNIDENTIFIED root (no creation time) that may still be alive and a port that stays busy: PORT_BUSY keeps the directory AND the library handle (it is not proven that the postmaster is gone)', async () => {
    const { os, handle, lifecycle } = setup({ handle: { pid: ROOT, exitCode: null, signalCode: null } });
    lifecycle.claimDirectory();
    os.portBusy = true; // the postmaster (not claimable: never identified, hidden command line) still holds the port
    os.procs.set(ROOT, postmaster(''));
    await assert.rejects(lifecycle.stop(), isShutdownError('PORT_BUSY'));
    assert.equal(os.dirExists, true);
    assert.equal(os.removeCalls, 0);
    assert.equal(handle.clears, 0);
    assert.notEqual(handle.current, undefined);
    assert.deepEqual(os.killAttempts, [], 'an unidentified process is never ended');
  });

  it('5d. an IDENTIFIED root that the process table no longer lists, while Node does NOT report the child as exited, and the port stays busy (a foreign listener): the handle is KEPT (only the ChildProcess state may forget it, never the process table), the directory is kept', async () => {
    const { os, handle, lifecycle } = setup({ handle: { pid: ROOT, exitCode: null, signalCode: null } });
    lifecycle.claimDirectory();
    os.procs.set(ROOT, postmaster());
    await lifecycle.identifyRoot(ROOT);
    os.graceful = () => os.procs.delete(ROOT);
    os.portBusy = true;
    await assert.rejects(lifecycle.stop(), isShutdownError('PORT_BUSY', false));
    assert.equal(os.dirExists, true);
    assert.equal(os.removeCalls, 0);
    assert.equal(handle.clears, 0, 'rootStillAlive false and an identified root do not authorise forgetting a handle Node has not reported as exited');
    assert.notEqual(handle.current, undefined);
  });

  it('5. STILL_RUNNING with the postmaster alive: the directory and the library handle are kept (the root is still ours and alive)', async () => {
    const { os, handle, lifecycle } = setup({ handle: { pid: ROOT, exitCode: null, signalCode: null } });
    lifecycle.claimDirectory();
    os.procs.set(ROOT, postmaster());
    os.unkillable.add(ROOT);
    await lifecycle.identifyRoot(ROOT);
    await assert.rejects(lifecycle.stop(), isShutdownError('STILL_RUNNING', true));
    assert.equal(os.removeCalls, 0);
    assert.equal(os.dirExists, true);
    assert.notEqual(handle.current, undefined);
    assert.equal(handle.clears, 0);
  });

  it('5b. STILL_RUNNING with only a backend alive (the postmaster is gone): the directory is kept, the handle of the dead root is forgotten', async () => {
    const { os, handle, lifecycle } = setup({ handle: { pid: ROOT, exitCode: 0, signalCode: null } });
    lifecycle.claimDirectory();
    os.procs.set(1001, proc(1001, ROOT, 'postgres', ROOT_CREATED + 50, `"postgres.exe" -D ${DIR} --child`));
    os.unkillable.add(1001);
    await assert.rejects(lifecycle.stop(), isShutdownError('STILL_RUNNING', false));
    assert.equal(os.removeCalls, 0);
    assert.equal(os.dirExists, true);
    assert.equal(handle.current, undefined);
  });

  it('6. REMOVE_FAILED: the directory is kept and still reported present, after the attempts', async () => {
    const { os, lifecycle } = setup();
    lifecycle.claimDirectory();
    os.removeFailures = 99;
    await assert.rejects(lifecycle.stop(), isShutdownError('REMOVE_FAILED'));
    assert.equal(os.removeCalls, DEFAULT_TIMINGS.removeAttempts);
    assert.equal(os.dirExists, true);
  });

  it('7. the cleanup fails too: the ORIGINAL error is what reaches the caller, the secondary failure is only reported (and says what to check, never that the directory was removed)', async () => {
    const { os, lifecycle } = setup({ handle: { pid: ROOT, exitCode: null, signalCode: null } });
    lifecycle.claimDirectory();
    os.listFails = true;
    const original = new Error('initdb failed: simulated');
    const reported: string[] = [];
    let propagated: unknown;
    try {
      try {
        throw original;
      } catch (error) {
        await stopReportingFailure(() => lifecycle.stop(), (description) => reported.push(`${description} — ${lifecycle.recoveryHint()}`));
        throw error;
      }
    } catch (error) {
      propagated = error;
    }
    assert.equal(propagated, original, 'the original error, not the cleanup one');
    assert.equal(reported.length, 1);
    assert.match(reported[0] ?? '', /could not list the processes/);
    assert.match(reported[0] ?? '', new RegExp(DIR.replace(/\\/g, '\\\\')));
    assert.match(reported[0] ?? '', /port 55481/);
    assert.match(reported[0] ?? '', /PID 1000/);
    assert.doesNotMatch(reported[0] ?? '', /\b(removed successfully|was removed|deleted|rm|Remove-Item|taskkill|kill)\b/i, 'no claim of success and no destructive instruction');
    assert.equal(os.dirExists, true);
  });

  it('7b. recoveryHint without any known PID says so', () => {
    const { lifecycle } = setup();
    assert.match(lifecycle.recoveryHint(), /postmaster PID unknown/);
  });

  it('8. a process that is NOT ours names the directory: DIRECTORY_IN_USE, nothing is removed, and the foreign process is not ended', async () => {
    const { os, lifecycle } = setup();
    lifecycle.claimDirectory();
    os.procs.set(800, proc(800, 1, 'node', ROOT_CREATED + 10, `node watcher.js ${DIR}`));
    await assert.rejects(lifecycle.stop(), isShutdownError('DIRECTORY_IN_USE'));
    assert.deepEqual(os.killAttempts, []);
    assert.equal(os.procs.has(800), true);
    assert.equal(os.removeCalls, 0);
    assert.equal(os.dirExists, true);
  });

  it('9. a process of the baseline (it existed before the server) is never ours: it is not claimed, not ended, and if it names the directory it blocks the removal', async () => {
    const old = proc(900, 1, 'postgres', 500, `"postgres.exe" -D ${DIR}`);
    const { os, lifecycle } = setup({ baseline: new Set([keyOf(old)]) });
    lifecycle.claimDirectory();
    os.procs.set(900, old);
    await assert.rejects(lifecycle.stop(), isShutdownError('DIRECTORY_IN_USE'));
    assert.deepEqual(os.killAttempts, []);
    assert.equal(os.procs.has(900), true);
    assert.equal(os.removeCalls, 0);
  });

  it('9b. identifyRoot never records a baseline process as the postmaster, even with the PID it was given', async () => {
    const old = proc(900, 1, 'postgres', 500, '"postgres.exe" -D C:\\elsewhere');
    const { os, lifecycle } = setup({ baseline: new Set([keyOf(old)]), handle: { pid: 900, exitCode: 1, signalCode: null } }); // the library's own child already exited: the case is about the baseline process
    lifecycle.claimDirectory();
    os.procs.set(900, old);
    await lifecycle.identifyRoot(900);
    await lifecycle.stop();
    assert.deepEqual(os.killAttempts, [], 'the baseline process was not claimed by PID');
    assert.equal(os.procs.has(900), true);
    assert.equal(os.dirExists, false);
  });

  it('10. a reused PID without a recorded creation time is not ended: the dead root’s PID now belongs to a foreign process', async () => {
    const { os, lifecycle } = setup({ handle: { pid: ROOT, exitCode: 1, signalCode: null } });
    lifecycle.claimDirectory();
    await lifecycle.identifyRoot(ROOT); // the postmaster is not in the table: no creation time is recorded
    os.procs.set(ROOT, proc(ROOT, 1, 'node', 3_000_000, 'node unrelated.js')); // somebody else now has that PID
    await lifecycle.stop();
    assert.deepEqual(os.killAttempts, []);
    assert.equal(os.procs.has(ROOT), true);
    assert.equal(os.dirExists, false);
  });

  it('10b. identifyRoot does not record a process that holds the PID under another name', async () => {
    const { os, lifecycle } = setup({ handle: { pid: ROOT, exitCode: 1, signalCode: null } }); // the library's own child already exited: the case is about who holds the PID now
    lifecycle.claimDirectory();
    os.procs.set(ROOT, proc(ROOT, 1, 'node', ROOT_CREATED, 'node unrelated.js'));
    await lifecycle.identifyRoot(ROOT);
    await lifecycle.stop();
    assert.deepEqual(os.killAttempts, []);
    assert.equal(os.procs.has(ROOT), true);
  });
});

/** A library handle whose child is alive until a test says otherwise. Tests mutate THIS object (as Node does with a ChildProcess when it observes the exit): the lifecycle must read it again. */
const aliveChild = (): FakeChild => new FakeChild(ROOT);

/** Lets the (fully simulated) asynchronous work of `stop()` advance until `ready` holds: no real timer or I/O is involved, so this is a bounded number of turns, not a wait. */
async function until(ready: () => boolean, what: string): Promise<void> {
  for (let turn = 0; turn < 200 && !ready(); turn += 1) await new Promise<void>((resolve) => setImmediate(resolve));
  if (!ready()) throw new Error(`never reached: ${what}`);
}
/** The exit-confirmation timer that is still pending (neither fired nor cancelled). */
const pendingExitTimer = (os: FakeOs): FakeTimer | undefined => os.timers.find((t) => t.ms === EXIT_CONFIRMATION_TIMEOUT_MS && !t.fired && !t.cancelled);
const exitTimers = (os: FakeOs): FakeTimer[] => os.timers.filter((t) => t.ms === EXIT_CONFIRMATION_TIMEOUT_MS);
/** Starts stop() and captures how it ends, so a rejection is never unhandled while the test drives the timers and events. */
const settleStop = (lifecycle: EmbeddedLifecycle): Promise<unknown> => lifecycle.stop().then(() => undefined, (error: unknown) => error);

describe('EmbeddedLifecycle — H-B: the library handle of a child that exited DURING the shutdown is forgotten, whatever fails afterwards', () => {
  it('H1. the child exits during the graceful stop and the process table can no longer be read: the handle is forgotten and the ORIGINAL listing error is what comes out; the directory is kept', async () => {
    const child = aliveChild();
    const { os, handle, lifecycle } = setup({ handle: child });
    lifecycle.claimDirectory();
    os.graceful = () => {
      child.exitCode = 1;
      os.listFails = true;
    };
    await assert.rejects(lifecycle.stop(), (error: unknown) => error === os.listFailure);
    assert.equal(handle.clears, 1);
    assert.equal(handle.current, undefined);
    assert.ok(os.log.indexOf('graceful') >= 0 && os.log.indexOf('graceful') < os.log.indexOf('clear'), 'the handle is forgotten AFTER the shutdown, from a fresh read');
    assert.equal(os.removeCalls, 0);
    assert.equal(os.dirExists, true);
    assert.deepEqual(os.killAttempts, []);
  });

  it('H2. the child exits during the shutdown and a process that is not ours names the directory (DIRECTORY_IN_USE), the root never identified: the handle is forgotten, the foreign process is untouched', async () => {
    const child = aliveChild();
    const { os, handle, lifecycle } = setup({ handle: child });
    lifecycle.claimDirectory();
    os.procs.set(800, proc(800, 1, 'node', ROOT_CREATED + 10, `node watcher.js ${DIR}`));
    os.graceful = () => {
      child.exitCode = 1;
    };
    await assert.rejects(lifecycle.stop(), isShutdownError('DIRECTORY_IN_USE'));
    assert.equal(handle.clears, 1);
    assert.equal(handle.current, undefined);
    assert.deepEqual(os.killAttempts, []);
    assert.equal(os.procs.has(800), true);
    assert.equal(os.removeCalls, 0);
  });

  it('H3. the child exits during the shutdown and the port stays busy (PORT_BUSY), the root never identified: the handle is forgotten, the directory is kept', async () => {
    const child = aliveChild();
    const { os, handle, lifecycle } = setup({ handle: child });
    lifecycle.claimDirectory();
    os.portBusy = true;
    os.graceful = () => {
      child.exitCode = 1;
    };
    await assert.rejects(lifecycle.stop(), isShutdownError('PORT_BUSY'));
    assert.equal(handle.clears, 1);
    assert.equal(handle.current, undefined);
    assert.equal(os.dirExists, true);
    assert.equal(os.removeCalls, 0);
  });

  it('H4. the child exits during the shutdown and the removal fails (REMOVE_FAILED), the root never identified: the handle is forgotten, the directory is kept', async () => {
    const child = aliveChild();
    const { os, handle, lifecycle } = setup({ handle: child });
    lifecycle.claimDirectory();
    os.removeFailures = 99;
    os.graceful = () => {
      child.exitCode = 1;
    };
    await assert.rejects(lifecycle.stop(), isShutdownError('REMOVE_FAILED'));
    assert.equal(handle.clears, 1);
    assert.equal(handle.current, undefined);
    assert.equal(os.dirExists, true);
    assert.equal(os.removeCalls, DEFAULT_TIMINGS.removeAttempts);
  });

  it('H5. an IDENTIFIED root exits during the shutdown (the table agrees) and the port stays busy: the handle is forgotten ONCE', async () => {
    const child = aliveChild();
    const { os, handle, lifecycle } = setup({ handle: child });
    lifecycle.claimDirectory();
    os.procs.set(ROOT, postmaster());
    await lifecycle.identifyRoot(ROOT);
    os.portBusy = true;
    os.graceful = () => {
      os.procs.delete(ROOT);
      child.exitCode = 0;
    };
    await assert.rejects(lifecycle.stop(), isShutdownError('PORT_BUSY', false));
    assert.equal(handle.clears, 1, 'the handle is forgotten exactly once (the single reason is Node reporting the exit)');
    assert.equal(handle.current, undefined);
    assert.equal(os.dirExists, true);
  });

  it('H6. the child exits during the shutdown and an error that is not an EmbeddedShutdownError comes out afterwards: the handle is forgotten and that very error is rethrown', async () => {
    const child = aliveChild();
    const { os, handle, lifecycle } = setup({ handle: child });
    lifecycle.claimDirectory();
    const failure = new Error('the port probe failed: simulated');
    os.portError = failure;
    os.graceful = () => {
      child.exitCode = 1;
    };
    await assert.rejects(lifecycle.stop(), (error: unknown) => error === failure);
    assert.equal(handle.clears, 1);
    assert.equal(handle.current, undefined);
    assert.equal(os.removeCalls, 0);
  });

  it('H7. CONTROL — the same foreign error while the child is still alive: the handle is NOT forgotten (an open handle keeps its PID from being reused, and the library can still stop that child)', async () => {
    const child = aliveChild();
    const { os, handle, lifecycle } = setup({ handle: child });
    lifecycle.claimDirectory();
    const failure = new Error('the port probe failed: simulated');
    os.portError = failure;
    await assert.rejects(lifecycle.stop(), (error: unknown) => error === failure);
    assert.equal(handle.clears, 0);
    assert.equal(handle.current, child);
    assert.equal(os.removeCalls, 0);
  });

  it('H8. the child exits but the (lagging) process table still lists the root alive (STILL_RUNNING, rootStillAlive true): the handle is forgotten — Node itself reported the postmaster as exited', async () => {
    const child = aliveChild();
    const { os, handle, lifecycle } = setup({ handle: child });
    lifecycle.claimDirectory();
    os.procs.set(ROOT, postmaster());
    os.unkillable.add(ROOT);
    await lifecycle.identifyRoot(ROOT);
    os.graceful = () => {
      child.exitCode = 1; // the table is NOT updated: it still lists the root
    };
    await assert.rejects(lifecycle.stop(), isShutdownError('STILL_RUNNING', true));
    assert.equal(handle.clears, 1);
    assert.equal(handle.current, undefined);
    assert.equal(os.removeCalls, 0);
    assert.equal(os.dirExists, true);
  });

  it('H9. a handle already reported as exited before the shutdown is forgotten at the top and NOT a second time when the shutdown fails', async () => {
    const { os, handle, lifecycle } = setup({ handle: { pid: ROOT, exitCode: 1, signalCode: null } });
    lifecycle.claimDirectory();
    os.procs.set(ROOT, postmaster());
    await lifecycle.identifyRoot(ROOT);
    os.graceful = () => os.procs.delete(ROOT);
    os.portBusy = true;
    await assert.rejects(lifecycle.stop(), isShutdownError('PORT_BUSY', false));
    assert.equal(handle.clears, 1);
    assert.equal(os.log[0], 'list', 'identifyRoot read the table first');
    assert.equal(os.log.indexOf('clear') >= 0 && os.log.indexOf('clear') < os.log.indexOf('graceful'), true, 'forgotten before anything else of the shutdown');
  });
});

describe('EmbeddedLifecycle — H-B on the success path: only Node’s report of the exit forgets the handle (the real stop(), a simulated ChildProcess)', () => {
  it('S1. (positive control) shutdownAndRemove succeeds and the child is reported as exited: the handle is forgotten exactly once and the directory is removed', async () => {
    const child = aliveChild();
    const { os, handle, lifecycle } = setup({ handle: child });
    lifecycle.claimDirectory();
    os.graceful = () => {
      child.exitCode = 0; // the transition happens INSIDE shutdownAndRemove: the handle read at the top of stop() was still alive
    };
    await lifecycle.stop();
    assert.equal(handle.clears, 1);
    assert.equal(handle.current, undefined);
    assert.equal(os.dirExists, false);
    assert.equal(os.removeCalls, 1);
  });

  it('S2. shutdownAndRemove succeeds (the process table shows nothing alive) but Node never confirms the exit within the wait: HANDLE_STILL_ALIVE, the handle stays registered, nothing is cleared', async () => {
    const child = aliveChild();
    const { os, handle, lifecycle } = setup({ handle: child });
    lifecycle.claimDirectory();
    // child.exitCode stays null: the table has nothing of ours, Node still has a live child
    const outcome = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the exit-confirmation timer');
    pendingExitTimer(os)?.fire();
    const caught = await outcome;
    assert.ok(caught instanceof HandleStillAliveError, 'a stable, identifiable error');
    assert.equal(caught.code, 'HANDLE_STILL_ALIVE');
    assert.equal(caught.pid, ROOT);
    assert.equal(caught.waitedMs, EXIT_CONFIRMATION_TIMEOUT_MS);
    assert.match(caught.message, /reported as successful/);
    assert.equal(caught instanceof EmbeddedShutdownError, false, 'it is not a shutdown error: the shutdown itself succeeded');
    assert.equal(handle.clears, 0);
    assert.equal(handle.current, child, 'the handle stays registered');
    assert.equal(os.dirExists, false, 'the successful shutdown had already removed the directory');
    assert.equal(lifecycle.ownsDirectory, true);
  });

  it('S3. the handle is already undefined when the success path is reached (forgotten by the library or by an earlier step): nothing is cleared a second time and there is no error', async () => {
    const child = aliveChild();
    const { os, handle, lifecycle } = setup({ handle: child });
    lifecycle.claimDirectory();
    os.graceful = () => {
      handle.current = undefined; // gone without going through the lifecycle's clear()
    };
    await lifecycle.stop();
    assert.equal(handle.clears, 0, 'no duplicate clear');
    assert.equal(handle.current, undefined);
    assert.equal(os.dirExists, false);
  });

  it('S4. the process table no longer lists the root (identifyRoot was called while it was listed) and still does NOT let a handle Node reports as running be forgotten: HANDLE_STILL_ALIVE (no mutation of the production code was run to show that it detects a variant that clears because the table says gone). It does not assert the recorded creation time (private state)', async () => {
    const child = aliveChild();
    const { os, handle, lifecycle } = setup({ handle: child });
    lifecycle.claimDirectory();
    os.procs.set(ROOT, postmaster());
    await lifecycle.identifyRoot(ROOT);
    os.graceful = () => os.procs.delete(ROOT); // the table agrees the root is gone; Node does not
    const outcome = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the exit-confirmation timer');
    pendingExitTimer(os)?.fire();
    const caught = await outcome;
    assert.ok(caught instanceof HandleStillAliveError && caught.code === 'HANDLE_STILL_ALIVE' && caught.pid === ROOT);
    assert.equal(handle.clears, 0);
    assert.equal(handle.current, child);
  });

  it('S5. (positive control) the root is gone from the table and Node reports the exit, with and without identifyRoot having been called: the handle is forgotten once in both, on Node’s report alone (a successful shutdown carries no rootStillAlive, so this cannot detect a dependency on it; that is H8 on the failure path)', async () => {
    for (const identified of [true, false]) {
      const child = aliveChild();
      const { os, handle, lifecycle } = setup({ handle: child });
      lifecycle.claimDirectory();
      os.procs.set(ROOT, postmaster());
      if (identified) await lifecycle.identifyRoot(ROOT);
      os.graceful = () => {
        os.procs.delete(ROOT);
        child.exitCode = 1;
      };
      await lifecycle.stop();
      assert.equal(handle.clears, 1, `identified: ${String(identified)}`);
      assert.equal(handle.current, undefined);
      assert.equal(os.dirExists, false);
    }
  });
});

/** A claimed lifecycle whose library handle is a live simulated child. */
function liveRun(): { child: FakeChild; os: FakeOs; handle: FakeHandle; lifecycle: EmbeddedLifecycle } {
  const child = aliveChild();
  const run = setup({ handle: child });
  run.lifecycle.claimDirectory();
  return { child, ...run };
}

describe('EmbeddedLifecycle — H-B (d): the persistent exit listener', () => {
  it('L1. ONE listener is installed on the very handle (identifyRoot) and a later stop() does not duplicate it; the exit that confirms the wait removes it', async () => {
    const { child, os, lifecycle } = liveRun();
    os.procs.set(ROOT, postmaster());
    await lifecycle.identifyRoot(ROOT);
    assert.equal(child.listenerCount, 1);
    os.graceful = () => os.procs.delete(ROOT);
    const outcome = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the exit-confirmation timer');
    assert.equal(child.listenerCount, 1, 'still one: the same handle is never observed twice');
    child.emitExit(0);
    assert.equal(await outcome, undefined);
    assert.equal(child.listenerCount, 0);
  });

  it('L2. a handle that already exited gets no listener', async () => {
    const child = aliveChild();
    child.exitCode = 1;
    const { os, lifecycle } = setup({ handle: child });
    lifecycle.claimDirectory();
    os.procs.set(ROOT, postmaster());
    await lifecycle.identifyRoot(ROOT);
    assert.equal(child.listenerCount, 0);
  });

  it('L3. the listener is in place BEFORE the first await of identifyRoot: an exit delivered inside the process listing releases the handle', async () => {
    const { child, os, handle, lifecycle } = liveRun();
    os.duringList = () => child.emitExit(1);
    await lifecycle.identifyRoot(ROOT);
    assert.equal(handle.clears, 1);
    assert.equal(handle.current, undefined);
    assert.equal(child.listenerCount, 0);
  });

  it('L5. identifyRoot with a handle that cannot be observed (no `once`) installs nothing and does not fail', async () => {
    const plain = { pid: ROOT, exitCode: null, signalCode: null };
    const { os, handle, lifecycle } = setup({ handle: plain });
    lifecycle.claimDirectory();
    os.procs.set(ROOT, postmaster());
    await lifecycle.identifyRoot(ROOT);
    assert.equal(handle.current, plain);
    assert.equal(handle.clears, 0);
  });

  it('L4. a late exit of an OLD handle never clears a newer one the library holds', async () => {
    const { child: old, os, handle, lifecycle } = liveRun();
    os.procs.set(ROOT, postmaster());
    await lifecycle.identifyRoot(ROOT);
    const fresh = new FakeChild(2000);
    handle.current = fresh; // the library now holds another child
    old.emitExit(1);
    assert.equal(handle.current, fresh);
    assert.equal(handle.clears, 0);
  });
});

describe('EmbeddedLifecycle — H-B (d): the bounded wait on the success path (real stop(), simulated ChildProcess and timer)', () => {
  it('R1. the child is already reported as exited when the shutdown ends: no wait at all (no timer is even requested), the handle is forgotten once', async () => {
    const { child, os, handle, lifecycle } = liveRun();
    os.graceful = () => {
      child.exitCode = 0; // state only, no event: nobody had to wait
    };
    await lifecycle.stop();
    assert.equal(exitTimers(os).length, 0);
    assert.equal(handle.clears, 1);
    assert.equal(handle.current, undefined);
    assert.equal(lifecycle.stopState, 'removed');
  });

  it('R2. the table says the root is gone, Node has not reported it yet, and the exit arrives BEFORE the timeout: success, the handle is forgotten exactly once', async () => {
    const { child, os, handle, lifecycle } = liveRun();
    os.procs.set(ROOT, postmaster());
    await lifecycle.identifyRoot(ROOT);
    os.graceful = () => os.procs.delete(ROOT);
    const outcome = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the exit-confirmation timer');
    assert.equal(handle.clears, 0, 'the table alone never forgets the handle');
    child.emitExit(0);
    assert.equal(await outcome, undefined);
    assert.equal(handle.clears, 1);
    assert.equal(handle.current, undefined);
    assert.equal(os.dirExists, false);
    assert.equal(lifecycle.stopState, 'removed');
  });

  it('R3. the exit is delivered during an await INSIDE the shutdown (the port probe): the listener does not lose it — the handle is forgotten before the removal and nothing is waited for', async () => {
    const { child, os, handle, lifecycle } = liveRun();
    os.duringPortProbe = () => child.emitExit(1);
    await lifecycle.stop();
    assert.equal(handle.clears, 1);
    assert.ok(os.log.indexOf('clear') >= 0 && os.log.indexOf('clear') < os.log.indexOf('remove'), 'forgotten when the exit arrived, not at the end');
    assert.equal(exitTimers(os).length, 0);
    assert.equal(child.listenerCount, 0);
  });

  it('R4. no exit within the timeout: HANDLE_STILL_ALIVE saying so, the handle and the listener are kept, nothing is killed, the timer is cancelled', async () => {
    const { child, os, handle, lifecycle } = liveRun();
    const outcome = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the exit-confirmation timer');
    const timer = pendingExitTimer(os);
    assert.equal(timer?.ms, 5000, 'the approved timeout');
    timer?.fire();
    const caught = await outcome;
    assert.ok(caught instanceof HandleStillAliveError);
    assert.equal(caught.waitedMs, 5000);
    assert.match(caught.message, /within 5000 ms/);
    assert.equal(handle.clears, 0);
    assert.equal(handle.current, child);
    assert.equal(child.listenerCount, 1, 'kept: a later exit can still release the handle');
    assert.equal(timer?.fired, true, 'the timeout happened');
    assert.equal(os.timers.filter((t) => !t.fired && !t.cancelled).length, 0, 'no timer is left pending');
    assert.deepEqual(os.killAttempts, [], 'nothing is killed');
    assert.equal(lifecycle.stopState, 'removed-handle-pending');
    assert.equal(os.dirExists, false);
  });

  it('R5. an exit AFTER the timeout: the kept listener forgets that very handle, once', async () => {
    const { child, os, handle, lifecycle } = liveRun();
    const outcome = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the exit-confirmation timer');
    pendingExitTimer(os)?.fire();
    assert.ok((await outcome) instanceof HandleStillAliveError);
    child.emitExit(0);
    assert.equal(handle.clears, 1);
    assert.equal(handle.current, undefined);
    assert.equal(child.listenerCount, 0);
  });

  it('R6. the exit arrives before the timeout: the timer is cancelled (never fired) and nothing is left pending', async () => {
    const { child, os, lifecycle } = liveRun();
    const outcome = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the exit-confirmation timer');
    child.emitExit(0);
    assert.equal(await outcome, undefined);
    const timers = exitTimers(os);
    assert.equal(timers.length, 1);
    assert.equal(timers[0]?.cancelled, true);
    assert.equal(timers[0]?.fired, false);
    assert.equal(pendingExitTimer(os), undefined);
    assert.equal(child.listenerCount, 0);
    assert.equal(os.timers.filter((t) => !t.cancelled && !t.fired).length, 0, 'no timer of any kind is left pending');
  });

  it('R13. a live handle that cannot be observed (no `once`) is not waited for blindly: HANDLE_STILL_ALIVE at once, saying its exit cannot be observed', async () => {
    const plain = { pid: ROOT, exitCode: null, signalCode: null };
    const { os, handle, lifecycle } = setup({ handle: plain });
    lifecycle.claimDirectory();
    await assert.rejects(lifecycle.stop(), (error: unknown) => error instanceof HandleStillAliveError && error.waitedMs === 0 && /cannot be observed/.test(error.message));
    assert.equal(exitTimers(os).length, 0);
    assert.equal(handle.current, plain);
    assert.equal(handle.clears, 0);
  });
});

describe('EmbeddedLifecycle — H-B (d): a failed shutdown keeps its error and never waits', () => {
  it('F1. PORT_BUSY with a live child: the original error comes out at once (no wait, no timer), the handle is kept, and a LATER exit still releases it through the listener', async () => {
    const { child, os, handle, lifecycle } = liveRun();
    os.portBusy = true;
    await assert.rejects(lifecycle.stop(), isShutdownError('PORT_BUSY'));
    assert.equal(exitTimers(os).length, 0);
    assert.equal(handle.clears, 0);
    assert.equal(lifecycle.stopState, 'kept');
    assert.equal(child.listenerCount, 1);
    child.emitExit(1);
    assert.equal(handle.clears, 1);
    assert.equal(handle.current, undefined);
  });

  it('F3. the child exits DURING a shutdown that then FAILS (an event, not just a state): the listener forgets the handle once, the original error comes out, no wait', async () => {
    const { child, os, handle, lifecycle } = liveRun();
    os.portBusy = true;
    os.duringPortProbe = () => {
      os.duringPortProbe = undefined;
      child.emitExit(1);
    };
    await assert.rejects(lifecycle.stop(), isShutdownError('PORT_BUSY'));
    assert.equal(handle.clears, 1, 'once: the listener, not a second clear from the re-read');
    assert.equal(handle.current, undefined);
    assert.equal(child.listenerCount, 0);
    assert.equal(exitTimers(os).length, 0);
  });

  it('F4. the library replaces its handle while a failed shutdown is in flight: the listener moves to the new child and the old one keeps none', async () => {
    const { child: old, os, handle, lifecycle } = liveRun();
    const fresh = new FakeChild(2000);
    os.portBusy = true;
    os.duringPortProbe = () => {
      os.duringPortProbe = undefined;
      handle.current = fresh;
    };
    await assert.rejects(lifecycle.stop(), isShutdownError('PORT_BUSY'));
    assert.equal(old.listenerCount, 0, 'the old handle is no longer observed');
    assert.equal(fresh.listenerCount, 1);
    assert.equal(handle.current, fresh);
    assert.equal(handle.clears, 0);
    old.emitExit(1); // a late event of the old child
    assert.equal(handle.current, fresh, 'the newer handle is untouched');
    fresh.emitExit(0);
    assert.equal(handle.current, undefined);
    assert.equal(handle.clears, 1);
  });

  it('F2. an error that is not an EmbeddedShutdownError with a live child: that very error is rethrown, no timer is requested', async () => {
    const { os, lifecycle } = liveRun();
    const failure = new Error('the port probe failed: simulated');
    os.portError = failure;
    await assert.rejects(lifecycle.stop(), (error: unknown) => error === failure);
    assert.equal(exitTimers(os).length, 0);
  });
});

describe('EmbeddedLifecycle — H-B (d): stop() is idempotent (states claimed → stopping → removed | kept | removed-handle-pending)', () => {
  it('I1. a second stop() after `removed` repeats nothing: no listing, no graceful request, no kill, no removal', async () => {
    const { child, os, lifecycle } = liveRun();
    os.graceful = () => {
      child.exitCode = 0;
    };
    await lifecycle.stop();
    assert.equal(lifecycle.stopState, 'removed');
    const logged = os.log.length;
    const removals = os.removeCalls;
    await lifecycle.stop();
    assert.equal(os.log.length, logged);
    assert.equal(os.removeCalls, removals);
    assert.deepEqual(os.killAttempts, []);
    assert.equal(lifecycle.stopState, 'removed');
  });

  it('I2. a stale stop() after `removed` does not touch the server or the directory that a LATER run created at the same path', async () => {
    const { child, os, lifecycle } = liveRun();
    os.graceful = () => {
      child.exitCode = 0;
    };
    await lifecycle.stop();
    const next = runOn(os);
    next.lifecycle.claimDirectory(); // the directory was free again: another run took it
    os.procs.set(2000, proc(2000, 1, 'postgres', 5_000_000, `"postgres.exe" -D ${DIR} -p ${String(PORT)}`));
    const logged = os.log.length;
    await lifecycle.stop();
    assert.equal(os.log.length, logged, 'nothing was listed, asked to stop or removed');
    assert.deepEqual(os.killAttempts, []);
    assert.equal(os.procs.has(2000), true);
    assert.equal(os.dirExists, true);
    assert.equal(os.removeCalls, 1, 'only the first run removed anything');
  });

  it('I3. a second stop() after `removed-handle-pending` does not run the shutdown again: it waits again and reports the same kind of error when the time runs out', async () => {
    const { child, os, handle, lifecycle } = liveRun();
    const first = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the first exit-confirmation timer');
    pendingExitTimer(os)?.fire();
    const firstError = await first;
    assert.ok(firstError instanceof HandleStillAliveError);
    assert.equal(lifecycle.stopState, 'removed-handle-pending');
    const logged = os.log.length;
    const removals = os.removeCalls;
    const second = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the second exit-confirmation timer');
    pendingExitTimer(os)?.fire();
    const secondError = await second;
    assert.ok(secondError instanceof HandleStillAliveError);
    assert.notEqual(secondError, firstError, 'a fresh report, not the stale object');
    assert.equal(secondError.waitedMs, 5000);
    assert.equal(os.log.length, logged, 'no listing, graceful request or removal');
    assert.equal(os.removeCalls, removals);
    assert.deepEqual(os.killAttempts, []);
    assert.equal(exitTimers(os).length, 2);
    assert.equal(handle.current, child);
    assert.equal(child.listenerCount, 1, 'still exactly one listener');
  });

  it('I4. a second stop() after `removed-handle-pending` succeeds when the exit arrives while it waits', async () => {
    const { child, os, handle, lifecycle } = liveRun();
    const first = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the first exit-confirmation timer');
    pendingExitTimer(os)?.fire();
    assert.ok((await first) instanceof HandleStillAliveError);
    const logged = os.log.length;
    const second = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the second exit-confirmation timer');
    child.emitExit(0);
    assert.equal(await second, undefined);
    assert.equal(lifecycle.stopState, 'removed');
    assert.equal(handle.clears, 1);
    assert.equal(os.log.filter((entry) => entry === 'graceful').length, 1, 'the shutdown ran once');
    assert.deepEqual(
      os.log.slice(logged).filter((entry) => entry !== 'clear'),
      [],
      'the second call listed, requested and removed nothing; the only new entry is the handle being forgotten',
    );
  });

  it('I10. a second stop() from `removed-handle-pending` whose handle was forgotten meanwhile (by someone else) completes without a shutdown and without a wait', async () => {
    const { os, handle, lifecycle } = liveRun();
    const first = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the exit-confirmation timer');
    pendingExitTimer(os)?.fire();
    assert.ok((await first) instanceof HandleStillAliveError);
    handle.current = undefined; // forgotten without going through the lifecycle
    const timersBefore = os.timers.length;
    const removals = os.removeCalls;
    await lifecycle.stop();
    assert.equal(lifecycle.stopState, 'removed');
    assert.equal(os.timers.length, timersBefore, 'no new timer');
    assert.equal(os.removeCalls, removals);
    assert.equal(handle.clears, 0, 'forgotten by someone else: this module clears nothing');
  });

  it('I5. `kept` is terminal: after a failed stop() a second call rejects with the SAME preserved error, even though the cause is gone, and repeats nothing', async () => {
    const { os, lifecycle } = setup();
    lifecycle.claimDirectory();
    os.removeFailures = 99;
    const first = await settleStop(lifecycle);
    assert.ok(first instanceof EmbeddedShutdownError && first.code === 'REMOVE_FAILED');
    assert.equal(lifecycle.stopState, 'kept');
    assert.equal(os.dirExists, true);
    const logged = os.log.length;
    const removals = os.removeCalls;
    os.removeFailures = 0; // the cause is gone: nothing in the fake would stop a retry from succeeding, so only the lifecycle can refuse it
    const second = await settleStop(lifecycle);
    assert.strictEqual(second, first, 'the preserved error, not a new one');
    assert.equal(os.log.length, logged, 'no listing, graceful request, removal or handle change');
    assert.equal(os.removeCalls, removals);
    assert.deepEqual(os.killAttempts, []);
    assert.equal(os.dirExists, true, 'the directory is still kept');
    assert.equal(lifecycle.stopState, 'kept');
    assert.equal(lifecycle.ownsDirectory, true, 'the original claim is neither released nor falsified');
  });

  it('I6. a second stop() from `kept` does not look at a foreign process that names the directory, nor list the process table, nor end anything', async () => {
    const { os, lifecycle } = setup();
    lifecycle.claimDirectory();
    os.portBusy = true;
    const first = await settleStop(lifecycle);
    assert.ok(first instanceof EmbeddedShutdownError && first.code === 'PORT_BUSY');
    assert.equal(lifecycle.stopState, 'kept');
    os.portBusy = false;
    os.procs.set(800, proc(800, 1, 'postgres', ROOT_CREATED + 10, `"postgres.exe" -D ${DIR}`));
    const logged = os.log.length;
    assert.strictEqual(await settleStop(lifecycle), first);
    assert.equal(os.log.length, logged, 'the process table was not even read');
    assert.deepEqual(os.killAttempts, []);
    assert.equal(os.procs.has(800), true);
    assert.equal(os.removeCalls, 0);
    assert.equal(os.dirExists, true);
  });

  it('I11. THE scenario: the directory is deleted by hand and claimed by ANOTHER run; a stale stop() from `kept` neither stops, ends nor removes anything of it', async () => {
    const { os, lifecycle } = setup();
    lifecycle.claimDirectory();
    os.portBusy = true;
    const first = await settleStop(lifecycle);
    assert.ok(first instanceof EmbeddedShutdownError && first.code === 'PORT_BUSY');
    os.portBusy = false;
    os.dirExists = false; // somebody deleted the directory by hand…
    const other = runOn(os);
    other.lifecycle.claimDirectory(); // …and another run claimed the same path
    os.procs.set(2000, proc(2000, 1, 'postgres', 5_000_000, `"postgres.exe" -D ${DIR} -p ${String(PORT)}`)); // its server
    const logged = os.log.length;
    assert.strictEqual(await settleStop(lifecycle), first);
    assert.equal(os.log.length, logged, 'no listing, no pg_ctl, no removal');
    assert.deepEqual(os.killAttempts, []);
    assert.equal(os.procs.has(2000), true, "the other run's server is untouched");
    assert.equal(os.dirExists, true, "the other run's directory is untouched");
    assert.equal(os.removeCalls, 0);
    assert.equal(other.lifecycle.stopState, 'claimed');
  });

  it('I7. two concurrent stop() calls share the operation in flight: the same promise, one shutdown, one removal', async () => {
    const { os, lifecycle } = setup();
    lifecycle.claimDirectory();
    const a = lifecycle.stop();
    const b = lifecycle.stop();
    assert.strictEqual(a, b);
    assert.equal(lifecycle.stopState, 'stopping');
    await Promise.all([a, b]);
    assert.equal(os.log.filter((entry) => entry === 'graceful').length, 1);
    assert.equal(os.removeCalls, 1);
    assert.equal(lifecycle.stopState, 'removed');
  });

  it('I8. a second call made while the first is WAITING for the exit shares it: both get the same error, one shutdown', async () => {
    const { os, lifecycle } = liveRun();
    const first = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the exit-confirmation timer');
    const second = settleStop(lifecycle);
    pendingExitTimer(os)?.fire();
    const [a, b] = await Promise.all([first, second]);
    assert.ok(a instanceof HandleStillAliveError);
    assert.strictEqual(a, b);
    assert.equal(os.log.filter((entry) => entry === 'graceful').length, 1);
    assert.equal(exitTimers(os).length, 1);
  });

  it('I9. a failed first call releases the in-flight record and leaves `kept`: the next call is answered from the preserved error, not by running again', async () => {
    const { os, lifecycle } = setup();
    lifecycle.claimDirectory();
    os.listFails = true;
    await assert.rejects(lifecycle.stop(), (error: unknown) => error === os.listFailure);
    assert.equal(lifecycle.stopState, 'kept');
    os.listFails = false;
    const logged = os.log.length;
    await assert.rejects(lifecycle.stop(), (error: unknown) => error === os.listFailure);
    assert.equal(os.log.length, logged);
    assert.equal(os.removeCalls, 0);
  });

  it('I12. two concurrent calls that FAIL share the failure, and a call after it gets the same preserved error', async () => {
    const { os, lifecycle } = setup();
    lifecycle.claimDirectory();
    os.portBusy = true;
    const a = settleStop(lifecycle);
    const b = settleStop(lifecycle);
    const [first, second] = await Promise.all([a, b]);
    assert.ok(first instanceof EmbeddedShutdownError && first.code === 'PORT_BUSY');
    assert.strictEqual(second, first);
    assert.strictEqual(await settleStop(lifecycle), first);
    assert.equal(os.log.filter((entry) => entry === 'graceful').length, 1, 'one shutdown for all three calls');
  });
});

describe('EmbeddedLifecycle — H-B closure: handle replaced or forgotten during the wait (H-6), and events delivered in a LATER tick (simulated loop; no real process, no real timer)', () => {
  /** Fires the exit-confirmation timer the way a REAL one behaves: a timer that was cancelled never fires. */
  const expire = (timer: FakeTimer | undefined): (() => void) => () => {
    if (timer !== undefined && !timer.cancelled) timer.fire();
  };

  it('J1. (H-6, P3) the library replaces A by a live B while stop() waits and A exits: NOT `removed`; B is neither cleared nor forgotten; B is now observed and A is not', async () => {
    const { child: a, os, handle, lifecycle } = liveRun();
    const b = new FakeChild(2000);
    const loop = new FakeLoop();
    const outcome = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the exit-confirmation timer');
    handle.current = b; // replaced while waiting
    loop.schedule(() => a.emitExit(0));
    await loop.flush();
    const caught = await outcome;
    assert.ok(caught instanceof HandleStillAliveError);
    assert.equal(caught.pid, 2000, 'the error is about the CURRENT handle, not about A');
    assert.match(caught.message, /replaced its process handle/);
    assert.equal(handle.current, b, 'the exit of A did not clear B');
    assert.equal(handle.clears, 0);
    assert.equal(lifecycle.stopState, 'removed-handle-pending');
    assert.equal(a.listenerCount, 0, 'A is no longer observed (retired by production code: this fake never self-removes)');
    assert.equal(b.listenerCount, 1, 'B is observed now');
    assert.equal(os.timers.filter((t) => !t.cancelled && !t.fired).length, 0, 'no timer left pending');
    // B finally exits: its OWN exit releases it, and a later stop() completes
    loop.schedule(() => b.emitExit(0));
    await loop.flush();
    assert.equal(handle.current, undefined);
    assert.equal(handle.clears, 1);
    assert.equal(b.listenerCount, 0);
    await lifecycle.stop();
    assert.equal(lifecycle.stopState, 'removed');
  });

  it('J2. the replacement B itself already reports an exit: B is forgotten on ITS OWN state, once, and the stop completes', async () => {
    const { child: a, os, handle, lifecycle } = liveRun();
    const b = new FakeChild(2000);
    b.exitCode = 3;
    const loop = new FakeLoop();
    const outcome = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the exit-confirmation timer');
    handle.current = b;
    loop.schedule(() => a.emitExit(0));
    await loop.flush();
    assert.equal(await outcome, undefined);
    assert.equal(handle.clears, 1);
    assert.equal(handle.current, undefined);
    assert.equal(lifecycle.stopState, 'removed');
  });

  it('J3. (P4) the handle is forgotten by someone else while stop() waits, and then A exits: the stop completes without a clear of its own, and the listener is really retired', async () => {
    const { child, os, handle, lifecycle } = liveRun();
    const loop = new FakeLoop();
    const outcome = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the exit-confirmation timer');
    handle.current = undefined; // the library forgot it (its own stop())
    loop.schedule(() => child.emitExit(0));
    await loop.flush();
    assert.equal(await outcome, undefined);
    assert.equal(handle.clears, 0, 'nothing to clear: this module did not touch it');
    assert.equal(child.listenerCount, 0);
    assert.ok(child.removeCalls >= 1, 'the production code asked for the removal (the fake would have kept the listener)');
    assert.equal(lifecycle.stopState, 'removed');
  });

  it('J4. (P4) the handle is forgotten by someone else and the timeout expires first: that is a completion, not an error, and the listener is retired', async () => {
    const { child, os, handle, lifecycle } = liveRun();
    const loop = new FakeLoop();
    const outcome = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the exit-confirmation timer');
    handle.current = undefined;
    loop.schedule(expire(pendingExitTimer(os)));
    await loop.flush();
    assert.equal(await outcome, undefined);
    assert.equal(handle.clears, 0);
    assert.equal(child.listenerCount, 0);
    assert.ok(child.removeCalls >= 1);
    assert.equal(lifecycle.stopState, 'removed');
  });

  it('J5. (P1) the timeout is delivered and rejects BEFORE the exit; the exit emitted later is not delivered until the loop runs it, and then releases the handle once', async () => {
    const { child, os, handle, lifecycle } = liveRun();
    const loop = new FakeLoop();
    let settled = false;
    const outcome = settleStop(lifecycle).then((result) => {
      settled = true;
      return result;
    });
    await until(() => pendingExitTimer(os) !== undefined, 'the exit-confirmation timer');
    const timer = pendingExitTimer(os);
    loop.schedule(expire(timer)); // timeout: expired, callback queued
    assert.equal(settled, false);
    assert.equal(timer?.fired, false, 'queued is not delivered');
    await loop.flush();
    assert.ok((await outcome) instanceof HandleStillAliveError);
    assert.equal(settled, true);
    assert.equal(timer?.fired, true);
    assert.equal(os.timers.filter((t) => !t.fired && !t.cancelled).length, 0, 'no timer is left pending');
    assert.equal(handle.current, child, 'rejected with the handle kept');
    assert.equal(child.listenerCount, 1);
    loop.schedule(() => child.emitExit(0)); // emitted by the child, NOT delivered yet
    assert.equal(loop.queued, 1);
    assert.equal(child.exitCode, null, 'nothing happened before the loop delivers it');
    assert.equal(handle.current, child);
    await loop.flush();
    assert.equal(child.exitCode, 0);
    assert.equal(handle.current, undefined);
    assert.equal(handle.clears, 1, 'released exactly once');
    assert.equal(child.listenerCount, 0);
    assert.equal(lifecycle.stopState, 'removed-handle-pending', 'lazy: the state is reconciled by the next stop()');
    await lifecycle.stop();
    assert.equal(lifecycle.stopState, 'removed');
    assert.equal(handle.clears, 1);
  });

  it('J6. (P2) the exit is delivered BEFORE the timeout in the same window: success; the timer is cancelled and never fires; one clear', async () => {
    const { child, os, handle, lifecycle } = liveRun();
    const loop = new FakeLoop();
    const outcome = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the exit-confirmation timer');
    const timer = pendingExitTimer(os);
    loop.schedule(() => child.emitExit(0));
    loop.schedule(expire(timer));
    await loop.flush();
    assert.equal(await outcome, undefined);
    assert.equal(timer?.cancelled, true);
    assert.equal(timer?.fired, false, 'a cancelled timer does not fire');
    assert.equal(handle.clears, 1);
    assert.equal(child.listenerCount, 0);
    assert.equal(lifecycle.stopState, 'removed');
  });

  it('J7. (P2) the timeout is delivered BEFORE the exit in the same window: HANDLE_STILL_ALIVE first, then the exit releases the handle once, with no second error', async () => {
    const { child, os, handle, lifecycle } = liveRun();
    const loop = new FakeLoop();
    const outcome = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the exit-confirmation timer');
    loop.schedule(expire(pendingExitTimer(os)));
    loop.schedule(() => child.emitExit(0));
    await loop.flush();
    assert.ok((await outcome) instanceof HandleStillAliveError);
    assert.equal(handle.clears, 1);
    assert.equal(handle.current, undefined);
    assert.equal(child.listenerCount, 0);
    assert.equal(lifecycle.stopState, 'removed-handle-pending');
  });

  it('J8. (P6) an exit that is only a STATE (no event) forgets the handle and the production code retires the listener itself (the fake never removes it)', async () => {
    const { child, os, handle, lifecycle } = liveRun();
    os.procs.set(ROOT, postmaster());
    await lifecycle.identifyRoot(ROOT);
    assert.equal(child.listenerCount, 1);
    os.graceful = () => {
      os.procs.delete(ROOT);
      child.exitCode = 0; // state only: no event is ever emitted
    };
    await lifecycle.stop();
    assert.equal(handle.clears, 1);
    assert.equal(child.listenerCount, 0);
    assert.equal(child.removeCalls, 1, 'removed explicitly, exactly once');
  });

  it('J9. (P6) when the exit event IS delivered, production code retires the listener explicitly instead of relying on `once` (the fake does not self-remove)', async () => {
    const { child, os, lifecycle } = liveRun();
    const loop = new FakeLoop();
    const outcome = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the exit-confirmation timer');
    loop.schedule(() => child.emitExit(0));
    await loop.flush();
    assert.equal(await outcome, undefined);
    assert.equal(child.listenerCount, 0);
    assert.ok(child.removeCalls >= 1);
  });

  it('J10. (P5) after HANDLE_STILL_ALIVE recoveryHint() still names the directory, the port and the PID of the postmaster, and gives no destructive instruction (its wording about the directory is NOT asserted: it is a separate pending unit)', async () => {
    const { os, lifecycle } = liveRun();
    const outcome = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the exit-confirmation timer');
    pendingExitTimer(os)?.fire();
    assert.ok((await outcome) instanceof HandleStillAliveError);
    const hint = lifecycle.recoveryHint();
    assert.ok(hint.includes(DIR));
    assert.match(hint, /port 55481/);
    assert.match(hint, /postmaster PID 1000/);
    assert.doesNotMatch(hint, /\b(taskkill|Remove-Item|rm -rf|kill)\b/i);
  });

  it('J11. the library replaces A by a live B and the timeout expires with A STILL alive: the error is about B, the listener moves from A to B, and a later stop() really waits for B without a second shutdown', async () => {
    const { child: a, os, handle, lifecycle } = liveRun();
    const b = new FakeChild(2000);
    const loop = new FakeLoop();
    const outcome = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the exit-confirmation timer');
    handle.current = b;
    loop.schedule(expire(pendingExitTimer(os)));
    await loop.flush();
    const caught = await outcome;
    assert.ok(caught instanceof HandleStillAliveError);
    assert.equal(caught.pid, 2000);
    assert.match(caught.message, /replaced its process handle/);
    assert.equal(a.listenerCount, 0, 'the listener left A (the production code retired it: this fake never self-removes)');
    assert.equal(b.listenerCount, 1);
    assert.equal(handle.current, b);
    assert.equal(handle.clears, 0);
    const logged = os.log.length;
    const second = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the second exit-confirmation timer');
    loop.schedule(() => b.emitExit(0));
    await loop.flush();
    assert.equal(await second, undefined);
    assert.equal(lifecycle.stopState, 'removed');
    assert.equal(handle.clears, 1);
    assert.equal(os.log.filter((entry) => entry === 'graceful').length, 1, 'one shutdown in total');
    assert.deepEqual(
      os.log.slice(logged).filter((entry) => entry !== 'clear'),
      [],
    );
  });

  it('J12. the exit-confirmation timer cannot be created: that error comes out, no waiter is left behind, and a later exit still releases the handle once', async () => {
    const { child, os, handle, lifecycle } = liveRun();
    os.timerFailsAt = EXIT_CONFIRMATION_TIMEOUT_MS;
    const caught = await settleStop(lifecycle);
    assert.ok(caught instanceof Error && /could not be created/.test(caught.message));
    assert.equal(lifecycle.stopState, 'removed-handle-pending');
    assert.equal(handle.current, child);
    child.emitExit(0);
    assert.equal(handle.clears, 1);
    assert.equal(handle.current, undefined);
  });

  it('J13. a failing bookkeeping read inside the failure path never replaces the ORIGINAL error: PORT_BUSY comes out and the state is `kept`', async () => {
    const { os, handle, lifecycle } = liveRun();
    os.portBusy = true;
    os.duringPortProbe = () => {
      os.duringPortProbe = undefined;
      handle.throwOnRead = new Error('the accessor failed: simulated');
    };
    const caught = await settleStop(lifecycle);
    assert.ok(caught instanceof EmbeddedShutdownError && caught.code === 'PORT_BUSY');
    assert.equal(lifecycle.stopState, 'kept');
  });

  it('J14. with an emitter that behaves like a real `once` (removes the listener itself) the explicit removal is harmless: one clear, no listener, no error', async () => {
    const child = new FakeChild(ROOT, true);
    const { os, handle, lifecycle } = setup({ handle: child });
    lifecycle.claimDirectory();
    const loop = new FakeLoop();
    const outcome = settleStop(lifecycle);
    await until(() => pendingExitTimer(os) !== undefined, 'the exit-confirmation timer');
    loop.schedule(() => child.emitExit(0));
    await loop.flush();
    assert.equal(await outcome, undefined);
    assert.equal(handle.clears, 1);
    assert.equal(child.listenerCount, 0);
    assert.equal(lifecycle.stopState, 'removed');
  });
});

describe('EmbeddedLifecycle — the success path and the recognition of the root', () => {
  it('a postmaster recorded with its creation time is recognised by PID + time even when its command line is hidden, and is ended individually if it ignores the graceful stop', async () => {
    const child = aliveChild();
    const { os, handle, lifecycle } = setup({ handle: child });
    lifecycle.claimDirectory();
    os.procs.set(ROOT, postmaster('')); // command line not readable
    os.onKilled = () => {
      child.exitCode = 1; // Node reports the exit of the child that was ended
    };
    await lifecycle.identifyRoot(ROOT);
    await lifecycle.stop();
    assert.deepEqual(os.killAttempts, [ROOT]);
    assert.equal(os.procs.size, 0);
    assert.equal(os.dirExists, false);
    assert.equal(handle.current, undefined, 'the shutdown succeeded and Node reports the exit: the library handle is forgotten');
  });

  it('a verified stop of a running server whose exit Node reports forgets the handle and removes the directory, in the order stop → verify → remove → forget', async () => {
    const child = aliveChild();
    const { os, handle, lifecycle } = setup({ handle: child });
    lifecycle.claimDirectory();
    os.procs.set(ROOT, postmaster());
    os.procs.set(ROOT + 1, proc(ROOT + 1, ROOT, 'postgres', ROOT_CREATED + 10, '"postgres.exe" --forkbackend 1'));
    os.graceful = () => {
      os.procs.delete(ROOT);
      os.procs.delete(ROOT + 1);
      child.exitCode = 0; // Node reports the exit of the postmaster
    };
    await lifecycle.identifyRoot(ROOT);
    await lifecycle.stop();
    assert.equal(os.dirExists, false);
    assert.ok(os.log.indexOf('graceful') >= 0 && os.log.indexOf('graceful') < os.log.indexOf('remove'));
    assert.ok(os.log.indexOf('remove') >= 0 && os.log.indexOf('remove') < os.log.lastIndexOf('clear'));
    assert.equal(handle.current, undefined);
    assert.deepEqual(os.killAttempts, []);
  });

  it('a process of another PostgreSQL server (it names another directory; the baseline itself is covered by tests 9 and 9b) is neither claimed nor ended', async () => {
    const dev = proc(500, 1, 'postgres', 100, `"postgres.exe" -D ${OTHER_DIR} -p 55432`);
    const { os, lifecycle } = setup({ baseline: new Set([keyOf(dev)]) });
    lifecycle.claimDirectory();
    os.procs.set(500, dev);
    await lifecycle.stop();
    assert.deepEqual(os.killAttempts, []);
    assert.equal(os.procs.has(500), true);
    assert.equal(os.dirExists, false);
  });
});

describe('createRealShutdownOs().createDirectoryExclusive — the REAL mkdir, on a directory this test creates inside the system temp directory and removes itself (UA-03)', () => {
  const realOs = createRealShutdownOs({ env: {}, gracefulStop: async () => ({ attempted: false, detail: '' }), removeDirectory: () => undefined });
  /** Runs `work` in a fresh directory of the system temp directory; only that directory is ever removed. */
  const inTemp = (work: (root: string) => void): void => {
    const root = mkdtempSync(path.join(tmpdir(), 'pgv-claim-'));
    try {
      work(root);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };

  it('a new path is created (empty, non-recursively) and the same path again is reported as existing, never adopted', () => {
    inTemp((root) => {
      const dir = path.join(root, '.verify-pgdata');
      assert.equal(realOs.createDirectoryExclusive(dir), 'created');
      assert.equal(existsSync(dir), true);
      assert.deepEqual(readdirSync(dir), []);
      assert.equal(realOs.createDirectoryExclusive(dir), 'exists');
    });
  });

  it('a FILE with that name is reported as existing and is left intact', () => {
    inTemp((root) => {
      const file = path.join(root, '.verify-pgdata');
      writeFileSync(file, 'not a directory');
      assert.equal(realOs.createDirectoryExclusive(file), 'exists');
      assert.equal(readFileSync(file, 'utf8'), 'not a directory');
    });
  });

  it('a BROKEN link (or junction) with that name is reported as existing and mkdir does not follow it to create its target — skipped when the platform will not create one', (t) => {
    inTemp((root) => {
      const link = path.join(root, '.verify-pgdata');
      const target = path.join(root, 'no-such-target');
      try {
        symlinkSync(target, link, 'junction');
      } catch {
        try {
          symlinkSync(target, link);
        } catch {
          t.skip('this environment cannot create a symbolic link');
          return;
        }
      }
      assert.equal(existsSync(link), false, 'precondition: the link is broken');
      assert.equal(realOs.createDirectoryExclusive(link), 'exists');
      assert.equal(existsSync(target), false, 'the target of the link was not created');
    });
  });

  it('a missing PARENT propagates ENOENT (the call is not recursive: nothing is created, nothing is reported as acquired)', () => {
    inTemp((root) => {
      const parent = path.join(root, 'no-parent');
      assert.throws(() => realOs.createDirectoryExclusive(path.join(parent, '.verify-pgdata')), (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT');
      assert.equal(existsSync(parent), false);
    });
  });

  it('a PARENT that is a file fails with an error that is not EEXIST (ENOTDIR on POSIX; Windows may report another code): it is never reported as created or existing', () => {
    inTemp((root) => {
      const parent = path.join(root, 'a-file');
      writeFileSync(parent, 'x');
      assert.throws(
        () => realOs.createDirectoryExclusive(path.join(parent, '.verify-pgdata')),
        (error: unknown) => {
          const code = (error as NodeJS.ErrnoException).code;
          return typeof code === 'string' && code !== 'EEXIST';
        },
      );
    });
  });
});

describe('handleHasExited', () => {
  it('is true only when Node reports an exit code or a signal; a handle without facts is not "exited"', () => {
    assert.equal(handleHasExited({ pid: 1, exitCode: 0, signalCode: null }), true, 'exit code 0 counts');
    assert.equal(handleHasExited({ pid: 1, exitCode: null, signalCode: 'SIGKILL' }), true);
    assert.equal(handleHasExited({ pid: 1, exitCode: null, signalCode: null }), false);
    assert.equal(handleHasExited({ pid: 1 }), false);
  });
});
