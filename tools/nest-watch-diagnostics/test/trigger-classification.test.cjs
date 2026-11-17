'use strict';
// F-12: events about the diagnostics' OWN log directory (or an ancestor of it) are suppressed from the real-event queue. They must still be reflected in the classification of the
// rebuild that follows: `none-observed` means "no event of any class", never "only suppressed self events". Deterministic: fake clock, fake TypeScript system, no real watcher.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeWorld, makeTmp } = require('./helpers.cjs');

const T0 = Date.parse('2026-11-13T12:00:00.000Z');
const d = (code, messageText) => ({ code, messageText });

function start(options = {}) {
  const w = makeWorld({ start: T0, ...options });
  const files = new Map();
  const dirs = new Map();
  const sys = { watchFile(f, cb) { files.set(f, cb); return {}; }, watchDirectory(dir, cb) { dirs.set(dir, cb); return {}; } };
  w.diag.wrapTypescript({ sys, createWatchCompilerHost() { return {}; } }).createWatchCompilerHost('t', {}, sys, null, () => {}, () => {});
  const rawListeners = [];
  const fakeFs = { watch(dir, o, listener) { rawListeners.push(listener); return {}; } };
  w.diag.installFsWatch(fakeFs);
  const api = {
    w,
    at: (ms) => w.clock.set(T0 + ms),
    status: (ms, code, text, errors) => { api.at(ms); w.diag.onWatchStatus(d(code, text), errors); },
    first: () => { api.status(0, 6031, 'Starting compilation in watch mode...'); api.status(100, 6194, 'Found 0 errors. Watching for file changes.', 0); },
    rebuild: (ms) => api.status(ms, 6032, 'File change detected. Starting incremental compilation...'),
    done: (ms) => api.status(ms, 6194, 'Found 0 errors. Watching for file changes.', 0),
    /** an event whose path is inside the log directory (the log feeding itself) */
    selfInside: (ms, name = 'nest-watch-x.jsonl') => { api.at(ms); const f = path.join(w.logDir, name); sys.watchDirectory(w.logDir, () => {}, false); dirs.get(w.logDir)(f); },
    /** an event about an ANCESTOR of the log directory (its entry changes when the log directory or a log file is created) */
    selfAncestor: (ms) => { api.at(ms); const a = path.dirname(w.logDir); sys.watchDirectory(path.dirname(a), () => {}, false); dirs.get(path.dirname(a))(a); },
    external: (ms, file) => { api.at(ms); sys.watchFile(file, () => {}, 250); files.get(file)(file, 1); },
    unknown: (ms, dir) => { api.at(ms); fakeFs.watch(dir, {}, () => {}); rawListeners.at(-1)('change', null); },
    detected: () => w.events().filter((e) => e.event === 'FILE_CHANGE_DETECTED'),
  };
  return api;
}
const src = (s, ...r) => path.join(s.w.repoRoot, 'apps', 'api', 'src', ...r);

test('F-12.1 only suppressed self events: the rebuild is `self-events-only`, never `none-observed`, and no path is claimed', () => {
  const s = start();
  s.first();
  s.selfInside(10_000);
  s.selfInside(10_001, 'nest-watch-x.2.jsonl');
  s.rebuild(10_300);
  const [f] = s.detected();
  assert.equal(f.triggerKind, 'self-events-only');
  assert.deepEqual(f.triggerKinds, ['self-inside']);
  assert.equal(f.triggerPathKnown, false);
  assert.equal(f.selfEventsSuppressedSinceLastBuild, 2);
  assert.deepEqual(f.paths, []);
  assert.equal(f.realEvents, 0, 'self events never enter the real-event queue (nothing is hidden or relabelled as a real event)');
});

test('F-12.1b only events about an ANCESTOR of the log directory: `self-events-only`, reported apart from "inside", with a bounded sample of the paths and no claim that the log caused them', () => {
  const s = start();
  s.first();
  s.selfAncestor(10_000);
  s.selfAncestor(10_001);
  s.rebuild(10_300);
  const [f] = s.detected();
  assert.equal(f.triggerKind, 'self-events-only');
  assert.deepEqual(f.triggerKinds, ['self-ancestor']);
  assert.deepEqual([f.selfInsideEventsSinceLastBuild, f.selfAncestorEventsSinceLastBuild, f.selfEventsSuppressedSinceLastBuild], [0, 2, 2]);
  assert.deepEqual(f.selfAncestorPaths, [path.dirname(s.w.logDir)], 'the distinct ancestor path is kept (not silently dropped) once');
  assert.equal(f.triggerPathKnown, false);
});

test('F-12.2 no event of any class: `none-observed` with an empty list of classes', () => {
  const s = start();
  s.first();
  s.rebuild(50_000);
  const [f] = s.detected();
  assert.deepEqual([f.triggerKind, f.triggerKinds, f.selfEventsSuppressedSinceLastBuild, f.triggerPathKnown], ['none-observed', [], 0, false]);
});

test('F-12.3 only external events: `path-observed`, no self class', () => {
  const s = start();
  s.first();
  s.external(10_000, src(s, 'a.ts'));
  s.rebuild(10_300);
  const [f] = s.detected();
  assert.deepEqual([f.triggerKind, f.triggerKinds, f.selfEventsSuppressedSinceLastBuild, f.triggerPathKnown], ['path-observed', ['path'], 0, true]);
});

