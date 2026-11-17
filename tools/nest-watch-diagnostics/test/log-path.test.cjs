'use strict';
// F-10: the log directory is accepted only when its CANONICAL destination is inside the CANONICAL <repo>/scratchpad. Real temporary directories, real symlinks / junctions where the
// environment allows them (otherwise the case is skipped LOUDLY, never silently passed), and an injected file system for the failures that cannot be provoked portably.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { logDirProblem, canonicalPath, createLogger } = require('../lib/log.cjs');
const { makeTmp, childEnv } = require('./helpers.cjs');

const LOG_MODULE = path.resolve(__dirname, '..', 'lib', 'log.cjs');

function makeRepo() {
  const repo = path.join(fs.realpathSync.native(makeTmp('nwd-path-')), 'repo');
  fs.mkdirSync(path.join(repo, 'apps', 'api', 'src'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'apps', 'web'), { recursive: true });
  return repo;
}

/** A junction on Windows, a directory symlink elsewhere; null when this environment cannot create one (the caller skips). */
function link(target, at, t) {
  try {
    fs.symlinkSync(target, at, 'junction');
    return true;
  } catch (error) {
    t.skip(`cannot create a junction / symlink here (${error && error.code}); this case is NOT covered in this environment`);
    return false;
  }
}

test('F-10.1 a destination inside <repo>/scratchpad is accepted, with the directory missing, with several missing ancestors, and with the scratchpad itself missing', () => {
  const repo = makeRepo();
  assert.equal(logDirProblem(path.join(repo, 'scratchpad', 'diagnostics', 'nest-watch'), repo), null, 'scratchpad does not exist yet');
  fs.mkdirSync(path.join(repo, 'scratchpad'));
  assert.equal(logDirProblem(path.join(repo, 'scratchpad', 'a', 'b', 'c', 'd'), repo), null, 'several ancestors missing');
  fs.mkdirSync(path.join(repo, 'scratchpad', 'diagnostics', 'nest-watch'), { recursive: true });
  assert.equal(logDirProblem(path.join(repo, 'scratchpad', 'diagnostics', 'nest-watch'), repo), null, 'the directory already exists');
  assert.equal(logDirProblem(path.join(repo, 'scratchpad'), repo), null, 'the root itself');
});

test('F-10.2 a destination outside <repo>/scratchpad is refused, in the watched graph or not (the allowlist, not only the denylist)', () => {
  const repo = makeRepo();
  assert.match(logDirProblem(path.join(repo, 'apps', 'api', 'src', 'x'), repo), /inside apps\/api/);
  assert.match(logDirProblem(path.join(repo, 'apps', 'web', 'logs'), repo), /outside the allowed log root/);
  assert.match(logDirProblem(path.join(repo, 'other', 'logs'), repo), /outside the allowed log root/);
  assert.match(logDirProblem(repo, repo), /outside the allowed log root/);
  assert.match(logDirProblem(path.join(path.dirname(repo), 'sibling-of-repo'), repo), /outside the allowed log root/);
  assert.match(logDirProblem(path.join(repo, 'node_modules', '.cache', 'x'), repo), /node_modules/);
});

test('F-10.3 a `..` that leaves scratchpad is refused once resolved, not accepted because the text starts with scratchpad/', () => {
  const repo = makeRepo();
  assert.match(logDirProblem(path.join(repo, 'scratchpad', 'a', '..', '..', 'fuera'), repo), /outside the allowed log root/);
  assert.equal(logDirProblem(path.join(repo, 'scratchpad', 'a', '..', 'b'), repo), null, 'a `..` that stays inside is fine');
});

test('F-10.4 a symlink / junction in an ANCESTOR of a not-yet-created directory that points outside is refused', (t) => {
  const repo = makeRepo();
  const elsewhere = path.join(path.dirname(repo), 'elsewhere');
  fs.mkdirSync(path.join(repo, 'scratchpad'), { recursive: true });
  fs.mkdirSync(elsewhere);
  if (!link(elsewhere, path.join(repo, 'scratchpad', 'link'), t)) return;
  const problem = logDirProblem(path.join(repo, 'scratchpad', 'link', 'new', 'deeper'), repo);
  assert.match(problem, /outside the allowed log root/);
});

