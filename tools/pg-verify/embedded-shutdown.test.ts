import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { stopReportingFailure } from './exit-code';
import {
  DEFAULT_TIMINGS,
  EmbeddedShutdownError,
  keyOf,
  mentionsDirectory,
  OwnershipTracker,
  shutdownAndRemove,
  type ProcessInfo,
  type ShutdownOs,
  type ShutdownPlan,
} from './embedded-shutdown';

/**
 * The shutdown procedure against a SIMULATED process table with a virtual clock (no PostgreSQL, no real process). It reproduces the race of execution A — a child that appears
 * while the postmaster is being stopped — and the other situations of block 5.3. The real operating system is exercised in embedded-shutdown.process.test.ts.
 */
const DIR = 'C:\\sandbox\\pg-verify\\.verify-pgdata';
const OTHER_DIR = 'C:\\sandbox\\scratchpad\\.dev-pgdata';
const PORT = 55481;
const ROOT = 1000;
const ROOT_CREATED = 1_000_000;

const proc = (pid: number, ppid: number, name: string, created: number, command: string): ProcessInfo => ({ pid, ppid, name, created, command });
const postmaster = (): ProcessInfo => proc(ROOT, 1, 'postgres', ROOT_CREATED, `"postgres.exe" -D ${DIR} -p ${String(PORT)}`);
const backend = (pid: number, created: number, ppid = ROOT): ProcessInfo => proc(pid, ppid, 'postgres', created, '"postgres.exe" --forkbackend 4242');

interface Entry {
  info: ProcessInfo;
  alive: boolean;
  unkillable?: boolean;
}
type Graceful = (world: World) => Promise<{ attempted: boolean; detail: string }>;

class World implements ShutdownOs {
  clock = 0;
  readonly procs = new Map<number, Entry>();
  private readonly events: Array<{ at: number; run: () => void }> = [];
  readonly killAttempts: number[] = [];
  readonly killed: number[] = [];
  readonly log: string[] = [];
  portBusyUntil = 0;
  dirExists = true;
  removeFailures = 0;
  removeCalls = 0;
  listFails = false;
  graceful: Graceful = async () => ({ attempted: true, detail: 'ok' });
  atRemove: { aliveOwned: number; portFree: boolean; time: number } | undefined;
  ownedPids: number[] = [];

  add(info: ProcessInfo, extra: Partial<Entry> = {}): Entry {
    const entry: Entry = { info, alive: true, ...extra };
    this.procs.set(info.pid, entry);
    return entry;
  }
  at(ms: number, run: () => void): void {
    this.events.push({ at: this.clock + ms, run });
  }
  die(pid: number): void {
    const e = this.procs.get(pid);
    if (e !== undefined) e.alive = false;
  }
  advance(ms: number): void {
    const target = this.clock + ms;
    for (;;) {
      const due = this.events.filter((e) => e.at <= target).sort((a, b) => a.at - b.at)[0];
      if (due === undefined) break;
      this.events.splice(this.events.indexOf(due), 1);
      this.clock = Math.max(this.clock, due.at);
      due.run();
    }
    this.clock = target;
  }
  isAlive(pid: number): boolean {
    return this.procs.get(pid)?.alive === true;
  }

