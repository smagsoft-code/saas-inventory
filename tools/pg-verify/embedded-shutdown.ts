/**
 * Safe shutdown + cleanup of the embedded PostgreSQL server of `verify` (FASE 19, block 5.3 / F19-B5-01). Pure logic with injected OS access, so every race can be reproduced in tests
 * without PostgreSQL; the real OS adapters are in embedded-shutdown-os.ts.
 *
 * WHAT WENT WRONG (evidence of execution A, 2026-11-02): `embedded-postgres`'s `stop()` on Windows registers `on('exit')` for the postmaster, launches `taskkill /pid <postmaster> /f /t`
 * WITHOUT waiting for it, and resolves as soon as the postmaster is gone; the library then deletes the data directory. `taskkill /T` walks the process tree once: a child the postmaster
 * creates after that walk is not on the list, survives (parent dead), keeps the data directory and the inherited listening socket, and the deletion fails with EBUSY. A `postgres.exe`
 * of that kind (created at the very moment of shutdown) stayed alive until it was ended by hand. WHY that child did not exit on its own when its parent died is NOT demonstrated.
 *
 * WHAT THIS DOES INSTEAD, in order, and it never deletes anything until every step has been VERIFIED:
 *   1. Identify the processes of THIS server: the postmaster by PID + creation time, and every `postgres` process that is its descendant (also through a parent that is already dead:
 *      the parent PID of an orphan stays the same number) or whose command line names the data directory. A process that existed before the server started (`baseline`) is never ours.
 *   2. Ask for a GRACEFUL stop (Windows: `pg_ctl stop -m fast -w`, which waits for the backends; elsewhere the library's SIGINT). The request is only a request: nothing is assumed from it.
 *   3. Wait until no process of ours is alive — re-listing the table every time, not trusting one snapshot, so a child that appears late is caught.
 *   4. Only if processes of ours remain after the grace period: end them ONE BY ONE, each by exact PID after re-checking PID + creation time + name. Never a tree, never a process that
 *      is not ours, never a name other than `postgres`.
 *   5. Verify: no process of ours alive, no OTHER process names the data directory, the port is free.
 *   6. Only then remove the directory (through the caller's guard); verify it is gone.
 * Any failed verification throws an \`EmbeddedShutdownError\` that names the PIDs, keeps the directory and leaves the exit code non-zero (the verifier counts it as a failed check).
 */

export interface ProcessInfo {
  readonly pid: number;
  readonly ppid: number;
  readonly name: string;
  /** Creation time, epoch milliseconds. Together with the PID it identifies a process (PIDs are reused). */
  readonly created: number;
  readonly command: string;
}

