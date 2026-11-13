'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { makeWorld } = require('./helpers.cjs');

/** A stand-in for the `typescript` module: records what createWatchCompilerHost received, and exposes a fake system with callbacks to fire. */
function fakeTypescript() {
  const watchers = { files: new Map(), directories: new Map() };
  const sys = {
    watchFile(file, cb) { watchers.files.set(file, cb); return { close() {} }; },
    watchDirectory(dir, cb, recursive) { watchers.directories.set(dir, { cb, recursive }); return { close() {} }; },
  };
  const ts = {
    sys,
    calls: [],
    createWatchCompilerHost(...args) { this.calls.push(args); return { reportWatchStatus: args[5] }; },
  };
  return { ts, sys, watchers };
}

function nestLikeHost(world, statusSpy = () => {}) {
  const { ts, sys, watchers } = fakeTypescript();
  const wrapped = world.diag.wrapTypescript(ts);
  wrapped.createWatchCompilerHost('tsconfig.json', {}, sys, null, () => {}, statusSpy);
  const status = ts.calls[0][5];
  return { ts, sys, watchers, status };
}

const d = (code, messageText) => ({ code, messageText });

test('2/4. a successful compilation is logged start → success with one build id, a duration, and the inferred onSuccess', () => {
  const w = makeWorld();
  const { status } = nestLikeHost(w);
  status(d(6031, 'Starting compilation in watch mode...'), '\n', {}, undefined);
  w.clock.advance(1234);
  status(d(6194, 'Found 0 errors. Watching for file changes.'), '\n', {}, 0);
  const ev = w.events();
  assert.deepEqual(ev.map((e) => e.event), ['COMPILATION_STARTED', 'COMPILATION_SUCCEEDED', 'ON_SUCCESS_CALLED']);
  assert.deepEqual(ev.map((e) => e.buildId), [1, 1, 1]);
  assert.equal(ev[0].kind, 'initial');
  assert.equal(ev[1].durationMs, 1234);
  assert.equal(ev[1].result, 'success');
  assert.equal(ev[2].inferred, true);
  assert.deepEqual(ev.map((e) => e.after), [null, ev[0].seq, ev[1].seq]);
});

test('5. a failed compilation is logged as COMPILATION_FAILED and does not infer onSuccess', () => {
  const w = makeWorld();
  const { status } = nestLikeHost(w);
  status(d(6031, 'Starting compilation in watch mode...'));
  status(d(6194, 'Found 2 errors. Watching for file changes.'), '\n', {}, 2);
  assert.deepEqual(w.names(), ['COMPILATION_STARTED', 'COMPILATION_FAILED']);
  assert.equal(w.events()[1].errorCount, 2);
});

test("Nest's '0 errors' substring rule also matches 'Found 10 errors': the log marks onSuccess as inferred on a FAILED build", () => {
  const w = makeWorld();
  const { status } = nestLikeHost(w);
  status(d(6032, 'File change detected. Starting incremental compilation...'));
  status(d(6194, 'Found 10 errors. Watching for file changes.'), '\n', {}, 10);
  const onSuccess = w.events().find((e) => e.event === 'ON_SUCCESS_CALLED');
  assert.ok(onSuccess);
  assert.equal(onSuccess.statusReportedFailure, true);
});

