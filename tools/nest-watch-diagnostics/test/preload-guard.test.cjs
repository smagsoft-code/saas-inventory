'use strict';
// Integration of the destination guard into the preload (F-10 wiring). Everything runs in a COPY of the tool inside a throw-away repository (makeFakeRepo): the real preload is never
// loaded and no path of the real repository (scratchpad included) is looked up. End-to-end cases run the copied preload in a child process, forced, with a fake-repo log directory.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createLogger, logDirProblem, canonicalPath } = require('../lib/log.cjs');
delete process.env.NEST_WATCH_DIAG_FORCE; // the copied preload is only required for its exports; never let a shell variable activate it inside this process
const { makeFakeRepo, readEvents, childEnv } = require('./helpers.cjs');

function world(t, { logDir, fsImpl = fs, maxBytes } = {}) {
  const r = makeFakeRepo();
  t.after(() => fs.rmSync(r.fakeRepo, { recursive: true, force: true }));
  // the copy only EXPORTS here: it activates on FORCE / `nest start --watch`, neither of which is true in this process
  const mod = require(r.preload);
  const dir = logDir || r.logDir;
  const canonicalDir = canonicalPath(dir);
  const warnings = [];
  const guard = mod.createDestinationGuard({ repoRoot: r.fakeRepo, canonicalDir, canonicalPath, logDirProblem, fsImpl, stderr: (m) => warnings.push(m) });
  const validations = [];
  const validateDir = () => {
    const problem = guard.validateDir();
    validations.push(problem);
    return problem;
  };
  // the logger's own warnings, filtered exactly as preload.cjs does (silent once the guard has already warned about an invalidation)
  const loggerWarnings = [];
  const logger = createLogger({ dir: canonicalDir, runId: 'g', maxBytes, fsImpl: guard.fsImpl, validateDir, stderr: (m) => { if (!guard.isInvalidated()) loggerWarnings.push(m); } });
  return { ...r, mod, canonicalDir, guard, logger, warnings, loggerWarnings, validations };
}

/** a view of `fs` whose mkdirSync is observed (and can fail) and whose realpath can be made to lie */
function spyFs() {
  const state = { mkdirCalls: [], failOn: null, lie: null };
  const real = fs;
  const realpathSync = Object.assign((p, o) => real.realpathSync(p, o), { native: (p) => (state.lie ? state.lie(p) : real.realpathSync.native(p)) });
  const impl = {
    ...real,
    realpathSync,
    mkdirSync(p, o) {
      state.mkdirCalls.push({ path: p, options: o, parentExisted: real.existsSync(path.dirname(p)) });
      if (state.failOn && state.failOn(p)) throw Object.assign(new Error('injected'), { code: 'EACCES' });
      return real.mkdirSync(p, o);
    },
  };
  return { impl, state };
}

const events = (w) => readEvents(w.logger.files());

test('P1 allowed destination: the logger initialises and writes; the logger works on the canonical destination', (t) => {
  const w = world(t);
  assert.ok(w.logger.log('A', { n: 1 }) > 0);
  assert.ok(w.logger.log('B', { n: 2 }) > 0);
  assert.deepEqual(events(w).map((e) => e.event), ['A', 'B']);
  assert.equal(path.dirname(w.logger.files()[0]).toLowerCase(), w.canonicalDir.toLowerCase());
  assert.equal(w.guard.isInvalidated(), null);
  assert.equal(w.logger.stats().disabled, null);
});

test('P2 destination not allowed: nothing is created or written, the state is dir-invalid, one warning', (t) => {
  const r0 = makeFakeRepo();
  t.after(() => fs.rmSync(r0.fakeRepo, { recursive: true, force: true }));
  const outside = path.join(r0.fakeRepo, 'elsewhere', 'logs');
  const w = world(t, { logDir: outside });
  // this world has its own fake repository, so `outside` (inside r0) is outside ITS scratchpad as well
  assert.equal(w.logger.log('A'), null);
  assert.equal(w.logger.stats().disabled, 'dir-invalid');
  assert.equal(fs.existsSync(outside), false);
  assert.equal(fs.existsSync(path.join(r0.fakeRepo, 'elsewhere')), false);
  assert.equal(w.logger.log('B'), null);
  assert.equal(w.logger.stats().dropped >= 2, true);
});

test('P3 a missing final directory is created only inside the authorised destination', (t) => {
  const w = world(t);
  w.logger.log('A');
  assert.deepEqual(fs.readdirSync(w.fakeRepo).sort(), ['scratchpad', 'tools'], 'only <repo>/scratchpad was added at the top level');
  assert.ok(fs.statSync(w.canonicalDir).isDirectory());
});

test('P4 missing ancestors: created one segment per call, never recursive, each with its parent already existing, each re-validated', (t) => {
  const spy = spyFs();
  const w = world(t, { fsImpl: spy.impl });
  w.logger.log('A');
  assert.equal(w.guard.counters.segmentsCreated, 3, 'scratchpad, diagnostics, nest-watch');
  assert.equal(spy.state.mkdirCalls.length, 3);
  for (const c of spy.state.mkdirCalls) {
    assert.notEqual(c.options && c.options.recursive, true, 'never recursive');
    assert.equal(c.parentExisted, true, 'the parent existed when the segment was created');
  }
  // one full validation before the walk, one before each segment, one after
  assert.ok(w.guard.counters.full >= 5, `full validations: ${w.guard.counters.full}`);
});

test('P5 validateDir is invoked during initialisation, before the first directory is created', (t) => {
  const spy = spyFs();
  const w = world(t, { fsImpl: spy.impl });
  assert.equal(w.validations.length, 0);
  assert.equal(spy.state.mkdirCalls.length, 0, 'nothing is created when the logger is only built');
  w.logger.log('A');
  assert.ok(w.validations.length >= 1, 'validateDir was called by the logger');
  assert.equal(w.validations[0], null);
});

test('P6 the destination is re-checked before EVERY append (the logger itself does not call validateDir per write)', (t) => {
  const w = world(t);
  w.logger.log('A');
  const before = w.guard.counters.quick;
  const validationsBefore = w.validations.length;
  for (let i = 0; i < 5; i += 1) w.logger.log('B', { i });
  assert.equal(w.guard.counters.quick - before, 10, 'two checks per append: before the file is opened and again on the opened descriptor, before anything is written');
  assert.equal(w.validations.length, validationsBefore, 'validateDir (logger) is not called per write; the per-write check is the guard\'s');
});

test('P7 validateDir is invoked before every rotation (every new file is opened only after a fresh full validation)', (t) => {
  const w = world(t, { maxBytes: 300 });
  for (let i = 0; i < 12; i += 1) w.logger.log('ROTATE', { i, pad: 'x'.repeat(40) });
  const files = w.logger.files().filter((f) => fs.existsSync(f));
  assert.ok(files.length >= 3, `rotated into ${files.length} files`);
  assert.equal(w.validations.length, files.length, 'one validation for the first mkdir + one per rotated file');
  assert.ok(w.validations.every((v) => v === null));
});

test('P8 the destination stops being acceptable after initialisation (canonical form changes): the next append is refused and nothing is written', (t) => {
  const spy = spyFs();
  const w = world(t, { fsImpl: spy.impl });
  w.logger.log('A');
  const written = fs.readdirSync(w.canonicalDir);
  const other = path.join(w.fakeRepo, 'scratchpad', 'other');
  fs.mkdirSync(other, { recursive: true });
  spy.state.lie = (p) => (p.toLowerCase() === w.canonicalDir.toLowerCase() ? other : fs.realpathSync.native(p));
  assert.equal(w.logger.log('B'), null);
  assert.ok(w.guard.isInvalidated());
  assert.deepEqual(fs.readdirSync(w.canonicalDir), written, 'no further bytes in the old directory');
  assert.deepEqual(fs.readdirSync(other), [], 'and none in the new one');
  assert.equal(w.warnings.length, 1, 'one warning, with the reason');
  // sticky: restoring the previous state does not re-enable it
  spy.state.lie = null;
  assert.equal(w.logger.log('C'), null);
  assert.equal(events(w).length, 1);
});

test('P9 a stale textual path is never used: only the canonical destination is accepted for mkdir and append', (t) => {
  const w = world(t);
  const stale = path.join(w.fakeRepo, 'scratchpad', 'old-spelling');
  assert.throws(() => w.guard.fsImpl.mkdirSync(stale, { recursive: true }), { code: 'EDIAGDEST' });
  assert.equal(fs.existsSync(stale), false);
  const w2 = world(t);
  fs.mkdirSync(path.join(w2.fakeRepo, 'scratchpad', 'old-spelling'), { recursive: true });
  assert.throws(() => w2.guard.fsImpl.appendFileSync(path.join(w2.fakeRepo, 'scratchpad', 'old-spelling', 'x.jsonl'), 'x\n', { flag: 'a' }), { code: 'EDIAGDEST' });
  assert.equal(fs.existsSync(path.join(w2.fakeRepo, 'scratchpad', 'old-spelling', 'x.jsonl')), false);
  assert.ok(w2.guard.isInvalidated());
});

test('P10 an error creating a segment stops the walk: later segments are not created', (t) => {
  const spy = spyFs();
  spy.state.failOn = (p) => path.basename(p) === 'diagnostics';
  const w = world(t, { fsImpl: spy.impl });
  assert.equal(w.logger.log('A'), null);
  assert.equal(fs.existsSync(path.join(w.fakeRepo, 'scratchpad')), true, 'the first segment was created');
  assert.equal(fs.existsSync(path.join(w.fakeRepo, 'scratchpad', 'diagnostics')), false);
  assert.equal(fs.existsSync(w.canonicalDir), false);
  assert.equal(spy.state.mkdirCalls.length, 2, 'the third segment was never attempted');
  assert.equal(w.guard.counters.segmentsCreated, 1);
});

test('P11 the final log file may not be a link (Windows: needs privileges to create a file symlink, skipped there when it cannot)', (t) => {
  const w = world(t);
  w.logger.log('A');
  const target = path.join(w.fakeRepo, 'scratchpad', 'victim.txt');
  fs.writeFileSync(target, 'keep\n');
  const link = path.join(w.canonicalDir, 'nest-watch-link.jsonl');
  try {
    fs.symlinkSync(target, link, 'file');
  } catch (error) {
    t.skip(`cannot create a file symlink here (${error && error.code}); this case is NOT covered in this environment`);
    return;
  }
  assert.throws(() => w.guard.fsImpl.appendFileSync(link, 'x\n', { flag: 'a' }), { code: 'EDIAGDEST' });
  assert.equal(fs.readFileSync(target, 'utf8'), 'keep\n', 'the link target was not written');
});

test('P12 junction swapped in for the log directory after activation: nothing reaches the new target (junctions need no privileges on Windows; skipped when they cannot be created)', (t) => {
  const w = world(t);
  w.logger.log('A');
  const elsewhere = path.join(w.fakeRepo, 'elsewhere');
  fs.mkdirSync(elsewhere);
  fs.rmSync(w.canonicalDir, { recursive: true, force: true });
  try {
    fs.symlinkSync(elsewhere, w.canonicalDir, 'junction');
  } catch (error) {
    t.skip(`cannot create a junction / symlink here (${error && error.code}); this case is NOT covered in this environment`);
    return;
  }
  assert.equal(w.logger.log('B'), null);
  assert.ok(w.guard.isInvalidated());
  assert.deepEqual(fs.readdirSync(elsewhere), []);
});

function runForced(t, script, extraEnv = {}) {
  const r = makeFakeRepo();
  t.after(() => fs.rmSync(r.fakeRepo, { recursive: true, force: true }));
  const result = spawnSync(process.execPath, ['--require', r.preload, '-e', script(r)], { env: childEnv({ NEST_WATCH_DIAG_FORCE: '1', NEST_WATCH_DIAG_DIR: r.logDir, ...extraEnv }), encoding: 'utf8', timeout: 30_000 });
  return { r, result };
}

