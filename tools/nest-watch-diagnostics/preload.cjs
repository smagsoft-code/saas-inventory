'use strict';
// Preload for `nest start --watch` (diagnostics for INC-B54-02). Usage (see README.md):
//   node --require <repo>/tools/nest-watch-diagnostics/preload.cjs node_modules/@nestjs/cli/bin/nest.js start --watch      (from apps/api)
// It activates inside the process that runs `nest.js start --watch` and, only for the tests, in ANY process that loads it with NEST_WATCH_DIAG_FORCE=1 (see README.md); in every other process that loads it
// (the API child, tools) it returns immediately without touching anything. It is observation only: it does not intentionally kill, spawn or hold back anything and logs outside the watched file graph, but it
// patches Module._load, child_process and fs.watch and does synchronous file-system work (several system calls per record) inside the watcher's own callbacks; that cost is NOT measured.

const nodePath = require('node:path');

const REPO_ROOT = nodePath.resolve(__dirname, '..', '..');

function isNestStartWatch(argv) {
  const script = argv[1] || '';
  if (!/[\\/]@nestjs[\\/]cli[\\/]bin[\\/]nest\.js$/i.test(script)) return false;
  const rest = argv.slice(2);
  return rest.includes('start') && (rest.includes('--watch') || rest.includes('-w'));
}

const samePath = (a, b) => (process.platform === 'win32' ? nodePath.resolve(a).toLowerCase() === nodePath.resolve(b).toLowerCase() : nodePath.resolve(a) === nodePath.resolve(b));

/**
 * Everything the logger does to the file system goes through this guard (it is handed to `createLogger` as `fsImpl`, together with `validateDir`), because `lib/log.cjs` calls
 * `validateDir` only before it creates the directory and when it opens a rotated file. The guard adds:
 *  - `problem()`: the FULL check (the allowlist of `logDirProblem` on the canonical destination, and "its canonical form has not changed since activation"). It is what `validateDir` runs.
 *  - `quickProblem()`: the canonical form of the destination is unchanged (one lstat + one realpath chain). Run before EVERY append.
 *  - `mkdirSync`: the directory is created one missing segment at a time, never with `recursive: true`; each segment is re-validated first and must afterwards be a plain directory
 *    (not a link) whose real path is the expected one; the first failure stops the walk, so no later segment is created.
 * Three outcomes, never mixed up:
 *  - valid: the destination was checked and is allowed; the operation goes ahead.
 *  - invalid (a discrepancy treated as verified: another canonical path, a link or a non-directory where a plain directory was expected, an outside file name, or an ELOOP / ENOTDIR / EMLINK error code,
 *    which is INFERRED from the code, not observed; an ENOTDIR from a directory replaced by a file ends here, and so would a deletion if Windows mapped it to ENOTDIR (not observed); it fails closed and is recovered only by restarting the watcher): the guard becomes
 *    invalid for good (sticky), nothing more is created or written, and it warns once on stderr.
 *  - unverifiable (the check itself could not be completed: EBUSY, EPERM, EACCES, an antivirus holding a handle, any unknown error): THIS operation is refused (fail closed, never allowed), the guard is NOT
 *    invalidated, and the next operation verifies again. A refusal of this kind reaches the logger as `{ transient: true }` (from `validateDir`) or as an error with `transient: true`, so the logger drops that record
 *    without switching itself off. There is NO limit on consecutive unverifiable refusals (the former limit of 50 was removed by owner decision and was not replaced by another): while the destination cannot be
 *    verified every record is refused, and each refused record repeats the verification (synchronous system calls) until it succeeds or a verified discrepancy invalidates the guard. `streak` only counts the refusals since the last success.
 * Startup is not recoverable: `activate` does not activate when the destination cannot be verified.
 * Real write failures (ENOSPC, EIO, EMFILE…) while appending are classified as unverifiable too, and a partial write can leave a line without its newline. If the first record (WATCHER_STARTED) is refused
 * transiently it is re-emitted at most once, right after the first record that is successfully written (see createStartedGate), marked `reemitted: true` with `originalTs`, and attempted (once) before WATCHER_STOPPED; it can still be absent. Known gaps in the "verified is permanent" rule: an
 * ENOENT while resolving a path that exists (a dangling link, or a concurrent deletion) cannot be told apart and is only unverifiable, so with a permanently dangling link every record is refused for the rest of the run
 * (nothing is written and the verification is repeated each time); a missing deepest ancestor is unverifiable too.
 * This is an ADDITIONAL safeguard, NOT a security boundary: between a check and the following system call a path component can still be replaced (TOCTOU). An intermediate directory swapped for a junction right before a
 * `mkdir` can leave one empty, predictably named directory at the wrong place (it is detected afterwards, the guard invalidates, and nothing is ever deleted); an append opens by path, so a swap of an ancestor between the
 * check and the open can divert a line; and a file created through a swapped ancestor exists (empty) before anything can notice it: the descriptor checks cannot see a changed path, the detector is the
 * quickProblem() run AFTER the open, and only while the swap is still in place. Creating an empty directory or file in a path watched by Nest/TypeScript could itself trigger the recompilation under
 * investigation. Intermediate components can never be pinned from Node. For the FINAL component the guard does what the platform offers: a new file is created with O_CREAT|O_EXCL (on POSIX it does not follow
 * a link; NOT VERIFIED on Windows) and an existing one is opened without O_CREAT; O_NOFOLLOW is used only where Node exposes it (POSIX; on Windows it is absent or 0, and only the lstat before and after the open
 * and the descriptor checks apply and a window remains); the dev/ino comparison of the opened file with its name runs only outside win32. No test proves that O_EXCL / O_NOFOLLOW refuse a link at the final name, nor the EEXIST race.
 * Paths are compared case-insensitively on win32 (a lower-casing, not NTFS's exact folding), so an exotic spelling (`\\?\`, case-sensitive directories) can make it refuse (fail closed) or, rarely, accept a different
 * directory. A hostile same-user process is out of scope.
 * @param {{ repoRoot: string, canonicalDir: string, fsImpl?: typeof import('node:fs'), canonicalPath: Function, logDirProblem: Function, stderr?: (m: string) => void }} options
 */
