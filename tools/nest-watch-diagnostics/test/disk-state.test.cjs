'use strict';
// Block A.3 (FASE 19): an event is not a change. The log records the on-disk state of every concrete path and says whether a rebuild followed events about unwritten files.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathClass, MODIFIED_RECENTLY_MS } = require('../lib/hooks.cjs');
const { makeWorld, makeTmp } = require('./helpers.cjs');

const T0 = Date.parse('2026-11-04T16:00:00.000Z');
const d = (code, messageText) => ({ code, messageText });

/** `disk` maps a path to { mtime, ctime } (ms) or to an error code string; anything else is ENOENT. */
function start(disk, options = {}) {
  const calls = [];
  const statFn = (p) => {
    calls.push(p);
    const entry = disk[p];
    if (typeof entry === 'string') throw Object.assign(new Error('x'), { code: entry });
    if (!entry) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    return { mtimeMs: entry.mtime, ctimeMs: entry.ctime ?? entry.mtime, isDirectory: () => Boolean(entry.dir) };
  };
  const w = makeWorld({ start: T0, diag: { statFn }, ...options });
  const files = new Map();
  const sys = { watchFile(f, cb) { files.set(f, cb); return {}; }, watchDirectory: () => ({}) };
  w.diag.wrapTypescript({ sys, createWatchCompilerHost() { return {}; } }).createWatchCompilerHost('t', {}, sys, null, () => {}, () => {});
  const s = {
    w,
    calls,
    at: (ms) => w.clock.set(T0 + ms),
    status: (ms, code, text, errors) => { s.at(ms); w.diag.onWatchStatus(d(code, text), errors); },
    ts: (ms, file) => { s.at(ms); sys.watchFile(file, () => {}, 250); files.get(file)(file, 1); },
    detected: () => w.events().filter((e) => e.event === 'FILE_CHANGE_DETECTED'),
    details: () => w.events().filter((e) => e.event === 'FILE_CHANGE_DETAILS'),
  };
  s.status(0, 6031, 'Starting compilation in watch mode...');
  s.status(100, 6194, 'Found 0 errors. Watching for file changes.', 0);
  return s;
}
const rebuildAt = (s, ms) => s.status(ms, 6032, 'File change detected. Starting incremental compilation...');
const P = (s, ...r) => path.join(s.w.repoRoot, ...r);
// Paths for tests whose disk map must be built BEFORE the world exists. They are never read from disk (statFn is a test double) and, like the paths these tests used before, they lie outside the repoRoot of the world that receives them.
const FIXTURE_ROOT = path.resolve(path.sep, 'nwd-fixture-repo');
const F = (...r) => path.join(FIXTURE_ROOT, ...r);

test('file classes: configuration files are told apart, because TypeScript rebuilds on an event about them', () => {
  const root = path.join('C:', 'repo');
  assert.equal(pathClass(path.join(root, 'node_modules', 'x', 'package.json')), 'config:package.json');
  assert.equal(pathClass('C:/repo/apps/api/tsconfig.json'), 'config:tsconfig');
  assert.equal(pathClass('C:\\repo\\tsconfig.build.json'), 'config:tsconfig');
  assert.equal(pathClass('/repo/a/index.d.ts'), 'd.ts');
  assert.equal(pathClass('/repo/a/main.ts'), 'ts');
  assert.equal(pathClass('/repo/a/data.json'), 'json');
  assert.equal(pathClass('/repo/a/run.cjs'), 'js');
  assert.equal(pathClass('/repo/a/readme.md'), 'other');
  assert.equal(pathClass(null), 'unknown');
});

test('a path whose mtime and ctime are old is "unmodified": the rebuild followed an event about a file that had not been written (event is not change)', () => {
  const pkg = F('node_modules', 'foo', 'package.json');
  const old = T0 - 80 * 24 * 3600 * 1000;
  const s2 = start({ [pkg]: { mtime: old } });
  s2.ts(10_000, pkg);
  rebuildAt(s2, 10_300);
  const [fcd] = s2.detected();
  assert.equal(fcd.diskVerdict, 'unmodified');
  assert.deepEqual([fcd.pathsModifiedOnDisk, fcd.pathsUnmodifiedOnDisk, fcd.pathsUnverified], [0, 1, 0]);
  assert.equal(fcd.triggerPathKnown, true, 'the path was delivered...');
  assert.deepEqual(fcd.configFileEvents, [pkg], '...and it is a configuration file');
  assert.deepEqual(fcd.pathClasses, { 'config:package.json': 1 });
  const rec = s2.details()[0];
  assert.deepEqual([rec.disk.exists, rec.disk.modifiedRecently, rec.pathClass], [true, false, 'config:package.json']);
  assert.ok(rec.disk.ageMs > 79 * 24 * 3600 * 1000);
});

test('a path written just before the event is "modified"; mtime OR ctime counts', () => {
  const fileA = F('apps', 'api', 'src', 'a.ts');
  const fileB = F('apps', 'api', 'src', 'b.ts');
  const s2 = start({ [fileA]: { mtime: T0 + 9_990 }, [fileB]: { mtime: T0 - 3_600_000, ctime: T0 + 9_995 } });
  s2.ts(10_000, fileA);
  s2.ts(10_001, fileB);
  rebuildAt(s2, 10_300);
  const [fcd] = s2.detected();
  assert.equal(fcd.diskVerdict, 'modified');
  assert.equal(fcd.pathsModifiedOnDisk, 2);
});

