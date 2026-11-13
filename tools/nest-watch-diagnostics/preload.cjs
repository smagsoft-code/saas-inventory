'use strict';
// Preload for `nest start --watch` (diagnostics for INC-B54-02). Usage (see README.md):
//   node --require <repo>/tools/nest-watch-diagnostics/preload.cjs node_modules/@nestjs/cli/bin/nest.js start --watch      (from apps/api)
// It activates ONLY inside the process that runs `nest.js start --watch`; in every other process that loads it (the API child, tools)
// it returns immediately without touching anything. It never kills, spawns or delays anything, and logs outside the watched file graph.

const nodePath = require('node:path');

const REPO_ROOT = nodePath.resolve(__dirname, '..', '..');

function isNestStartWatch(argv) {
  const script = argv[1] || '';
  if (!/[\\/]@nestjs[\\/]cli[\\/]bin[\\/]nest\.js$/i.test(script)) return false;
  const rest = argv.slice(2);
  return rest.includes('start') && (rest.includes('--watch') || rest.includes('-w'));
}

function activate(overrides = {}) {
  const crypto = require('node:crypto');
  const fs = require('node:fs');
  const childProcess = require('node:child_process');
  /** @type {any} Module._load is not part of the public typings */
  const Module = require('node:module');
  const { createLogger, logDirProblem } = require('./lib/log.cjs');
  const { createDiagnostics, DEFAULT_INITIALIZATION_GRACE_MS } = require('./lib/hooks.cjs');
  const { sanitizeArgv } = require('./lib/sanitize.cjs');

  const logDir = nodePath.resolve(overrides.logDir || process.env.NEST_WATCH_DIAG_DIR || nodePath.join(REPO_ROOT, 'scratchpad', 'diagnostics', 'nest-watch'));
  const problem = logDirProblem(logDir, REPO_ROOT);
  if (problem) {
    process.stderr.write(`[nest-watch-diagnostics] disabled: the log directory is ${problem}.\n`);
    return null;
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const runId = `${stamp}-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;
  const maxBytes = Number(process.env.NEST_WATCH_DIAG_MAX_BYTES) || undefined;
  const logger = createLogger({ dir: logDir, runId, maxBytes });
  const diag = createDiagnostics({ log: logger.log, repoRoot: REPO_ROOT, logDir });

  const rawFs = process.env.NEST_WATCH_DIAG_RAW_FS !== '0';
  const restoreChildProcess = diag.installChildProcess(childProcess);
  const restoreFs = rawFs ? diag.installFsWatch(fs) : () => {};

  // TypeScript is required by Nest with an absolute path (require.resolve('typescript', ...)), so it is recognised by its resolved file name
  const originalLoad = Module._load;
  Module._load = function loadObserved(request, ...rest) {
    const loaded = originalLoad.call(this, request, ...rest);
    try {
      if (typeof request === 'string' && (request === 'typescript' || /[\\/]typescript[\\/]lib[\\/]typescript\.js$/i.test(request))) return diag.wrapTypescript(loaded);
    } catch {
      // observation only
    }
    return loaded;
  };

  logger.log('WATCHER_STARTED', {
    diagnosticsVersion: 3,
    initializationGraceMs: DEFAULT_INITIALIZATION_GRACE_MS,
    nodeVersion: process.version,
    platform: process.platform,
    cwd: process.cwd(),
    argv: sanitizeArgv(process.argv.slice(1)),
    execArgv: sanitizeArgv(process.execArgv),
    logDir,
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

  process.on('exit', (code) => {
    logger.log('WATCHER_STOPPED', {
      exitCode: code,
      uptimeMs: Math.round(process.uptime() * 1000),
      selfEventsSuppressed: diag.state.selfEventsSuppressed,
      logStats: logger.stats(),
      source: 'process exit event',
    });
  });

  return { logger, diag, logDir, restore: () => { restoreChildProcess(); restoreFs(); Module._load = originalLoad; } };
}

let active = null;
if (process.env.NEST_WATCH_DIAG_FORCE === '1' || isNestStartWatch(process.argv)) {
  try {
    active = activate();
  } catch (error) {
    process.stderr.write(`[nest-watch-diagnostics] could not start (${error && error.code ? error.code : 'error'}); the watcher runs without diagnostics.\n`);
  }
}

module.exports = { isNestStartWatch, activate, REPO_ROOT, active };
