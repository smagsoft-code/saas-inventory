/**
 * Ownership and cleanup decisions for the embedded PostgreSQL server of `verify` (G-1). Pure logic with injected OS access and an injected view of the library's process handle, so every
 * failure of the start sequence (initdb, start, no PID, listing failures, stop/removal failures) can be reproduced in tests without PostgreSQL. The shutdown procedure itself is NOT
 * duplicated: it is `shutdownAndRemove` (embedded-shutdown.ts).
 *
 * RULES (each one is a test in embedded-lifecycle.test.ts):
 *   - Nothing is stopped or removed unless THIS run created the data directory itself (`claimDirectory`: a single non-recursive mkdir whose result decides ownership, UA-03). Only a result of
 *     'created' grants ownership; a run that gets anything else is refused before it can reach any cleanup. That mkdir is exclusive in the operating system is assumed, not proven here: no
 *     real multi-process test exists. A directory that already exists is never adopted, touched or cleaned — including an empty leftover of a run that died after its own claim: that leftover
 *     makes the next run refuse (fail-closed, intentional; recovery is manual). Whether initdb accepts the empty directory this run created is NOT yet validated by a real run.
 *   - The server is stopped through `shutdownAndRemove` only; the directory is removed only by it, after every verification (no process of ours alive, no foreign user of the directory,
 *     port free). If any step fails, or the process table cannot be read, the directory is KEPT and the error says what to look at.
 *   - The postmaster is recognised by PID only together with a creation time recorded while it was alive (`identifyRoot`); otherwise only by name + data directory (H1).
 *   - The library's exit hook (async-exit-hook, registered when `embedded-postgres` is imported) acts on whatever `library.process` still holds when this process exits. It runs ONCE, on the first of
 *     `exit`, `beforeExit` or a signal. On the normal path of this verifier (`finishProcess` -> `process.exit`) it runs inside the `exit` event, where only its SYNCHRONOUS part can run: on Windows it
 *     LAUNCHES `taskkill /pid P /f /t` (which can also affect descendants of that PID) without waiting for it (elsewhere it sends `SIGINT` to that PID), and the `exit` it waits for is never awaited; an
 *     unobserved child that already exited would make that wait hang up to 10 s on `beforeExit`/signals (read from the installed sources, not from a run). On the sentinel path of exit-code.ts the hook
 *     has ALREADY run (its `beforeExit` listener was registered first) before the sentinel ends the process. The handle is forgotten ONLY when `handleHasExited` (Node reports exit code or signal) is true — the process table
 *     never decides, nor does `rootCreated`/`rootStillAlive`. This module forgets it in two ways: (1) stop(), when it reads the handle at its start, after a failed shutdown (H-B) and in the
 *     confirmation after a shutdown that returned without error; (2) a PERSISTENT `exit` listener on the very ChildProcess (below). (The library itself also forgets it in its own stop(), which on POSIX
 *     our graceful stop calls.) An open handle is expected to keep its PID from being reused (Node/OS behaviour,
 *     not demonstrated here); this reduces the risk of a reused PID, it does not eliminate it.
 *   - The persistent listener (H-B, mechanism d): as soon as a handle is available (`identifyRoot`, and again at the start of every stop attempt) ONE `once('exit')` listener is installed on that
 *     exact object — the state check and the registration are synchronous, so an event cannot fall between them, and a handle that already exited gets no listener. When it fires it forgets the
 *     handle only if the library STILL holds that same object and Node reports it as exited (a late event of an old handle never clears a newer one). It stays installed after a timeout, so a
 *     later exit still releases the handle; it is removed whenever the handle is forgotten or replaced. It cannot cover the interval between the spawn and `start()` returning (the library
 *     assigns `process` inside `start()`).
 *   - After a shutdown that reported success, a child that Node still reports as running is waited for, via the same listener, for at most EXIT_CONFIRMATION_TIMEOUT_MS (5000 ms, the injected cancellable
 *     timer, no polling). If it expires the result is `HandleStillAliveError` (the handle and the listener are kept; THIS module kills nothing). WARNING: the handle being kept means that, when this process
 *     exits, the library's own exit hook will still run `taskkill /pid P /f /t` on that PID and its tree (Windows; read from the installed source, not from a run) — a deliberate trade-off against leaving a possibly
 *     live server orphaned, and unlike an unconditional clear, which would have made the hook do nothing. A FAILED shutdown never waits: its original error is rethrown at once.
 *   - After the wait, the decision is Node's state of the handle the library holds NOW, never the wake-up alone, and a waiter is woken only by the exit of the handle it waits for: `undefined` (forgotten by
 *     someone else) completes; the same handle decides by its own state; a DIFFERENT handle (the library replaced it) is cleared only if that handle itself reports an exit, otherwise it is observed
 *     and the result is `HandleStillAliveError` (the stop stays `removed-handle-pending`, a later stop() waits for the new child). A replacement is not known to happen today (one `process` per start()).
 *   - `stop()` is a small state machine (claimed → stopping → removed | kept | removed-handle-pending): concurrent calls share the call in flight; after `removed` and `removed-handle-pending` the
 *     shutdown is never repeated (the directory is gone: a stale stop() must never act on a directory a later run may have claimed). `kept` is TERMINAL for destructive operations: the first failure
 *     is preserved and every later stop() rejects with that same error WITHOUT listing processes, asking for a stop, ending anything or removing anything — the claim records no identity of the directory
 *     (no inode, no token), so nothing proves that the path is still the one this run created (it may have been deleted and claimed by another run). The exit listener stays installed after `kept`
 *     (it only forgets a handle that Node reports as exited). Recovery from `kept` is manual. NOT closed by this design: a `stop()` that is already in flight, or the first one from `claimed`, when the
 *     directory is deleted by hand and claimed by another run meanwhile (the claim proves no identity of the directory; closing it needs an identity check that is out of scope here).
 *   - ASSUMED, NOT DEMONSTRATED (no test here uses a real ChildProcess or the real exit hook): Node fills exitCode/signalCode BEFORE it emits the child's `exit` event (the listener detaches itself on
 *     every `exit` and would not be reinstalled by an `exit` that carried no state; a later stop() observes again); a real `once` removes itself (the explicit removal does not depend on it); an open
 *     handle keeps its PID from being reused. The taskkill/SIGINT and 10 s facts come from reading the installed embedded-postgres / async-exit-hook sources, not from a run. `stopState` is "the last
 *     attempt": a late exit releases the handle but the state is reconciled by the next stop().
 */