  async listProcesses(): Promise<readonly ProcessInfo[]> {
    this.log.push('list');
    if (this.listFails) throw new Error('could not list the processes of the system');
    return [...this.procs.values()].filter((e) => e.alive).map((e) => e.info);
  }
  async requestGracefulStop(): Promise<{ attempted: boolean; detail: string }> {
    this.log.push('graceful');
    return this.graceful(this);
  }
  async killExact(p: ProcessInfo): Promise<boolean> {
    this.killAttempts.push(p.pid);
    const e = this.procs.get(p.pid);
    if (e === undefined || !e.alive || keyOf(e.info) !== keyOf(p) || e.info.name !== p.name || e.unkillable === true) return false;
    e.alive = false;
    this.killed.push(p.pid);
    this.log.push(`kill#${String(p.pid)}`);
    return true;
  }
  async portIsFree(): Promise<boolean> {
    return this.clock >= this.portBusyUntil;
  }
  removeDirectory(): void {
    this.removeCalls += 1;
    this.log.push('remove');
    this.atRemove = { aliveOwned: this.ownedPids.filter((pid) => this.isAlive(pid)).length, portFree: this.clock >= this.portBusyUntil, time: this.clock };
    if (this.removeFailures > 0) {
      this.removeFailures -= 1;
      throw new Error('EBUSY: resource busy or locked');
    }
    this.dirExists = false;
  }
  directoryExists(): boolean {
    return this.dirExists;
  }
  /** Part of the interface (UA-03); the shutdown procedure never creates a directory, so nothing here calls it. */
  createDirectoryExclusive(): 'created' | 'exists' {
    if (this.dirExists) return 'exists';
    this.dirExists = true;
    return 'created';
  }
  async sleep(ms: number): Promise<void> {
    this.advance(ms);
  }
  timer(ms: number): { promise: Promise<void>; cancel(): void } {
    let handle: NodeJS.Timeout | undefined;
    const promise = new Promise<void>((resolve) => {
      // the virtual clock moves when the timer would have fired: after everything already queued has had its turn
      handle = setTimeout(() => {
        this.advance(ms);
        resolve();
      }, 0);
    });
    return { promise, cancel: () => clearTimeout(handle) };
  }
  now(): number {
    return this.clock;
  }
}

const plan = (_world: World, over: Partial<ShutdownPlan> = {}, baseline: ReadonlySet<string> = new Set()): ShutdownPlan => ({
  ...DEFAULT_TIMINGS,
  rootPid: ROOT,
  rootCreated: ROOT_CREATED,
  dataDir: DIR,
  port: PORT,
  baseline,
  processName: 'postgres',
  ...over,
});

/** A running server: postmaster + 3 backends, plus a pre-existing development server and an unrelated process that must never be touched. */
function runningServer(world: World): { backends: number[]; bystanders: number[]; baseline: Set<string> } {
  const dev = world.add(proc(500, 1, 'postgres', 100, `"postgres.exe" -D ${OTHER_DIR} -p 55432`)).info;
  const devBackend = world.add(proc(501, 500, 'postgres', 200, '"postgres.exe" --forkbackend 7')).info;
  const editor = world.add(proc(600, 1, 'node', 300, 'node dev-api.js')).info;
  const baseline = new Set([keyOf(dev), keyOf(devBackend), keyOf(editor)]);
  world.add(postmaster());
  const backends = [1001, 1002, 1003];
  for (const pid of backends) world.add(backend(pid, ROOT_CREATED + pid));
  world.ownedPids = [ROOT, ...backends];
  return { backends, bystanders: [500, 501, 600], baseline };
}
const stopsEverything: Graceful = async (w) => {
  w.at(100, () => [ROOT, 1001, 1002, 1003].forEach((pid) => w.die(pid)));
  return { attempted: true, detail: 'ok' };
};

describe('shutdownAndRemove — the clean path', () => {
  it('stops, waits, checks the processes, the directory users and the port, and only then removes — in that order', async () => {
    const w = new World();
    const { baseline, bystanders } = runningServer(w);
    w.graceful = stopsEverything;
    const report = await shutdownAndRemove(plan(w, {}, baseline), w);
    assert.equal(report.removed, true);
    assert.equal(report.drainedGracefully, true);
    assert.deepEqual(w.killed, [], 'a graceful stop needed no kill at all');
    assert.equal(w.dirExists, false);
    assert.equal(w.removeCalls, 1);
    assert.deepEqual(w.atRemove && { aliveOwned: w.atRemove.aliveOwned, portFree: w.atRemove.portFree }, { aliveOwned: 0, portFree: true }, 'at the moment of removal nothing of ours was alive and the port was free');
    assert.ok(w.log.indexOf('graceful') < w.log.indexOf('remove'));
    assert.equal(w.log.at(-1), 'remove', 'removal is the last thing that happens');
    for (const pid of bystanders) assert.equal(w.isAlive(pid), true, `pre-existing process ${String(pid)} is untouched`);
  });
});