test('P13 end to end (child process, fake repository): WATCHER_STARTED carries the canonical destination, the new version and the guard description; the files live in the canonical directory', (t) => {
  const spelled = (r) => path.join(r.fakeRepo, 'scratchpad', 'diagnostics', '..', 'diagnostics', 'nest-watch');
  const r = makeFakeRepo();
  t.after(() => fs.rmSync(r.fakeRepo, { recursive: true, force: true }));
  const result = spawnSync(process.execPath, ['--require', r.preload, '-e', 'process.exitCode = 0'], { env: childEnv({ NEST_WATCH_DIAG_FORCE: '1', NEST_WATCH_DIAG_DIR: spelled(r) }), encoding: 'utf8', timeout: 30_000 });
  assert.equal(result.status, 0, result.stderr);
  const ev = readEvents(fs.readdirSync(r.logDir).map((f) => path.join(r.logDir, f)));
  assert.deepEqual(ev.map((e) => e.event), ['WATCHER_STARTED', 'WATCHER_STOPPED']);
  assert.equal(ev[0].diagnosticsVersion, 4);
  assert.equal(ev[0].logDirCanonical.toLowerCase(), r.logDir.toLowerCase(), 'the `..` spelling was canonicalised');
  assert.match(ev[0].destinationGuard, /per-segment mkdir/);
  assert.equal(ev[1].logStats.disabled, null);
});

test('P14 end to end: when the directory is swapped for a junction after activation the preload reports dir-invalid and the target stays empty (skipped when a junction cannot be created)', (t) => {
  const script = (r) => `
    const fs = require('node:fs'); const path = require('node:path');
    const a = require(${JSON.stringify(r.preload)}).active;
    const elsewhere = path.join(${JSON.stringify(r.fakeRepo)}, 'elsewhere'); fs.mkdirSync(elsewhere);
    fs.rmSync(a.canonicalDir, { recursive: true, force: true });
    try { fs.symlinkSync(elsewhere, a.canonicalDir, 'junction'); } catch (e) { process.stdout.write('NOLINK:' + e.code); process.exit(0); }
    a.logger.log('AFTER_SWAP');
    process.stdout.write(JSON.stringify({ stats: a.stats(), elsewhere: fs.readdirSync(elsewhere) }));`;
  const { result } = runForced(t, script);
  assert.equal(result.status, 0, result.stderr);
  if (result.stdout.startsWith('NOLINK:')) {
    t.skip(`cannot create a junction here (${result.stdout}); this case is NOT covered in this environment`);
    return;
  }
  const out = JSON.parse(result.stdout);
  assert.equal(out.stats.disabled, 'dir-invalid');
  assert.deepEqual(out.elsewhere, []);
  assert.match(result.stderr, /no longer acceptable/);
});

test('P15 a failure to VERIFY (transient EBUSY) refuses that write but is not sticky; a verified discrepancy (P8) is', (t) => {
  const spy = spyFs();
  const w = world(t, { fsImpl: spy.impl });
  assert.ok(w.logger.log('A') > 0);
  spy.state.lie = () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }); };
  assert.equal(w.logger.log('B'), null, 'that write is refused');
  assert.equal(w.guard.isInvalidated(), null, 'but nothing is invalidated for good');
  spy.state.lie = null;
  assert.ok(w.logger.log('C') > 0, 'the next write goes through');
  assert.deepEqual(events(w).map((e) => e.event), ['A', 'C']);
});

test('P16 the append is opened by descriptor with O_NOFOLLOW when the platform has it: a NEW file with O_CREAT|O_EXCL, an EXISTING one without O_CREAT; append semantics and 0o600 kept (flag construction checked with a fake fs: the POSIX race itself is NOT covered)', (t) => {
  const calls = [];
  const spy = spyFs();
  const c = fs.constants;
  const impl = { ...spy.impl, constants: { ...c, O_NOFOLLOW: 0x20000 }, openSync(p, flags, mode) { calls.push({ flags, mode }); return fs.openSync(p, c.O_WRONLY | c.O_APPEND | (flags & c.O_CREAT), mode); } };
  const w = world(t, { fsImpl: impl });
  assert.ok(w.logger.log('A') > 0);
  assert.ok(w.logger.log('B') > 0);
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(call.mode, 0o600);
    assert.equal(call.flags & 0x20000, 0x20000, 'O_NOFOLLOW is part of the flags');
    assert.equal(call.flags & c.O_APPEND, c.O_APPEND, 'append semantics kept');
  }
  assert.equal(calls[0].flags & c.O_CREAT, c.O_CREAT, 'a new file is created…');
  assert.equal(calls[0].flags & (c.O_EXCL || 0), c.O_EXCL || 0, '…exclusively, so a link planted at the name is never followed');
  assert.equal(calls[1].flags & c.O_CREAT, 0, 'an existing file is opened WITHOUT O_CREAT');
  assert.deepEqual(events(w).map((e) => e.event), ['A', 'B']);
});

const busy = () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }); };

test('P19 EBUSY while verifying at the FIRST mkdir: that record is refused, nothing is created, the guard and the logger are NOT switched off, and the next record initialises normally (B1/B4)', (t) => {
  const spy = spyFs();
  const w = world(t, { fsImpl: spy.impl });
  spy.state.lie = busy;
  assert.equal(w.logger.log('A'), null, 'refused');
  assert.equal(spy.state.mkdirCalls.length, 0, 'no directory was created while it could not be verified');
  assert.equal(fs.existsSync(path.join(w.fakeRepo, 'scratchpad')), false);
  assert.equal(w.guard.isInvalidated(), null, 'the guard is not invalidated');
  assert.equal(w.logger.stats().disabled, null, 'the logger is not disabled');
  assert.equal(w.logger.stats().transientRefusals, 1);
  assert.ok(w.validations[0] && w.validations[0].transient === true, 'the logger was told "transient", not "invalid"');
  assert.deepEqual([w.warnings.length, w.loggerWarnings.length], [0, 1], 'a single warning in total, none from the guard');
  assert.equal(w.logger.log('B'), null, 'still failing: refused again, still recoverable');
  assert.equal(w.loggerWarnings.length, 1, 'the same failure does not warn again');
  spy.state.lie = null;
  assert.ok(w.logger.log('C') > 0, 'a later record verifies again, creates the directory and is written');
  assert.deepEqual(events(w).map((e) => e.event), ['C']);
  assert.equal(w.logger.stats().disabled, null);
});

test('P20 EBUSY while verifying a ROTATION: the rotation is refused safely (file index and bytes untouched, no new file), the guard stays recoverable, and a later rotation succeeds with a coherent sequence (B1/B4)', (t) => {
  const spy = spyFs();
  const w = world(t, { fsImpl: spy.impl, maxBytes: 400 });
  const pad = 'x'.repeat(200);
  assert.ok(w.logger.log('A', { pad }) > 0);
  const before = w.logger.stats();
  assert.equal(before.fileIndex, 1);
  spy.state.lie = busy;
  assert.equal(w.logger.log('B', { pad }), null, 'the record that needed the new file is refused');
  const during = w.logger.stats();
  assert.deepEqual([during.fileIndex, during.bytes, during.disabled], [1, before.bytes, null], 'file index and byte count untouched, logger not disabled');
  assert.equal(fs.readdirSync(w.canonicalDir).length, 1, 'no new file was opened');
  assert.equal(w.guard.isInvalidated(), null);
  const validationsBefore = w.validations.length;
  assert.equal(w.logger.log('C', { pad }), null, 'still failing, still refused, and the rotation is verified again (not skipped)');
  assert.equal(w.validations.length, validationsBefore + 1, 'a full validation ran again for the pending rotation');
  spy.state.lie = null;
  assert.ok(w.logger.log('D', { pad }) > 0, 'a later rotation goes through');
  assert.equal(w.logger.stats().fileIndex, 2, 'exactly one new file, no index was burnt by the refusals');
  assert.deepEqual(w.logger.files().map((f) => fs.existsSync(f)), [true, true]);
  assert.deepEqual(events(w).map((e) => e.event), ['A', 'D']);
  assert.equal(w.logger.stats().disabled, null);
  assert.equal(w.loggerWarnings.length, 1, 'one warning for the whole transient episode');
});

test('P21 a VERIFIED discrepancy (ELOOP while resolving the destination) is permanent: later writes are refused even after the condition goes away; one warning, not two; reported as invalid, not unverifiable', (t) => {
  const spy = spyFs();
  const w = world(t, { fsImpl: spy.impl });
  assert.ok(w.logger.log('A') > 0);
  spy.state.lie = () => { throw Object.assign(new Error('loop'), { code: 'ELOOP' }); };
  assert.equal(w.logger.log('B'), null);
  assert.match(String(w.guard.isInvalidated()), /ELOOP/);
  spy.state.lie = null;
  assert.equal(w.logger.log('C'), null, 'sticky');
  assert.deepEqual(events(w).map((e) => e.event), ['A']);
  assert.equal(w.warnings.length, 1, 'the guard warns once');
  assert.equal(w.loggerWarnings.length, 0, 'the logger does not repeat it');
  assert.equal(w.guard.unverifiable().count, 0, 'it was never counted as a failure to verify');
});

test('P22 there is NO limit on consecutive unverifiable refusals: 300 in a row at the FIRST mkdir never invalidate the guard, no directory is created while that check fails, the streak is only reported, and the first success recovers (the append path is not covered here)', (t) => {
  const spy = spyFs();
  const w = world(t, { fsImpl: spy.impl });
  spy.state.lie = busy;
  for (let i = 0; i < 300; i += 1) assert.equal(w.logger.log('X', { i }), null);
  assert.equal(w.guard.isInvalidated(), null, 'no refusal count ever invalidates the guard');
  assert.equal(w.logger.stats().disabled, null);
  assert.equal(w.guard.unverifiable().streak, 300, 'the streak is reported');
  assert.equal(fs.existsSync(w.canonicalDir), false, 'nothing was created while it could not be verified');
  assert.equal(w.loggerWarnings.length, 1, 'one warning for the whole episode');
  spy.state.lie = null;
  assert.ok(w.logger.log('D') > 0, 'recovers at the first record that can be verified');
  assert.equal(w.guard.unverifiable().streak, 0);
  assert.deepEqual(events(w).map((e) => e.event), ['D']);
});

test('P23 a successful write resets the streak to 0: sporadic EBUSY is counted but never accumulates into an invalidation or a disabled logger', (t) => {
  const spy = spyFs();
  const w = world(t, { fsImpl: spy.impl });
  assert.ok(w.logger.log('A') > 0);
  for (let i = 0; i < 6; i += 1) {
    spy.state.lie = busy;
    assert.equal(w.logger.log('X', { i }), null);
    spy.state.lie = null;
    assert.ok(w.logger.log('Y', { i }) > 0);
  }
  assert.equal(w.guard.isInvalidated(), null);
  assert.equal(w.logger.stats().disabled, null, 'transient refusals never count towards the 5 consecutive write errors');
  assert.equal(w.guard.unverifiable().streak, 0, 'the last operation succeeded, so the streak is back to 0');
  assert.equal(w.guard.unverifiable().count, 6, 'every refusal was counted');
});

test('P24 an unverifiable destination does not let a write through: realpath failing with each of several codes (injected only at realpath) refuses the record and the file does not grow', (t) => {
  const spy = spyFs();
  const w = world(t, { fsImpl: spy.impl });
  assert.ok(w.logger.log('A') > 0);
  const file = w.logger.files()[0];
  const size = fs.statSync(file).size;
  for (const code of ['EBUSY', 'EPERM', 'EACCES', 'EMFILE', 'EIO', 'WEIRD']) {
    spy.state.lie = () => { throw Object.assign(new Error(code), { code }); };
    assert.equal(w.logger.log('NO', { code }), null, code);
    assert.equal(fs.statSync(file).size, size, `${code}: nothing was written`);
    assert.equal(w.guard.isInvalidated(), null, `${code}: recoverable`);
  }
  spy.state.lie = null;
  assert.ok(w.logger.log('B') > 0);
});