function createDestinationGuard(options) {
  const { repoRoot, canonicalDir, canonicalPath, logDirProblem } = options;
  const fsImpl = options.fsImpl || require('node:fs');
  const stderr = options.stderr || ((m) => { try { process.stderr.write(m); } catch { /* nothing sensible left to do */ } });
  const realpathOf = (p) => (typeof fsImpl.realpathSync.native === 'function' ? fsImpl.realpathSync.native(p) : fsImpl.realpathSync(p));
  const counters = { full: 0, quick: 0, segmentsCreated: 0, unverifiable: 0 };
  let invalidated = null;
  let streak = 0;
  let lastUnverifiable = null;
  const isUnverifiable = (reason) => typeof reason === 'string' && reason.startsWith('unverifiable');
  // error codes that, when they come out of resolving or opening the destination, are an observed discrepancy (not a failure to verify)
  const VERIFIED_CODES = new Set(['ELOOP', 'ENOTDIR', 'EMLINK']);

  // invalid (a verified discrepancy) is sticky. unverifiable is returned as it is (the caller refuses that operation only) and counted; there is no limit on how many times in a row that can happen.
  const invalidate = (reason) => {
    if (isUnverifiable(reason)) {
      const code = (/^unverifiable \(([A-Z0-9_]+)\)/.exec(reason) || [])[1];
      if (VERIFIED_CODES.has(code)) return invalidate(`a link loop or a non-directory component on the path (${code})`);
      counters.unverifiable += 1;
      streak += 1;
      lastUnverifiable = reason;
      return reason;
    }
    if (!invalidated) {
      invalidated = reason;
      stderr(`[nest-watch-diagnostics] the log destination is no longer acceptable (${reason}); nothing more is created or written.\n`);
    }
    return invalidated;
  };
  const failure = (reason) => Object.assign(new Error(`log destination refused: ${reason}`), { code: 'EDIAGDEST', transient: isUnverifiable(reason) });
  const describe = (error) => `unverifiable (${error && error.code ? error.code : 'error'})`;
  /** any error coming out of an operation of the guard becomes a refusal: invalid (sticky) for a verified discrepancy, unverifiable (this operation only) otherwise; never a success */
  const refuse = (error) => (error && error.code === 'EDIAGDEST' ? error : failure(invalidate(describe(error))));
  const succeeded = () => { streak = 0; };

  function quickProblem() {
    counters.quick += 1;
    if (invalidated) return invalidated;
    try {
      if (!samePath(canonicalPath(canonicalDir, fsImpl), canonicalDir)) return invalidate('the canonical destination changed since activation');
    } catch (error) {
      return invalidate(describe(error));
    }
    return null;
  }

  function problem() {
    counters.full += 1;
    if (invalidated) return invalidated;
    try {
      const found = logDirProblem(canonicalDir, repoRoot, { fsImpl });
      if (found) return invalidate(found);
    } catch (error) {
      return invalidate(describe(error));
    }
    return quickProblem();
  }

  function mkdirSync(target, mkdirOptions = {}) {
    try {
      createSegments(target, mkdirOptions);
    } catch (error) {
      throw refuse(error);
    }
    succeeded();
  }

  function createSegments(target, mkdirOptions) {
    if (!samePath(target, canonicalDir)) throw failure(invalidate('only the validated canonical destination can be created'));
    const first = problem();
    if (first) throw failure(first);
    const missing = [];
    let base = nodePath.resolve(target);
    for (;;) {
      try {
        fsImpl.lstatSync(base);
        break;
      } catch (error) {
        if (!error || (error.code !== 'ENOENT' && error.code !== 'ENOTDIR')) throw error;
        const parent = nodePath.dirname(base);
        if (parent === base) throw failure(invalidate('unverifiable (ENOENT)'));
        missing.push(base);
        base = parent;
      }
    }
    // the deepest existing ancestor must be a real directory at its canonical location
    const existing = fsImpl.lstatSync(base);
    if (!existing.isDirectory() || existing.isSymbolicLink() || !samePath(realpathOf(base), base)) throw failure(invalidate('the deepest existing ancestor is not a plain directory at its canonical location'));
    for (const next of missing.reverse()) {
      const before = problem();
      if (before) throw failure(before);
      try {
        fsImpl.mkdirSync(next, { mode: mkdirOptions.mode }); // never recursive: one segment per call
        counters.segmentsCreated += 1;
      } catch (error) {
        if (!error || error.code !== 'EEXIST') throw error;
      }
      const made = fsImpl.lstatSync(next);
      if (!made.isDirectory() || made.isSymbolicLink() || !samePath(realpathOf(next), next)) throw failure(invalidate('a created segment is not a plain directory at the expected location'));
    }
    const after = problem();
    if (after) throw failure(after);
  }

  function appendFileSync(file, data, appendOptions) {
    const before = quickProblem();
    if (before) throw failure(before);
    if (!samePath(nodePath.dirname(file), canonicalDir)) throw failure(invalidate('a log file outside the validated destination was requested'));
    let fd;
    try {
      let exists = true;
      try {
        const st = fsImpl.lstatSync(file);
        if (st.isSymbolicLink() || !st.isFile()) throw failure(invalidate('the log file is a link or not a regular file'));
      } catch (error) {
        if (!error || error.code !== 'ENOENT') throw error;
        exists = false;
      }
      // The file is opened by descriptor and checked BEFORE anything is written. A NEW file is created with O_CREAT|O_EXCL (on POSIX it does not follow a link at the final component; on Windows that is
      // NOT verified here; if the name appeared meanwhile the open fails with EEXIST and that is an unverifiable refusal, retried by the next record); an EXISTING one is opened WITHOUT O_CREAT.
      // POSIX: O_NOFOLLOW also refuses a link at the final component. Windows: O_NOFOLLOW is absent or 0 there, so only the lstat before and after the open and the descriptor checks apply and a window remains.
      // Intermediate path components can never be pinned from Node.
      const c = fsImpl.constants;
      const flags = c.O_WRONLY | c.O_APPEND | (c.O_NOFOLLOW || 0) | (exists ? 0 : c.O_CREAT | (c.O_EXCL || 0));
      fd = fsImpl.openSync(file, flags, (appendOptions && appendOptions.mode) || 0o600);
      const opened = fsImpl.fstatSync(fd);
      if (!opened.isFile() || opened.nlink !== 1) throw failure(invalidate('the opened log file is not a single regular file'));
      const named = fsImpl.lstatSync(file);
      if (named.isSymbolicLink()) throw failure(invalidate('the log file turned into a link while it was opened'));
      if (process.platform !== 'win32' && (named.ino !== opened.ino || named.dev !== opened.dev)) throw failure(invalidate('the log file was replaced while it was opened'));
      const after = quickProblem();
      if (after) throw failure(after);
      const bytes = Buffer.from(data);
      for (let offset = 0; offset < bytes.length; ) offset += fsImpl.writeSync(fd, bytes, offset);
      succeeded();
    } catch (error) {
      throw refuse(error);
    } finally {
      if (fd !== undefined) {
        try {
          fsImpl.closeSync(fd);
        } catch {
          // nothing sensible left to do
        }
      }
    }
  }

  // what the logger's `validateDir` receives: null (valid), a string (invalid, permanent) or { transient: true, reason } (unverifiable: that one write is dropped, nothing is switched off)
  function validateDir() {
    const found = problem();
    return isUnverifiable(found) ? { transient: true, reason: found } : found;
  }

  return { fsImpl: { mkdirSync, appendFileSync }, validateDir, problem, quickProblem, isInvalidated: () => invalidated, unverifiable: () => ({ count: counters.unverifiable, streak, last: lastUnverifiable }), counters };
}

