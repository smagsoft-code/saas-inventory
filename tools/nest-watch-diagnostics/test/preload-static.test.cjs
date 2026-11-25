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
const NEST_BIN = path.join(REPO_ROOT, 'apps', 'api', 'node_modules', '@nestjs', 'cli', 'bin', 'nest.js');

function runNode(args, env) {
  return spawnSync(process.execPath, args, { env: childEnv({ NEST_WATCH_DIAG_FORCE: '', NEST_WATCH_DIAG_DIR: '', ...env }), encoding: 'utf8', timeout: 30_000 });
}
const jsonl = (dir) => (fs.existsSync(dir) ? readEvents(fs.readdirSync(dir).map((f) => path.join(dir, f))) : []);

test('activation is limited to `nest.js start --watch`', () => {
  assert.equal(isNestStartWatch(['node', NEST_BIN, 'start', '--watch']), true);
  assert.equal(isNestStartWatch(['node', NEST_BIN.replace(/\//g, '\\'), 'start', '-w']), true);
  assert.equal(isNestStartWatch(['node', NEST_BIN, 'build']), false);
  assert.equal(isNestStartWatch(['node', NEST_BIN, 'start']), false);
  assert.equal(isNestStartWatch(['node', path.join(REPO_ROOT, 'apps', 'api', 'dist', 'main.js')]), false);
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

test('12. the instrumentation sources contain no call that ends a process, and never delete or rewrite files', () => {
  const files = ['preload.cjs', 'lib/hooks.cjs', 'lib/log.cjs', 'lib/sanitize.cjs'].map((f) => [f, fs.readFileSync(path.join(__dirname, '..', f), 'utf8')]);
  for (const [name, text] of files) {
    assert.ok(!/process\.kill\s*\(/.test(text), `${name}: process.kill`);
    assert.ok(!/\.kill\s*\(/.test(text), `${name}: .kill()`);
    assert.ok(!/Stop-Process/i.test(text), `${name}: Stop-Process`);
    assert.ok(!/(exec|execSync|spawn|spawnSync|execFile)\s*\(\s*['"`]taskkill/i.test(text), `${name}: launches taskkill`);
    assert.ok(!/\b(unlinkSync|rmSync|rmdirSync|renameSync|truncateSync|writeFileSync)\b/.test(text), `${name}: deletes or rewrites files`);
  }
  // taskkill appears only where the hooks RECOGNISE a request made by someone else
  const hooks = files.find(([n]) => n === 'lib/hooks.cjs')[1];
  const allowed = [/^\s*\/\//, /function taskkillTarget\(line\)/, /\.test\(line\)/, /taskkillTarget\(line\)/];
  for (const line of hooks.split('\n').filter((l) => /taskkill/i.test(l))) assert.ok(allowed.some((re) => re.test(line)), `unexpected taskkill reference: ${line.trim()}`);
});