test('6. a simulated file change is logged with its path and kind, then attributed to the NEXT compilation', () => {
  const w = makeWorld();
  const { sys, status, watchers } = nestLikeHost(w);
  status(d(6031, 'Starting compilation in watch mode...'));
  status(d(6194, 'Found 0 errors. Watching for file changes.'), '\n', {}, 0);
  const file = path.join(w.repoRoot, 'apps', 'api', 'src', 'app.module.ts');
  const forwarded = [];
  sys.watchFile(file, (f, kind) => forwarded.push([f, kind]), 250); // TypeScript registers its callback through the (now wrapped) system
  w.clock.advance(5000);
  watchers.files.get(file)(file, 1); // the operating system reports a change
  assert.deepEqual(forwarded, [[file, 1]], 'the original callback still receives the event');
  const details = w.events().filter((e) => e.event === 'FILE_CHANGE_DETAILS');
  assert.equal(details.length, 1);
  assert.deepEqual([details[0].source, details[0].changeKind, details[0].path, details[0].area, details[0].pendingForBuild], ['typescript.sys.watchFile', 'changed', file, 'apps/api/src', 2]);
  status(d(6032, 'File change detected. Starting incremental compilation...'));
  const detected = w.events().find((e) => e.event === 'FILE_CHANGE_DETECTED');
  assert.equal(detected.buildId, 2);
  assert.equal(detected.triggerPathKnown, true);
  assert.deepEqual(detected.paths, [file]);
});

test('a recompilation with NO preceding file event says so explicitly (triggerPathKnown: false) and never claims a file', () => {
  const w = makeWorld();
  const { status } = nestLikeHost(w);
  status(d(6031, 'Starting compilation in watch mode...'));
  status(d(6194, 'Found 0 errors. Watching for file changes.'), '\n', {}, 0);
  status(d(6032, 'File change detected. Starting incremental compilation...'));
  const detected = w.events().find((e) => e.event === 'FILE_CHANGE_DETECTED');
  assert.equal(detected.triggerPathKnown, false);
  assert.deepEqual(detected.paths, []);
  assert.equal(detected.eventsSinceLastBuild, 0);
});

test('7. a path outside apps/api/src is classified and logged without any write inside the repository', () => {
  const writes = [];
  const recordingFs = { mkdirSync: (p) => writes.push(['mkdir', p]), appendFileSync: (p) => writes.push(['append', p]) };
  const w = makeWorld({ logger: { fsImpl: recordingFs } });
  const { sys, watchers, status } = nestLikeHost(w);
  status(d(6031, 'Starting compilation in watch mode...'));
  status(d(6194, 'Found 0 errors. Watching for file changes.'), '\n', {}, 0);
  w.clock.advance(5000); // past the initialization window
  const outside = path.join(w.repoRoot, 'node_modules', '.pnpm', 'x', 'index.d.ts');
  sys.watchFile(outside, () => {}, 250);
  watchers.files.get(outside)(outside, 0);
  const elsewhere = path.join(w.tmp, 'somewhere-else', 'f.ts');
  sys.watchDirectory(path.dirname(elsewhere), () => {}, false);
  watchers.directories.get(path.dirname(elsewhere)).cb(elsewhere);
  const areas = [...w.diag.state.stats.paths.keys()].map((p) => w.diag.classifyPath(p));
  assert.deepEqual(areas, ['node_modules', 'outside-repo']);
  assert.ok(writes.length > 0);
  for (const [, target] of writes) assert.ok(target.startsWith(w.logDir), `only the log directory is written (${target})`);
});

test('events about the log directory (or its ancestors) are counted, never logged, so the log cannot feed itself', () => {
  const w = makeWorld();
  const { sys, watchers } = nestLikeHost(w);
  const inLog = path.join(w.logDir, 'nest-watch-x.jsonl');
  const ancestor = w.tmp;
  for (const p of [inLog, ancestor, w.logDir]) {
    sys.watchDirectory(path.dirname(p), () => {}, false);
    watchers.directories.get(path.dirname(p)).cb(p);
  }
  assert.equal(w.events().filter((e) => e.event === 'FILE_CHANGE_DETAILS').length, 0);
  assert.equal(w.diag.state.selfEventsSuppressed, 3);
});

test('raw fs.watch events are observed and still reach the original listener', () => {
  const w = makeWorld();
  const fakeFs = { watch(dir, options, listener) { fakeFs.last = { dir, listener }; return { close() {} }; } };
  const restore = w.diag.installFsWatch(fakeFs);
  const got = [];
  fakeFs.watch(path.join(w.repoRoot, 'apps', 'api', 'src'), { recursive: true }, (type, name) => got.push([type, name]));
  fakeFs.last.listener('change', 'main.ts');
  assert.deepEqual(got, [['change', 'main.ts']]);
  const e = w.events().find((x) => x.event === 'FILE_CHANGE_DETAILS');
  assert.deepEqual([e.source, e.rawEventType, e.area], ['fs.watch', 'change', 'apps/api/src']);
  restore();
});