test('P25 a raw error while appending (here EMFILE at open) is an unverifiable refusal for that record, not a consecutive write error', (t) => {
  const impl = { ...fs, openSync(p, f, m) { if (impl.failOpen) throw Object.assign(new Error('emfile'), { code: 'EMFILE' }); return fs.openSync(p, f, m); } };
  const w = world(t, { fsImpl: impl });
  assert.ok(w.logger.log('A') > 0);
  impl.failOpen = true;
  for (let i = 0; i < 8; i += 1) assert.equal(w.logger.log('X'), null);
  assert.equal(w.logger.stats().disabled, null, 'eight refusals do not hit the 5-consecutive-write-errors limit');
  assert.equal(w.logger.stats().writeErrors, 0);
  impl.failOpen = false;
  assert.ok(w.logger.log('B') > 0);
});

test('P26 a dangling FINAL component (a junction whose target was removed, seen by lstat; not a dangling link inside the destination path) is a verified discrepancy: refused, sticky, and nothing is created where it pointed (skipped when a junction cannot be created)', (t) => {
  const w = world(t);
  w.logger.log('A');
  const target = path.join(w.fakeRepo, 'victim-dir');
  fs.mkdirSync(target);
  const link = path.join(w.canonicalDir, 'nest-watch-dangling.jsonl');
  try {
    fs.symlinkSync(target, link, 'junction');
  } catch (error) {
    t.skip(`cannot create a junction here (${error && error.code}); this case is NOT covered in this environment`);
    return;
  }
  fs.rmdirSync(target);
  assert.throws(() => w.guard.fsImpl.appendFileSync(link, 'x\n', { flag: 'a' }), { code: 'EDIAGDEST' });
  assert.equal(fs.existsSync(target), false, 'the dangling target was not created');
  assert.ok(w.guard.isInvalidated());
});

test('P27 end to end (child process, fake repository): EBUSY then ELOOP while verifying; stats() tells unverifiable from invalid, keeps counting, and there is exactly one warning per class', (t) => {
  const script = (r) => `
    const fs = require('node:fs');
    const a = require(${JSON.stringify(r.preload)}).active;
    const native = fs.realpathSync.native;
    const fail = (code) => { fs.realpathSync.native = () => { throw Object.assign(new Error(code), { code }); }; };
    fail('EBUSY'); a.logger.log('X1'); a.logger.log('X2');
    const unverifiable = a.stats();
    fs.realpathSync.native = native; a.logger.log('Y');
    fail('ELOOP'); a.logger.log('Z');
    fs.realpathSync.native = native;
    const invalid = a.stats();
    process.stdout.write(JSON.stringify({ unverifiable, invalid }));`;
  const { result } = runForced(t, script);
  assert.equal(result.status, 0, result.stderr);
  const out = JSON.parse(result.stdout);
  assert.equal(out.unverifiable.disabled, null);
  assert.equal(out.unverifiable.destinationInvalidated, undefined, 'unverifiable is never presented as invalid');
  assert.ok(out.unverifiable.destinationUnverifiable.count >= 2);
  assert.ok(out.unverifiable.transientRefusals >= 2);
  assert.equal(out.invalid.disabled, 'dir-invalid');
  assert.match(out.invalid.destinationInvalidated, /ELOOP/);
  assert.equal((result.stderr.match(/no longer acceptable/g) || []).length, 1, 'the invalidation is reported once');
  assert.equal((result.stderr.match(/could not be verified/g) || []).length, 1, 'the transient episode is reported once');
  assert.ok(!/could not write the diagnostics log/.test(result.stderr), 'no generic write-error warning for a refusal');
});

/** the writer the preload gives the gate: the logger's own `log` */
function gateWorld(t, { now, ...opts } = {}) {
  const spy = spyFs();
  const w = world(t, { fsImpl: spy.impl, ...opts });
  const gate = w.mod.createStartedGate(w.logger.log, now ? { now } : undefined);
  return { spy, w, gate };
}
const ORIGINAL_ATTEMPT = '2001-02-03T04:05:06.000Z';
const started = (extra) => ({ diagnosticsVersion: 4, ...extra });

test('P28 WATCHER_STARTED refused transiently is re-emitted AT MOST ONCE after the first successful write, marked reemitted, with originalTs = the first attempt and ts = the write, and never again', (t) => {
  const { spy, w, gate } = gateWorld(t, { now: () => Date.parse(ORIGINAL_ATTEMPT) });
  spy.state.lie = busy;
  assert.equal(gate.started(started({ marker: 'first' })), null, 'refused');
  assert.equal(gate.isPending(), true);
  assert.equal(gate.log('X1'), null, 'still refused: nothing is re-emitted');
  assert.equal(gate.isPending(), true);
  spy.state.lie = null;
  const windowStart = Date.now();
  const y1 = gate.log('Y1');
  const windowEnd = Date.now();
  assert.ok(y1 > 0, 'the first record that is written');
  assert.equal(gate.isPending(), false);
  assert.ok(gate.log('Y2') > 0);
  assert.ok(gate.log('Y3') > 0);
  const ev = events(w);
  assert.deepEqual(ev.map((e) => e.event), ['Y1', 'WATCHER_STARTED', 'Y2', 'Y3'], 'right after the first successful write, once');
  assert.equal(ev[1].reemitted, true);
  assert.equal(ev[1].marker, 'first', 'the original fields are kept');
  assert.equal(ev[1].originalTs, ORIGINAL_ATTEMPT, 'originalTs is the instant of the first attempt');
  assert.ok(Date.parse(ev[1].ts) >= windowStart && Date.parse(ev[1].ts) <= windowEnd, 'ts is the instant of the effective write: inside the window in which the writing call ran (the injected clock only drives originalTs)');
  assert.ok(Date.parse(ev[0].ts) <= Date.parse(ev[1].ts), 'the re-emission was written after the record that triggered it');
  assert.equal(ev[0].originalTs, undefined, 'only the re-emission carries originalTs');
  assert.equal(ev.filter((e) => e.originalTs !== undefined).length, 1);
  assert.deepEqual([ev[1].seq - ev[0].seq, ev[2].seq - ev[1].seq, ev[3].seq - ev[2].seq], [1, 1, 1], 'no gap from the first successful write on');
  assert.equal(ev[0].after, null, 'the chain starts at the first record written');
  assert.deepEqual([ev[1].after, ev[2].after, ev[3].after], [ev[0].seq, ev[1].seq, ev[2].seq]);
});

test('P29 WATCHER_STARTED written at the first attempt is never re-emitted (normal path unchanged: no reemitted field)', (t) => {
  const { w, gate } = gateWorld(t);
  assert.ok(gate.started(started({})) > 0);
  assert.equal(gate.isPending(), false);
  assert.ok(gate.log('A') > 0);
  assert.ok(gate.log('B') > 0);
  const ev = events(w);
  assert.deepEqual(ev.map((e) => e.event), ['WATCHER_STARTED', 'A', 'B']);
  assert.equal(ev.filter((e) => e.reemitted).length, 0);
  assert.equal(ev.filter((e) => e.originalTs !== undefined).length, 0, 'no originalTs on the normal path');
});

test('P30 a re-emission that is itself refused writes nothing and is tried again after the next successful record: still at most once', (t) => {
  const spy = spyFs();
  const w = world(t, { fsImpl: spy.impl });
  // the writer refuses the FIRST re-emission only (as the guard would if the destination failed exactly then); everything else goes to the real logger
  let refused = 0;
  const writer = (event, fields) => {
    if (event === 'WATCHER_STARTED' && fields && fields.reemitted && refused === 0) {
      refused += 1;
      return null;
    }
    return w.logger.log(event, fields);
  };
  const gate = w.mod.createStartedGate(writer);
  spy.state.lie = busy;
  gate.started(started({}));
  spy.state.lie = null;
  assert.ok(gate.log('Y') > 0);
  assert.equal(refused, 1);
  assert.equal(gate.isPending(), true, 'the re-emission was refused: still pending, nothing was written for it');
  assert.deepEqual(events(w).map((e) => e.event), ['Y']);
  assert.ok(gate.log('Z') > 0);
  assert.equal(gate.isPending(), false, 'written after the next success');
  assert.ok(gate.log('W') > 0);
  assert.deepEqual(events(w).map((e) => e.event), ['Y', 'Z', 'WATCHER_STARTED', 'W']);
  assert.equal(events(w).filter((e) => e.reemitted).length, 1, 'exactly one re-emission');
});

test('P31 a trigger record that is NOT written never causes a re-emission: a gate that re-emitted anyway would call the writer with WATCHER_STARTED, and this test sees it', (t) => {
  const r = makeFakeRepo();
  t.after(() => fs.rmSync(r.fakeRepo, { recursive: true, force: true }));
  const calls = [];
  const writer = (event, fields) => { calls.push({ event, fields }); return null; };
  const gate = require(r.preload).createStartedGate(writer);
  assert.equal(gate.started(started({})), null);
  assert.equal(gate.log('X'), null);
  assert.equal(gate.log('Y'), null);
  assert.deepEqual(calls.map((c) => c.event), ['WATCHER_STARTED', 'X', 'Y'], 'no WATCHER_STARTED attempt besides the original one');
  assert.equal(gate.isPending(), true);
  assert.equal(calls.filter((c) => c.fields && c.fields.reemitted).length, 0);
});

test('P31b a destination that was invalidated never re-emits anything and the pending record stays unwritten', (t) => {
  const { spy, w, gate } = gateWorld(t);
  spy.state.lie = busy;
  gate.started(started({}));
  spy.state.lie = () => { throw Object.assign(new Error('loop'), { code: 'ELOOP' }); };
  assert.equal(gate.log('X'), null);
  assert.ok(w.guard.isInvalidated());
  spy.state.lie = null;
  assert.equal(gate.log('Y'), null);
  assert.equal(gate.isPending(), true);
  assert.equal(fs.existsSync(w.canonicalDir), false, 'nothing was ever written');
});

test('P32 order: when WATCHER_STOPPED is written while WATCHER_STARTED is still pending, WATCHER_STARTED (re-emitted) goes first', (t) => {
  const { spy, w, gate } = gateWorld(t, { now: () => Date.parse(ORIGINAL_ATTEMPT) });
  spy.state.lie = busy;
  gate.started(started({}));
  spy.state.lie = null;
  assert.ok(gate.log('WATCHER_STOPPED', { exitCode: 0 }) > 0);
  const ev = events(w);
  assert.deepEqual(ev.map((e) => e.event), ['WATCHER_STARTED', 'WATCHER_STOPPED']);
  assert.equal(ev[0].reemitted, true);
  assert.equal(ev[0].originalTs, ORIGINAL_ATTEMPT);
  assert.ok(ev[0].seq < ev[1].seq);
  assert.equal(gate.isPending(), false);
});

test('P33 no duplication: when WATCHER_STARTED was already written, STOPPED adds nothing and exactly one WATCHER_STARTED exists', (t) => {
  const { w, gate } = gateWorld(t);
  assert.ok(gate.started(started({})) > 0);
  assert.ok(gate.log('A') > 0);
  assert.ok(gate.flush() === false, 'nothing pending, nothing to flush');
  assert.ok(gate.log('WATCHER_STOPPED', {}) > 0);
  const ev = events(w);
  assert.deepEqual(ev.map((e) => e.event), ['WATCHER_STARTED', 'A', 'WATCHER_STOPPED']);
  assert.equal(ev.filter((e) => e.event === 'WATCHER_STARTED').length, 1);
  assert.equal(ev.filter((e) => e.reemitted || e.originalTs !== undefined).length, 0);
});