test('F-12.4 self and external events in the same window keep BOTH classes; the external path is not turned into a proven cause', () => {
  const s = start();
  s.first();
  s.selfInside(10_000);
  s.external(10_100, src(s, 'a.ts'));
  s.selfAncestor(10_200);
  s.rebuild(10_300);
  const [f] = s.detected();
  assert.equal(f.triggerKind, 'path-observed');
  assert.deepEqual(f.triggerKinds, ['path', 'self-inside', 'self-ancestor']);
  assert.equal(f.selfEventsSuppressedSinceLastBuild, 2, 'the suppressed events are still counted next to the real one');
  assert.deepEqual(f.paths, [src(s, 'a.ts')]);
});

test('F-12.5 initialization events only: `initialization-events-only`; with self events too, both classes are listed and the label is not `none-observed`', () => {
  const s = start();
  s.first();
  s.external(200, src(s, 'noise.ts')); // inside the 2 s initialization window after the first result
  s.rebuild(10_000);
  const [a] = s.detected();
  assert.deepEqual([a.triggerKind, a.triggerKinds], ['initialization-events-only', ['initialization']]);
  const t = start();
  t.first();
  t.external(200, src(t, 'noise.ts'));
  t.selfInside(300);
  t.rebuild(10_000);
  const [b] = t.detected();
  assert.notEqual(b.triggerKind, 'none-observed');
  assert.deepEqual(b.triggerKinds, ['initialization', 'self-inside']);
});

test('F-12.6 an event without a path is ambiguous: `unknown-origin-events-only`, kept next to the self class, never a known path', () => {
  const s = start();
  s.first();
  s.unknown(10_000, src(s));
  s.selfInside(10_100);
  s.rebuild(10_300);
  const [f] = s.detected();
  assert.equal(f.triggerKind, 'unknown-origin-events-only');
  assert.deepEqual(f.triggerKinds, ['unknown-origin', 'self-inside']);
  assert.equal(f.triggerPathKnown, false);
  assert.deepEqual(f.paths, []);
});

test('F-12.7 the self-event counter is per rebuild: a later rebuild with nothing observed is `none-observed` again', () => {
  const s = start();
  s.first();
  s.selfInside(10_000);
  s.rebuild(10_300);
  s.done(10_600);
  s.rebuild(60_000);
  const [a, b] = s.detected();
  assert.equal(a.triggerKind, 'self-events-only');
  assert.deepEqual([b.triggerKind, b.triggerKinds, b.selfEventsSuppressedSinceLastBuild], ['none-observed', [], 0]);
});

test('F-12.8 a rebuild preceded only by events about the diagnostics\' own log (the logger really writes, the watcher reports the new file and the parent directory) is not labelled `none-observed`', () => {
  const s = start();
  s.first();
  // the logger writes real records; the watchers of TypeScript then report the log file and the ancestor entries that changed
  s.w.logger.log('TEST_NOISE', { i: 1 });
  const [logFile] = s.w.logger.files();
  assert.ok(fs.existsSync(logFile), 'the log file really exists');
  s.selfInside(10_000, path.basename(logFile));
  s.selfAncestor(10_050);
  s.rebuild(10_400);
  const [f] = s.detected();
  assert.notEqual(f.triggerKind, 'none-observed');
  assert.equal(f.triggerKind, 'self-events-only');
  assert.equal(f.triggerPathKnown, false);
});

test('F-12.9 invariant: whenever self events were suppressed, `none-observed` is never returned, whatever else was seen', () => {
  const variants = [[], ['init'], ['external'], ['unknown'], ['init', 'external', 'unknown']];
  for (const extras of variants) {
    const s = start();
    s.first();
    if (extras.includes('init')) s.external(200, src(s, 'i.ts'));
    s.selfInside(5_000);
    if (extras.includes('external')) s.external(10_000, src(s, 'e.ts'));
    if (extras.includes('unknown')) s.unknown(10_050, src(s));
    s.rebuild(10_400);
    const [f] = s.detected();
    assert.notEqual(f.triggerKind, 'none-observed', JSON.stringify(extras));
    assert.ok(f.triggerKinds.some((k) => k.startsWith('self')), JSON.stringify(extras));
    assert.equal(f.selfEventsSuppressedSinceLastBuild, 1);
  }
});

test('F-12.10 the log directory reached through a junction / symlink: events reported under its real spelling are still self events', (t) => {
  const tmp = makeTmp();
  const realDir = path.join(tmp, 'real-logs');
  const alias = path.join(tmp, 'alias-logs');
  fs.mkdirSync(realDir, { recursive: true });
  try {
    fs.symlinkSync(realDir, alias, 'junction');
  } catch (error) {
    t.skip(`cannot create a junction / symlink here (${error && error.code}); this case is NOT covered in this environment`);
    return;
  }
  const s = start({ tmp, logDir: alias });
  s.first();
  // the watcher reports the REAL spelling of a file inside the log directory
  s.at(10_000);
  const files = new Map();
  const ts = { sys: { watchFile(f, cb) { files.set(f, cb); return {}; }, watchDirectory: () => ({}) }, createWatchCompilerHost() { return {}; } };
  s.w.diag.wrapTypescript(ts).createWatchCompilerHost('t', {}, ts.sys, null, () => {}, () => {});
  const f = path.join(realDir, 'nest-watch-y.jsonl');
  ts.sys.watchFile(f, () => {}, 250);
  files.get(f)(f, 1);
  s.rebuild(10_400);
  const [det] = s.detected();
  assert.equal(det.triggerKind, 'self-events-only', 'the real spelling was recognised as a self event');
  assert.equal(det.realEvents, 0);
});
