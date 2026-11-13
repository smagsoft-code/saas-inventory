'use strict';
// Structured (JSONL) event log for the Nest watcher diagnostics.
// Guarantees: a failure to write never throws and never blocks the caller; nothing is ever deleted (when the size limit is reached the
// log moves to a NEW numbered file, and after maxFiles files it stops writing); the directory is refused when it sits inside the file
// graph that Nest/TypeScript watch, so the log cannot cause the recompilation it is meant to explain.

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

/** Directories (relative to the repository root) that Nest/TypeScript watch or write: a log must never live in any of them. */
const WATCHED_OR_WRITTEN = ['apps/api', 'packages', 'database', 'tools/pg-verify'];

/** Returns null when `dir` is acceptable, or the reason it is not. */
function logDirProblem(dir, repoRoot) {
  const candidates = [nodePath.resolve(dir)];
  try {
    candidates.push(nodeFs.realpathSync(dir));
  } catch {
    // the directory does not exist yet
  }
  for (const c of candidates) {
    if (c.split(/[\\/]/).includes('node_modules')) return 'inside a node_modules directory';
    for (const w of WATCHED_OR_WRITTEN) {
      if (isInside(c, nodePath.join(repoRoot, ...w.split('/')))) return `inside ${w}, which Nest/TypeScript watch or write`;
    }
  }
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
  const warned = new Set();

  const warnOnce = (key, message) => {
    if (warned.has(key)) return;
    warned.add(key);
    stderr(`[nest-watch-diagnostics] ${message}\n`);
  };

  const fileName = (index) => nodePath.join(dir, index === 1 ? `nest-watch-${runId}.jsonl` : `nest-watch-${runId}.${index}.jsonl`);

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
        fileIndex += 1;
        bytes = 0;
        if (fileIndex > maxFiles) {
          disabled = 'file-limit';
          dropped += 1;
          warnOnce('limit', `log limit reached (${maxFiles} files of ${maxBytes} bytes); no further events are written. Nothing was deleted.`);
          return null;
        }
      }
      if (!dirReady) {
        fsImpl.mkdirSync(dir, { recursive: true, mode: 0o700 });
        dirReady = true;
      }
      fsImpl.appendFileSync(fileName(fileIndex), line, { flag: 'a', mode: 0o600 });
      bytes += lineBytes;
      lastSeq = seq;
      consecutiveErrors = 0;
      return seq;
    } catch (error) {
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
    stats: () => ({ seq, fileIndex, bytes, dropped, writeErrors, disabled }),
  };
}

module.exports = { createLogger, logDirProblem, isInside, DEFAULT_MAX_BYTES, DEFAULT_MAX_FILES };