test('F-10.5 a junction inside scratchpad that points into the watched graph is refused by the denylist (second check)', (t) => {
  const repo = makeRepo();
  fs.mkdirSync(path.join(repo, 'scratchpad'), { recursive: true });
  if (!link(path.join(repo, 'apps', 'api', 'src'), path.join(repo, 'scratchpad', 'link'), t)) return;
  assert.match(logDirProblem(path.join(repo, 'scratchpad', 'link', 'x'), repo), /inside apps\/api/);
});

test('F-10.6 a link that points to ANOTHER directory inside scratchpad is accepted', (t) => {
  const repo = makeRepo();
  fs.mkdirSync(path.join(repo, 'scratchpad', 'real'), { recursive: true });
  if (!link(path.join(repo, 'scratchpad', 'real'), path.join(repo, 'scratchpad', 'alias'), t)) return;
  assert.equal(logDirProblem(path.join(repo, 'scratchpad', 'alias', 'x'), repo), null);
});

test('F-10.7 scratchpad itself being a link: into the watched graph or the repository it is refused; to a neutral directory elsewhere it is followed (documented behaviour)', (t) => {
  const toApi = makeRepo();
  if (link(path.join(toApi, 'apps', 'api'), path.join(toApi, 'scratchpad'), t)) assert.match(logDirProblem(path.join(toApi, 'scratchpad', 'x'), toApi), /unacceptable: the allowed log root resolves to another directory inside the repository/);
  const toRepo = makeRepo();
  if (link(toRepo, path.join(toRepo, 'scratchpad'), t)) assert.match(logDirProblem(path.join(toRepo, 'scratchpad', 'x'), toRepo), /unacceptable: the allowed log root is the repository/);
  const toWeb = makeRepo();
  if (link(path.join(toWeb, 'apps', 'web'), path.join(toWeb, 'scratchpad'), t)) assert.match(logDirProblem(path.join(toWeb, 'scratchpad', 'x'), toWeb), /unacceptable: the allowed log root resolves to another directory inside the repository/);
  const neutral = makeRepo();
  const disk = path.join(path.dirname(neutral), 'another-disk');
  fs.mkdirSync(disk);
  if (link(disk, path.join(neutral, 'scratchpad'), t)) assert.equal(logDirProblem(path.join(neutral, 'scratchpad', 'x'), neutral), null, 'followed: the destination is the neutral directory the operator pointed scratchpad at');
});

test('F-10.8 protected names under scratchpad are refused (PostgreSQL data directories, .git)', () => {
  const repo = makeRepo();
  for (const name of ['.dev-pgdata', '.verify-pgdata', '.git']) assert.match(logDirProblem(path.join(repo, 'scratchpad', name, 'x'), repo), /inside a \.[a-z-]+ directory/, name);
});

test('F-10.9 Windows 8.3 aliases: the repository named through its short form and the destination through its long form (and the other way round) resolve to the same place', (t) => {
  if (process.platform !== 'win32') return t.skip('Windows only: not covered on this platform');
  const shortBase = os.tmpdir();
  const longBase = fs.realpathSync.native(shortBase);
  if (shortBase.toLowerCase() === longBase.toLowerCase()) return t.skip('this temporary directory has no 8.3 alias here; NOT covered in this environment');
  const repo = makeRepo();
  const viaShort = (p) => path.join(shortBase, path.relative(longBase, p));
  assert.equal(logDirProblem(viaShort(path.join(repo, 'scratchpad', 'x')), repo), null, 'short spelling of a destination inside scratchpad');
  assert.equal(logDirProblem(path.join(repo, 'scratchpad', 'x'), viaShort(repo)), null, 'short spelling of the repository root');
  assert.match(logDirProblem(viaShort(path.join(repo, 'apps', 'api', 'src', 'x')), repo), /inside apps\/api/, 'the short spelling does not hide the watched graph');
  return undefined;
});

test('F-10.10 case: on Windows another capitalisation of an existing scratchpad is the same directory; on Linux it is a different one and is refused', (t) => {
  if (process.platform === 'darwin') return t.skip('macOS file systems are usually case-insensitive: NOT covered on this platform');
  const repo = makeRepo();
  fs.mkdirSync(path.join(repo, 'scratchpad'));
  const upper = path.join(repo, 'SCRATCHPAD', 'x');
  if (process.platform === 'win32') assert.equal(logDirProblem(upper, repo), null);
  else assert.match(logDirProblem(upper, repo), /outside the allowed log root/);
});