describe('shutdownAndRemove — the race of execution A: a child appears while the postmaster is stopping', () => {
  it('a backend created AFTER the postmaster died (its parent PID is stale) is still waited for; the directory is not removed while it lives', async () => {
    const w = new World();
    const { baseline } = runningServer(w);
    w.graceful = async (world) => {
      world.at(100, () => [ROOT, 1001, 1002, 1003].forEach((pid) => world.die(pid))); // the postmaster and its children go
      world.at(150, () => {
        world.add(backend(2001, ROOT_CREATED + 150)); // the straggler: created after the postmaster died, ppid = the dead postmaster
        world.ownedPids.push(2001);
      });
      world.at(1_500, () => world.die(2001)); // and it exits by itself a little later
      return { attempted: true, detail: 'ok' };
    };
    const report = await shutdownAndRemove(plan(w, {}, baseline), w);
    assert.equal(report.removed, true);
    assert.deepEqual(w.killed, [], 'it was waited for, not killed');
    assert.ok((w.atRemove?.time ?? 0) >= 1_500, `removal happened at ${String(w.atRemove?.time)} ms, before the straggler left`);
    assert.equal(w.atRemove?.aliveOwned, 0);
  });

  it('a descendant that ignores the first stop request is ended individually by exact PID after the grace period — and nothing else is', async () => {
    const w = new World();
    const { baseline, bystanders } = runningServer(w);
    w.graceful = async (world) => {
      world.at(100, () => [ROOT, 1001, 1002, 1003].forEach((pid) => world.die(pid)));
      world.at(150, () => {
        world.add(backend(2001, ROOT_CREATED + 150)); // never exits by itself
        world.ownedPids.push(2001);
      });
      return { attempted: true, detail: 'ok' };
    };
    const report = await shutdownAndRemove(plan(w, { gracefulTimeoutMs: 5_000 }, baseline), w);
    assert.equal(report.removed, true);
    assert.equal(report.drainedGracefully, false);
    assert.deepEqual(w.killed, [2001], 'only the straggler was ended');
    assert.deepEqual(w.killAttempts, [2001], 'no other PID was even attempted');
    for (const pid of bystanders) assert.equal(w.isAlive(pid), true);
    assert.equal(w.atRemove?.aliveOwned, 0);
  });

  it('a graceful request that never returns does not stop the procedure: it continues after its limit', async () => {
    const w = new World();
    const { baseline } = runningServer(w);
    w.graceful = async (world) => {
      world.at(100, () => [ROOT, 1001, 1002, 1003].forEach((pid) => world.die(pid)));
      return new Promise(() => undefined); // never resolves
    };
    const report = await shutdownAndRemove(plan(w, { gracefulTimeoutMs: 2_000 }, baseline), w);
    assert.equal(report.removed, true);
    assert.match(report.gracefulDetail, /did not return within 2000 ms/);
  });
});

describe('CONTROL — the behaviour of the library that this module replaces (it must reproduce the defect, or the tests above prove nothing)', () => {
  it("the library's stop(): taskkill /T /F is launched without waiting, stop() resolves when the postmaster exits, and the directory is deleted at once — with a straggler still alive", async () => {
    const w = new World();
    runningServer(w);
    // the tree walk of taskkill happened at t=0; the postmaster creates one more backend at t=90, which is not on that list; the postmaster dies at t=100
    w.at(90, () => {
      w.add(backend(2001, ROOT_CREATED + 90));
      w.ownedPids.push(2001);
    });
    w.at(100, () => [ROOT, 1001, 1002, 1003].forEach((pid) => w.die(pid)));
    // library behaviour: resolve when the postmaster has exited, then delete the directory
    while (w.isAlive(ROOT)) await w.sleep(10);
    w.removeDirectory();
    assert.equal(w.atRemove?.aliveOwned, 1, 'the directory was removed while a process of the server was still alive — the EBUSY of execution A');
  });

  it('the same timeline through shutdownAndRemove: the straggler is waited for (it leaves at t=1500) and the removal happens only afterwards', async () => {
    const w = new World();
    const { baseline } = runningServer(w);
    w.graceful = async (world) => {
      world.at(90, () => {
        world.add(backend(2001, ROOT_CREATED + 90));
        world.ownedPids.push(2001);
      });
      world.at(100, () => [ROOT, 1001, 1002, 1003].forEach((pid) => world.die(pid)));
      world.at(1_500, () => world.die(2001));
      return { attempted: true, detail: 'ok' };
    };
    const report = await shutdownAndRemove(plan(w, {}, baseline), w);
    assert.equal(report.removed, true);
    assert.equal(w.atRemove?.aliveOwned, 0);
    assert.ok((w.atRemove?.time ?? 0) >= 1_500);
  });
});