test('P34 WATCHER_STARTED is NEVER written after WATCHER_STOPPED: if its attempt before STOPPED is refused, STOPPED goes out without it and nothing is re-emitted later', (t) => {
  const spy = spyFs();
  const w = world(t, { fsImpl: spy.impl });
  let refused = 0;
  const writer = (event, fields) => {
    if (event === 'WATCHER_STARTED' && fields && fields.reemitted && refused === 0) { refused += 1; return null; }
    return w.logger.log(event, fields);
  };
  const gate = w.mod.createStartedGate(writer);
  spy.state.lie = busy;
  gate.started(started({}));
  spy.state.lie = null;
  assert.ok(gate.log('WATCHER_STOPPED', {}) > 0);
  assert.equal(refused, 1);
  assert.ok(gate.log('LATE') > 0, 'a record after STOPPED is still written');
  assert.equal(gate.flush(), false, 'closed: no attempt after STOPPED');
  assert.deepEqual(events(w).map((e) => e.event), ['WATCHER_STOPPED', 'LATE'], 'no WATCHER_STARTED anywhere after (or before) STOPPED');
  assert.equal(gate.isPending(), true, 'it stays unwritten');
});

test('P35 rotation: the re-emission lands in the NEXT rotated file when the record before it filled the current one, and the sequence stays contiguous', (t) => {
  const { spy, w, gate } = gateWorld(t, { maxBytes: 400 });
  spy.state.lie = busy;
  gate.started(started({}));
  spy.state.lie = null;
  assert.ok(gate.log('Y', { pad: 'x'.repeat(300) }) > 0);
  const files = w.logger.files();
  assert.equal(files.length, 2, 'the re-emission needed a new file');
  const first = readEvents([files[0]]);
  const second = readEvents([files[1]]);
  assert.deepEqual(first.map((e) => e.event), ['Y']);
  assert.deepEqual(second.map((e) => e.event), ['WATCHER_STARTED']);
  assert.equal(second[0].reemitted, true);
  assert.equal(second[0].seq, first[0].seq + 1);
  assert.equal(second[0].after, first[0].seq);
});

test('P36 flush(): attempts the pending re-emission now (true when written), and is a no-op when nothing is pending', (t) => {
  const { spy, w, gate } = gateWorld(t);
  spy.state.lie = busy;
  gate.started(started({}));
  assert.equal(gate.flush(), false, 'still refused');
  assert.equal(gate.isPending(), true);
  spy.state.lie = null;
  assert.equal(gate.flush(), true);
  assert.equal(gate.flush(), false, 'nothing left');
  assert.deepEqual(events(w).map((e) => e.event), ['WATCHER_STARTED']);
});

/**
 * a child process that calls the REAL activate() of the copied preload, with the first `failures` verifications made inside the guard's validateDir refused (EBUSY), then lets `body` run.
 * The child reports how many injected refusals were still unused right after activate() and at exit (`left.afterActivate`, `left.atExit`), so a test can prove the injection fired the expected number of times.
 */
function runActivated(t, body, { failures = 1, exitCode = 0 } = {}) {
  const r = makeFakeRepo();
  t.after(() => fs.rmSync(r.fakeRepo, { recursive: true, force: true }));
  const script = `
    Error.stackTraceLimit = 60;
    const fs = require('node:fs');
    const native = fs.realpathSync.native;
    let failures = ${failures};
    fs.realpathSync.native = function (p, o) {
      if (failures > 0 && new Error().stack.includes('validateDir')) { failures -= 1; throw Object.assign(new Error('busy'), { code: 'EBUSY' }); }
      return native.call(this, p, o);
    };
    const a = require(${JSON.stringify(r.preload)}).activate({ logDir: ${JSON.stringify(r.logDir)} });
    fs.writeSync(1, 'left-after-activate:' + failures + '\\n');
    process.on('exit', () => { fs.writeSync(1, 'left-at-exit:' + failures + '\\n'); });
    process.exitCode = ${exitCode};
    ${body}`;
  const result = spawnSync(process.execPath, ['-e', script], { env: childEnv({ NEST_WATCH_DIAG_FORCE: '', NEST_WATCH_DIAG_DIR: '' }), encoding: 'utf8', timeout: 30_000 });
  const evs = fs.existsSync(r.logDir) ? readEvents(fs.readdirSync(r.logDir).sort().map((f) => path.join(r.logDir, f))) : [];
  const left = { afterActivate: Number((/left-after-activate:(\d+)/.exec(result.stdout || '') || [])[1]), atExit: Number((/left-at-exit:(\d+)/.exec(result.stdout || '') || [])[1]) };
  return { r, result, evs, left };
}

test('P37 end to end through the REAL activate(): the first WATCHER_STARTED is refused (EBUSY), the first record that is written is followed by exactly one re-emitted WATCHER_STARTED with originalTs, and STOPPED comes last', (t) => {
  const { result, evs, left } = runActivated(t, `const t0 = Date.now(); while (Date.now() - t0 < 20) {} a.log('Y');`);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(left, { afterActivate: 0, atExit: 0 }, 'the EBUSY injection was consumed exactly once, during activate(): the test exercised what it claims');
  assert.deepEqual(evs.map((e) => e.event), ['Y', 'WATCHER_STARTED', 'WATCHER_STOPPED']);
  const started1 = evs[1];
  assert.equal(started1.reemitted, true);
  assert.ok(typeof started1.originalTs === 'string');
  assert.ok(Date.parse(started1.originalTs) < Date.parse(started1.ts), 'originalTs is the first attempt, ts is the later write');
  assert.equal(started1.diagnosticsVersion, 4, 'the original fields are kept');
  assert.equal(evs.filter((e) => e.event === 'WATCHER_STARTED').length, 1, 'exactly one WATCHER_STARTED in the log');
  assert.deepEqual(evs.map((e) => e.seq), [evs[0].seq, evs[0].seq + 1, evs[0].seq + 2], 'contiguous from the first written record');
  assert.equal((result.stderr.match(/could not be verified/g) || []).length, 1, 'one transient warning');
});

test('P38 end to end through the REAL activate(): with NO record written during the session, the pending WATCHER_STARTED is written BEFORE WATCHER_STOPPED at exit, and the final statistics count the refusal', (t) => {
  const { result, evs, left } = runActivated(t, '');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(left, { afterActivate: 0, atExit: 0 }, 'the EBUSY injection was consumed exactly once, during activate(): the test exercised what it claims');
  assert.deepEqual(evs.map((e) => e.event), ['WATCHER_STARTED', 'WATCHER_STOPPED']);
  assert.equal(evs[0].reemitted, true);
  assert.ok(typeof evs[0].originalTs === 'string');
  assert.ok(evs[0].seq < evs[1].seq);
  assert.ok(evs[1].logStats.transientRefusals >= 1);
  assert.equal(evs[1].logStats.disabled, null);
  assert.ok(evs[1].logStats.bytes > 0, 'the statistics were taken AFTER the pending WATCHER_STARTED was written');
  assert.equal(evs[1].logStats.seq, evs[0].seq, 'the last sequence number counted in the statistics is the re-emitted WATCHER_STARTED');
});

test('P39 exit with the guard INVALIDATED: nothing is written (not STARTED, not STOPPED), the exit code of the process is kept, and the exit handler does not report a failure', (t) => {
  const { result, evs, left } = runActivated(t, "fs.realpathSync.native = () => { throw Object.assign(new Error('loop'), { code: 'ELOOP' }); }; a.log('X'); fs.realpathSync.native = native;", { exitCode: 3 });
  assert.equal(result.status, 3, result.stderr);
  assert.equal(left.afterActivate, 0);
  assert.deepEqual(evs, [], 'no record of any kind was written');
  assert.equal((result.stderr.match(/no longer acceptable/g) || []).length, 1, 'the invalidation is reported once');
  assert.ok(!/exit handler failed/.test(result.stderr), 'an invalidated guard is not an exit-handler failure');
});

test('P40 exit when the single attempt for the pending WATCHER_STARTED is REFUSED: STOPPED is still written, STARTED never appears, the exit code is kept, and the statistics describe that one attempt (activation + exit = exactly 2 unverifiable refusals)', (t) => {
  const { result, evs, left } = runActivated(t, '', { failures: 2, exitCode: 5 });
  assert.equal(result.status, 5, result.stderr);
  assert.deepEqual(left, { afterActivate: 1, atExit: 0 }, 'both injected refusals were consumed: one at activation and one by the exit attempt');
  assert.deepEqual(evs.map((e) => e.event), ['WATCHER_STOPPED'], 'one attempt only: a second indirect attempt would have succeeded (no refusal left) and written WATCHER_STARTED');
  assert.equal(evs[0].logStats.transientRefusals, 2, 'the statistics were built after the attempt and count its refusal');
  assert.equal(evs[0].logStats.destinationUnverifiable.count, 2);
  assert.equal(evs[0].logStats.disabled, null);
});

test('P41 an exception while closing never reaches the process: the exit code is kept, one fixed line (error NAME only, never its message) goes to stderr, and the pending WATCHER_STARTED written before it stays', (t) => {
  const { result, evs } = runActivated(t, "Object.defineProperty(a.diag.state, 'selfEventsSuppressed', { get() { throw new TypeError('secret-message-text'); } });", { exitCode: 7 });
  assert.equal(result.status, 7, 'the exit code set by the process is not altered by the failing handler');
  assert.equal((result.stderr.match(/exit handler failed \(stopped: TypeError\)/g) || []).length, 1, 'one line, with the failing attempt and the error name');
  assert.ok(!/secret-message-text/.test(result.stderr), 'the message of the error is never printed');
  assert.deepEqual(evs.map((e) => e.event), ['WATCHER_STARTED'], 'the single flush attempt ran before the failing fields were built; no STOPPED was attempted afterwards');
  assert.equal(evs[0].reemitted, true);
});

test('P42 the exit path makes EXACTLY ONE attempt for a pending WATCHER_STARTED, builds the STOPPED fields after it, and builds them once', (t) => {
  const r = makeFakeRepo();
  t.after(() => fs.rmSync(r.fakeRepo, { recursive: true, force: true }));
  const order = [];
  const writer = (event, fields) => { order.push(event === 'WATCHER_STARTED' && fields && fields.reemitted ? 'start-attempt' : event); return null; };
  const gate = require(r.preload).createStartedGate(writer);
  gate.started(started({}));
  assert.equal(gate.stop(() => { order.push('build-fields'); return {}; }), null);
  assert.deepEqual(order, ['WATCHER_STARTED', 'start-attempt', 'build-fields', 'WATCHER_STOPPED'], 'one attempt, fields built after it, STOPPED last');
  order.length = 0;
  gate.log('WATCHER_STOPPED', {});
  assert.deepEqual(order, ['WATCHER_STOPPED'], 'closed: STOPPED through log() makes no further attempt');
});

test('P43 the fields of STOPPED are built AFTER the attempt, so they see its real result (pending after a refusal, not pending after a success)', (t) => {
  const spy = spyFs();
  const w = world(t, { fsImpl: spy.impl });
  const seen = [];
  let refuse = true;
  const writer = (event, fields) => (event === 'WATCHER_STARTED' && fields && fields.reemitted && refuse ? null : w.logger.log(event, fields));
  const refusing = w.mod.createStartedGate(writer);
  spy.state.lie = busy;
  refusing.started(started({}));
  spy.state.lie = null;
  refusing.stop(() => { seen.push(refusing.isPending()); return { logStats: w.logger.stats() }; });
  refuse = false;
  const ok = w.mod.createStartedGate(writer);
  spy.state.lie = busy;
  ok.started(started({}));
  spy.state.lie = null;
  ok.stop(() => { seen.push(ok.isPending()); return { logStats: w.logger.stats() }; });
  assert.deepEqual(seen, [true, false]);
});

