'use strict';
// Block 5.9: events delivered while TypeScript creates its watchers are initialization, not file changes. All deterministic: a fake clock, fake TypeScript, fake fs.watch.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { createDiagnostics, DEFAULT_INITIALIZATION_GRACE_MS } = require('../lib/hooks.cjs');
const { makeWorld } = require('./helpers.cjs');

const T0 = Date.parse('2026-11-04T14:39:23.316Z'); // the watcher of Block 5.8 started here
const d = (code, messageText) => ({ code, messageText });

/** A watcher "started" the way Nest does it, with a handle to deliver events through both layers (TypeScript's watchFile callback and the raw fs.watch listener). */
function start(options = {}) {
  const w = makeWorld({ start: T0, ...options });
  const files = new Map();
  const sys = { watchFile(file, cb) { files.set(file, cb); return { close() {} }; }, watchDirectory() { return { close() {} }; } };
  const ts = { sys, createWatchCompilerHost(...args) { return { reportWatchStatus: args[5] }; } };
  const returned = [];
  w.diag.wrapTypescript(ts).createWatchCompilerHost('tsconfig.json', {}, sys, null, () => {}, (...a) => { returned.push(a); return 'delegated'; });
  const rawListeners = [];
  const fakeFs = { watch(dir, options2, listener) { rawListeners.push({ dir, listener }); return { close() {} }; } };
  w.diag.installFsWatch(fakeFs);
  const status = (code, text, errors) => w.diag.wrapReportWatchStatus((x) => x)(d(code, text), '\n', {}, errors);
  const api = {
    w,
    status,
    returned,
    at: (ms) => w.clock.set(T0 + ms),
    started: (ms, kind = 'initial') => { api.at(ms); status(kind === 'initial' ? 6031 : 6032, kind === 'initial' ? 'Starting compilation in watch mode...' : 'File change detected. Starting incremental compilation...'); },
    result: (ms, errors = 0) => { api.at(ms); status(errors === 0 ? 6194 : 6193, errors === 0 ? 'Found 0 errors. Watching for file changes.' : `Found ${errors} errors. Watching for file changes.`, errors); },
    /** the TypeScript layer: the callback TypeScript registered through the wrapped system */
    ts: (ms, file) => { api.at(ms); sys.watchFile(file, () => {}, 250); files.get(file)(file, 1); },
    /** the raw layer: the fs.watch listener; name === null is an event without a file name */
    raw: (ms, dir, name) => { api.at(ms); fakeFs.watch(dir, { recursive: true }, () => {}); rawListeners.at(-1).listener('change', name); },
    details: () => w.events().filter((e) => e.event === 'FILE_CHANGE_DETAILS'),
    detected: () => w.events().filter((e) => e.event === 'FILE_CHANGE_DETECTED'),
  };
  return api;
}

const src = (s, ...rest) => path.join(s.w.repoRoot, 'apps', 'api', 'src', ...rest);
const nm = (s, ...rest) => path.join(s.w.repoRoot, 'node_modules', ...rest);

test('events during the initial compilation, and inside the window after it, are initialization: logged, never queued as candidate triggers', () => {
  const s = start();
  s.started(2793);
  s.ts(5000, src(s, 'a.ts')); // while the first compilation runs
  s.result(23620);
  s.ts(23650, src(s, 'b.ts')); // 30 ms after the first result
  const ev = s.details();
  assert.deepEqual(ev.map((e) => e.phase), ['initialization', 'initialization']);
  assert.deepEqual(ev.map((e) => e.pendingForBuild), [null, null]);
  assert.equal(s.w.diag.state.stats.total, 0);
  assert.equal(ev[0].duringBuildId, 1);
  assert.ok(ev.every((e) => e.path), 'they are still traceable with their path');
});