/**
 * WATCHER_STARTED is the record a reader normally starts from. If it is refused (a transient refusal of the destination guard) it is kept and re-emitted, WRITTEN AT MOST ONCE (the ATTEMPTS can be several: one after each successful record until one is written, plus the single attempt of `stop`), right after the first record that is
 * successfully written, with `reemitted: true` and `originalTs` (the instant of the first attempt) added; the record's own `ts` stays the instant it was actually written. It is never re-emitted after that, the
 * session is not restarted, and if the re-emission itself is refused nothing is written for it and it is tried again after the next successful record. It is never written after WATCHER_STOPPED: `stop`
 * makes exactly ONE attempt to write a pending WATCHER_STARTED and then writes WATCHER_STOPPED whatever that attempt did; if the attempt is refused, WATCHER_STOPPED is written WITHOUT a WATCHER_STARTED in the
 * log, and nothing is re-emitted afterwards. It may land in a later rotated file than the records written before it. It can be ABSENT: it is not written at all if no record is ever written (a hard kill, an
 * invalidated guard, or a destination that stays unverifiable), and a re-emission whose record exceeds the logger's line limit is written truncated, without `reemitted` or `originalTs` (log.cjs drops the fields).
 * `write` is the record writer (returns the sequence number, or null when the record was not written); the returned `log` is what the rest of the preload uses, `started` is the one call that emits
 * WATCHER_STARTED, `flush` attempts the pending re-emission now, and `stop(buildFields)` is the exit path: one flush attempt, then `buildFields()` is evaluated AFTER it (so the statistics it reads describe the
 * attempt that really happened) and WATCHER_STOPPED is attempted once; each of the two attempts is protected on its own, so an exception in the first never prevents the second and none escapes, and `stopFailures()` returns what was caught. Records written through the logger directly (not through `log`) bypass the gate.
 * @param {(event: string, fields?: object) => number|null} write
 * @param {{ now?: () => number|Date }} [options] `now` is a clock seam for tests
 */
