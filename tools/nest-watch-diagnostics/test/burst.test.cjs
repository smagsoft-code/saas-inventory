'use strict';
// A large burst must not hide the event that matters: in the verify run of FASE 19 / Block B the first rebuild came after 3 286 events and its only TypeScript-level event was the 3 287th.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { makeWorld } = require('./helpers.cjs');

const T0 = Date.parse('2026-11-04T16:47:00.000Z');

function start() {
  const w = makeWorld({ start: T0, diag: { statFn: () => ({ mtimeMs: T0 - 1e10, ctimeMs: T0 - 1e10, isDirectory: () => false }) }, logger: { maxBytes: 50_000_000 } });
  const files = new Map();
  const sys = { watchFile(f, cb) { files.set(f, cb); return {}; }, watchDirectory: () => ({}) };
  w.diag.wrapTypescript({ sys, createWatchCompilerHost() { return {}; } }).createWatchCompilerHost('t', {}, sys, null, () => {}, () => {});
  const raws = [];
  const fakeFs = { watch(dir, o, l) { raws.push(l); return {}; } };
  w.diag.installFsWatch(fakeFs);
  const api = {
    w,
    at: (ms) => w.clock.set(T0 + ms),
    status: (ms, code, text, n) => { api.at(ms); w.diag.onWatchStatus({ code, messageText: text }, n); },
    ts: (ms, f) => { api.at(ms); sys.watchFile(f, () => {}, 250); files.get(f)(f, 1); },
    raw: (ms, dir, name) => { api.at(ms); fakeFs.watch(dir, {}, () => {}); raws.at(-1)('change', name); },
  };
  api.status(0, 6031, 'Starting compilation in watch mode...');
  api.status(100, 6194, 'Found 0 errors. Watching for file changes.', 0);
  return api;
}

test('3 286 raw events followed by ONE TypeScript-level package.json event: counts are exact and the package.json is reported as the last TypeScript event', () => {
  const s = start();
  const nm = (...r) => path.join(s.w.repoRoot, 'node_modules', ...r);
  for (let i = 0; i < 3286; i += 1) s.raw(10_000 + (i % 5000), nm('bin', `file${i}.dll`), `file${i}.dll`);
  const pkg = nm('typescript', 'package.json');
  s.ts(15_000, pkg);
  s.status(15_500, 6032, 'File change detected. Starting incremental compilation...');
  const [f] = s.w.events().filter((e) => e.event === 'FILE_CHANGE_DETECTED');
  assert.equal(f.realEvents, 3287);
  assert.deepEqual(f.realByLayer, { raw: 3286, typescript: 1 });
  assert.deepEqual(f.configFileEvents, [pkg], 'the config file is reported although it was the last of thousands');
  assert.equal(f.configFileEventCount, 1);
  assert.deepEqual(f.typescriptLevelByClass, { 'config:package.json': 1 });
  assert.equal(f.lastTypescriptEvent.path, pkg);
  assert.equal(f.lastTypescriptEvent.pathClass, 'config:package.json');
  assert.equal(f.lastTypescriptEvent.msBeforeRebuildStart, 500);
  assert.equal(f.pathClasses.other, 3286);
  assert.equal(f.distinctPaths, 500, 'the list of distinct paths is bounded...');
  assert.equal(f.distinctPathsCapped, true);
  assert.equal(f.paths.at(-1), pkg, '...and keeps the LATEST ones, closest to the rebuild');
});

test('a rebuild with no TypeScript-level event says so; the window is cleared after every rebuild', () => {
  const s = start();
  s.raw(10_000, path.join(s.w.repoRoot, 'a'), 'x.txt');
  s.status(10_300, 6032, 'File change detected. Starting incremental compilation...');
  const [f] = s.w.events().filter((e) => e.event === 'FILE_CHANGE_DETECTED');
  assert.equal(f.lastTypescriptEvent, null);
  assert.deepEqual(f.typescriptLevelByClass, {}, 'no event reached the TypeScript watcher');
  assert.deepEqual(f.realByLayer, { raw: 1, typescript: 0 }, 'the one real event came from the raw layer, none from the TypeScript layer');
  s.status(10_600, 6194, 'Found 0 errors. Watching for file changes.', 0);
  s.status(20_000, 6032, 'File change detected. Starting incremental compilation...');
  const f2 = s.w.events().filter((e) => e.event === 'FILE_CHANGE_DETECTED')[1];
  assert.deepEqual([f2.realEvents, f2.distinctPaths, f2.configFileEventCount], [0, 0, 0]);
});