test('REGRESSION 5.8: the 142 events that arrived 36-124 ms after the first result do not contaminate the next compilation', () => {
  const s = start();
  s.started(2793);
  s.result(23620);
  // WATCHER_STARTED / ON_SUCCESS_CALLED / CHILD_STARTED are logged by their own hooks; the burst follows them
  const cp = { spawn: () => Object.assign(new EventEmitter(), { pid: 15500 }), exec() {}, execFile() {}, execSync() {}, execFileSync() {}, spawnSync() {}, fork() {} };
  s.w.diag.installChildProcess(cp);
  s.at(23633);
  const child = cp.spawn('node', ['--enable-source-maps', 'dist/main'], { shell: true });
  s.at(23654);
  child.emit('spawn');
  // 71 events without a name, 69 TypeScript-level callbacks (each preceded by its raw null event), one raw event on the src directory and one on node_modules — as in the log
  let n = 0;
  const when = () => 23656 + Math.round((n++ * 88) / 142);
  s.raw(when(), src(s), null); // raw, no file name
  s.raw(when(), nm(s), 'reflect-metadata');
  for (let i = 0; i < 69; i += 1) {
    s.raw(when(), nm(s, 'rxjs', 'op'), null);
    s.ts(when(), nm(s, 'rxjs', 'dist', 'types', `op${i}.d.ts`));
  }
  s.raw(when(), nm(s), null);
  s.raw(when(), src(s), 'administration');
  const burst = s.details();
  assert.equal(burst.length, 142);
  assert.ok(burst.every((e) => e.phase === 'initialization'));
  assert.ok(burst.every((e) => e.pendingForBuild === null));
  assert.equal(s.w.diag.state.stats.total, 0, 'nothing reaches the real queue');
  // an hour later a compilation starts for a reason the log does not show
  s.started(65 * 60 * 1000, 'incremental');
  const [fcd] = s.detected();
  assert.equal(fcd.triggerPathKnown, false);
  assert.equal(fcd.triggerKind, 'initialization-events-only');
  assert.equal(fcd.realEvents, 0);
  assert.equal(fcd.eventsSinceLastBuild, 0);
  assert.deepEqual(fcd.paths, []);
  assert.equal(fcd.initializationEvents, 142);
  assert.ok(fcd.initializationConcretePaths.length > 0, 'the initialization events stay visible, labelled as such');
});

test('REGRESSION 5.8 + a real change after initialization: the change is identified', () => {
  const s = start();
  s.started(2793);
  s.result(23620);
  for (let i = 0; i < 20; i += 1) s.ts(23656 + i, nm(s, 'x', `f${i}.d.ts`)); // start-up noise
  const file = src(s, 'app.module.ts');
  s.ts(10 * 60 * 1000, file); // ten minutes later someone edits a source file
  s.raw(10 * 60 * 1000 + 1, src(s), 'app.module.ts');
  s.started(10 * 60 * 1000 + 250, 'incremental');
  const [fcd] = s.detected();
  assert.equal(fcd.triggerPathKnown, true);
  assert.equal(fcd.triggerKind, 'path-observed');
  assert.deepEqual(fcd.paths, [file], 'one path, although two layers reported it');
  assert.deepEqual(fcd.realByLayer, { raw: 1, typescript: 1 });
  assert.equal(fcd.initializationEvents, 20);
  assert.deepEqual(fcd.areas, ['apps/api/src']);
  const real = s.details().filter((e) => e.phase === 'running');
  assert.deepEqual(real.map((e) => [e.layer, e.pendingForBuild]), [['typescript', 2], ['raw', 2]]);
});

test('a real event that arrives DURING a later compilation is kept for the next one and says which compilation it arrived in', () => {
  const s = start();
  s.started(1000);
  s.result(2000);
  s.started(60_000, 'incremental'); // build 2 is running
  s.ts(60_100, src(s, 'late.ts'));
  const during = s.details().at(-1);
  assert.deepEqual([during.phase, during.duringBuildId, during.pendingForBuild], ['running', 2, 3]);
  s.result(60_500);
  s.started(60_800, 'incremental'); // build 3
  const [, fcd3] = s.detected();
  assert.equal(fcd3.buildId, 3);
  assert.deepEqual(fcd3.paths, [src(s, 'late.ts')]);
  assert.equal(fcd3.triggerPathKnown, true);
});