describe('shutdownAndRemove — nothing foreign is ever ended', () => {
  it('pre-existing PostgreSQL servers, an unrelated postgres created later, and unrelated programs are never ended, even when the escalation runs', async () => {
    const w = new World();
    const { baseline } = runningServer(w);
    w.add(proc(700, 1, 'postgres', ROOT_CREATED + 50, '"postgres.exe" -D C:\\elsewhere\\other-cluster -p 55440')); // new, but unrelated: another parent, another directory
    w.add(proc(701, 700, 'postgres', ROOT_CREATED + 60, '"postgres.exe" --forkbackend 9'));
    w.add(proc(702, ROOT, 'node', ROOT_CREATED + 70, 'node something.js')); // a child of our PID but not a postgres: the name guard excludes it
    w.graceful = async (world) => {
      world.at(100, () => [ROOT, 1001, 1002, 1003].forEach((pid) => world.die(pid)));
      return { attempted: true, detail: 'ok' };
    };
    // a straggler that forces the escalation to run
    w.at(120, () => {
      w.add(backend(2001, ROOT_CREATED + 120));
      w.ownedPids.push(2001);
    });
    const report = await shutdownAndRemove(plan(w, { gracefulTimeoutMs: 3_000 }, baseline), w);
    assert.equal(report.removed, true);
    assert.deepEqual(w.killAttempts, [2001]);
    for (const pid of [500, 501, 600, 700, 701, 702]) assert.equal(w.isAlive(pid), true, `process ${String(pid)} must still be alive`);
  });

  it('a reused PID is not mistaken for the postmaster: the recorded creation time does not match, so it is neither waited for nor ended', async () => {
    const w = new World();
    const { baseline } = runningServer(w);
    w.graceful = stopsEverything;
    w.at(200, () => {
      w.add(proc(ROOT, 1, 'postgres', ROOT_CREATED + 9_999, '"postgres.exe" -D C:\\unrelated -p 1')); // somebody else now has the postmaster's old PID
    });
    const report = await shutdownAndRemove(plan(w, {}, baseline), w);
    assert.equal(report.removed, true);
    assert.deepEqual(w.killAttempts, []);
    assert.equal(w.isAlive(ROOT), true, 'the new owner of the PID is untouched');
  });

  it('G-1 / H1: without a recorded creation time a PID proves nothing — a process that holds the root PID is neither claimed, waited for nor ended (any name)', async () => {
    for (const name of ['node', 'postgres']) {
      const w = new World();
      w.add(proc(ROOT, 1, name, ROOT_CREATED + 5, 'unrelated --arguments')); // the postmaster died; somebody else now has its PID
      const report = await shutdownAndRemove(plan(w, { rootCreated: undefined }, new Set()), w);
      assert.equal(report.ownedSeen, 0, `${name}: nothing is ours`);
      assert.deepEqual(w.killAttempts, [], `${name}: nothing was even attempted`);
      assert.equal(w.isAlive(ROOT), true, `${name}: the process with the root PID is untouched`);
      assert.equal(report.removed, true, `${name}: with nothing of ours alive the directory goes`);
    }
  });

  it('G-1 / H1: without a creation time the server is still recognised by name + data directory (and its descendants), so it is stopped normally and nothing else is touched', async () => {
    const w = new World();
    const { baseline, bystanders } = runningServer(w);
    w.graceful = stopsEverything;
    const report = await shutdownAndRemove(plan(w, { rootCreated: undefined }, baseline), w);
    assert.equal(report.removed, true);
    assert.equal(report.ownedSeen, 4, 'postmaster by directory, three backends by parentage');
    assert.deepEqual(w.killAttempts, []);
    for (const pid of bystanders) assert.equal(w.isAlive(pid), true);
  });

  it('a process that is NOT ours but names the data directory blocks the removal: nothing is ended, nothing is removed', async () => {
    const w = new World();
    const { baseline } = runningServer(w);
    w.graceful = stopsEverything;
    w.add(proc(800, 1, 'node', ROOT_CREATED + 10, `node watcher.js ${DIR}`)); // e.g. an editor or a scanner holding the directory
    await assert.rejects(shutdownAndRemove(plan(w, {}, baseline), w), (e: unknown) => e instanceof EmbeddedShutdownError && e.code === 'DIRECTORY_IN_USE' && e.details.some((d) => d.includes('#800')));
    assert.equal(w.removeCalls, 0);
    assert.equal(w.dirExists, true);
    assert.deepEqual(w.killAttempts, []);
    assert.equal(w.isAlive(800), true);
  });
});