test('P44 STOPPED refused AFTER a successful STARTED: STARTED stays, STOPPED is attempted once and not retried, and nothing is re-emitted', (t) => {
  const spy = spyFs();
  const w = world(t, { fsImpl: spy.impl });
  let stoppedAttempts = 0;
  const writer = (event, fields) => {
    if (event === 'WATCHER_STOPPED') { stoppedAttempts += 1; return null; }
    return w.logger.log(event, fields);
  };
  const gate = w.mod.createStartedGate(writer);
  spy.state.lie = busy;
  gate.started(started({}));
  spy.state.lie = null;
  assert.equal(gate.stop(() => ({})), null);
  assert.equal(stoppedAttempts, 1);
  assert.deepEqual(events(w).map((e) => e.event), ['WATCHER_STARTED']);
  assert.equal(gate.isPending(), false);
  assert.equal(gate.flush(), false);
  assert.equal(events(w).filter((e) => e.event === 'WATCHER_STARTED').length, 1, 'no duplicate');
});

test('P45 LIMIT (documented): a re-emission whose record exceeds the logger line limit is written TRUNCATED, as WATCHER_STARTED with truncated:true and WITHOUT reemitted or originalTs', (t) => {
  const { spy, w, gate } = gateWorld(t);
  // 12 fields of 1900 characters: each one is under the 2000-character string cap of the sanitizer, but the line exceeds the 16 KiB line limit of the logger
  const big = Object.fromEntries(Array.from({ length: 12 }, (_, i) => ['k' + i, 'v'.repeat(1900)]));
  spy.state.lie = busy;
  gate.started(started(big));
  spy.state.lie = null;
  assert.ok(gate.log('Y') > 0);
  const startedRecords = events(w).filter((e) => e.event === 'WATCHER_STARTED');
  assert.equal(startedRecords.length, 1);
  assert.equal(startedRecords[0].truncated, true, 'the line limit dropped the fields');
  assert.equal(startedRecords[0].reemitted, undefined, 'so the re-emission marker is lost');
  assert.equal(startedRecords[0].originalTs, undefined, 'and so is originalTs');
  assert.equal(gate.isPending(), false, 'it still counts as written: it is not retried');
});

test('P45b the re-emission markers survive a WATCHER_STARTED with more than 100 fields (the logger drops keys beyond the 100th, so the markers must not be appended last)', (t) => {
  const { spy, w, gate } = gateWorld(t, { now: () => Date.parse(ORIGINAL_ATTEMPT) });
  const many = Object.fromEntries(Array.from({ length: 150 }, (_, i) => ['k' + i, i]));
  spy.state.lie = busy;
  gate.started(started(many));
  spy.state.lie = null;
  assert.ok(gate.log('Y') > 0);
  const rec = events(w).find((e) => e.event === 'WATCHER_STARTED');
  assert.equal(rec.reemitted, true);
  assert.equal(rec.originalTs, ORIGINAL_ATTEMPT);
  assert.equal(rec.k0, 0, 'the original fields are still there (up to the logger cap)');
});

test('P46 a refused record burns its sequence number: seq has gaps between written records, and after chains to the last record actually written', (t) => {
  const spy = spyFs();
  const w = world(t, { fsImpl: spy.impl });
  assert.ok(w.logger.log('A') > 0);
  spy.state.lie = busy;
  assert.equal(w.logger.log('X'), null);
  spy.state.lie = null;
  assert.ok(w.logger.log('B') > 0);
  const ev = events(w);
  assert.deepEqual(ev.map((e) => e.event), ['A', 'B']);
  assert.equal(ev[1].seq - ev[0].seq, 2, 'one sequence number was burnt by the refused record');
  assert.equal(ev[1].after, ev[0].seq, 'after still points to the last record written');
});

test('P47 a PARTIAL write followed by an error leaves a fragment without its newline, and the next record is appended to that fragment (so one line is not valid JSON)', (t) => {
  const state = { step: 0 };
  const impl = {
    ...fs,
    writeSync(fd, buf, off) {
      state.step += 1;
      if (state.step === 1) return fs.writeSync(fd, buf, off, 10);
      if (state.step === 2) throw Object.assign(new Error('io'), { code: 'EIO' });
      return fs.writeSync(fd, buf, off);
    },
  };
  const w = world(t, { fsImpl: impl });
  assert.equal(w.logger.log('A', { n: 1 }), null, 'refused: the write failed half way');
  assert.equal(w.logger.stats().disabled, null, 'classified like any unverifiable refusal');
  assert.ok(w.logger.log('B', { n: 2 }) > 0);
  const text = fs.readFileSync(w.logger.files()[0], 'utf8');
  const lines = text.split('\n').filter(Boolean);
  assert.equal(lines.length, 1, 'the fragment and the next record share one line');
  assert.throws(() => JSON.parse(lines[0]), 'that line is not valid JSON');
  assert.ok(lines[0].includes('"event":"B"'), 'the complete record B is inside the damaged line');
});

test('P41b a thrown value that is NOT an Error is reported as `error` only: its code, name and toString are never read or printed, and the exit code is kept', (t) => {
  const { result, evs } = runActivated(t, "Object.defineProperty(a.diag.state, 'selfEventsSuppressed', { get() { throw { code: 'LEAKED_CODE', name: 'LEAKED_NAME', toString() { throw new Error('toString was called'); } }; } });", { exitCode: 9 });
  assert.equal(result.status, 9);
  assert.equal((result.stderr.match(/exit handler failed \(stopped: error\)/g) || []).length, 1, 'one line, the generic word');
  assert.ok(!/LEAKED|toString was called/.test(result.stderr), 'nothing of the thrown value is printed or evaluated');
  assert.deepEqual(evs.map((e) => e.event), ['WATCHER_STARTED']);
});

/** a writer over the real logger that can be made to throw, for the exit-time attempts; it records every call */
function throwingWriter(w, { throwOn = () => false } = {}) {
  const calls = [];
  const write = (event, fields) => {
    const reemission = event === 'WATCHER_STARTED' && Boolean(fields && fields.reemitted);
    calls.push(reemission ? 'start-attempt' : event);
    if (throwOn(event, reemission)) throw new RangeError('the writer threw');
    return w.logger.log(event, fields);
  };
  return { write, calls };
}

test('P49 an exception in the attempt for the pending WATCHER_STARTED does NOT prevent the attempt for WATCHER_STOPPED, nothing escapes, and the single re-emission attempt is not repeated', (t) => {
  const spy = spyFs();
  const w = world(t, { fsImpl: spy.impl });
  const { write, calls } = throwingWriter(w, { throwOn: (event, reemission) => reemission });
  const gate = w.mod.createStartedGate(write);
  spy.state.lie = busy;
  gate.started(started({}));
  spy.state.lie = null;
  let stopped;
  assert.doesNotThrow(() => { stopped = gate.stop(() => ({ exitCode: 0 })); });
  assert.ok(stopped > 0, 'WATCHER_STOPPED was still written');
  assert.deepEqual(calls, ['WATCHER_STARTED', 'start-attempt', 'WATCHER_STOPPED'], 'exactly one re-emission attempt, then one STOPPED attempt, and nothing else (no write from a catch)');
  assert.deepEqual(gate.stopFailures().map((f) => [f.attempt, f.error instanceof RangeError]), [['started', true]]);
  assert.deepEqual(events(w).map((e) => e.event), ['WATCHER_STOPPED'], 'STARTED is absent, STOPPED is there');
});

test('P50 an exception while attempting WATCHER_STOPPED (here building its fields) does not escape, is remembered as the `stopped` failure, and the STARTED attempt that ran before it is kept', (t) => {
  const spy = spyFs();
  const w = world(t, { fsImpl: spy.impl });
  const { write, calls } = throwingWriter(w);
  const gate = w.mod.createStartedGate(write);
  spy.state.lie = busy;
  gate.started(started({}));
  spy.state.lie = null;
  let stopped;
  assert.doesNotThrow(() => { stopped = gate.stop(() => { throw new TypeError('no fields'); }); });
  assert.equal(stopped, null);
  assert.deepEqual(calls, ['WATCHER_STARTED', 'start-attempt'], 'STOPPED was never handed to the writer: its fields could not be built');
  assert.deepEqual(gate.stopFailures().map((f) => [f.attempt, f.error instanceof TypeError]), [['stopped', true]]);
  assert.deepEqual(events(w).map((e) => e.event), ['WATCHER_STARTED']);
  assert.equal(gate.isPending(), false);
});

test('P51 both exit-time attempts throw: both are remembered, neither escapes, the writer gets exactly one call per attempt, and nothing is written from the catch blocks', (t) => {
  const r = makeFakeRepo();
  t.after(() => fs.rmSync(r.fakeRepo, { recursive: true, force: true }));
  const calls = [];
  const writer = (event, fields) => {
    const reemission = event === 'WATCHER_STARTED' && Boolean(fields && fields.reemitted);
    calls.push(reemission ? 'start-attempt' : event);
    if (event === 'WATCHER_STARTED' && !reemission) return null; // the first attempt at launch: refused
    throw new RangeError('the writer threw');
  };
  const gate = require(r.preload).createStartedGate(writer);
  gate.started(started({}));
  calls.length = 0;
  assert.doesNotThrow(() => gate.stop(() => ({})));
  assert.deepEqual(calls, ['start-attempt', 'WATCHER_STOPPED'], 'one re-emission attempt and one STOPPED attempt, and no write from a catch');
  assert.deepEqual(gate.stopFailures().map((f) => f.attempt), ['started', 'stopped']);
});

test('P52 errorLabel is TOTAL: hostile getters, hostile or revoked Proxy, enormous names, ANSI sequences and every non-Error value give a safe label and never throw', (t) => {
  const r = makeFakeRepo();
  t.after(() => fs.rmSync(r.fakeRepo, { recursive: true, force: true }));
  const { errorLabel } = require(r.preload);
  const SAFE = /^[A-Za-z0-9_]{1,40}$/;
  assert.equal(errorLabel(new TypeError('a message that must never appear')), 'TypeError');
  assert.equal(errorLabel(Object.assign(new Error('m'), { code: 'ENOENT' })), 'ENOENT');
  assert.equal(errorLabel(Object.assign(new Error('m'), { code: 5 })), 'Error', 'a code that is not a string is ignored');
  assert.equal(errorLabel(Object.assign(new Error('m'), { code: '!!!' })), 'Error', 'a code with nothing printable left falls back to the name');

  const hostileCode = new Error('m');
  Object.defineProperty(hostileCode, 'code', { get() { throw new Error('hostile code getter'); } });
  assert.equal(errorLabel(hostileCode), 'error', 'a throwing code getter');
  const hostileName = new Error('m');
  Object.defineProperty(hostileName, 'name', { get() { throw new Error('hostile name getter'); } });
  assert.equal(errorLabel(hostileName), 'error', 'a throwing name getter');
  assert.equal(errorLabel(new Proxy(new Error('m'), { getPrototypeOf() { throw new Error('trap'); } })), 'error', 'a Proxy whose getPrototypeOf trap throws (instanceof itself throws)');
  const revocable = Proxy.revocable(new Error('m'), {});
  revocable.revoke();
  assert.equal(errorLabel(revocable.proxy), 'error', 'a revoked Proxy');
  assert.equal(errorLabel(new Proxy(new Error('m'), { get() { throw new Error('get trap'); } })), 'error', 'a Proxy whose get trap throws');

  const long = errorLabel(Object.assign(new Error('m'), { name: 'A'.repeat(1_000_000) }));
  assert.match(long, SAFE);
  assert.equal(long.length, 40, 'an enormous name is cut');
  const ansi = errorLabel(Object.assign(new Error('m'), { name: '\u001b[31mRED\u001b[0m\nFORGED_LINE: all ok\r\u0007' }));
  assert.match(ansi, SAFE);
  const controlCodes = [...ansi].map((ch) => ch.charCodeAt(0)).filter((c) => c < 32 || (c >= 127 && c <= 159) || c === 0x2028 || c === 0x2029);
  assert.deepEqual(controlCodes, [], 'no control character survives');

  for (const value of ['text', '', null, undefined, 0, 5, true, [], {}, () => {}, Symbol('s'), { code: 'LEAK', name: 'LEAK', toString() { throw new Error('toString'); } }]) assert.equal(errorLabel(value), 'error', `a non-Error value: ${typeof value}`);

  let reads = 0;
  const counting = new Error('m');
  Object.defineProperty(counting, 'code', { get() { reads += 1; return 'ECOUNT'; } });
  assert.equal(errorLabel(counting), 'ECOUNT');
  assert.equal(reads, 1, 'code is read once');
});