test('an event without a path stays "unknown origin": in initialization it is only counted, afterwards it is counted apart and never becomes a known path', () => {
  const s = start();
  s.started(0);
  s.result(100);
  s.raw(150, src(s), null); // initialization, no name
  s.raw(10_000, src(s), null); // running, no name
  const [a, b] = s.details();
  assert.deepEqual([a.phase, a.origin, a.path], ['initialization', 'unknown', null]);
  assert.deepEqual([b.phase, b.origin, b.path], ['running', 'unknown', null]);
  s.started(10_300, 'incremental');
  const [fcd] = s.detected();
  assert.equal(fcd.triggerPathKnown, false);
  assert.equal(fcd.triggerKind, 'unknown-origin-events-only');
  assert.equal(fcd.unknownOriginEvents, 1);
  assert.deepEqual(fcd.paths, []);
  // and with a concrete path next to it, only the concrete path is a known trigger
  s.result(10_600);
  s.raw(20_000, src(s), null);
  s.ts(20_001, src(s, 'real.ts'));
  s.started(20_300, 'incremental');
  const fcd3 = s.detected()[1];
  assert.deepEqual([fcd3.triggerPathKnown, fcd3.unknownOriginEvents, fcd3.paths], [true, 1, [src(s, 'real.ts')]]);
});

test('several real events with different paths keep their order and are all reported', () => {
  const s = start();
  s.started(0);
  s.result(100);
  const files = ['one.ts', 'two.ts', 'three.ts'].map((f) => src(s, f));
  files.forEach((f, i) => s.ts(10_000 + i * 10, f));
  s.started(10_300, 'incremental');
  const real = s.details();
  assert.deepEqual(real.map((e) => e.path), files);
  assert.ok(real.every((e, i) => i === 0 || e.seq > real[i - 1].seq), 'sequence is preserved');
  assert.deepEqual(s.detected()[0].paths, files);
  assert.equal(s.detected()[0].distinctPaths, 3);
});

test('the window boundary is deterministic: [first result, first result + grace) is initialization, the end instant itself is real', () => {
  const s = start();
  s.started(0);
  s.result(1000);
  const g = DEFAULT_INITIALIZATION_GRACE_MS;
  s.ts(1000, src(s, 'at-result.ts')); // the very instant of the result
  s.ts(1000 + g - 1, src(s, 'one-ms-before-end.ts'));
  s.ts(1000 + g, src(s, 'exactly-at-end.ts'));
  s.ts(1000 + g + 1, src(s, 'one-ms-after-end.ts'));
  const phases = Object.fromEntries(s.details().map((e) => [path.basename(e.path), e.phase]));
  assert.deepEqual(phases, { 'at-result.ts': 'initialization', 'one-ms-before-end.ts': 'initialization', 'exactly-at-end.ts': 'running', 'one-ms-after-end.ts': 'running' });
  s.started(1000 + g + 300, 'incremental');
  const [fcd] = s.detected();
  assert.deepEqual(fcd.paths.map((p) => path.basename(p)), ['exactly-at-end.ts', 'one-ms-after-end.ts']);
  assert.deepEqual(fcd.initializationConcretePaths.map((p) => path.basename(p)), ['at-result.ts', 'one-ms-before-end.ts']);
  assert.equal(fcd.triggerPathKnown, true);
});

test('the window is configurable internally and an invalid value falls back to the default', () => {
  const short = start({ diag: { initializationGraceMs: 50 } });
  short.started(0);
  short.result(100);
  short.ts(149, src(short, 'a.ts'));
  short.ts(150, src(short, 'b.ts'));
  assert.deepEqual(short.details().map((e) => e.phase), ['initialization', 'running']);
  const bad = start({ diag: { initializationGraceMs: -5 } });
  bad.started(0);
  bad.result(100);
  bad.ts(100 + DEFAULT_INITIALIZATION_GRACE_MS - 1, src(bad, 'a.ts'));
  bad.ts(100 + DEFAULT_INITIALIZATION_GRACE_MS, src(bad, 'b.ts'));
  assert.deepEqual(bad.details().map((e) => e.phase), ['initialization', 'running']);
  const first = bad.w.events().find((e) => e.event === 'COMPILATION_SUCCEEDED');
  assert.equal(first.initializationGraceMs, DEFAULT_INITIALIZATION_GRACE_MS);
  assert.equal(first.initializationEndsAt, new Date(T0 + 100 + DEFAULT_INITIALIZATION_GRACE_MS).toISOString());
});