describe('shutdownAndRemove — failures keep the directory and say why', () => {
  it('an owned process that cannot be ended -> STILL_RUNNING, the directory is kept, nothing is removed', async () => {
    const w = new World();
    const { baseline } = runningServer(w);
    w.procs.get(1002)!.unkillable = true;
    w.graceful = async (world) => {
      world.at(100, () => [ROOT, 1001, 1003].forEach((pid) => world.die(pid)));
      return { attempted: true, detail: 'ok' };
    };
    await assert.rejects(
      shutdownAndRemove(plan(w, { gracefulTimeoutMs: 2_000, killTimeoutMs: 2_000 }, baseline), w),
      (e: unknown) => e instanceof EmbeddedShutdownError && e.code === 'STILL_RUNNING' && e.details.some((d) => d.includes('#1002')) && e.rootStillAlive === false,
    );
    assert.equal(w.removeCalls, 0);
    assert.equal(w.dirExists, true);
  });

  it('the postmaster itself still alive is reported as such (rootStillAlive)', async () => {
    const w = new World();
    const { baseline } = runningServer(w);
    w.procs.get(ROOT)!.unkillable = true;
    w.graceful = async () => ({ attempted: true, detail: 'ignored' });
    await assert.rejects(
      shutdownAndRemove(plan(w, { gracefulTimeoutMs: 1_000, killTimeoutMs: 1_000 }, baseline), w),
      (e: unknown) => e instanceof EmbeddedShutdownError && e.code === 'STILL_RUNNING' && e.rootStillAlive === true,
    );
    assert.equal(w.removeCalls, 0);
  });

  it('a timeout of the whole stop: nothing alive is forgotten and the error names the PIDs', async () => {
    const w = new World();
    const { baseline } = runningServer(w);
    for (const pid of [ROOT, 1001, 1002, 1003]) w.procs.get(pid)!.unkillable = true;
    w.graceful = async () => ({ attempted: true, detail: 'ignored' });
    const started = w.clock;
    await assert.rejects(shutdownAndRemove(plan(w, { gracefulTimeoutMs: 1_000, killTimeoutMs: 1_000 }, baseline), w), /STILL_RUNNING/);
    assert.ok(w.clock - started < 10_000, 'the procedure is bounded in time');
    assert.equal(w.removeCalls, 0);
  });

  it('a port that stays busy after the stop -> PORT_BUSY, nothing removed', async () => {
    const w = new World();
    const { baseline } = runningServer(w);
    w.graceful = stopsEverything;
    w.portBusyUntil = Number.POSITIVE_INFINITY;
    await assert.rejects(shutdownAndRemove(plan(w, { portTimeoutMs: 2_000 }, baseline), w), (e: unknown) => e instanceof EmbeddedShutdownError && e.code === 'PORT_BUSY');
    assert.equal(w.removeCalls, 0);
    assert.equal(w.dirExists, true);
  });

  it('a port that is released a little later is waited for, then the removal proceeds', async () => {
    const w = new World();
    const { baseline } = runningServer(w);
    w.graceful = stopsEverything;
    w.portBusyUntil = 3_000;
    const report = await shutdownAndRemove(plan(w, { portTimeoutMs: 10_000 }, baseline), w);
    assert.equal(report.removed, true);
    assert.ok((w.atRemove?.time ?? 0) >= 3_000);
    assert.equal(w.atRemove?.portFree, true);
  });

  it('a directory that cannot be removed -> REMOVE_FAILED after the attempts, and the directory is still reported as present', async () => {
    const w = new World();
    const { baseline } = runningServer(w);
    w.graceful = stopsEverything;
    w.removeFailures = 99;
    await assert.rejects(shutdownAndRemove(plan(w, { removeAttempts: 3 }, baseline), w), (e: unknown) => e instanceof EmbeddedShutdownError && e.code === 'REMOVE_FAILED' && /EBUSY/.test(e.message));
    assert.equal(w.removeCalls, 3);
    assert.equal(w.dirExists, true);
  });

  it('a removal that fails once and then succeeds is accepted only because the directory is verified to be gone', async () => {
    const w = new World();
    const { baseline } = runningServer(w);
    w.graceful = stopsEverything;
    w.removeFailures = 1;
    const report = await shutdownAndRemove(plan(w, { removeAttempts: 3 }, baseline), w);
    assert.equal(report.removed, true);
    assert.equal(w.removeCalls, 2);
    assert.equal(w.dirExists, false);
  });

  it('a failed listing of the processes is never read as "nothing is running": the procedure fails and removes nothing', async () => {
    const w = new World();
    const { baseline } = runningServer(w);
    w.listFails = true;
    await assert.rejects(shutdownAndRemove(plan(w, {}, baseline), w), /could not list the processes/);
    assert.equal(w.removeCalls, 0);
    assert.equal(w.dirExists, true);
  });
});