function fakeChildProcess() {
  const calls = [];
  const cp = {};
  let nextPid = 7000;
  cp.spawn = (...args) => { calls.push(['spawn', ...args]); const c = new EventEmitter(); c.pid = nextPid++; return c; };
  cp.exec = (...args) => { calls.push(['exec', ...args]); return cp.execFile('cmd', ['/c', args[0]]); }; // like Node: exec → execFile
  cp.execFile = (...args) => { calls.push(['execFile', ...args]); return {}; };
  cp.execSync = (...args) => { calls.push(['execSync', ...args]); return Buffer.alloc(0); };
  cp.execFileSync = (...args) => { calls.push(['execFileSync', ...args]); return Buffer.alloc(0); };
  cp.spawnSync = (...args) => { calls.push(['spawnSync', ...args]); return {}; };
  cp.fork = (...args) => { calls.push(['fork', ...args]); return new EventEmitter(); };
  return { cp, calls };
}

const NEST_CHILD_ARGS = ['node', ['--enable-source-maps', 'dist\\main'], { stdio: 'inherit', shell: true }];

test('3. old child → taskkill request → exit → new child are correlated by pid, and every call reaches the original unchanged', () => {
  const w = makeWorld();
  const { cp, calls } = fakeChildProcess();
  w.diag.installChildProcess(cp);

  const first = cp.spawn(...NEST_CHILD_ARGS);
  first.emit('spawn');
  w.clock.advance(60_000);
  cp.exec(`taskkill /pid ${first.pid} /T /F`, () => {});
  first.removeAllListeners('exit'); // what Nest does to the previous child
  first.emit('exit', 1, null);
  const second = cp.spawn(...NEST_CHILD_ARGS);
  second.emit('spawn');

  const ev = w.events();
  assert.deepEqual(ev.map((e) => e.event), ['CHILD_SPAWN_REQUESTED', 'CHILD_STARTED', 'CHILD_TERMINATION_REQUESTED', 'CHILD_EXITED', 'CHILD_SPAWN_REQUESTED', 'CHILD_STARTED']);
  const [spawn1, started1, kill, exited, spawn2, started2] = ev;
  assert.equal(spawn1.previousChildPid, null);
  assert.equal(started1.childPid, first.pid);
  assert.deepEqual([kill.targetPid, kill.requesterPid, kill.tree, kill.force, kill.targetIsTrackedChild, kill.trackedChildPid], [first.pid, 1111, true, true, true, first.pid]);
  assert.equal(exited.childPid, first.pid);
  assert.equal(exited.exitCode, 1);
  assert.equal(exited.aliveMs, 60_000);
  assert.equal(spawn2.previousChildPid, null, 'the previous child had already exited when the new one was requested');
  assert.equal(started2.previousChildPid, null);
  assert.equal(started2.childPid, second.pid);
  // the exec → execFile chain inside the fake produced ONE termination event, not two
  assert.equal(ev.filter((e) => e.event === 'CHILD_TERMINATION_REQUESTED').length, 1);
  // pass-through: the original saw exactly what the caller sent, nothing extra
  assert.deepEqual(calls.map((c) => c[0]), ['spawn', 'exec', 'execFile', 'spawn']);
  assert.equal(calls[1][1], `taskkill /pid ${first.pid} /T /F`);
});

test('a taskkill aimed at something that is not the tracked child is recorded as such', () => {
  const w = makeWorld();
  const { cp } = fakeChildProcess();
  w.diag.installChildProcess(cp);
  const c = cp.spawn(...NEST_CHILD_ARGS);
  c.emit('spawn');
  cp.execSync('taskkill /pid 99999 /T /F');
  const kill = w.events().find((e) => e.event === 'CHILD_TERMINATION_REQUESTED');
  assert.deepEqual([kill.targetPid, kill.targetIsTrackedChild, kill.via], [99999, false, 'execSync']);
});