function createStartedGate(write, options = {}) {
  const now = options.now || (() => Date.now());
  let pending = null;
  let closed = false;
  const started = (fields) => {
    const attemptedAt = new Date(now()).toISOString();
    const seq = write('WATCHER_STARTED', fields);
    if (seq === null) pending = { fields, attemptedAt };
    return seq;
  };
  const flush = () => {
    if (!pending || closed) return false;
    // the markers go FIRST: the logger keeps at most 100 keys per object and drops the rest, so keys added at the end could be lost on a record with many fields
    const again = write('WATCHER_STARTED', { reemitted: true, originalTs: pending.attemptedAt, ...pending.fields });
    if (again === null) return false;
    pending = null;
    return true;
  };
  // The exit path: ONE attempt for a pending WATCHER_STARTED, then ONE attempt for WATCHER_STOPPED, each protected on its own: an exception in the first never prevents the second, and neither escapes (the
  // exit handler must not change how the watcher exits). The fields are built after the first attempt so the statistics describe what happened. A caught exception is only REMEMBERED (`stopFailures`),
  // never written to the log from here; the caller reports it. Returns the sequence number of WATCHER_STOPPED, or null when it was not written (refused, or it threw).
  const failures = [];
  const stop = (buildFields) => {
    failures.length = 0;
    try {
      flush();
    } catch (error) {
      failures.push({ attempt: 'started', error });
    }
    closed = true;
    try {
      return write('WATCHER_STOPPED', buildFields());
    } catch (error) {
      failures.push({ attempt: 'stopped', error });
      return null;
    }
  };
  const log = (event, fields) => {
    if (event === 'WATCHER_STOPPED') return stop(() => fields);
    const seq = write(event, fields);
    if (seq !== null) flush();
    return seq;
  };
  return { log, started, flush, stop, stopFailures: () => failures.slice(), isPending: () => pending !== null };
}