import { keyOf, NO_ROOT_PID, shutdownAndRemove, type ShutdownOs, type ShutdownPlan } from './embedded-shutdown';

/** What this module reads from the library's `process` (a Node ChildProcess in the real thing). `once`/`removeListener` are optional: a handle without them is readable but cannot be observed. */
export interface ProcessHandleLike {
  readonly pid?: number | undefined;
  readonly exitCode?: number | null | undefined;
  readonly signalCode?: string | null | undefined;
  once?(event: 'exit', listener: () => void): unknown;
  removeListener?(event: 'exit', listener: () => void): unknown;
}

/** How long a "successful" shutdown waits for Node to confirm the exit of the child before reporting HANDLE_STILL_ALIVE. */
export const EXIT_CONFIRMATION_TIMEOUT_MS = 5_000;

/** claimed: may start the shutdown · stopping: one is in flight · removed: done, directory gone, exit confirmed · kept: the shutdown failed and the directory was kept; TERMINAL for destructive operations (later stop() calls reject with the preserved error) · removed-handle-pending: directory gone, Node has not confirmed the exit (only the confirmation can be repeated). */
export type StopState = 'claimed' | 'stopping' | 'removed' | 'kept' | 'removed-handle-pending';

/** Access to the library's `process` property: read it, and forget it. */
export interface HandleAccess {
  read(): ProcessHandleLike | undefined;
  clear(): void;
}

/** Everything `ShutdownPlan` has except the two facts that are only known after the server started. */
export type LifecyclePlan = Omit<ShutdownPlan, 'rootPid' | 'rootCreated'>;

/** True only when Node reports the child as finished: a handle that is still open guarantees its PID has not been reused. */
export const handleHasExited = (handle: ProcessHandleLike): boolean => (handle.exitCode ?? null) !== null || (handle.signalCode ?? null) !== null;

/**
 * The shutdown and the removal were reported as successful (through the process table), but Node did not confirm the exit of the library's child (within `waitedMs`; 0 = its exit cannot be observed).
 * The handle is KEPT (the library can still act on that child) and so is the exit listener; the directory has already been removed by the successful shutdown: this is an inconsistency to look at
 * manually, never something to hide. Stable `code`: 'HANDLE_STILL_ALIVE' (`ShutdownErrorCode` belongs to embedded-shutdown.ts and is not extended here).
 */