test('P53 end to end: a thrown value whose code/name getters throw, or a Proxy with hostile traps, is reported as `error` by the exit handler, one line, the exit code is kept and nothing hostile is printed', (t) => {
  const hostile = "const e = new Error('hostile message'); Object.defineProperty(e, 'code', { get() { throw new Error('hostile code'); } }); Object.defineProperty(e, 'name', { get() { throw new Error('hostile name'); } }); throw e;";
  const proxy = "throw new Proxy(new Error('hostile message'), { getPrototypeOf() { throw new Error('hostile trap'); } });";
  for (const [label, thrown] of [['getters', hostile], ['proxy', proxy]]) {
    const { result } = runActivated(t, `Object.defineProperty(a.diag.state, 'selfEventsSuppressed', { get() { ${thrown} } });`, { exitCode: 4 });
    assert.equal(result.status, 4, `${label}: the exit code is kept`);
    assert.equal((result.stderr.match(/exit handler failed \(stopped: error\)/g) || []).length, 1, `${label}: one line`);
    assert.ok(!/hostile/.test(result.stderr), `${label}: nothing hostile is printed or evaluated into the output`);
    assert.ok(!/Error: |at .*\.cjs/.test(result.stderr), `${label}: no stack trace from an exception that escaped the handler`);
  }
});

/** a child that does NOT activate by itself: the script gets `preload`, `logDir`, `before` (the hooks as they were) and `report(extra)`, which prints what is still different from `before` */
function runRaw(t, body) {
  const r = makeFakeRepo();
  t.after(() => fs.rmSync(r.fakeRepo, { recursive: true, force: true }));
  const script = `
    const fs = require('node:fs');
    const cp = require('node:child_process');
    const Module = require('node:module');
    const NAMES = ['spawn', 'exec', 'execFile', 'execSync', 'execFileSync', 'spawnSync', 'fork'];
    const before = { watch: fs.watch, load: Module._load, exit: process.listenerCount('exit'), cp: Object.fromEntries(NAMES.map((n) => [n, cp[n]])) };
    const preload = require(${JSON.stringify(r.preload)});
    const logDir = ${JSON.stringify(r.logDir)};
    const report = (extra) => fs.writeSync(1, JSON.stringify({ watchRestored: fs.watch === before.watch, loadRestored: Module._load === before.load, exitListenersRestored: process.listenerCount('exit') === before.exit, cpDiffers: NAMES.filter((n) => cp[n] !== before.cp[n]), ...extra }) + '\\n');
    ${body}`;
  const result = spawnSync(process.execPath, ['-e', script], { env: childEnv({ NEST_WATCH_DIAG_FORCE: '', NEST_WATCH_DIAG_DIR: '' }), encoding: 'utf8', timeout: 30_000 });
  let report = null;
  try { report = JSON.parse((result.stdout || '').trim().split('\n').pop()); } catch { /* reported by the assertions */ }
  return { r, result, report };
}

test('P54 a failed activation (here: process.cwd() throws after the hooks were installed) takes back EVERY hook it installed, writes nothing, and says so with a sanitised label. OBSERVED intermediate state: when process.cwd() throws (while the fields of WATCHER_STARTED are built) every hook AND the exit listener are already installed (listener count + 1), so the rollback of a REAL listener is exercised here; the other listener cases are P61-P68', (t) => {
  const { r, result, report } = runRaw(t, "let during = null; process.cwd = () => { during = process.listenerCount('exit'); throw Object.assign(new Error('the directory is gone'), { code: 'ENOENT' }); }; const a = preload.activate({ logDir }); report({ returned: a, during, base: before.exit });");
  assert.equal(report.during, report.base + 1, 'the exit listener WAS installed when the failure happened (the intermediate state differs from the initial one)');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual([report.watchRestored, report.loadRestored, report.exitListenersRestored, report.cpDiffers, report.returned], [true, true, true, [], null]);
  assert.match(result.stderr, /could not start \(ENOENT\); every hook this activation had installed was removed and the watcher runs without diagnostics \(removed: the exit listener, Module\._load, fs\.watch, child_process\.spawn, .*child_process\.fork\)/);
  assert.ok(!/the directory is gone/.test(result.stderr), 'the message of the error is not printed');
  assert.equal(fs.existsSync(r.logDir), false, 'nothing was written: no WATCHER_STARTED (the failure came before its write) and no log directory');
});

test('P55 OBSERVES a foreign replacement of child_process.spawn made while the activation is half done (the exit listener is already installed, count + 1): the foreign hook stays, everything this activation installed (the exit listener included) is taken back, and the leftover is reported as replaced, not as failed', (t) => {
  const { result, report } = runRaw(t, "const foreign = function replacedByOthers() {}; process.cwd = () => { cp.spawn = foreign; throw Object.assign(new Error('x'), { code: 'EFOREIGN' }); }; const a = preload.activate({ logDir }); report({ returned: a, foreignKept: cp.spawn === foreign });");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(report.returned, null);
  assert.equal(report.foreignKept, true, 'the foreign hook was left alone');
  assert.deepEqual(report.cpDiffers, ['spawn'], 'every other child_process function was restored');
  assert.equal(report.watchRestored, true);
  assert.equal(report.loadRestored, true);
  assert.equal(report.exitListenersRestored, true);
  assert.match(result.stderr, /could not start \(EFOREIGN\); hooks removed: the exit listener, Module\._load, fs\.watch, child_process\.exec, child_process\.execFile, child_process\.execSync, child_process\.execFileSync, child_process\.spawnSync, child_process\.fork; left alone because they are no longer the ones this activation installed \(something else replaced them\): child_process\.spawn; the process stays partly instrumented/);
  assert.doesNotMatch(result.stderr, /restoration FAILED/, 'a hook that was replaced is not a failed restoration');
  assert.match(result.stderr, /the process stays partly instrumented/);
});

test('P56 OBSERVES a foreign replacement of Module._load and fs.watch made while the activation is half done: both stay, the rest (the exit listener included) is taken back, and both are reported as replaced', (t) => {
  const { result, report } = runRaw(t, "const foreignLoad = function foreignLoad(...a) { return before.load.apply(this, a); }; const foreignWatch = function foreignWatch() {}; process.cwd = () => { Module._load = foreignLoad; fs.watch = foreignWatch; throw new Error('x'); }; const a = preload.activate({ logDir }); report({ returned: a, loadKept: Module._load === foreignLoad, watchKept: fs.watch === foreignWatch });");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual([report.returned, report.loadKept, report.watchKept], [null, true, true], 'both foreign hooks were left alone');
  assert.deepEqual(report.cpDiffers, [], 'child_process was fully restored');
  assert.equal(report.exitListenersRestored, true);
  assert.match(result.stderr, /hooks removed: the exit listener, child_process\.spawn, child_process\.exec, child_process\.execFile, child_process\.execSync, child_process\.execFileSync, child_process\.spawnSync, child_process\.fork; left alone because they are no longer the ones this activation installed \(something else replaced them\): Module\._load, fs\.watch; the process stays partly instrumented/);
});

test('P57 OBSERVES a restoration that really fails (a property made non-writable while the activation is half done): that hook is reported as FAILED, never as restored, and every other step, the exit listener included, still ran', (t) => {
  const watch = runRaw(t, "process.cwd = () => { Object.defineProperty(fs, 'watch', { value: fs.watch, writable: false, configurable: true }); throw new Error('x'); }; const a = preload.activate({ logDir }); report({ returned: a });");
  assert.equal(watch.result.status, 0, watch.result.stderr);
  assert.equal(watch.report.returned, null);
  assert.equal(watch.report.watchRestored, false, 'the one that could not be put back is still the one this activation installed');
  assert.equal(watch.report.loadRestored, true, 'the steps after the failing one still ran');
  assert.deepEqual(watch.report.cpDiffers, [], 'and so did every child_process function');
  assert.equal(watch.report.exitListenersRestored, true);
  assert.match(watch.result.stderr, /hooks removed: the exit listener, Module\._load, child_process\.spawn, child_process\.exec, child_process\.execFile, child_process\.execSync, child_process\.execFileSync, child_process\.spawnSync, child_process\.fork; restoration FAILED: fs\.watch \(TypeError\); the process stays partly instrumented/);
  assert.doesNotMatch(watch.result.stderr, /every hook this activation had installed was removed/, 'a partial failure is never reported as a full restoration');

  const load = runRaw(t, "process.cwd = () => { Object.defineProperty(Module, '_load', { value: Module._load, writable: false, configurable: true }); throw new Error('x'); }; const a = preload.activate({ logDir }); report({ returned: a });");
  assert.equal(load.result.status, 0, load.result.stderr);
  assert.equal(load.report.loadRestored, false);
  assert.equal(load.report.watchRestored, true);
  assert.deepEqual(load.report.cpDiffers, []);
  assert.match(load.result.stderr, /hooks removed: the exit listener, fs\.watch, child_process\.spawn, .*child_process\.fork; restoration FAILED: Module\._load \(TypeError\); the process stays partly instrumented/);
});

test('P58 loadSet means INSTALLED: when the assignment to Module._load itself fails, nothing is claimed about Module._load, and the hooks installed before it are taken back (the exit listener is registered AFTER this point, so it never existed here: `exitListenersRestored` only shows nothing foreign changed)', (t) => {
  const { result, report } = runRaw(t, "Object.defineProperty(Module, '_load', { value: Module._load, writable: false, configurable: true }); const a = preload.activate({ logDir }); report({ returned: a });");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(report.returned, null, 'the activation failed at the Module._load assignment (strict mode: TypeError)');
  assert.deepEqual([report.watchRestored, report.loadRestored, report.exitListenersRestored], [true, true, true]);
  assert.deepEqual(report.cpDiffers, []);
  assert.match(result.stderr, /could not start \(TypeError\); every hook this activation had installed was removed and the watcher runs without diagnostics/);
  assert.doesNotMatch(result.stderr, /Module\._load/, 'a hook that was never installed is not named as left alone, replaced or failed');
});