describe('the failure of the cleanup never hides the original error', () => {
  it('a primary failure and a shutdown failure are both reported; the primary error is what reaches the caller', async () => {
    const reported: string[] = [];
    const primary = new Error('primary test failure');
    let caught: unknown;
    try {
      try {
        throw primary;
      } finally {
        await stopReportingFailure(async () => {
          throw new EmbeddedShutdownError('STILL_RUNNING', 'processes of the embedded server are still alive; the data directory was kept', ['postgres#28080(created 2026-11-02T12:34:53.406Z)']);
        }, (description) => reported.push(description));
      }
    } catch (error) {
      caught = error;
    }
    assert.equal(caught, primary);
    assert.equal(reported.length, 1);
    assert.match(reported[0] ?? '', /STILL_RUNNING/);
    assert.match(reported[0] ?? '', /postgres#28080/);
  });
});

describe('OwnershipTracker and the path comparison', () => {
  it('a process that existed before the server (baseline) is never ours, whatever its command line says', () => {
    const w = new World();
    const early = proc(50, 1, 'postgres', 5, `"postgres.exe" -D ${DIR} -p 1`);
    const tracker = new OwnershipTracker(plan(w, {}, new Set([keyOf(early)])));
    tracker.observe([early, postmaster()]);
    assert.equal(tracker.isOwned(early), false);
    assert.equal(tracker.isOwned(postmaster()), true);
  });

  it('ownership follows a chain of descendants, but only for processes created after their parent', () => {
    const w = new World();
    const tracker = new OwnershipTracker(plan(w));
    const child = backend(1500, ROOT_CREATED + 10);
    const grandchild = proc(1600, 1500, 'postgres', ROOT_CREATED + 20, '"postgres.exe" --forkaux');
    const older = proc(1700, ROOT, 'postgres', ROOT_CREATED - 10, '"postgres.exe" --forkbackend 1'); // "created before" the postmaster: it cannot be its child
    tracker.observe([grandchild, older, child, postmaster()]);
    assert.equal(tracker.isOwned(child), true);
    assert.equal(tracker.isOwned(grandchild), true);
    assert.equal(tracker.isOwned(older), false);
  });

  it('the directory comparison ignores quoting, slash direction and letter case — and mojibake-free Unicode paths match', () => {
    assert.equal(mentionsDirectory('"postgres.exe" -D "C:/Users/Ñandú/p/.verify-pgdata" -p 1', 'C:\\Users\\Ñandú\\p\\.verify-pgdata'), true);
    assert.equal(mentionsDirectory('postgres -D C:\\SANDBOX\\PG-VERIFY\\.VERIFY-PGDATA', DIR), true);
    assert.equal(mentionsDirectory('postgres -D C:\\elsewhere', DIR), false);
  });
});
