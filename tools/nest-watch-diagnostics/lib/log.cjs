'use strict';
// Structured (JSONL) event log for the Nest watcher diagnostics.
// Properties: a failure to write is never thrown to the caller (writes are SYNCHRONOUS, so the caller does wait for the I/O of each record; that cost is not measured);
// nothing is ever deleted by this module (when the size limit is reached the log moves to a NEW numbered file, and after maxFiles files it stops writing); the directory is refused
// when it sits inside the file graph that Nest/TypeScript watch, so the log is not meant to cause the recompilation it is meant to explain (a destination check is a point-in-time
// answer, see the TOCTOU note on `logDirProblem`).

const nodePath = require('node:path');
const nodeFs = require('node:fs');
const { sanitizeValue } = require('./sanitize.cjs');

const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;
const DEFAULT_MAX_FILES = 20;
const MAX_LINE_BYTES = 16 * 1024;
const MAX_CONSECUTIVE_WRITE_ERRORS = 5;

function norm(p) {
  const r = nodePath.resolve(p);
  return process.platform === 'win32' ? r.toLowerCase() : r;
}

function isInside(child, parent) {
  const c = norm(child);
  const p = norm(parent);
  return c === p || c.startsWith(p.endsWith(nodePath.sep) ? p : p + nodePath.sep);
}

/** Directories (relative to the repository root) that Nest/TypeScript watch or write: a log must never live in any of them. Kept as a SECOND check behind the allowlist below. */
const WATCHED_OR_WRITTEN = ['apps/api', 'packages', 'database', 'tools/pg-verify'];

/** Directory names that live under scratchpad/ but must never receive a log: PostgreSQL data directories (development and disposable) and Git metadata. Lower case; compared case-insensitively. */
const PROTECTED_NAMES = ['.dev-pgdata', '.verify-pgdata', '.git'];

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