test('F-10.11 relative paths are resolved against the working directory of the process (checked in a child process, never by changing this runner\'s cwd)', () => {
  const repo = makeRepo();
  fs.mkdirSync(path.join(repo, 'scratchpad'), { recursive: true });
  const script = `const { logDirProblem } = require(${JSON.stringify(LOG_MODULE)}); process.stdout.write(JSON.stringify([logDirProblem('diag/logs', ${JSON.stringify(repo)}), logDirProblem('logs', ${JSON.stringify(repo)})]));`;
  const inside = spawnSync(process.execPath, ['-e', script], { cwd: path.join(repo, 'scratchpad'), env: childEnv(), encoding: 'utf8' });
  assert.equal(JSON.parse(inside.stdout)[0], null, 'relative to scratchpad: accepted');
  const outside = spawnSync(process.execPath, ['-e', script], { cwd: path.join(repo, 'apps', 'web'), env: childEnv(), encoding: 'utf8' });
  assert.match(JSON.parse(outside.stdout)[0], /outside the allowed log root/, 'relative to apps/web: refused');
});

test('F-10.12 Windows-only segments are refused when they appear in a path that does not exist yet: stream, trailing dot or space, device names, invalid characters', () => {
  const repo = makeRepo();
  for (const bad of ['a:stream', 'trailing.', 'trailing ', 'CON', 'nul.txt', 'a|b', 'a?b']) {
    const problem = logDirProblem(path.join(repo, 'scratchpad', bad, 'x'), repo, { platform: 'win32' });
    // path.resolve on POSIX keeps these as ordinary segments, which is what lets the check be exercised on any platform
    assert.match(problem || '', /unacceptable/, bad);
  }
  assert.equal(logDirProblem(path.join(repo, 'scratchpad', 'fine-name', 'x'), repo, { platform: 'win32' }), null);
});

test('F-10.13 fail closed: when the destination cannot be verified nothing is accepted (realpath failures, an inaccessible ancestor, a dangling link, no existing ancestor)', () => {
  const repo = makeRepo();
  const dir = path.join(repo, 'scratchpad', 'x');
  const failing = (code) => {
    const error = Object.assign(new Error(code), { code });
    return error;
  };
  const real = fs;
  const fsWith = (overrides) => ({ ...real, lstatSync: real.lstatSync, statSync: real.statSync, realpathSync: Object.assign((p) => real.realpathSync(p), { native: (p) => real.realpathSync.native(p) }), ...overrides });
  for (const code of ['EACCES', 'EPERM', 'ELOOP', 'ENOENT']) {
    const impl = fsWith({ realpathSync: Object.assign(() => { throw failing(code); }, { native: () => { throw failing(code); } }) });
    assert.match(logDirProblem(dir, repo, { fsImpl: impl }), new RegExp(`unverifiable \\(${code}\\)`), `realpath ${code}`);
  }
  const denied = fsWith({ lstatSync: () => { throw failing('EACCES'); } });
  assert.match(logDirProblem(dir, repo, { fsImpl: denied }), /unverifiable \(EACCES\)/, 'an inaccessible ancestor is not treated as "does not exist"');
  const nothing = fsWith({ lstatSync: () => { throw failing('ENOENT'); } });
  assert.match(logDirProblem(dir, repo, { fsImpl: nothing }), /unverifiable \(ENOENT\)/, 'no existing ancestor at all');
  assert.throws(() => canonicalPath(dir, nothing), /no existing ancestor/);
});

test('F-10.14 a segment that does not exist yet (ENOENT) is climbed over until the first existing ancestor', () => {
  const repo = makeRepo();
  const seen = [];
  const impl = {
    lstatSync: (p) => {
      seen.push(p);
      if (p === repo) return {};
      throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    },
    statSync: () => ({ isDirectory: () => true }),
    realpathSync: Object.assign((p) => p, { native: (p) => p }),
  };
  assert.equal(canonicalPath(path.join(repo, 'scratchpad', 'a', 'b'), impl), path.join(repo, 'scratchpad', 'a', 'b'));
  assert.ok(seen.includes(path.join(repo, 'scratchpad', 'a', 'b')) && seen.includes(repo), 'it climbed from the leaf to the first existing ancestor');
});