export const keyOf = (p: Pick<ProcessInfo, 'pid' | 'created'>): string => `${String(p.pid)}|${String(p.created)}`;
const normalizePath = (text: string): string => text.replace(/"/g, '').replace(/\//g, '\\').toLowerCase();
export const mentionsDirectory = (command: string, dir: string): boolean => normalizePath(command).includes(normalizePath(dir));
const describe = (p: ProcessInfo): string => `${p.name}#${String(p.pid)}(created ${new Date(p.created).toISOString()})`;

export interface ShutdownOs {
  listProcesses(): Promise<readonly ProcessInfo[]>;
  /** Asks the server to stop gracefully. Resolves when the REQUEST returned; it proves nothing about the processes. */
  requestGracefulStop(): Promise<{ readonly attempted: boolean; readonly detail: string }>;
  /** Ends exactly ONE process, after re-checking that PID + creation time + name still match. Never a tree. Returns whether it ended it. */
  killExact(process: ProcessInfo): Promise<boolean>;
  portIsFree(port: number): Promise<boolean>;
  removeDirectory(dir: string): void;
  directoryExists(dir: string): boolean;
  /**
   * UA-03: acquires `dir` with ONE non-recursive mkdir (no separate existence check), relying on the operating system to make it exclusive (not proven by any multi-process test). 'created' only when THIS call created it; 'exists' only when something already
   * occupied the path (a directory, a file, a link, even a broken one: EEXIST). Any other failure (permissions, a missing parent, …) THROWS: it is never reported as 'created' or 'exists'.
   * An existing path is never adopted, and nothing here removes it.
   */
  createDirectoryExclusive(dir: string): 'created' | 'exists';
  sleep(ms: number): Promise<void>;
  /** A cancellable timer: cancelling it must leave nothing pending (a lone timer must not keep the process alive after the work is done). */
  timer(ms: number): { readonly promise: Promise<void>; cancel(): void };
  now(): number;
}

/**
 * `rootPid` for "no postmaster PID is known" (the server never started, or never exposed one). It can never match a process, and nothing in this module treats it as a PID to act on:
 * without a recorded creation time the root is not identified by PID at all (G-1 / H1), so this value only has to be a number that no process has.
 */
export const NO_ROOT_PID = -1;

export interface ShutdownPlan {
  readonly rootPid: number;
  /**
   * Creation time of the postmaster, recorded right after it started. PID + creation time is the ONLY way the root is recognised by PID: when it is undefined (it was never observed alive)
   * the PID proves nothing — a reused PID could be a foreign process — so the root is then recognised only like any other server process (name + data directory in its command line).
   */
  readonly rootCreated: number | undefined;
  readonly dataDir: string;
  readonly port: number;
  /** Keys (pid|created) of every process that existed BEFORE the server was initialised: never ours. */
  readonly baseline: ReadonlySet<string>;
  /** The image name of the server processes (`postgres`); only processes with this name can be ours (except the recorded postmaster) or be ended. */
  readonly processName: string;
  readonly gracefulTimeoutMs: number;
  readonly killTimeoutMs: number;
  readonly portTimeoutMs: number;
  readonly pollMs: number;
  readonly removeAttempts: number;
}

export const DEFAULT_TIMINGS = { gracefulTimeoutMs: 30_000, killTimeoutMs: 10_000, portTimeoutMs: 10_000, pollMs: 500, removeAttempts: 3 } as const;

export type ShutdownErrorCode = 'STILL_RUNNING' | 'DIRECTORY_IN_USE' | 'PORT_BUSY' | 'REMOVE_FAILED';

export class EmbeddedShutdownError extends Error {
  readonly code: ShutdownErrorCode;
  readonly details: readonly string[];
  /** True only when the recorded postmaster itself is still alive (the library's exit hook may then still act on a PID that is verifiably ours). */
  readonly rootStillAlive: boolean;
  constructor(code: ShutdownErrorCode, message: string, details: readonly string[] = [], rootStillAlive = false) {
    super(`${code}: ${message}${details.length > 0 ? ` [${details.join('; ')}]` : ''}`);
    this.name = 'EmbeddedShutdownError';
    this.code = code;
    this.details = details;
    this.rootStillAlive = rootStillAlive;
  }
}

export interface ShutdownReport {
  readonly gracefulAttempted: boolean;
  readonly gracefulDetail: string;
  readonly drainedGracefully: boolean;
  readonly ownedSeen: number;
  readonly endedByPid: readonly string[];
  readonly removed: boolean;
}

/** Remembers which processes are ours, across several snapshots. */
export class OwnershipTracker {
  private readonly owned = new Map<string, ProcessInfo>();
  private readonly plan: ShutdownPlan;

  constructor(plan: ShutdownPlan) {
    this.plan = plan;
  }

  get count(): number {
    return this.owned.size;
  }

  isOwned(p: ProcessInfo): boolean {
    return this.owned.has(keyOf(p));
  }

  private claims(p: ProcessInfo): boolean {
    const { rootPid, rootCreated, processName, dataDir } = this.plan;
    if (this.plan.baseline.has(keyOf(p))) return false;
    // G-1 / H1: a PID alone is never evidence of ownership (PIDs are reused). The root is claimed by PID only together with the creation time recorded while it was alive.
    if (rootCreated !== undefined && p.pid === rootPid && p.created === rootCreated) return true;
    if (p.name !== processName) return false;
    if (mentionsDirectory(p.command, dataDir)) return true;
    // a descendant: its parent PID is one of ours and it was created after that parent (a reused parent PID of a later, unrelated process fails the second condition for old ones)
    return [...this.owned.values()].some((o) => o.pid === p.ppid && o.created <= p.created);
  }

  observe(list: readonly ProcessInfo[]): void {
    let changed = true;
    while (changed) {
      changed = false;
      for (const p of list) {
        if (this.owned.has(keyOf(p)) || !this.claims(p)) continue;
        this.owned.set(keyOf(p), p);
        changed = true;
      }
    }
  }

  alive(list: readonly ProcessInfo[]): ProcessInfo[] {
    const present = new Map(list.map((p) => [keyOf(p), p] as const));
    return [...this.owned.keys()].flatMap((k) => {
      const p = present.get(k);
      return p === undefined ? [] : [p];
    });
  }
}

async function waitFor(condition: () => Promise<boolean>, timeoutMs: number, pollMs: number, os: ShutdownOs): Promise<boolean> {
  const deadline = os.now() + timeoutMs;
  for (;;) {
    if (await condition()) return true;
    if (os.now() >= deadline) return false;
    await os.sleep(pollMs);
  }
}

const TIMED_OUT = { timedOut: true } as const;

export async function shutdownAndRemove(plan: ShutdownPlan, os: ShutdownOs): Promise<ShutdownReport> {
  const tracker = new OwnershipTracker(plan);
  const look = async (): Promise<readonly ProcessInfo[]> => {
    const list = await os.listProcesses();
    tracker.observe(list);
    return list;
  };

  // 1. who is ours right now
  await look();

  // 2. graceful request (bounded: a request that never returns must not stop the procedure)
  let gracefulAttempted = false;
  let gracefulDetail = 'not attempted';
  try {
    const limit = os.timer(plan.gracefulTimeoutMs);
    let outcome: Awaited<ReturnType<ShutdownOs['requestGracefulStop']>> | typeof TIMED_OUT;
    try {
      outcome = await Promise.race([os.requestGracefulStop(), limit.promise.then(() => TIMED_OUT)]);
    } finally {
      limit.cancel();
    }
    if ('timedOut' in outcome) {
      gracefulAttempted = true;
      gracefulDetail = `the graceful request did not return within ${String(plan.gracefulTimeoutMs)} ms`;
    } else {
      gracefulAttempted = outcome.attempted;
      gracefulDetail = outcome.detail;
    }
  } catch (error) {
    gracefulAttempted = true;
    gracefulDetail = `the graceful request failed: ${error instanceof Error ? error.name : 'error'}`;
  }

  // 3. wait until nothing of ours is alive — re-listing every time
  const drained = await waitFor(async () => tracker.alive(await look()).length === 0, plan.gracefulTimeoutMs, plan.pollMs, os);

  // 4. escalate, one exact PID at a time, only against processes that are verifiably ours
  const ended: string[] = [];
  if (!drained) {
    const deadline = os.now() + plan.killTimeoutMs;
    for (;;) {
      const list = await look();
      const alive = tracker.alive(list);
      if (alive.length === 0 || os.now() >= deadline) break;
      for (const p of alive) {
        // the name filter is bypassed only for the recorded root, which is identified by PID + creation time (G-1 / H1: a bare PID never bypasses it)
        if (p.name !== plan.processName && !(plan.rootCreated !== undefined && p.pid === plan.rootPid)) continue;
        if (await os.killExact(p)) ended.push(describe(p));
      }
      await os.sleep(plan.pollMs);
    }
  }

  // 5. verification — nothing is removed before all of it holds
  const list = await look();
  const stillAlive = tracker.alive(list);
  if (stillAlive.length > 0) {
    throw new EmbeddedShutdownError('STILL_RUNNING', 'processes of the embedded server are still alive; the data directory was kept', stillAlive.map(describe), stillAlive.some((p) => p.pid === plan.rootPid));
  }
  const foreign = list.filter((p) => !tracker.isOwned(p) && mentionsDirectory(p.command, plan.dataDir));
  if (foreign.length > 0) {
    throw new EmbeddedShutdownError('DIRECTORY_IN_USE', 'a process that is not ours names the data directory; nothing was ended or removed', foreign.map(describe));
  }
  if (!(await waitFor(() => os.portIsFree(plan.port), plan.portTimeoutMs, plan.pollMs, os))) {
    throw new EmbeddedShutdownError('PORT_BUSY', `port ${String(plan.port)} is still not free after the server stopped; the data directory was kept`);
  }

  // 6. removal, verified
  let lastError = 'the directory still exists';
  for (let attempt = 1; attempt <= plan.removeAttempts; attempt += 1) {
    try {
      os.removeDirectory(plan.dataDir);
    } catch (error) {
      lastError = error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error';
    }
    if (!os.directoryExists(plan.dataDir)) {
      return { gracefulAttempted, gracefulDetail, drainedGracefully: drained, ownedSeen: tracker.count, endedByPid: ended, removed: true };
    }
    if (attempt < plan.removeAttempts) await os.sleep(500);
  }
  throw new EmbeddedShutdownError('REMOVE_FAILED', `the data directory could not be removed after ${String(plan.removeAttempts)} attempts (${lastError})`);
}
