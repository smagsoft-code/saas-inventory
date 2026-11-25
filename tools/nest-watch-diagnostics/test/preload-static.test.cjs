'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { logDirProblem, isInside } = require('../lib/log.cjs');
const { makeTmp, readEvents, makeFakeRepo, childEnv } = require('./helpers.cjs');

// The REAL preload is never loaded into this process: the pure function is taken from a COPY inside a throw-away repository (it activates only on FORCE / `nest start --watch`, and even then
// its repository root would be the fake one). REPO_ROOT below is only a string used to build expectations.
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
delete process.env.NEST_WATCH_DIAG_FORCE; // never let a shell variable activate the copied preload inside this process
const { isNestStartWatch } = require(makeFakeRepo().preload);
const PRELOAD = path.resolve(__dirname, '..', 'preload.cjs');

function runNode(args, env) {
  return spawnSync(process.execPath, args, { env: childEnv({ NEST_WATCH_DIAG_FORCE: '', NEST_WATCH_DIAG_DIR: '', ...env }), encoding: 'utf8', timeout: 30_000 });
}
const jsonl = (dir) => (fs.existsSync(dir) ? readEvents(fs.readdirSync(dir).map((f) => path.join(dir, f))) : []);

test('activation is limited to `nest.js start --watch`', () => {
  // Fixed literals, on purpose: no path.join / replace, so every platform exercises the same three separator forms (on Windows path.join would only ever give backslashes).
  const NEST_BINS = {
    posix: '/repo/apps/api/node_modules/@nestjs/cli/bin/nest.js',
    'windows, forward slashes': 'C:/repo/apps/api/node_modules/@nestjs/cli/bin/nest.js',
    'windows, backslashes': 'C:\\repo\\apps\\api\\node_modules\\@nestjs\\cli\\bin\\nest.js',
  };
  for (const [form, bin] of Object.entries(NEST_BINS)) {
    assert.equal(isNestStartWatch(['node', bin, 'start', '--watch']), true, `${form}: start --watch`);
    assert.equal(isNestStartWatch(['node', bin, 'start', '-w']), true, `${form}: start -w`);
    assert.equal(isNestStartWatch(['node', bin, 'build']), false, `${form}: build`);
    assert.equal(isNestStartWatch(['node', bin, 'start']), false, `${form}: start without --watch`);
    assert.equal(isNestStartWatch(['node', bin, '--watch']), false, `${form}: --watch without start`);
  }
  assert.equal(isNestStartWatch(['node', '/repo/apps/api/dist/main.js']), false);
  assert.equal(isNestStartWatch(['node', 'C:\\repo\\apps\\api\\dist\\main.js', 'start', '--watch']), false, 'not the Nest CLI');
  assert.equal(isNestStartWatch(['node']), false);
});

test('in any other process the preload does nothing: no directory is created, output and exit code are untouched', () => {
  const dir = path.join(makeTmp(), 'would-be-logs');
  const r = runNode(['--require', PRELOAD, '-e', "console.log('hello'); process.exitCode = 3"], { NEST_WATCH_DIAG_DIR: dir });
  assert.equal(r.stdout.trim(), 'hello');
  assert.equal(r.status, 3);
  assert.equal(r.stderr, '');
  assert.equal(fs.existsSync(dir), false);
});

test('forced activation in a throw-away process: WATCHER_STARTED / WATCHER_STOPPED, no environment values, no process is ended', () => {
  // the allowlist only accepts <repo>/scratchpad, so the preload runs from a COPY inside a fake repository whose scratchpad is under the temporary directory
  const { preload, logDir: dir } = makeFakeRepo();
  const sentinel = ['value', 'that', 'must', 'not', 'appear'].join('-');
  const r = runNode(['--require', preload, '-e', 'process.exitCode = 0'], { NEST_WATCH_DIAG_FORCE: '1', NEST_WATCH_DIAG_DIR: dir, SOME_UNRELATED_VARIABLE: sentinel });
  assert.equal(r.status, 0, r.stderr);
  const events = jsonl(dir);
  assert.deepEqual(events.map((e) => e.event), ['WATCHER_STARTED', 'WATCHER_STOPPED']);
  assert.equal(events[1].exitCode, 0);
  assert.equal(events[0].after, null);
  assert.equal(events[1].after, events[0].seq);
  assert.ok(!JSON.stringify(events).includes(sentinel));
  // the limits are written into the log itself: each one is checked by the stable identifier it names (a field or an event of the log), not by a count or by its prose.
  // The fourth limitation (the API's grandchild process) names no identifier, so it is deliberately not asserted individually.
  assert.ok(Array.isArray(events[0].limitations), 'WATCHER_STARTED carries a list of limitations');
  for (const identifier of ['triggerPathKnown', 'ON_SUCCESS_CALLED', 'WATCHER_STOPPED']) {
    assert.ok(events[0].limitations.some((l) => typeof l === 'string' && l.includes(identifier)), `a limitation mentions ${identifier}`);
  }
});