test('12. the instrumentation never kills or spawns anything of its own: the underlying functions only see the caller\'s calls', () => {
  const w = makeWorld();
  const { cp, calls } = fakeChildProcess();
  w.diag.installChildProcess(cp);
  const c = cp.spawn(...NEST_CHILD_ARGS);
  c.emit('spawn');
  c.emit('exit', 0, null);
  w.diag.onWatchStatus(d(6031, 'Starting compilation in watch mode...'));
  w.diag.onWatchStatus(d(6194, 'Found 0 errors.'), 0);
  assert.deepEqual(calls.map((x) => x[0]), ['spawn']);
  assert.equal(w.events().filter((e) => e.event === 'CHILD_TERMINATION_REQUESTED').length, 0);
});

test('sensitive arguments never reach the log through the spawn / kill hooks', () => {
  const w = makeWorld();
  const { cp } = fakeChildProcess();
  w.diag.installChildProcess(cp);
  const fake = ['not', 'a', 'real', 'value'].join('-');
  const c = cp.spawn('node', ['--enable-source-maps', ['--tok', 'en=', fake].join(''), 'dist\\main'], { shell: true });
  c.emit('spawn');
  assert.ok(!JSON.stringify(w.events()).includes(fake));
});

test('an error of the child is logged as WATCHER_ERROR and is still delivered to the application listener', () => {
  const w = makeWorld();
  const { cp } = fakeChildProcess();
  w.diag.installChildProcess(cp);
  const c = cp.spawn(...NEST_CHILD_ARGS);
  const seen = [];
  c.on('error', (e) => seen.push(e.message));
  c.emit('error', new Error('spawn failed'));
  assert.deepEqual(seen, ['spawn failed']);
  assert.equal(w.events().find((e) => e.event === 'WATCHER_ERROR').scope, 'child-process');
});

// F-8: every instrumented call invokes the ORIGINAL exactly once. Observation (before and after the call) is best-effort and can neither repeat the call nor change its outcome.
// A stand-in whose spawn is scripted and which records every invocation (arguments and `this`). Nothing real is spawned.
function scriptedChildProcess(spawnImpl) {
  const calls = [];
  const cp = {};
  let nextPid = 7000;
  cp.spawn = function spawnOriginal(...args) {
    calls.push({ name: 'spawn', args, self: this });
    return spawnImpl ? spawnImpl.apply(this, args) : Object.assign(new EventEmitter(), { pid: nextPid++ });
  };
  cp.exec = (...args) => { calls.push({ name: 'exec', args }); return cp.execFile('cmd', ['/c', args[0]]); }; // like Node: exec → execFile
  cp.execFile = (...args) => { calls.push({ name: 'execFile', args }); return {}; };
  for (const n of ['execSync', 'execFileSync', 'spawnSync', 'fork']) cp[n] = (...args) => { calls.push({ name: n, args }); return {}; };
  return { cp, calls };
}

test('F-8.1 a Nest child spawn reaches the original once with the caller\'s arguments, and both events are logged', () => {
  const w = makeWorld();
  const { cp, calls } = scriptedChildProcess();
  const restore = w.diag.installChildProcess(cp);
  try {
    const child = cp.spawn(...NEST_CHILD_ARGS);
    child.emit('spawn');
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].args, NEST_CHILD_ARGS);
    assert.equal(w.diag.state.child.pid, child.pid, 'the returned child is the one being observed');
    assert.deepEqual(w.names(), ['CHILD_SPAWN_REQUESTED', 'CHILD_STARTED']);
  } finally {
    restore();
  }
});

