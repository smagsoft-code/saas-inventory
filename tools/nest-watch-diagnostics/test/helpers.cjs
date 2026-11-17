'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createLogger } = require('../lib/log.cjs');
const { createDiagnostics } = require('../lib/hooks.cjs');

function makeTmp(prefix = 'nwd-') {
  // realpath: os.tmpdir() can be an 8.3 short path on Windows (LONGNA~1), which libuv's recursive fs.watch asserts on
  return fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), prefix));
}

function readEvents(files) {
  const events = [];
  for (const file of files) {
    if (!fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) if (line.trim()) events.push(JSON.parse(line));
  }
  return events;
}

/** A diagnostics instance wired to a real logger in a temporary directory and a controllable clock. */
function makeWorld(options = {}) {
  const tmp = options.tmp || makeTmp();
  const repoRoot = options.repoRoot || path.join(tmp, 'repo');
  const logDir = options.logDir || path.join(tmp, 'logs');
  let t = options.start ?? Date.parse('2026-11-04T13:41:17.900Z');
  const clock = { now: options.now || (() => t), advance: (ms) => { t += ms; }, set: (ms) => { t = ms; } };
  const logger = createLogger({ dir: logDir, runId: 'test-run', now: clock.now, pid: 1111, ppid: 2222, stderr: () => {}, ...(options.logger || {}) });
  const diag = createDiagnostics({ log: logger.log, repoRoot, logDir, now: clock.now, pid: 1111, ppid: 2222, ...(options.diag || {}) });
  return { tmp, repoRoot, logDir, clock, logger, diag, events: () => readEvents(logger.files()), names: () => readEvents(logger.files()).map((e) => e.event) };
}

async function waitFor(predicate, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = predicate();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

/**
 * A COPY of the tool inside a throw-away repository: its preload derives its repository root from its own location (`resolve(__dirname, '..', '..')`), so the allowed log root is
 * `<fakeRepo>/scratchpad` and nothing here can touch the real repository. Used to exercise the preload in a child process with a log directory that the allowlist accepts.
 */
function makeFakeRepo() {
  const fakeRepo = fs.realpathSync.native(makeTmp());
  const realToolDir = path.resolve(__dirname, '..');
  const toolDir = path.join(fakeRepo, 'tools', 'nest-watch-diagnostics');
  fs.mkdirSync(path.join(toolDir, 'lib'), { recursive: true });
  fs.copyFileSync(path.join(realToolDir, 'preload.cjs'), path.join(toolDir, 'preload.cjs'));
  for (const file of fs.readdirSync(path.join(realToolDir, 'lib'))) fs.copyFileSync(path.join(realToolDir, 'lib', file), path.join(toolDir, 'lib', file));
  return { fakeRepo, preload: path.join(toolDir, 'preload.cjs'), logDir: path.join(fakeRepo, 'scratchpad', 'diagnostics', 'nest-watch') };
}

/**
 * The environment of a test CHILD process: the given base (default: this process' environment) WITHOUT `NODE_OPTIONS` (a `--require` of the real preload kept there by an operator could be loaded, forced,
 * inside a child that runs in a fake repository), WITHOUT `NODE_V8_COVERAGE` (a child would write coverage files into the operator's directory) and WITHOUT any `NEST_WATCH_DIAG_*` variable (the operator's
 * log directory, size limits or forced activation must never leak into a child); names are compared case-insensitively, as Windows does. What a test passes in `extra` is added afterwards and is kept.
 * The environment of the test process itself is never modified. Nothing here sets a working directory: every child works with absolute paths of its fake repository (see README, Tests).
 * @param {Record<string, string>} [extra] variables the child needs
 * @param {Record<string, string|undefined>} [base]
 */
function childEnv(extra = {}, base = process.env) {
  const env = {};
  for (const [key, value] of Object.entries(base)) {
    const name = key.toUpperCase();
    if (value === undefined || name === 'NODE_OPTIONS' || name === 'NODE_V8_COVERAGE' || name.startsWith('NEST_WATCH_DIAG_')) continue;
    env[key] = value;
  }
  return { ...env, ...extra };
}

module.exports = { makeTmp, readEvents, makeWorld, waitFor, makeFakeRepo, childEnv };