test('forced activation with a log directory inside the watched graph is refused: nothing is written, the process is unaffected', () => {
  // The preload derives its repository root from its own location (`resolve(__dirname, '..', '..')`). To exercise the guard without ever pointing
  // at the real `apps/api/src` (which `nest start --watch` watches: if the guard regressed, a directory created there would restart the dev API),
  // run a COPY of the preload inside a throwaway fake repository: its REPO_ROOT is the temporary directory, so `<fake>/apps/api/src/...` is inside
  // that fake `apps/api` and the guard must refuse it. Whatever happened, nothing could be written outside the temporary directory.
  // realpath: Node resolves a required file to its real path (on Windows this expands 8.3 short names such as LONGNA~1), and the guard compares paths textually
  const fakeRepo = fs.realpathSync.native(makeTmp());
  const fakeToolDir = path.join(fakeRepo, 'tools', 'nest-watch-diagnostics');
  const realToolDir = path.resolve(__dirname, '..');
  fs.mkdirSync(path.join(fakeToolDir, 'lib'), { recursive: true });
  fs.copyFileSync(path.join(realToolDir, 'preload.cjs'), path.join(fakeToolDir, 'preload.cjs'));
  for (const file of fs.readdirSync(path.join(realToolDir, 'lib'))) fs.copyFileSync(path.join(realToolDir, 'lib', file), path.join(fakeToolDir, 'lib', file));
  const fakePreload = path.join(fakeToolDir, 'preload.cjs');
  // Geometry only: the copied preload is deliberately NOT require()d here (loading it would evaluate its activation condition inside the test process).
  // The root it will derive in the child, `resolve(__dirname, '..', '..')` (preload.cjs:9), is the fake repository when the layout is tools/nest-watch-diagnostics.
  const expectedFakeRoot = path.resolve(fakeToolDir, '..', '..');
  assert.equal(expectedFakeRoot.toLowerCase(), path.resolve(fakeRepo).toLowerCase(), 'the copied preload sits two levels below the fake repository root');
  const bad = path.join(fakeRepo, 'apps', 'api', 'src', 'zz-diagnostics-must-not-exist');
  assert.ok(isInside(bad, path.join(fakeRepo, 'apps', 'api')) && !isInside(bad, path.join(REPO_ROOT, 'apps', 'api')), 'the forbidden destination is inside the fake apps/api and outside the real one');
  const r = runNode(['--require', fakePreload, '-e', "console.log('still runs')"], { NEST_WATCH_DIAG_FORCE: '1', NEST_WATCH_DIAG_DIR: bad });
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), 'still runs');
  assert.match(r.stderr, /disabled: the log directory is inside apps\/api/);
  assert.equal(fs.existsSync(bad), false, 'the refused directory was never created');
});

test('forced activation with a log directory outside <repo>/scratchpad (but inside the fake repository, not in the watched graph) is refused too: the allowlist, not the denylist', () => {
  const { fakeRepo, preload } = makeFakeRepo();
  const outside = path.join(fakeRepo, 'somewhere-else', 'logs');
  const r = runNode(['--require', preload, '-e', "console.log('still runs')"], { NEST_WATCH_DIAG_FORCE: '1', NEST_WATCH_DIAG_DIR: outside });
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), 'still runs');
  assert.match(r.stderr, /disabled: the log directory is outside the allowed log root/);
  assert.equal(fs.existsSync(outside), false, 'the refused directory was never created');
});

test('the preload returns an observed TypeScript when it is required by absolute path, as Nest does', () => {
  const { preload, logDir: dir } = makeFakeRepo();
  const tsPath = require.resolve('typescript', { paths: [path.join(REPO_ROOT, 'apps', 'api')] });
  const script = `const ts = require(${JSON.stringify(tsPath)}); process.stdout.write(ts.createWatchCompilerHost.name + '|' + typeof ts.createWatchProgram + '|' + typeof ts.sys.watchFile)`;
  const r = runNode(['--require', preload, '-e', script], { NEST_WATCH_DIAG_FORCE: '1', NEST_WATCH_DIAG_DIR: dir });
  assert.equal(r.stdout, 'createWatchCompilerHostObserved|function|function', r.stderr);
});