test('a failed first compilation also ends the initial phase; before any result everything is initialization', () => {
  const s = start();
  s.started(0);
  s.ts(5_000, src(s, 'during-first.ts')); // no result yet, however late
  s.result(10_000, 2);
  s.ts(10_000 + DEFAULT_INITIALIZATION_GRACE_MS, src(s, 'after.ts'));
  assert.deepEqual(s.details().map((e) => e.phase), ['initialization', 'running']);
});

test('no events at all: no trigger is invented', () => {
  const s = start();
  s.started(0);
  s.result(100);
  s.started(50_000, 'incremental');
  const [fcd] = s.detected();
  assert.deepEqual([fcd.triggerPathKnown, fcd.triggerKind, fcd.realEvents, fcd.initializationEvents, fcd.unknownOriginEvents, fcd.paths], [false, 'none-observed', 0, 0, 0, []]);
});

test('a watcher placed on a FILE reports its base name: the path is that file, not file/basename; on a directory the name is appended', () => {
  const s = start();
  s.started(0);
  s.result(100);
  const file = nm(s, 'rxjs', 'audit.d.ts');
  s.raw(10_000, file, 'audit.d.ts');
  s.raw(10_001, src(s), 'auth');
  const [a, b] = s.details();
  assert.equal(a.path, file);
  assert.equal(b.path, src(s, 'auth'));
});

test('every record carries the time since the last compilation result, so bursts right after a compile can be told apart offline', () => {
  const s = start();
  s.started(0);
  s.result(1000);
  s.ts(1040, src(s, 'a.ts'));
  s.ts(9000, src(s, 'b.ts'));
  assert.deepEqual(s.details().map((e) => e.msSinceLastResult), [40, 8000]);
});

test('an error while writing the log never blocks the watcher, and the wrapped status reporter still delegates', () => {
  const diag = createDiagnostics({ log: () => { throw new Error('disk gone'); }, repoRoot: path.join(__dirname, 'nope'), logDir: path.join(__dirname, 'nope-logs'), now: () => T0, pid: 1, ppid: 2 });
  const calls = [];
  const wrapped = diag.wrapReportWatchStatus((...a) => { calls.push(a.length); return 'original-result'; });
  assert.doesNotThrow(() => wrapped(d(6031, 'Starting compilation in watch mode...')));
  assert.equal(wrapped(d(6194, 'Found 0 errors. Watching for file changes.'), '\n', {}, 0), 'original-result');
  assert.equal(calls.length, 2);
  const sys = { watchFile(file, cb) { sys.cb = cb; return {}; }, watchDirectory: () => ({}) };
  diag.wrapTypescript({ sys, createWatchCompilerHost() { return {}; } }).createWatchCompilerHost('t', {}, sys, null, () => {}, () => {});
  let delivered = 0;
  sys.watchFile(path.join(__dirname, 'x.ts'), () => { delivered += 1; }, 250);
  assert.doesNotThrow(() => sys.cb(path.join(__dirname, 'x.ts'), 1));
  assert.equal(delivered, 1, 'the callback of TypeScript still ran');
});

test('rotation keeps working with the new fields: classified records are spread over several files, in order, and nothing is deleted', () => {
  const s = start({ logger: { maxBytes: 2500, maxFiles: 100 } });
  s.started(0);
  s.result(100);
  for (let i = 0; i < 60; i += 1) s.ts(200 + i, nm(s, 'pkg', `f${i}.d.ts`)); // initialization
  s.ts(60_000, src(s, 'real.ts'));
  s.started(60_300, 'incremental');
  const files = s.w.logger.files();
  assert.ok(files.length > 3, `rotated into ${files.length} files`);
  const ev = s.w.events();
  assert.deepEqual(ev.map((e) => e.seq), ev.map((_, i) => i + 1), 'contiguous across files');
  assert.equal(ev.filter((e) => e.phase === 'initialization').length, 60);
  const fcd = ev.find((e) => e.event === 'FILE_CHANGE_DETECTED');
  assert.deepEqual([fcd.triggerPathKnown, fcd.initializationEvents], [true, 60]);
  assert.equal(s.w.logger.stats().disabled, null);
});