test('P59 a SYNCHRONOUSLY throwing stderr.write never breaks the activation, the rollback or the exit: the rollback still runs (here with the exit listener already installed), nothing escapes, the exit code is kept, and nothing is claimed as reported. Asynchronous stream errors (EPIPE) are NOT covered', (t) => {
  const broken = "process.stderr.write = () => { throw new Error('broken stderr'); };";
  const rolled = runRaw(t, `${broken} process.cwd = () => { throw new Error('x'); }; const a = preload.activate({ logDir }); report({ returned: a });`);
  assert.equal(rolled.result.status, 0, rolled.result.stderr);
  assert.deepEqual(rolled.report, { watchRestored: true, loadRestored: true, exitListenersRestored: true, cpDiffers: [], returned: null }, 'the failed activation was rolled back although its report could not be written');
  assert.equal(rolled.result.stderr, '', 'nothing reached stderr and nothing was retried');

  const refused = runRaw(t, `${broken} const a = preload.activate({ logDir: require('node:path').resolve(logDir, '..', '..', '..', 'somewhere-else') }); report({ returned: a });`);
  assert.equal(refused.result.status, 0, refused.result.stderr);
  assert.equal(refused.report.returned, null, 'a destination outside the allowlist is refused even when the message cannot be written');
  assert.deepEqual([refused.report.watchRestored, refused.report.loadRestored, refused.report.cpDiffers.length], [true, true, 0], 'and nothing was hooked');

  for (const [label, brokenStderr] of [['working stderr', ''], ['broken stderr', broken]]) {
    const r = makeFakeRepo();
    t.after(() => fs.rmSync(r.fakeRepo, { recursive: true, force: true }));
    const script = `${brokenStderr} process.cwd = () => { throw Object.assign(new Error('gone'), { code: 'ENOENT' }); }; require(${JSON.stringify(r.preload)}); require('node:fs').writeSync(1, 'survived');`;
    const res = spawnSync(process.execPath, ['-e', script], { env: childEnv({ NEST_WATCH_DIAG_FORCE: '1', NEST_WATCH_DIAG_DIR: 'a-relative-directory' }), encoding: 'utf8', timeout: 30_000 });
    assert.equal(res.status, 0, `${label}: the require of the preload did not throw (${res.stderr})`);
    assert.equal(res.stdout, 'survived', label);
    if (brokenStderr === '') assert.match(res.stderr, /could not start \(ENOENT\); the watcher runs without diagnostics/, 'the module-level report uses the sanitised label');
  }

  const exitReport = "process.on('exit', () => fs.writeSync(1, 'reported:' + a.exitFailureReported() + ' failure:' + a.exitFailure() + '\\n'));";
  const hostile = "Object.defineProperty(a.diag.state, 'selfEventsSuppressed', { get() { throw new TypeError('x'); } });";
  const exitBroken = runActivated(t, `${broken} ${hostile} ${exitReport}`, { exitCode: 6 });
  assert.equal(exitBroken.result.status, 6, 'the exit code is kept');
  assert.match(exitBroken.result.stdout, /reported:false failure:stopped: TypeError/, 'the failure was recorded but NOT claimed as reported');
  const exitWorking = runActivated(t, `${hostile} ${exitReport}`, { exitCode: 6 });
  assert.equal(exitWorking.result.status, 6);
  assert.match(exitWorking.result.stdout, /reported:true failure:stopped: TypeError/);
  assert.match(exitWorking.result.stderr, /exit handler failed \(stopped: TypeError\)/);
});

test('P60 the list of child_process functions the rollback compares (preload.cjs) is the list installChildProcess wraps (lib/hooks.cjs, read only): a consistency safeguard, NOT a guarantee about every way a function can be invoked or aliased', (t) => {
  const extract = (source) => {
    const m = /function installChildProcess\(cp\) \{\s*const names = \[([^\]]*)\]/.exec(source);
    return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : null;
  };
  const hooksSource = fs.readFileSync(path.resolve(__dirname, '..', 'lib', 'hooks.cjs'), 'utf8');
  const inHooks = extract(hooksSource);
  assert.ok(inHooks && inHooks.length >= 7, 'the list was found in hooks.cjs: the check is not vacuous');
  const r = makeFakeRepo();
  t.after(() => fs.rmSync(r.fakeRepo, { recursive: true, force: true }));
  const { CHILD_PROCESS_NAMES } = require(r.preload);
  assert.deepEqual([...CHILD_PROCESS_NAMES].sort(), [...inHooks].sort());
  // it can fail: a name added to, or removed from, the list of hooks.cjs is detected
  const added = extract(hooksSource.replace("'fork']", "'fork', 'brandNewApi']"));
  const removed = extract(hooksSource.replace("'spawn', ", ''));
  assert.ok(added && removed, 'the altered sources still parse');
  assert.notDeepEqual([...CHILD_PROCESS_NAMES].sort(), [...added].sort());
  assert.notDeepEqual([...CHILD_PROCESS_NAMES].sort(), [...removed].sort());
});

test('P48 test child processes never inherit NODE_OPTIONS, NODE_V8_COVERAGE or any NEST_WATCH_DIAG_* of the operator (childEnv), what a test passes explicitly is kept, and the environment of this process is untouched', () => {
  const base = { NODE_OPTIONS: '--require /nowhere/real-preload.cjs', node_options: 'lower', NODE_V8_COVERAGE: '/somewhere/coverage', NEST_WATCH_DIAG_DIR: '/operator/logs', nest_watch_diag_max_bytes: '1', NEST_WATCH_DIAG_FORCE: '1', KEEP: '1' };
  const env = childEnv({ EXTRA: '2', NEST_WATCH_DIAG_FORCE: '', NEST_WATCH_DIAG_DIR: '/fake/logs' }, base);
  assert.deepEqual(Object.keys(env).sort(), ['EXTRA', 'KEEP', 'NEST_WATCH_DIAG_DIR', 'NEST_WATCH_DIAG_FORCE']);
  assert.equal(env.NEST_WATCH_DIAG_DIR, '/fake/logs', 'the value the test passes wins and the operator value is gone');
  assert.equal(env.NEST_WATCH_DIAG_FORCE, '');
  assert.equal(Object.keys(childEnv({}, base)).sort().join(), 'KEEP');
  const before = { options: process.env.NODE_OPTIONS, coverage: process.env.NODE_V8_COVERAGE };
  const polluted = { ...process.env, NODE_OPTIONS: '--no-warnings', NODE_V8_COVERAGE: path.join(path.sep, 'nonexistent-coverage-dir'), NEST_WATCH_DIAG_DIR: path.join(path.sep, 'operator-logs') };
  const r = spawnSync(process.execPath, ['-e', 'process.stdout.write(JSON.stringify([process.env.NODE_OPTIONS, process.env.NODE_V8_COVERAGE, process.env.NEST_WATCH_DIAG_DIR]))'], { env: childEnv({}, polluted), encoding: 'utf8', timeout: 30_000 });
  assert.equal(r.stdout, '[null,null,null]', 'the child received none of them even though the base had them');
  assert.deepEqual({ options: process.env.NODE_OPTIONS, coverage: process.env.NODE_V8_COVERAGE }, before, 'this process keeps its own environment');
});

test('P17 end to end: a log directory given through a junction inside scratchpad is written at its CANONICAL location (skipped when a junction cannot be created)', (t) => {
  const r = makeFakeRepo();
  t.after(() => fs.rmSync(r.fakeRepo, { recursive: true, force: true }));
  const real = path.join(r.fakeRepo, 'scratchpad', 'real-logs');
  const alias = path.join(r.fakeRepo, 'scratchpad', 'alias-logs');
  fs.mkdirSync(real, { recursive: true });
  try {
    fs.symlinkSync(real, alias, 'junction');
  } catch (error) {
    t.skip(`cannot create a junction here (${error && error.code}); this case is NOT covered in this environment`);
    return;
  }
  const result = spawnSync(process.execPath, ['--require', r.preload, '-e', 'process.exitCode = 0'], { env: childEnv({ NEST_WATCH_DIAG_FORCE: '1', NEST_WATCH_DIAG_DIR: alias }), encoding: 'utf8', timeout: 30_000 });
  assert.equal(result.status, 0, result.stderr);
  const files = fs.readdirSync(real);
  assert.ok(files.length >= 1, 'the log files are in the canonical directory');
  const ev = readEvents(files.map((f) => path.join(real, f)));
  assert.equal(ev[0].logDirCanonical.toLowerCase(), real.toLowerCase(), 'the canonical destination, not the alias');
});

test('P18 end to end: validateDir is wired and runs again on every rotation (tiny NEST_WATCH_DIAG_MAX_BYTES, child process, fake repository)', (t) => {
  const script = (r) => `
    const a = require(${JSON.stringify(r.preload)}).active;
    const before = a.guard.counters.full;
    for (let i = 0; i < 12; i++) a.logger.log('ROTATE', { i, pad: 'x'.repeat(60) });
    process.stdout.write(JSON.stringify({ files: a.logger.files().length, full: a.guard.counters.full - before, disabled: a.stats().disabled }));`;
  const { result } = runForced(t, script, { NEST_WATCH_DIAG_MAX_BYTES: '300' });
  assert.equal(result.status, 0, result.stderr);
  const out = JSON.parse(result.stdout);
  assert.ok(out.files >= 3, `rotated into ${out.files} files`);
  assert.ok(out.full >= out.files - 1, `a full validation per rotated file (got ${out.full} for ${out.files} files)`);
  assert.equal(out.disabled, null);
});

// ---- exit listener: the state reported by the rollback comes from the REAL listener list, and most of them show the intermediate state (the count while the registration was in flight): P62 and P63 do, P64 (the registration changes nothing, so initial and intermediate state are the same), P66 and P67 only check the end state and the message ----
const REGISTER_THEN_THROW = "const realOn = process.on; let during = null; process.on = function (event, fn) { realOn.call(process, event, fn); if (event === 'exit') { during = process.listenerCount('exit'); BEFORE_THROW throw Object.assign(new Error('x'), { code: 'EREG' }); } return process; };";
const registerThenThrow = (beforeThrow = '') => REGISTER_THEN_THROW.replace('BEFORE_THROW', beforeThrow);

test('P61 a successful activation really installs ONE exit listener (the intermediate state changed), and verification does not disturb it', (t) => {
  const { result, report } = runRaw(t, "const a = preload.activate({ logDir }); report({ returned: a === null ? null : 'active', now: process.listenerCount('exit'), base: before.exit });");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(report.returned, 'active');
  assert.equal(report.now, report.base + 1, 'exactly one listener was added');
  assert.equal(result.stderr, '');
});

test('P62 the registration TOOK EFFECT and then threw: the listener is in the list (count + 1 while in flight), the rollback finds our handler there, removes it, checks it is gone, and lists it as removed', (t) => {
  const { result, report } = runRaw(t, `${registerThenThrow()} const a = preload.activate({ logDir }); report({ returned: a, during, base: before.exit });`);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(report.returned, null);
  assert.equal(report.during, report.base + 1, 'it WAS installed: the intermediate state differs from the initial one');
  assert.equal(report.exitListenersRestored, true, 'and it is gone afterwards');
  assert.deepEqual([report.watchRestored, report.loadRestored, report.cpDiffers.length], [true, true, 0]);
  assert.match(result.stderr, /could not start \(EREG\); every hook this activation had installed was removed and the watcher runs without diagnostics \(removed: the exit listener, Module\._load, fs\.watch, child_process\.spawn, .*child_process\.fork\)/, 'the exit listener is named among the hooks removed');
});

test('P63 the registration threw BEFORE doing anything: the listener never existed, so it is not claimed as restored (nor listed anywhere) and the rest is taken back', (t) => {
  const { result, report } = runRaw(t, "const realOn = process.on; let during = null; process.on = function (event, fn) { if (event === 'exit') { during = process.listenerCount('exit'); throw Object.assign(new Error('x'), { code: 'EREG' }); } return realOn.call(process, event, fn); }; const a = preload.activate({ logDir }); report({ returned: a, during, base: before.exit });");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(report.returned, null);
  assert.equal(report.during, report.base, 'nothing was ever installed: the intermediate state equals the initial one');
  assert.deepEqual([report.exitListenersRestored, report.watchRestored, report.loadRestored, report.cpDiffers.length], [true, true, true, 0]);
  assert.doesNotMatch(result.stderr, /exit listener/, 'a listener that never existed is not named');
});