test('11. the default log directory is outside everything Nest/TypeScript watch or write (checked against the real configuration files)', () => {
  const defaultDir = path.join(REPO_ROOT, 'scratchpad', 'diagnostics', 'nest-watch');
  // the allowlist verdict is computed in a fake repository: no path of the real <repo>/scratchpad is looked up
  const fake = makeFakeRepo();
  assert.equal(logDirProblem(path.join(fake.fakeRepo, 'scratchpad', 'diagnostics', 'nest-watch'), fake.fakeRepo), null);
  const apiDir = path.join(REPO_ROOT, 'apps', 'api');
  const tsconfig = JSON.parse(fs.readFileSync(path.join(apiDir, 'tsconfig.json'), 'utf8'));
  const nestCli = JSON.parse(fs.readFileSync(path.join(apiDir, 'nest-cli.json'), 'utf8'));
  const graphRoots = [...tsconfig.include.map((i) => path.resolve(apiDir, i)), path.resolve(apiDir, tsconfig.compilerOptions.outDir), path.resolve(apiDir, nestCli.sourceRoot)];
  for (const root of graphRoots) assert.equal(isInside(defaultDir, root), false, `inside ${root}`);
  assert.equal(isInside(defaultDir, apiDir), false);
  assert.match(fs.readFileSync(path.join(REPO_ROOT, '.gitignore'), 'utf8'), /^scratchpad\/$/m, 'the log directory is git-ignored');
});