test('F-10.15 an existing FILE as the deepest ancestor of a missing path is refused (mkdir would fail or misbehave)', () => {
  const repo = makeRepo();
  fs.mkdirSync(path.join(repo, 'scratchpad'));
  fs.writeFileSync(path.join(repo, 'scratchpad', 'a-file'), 'x');
  assert.match(logDirProblem(path.join(repo, 'scratchpad', 'a-file', 'sub'), repo), /unverifiable \(ENOTDIR\)/);
});

test('F-10.16 a dangling symlink / junction in the part that does not exist yet is refused, not treated as a missing segment', (t) => {
  const repo = makeRepo();
  fs.mkdirSync(path.join(repo, 'scratchpad'), { recursive: true });
  const target = path.join(repo, 'apps', 'api', 'not-created-yet');
  try {
    fs.symlinkSync(target, path.join(repo, 'scratchpad', 'dangling'), 'dir');
  } catch (error) {
    t.skip(`cannot create a dangling link here (${error && error.code}); this case is NOT covered in this environment`);
    return;
  }
  assert.match(logDirProblem(path.join(repo, 'scratchpad', 'dangling', 'x'), repo), /unverifiable/);
  assert.equal(fs.existsSync(target), false, 'nothing was created');
});

// ---- the logger re-checks the destination before it creates the directory and whenever it opens a rotated file ---------------------------------------------------------------------------

function spyFs() {
  const calls = { mkdir: [], append: [] };
  return {
    calls,
    mkdirSync: (p) => { calls.mkdir.push(p); },
    appendFileSync: (p, line) => { calls.append.push([p, line.length]); },
  };
}

test('F-10.17 validateDir reporting a problem before the first write: nothing is created, nothing is written, the log is switched off once and for good', () => {
  const fsImpl = spyFs();
  const messages = [];
  let asked = 0;
  const logger = createLogger({ dir: 'unused', runId: 'r', fsImpl, stderr: (m) => messages.push(m), validateDir: () => { asked += 1; return 'outside the allowed log root'; } });
  assert.equal(logger.log('X'), null);
  assert.equal(logger.log('X'), null);
  assert.deepEqual([fsImpl.calls.mkdir.length, fsImpl.calls.append.length], [0, 0]);
  assert.equal(logger.stats().disabled, 'dir-invalid');
  assert.equal(asked, 1, 'once disabled it is not asked again');
  assert.equal(messages.length, 1);
});

test('F-10.18 the destination turning bad between two files (an escape after validation, simulated): no further write, the written file is kept, exactly one warning', () => {
  const fsImpl = spyFs();
  const messages = [];
  let calls = 0;
  const logger = createLogger({ dir: 'unused', runId: 'r', maxBytes: 300, fsImpl, stderr: (m) => messages.push(m), validateDir: () => { calls += 1; return calls === 1 ? null : 'unverifiable (EACCES)'; } });
  for (let i = 0; i < 20; i += 1) logger.log('NOISE', { i, pad: 'p'.repeat(60) });
  assert.equal(logger.stats().disabled, 'dir-invalid');
  assert.ok(fsImpl.calls.append.length >= 1, 'the first file was written before the destination went bad');
  const files = new Set(fsImpl.calls.append.map(([p]) => p));
  assert.equal(files.size, 1, 'no write went to a second (rotated) file');
  assert.equal(fsImpl.calls.mkdir.length, 1, 'the directory was created once, before the bad check');
  assert.equal(messages.length, 1);
});

test('F-10.19 a validateDir that throws counts as a problem, not as "valid"', () => {
  const fsImpl = spyFs();
  const logger = createLogger({ dir: 'unused', runId: 'r', fsImpl, stderr: () => {}, validateDir: () => { throw Object.assign(new Error('boom'), { code: 'EIO' }); } });
  assert.equal(logger.log('X'), null);
  assert.deepEqual([fsImpl.calls.mkdir.length, fsImpl.calls.append.length, logger.stats().disabled], [0, 0, 'dir-invalid']);
});