export class HandleStillAliveError extends Error {
  readonly code = 'HANDLE_STILL_ALIVE' as const;
  readonly pid: number | undefined;
  readonly waitedMs: number;
  /** `detail` replaces the default wording of the circumstance (used when the handle was replaced during the wait). */
  constructor(pid: number | undefined, waitedMs = 0, detail?: string) {
    super(
      `HANDLE_STILL_ALIVE: the shutdown and the removal of the data directory were reported as successful, but Node did not confirm the exit of the embedded server's process (PID ${pid === undefined ? 'unknown' : String(pid)}) ${detail ?? (waitedMs > 0 ? `within ${String(waitedMs)} ms` : '(its exit cannot be observed)')}; it is still reported as running and its handle was kept (when this process exits, the library's exit hook may still end that PID and its tree). Check what runs and listens before any manual action.`,
    );
    this.name = 'HandleStillAliveError';
    this.pid = pid;
    this.waitedMs = waitedMs;
  }
}

export class EmbeddedLifecycle {
  private readonly plan: LifecyclePlan;
  private readonly os: ShutdownOs;
  private readonly handle: HandleAccess;
  private directoryClaimed = false;
  private rootCreated: number | undefined;
  private knownPid: number | undefined;
  private current: StopState = 'claimed';
  private inFlight: Promise<void> | undefined;
  /** The error that left the lifecycle in `kept`: every later stop() rejects with it. */
  private keptError: unknown;
  /** The ONE handle that carries our exit listener, and the means to remove it. */
  private observed: ProcessHandleLike | undefined;
  private detach: (() => void) | undefined;
  /** Callers of `waitForExit`, each tied to the handle it waits for and woken only by that handle's exit. */
  private readonly exitWaiters = new Set<{ readonly handle: ProcessHandleLike; readonly wake: () => void }>();

  constructor(plan: LifecyclePlan, os: ShutdownOs, handle: HandleAccess) {
    this.plan = plan;
    this.os = os;
    this.handle = handle;
  }

  /**
   * Call immediately before initdb and OUTSIDE the protected sequence: it CREATES the data directory with a single non-recursive mkdir (UA-03; the operating system's exclusivity is assumed, not proven here). It throws when the path is already occupied — the directory
   * was not created by this run, so nothing may be stopped or removed — and propagates any other failure (permissions, a missing parent, …) without claiming anything. Ownership is
   * recorded only after the creation succeeded, so from then on whatever is in the directory was created by this run. An existing directory is never adopted, not even an empty one.
   */
  claimDirectory(): void {
    // Only an explicit 'created' acquires the directory: anything else is a refusal (fail-closed even if an adapter ever returned something unexpected).
    if (this.os.createDirectoryExclusive(this.plan.dataDir) !== 'created') {
      throw new Error(
        `the data directory ${this.plan.dataDir} already exists; it was not created by this run (it may be a leftover of a failed run or belong to another run), so it is neither stopped nor removed.`,
      );
    }
    this.directoryClaimed = true;
  }

  /** True once `claimDirectory` succeeded. */
  get ownsDirectory(): boolean {
    return this.directoryClaimed;
  }

  /**
   * After a successful start: records the postmaster PID and, only when the process table shows a process with that PID, the name of the server and NOT in the baseline, its creation time.
   * A process that is not shown (or whose name differs) leaves the creation time undefined: the PID is then not used to recognise anything. A failing listing throws (the caller's
   * failure path then keeps the directory).
   */
  async identifyRoot(pid: number): Promise<void> {
    this.knownPid = pid;
    // the handle exists from here on (start() returned): observe its exit BEFORE the first await below
    const handle = this.handle.read();
    if (handle !== undefined) this.observe(handle);
    const found = (await this.os.listProcesses()).find((p) => p.pid === pid && p.name === this.plan.processName && !this.plan.baseline.has(keyOf(p)));
    this.rootCreated = found?.created;
  }