// A HEURISTIC hygiene check on the instrumentation sources (not a security control): it looks for the NAMES of calls that end a process or delete / truncate / rewrite files, line by line.
// Known limits: it does not see aliases (`const { kill } = process`, `process['kill']`), commands built at run time, or a call split over several lines. Only whole-line comments (`//…`, ` * …`) are skipped;
// there is deliberately no general comment stripper, so a mistaken one cannot hide a real match. `appendFile*` is NOT forbidden: the log is written by appending.
const COMMENT_LINE = /^\s*(\/\/|\*)/;
const FORBIDDEN = [
  ['process.kill', /process\.kill\s*\(/],
  ['.kill()', /\.kill\s*\(/],
  ['Stop-Process', /Stop-Process/i],
  ['launches taskkill', /\b(exec|execSync|execFile|execFileSync|spawn|spawnSync|fork)\s*\([^)\n]*taskkill/i],
  ['file delete/rewrite call', /\.(unlink|rm|rmdir|rename|truncate|ftruncate|writeFile)(Sync)?\s*\(/],
  ['file delete/rewrite name', /\b(unlinkSync|rmSync|rmdirSync|renameSync|truncateSync|ftruncateSync|writeFileSync)\b/],
  ['createWriteStream', /createWriteStream/],
  ['fs.promises', /fs\.promises|fs\/promises/],
  ['O_TRUNC', /O_TRUNC/],
  ['openSync for writing', /openSync\s*\([^)\n]*['"]w\+?['"]/],
];
/** names of the forbidden families found in `text` (empty = clean) */
function scan(text) {
  const found = new Set();
  for (const line of text.split('\n')) {
    if (COMMENT_LINE.test(line)) continue;
    for (const [name, re] of FORBIDDEN) if (re.test(line)) found.add(name);
  }
  return [...found];
}
// The only lines of lib/hooks.cjs that may mention taskkill: the hooks RECOGNISE a request made by someone else, they never make one. Each form is anchored to the whole line.
const TASKKILL_ALLOWED = [
  COMMENT_LINE,
  /^\s*function taskkillTarget\(line\) \{\s*$/,
  /^\s*if \(!\/.*taskkill.*\/i\.test\(line\)\) return null;\s*$/,
  /^\s*const kill = taskkillTarget\(line\);\s*$/,
];
const unexpectedTaskkillLines = (text) => text.split('\n').filter((l) => /taskkill/i.test(l) && !TASKKILL_ALLOWED.some((re) => re.test(l))).map((l) => l.trim());

test('12. the instrumentation sources contain no call that ends a process, and never delete or rewrite files', () => {
  const files = ['preload.cjs', 'lib/hooks.cjs', 'lib/log.cjs', 'lib/sanitize.cjs'].map((f) => [f, fs.readFileSync(path.join(__dirname, '..', f), 'utf8')]);
  for (const [name, text] of files) assert.deepEqual(scan(text), [], `${name}: forbidden call`);
  // taskkill appears only where the hooks RECOGNISE a request made by someone else
  const hooks = files.find(([n]) => n === 'lib/hooks.cjs')[1];
  assert.deepEqual(unexpectedTaskkillLines(hooks), [], 'unexpected taskkill reference');
  assert.ok(hooks.split('\n').some((l) => /taskkill/i.test(l) && !COMMENT_LINE.test(l)), 'the allowlist is exercised: hooks.cjs does contain non-comment taskkill lines');
});

test('12b. the detector itself: it flags every forbidden family in synthetic code and skips only whole-line comments', () => {
  const positives = [
    ['process.kill(pid);', 'process.kill'],
    ['child.kill(1);', '.kill()'],
    ['Stop-Process -Id 1', 'Stop-Process'],
    ["execFileSync('taskkill', ['/PID', '1']);", 'launches taskkill'],
    ["cp.spawn('cmd', ['/c', 'taskkill']);", 'launches taskkill'],
    ['exec(`taskkill /PID ${pid}`);', 'launches taskkill'],
    ["fork('taskkill');", 'launches taskkill'],
    ['fs.unlink(p, cb);', 'file delete/rewrite call'],
    ['fs.rm(p, { force: true });', 'file delete/rewrite call'],
    ['fs.rmdir(p);', 'file delete/rewrite call'],
    ['fs.rename(a, b, cb);', 'file delete/rewrite call'],
    ['fs.truncate(p, 0);', 'file delete/rewrite call'],
    ['fs.ftruncate(fd, 0);', 'file delete/rewrite call'],
    ['fs.writeFile(p, data, cb);', 'file delete/rewrite call'],
    ['fs.writeFileSync(p, data);', 'file delete/rewrite call'],
    ['unlinkSync(p);', 'file delete/rewrite name'],
    ['const { rmSync } = require("node:fs");', 'file delete/rewrite name'],
    ['fs.createWriteStream(p);', 'createWriteStream'],
    ['await fs.promises.writeFile(p, d);', 'fs.promises'],
    ["require('node:fs/promises');", 'fs.promises'],
    ['const flags = fs.constants.O_WRONLY | fs.constants.O_TRUNC;', 'O_TRUNC'],
    ["fs.openSync(f, 'w');", 'openSync for writing'],
    ["fs.openSync(f, 'w+');", 'openSync for writing'],
  ];
  for (const [source, family] of positives) assert.ok(scan(source).includes(family), `${family} is flagged in: ${source}`);
  // negative controls: what the instrumentation legitimately does is not flagged
  for (const source of ["fs.appendFileSync(f, d);", "fs.appendFile(f, d, cb);", "fs.openSync(f, 'a');", 'fs.openSync(file, flags, 0o600);', 'fs.mkdirSync(dir);', 'const kill = taskkillTarget(line);']) {
    assert.deepEqual(scan(source), [], `not flagged: ${source}`);
  }
  // whole-line comments are skipped; a trailing comment does not hide the code before it
  assert.deepEqual(scan('  // child.kill(1)'), []);
  assert.deepEqual(scan(' * fs.unlink(p)'), []);
  assert.deepEqual(scan('child.kill(1); // not a whole-line comment'), ['.kill()']);
  // the taskkill allowlist is anchored: the old permissive `.test(line)` form no longer lets a launching line through
  assert.deepEqual(unexpectedTaskkillLines("execFileSync('taskkill'); x.test(line);"), ["execFileSync('taskkill'); x.test(line);"]);
  assert.deepEqual(unexpectedTaskkillLines('child.kill(1); // taskkillTarget(line)'), ['child.kill(1); // taskkillTarget(line)']);
  for (const allowed of ['  function taskkillTarget(line) {', '    if (!/(^|[\\\\/\\s"\'])taskkill(\\.exe)?(["\'\\s]|$)/i.test(line)) return null;', '          const kill = taskkillTarget(line);', '// taskkill is only recognised']) {
    assert.deepEqual(unexpectedTaskkillLines(allowed), [], `allowed: ${allowed}`);
  }
});