/**
 * A short, safe class label for a caught value, used in the one-line stderr reports. It is TOTAL: it never throws, whatever it is given (a getter that throws, a revoked or hostile Proxy, a value whose
 * `toString` throws, an enormous or escape-sequence-laden name). Only an Error instance is inspected: its string `code` or else its string `name`, each read ONCE, cut to 200 characters BEFORE filtering, then
 * reduced to [A-Za-z0-9_] and 40 characters. Anything else, or any failure while inspecting, gives the word `error`. A message is never read.
 */
function errorLabel(error) {
  try {
    if (!(error instanceof Error)) return 'error';
    const clean = (value) => (typeof value === 'string' ? value.slice(0, 200).replace(/[^A-Za-z0-9_]/g, '').slice(0, 40) : '');
    // the name is read only when the code gives nothing printable, so a valid code is never lost to a hostile name getter; each property is read at most once
    return clean(error.code) || clean(error.name) || 'error';
  } catch {
    return 'error';
  }
}

/**
 * The only way this file writes to stderr: it can never throw (a closed, broken or hostile stderr is a fact of life for a process that may be started by anything) and it says whether the text was written, so
 * that nobody claims to have reported something that was not. It never retries.
 */
function writeStderr(text) {
  try {
    process.stderr.write(text);
    return true;
  } catch {
    return false;
  }
}

/** the child_process functions that `installChildProcess` wraps (hooks.cjs); the rollback of a failed activation compares exactly these */
const CHILD_PROCESS_NAMES = ['spawn', 'exec', 'execFile', 'execSync', 'execFileSync', 'spawnSync', 'fork'];

