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

module.exports = { makeTmp, readEvents, makeWorld, waitFor };