test('F-8.2 when the original throws, that very exception propagates (===), the original ran once and is never retried', () => {
  const w = makeWorld();
  const failure = new Error('spawn failed');
  const { cp, calls } = scriptedChildProcess(() => { throw failure; });
  const restore = w.diag.installChildProcess(cp);
  try {
    let caught;
    try {
      cp.spawn(...NEST_CHILD_ARGS);
    } catch (error) {
      caught = error;
    }
    assert.equal(caught, failure);
    assert.equal(calls.length, 1, 'a second invocation would mean the exception was swallowed and the call repeated');
    assert.equal(w.diag.state.child, null, 'no child was created, none is tracked');
  } finally {
    restore();
  }
});

test('F-8.3 observeChild failing AFTER the original returned a child neither repeats the spawn nor changes the returned object (===)', () => {
  const w = makeWorld();
  let emitReads = 0;
  // observeChild starts with `const originalEmit = child.emit`: reading it throws, i.e. observation fails after the child already exists
  const child = { pid: 4242, get emit() { emitReads += 1; throw new Error('observation failed'); } };
  const { cp, calls } = scriptedChildProcess(() => child);
  const restore = w.diag.installChildProcess(cp);
  try {
    const result = cp.spawn(...NEST_CHILD_ARGS);
    assert.equal(emitReads, 1, 'observeChild really ran and failed');
    assert.equal(result, child);
    assert.equal(calls.length, 1, 'a second spawn would leave the first child orphaned');
  } finally {
    restore();
  }
});

test('F-8.4 a failing log in the observation phase still reaches the original once, returns its result untouched and does not observe the child', () => {
  const w = makeWorld({ diag: { log: () => { throw new Error('log failed'); } } });
  const created = Object.assign(new EventEmitter(), { pid: 5151 });
  const { cp, calls } = scriptedChildProcess(() => created);
  const restore = w.diag.installChildProcess(cp);
  try {
    const result = cp.spawn(...NEST_CHILD_ARGS);
    assert.equal(calls.length, 1);
    assert.equal(result, created);
    assert.equal(w.diag.state.child, null, 'observeChild was not invoked');
    assert.equal(result.emit, EventEmitter.prototype.emit, 'the child\'s emit was not replaced');
  } finally {
    restore();
  }
});

test('F-8.5 after the original throws, the nesting counter is restored: the next independent call is observed', () => {
  const w = makeWorld();
  let attempt = 0;
  const { cp, calls } = scriptedChildProcess(() => {
    attempt += 1;
    if (attempt === 1) throw new Error('first spawn fails');
    return Object.assign(new EventEmitter(), { pid: 6001 });
  });
  const restore = w.diag.installChildProcess(cp);
  try {
    assert.throws(() => cp.spawn(...NEST_CHILD_ARGS), /first spawn fails/);
    const second = cp.spawn(...NEST_CHILD_ARGS);
    assert.equal(calls.length, 2, 'one invocation per call');
    assert.equal(w.diag.state.child.pid, second.pid, 'the second call was not mistaken for a nested one');
    assert.deepEqual(w.names(), ['CHILD_SPAWN_REQUESTED', 'CHILD_SPAWN_REQUESTED']);
  } finally {
    restore();
  }
});

test('F-8.6 a nested exec → execFile is observed once, each original runs once, and `this` and arguments are preserved', () => {
  const w = makeWorld();
  const { cp, calls } = scriptedChildProcess();
  const restore = w.diag.installChildProcess(cp);
  try {
    const callback = () => {};
    const result = cp.exec('taskkill /pid 123 /T /F', callback);
    assert.deepEqual(result, {});
    assert.deepEqual(calls.map((c) => c.name), ['exec', 'execFile']);
    assert.equal(calls[0].args[1], callback);
    assert.equal(w.events().filter((e) => e.event === 'CHILD_TERMINATION_REQUESTED').length, 1, 'the inner execFile did not produce a second event');
    const holder = { spawn: cp.spawn };
    holder.spawn('node', ['script.js'], {});
    assert.equal(calls.at(-1).self, holder, '`this` reaches the original');
    assert.deepEqual(calls.at(-1).args, ['node', ['script.js'], {}]);
  } finally {
    restore();
  }
});