function activate(overrides = {}) {
  const crypto = require('node:crypto');
  const fs = require('node:fs');
  const childProcess = require('node:child_process');
  /** @type {any} Module._load is not part of the public typings */
  const Module = require('node:module');
  const { createLogger, logDirProblem, canonicalPath } = require('./lib/log.cjs');
  const { createDiagnostics, DEFAULT_INITIALIZATION_GRACE_MS } = require('./lib/hooks.cjs');
  const { sanitizeArgv } = require('./lib/sanitize.cjs');

  const logDir = nodePath.resolve(overrides.logDir || process.env.NEST_WATCH_DIAG_DIR || nodePath.join(REPO_ROOT, 'scratchpad', 'diagnostics', 'nest-watch'));
  const problem = logDirProblem(logDir, REPO_ROOT);
  if (problem) {
    writeStderr(`[nest-watch-diagnostics] disabled: the log directory is ${problem}.\n`);
    return null;
  }
  // from here on the logger works with the CANONICAL destination (resolved again after the allowlist check; fully re-validated before the first write), never with the textual path that was asked for
  let canonicalDir;
  try {
    canonicalDir = canonicalPath(logDir);
  } catch (error) {
    writeStderr(`[nest-watch-diagnostics] disabled: the log directory is unverifiable (${errorLabel(error)}).\n`);
    return null;
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const runId = `${stamp}-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;
  const maxBytes = Number(process.env.NEST_WATCH_DIAG_MAX_BYTES) || undefined;
  const guard = createDestinationGuard({ repoRoot: REPO_ROOT, canonicalDir, canonicalPath, logDirProblem });
  // the guard already warns (once) when it invalidates the destination: the logger's own warning about the same refusal is redundant and is not printed
  const loggerStderr = (message) => {
    if (guard.isInvalidated()) return;
    try {
      process.stderr.write(message);
    } catch {
      // nothing sensible left to do
    }
  };
  const logger = createLogger({ dir: canonicalDir, runId, maxBytes, fsImpl: guard.fsImpl, validateDir: guard.validateDir, stderr: loggerStderr });
  // once the destination was invalidated nothing is attempted any more (cheap: no record is built); those events are still counted
  let droppedAfterInvalidation = 0;
  const write = (event, fields) => {
    if (guard.isInvalidated()) {
      droppedAfterInvalidation += 1;
      return null;
    }
    return logger.log(event, fields);
  };
  const gate = createStartedGate(write);
  const log = gate.log;
  // `disabled` keeps the logger's own cause (file-limit, write-errors) when there was one; `destinationInvalidated` is present only once the guard is invalid for good (a verified discrepancy); an unverifiable destination is
  // reported apart (`destinationUnverifiable`) and never as dir-invalid
  const stats = () => {
    const s = logger.stats();
    const reason = guard.isInvalidated();
    return {
      ...s,
      dropped: s.dropped + droppedAfterInvalidation,
      disabled: s.disabled || (reason ? 'dir-invalid' : null),
      ...(reason ? { destinationInvalidated: reason } : {}),
      destinationUnverifiable: guard.unverifiable(),
    };
  };
  const diag = createDiagnostics({ log, repoRoot: REPO_ROOT, logDir });

  const rawFs = process.env.NEST_WATCH_DIAG_RAW_FS !== '0';
  // What this activation installs is recorded so that a failure part-way can take back exactly that and nothing else: each hook is restored only while it is still the one THIS activation put there.
  // (The restore functions returned by hooks.cjs are NOT used for that: they restore unconditionally and could remove a hook that someone else installed afterwards.)
  const beforeCp = Object.fromEntries(CHILD_PROCESS_NAMES.map((n) => [n, childProcess[n]]));
  const beforeWatch = fs.watch;
  const originalLoad = Module._load;
  let ourCp = null;
  let ourWatch;
  let ourLoad = null;
  let cpStarted = false;
  let cpDone = false;
  let fsStarted = false;
  let fsDone = false;
  let loadSet = false;
  let exitHandler = null;
  let exitAttempted = false;
  let restoreChildProcess = () => {};
  let restoreFs = () => {};
  let exitFailure = null;
  let exitFailureReported = false;

  /**
   * Takes back what this activation installed, ONE STEP AT A TIME: a step that fails never stops the next ones. Each hook is touched only while it is still the one THIS activation put there (identity), and
   * the outcome of every step is recorded exactly:
   *  - restored: it was ours and the previous value is back (checked after the assignment);
   *  - replaced: it is no longer ours (something else replaced it meanwhile), so it was LEFT ALONE;
   *  - unknown: an installer threw half way, so who owns what it changed cannot be established, so it was LEFT ALONE;
   *  - failed: it was ours but putting the previous value back threw or did not take effect.
   * Something that was never installed is not listed anywhere. Nothing global is cleaned and no hook of another module is touched.
   */
  const rollback = () => {
    const result = { restored: [], replaced: [], unknown: [], failed: [] };
    const step = (name, action) => {
      try {
        const outcome = action();
        if (outcome) result[outcome].push(name);
      } catch (error) {
        result.failed.push(`${name} (${errorLabel(error)})`);
      }
    };
    step('the exit listener', () => {
      // Presence is decided by the real listener list, never by the order of the code: a registration that threw may still have taken effect, and one that returned normally may not have. Our handler is a function
      // nobody else holds, so finding it there proves it is ours; listeners of other modules are never touched.
      if (!exitAttempted) return null;
      let present;
      try {
        present = process.listeners('exit').includes(exitHandler);
      } catch {
        return 'unknown';
      }
      if (!present) return null;
      process.removeListener('exit', exitHandler);
      if (process.listeners('exit').includes(exitHandler)) throw new Error('the listener is still registered');
      return 'restored';
    });
    step('Module._load', () => {
      if (!loadSet) return null;
      let current;
      try {
        current = Module._load;
      } catch {
        return 'unknown';
      }
      if (current === originalLoad) return null;
      if (current !== ourLoad) return 'replaced';
      Module._load = originalLoad;
      if (Module._load !== originalLoad) throw new Error('the assignment did not take effect');
      return 'restored';
    });
    step('fs.watch', () => {
      if (!fsStarted) return null;
      if (fs.watch === beforeWatch) return null;
      if (fsDone && fs.watch === ourWatch) {
        fs.watch = beforeWatch;
        if (fs.watch !== beforeWatch) throw new Error('the assignment did not take effect');
        return 'restored';
      }
      return fsDone ? 'replaced' : 'unknown';
    });
    for (const name of CHILD_PROCESS_NAMES) {
      step(`child_process.${name}`, () => {
        if (!cpStarted) return null;
        const now = childProcess[name];
        if (now === beforeCp[name]) return null;
        if (cpDone && now === ourCp[name]) {
          childProcess[name] = beforeCp[name];
          if (childProcess[name] !== beforeCp[name]) throw new Error('the assignment did not take effect');
          return 'restored';
        }
        return cpDone ? 'replaced' : 'unknown';
      });
    }
    return result;
  };

  try {
    cpStarted = true;
    restoreChildProcess = diag.installChildProcess(childProcess);
    ourCp = Object.fromEntries(CHILD_PROCESS_NAMES.map((n) => [n, childProcess[n]]));
    cpDone = true;
    if (rawFs) {
      fsStarted = true;
      restoreFs = diag.installFsWatch(fs);
      ourWatch = fs.watch;
      fsDone = true;
    }

    // TypeScript is required by Nest with an absolute path (require.resolve('typescript', ...)), so it is recognised by its resolved file name
    ourLoad = function loadObserved(request, ...rest) {
      const loaded = originalLoad.call(this, request, ...rest);
      try {
        if (typeof request === 'string' && (request === 'typescript' || /[\\/]typescript[\\/]lib[\\/]typescript\.js$/i.test(request))) return diag.wrapTypescript(loaded);
      } catch {
        // observation only
      }
      return loaded;
    };
    Module._load = ourLoad;
    loadSet = true;

    // ORDER: the exit listener is registered and VERIFIED before WATCHER_STARTED is written, so an activation that cannot get its listener fails without leaving a WATCHER_STARTED that no WATCHER_STOPPED can follow.
    // (A failure after this point, for example while the fields of WATCHER_STARTED are built, is rolled back with the listener removed again.)
    // Nothing in here may change how the watcher exits. A pending WATCHER_STARTED gets its single attempt first, the fields (statistics included) are built after it, and WATCHER_STOPPED is attempted whatever the
    // first attempt did; the two attempts are protected separately inside the gate. Anything that was caught is kept in memory (`exitFailure`) and reported in ONE stderr line that names, per attempt, the error
    // class only: an Error instance gives its string `code` or its `name`, anything else gives the word `error`; the message is never printed (it could carry a path or a value). Nothing is written to the log
    // from a catch.
    const reportExitFailure = (labels) => {
      exitFailure = labels.join('; ');
      exitFailureReported = writeStderr(`[nest-watch-diagnostics] the exit handler failed (${exitFailure}); the exit code of the watcher is not affected and nothing more is written.\n`);
    };
    exitHandler = (code) => {
      try {
        gate.stop(() => ({
          exitCode: code,
          uptimeMs: Math.round(process.uptime() * 1000),
          selfEventsSuppressed: diag.state.selfEventsSuppressed,
          logStats: stats(),
          source: 'process exit event',
        }));
        const caught = gate.stopFailures();
        if (caught.length > 0) reportExitFailure(caught.map((c) => `${c.attempt}: ${errorLabel(c.error)}`));
      } catch (error) {
        reportExitFailure([`handler: ${errorLabel(error)}`]);
      }
    };
    exitAttempted = true;
    process.on('exit', exitHandler);
    // a registration that returns normally but changed nothing is not a success: without the listener there would be no WATCHER_STOPPED
    if (!process.listeners('exit').includes(exitHandler)) throw new Error('the exit listener was not registered');

    gate.started({
      diagnosticsVersion: 4,
      initializationGraceMs: DEFAULT_INITIALIZATION_GRACE_MS,
      nodeVersion: process.version,
      platform: process.platform,
      cwd: process.cwd(),
      argv: sanitizeArgv(process.argv.slice(1)),
      execArgv: sanitizeArgv(process.execArgv),
      logDir,
      logDirCanonical: canonicalDir,
      destinationGuard: 'canonical destination; per-segment mkdir; check before every append; validateDir at first mkdir and rotation; invalid is permanent, unverifiable refuses one operation and is retried with no limit',
      rawFsEvents: rawFs,
      hooks: ['typescript reportWatchStatus', 'typescript sys.watchFile', 'typescript sys.watchDirectory', rawFs ? 'fs.watch listeners' : 'fs.watch listeners (disabled)', 'child_process'],
      limitations: [
        'the file that triggered a compilation is only known as the concrete paths delivered after initialization and before it (triggerPathKnown); events without a path, and events within the initialization window, are never a known trigger',
        'ON_SUCCESS_CALLED is inferred from the status text',
        'the node process of the API (grandchild) is not visible; its pid must come from a read-only process snapshot',
        'a hard kill of the watcher produces no WATCHER_STOPPED',
      ],
      source: 'preload',
    });

  } catch (error) {
    let outcome;
    try {
      outcome = rollback();
    } catch (rollbackError) {
      outcome = { restored: [], replaced: [], unknown: [], failed: [`the rollback itself (${errorLabel(rollbackError)})`] };
    }
    const leftOver = outcome.replaced.length + outcome.unknown.length + outcome.failed.length;
    const part = (label, list) => (list.length > 0 ? `; ${label}: ${list.join(', ')}` : '');
    writeStderr(`[nest-watch-diagnostics] could not start (${errorLabel(error)}); ${leftOver === 0
      ? `every hook this activation had installed was removed and the watcher runs without diagnostics (removed: ${outcome.restored.length > 0 ? outcome.restored.join(', ') : 'none'})`
      : `hooks removed: ${outcome.restored.length > 0 ? outcome.restored.join(', ') : 'none'}${part('left alone because they are no longer the ones this activation installed (something else replaced them)', outcome.replaced)}${part('left alone because an installer failed half way and who owns the change cannot be established', outcome.unknown)}${part('restoration FAILED', outcome.failed)}; the process stays partly instrumented`}.\n`);
    return null;
  }

  return { logger, guard, stats, diag, log, exitFailure: () => exitFailure, exitFailureReported: () => exitFailureReported, logDir, canonicalDir, restore: () => { restoreChildProcess(); restoreFs(); Module._load = originalLoad; } };
}

let active = null;
if (process.env.NEST_WATCH_DIAG_FORCE === '1' || isNestStartWatch(process.argv)) {
  try {
    active = activate();
  } catch (error) {
    writeStderr(`[nest-watch-diagnostics] could not start (${errorLabel(error)}); the watcher runs without diagnostics.\n`);
  }
}

module.exports = { isNestStartWatch, activate, createDestinationGuard, createStartedGate, errorLabel, CHILD_PROCESS_NAMES, REPO_ROOT, active };