test('P64 a registration that does NOT throw but changes nothing (a silent no-op) is not a success: the activation fails, the other hooks are taken back and no listener is claimed', (t) => {
  const { result, report } = runRaw(t, "process.on = function silentNoOp() { return process; }; const a = preload.activate({ logDir }); report({ returned: a, now: process.listenerCount('exit'), base: before.exit });");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(report.returned, null, 'activate did not pretend to be active');
  assert.equal(report.now, report.base, 'no listener exists');
  assert.deepEqual([report.watchRestored, report.loadRestored, report.cpDiffers.length], [true, true, 0]);
  assert.match(result.stderr, /could not start \(Error\); every hook this activation had installed was removed/);
  assert.doesNotMatch(result.stderr, /exit listener/);
});

test('P65 listeners of OTHER modules are never removed: one registered before the activation and one registered during it both survive the rollback, and only ours is removed', (t) => {
  const during = "const foreignDuring = function foreignDuring() {}; realOn.call(process, 'exit', foreignDuring); globalThis.__fd = foreignDuring;";
  const body = `const foreignBefore = function foreignBefore() {}; process.on('exit', foreignBefore); ${registerThenThrow(during)} const a = preload.activate({ logDir }); const l = process.listeners('exit'); report({ returned: a, kept: l.includes(foreignBefore) && l.includes(globalThis.__fd), now: l.length, base: before.exit });`;
  const { result, report } = runRaw(t, body);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(report.returned, null);
  assert.equal(report.kept, true, 'both foreign listeners are still registered');
  assert.equal(report.now, report.base + 2, 'the two foreign ones remain; ours is gone');
});

test('P66 the list of listeners cannot be read during the rollback: the state is UNKNOWN, the listener is left alone and the message says so (never "restored")', (t) => {
  const { result, report } = runRaw(t, `${registerThenThrow("process.listeners = () => { throw new Error('unreadable'); };")} const a = preload.activate({ logDir }); report({ returned: a, during, base: before.exit, now: process.listenerCount('exit') });`);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(report.returned, null);
  assert.equal(report.now, report.base + 1, 'it stays registered: it was left alone');
  assert.match(result.stderr, /left alone because an installer failed half way and who owns the change cannot be established: the exit listener; the process stays partly instrumented/);
  assert.doesNotMatch(result.stderr, /every hook this activation had installed was removed/);
});

test('P67 removing our listener FAILS (a removeListener that does nothing, or one that throws): reported as a failed restoration, never as restored, and every other step still ran', (t) => {
  const noop = runRaw(t, `${registerThenThrow('process.removeListener = () => process;')} const a = preload.activate({ logDir }); report({ returned: a, now: process.listenerCount('exit'), base: before.exit });`);
  assert.equal(noop.result.status, 0, noop.result.stderr);
  assert.equal(noop.report.now, noop.report.base + 1, 'it is still registered');
  assert.deepEqual([noop.report.watchRestored, noop.report.loadRestored, noop.report.cpDiffers.length], [true, true, 0], 'the other steps ran');
  assert.match(noop.result.stderr, /restoration FAILED: the exit listener \(Error\); the process stays partly instrumented/);
  assert.doesNotMatch(noop.result.stderr, /every hook this activation had installed was removed/);

  const throwing = runRaw(t, `${registerThenThrow("process.removeListener = () => { throw Object.assign(new Error('y'), { code: 'EREMOVE' }); };")} const a = preload.activate({ logDir }); report({ returned: a });`);
  assert.equal(throwing.result.status, 0, throwing.result.stderr);
  assert.match(throwing.result.stderr, /restoration FAILED: the exit listener \(EREMOVE\); the process stays partly instrumented/);
  assert.deepEqual([throwing.report.watchRestored, throwing.report.loadRestored, throwing.report.cpDiffers.length], [true, true, 0]);
});

test('P68 our listener was taken away by another actor before the rollback: nothing is removed twice, nothing foreign is touched, and it is not claimed as restored', (t) => {
  const takeAway = "for (const f of process.listeners('exit').filter((x) => !before.listeners.includes(x))) process.removeListener('exit', f);";
  const { result, report } = runRaw(t, `before.listeners = process.listeners('exit'); ${registerThenThrow(takeAway)} const a = preload.activate({ logDir }); report({ returned: a, during, base: before.exit });`);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(report.during, report.base + 1, 'it was installed (count read before the other actor acted)');
  assert.equal(report.exitListenersRestored, true);
  assert.doesNotMatch(result.stderr, /exit listener/, 'the activation does not claim a removal it did not perform');
});

// ---- B6: the exit listener is registered and verified BEFORE WATCHER_STARTED; Module._load classification ----
/** events (names) of every log file of the fake repo, read by the PARENT after the child ended */
function eventsOf(dir) {
  if (!fs.existsSync(dir)) return null;
  return fs.readdirSync(dir).flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));
}
/** child-side: the same reader, to observe the log from inside the process at a given moment */
const CHILD_READ_LOG = "const readLog = () => (fs.existsSync(logDir) ? fs.readdirSync(logDir).flatMap((f) => fs.readFileSync(require('node:path').join(logDir, f), 'utf8').split('\\n').filter(Boolean).map((l) => JSON.parse(l).event)) : []);";

test('P69 ORDER: the exit listener is registered before WATCHER_STARTED is written. Observed from inside the process at the moment of the registration (no log yet) and afterwards (WATCHER_STARTED present, one listener more)', (t) => {
  const body = `${CHILD_READ_LOG} const realOn = process.on; let atRegistration = null; let countAtRegistration = null; process.on = function (event, fn) { if (event === 'exit') { atRegistration = readLog(); countAtRegistration = process.listenerCount('exit'); } return realOn.call(process, event, fn); }; const a = preload.activate({ logDir }); report({ returned: a === null ? null : 'active', atRegistration, countAtRegistration, base: before.exit, after: readLog(), now: process.listenerCount('exit') });`;
  const { result, report } = runRaw(t, body);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(report.returned, 'active');
  assert.deepEqual(report.atRegistration, [], 'when the listener was being registered nothing had been written: WATCHER_STARTED comes AFTER it');
  assert.equal(report.countAtRegistration, report.base, 'and the listener was not there yet');
  assert.deepEqual(report.after, ['WATCHER_STARTED']);
  assert.equal(report.now, report.base + 1);
  assert.equal(result.stderr, '');
});

test('P70 NO ORPHAN WATCHER_STARTED: a registration that threw before acting, one that acted and then threw, and a silent no-op all end with the hooks taken back, no WATCHER_STARTED and no log directory (read by the parent after the child ended)', (t) => {
  const variants = {
    'threw before acting': "const realOn = process.on; process.on = function (event, fn) { if (event === 'exit') throw Object.assign(new Error('x'), { code: 'EREG' }); return realOn.call(process, event, fn); };",
    'acted and then threw': registerThenThrow(),
    'silent no-op': 'process.on = function silentNoOp() { return process; };',
  };
  for (const [label, setup] of Object.entries(variants)) {
    const { r, result, report } = runRaw(t, `${setup} const a = preload.activate({ logDir }); report({ returned: a });`);
    assert.equal(result.status, 0, `${label}: ${result.stderr}`);
    assert.equal(report.returned, null, label);
    assert.deepEqual([report.watchRestored, report.loadRestored, report.exitListenersRestored, report.cpDiffers], [true, true, true, []], label);
    assert.equal(eventsOf(r.logDir), null, `${label}: no log directory, so no WATCHER_STARTED that nothing could close`);
  }
});

test('P71 a failure AFTER the listener was registered (here while the fields of WATCHER_STARTED are built) also leaves no WATCHER_STARTED and removes the listener again', (t) => {
  const { r, result, report } = runRaw(t, "let during = null; process.cwd = () => { during = process.listenerCount('exit'); throw new Error('x'); }; const a = preload.activate({ logDir }); report({ returned: a, during, base: before.exit });");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(report.during, report.base + 1, 'the listener was installed at that moment');
  assert.equal(report.exitListenersRestored, true, 'and it is gone');
  assert.equal(eventsOf(r.logDir), null, 'nothing was written');
});

test('P72 a SUCCESSFUL activation still writes WATCHER_STARTED and, at exit, WATCHER_STOPPED, in that order, with the exit code of the process untouched (read by the parent)', (t) => {
  const { r, result, report } = runRaw(t, "const a = preload.activate({ logDir }); report({ returned: a === null ? null : 'active' }); process.exitCode = 7;");
  assert.equal(result.status, 7, 'the exit code is the one the process set');
  assert.equal(report.returned, 'active');
  const events = eventsOf(r.logDir);
  assert.deepEqual(events.map((e) => e.event), ['WATCHER_STARTED', 'WATCHER_STOPPED']);
  assert.ok(events[0].seq < events[1].seq);
  assert.equal(events[1].exitCode, 7);
});

test('P73 Module._load classification, five cases (the four states plus the unchanged one), each with its intermediate state observed: (a) ours still installed -> restored; (b) already back to the original by someone else -> NOT replaced, not listed; (c) a foreign wrapper -> left alone as replaced; (d) its state cannot be read -> unknown, left alone; and (e) a restoration that fails -> FAILED', (t) => {
  // (a) ours installed, removed (the exit listener is installed too)
  const a = runRaw(t, "let seen = null; process.cwd = () => { seen = Module._load !== before.load; throw new Error('x'); }; const a = preload.activate({ logDir }); report({ returned: a, seen });");
  assert.equal(a.report.seen, true, '(a) our wrapper WAS installed when the failure happened');
  assert.equal(a.report.loadRestored, true);
  assert.match(a.result.stderr, /\(removed: the exit listener, Module\._load, fs\.watch,/);

  // (b) someone else already put the original back
  const b = runRaw(t, "process.cwd = () => { Module._load = before.load; throw new Error('x'); }; const a = preload.activate({ logDir }); report({ returned: a });");
  assert.equal(b.result.status, 0, b.result.stderr);
  assert.equal(b.report.loadRestored, true);
  assert.doesNotMatch(b.result.stderr, /Module\._load/, '(b) not replaced, not restored by us: not mentioned');
  assert.match(b.result.stderr, /every hook this activation had installed was removed/);
  assert.doesNotMatch(b.result.stderr, /partly instrumented/);

  // (c) a foreign wrapper stays
  const c = runRaw(t, "const foreign = function foreignLoad(...x) { return before.load.apply(this, x); }; process.cwd = () => { Module._load = foreign; throw new Error('x'); }; const a = preload.activate({ logDir }); report({ returned: a, kept: Module._load === foreign });");
  assert.equal(c.report.kept, true, '(c) the foreign wrapper was not removed or overwritten');
  assert.match(c.result.stderr, /left alone because they are no longer the ones this activation installed \(something else replaced them\): Module\._load/);

  // (d) the state cannot be read
  const d = runRaw(t, "process.cwd = () => { let cur = Module._load; let armed = true; Object.defineProperty(Module, '_load', { configurable: true, get() { if (armed) throw new Error('unreadable'); return cur; }, set(v) { cur = v; } }); globalThis.__disarm = () => { armed = false; }; throw new Error('x'); }; const a = preload.activate({ logDir }); globalThis.__disarm(); report({ returned: a });");
  assert.equal(d.result.status, 0, d.result.stderr);
  assert.equal(d.report.loadRestored, false, '(d) it was left alone');
  assert.match(d.result.stderr, /left alone because an installer failed half way and who owns the change cannot be established: Module\._load/);

  // (e) the restoration itself fails
  const e = runRaw(t, "process.cwd = () => { Object.defineProperty(Module, '_load', { value: Module._load, writable: false, configurable: true }); throw new Error('x'); }; const a = preload.activate({ logDir }); report({ returned: a });");
  assert.equal(e.report.loadRestored, false);
  assert.match(e.result.stderr, /restoration FAILED: Module\._load \(TypeError\)/);
});