  /** Where to look when the cleanup could not finish: no destructive instruction, only what identifies this server. */
  recoveryHint(): string {
    const pid = this.knownPid ?? this.handle.read()?.pid;
    return `manual check needed — data directory ${this.plan.dataDir} (kept or not verified as removed), port ${String(this.plan.port)}, postmaster PID ${pid === undefined ? 'unknown' : String(pid)}; verify what runs and listens there before any manual action`;
  }

  /**
   * Stops the server of this run and removes its directory, or fails and keeps it. Used for the normal shutdown and for the failure of the start. It never throws for a reason of its
   * own other than refusing to act without a claimed directory and, after a shutdown that reported success, `HandleStillAliveError` (Node did not confirm the exit of the child); everything else is
   * `shutdownAndRemove`'s error, unchanged. Idempotent by state: see the header (claimed / stopping / removed / kept / removed-handle-pending). From `kept` it rejects with the PRESERVED error of the
   * first failure and does nothing else.
   */
  stop(): Promise<void> {
    if (!this.directoryClaimed) return Promise.reject(new Error('refusing to stop or remove anything: this run did not claim the data directory.'));
    // concurrent calls share the operation in flight: there is never a second shutdown
    if (this.inFlight !== undefined) return this.inFlight;
    // done: the directory is gone and the exit was confirmed. Nothing is repeated — a stale stop() must not act on a directory that a later run may have claimed.
    if (this.current === 'removed') return Promise.resolve();
    // kept is terminal for destructive operations: the first failure is preserved; nothing is listed, stopped, ended or removed again (the claim proves no identity of the directory).
    if (this.current === 'kept') return Promise.reject(this.keptError);
    // claimed: run the shutdown · removed-handle-pending: the directory is gone, only the exit confirmation is repeated
    const operation = this.current === 'removed-handle-pending' ? this.confirmExit() : this.shutdown();
    const shared: Promise<void> = operation.finally(() => {
      if (this.inFlight === shared) this.inFlight = undefined;
    });
    this.inFlight = shared;
    return shared;
  }

  /** The state of the last/ongoing stop attempt (for diagnostics and tests). A late `exit` releases the handle without changing it: the next stop() reconciles it. */
  get stopState(): StopState {
    return this.current;
  }

  /**
   * Installs our `exit` listener on THIS handle. The state check and the registration are synchronous (no await in between), so an `exit` cannot fall between them. A handle that already
   * exited, or that cannot be observed, gets none; the same handle never gets two; a different handle takes the listener over (the old one is removed).
   */
  private observe(handle: ProcessHandleLike): void {
    if (this.observed === handle) return;
    this.releaseListener();
    if (handleHasExited(handle) || typeof handle.once !== 'function') return;
    const onExit = (): void => this.onChildExit(handle);
    handle.once('exit', onExit);
    this.observed = handle;
    this.detach = () => {
      handle.removeListener?.('exit', onExit);
    };
  }

  private releaseListener(): void {
    const detach = this.detach;
    this.detach = undefined;
    this.observed = undefined;
    detach?.();
  }

  /** Forgets the library's handle and removes our listener from it. */
  private clearHandle(): void {
    this.releaseListener();
    this.handle.clear();
  }

  /**
   * The listener. Only the state of the ChildProcess (`handleHasExited`) and the identity of the handle the library still holds decide. A real `once` removes itself; the explicit removal below
   * makes the retirement independent of that. Only the waiters of THIS handle are woken.
   */
  private onChildExit(handle: ProcessHandleLike): void {
    if (this.observed === handle) {
      const detach = this.detach;
      this.observed = undefined;
      this.detach = undefined;
      detach?.();
    }
    if (!handleHasExited(handle)) return;
    if (this.handle.read() === handle) this.clearHandle();
    for (const waiter of [...this.exitWaiters]) if (waiter.handle === handle) waiter.wake();
  }