/** win32 only: null or the reason an (already absolute) path has a segment that Win32 would rewrite or that names a stream or a device. The drive prefix (C:\ or \\server\share) is skipped. */
function windowsSegmentProblem(abs) {
  const root = nodePath.parse(abs).root;
  for (const segment of abs.slice(root.length).split(/[\\/]/).filter(Boolean)) {
    if (/[<>:"|?*\u0000-\u001f]/.test(segment)) return 'unacceptable: a path segment has characters that are invalid or name an alternate data stream on Windows';
    if (/[. ]$/.test(segment)) return 'unacceptable: a path segment ends with a dot or a space (Win32 rewrites it)';
    if (WINDOWS_RESERVED.test(segment)) return 'unacceptable: a path segment is a reserved device name on Windows';
  }
  return null;
}

/** The ONLY place (relative to the repository root) where the diagnostics may write. It is git-ignored and outside everything Nest/TypeScript watch or write. */
const ALLOWED_LOG_ROOT = ['scratchpad'];

function realpathOf(p, fsImpl) {
  // `.native` expands Windows 8.3 short names (LONGNA~1), which the JS implementation of realpath does not
  const fn = typeof fsImpl.realpathSync.native === 'function' ? fsImpl.realpathSync.native : fsImpl.realpathSync;
  return fn(p);
}

/**
 * Canonical form of a path: the deepest EXISTING ancestor is resolved with realpath (symlinks, junctions, 8.3 aliases) and the segments that do not exist yet are re-appended.
 * Only "does not exist" (ENOENT / ENOTDIR) lets the walk go up; any other failure (EACCES, EPERM, ELOOP, a dangling link…) is thrown, so the caller fails CLOSED.
 * A relative path is resolved against the current working directory. The result is a point-in-time answer: see the TOCTOU note on `logDirProblem`.
 */
function canonicalPath(p, fsImpl = nodeFs) {
  const missing = [];
  let current = nodePath.resolve(p);
  for (;;) {
    let exists = true;
    try {
      fsImpl.lstatSync(current);
    } catch (error) {
      if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) exists = false;
      else throw error;
    }
    if (exists) {
      // `lstat` succeeded, so the name EXISTS (a dangling symlink / junction does too): if realpath then fails (ENOENT included) the error propagates and the caller refuses
      const real = realpathOf(current, fsImpl);
      if (missing.length > 0 && !fsImpl.statSync(real).isDirectory()) throw Object.assign(new Error('the deepest existing ancestor is not a directory'), { code: 'ENOTDIR' });
      return missing.length === 0 ? real : nodePath.join(real, ...missing.reverse());
    }
    const parent = nodePath.dirname(current);
    if (parent === current) throw Object.assign(new Error('no existing ancestor'), { code: 'ENOENT' });
    missing.push(nodePath.basename(current));
    current = parent;
  }
}

/**
 * Returns null when `dir` is acceptable, or the reason it is not. ALLOWLIST: the CANONICAL destination must be inside the CANONICAL `<repoRoot>/scratchpad`, and (second check, the old
 * denylist) neither it nor that root may be inside a directory Nest/TypeScript watch or write or a `node_modules`. If the destination cannot be verified the answer is a problem (fail closed).
 * Residual risk (TOCTOU): this is a check at one moment. A component of the path replaced by a symlink / junction AFTER the check and BEFORE the directory is created or written is not
 * prevented; when the caller gives `createLogger` a `validateDir` the logger re-runs the check before it creates the directory and whenever it opens a rotated file, which narrows the window but does not
 * close it. `preload.cjs` does pass `validateDir` (together with a guarded `fsImpl` that also checks before every append and creates the directory one segment at a time: see
 * `createDestinationGuard`); its own residual windows are described there. This is not a security boundary against someone who can already write inside the repository: the operator chooses the directory.
 * @param {string} dir @param {string} repoRoot @param {{ fsImpl?: typeof nodeFs }} [options]
 */
function logDirProblem(dir, repoRoot, options = {}) {
  const fsImpl = options.fsImpl || nodeFs;
  // Windows: segments that Win32 rewrites or that name streams / devices are never accepted (they are not canonicalised by realpath when they do not exist yet)
  if ((options.platform || process.platform) === 'win32') {
    const bad = windowsSegmentProblem(nodePath.resolve(dir));
    if (bad) return bad;
  }
  let candidate;
  let allowedRoot;
  let repoCanonical;
  try {
    candidate = canonicalPath(dir, fsImpl);
    allowedRoot = canonicalPath(nodePath.join(repoRoot, ...ALLOWED_LOG_ROOT), fsImpl);
    repoCanonical = canonicalPath(repoRoot, fsImpl);
  } catch (error) {
    return `unverifiable (${error && error.code ? error.code : 'error'}); nothing is written when the destination cannot be verified`;
  }
  // the allowed root must be exactly <repo>/scratchpad, or lie OUTSIDE the repository (a junction to another disk); never the repository, one of its ancestors, or another directory inside it
  if (isInside(repoCanonical, allowedRoot)) return 'unacceptable: the allowed log root is the repository or one of its ancestors';
  if (isInside(allowedRoot, repoCanonical) && nodePath.join(repoCanonical, ...ALLOWED_LOG_ROOT).toLowerCase() !== allowedRoot.toLowerCase()) return 'unacceptable: the allowed log root resolves to another directory inside the repository';
  for (const target of [candidate, allowedRoot]) {
    const segments = target.split(/[\\/]/).map((s) => s.toLowerCase());
    if (segments.includes('node_modules')) return 'inside a node_modules directory';
    const protectedName = PROTECTED_NAMES.find((n) => segments.includes(n));
    if (protectedName) return `inside a ${protectedName} directory (database data or version control), which the diagnostics never write to`;
    for (const w of WATCHED_OR_WRITTEN) {
      if (isInside(target, nodePath.join(repoCanonical, ...w.split('/')))) return `inside ${w}, which Nest/TypeScript watch or write`;
    }
  }
  if (!isInside(candidate, allowedRoot)) return `outside the allowed log root (${ALLOWED_LOG_ROOT.join('/')}/ of the repository)`;
  return null;
}

function createLogger(options) {
  const {
    dir,
    runId,
    maxBytes = DEFAULT_MAX_BYTES,
    maxFiles = DEFAULT_MAX_FILES,
    now = () => Date.now(),
    fsImpl = nodeFs,
    pid = process.pid,
    ppid = process.ppid,
    // optional: () => null | string | { transient: true, reason: string }. Run before the directory is created and whenever a rotated file is opened.
    //  - null: acceptable.
    //  - a string, or a throw: a PERMANENT problem; all writing stops (`disabled = 'dir-invalid'`). This holds even for a text that starts with "unverifiable": only the typed object below is transient.
    //  - { transient: true, reason }: the destination could not be verified right now (e.g. EBUSY). Only THIS write is dropped; nothing is switched off and the next record verifies again.
    //    (An error thrown by `fsImpl` with `transient: true` is treated the same way and is not counted as a consecutive write error.) See logDirProblem (TOCTOU).
    validateDir,
    stderr = (message) => {
      try {
        process.stderr.write(message);
      } catch {
        // nothing sensible left to do
      }
    },
  } = options;

  let seq = 0;
  let lastSeq = null;
  let fileIndex = 1;
  let bytes = 0;
  let dirReady = false;
  let disabled = null;
  let consecutiveErrors = 0;
  let writeErrors = 0;
  let dropped = 0;
  let transientRefusals = 0;
  const warned = new Set();

  const warnOnce = (key, message) => {
    if (warned.has(key)) return;
    warned.add(key);
    stderr(`[nest-watch-diagnostics] ${message}\n`);
  };

  const fileName = (index) => nodePath.join(dir, index === 1 ? `nest-watch-${runId}.jsonl` : `nest-watch-${runId}.${index}.jsonl`);

  /**
   * true when the destination is acceptable. false when it is not: for a PERMANENT problem (a string, or a throw) the log is switched off (`disabled = 'dir-invalid'`) and nothing more is written;
   * for a TRANSIENT one ({ transient: true }) only the current record is dropped and the next one verifies again. Either way nothing is deleted by this module; files and directories that were
   * created earlier (the first files, or segments of the directory) stay where they are.
   */
  function destinationStillValid() {
    if (typeof validateDir !== 'function') return true;
    let problem = null;
    try {
      problem = validateDir();
    } catch (error) {
      problem = `unverifiable (${error && error.code ? error.code : 'error'})`;
    }
    if (!problem) return true;
    if (typeof problem === 'object' && problem.transient === true) {
      dropped += 1;
      transientRefusals += 1;
      warnOnce('transient', `the log destination could not be verified (${String(problem.reason)}); this record was dropped and the next one verifies again.`);
      return false;
    }
    disabled = 'dir-invalid';
    dropped += 1;
    warnOnce('dir', `the log directory is no longer acceptable (${problem}); no further events are written.`);
    return false;
  }

  function log(event, fields = {}) {
    if (disabled) {
      dropped += 1;
      return null;
    }
    try {
      seq += 1;
      let record = {
        ts: new Date(now()).toISOString(),
        seq,
        event,
        runId,
        pid,
        ppid,
        after: lastSeq,
        ...sanitizeValue(fields),
      };
      // the fixed keys always win over a field of the same name
      record.ts = new Date(now()).toISOString();
      record.seq = seq;
      record.event = event;
      record.runId = runId;
      record.pid = pid;
      record.ppid = ppid;
      record.after = lastSeq;
      let line = `${JSON.stringify(record)}\n`;
      if (Buffer.byteLength(line) > MAX_LINE_BYTES) {
        record = { ts: record.ts, seq, event, runId, pid, ppid, after: lastSeq, truncated: true, note: 'record exceeded the line limit and its fields were dropped' };
        line = `${JSON.stringify(record)}\n`;
      }
      const lineBytes = Buffer.byteLength(line);
      if (bytes > 0 && bytes + lineBytes > maxBytes) {
        if (fileIndex + 1 > maxFiles) {
          fileIndex += 1;
          bytes = 0;
          disabled = 'file-limit';
          dropped += 1;
          warnOnce('limit', `log limit reached (${maxFiles} files of ${maxBytes} bytes); no further events are written. Nothing was deleted.`);
          return null;
        }
        // a new file is about to be opened: check the destination again BEFORE committing to the new file, so that a refusal (transient or not) leaves the
        // file index and byte count untouched and the next record goes through this same check again
        if (dirReady && !destinationStillValid()) return null;
        fileIndex += 1;
        bytes = 0;
      }
      if (!dirReady) {
        if (!destinationStillValid()) return null;
        fsImpl.mkdirSync(dir, { recursive: true, mode: 0o700 });
        dirReady = true;
      }
      fsImpl.appendFileSync(fileName(fileIndex), line, { flag: 'a', mode: 0o600 });
      bytes += lineBytes;
      lastSeq = seq;
      consecutiveErrors = 0;
      return seq;
    } catch (error) {
      if (error && error.transient === true) {
        // the destination could not be verified for this operation (the guard refused it): drop the record, switch nothing off, and do not count it towards the consecutive-error limit
        dropped += 1;
        transientRefusals += 1;
        warnOnce('transient', `the log destination could not be verified (${error.code || 'error'}); this record was dropped and the next one verifies again.`);
        return null;
      }
      writeErrors += 1;
      consecutiveErrors += 1;
      dropped += 1;
      warnOnce('write', `could not write the diagnostics log (${error && error.code ? error.code : 'error'}); the watcher is not affected.`);
      if (consecutiveErrors >= MAX_CONSECUTIVE_WRITE_ERRORS) disabled = 'write-errors';
      return null;
    }
  }

  return {
    log,
    files: () => Array.from({ length: fileIndex }, (_, i) => fileName(i + 1)),
    stats: () => ({ seq, fileIndex, bytes, dropped, writeErrors, transientRefusals, disabled }),
  };
}

module.exports = { createLogger, logDirProblem, canonicalPath, isInside, DEFAULT_MAX_BYTES, DEFAULT_MAX_FILES };