test('the boundary of "recently" is deterministic: an age equal to the threshold is modified, one millisecond more is not', () => {
  const f1 = F('a.ts');
  const f2 = F('b.ts');
  const s2 = start({ [f1]: { mtime: T0 + 10_000 - MODIFIED_RECENTLY_MS }, [f2]: { mtime: T0 + 10_000 - MODIFIED_RECENTLY_MS - 1 } });
  s2.ts(10_000, f1);
  s2.ts(10_000, f2);
  const [r1, r2] = s2.details();
  assert.deepEqual([r1.disk.modifiedRecently, r2.disk.modifiedRecently], [true, false]);
});

test('mixed, unverified (missing, permission error), and a path-less event never becomes a verdict', () => {
  const mod = F('m.ts');
  const unmod = F('u.ts');
  const gone = F('gone.ts');
  const denied = F('denied.ts');
  const s = start({ [mod]: { mtime: T0 + 9_999 }, [unmod]: { mtime: T0 - 1e9 }, [denied]: 'EPERM' });
  s.ts(10_000, mod);
  s.ts(10_001, unmod);
  rebuildAt(s, 10_300);
  assert.equal(s.detected()[0].diskVerdict, 'mixed');
  s.status(10_400, 6194, 'Found 0 errors. Watching for file changes.', 0);
  s.ts(20_000, gone);
  s.ts(20_001, denied);
  rebuildAt(s, 20_300);
  const second = s.detected()[1];
  assert.equal(second.diskVerdict, 'unverified');
  assert.equal(second.pathsUnverified, 2);
  assert.deepEqual(s.details().slice(-2).map((e) => e.disk.error), ['ENOENT', 'EPERM']);
  s.status(20_400, 6194, 'Found 0 errors. Watching for file changes.', 0);
  rebuildAt(s, 30_000);
  assert.equal(s.detected()[2].diskVerdict, 'not-applicable');
});

test('a failing stat never disturbs the watcher: the callback of TypeScript still runs and the record is written', () => {
  const w = makeWorld({ start: T0, diag: { statFn: () => { throw new Error('stat exploded'); } } });
  const sys = { watchFile(f, cb) { sys.cb = cb; return {}; }, watchDirectory: () => ({}) };
  w.diag.wrapTypescript({ sys, createWatchCompilerHost() { return {}; } }).createWatchCompilerHost('t', {}, sys, null, () => {}, () => {});
  w.diag.onWatchStatus(d(6031, 'x'));
  w.diag.onWatchStatus(d(6194, 'Found 0 errors.'), 0);
  w.clock.advance(10_000);
  let delivered = 0;
  const file = path.join(w.repoRoot, 'a.ts');
  sys.watchFile(file, () => { delivered += 1; }, 250);
  assert.doesNotThrow(() => sys.cb(file, 1));
  assert.equal(delivered, 1);
  assert.equal(w.events().find((e) => e.event === 'FILE_CHANGE_DETAILS').disk.error, 'error');
});

test('stat is cached for one second per path and rate-limited, so a burst of thousands of events cannot turn into thousands of syscalls', () => {
  const s = start({});
  const f = P(s, 'hot.ts');
  for (let i = 0; i < 50; i += 1) s.ts(10_000 + i, f);
  assert.equal(s.calls.filter((p) => p === f).length, 1, 'one stat for 50 events inside one second');
  s.ts(11_001, f);
  assert.equal(s.calls.filter((p) => p === f).length, 2, 'a new stat after the cache expires');
  const before = s.calls.length;
  for (let i = 0; i < 400; i += 1) s.ts(12_000 + i, P(s, `many${i}.ts`));
  assert.ok(s.calls.length - before <= 300, `at most 300 stats per 10 s (did ${s.calls.length - before})`);
  assert.ok(s.details().some((e) => e.disk && e.disk.skipped === 'rate-limit'), 'the skipped ones say so');
});

test('real file system: a file written now is "modified", an old, untouched file of the repository is "unmodified"', () => {
  const tmp = makeTmp('nwd-disk-');
  const fresh = path.join(tmp, 'fresh.ts');
  // a file of the repository that nobody has written for months (setting times on a new file would itself change its ctime)
  const stale = path.resolve(__dirname, '..', '..', '..', 'apps', 'api', 'tsconfig.json');
  fs.writeFileSync(fresh, 'x');
  const w = makeWorld({ tmp, repoRoot: tmp, now: () => Date.now(), diag: {} });
  const sys = { watchFile(f, cb) { sys.cbs = sys.cbs || new Map(); sys.cbs.set(f, cb); return {}; }, watchDirectory: () => ({}) };
  w.diag.wrapTypescript({ sys, createWatchCompilerHost() { return {}; } }).createWatchCompilerHost('t', {}, sys, null, () => {}, () => {});
  for (const f of [fresh, stale]) {
    sys.watchFile(f, () => {}, 250);
    sys.cbs.get(f)(f, 1);
  }
  const [a, b] = w.events().filter((e) => e.event === 'FILE_CHANGE_DETAILS');
  assert.equal(a.disk.modifiedRecently, true);
  assert.equal(b.disk.modifiedRecently, false);
  // Scope note: the assertions below verify the file system's read semantics (a pure read changes atime but neither mtime nor ctime), which the "unmodified" verdict relies on.
  // They do not call hooks.cjs, so they are NOT a direct test of its behaviour.
  // a pure read changes atime but neither mtime nor ctime: it is still "unmodified"
  const before = fs.statSync(stale);
  fs.readFileSync(stale);
  const after = fs.statSync(stale);
  assert.equal(after.mtimeMs, before.mtimeMs);
  assert.equal(after.ctimeMs, before.ctimeMs);
});