  /** Resolves true when Node reports `handle` as exited, false when the (injected, cancellable) timer expires first or when the handle cannot be observed. Registers before it waits, never polls, always cancels its timer. */
  private waitForExit(handle: ProcessHandleLike): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      if (handleHasExited(handle)) {
        resolve(true);
        return;
      }
      if (this.observed !== handle) {
        resolve(false); // no listener could be installed: waiting would be blind
        return;
      }
      let cancel: () => void = () => undefined;
      const settle = (confirmed: boolean): void => {
        this.exitWaiters.delete(waiter);
        cancel();
        resolve(confirmed);
      };
      const waiter = { handle, wake: (): void => settle(true) };
      this.exitWaiters.add(waiter);
      let limit: ReturnType<ShutdownOs['timer']>;
      try {
        limit = this.os.timer(EXIT_CONFIRMATION_TIMEOUT_MS);
      } catch (error) {
        this.exitWaiters.delete(waiter); // no waiter is left behind if the timer cannot be created
        throw error;
      }
      cancel = limit.cancel;
      // a timer that fails is treated as expired: unconfirmed (conservative), never an unhandled rejection
      void limit.promise.then(
        () => settle(false),
        () => settle(false),
      );
    });
  }

  /** After a shutdown that reported success: the directory is gone; settle the handle through Node's own report of the exit. */
  private async confirmExit(): Promise<void> {
    const after = this.handle.read();
    if (after === undefined) {
      this.releaseListener(); // forgotten by someone else: nothing to repeat
      this.current = 'removed';
      return;
    }
    this.observe(after);
    if (handleHasExited(after)) {
      this.clearHandle();
      this.current = 'removed';
      return;
    }
    this.current = 'removed-handle-pending';
    await this.waitForExit(after); // its outcome is not the verdict: what woke us (the exit of `after`, the timer, nothing) proves nothing by itself
    // H-6: decide from Node's state of the handle the library holds NOW
    const now = this.handle.read();
    if (now === undefined) {
      this.releaseListener(); // forgotten meanwhile (by the listener or by someone else): nothing left to clear
      this.current = 'removed';
      return;
    }
    if (now === after) {
      // the listener normally forgot it already; if the library still holds this same child, its own state decides: exited → forget it now (once), not exited → unconfirmed (timeout or unobservable)
      if (handleHasExited(after)) {
        this.clearHandle();
        this.current = 'removed';
        return;
      }
      throw new HandleStillAliveError(after.pid, this.observed === after ? EXIT_CONFIRMATION_TIMEOUT_MS : 0);
    }
    // the library replaced its handle while we waited: the exit of `after` says nothing about `now`
    if (handleHasExited(now)) {
      this.clearHandle(); // by the replacement's OWN exit state
      this.current = 'removed';
      return;
    }
    this.observe(now);
    throw new HandleStillAliveError(now.pid, 0, 'after the library replaced its process handle while the exit was awaited (the new child is now observed)');
  }

  private async shutdown(): Promise<void> {
    this.current = 'stopping';
    try {
      const handle = this.handle.read();
      if (handle?.pid !== undefined) this.knownPid = handle.pid;
      // a child already reported as exited leaves a handle the library would act on at exit (taskkill /T /F on that PID, which may have been reused) or wait on (bounded to 10 s by the installed
      // async-exit-hook): forget it BEFORE anything else. A child that is still running gets the exit listener, so an exit DURING the shutdown releases the handle at once.
      if (handle !== undefined) {
        if (handleHasExited(handle)) this.clearHandle();
        else this.observe(handle);
      }
      await shutdownAndRemove({ ...this.plan, rootPid: this.knownPid ?? NO_ROOT_PID, rootCreated: this.rootCreated }, this.os);
    } catch (error) {
      // H-B: re-read the handle NOW. The child may have exited DURING the shutdown above (after the read at the top), and then whatever failed afterwards — a listing, a busy port, a removal,
      // anything — would leave the library holding a handle of a child Node already reports as exited. The ONLY criterion is the state of the ChildProcess itself (`handleHasExited`): never the
      // process table, never the kind of error, never whether the root was identified or `rootStillAlive`. A handle that is NOT reported as exited is kept, whatever the process table says (the
      // library can still stop that child). This re-read happens only here and at the top of stop(), not continuously.
      try {
        const current = this.handle.read();
        if (current === undefined) this.releaseListener();
        else if (handleHasExited(current)) this.clearHandle();
        else this.observe(current); // kept: the listener (the same one, or a new one for a replaced handle) covers an exit AFTER this failure, without waiting and without touching the error
      } catch {
        // a failure of this bookkeeping must never replace the error that started the failure path; the next stop() reads the handle again
      }
      this.keptError = error; // terminal: later stop() calls reject with this very error
      this.current = 'kept';
      throw error;
    }
    // shutdownAndRemove returned without error: the directory is gone. That verdict came from the process table, which never decides about the handle: Node's own state does.
    this.current = 'removed-handle-pending';
    await this.confirmExit();
  }
}
