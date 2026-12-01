// Integration tests of the privacy guard: temporary repositories (path with spaces and non-ASCII characters), a local bare remote, the REAL hook run by `git push`,
// linked worktrees, a bare repository, the audit mode and the failure modes. Synthetic tokens only; no network.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createHash } from 'node:crypto';
import { inspectUpdates, loadPatterns, parseUpdates, resolveCommonDir } from './guard.mjs';
import {
  baseEnv,
  CLI,
  cleanup,
  commit,
  commonDirOf,
  deletion,
  git,
  initPatterns,
  makeBareRemote,
  makeRepo,
  mkTmp,
  PATTERNS_TEXT,
  posix,
  prePush,
  remoteHas,
  rev,
  REPO_ROOT,
  runCli,
  SHIM,
  TOKEN_ASCII,
  TOKEN_NONASCII,
  update,
  leaks,
  ZERO,
} from './test-helpers.mjs';

after(cleanup);

// ---------------------------------------------------------------------------------------------------------------------------------------------
// One fixture repository with every scenario on its own branch/tag, so the decision tests are cheap.
// ---------------------------------------------------------------------------------------------------------------------------------------------
const F = {};
let fx; // { root, dir }

before(() => {
  fx = makeRepo();
  const { dir } = fx;
  const branch = (name, from = F.c1) => git(dir, ['checkout', '-q', '-B', name, from]);
  F.c1 = commit(dir, { 'ok.txt': 'clean base\n' }, 'clean base');
  branch('clean');
  F.clean = commit(dir, { 'ok2.txt': 'clean two\n' }, 'clean change');
  branch('sibling');
  F.sibling = commit(dir, { 'sib.txt': 'clean sibling\n' }, 'clean sibling');
  const bad = (name, files, message, opts) => {
    branch(name);
    F[name] = commit(dir, files, message ?? name, opts);
  };
  bad('bad-text', { 't.txt': `before ${TOKEN_ASCII} after\n` });
  bad('bad-binary', { 'b.bin': Buffer.concat([Buffer.from([0, 1, 2, 0xff, 0]), Buffer.from(TOKEN_ASCII), Buffer.from([0, 9, 0])]) });
  bad('bad-utf16le', { 'u16.txt': Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`x ${TOKEN_ASCII} y`, 'utf16le')]) });
  bad('bad-utf16le-nonascii', { 'u16n.txt': Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`x ${TOKEN_NONASCII} y`, 'utf16le')]) });
  bad('bad-utf16be-nonascii', { 'u16b.txt': Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(`x ${TOKEN_NONASCII} y`, 'utf16le').swap16()]) });
  bad('bad-latin1', { 'l1.txt': Buffer.from(`x ${TOKEN_NONASCII} y`, 'latin1') });
  bad('bad-utf8-nonascii', { 'u8.txt': `x ${TOKEN_NONASCII} y\n` });
  bad('bad-message', { 'm.txt': 'm\n' }, `message with ${TOKEN_ASCII}`);
  bad('bad-author', { 'a.txt': 'a\n' }, 'author', { env: { GIT_AUTHOR_NAME: `Name ${TOKEN_ASCII}` } });
  bad('bad-committer-email', { 'c.txt': 'c\n' }, 'committer', { env: { GIT_COMMITTER_EMAIL: `${TOKEN_ASCII}@example.test` } });
  bad('bad-filename', { [`dir/${TOKEN_ASCII}.txt`]: 'clean content\n' });
  bad('bad-history', { 'h.txt': `${TOKEN_ASCII}\n` }, 'adds the token');
  F['bad-history-tip'] = commit(dir, { 'h.txt': null }, 'removes the token again');
  // content that the remote is assumed to have ALREADY: a clean commit on top of a bad one
  branch('after-bad', F['bad-text']);
  F.afterBad = commit(dir, { 'after.txt': 'clean again\n' }, 'clean commit on top of already-published bad content');
  // near-misses of the protected strings: none of them may be blocked (generic names, other case, a prefix, the ASCII-folded form of an accented pattern)
  branch('generic-names');
  F.genericNames = commit(
    dir,
    { 'generic.txt': 'Hector Synthetic\nhector@example.test\nHECTOR~1\nNU-SYN-BETA\nzqx-syn-alpha\nZQX-SYN-ALPH\n', 'Hector.txt': 'x\n' },
    'Hector Synthetic near-misses',
    { env: { GIT_AUTHOR_NAME: 'Hector Synthetic', GIT_AUTHOR_EMAIL: 'hector@example.test' } },
  );
  // merges
  bad('side-bad', { 'side.txt': `${TOKEN_ASCII}\n` });
  branch('merge-side');
  commit(dir, { 'other.txt': 'other work\n' }, 'other work');
  git(dir, ['merge', '-q', '--no-ff', '-m', 'merge a side branch with the token', 'side-bad']);
  F.mergeSide = rev(dir, 'HEAD');
  branch('e1');
  commit(dir, { 'e1.txt': 'e1\n' }, 'e1');
  branch('e2');
  commit(dir, { 'e2.txt': 'e2\n' }, 'e2');
  git(dir, ['checkout', '-q', 'e1']);
  git(dir, ['merge', '-q', '--no-commit', '--no-ff', 'e2']);
  writeFileSync(path.join(dir, 'evil.txt'), `${TOKEN_ASCII}\n`);
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'merge whose OWN tree adds the token']);
  F.evilMerge = rev(dir, 'HEAD');
  // tags
  git(dir, ['tag', '-a', 'tag-bad', '-m', `tag text ${TOKEN_ASCII}`, F.c1]);
  F.tagBad = rev(dir, 'tag-bad');
  git(dir, ['tag', '-a', 'tag-clean', '-m', 'clean tag', F.c1]);
  F.tagClean = rev(dir, 'tag-clean');
  git(dir, ['tag', 'tag-light', F.c1]);
  git(dir, ['tag', '-a', 'tag-outer-of-bad', '-m', 'outer clean', F.tagBad]); // a tag of a tag whose MESSAGE is bad
  F.tagOuterOfBad = rev(dir, 'tag-outer-of-bad');
  git(dir, ['tag', '-a', 'tag-inner-clean', '-m', 'inner clean', F['bad-text']]);
  git(dir, ['tag', '-a', 'tag-chain-to-bad-commit', '-m', 'outer clean', rev(dir, 'tag-inner-clean')]); // clean tags, the TARGET commit is bad
  F.tagChainBadTarget = rev(dir, 'tag-chain-to-bad-commit');
  F.blobClean = git(dir, ['hash-object', '-w', '--stdin'], { input: 'clean blob\n' }).stdout;
  F.blobBad = git(dir, ['hash-object', '-w', '--stdin'], { input: `${TOKEN_ASCII}\n` }).stdout;
  git(dir, ['tag', '-a', 'tag-blob-clean', '-m', 'clean', F.blobClean]);
  F.tagBlobClean = rev(dir, 'tag-blob-clean');
  git(dir, ['tag', '-a', 'tag-blob-bad', '-m', 'clean', F.blobBad]);
  F.tagBlobBad = rev(dir, 'tag-blob-bad');
  git(dir, ['tag', '-a', 'tag-tree-clean', '-m', 'clean', `${F.c1}^{tree}`]);
  F.tagTreeClean = rev(dir, 'tag-tree-clean');
  // a submodule pointer
  branch('gitlink');
  git(dir, ['update-index', '--add', '--cacheinfo', `160000,${F.c1},sub`]);
  git(dir, ['commit', '-q', '-m', 'adds a gitlink']);
  F.gitlink = rev(dir, 'HEAD');
  git(dir, ['checkout', '-q', 'main']);
});

const exp = (status) => status;

describe('what is rejected and what is accepted (one update per run, frontier = what the remote already has)', () => {
  const T = (name, lines, status, extraLeaks = []) =>
    it(name, () => {
      const r = prePush(fx.dir, lines());
      assert.equal(r.status, exp(status), `${r.stdout}\n${r.stderr}`);
      assert.deepEqual(leaks(r, extraLeaks), [], 'the output must not reveal a protected string');
      if (status === 1) assert.match(r.stderr, /REJECTED/);
    });

  describe('clean content', () => {
    T('a new branch with clean history is accepted', () => [update(F.clean)], 0);
    T('an update with a clean new commit is accepted (frontier = the remote tip)', () => [update(F.clean, F.c1)], 0);
    T('a lightweight tag is accepted', () => [update(F.c1, ZERO, { localRef: 'refs/tags/tag-light', remoteRef: 'refs/tags/tag-light' })], 0);
    T('an annotated tag is accepted', () => [update(F.tagClean, ZERO, { localRef: 'refs/tags/tag-clean', remoteRef: 'refs/tags/tag-clean' })], 0);
    T('an annotated tag of a clean blob and of a clean tree are accepted', () => [
      update(F.tagBlobClean, ZERO, { localRef: 'refs/tags/b', remoteRef: 'refs/tags/b' }),
      update(F.tagTreeClean, ZERO, { localRef: 'refs/tags/t', remoteRef: 'refs/tags/t' }),
    ], 0);
    T('NEGATIVE: generic names (Hector, hector@x, HECTOR~1), other case, a prefix and the ASCII-folded form of an accented pattern are NOT blocked — in content, file names, author and message', () => [update(F.genericNames, F.c1)], 0);
  });

  describe('protected content is found in every kind of object a push would send', () => {
    T('a text blob', () => [update(F['bad-text'], F.c1)], 1);
    T('a binary blob (NUL bytes around the token)', () => [update(F['bad-binary'], F.c1)], 1);
    T('a UTF-16LE blob (ASCII token)', () => [update(F['bad-utf16le'], F.c1)], 1);
    T('a UTF-16LE blob (non-ASCII token)', () => [update(F['bad-utf16le-nonascii'], F.c1)], 1);
    T('a UTF-16BE blob (non-ASCII token)', () => [update(F['bad-utf16be-nonascii'], F.c1)], 1);
    T('a Latin-1 blob (non-ASCII token)', () => [update(F['bad-latin1'], F.c1)], 1);
    T('a UTF-8 blob (non-ASCII token)', () => [update(F['bad-utf8-nonascii'], F.c1)], 1);
    T('a commit message', () => [update(F['bad-message'], F.c1)], 1);
    T('an author name', () => [update(F['bad-author'], F.c1)], 1);
    T('a committer e-mail', () => [update(F['bad-committer-email'], F.c1)], 1);
    T('a file NAME (the content is clean)', () => [update(F['bad-filename'], F.c1)], 1, ['dir/']);
    T('content added by one commit and removed by the next (both are pushed: the history is what is published)', () => [update(F['bad-history-tip'], F.c1)], 1);
    T('a merge: the token only exists on the merged side branch', () => [update(F.mergeSide, F.c1)], 1);
    T('an "evil" merge: the token exists only in the merge commit\'s own tree', () => [update(F.evilMerge, F.c1)], 1);
    T('an annotated tag whose MESSAGE carries the token', () => [update(F.tagBad, ZERO, { localRef: 'refs/tags/x', remoteRef: 'refs/tags/x' })], 1);
    T('a tag of a tag whose message carries the token (the chain is walked)', () => [update(F.tagOuterOfBad, ZERO, { localRef: 'refs/tags/x', remoteRef: 'refs/tags/x' })], 1);
    T('a chain of clean tags whose final TARGET commit carries the token', () => [update(F.tagChainBadTarget, ZERO, { localRef: 'refs/tags/x', remoteRef: 'refs/tags/x' })], 1);
    T('an annotated tag of a blob that carries the token', () => [update(F.tagBlobBad, ZERO, { localRef: 'refs/tags/x', remoteRef: 'refs/tags/x' })], 1);
    T('a ref NAME that carries the token', () => [update(F.clean, ZERO, { localRef: `refs/heads/${TOKEN_ASCII}`, remoteRef: `refs/heads/${TOKEN_ASCII}` })], 1);
    T('a gitlink (submodule pointer): it cannot be inspected, so it is refused', () => [update(F.gitlink, F.c1)], 1);
  });

  describe('the frontier and the reach of the check', () => {
    T('a NEW branch (remote object null) scans the WHOLE history it can reach, not only a diff', () => [update(F['bad-history-tip'])], 1);
    T('content that the remote ALREADY has (it is the frontier) is not blamed on a new clean commit on top of it (documented: only NEW objects are checked)', () => [update(F.afterBad, F['bad-text'])], 0);
    T('a remote tip that does not exist locally: the check falls back to scanning everything reachable (clean: accepted)', () => [update(F.clean, 'a'.repeat(40))], 0);
    T('a remote tip that does not exist locally: bad content is still found', () => [update(F['bad-text'], 'a'.repeat(40))], 1);
    T('a deletion sends no object and is accepted even if the local history is bad', () => [deletion(F['bad-text'])], 0);
    T('a deletion together with a clean update is accepted', () => [deletion(F.c1, 'refs/heads/old'), update(F.clean, F.c1)], 0);
    T('several refs in one push: one bad ref rejects the whole push', () => [update(F.clean, F.c1), update(F['bad-text'], F.c1, { localRef: 'refs/heads/b', remoteRef: 'refs/heads/b' })], 1);
    T('an empty push (no ref lines) is accepted once the patterns are valid', () => [], 0);
    T('a push from a branch that is not develop is checked the same way', () => [update(F['bad-text'], F.c1, { localRef: 'refs/heads/feature/x', remoteRef: 'refs/heads/feature/x' })], 1);
  });

  describe('the protected branch refs/heads/develop', () => {
    const dev = { localRef: 'refs/heads/develop', remoteRef: 'refs/heads/develop' };
    T('a fast-forward update is accepted', () => [update(F.clean, F.c1, dev)], 0);
    T('a non-fast-forward update (force-push) is REJECTED', () => [update(F.sibling, F.clean, dev)], 1);
    T('the same non-fast-forward update on another branch is NOT refused by this guard (only scanned)', () => [update(F.sibling, F.clean)], 0);
    T('creating develop is accepted when its content is clean', () => [update(F.clean, ZERO, dev)], 0);
    T('an update whose remote tip is unknown locally cannot be verified as a fast-forward: REJECTED', () => [update(F.clean, 'a'.repeat(40), dev)], 1);
    T('only a commit may update develop (a tag object is refused)', () => [update(F.tagClean, F.c1, dev)], 1);
    T('deleting develop is not a content problem and is accepted by this guard (a policy outside U1)', () => [deletion(F.c1, 'refs/heads/develop')], 0);

    it('the refusal names the policy, and no environment variable can lift it', () => {
      for (const env of [{}, { PRIVACY_GUARD_ALLOW_NONFF: '1' }, { PRIVACY_GUARD_DISABLE: '1' }, { GIT_PUSH_FORCE: '1' }, { FORCE: '1' }]) {
        const r = prePush(fx.dir, [update(F.sibling, F.clean, dev)], { env });
        assert.equal(r.status, 1, JSON.stringify(env));
        assert.match(r.stderr, /non-fast-forward/);
      }
    });
  });

  describe('malformed input is rejected, never guessed', () => {
    for (const [name, line] of [
      ['3 fields', `refs/heads/a ${'a'.repeat(40)} refs/heads/a`],
      ['a non-hex object name', `refs/heads/a ${'z'.repeat(40)} refs/heads/a ${ZERO}`],
      ['an object name of the wrong length', `refs/heads/a ${'a'.repeat(39)} refs/heads/a ${ZERO}`],
      ['a null local object with a normal ref name', `refs/heads/a ${ZERO} refs/heads/a ${'a'.repeat(40)}`],
    ]) {
      it(`rejects ${name}`, () => {
        const r = runCli(fx.dir, ['pre-push', 'origin', 'x'], { input: `${line}\n` });
        assert.equal(r.status, 1);
        assert.match(r.stderr, /REJECTED/);
      });
    }
    it('rejects a local object that does not exist', () => {
      const r = prePush(fx.dir, [update('b'.repeat(40), ZERO)]);
      assert.equal(r.status, 1);
    });
    it('rejects a last line without a line feed', () => {
      const r = runCli(fx.dir, ['pre-push', 'origin', 'x'], { input: update(F.clean, F.c1) });
      assert.equal(r.status, 1);
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
describe('the real hook, run by `git push` against a local bare remote', () => {
  const pushFx = () => {
    const remote = makeBareRemote(fx.root, `remote ${String(Math.random()).slice(2, 8)} é.git`);
    return remote;
  };

  it('a clean push goes through and the ref arrives', () => {
    const remote = pushFx();
    const r = git(fx.dir, ['push', remote, 'clean:refs/heads/clean'], { allowFail: true });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(remoteHas(remote, 'refs/heads/clean'));
  });

  it('a push with protected content FAILS and NOTHING arrives', () => {
    const remote = pushFx();
    const r = git(fx.dir, ['push', remote, 'bad-text:refs/heads/bad'], { allowFail: true });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /privacy-guard/);
    assert.equal(remoteHas(remote, 'refs/heads/bad'), false);
    assert.equal(r.stderr.includes(TOKEN_ASCII), false);
  });

  it('several refs: one bad ref stops the whole push, including the clean ones', () => {
    const remote = pushFx();
    const r = git(fx.dir, ['push', remote, 'clean:refs/heads/clean', 'bad-message:refs/heads/bad'], { allowFail: true });
    assert.notEqual(r.status, 0);
    assert.equal(remoteHas(remote, 'refs/heads/clean'), false);
    assert.equal(remoteHas(remote, 'refs/heads/bad'), false);
  });

  it('an annotated tag with the token in its message is stopped', () => {
    const remote = pushFx();
    const r = git(fx.dir, ['push', remote, 'refs/tags/tag-bad'], { allowFail: true });
    assert.notEqual(r.status, 0);
    assert.equal(remoteHas(remote, 'refs/tags/tag-bad'), false);
  });

  it('develop: a fast-forward is accepted and a force-push is refused', () => {
    const remote = pushFx();
    assert.equal(git(fx.dir, ['push', remote, `${F.c1}:refs/heads/develop`], { allowFail: true }).status, 0);
    assert.equal(git(fx.dir, ['push', remote, `${F.clean}:refs/heads/develop`], { allowFail: true }).status, 0);
    const forced = git(fx.dir, ['push', '--force', remote, `${F.sibling}:refs/heads/develop`], { allowFail: true });
    assert.notEqual(forced.status, 0);
    assert.equal(git(remote, ['rev-parse', 'refs/heads/develop']).stdout, F.clean, 'the remote develop did not move');
  });

  it('a branch other than develop can be force-pushed when its content is clean', () => {
    const remote = pushFx();
    assert.equal(git(fx.dir, ['push', remote, `${F.clean}:refs/heads/topic`], { allowFail: true }).status, 0);
    assert.equal(git(fx.dir, ['push', '--force', remote, `${F.sibling}:refs/heads/topic`], { allowFail: true }).status, 0);
  });

  it('deleting a remote branch is accepted', () => {
    const remote = pushFx();
    git(fx.dir, ['push', remote, 'clean:refs/heads/gone']);
    assert.equal(git(fx.dir, ['push', remote, ':refs/heads/gone'], { allowFail: true }).status, 0);
    assert.equal(remoteHas(remote, 'refs/heads/gone'), false);
  });

  it('the documented limitation: `git push --no-verify` skips the hook (a local hook is not a guarantee)', () => {
    const remote = pushFx();
    const r = git(fx.dir, ['push', '--no-verify', remote, 'bad-text:refs/heads/bypass'], { allowFail: true });
    assert.equal(r.status, 0);
    assert.ok(remoteHas(remote, 'refs/heads/bypass'));
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
describe('linked worktrees and bare repositories', () => {
  it('the patterns are resolved through the Git COMMON directory, from the main worktree and from a linked worktree', () => {
    const wt = path.join(fx.root, 'linked worktree é');
    git(fx.dir, ['worktree', 'add', '-q', '-b', 'wt-branch', wt, F.c1]);
    assert.notEqual(path.resolve(git(wt, ['rev-parse', '--absolute-git-dir']).stdout), commonDirOf(fx.dir), 'a linked worktree has its own git dir');
    assert.equal(commonDirOf(wt), commonDirOf(fx.dir));
    assert.equal(resolveCommonDir(wt), resolveCommonDir(fx.dir));
    assert.ok(loadPatterns(resolveCommonDir(wt)).patterns.length >= 2);
    // the hook configured in the shared config runs from the worktree: a bad push is stopped, a clean one passes
    const remote = makeBareRemote(fx.root, 'wt remote é.git');
    commit(wt, { 'wt-bad.txt': `${TOKEN_ASCII}\n` }, 'bad in a linked worktree');
    const bad = git(wt, ['push', remote, 'wt-branch:refs/heads/wt-bad'], { allowFail: true });
    assert.notEqual(bad.status, 0);
    assert.equal(remoteHas(remote, 'refs/heads/wt-bad'), false);
    const prePushFromWt = prePush(wt, [update(F.clean, F.c1)]);
    assert.equal(prePushFromWt.status, 0, prePushFromWt.stderr);
  });

  it('a bare repository works too (the patterns live in the repository directory itself)', () => {
    const bare = path.join(fx.root, 'bare clone é.git');
    git(fx.root, ['clone', '-q', '--bare', fx.dir, bare]);
    assert.equal(initPatterns(bare, PATTERNS_TEXT).status, 0);
    assert.equal(realpathSync.native(commonDirOf(bare)), realpathSync.native(bare), 'the common directory of a bare repository is the repository itself');
    assert.equal(prePush(bare, [update(F.clean, F.c1)]).status, 0);
    assert.equal(prePush(bare, [update(F['bad-text'], F.c1)]).status, 1);
  });

  it('the shim only protects a checkout that CONTAINS it: with core.hooksPath = .githooks (relative, as in the real setup) a checkout without .githooks/pre-push runs no guard (documented limitation)', () => {
    const repo = makeRepo({ hook: false });
    git(repo.dir, ['config', 'core.hooksPath', '.githooks']);
    const c = commit(repo.dir, { 'a.txt': `${TOKEN_ASCII}\n` }, 'bad');
    const remote = makeBareRemote(repo.root);
    const r = git(repo.dir, ['push', remote, `${c}:refs/heads/unprotected`], { allowFail: true });
    assert.equal(r.status, 0, 'no .githooks/pre-push in this checkout => nothing stops the push');
    assert.ok(remoteHas(remote, 'refs/heads/unprotected'));
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
describe('fail closed: anything that cannot be checked rejects the push', () => {
  let repo;
  let tip;
  before(() => {
    repo = makeRepo({ hook: false });
    tip = commit(repo.dir, { 'x.txt': 'clean\n' }, 'clean');
  });
  const dirOf = () => path.join(commonDirOf(repo.dir), 'privacy-guard');
  const files = () => [path.join(dirOf(), 'forbidden.txt'), path.join(dirOf(), 'forbidden.sha256')];
  const GOOD = Buffer.from(`# privacy-guard patterns v1\n${PATTERNS_TEXT}`);
  const digestOf = (b) => `${createHash('sha256').update(b).digest('hex')}  forbidden.txt\n`;
  const write = (patterns, digest) => {
    const [pf, df] = files();
    mkdirSync(dirOf(), { recursive: true });
    if (patterns === null) rmSync(pf, { force: true });
    else writeFileSync(pf, patterns);
    if (digest === null) rmSync(df, { force: true });
    else writeFileSync(df, digest);
  };
  const run = () => prePush(repo.dir, [update(tip)]);
  after(() => write(GOOD, digestOf(GOOD)));

  it('valid files: accepted (control)', () => {
    write(GOOD, digestOf(GOOD));
    assert.equal(run().status, 0);
  });

  for (const [name, patterns, digestFor] of [
    ['an empty patterns file', Buffer.alloc(0), (b) => digestOf(b)],
    ['a UTF-8 BOM saved by an editor (the digest is regenerated, the file would silently stop matching)', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), GOOD]), (b) => digestOf(b)],
    ['CRLF line endings', Buffer.from(GOOD.toString().replaceAll('\n', '\r\n')), (b) => digestOf(b)],
    ['an empty line', Buffer.from(`# privacy-guard patterns v1\n${TOKEN_ASCII}\n\n`), (b) => digestOf(b)],
    ['a missing header', Buffer.from(PATTERNS_TEXT), (b) => digestOf(b)],
    ['a digest that does not match the file (a change that was not re-signed)', Buffer.concat([GOOD, Buffer.from('EXTRA-SYN-PATTERN\n')]), () => digestOf(GOOD)],
    ['a malformed digest file', GOOD, () => 'not a digest\n'],
  ]) {
    it(`rejects: ${name}`, () => {
      write(patterns, digestFor(patterns));
      const r = run();
      assert.equal(r.status, 1);
      assert.match(r.stderr, /patterns/);
      assert.deepEqual(leaks(r), []);
    });
  }

  it('rejects: a missing patterns file', () => {
    write(null, digestOf(GOOD));
    assert.equal(run().status, 1);
  });
  it('rejects: a missing digest file', () => {
    write(GOOD, null);
    assert.equal(run().status, 1);
  });
  it('rejects: the whole directory missing', () => {
    rmSync(dirOf(), { recursive: true, force: true });
    assert.equal(run().status, 1);
  });
  it('rejects: the patterns file replaced by a symbolic link (when the platform allows creating one)', (t) => {
    write(GOOD, digestOf(GOOD));
    const [pf] = files();
    const real = path.join(repo.root, 'elsewhere.txt');
    writeFileSync(real, GOOD);
    rmSync(pf);
    let linked = true;
    try {
      symlinkSync(real, pf);
    } catch {
      linked = false;
    }
    try {
      if (!linked) {
        t.skip('symbolic links cannot be created here');
        return;
      }
      assert.equal(run().status, 1);
    } finally {
      rmSync(pf, { recursive: true, force: true });
      write(GOOD, digestOf(GOOD));
    }
  });
  it('rejects: an unreadable location (the patterns "file" is a directory)', () => {
    write(GOOD, digestOf(GOOD));
    const [pf] = files();
    rmSync(pf);
    mkdirSync(pf);
    try {
      assert.equal(run().status, 1);
    } finally {
      rmSync(pf, { recursive: true, force: true });
      write(GOOD, digestOf(GOOD));
    }
  });

  it('git is not available: rejected (nothing is assumed)', () => {
    write(GOOD, digestOf(GOOD));
    const empty = mkTmp();
    const r = spawnSync(process.execPath, [CLI, 'pre-push', 'origin', 'x'], { cwd: repo.dir, input: Buffer.from(`${update(tip)}\n`), env: { ...baseEnv(), PATH: empty, Path: empty }, encoding: 'buffer', windowsHide: true });
    assert.equal(r.status, 1);
    assert.match(r.stderr.toString(), /REJECTED/);
  });

  it('an object that cannot be read (a loose object removed from the repository) rejects', () => {
    const r2 = makeRepo({ hook: false });
    const c = commit(r2.dir, { 'x.txt': 'victim blob content\n' }, 'c');
    const blob = git(r2.dir, ['rev-parse', `${c}:x.txt`]).stdout;
    const loose = path.join(r2.dir, '.git', 'objects', blob.slice(0, 2), blob.slice(2));
    assert.ok(existsSync(loose), 'the blob is a loose object');
    rmSync(loose, { force: true });
    const r = prePush(r2.dir, [update(c)]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /REJECTED/);
  });

  it('a replacement ref cannot hide a bad blob from the check (replacement objects are disabled)', () => {
    const r2 = makeRepo({ hook: false });
    const good = git(r2.dir, ['hash-object', '-w', '--stdin'], { input: 'harmless\n' }).stdout;
    const c = commit(r2.dir, { 'x.txt': `${TOKEN_ASCII}\n` }, 'bad');
    const badBlob = git(r2.dir, ['rev-parse', `${c}:x.txt`]).stdout;
    git(r2.dir, ['replace', badBlob, good]);
    assert.equal(git(r2.dir, ['cat-file', '-p', badBlob]).stdout, 'harmless', 'with replacement objects enabled the content looks clean');
    assert.equal(prePush(r2.dir, [update(c)]).status, 1);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
describe('limits (rejection, never truncation) — smaller limits are passed to the engine as an argument; the CLI has no switch', () => {
  const run = async (limits, updates) => {
    const cwd = fx.dir;
    return inspectUpdates(parseUpdates(Buffer.from(`${updates.join('\n')}\n`), 40), { cwd, patterns: loadPatterns(resolveCommonDir(cwd)), limits });
  };
  it('the approved limits let a normal push through (control)', async () => {
    const r = await run({}, [update(F.clean)]);
    assert.equal(r.ok, true);
    assert.ok(r.stats.objects > 0);
  });
  it('more objects than the limit: rejected', async () => {
    await assert.rejects(() => run({ maxObjects: 2 }, [update(F.clean)]), (e) => e.code === 'limit');
  });
  it('more bytes than the limit: rejected', async () => {
    await assert.rejects(() => run({ maxBytes: 8 }, [update(F.clean)]), (e) => e.code === 'limit');
  });
  it('time limit exceeded: rejected', async () => {
    await assert.rejects(() => run({ maxMillis: 0 }, [update(F.clean)]), (e) => e.code === 'limit');
  });
  it('a limit exceeded after a finding is still a rejection, not a partial pass', async () => {
    await assert.rejects(() => run({ maxObjects: 3 }, [update(F['bad-text'])]), (e) => e.code === 'limit');
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
describe('errors and interruptions end with a non-zero status', () => {
  it('the exit code starts as failure and becomes 0 in exactly one place, after a completed check (source order)', () => {
    const cli = readFileSync(CLI, 'utf8');
    assert.ok(cli.indexOf('process.exitCode = 1;') < cli.indexOf('process.exitCode = code;'));
    assert.equal((cli.match(/process\.exitCode = 0/g) ?? []).length, 0);
    assert.equal((cli.match(/process\.exitCode = code;/g) ?? []).length, 1);
  });
  it('an uncaught exception inside the tool exits 1 and says so, without any detail from git or the repository', async () => {
    const dir = mkTmp();
    const thrower = path.join(dir, 'thrower.cjs');
    writeFileSync(thrower, "setTimeout(() => { throw new Error('synthetic crash'); }, 150);\n");
    const child = spawn(process.execPath, [CLI, 'pre-push', 'origin', 'x'], { cwd: fx.dir, env: baseEnv({ NODE_OPTIONS: `--require "${posix(thrower)}"` }), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let err = '';
    child.stderr.on('data', (d) => {
      err += d.toString();
    });
    const code = await new Promise((resolve) => child.on('close', resolve));
    assert.equal(code, 1);
    assert.match(err, /unexpected internal error/);
  });
  it('a tool killed while it waits for the push description exits non-zero', async () => {
    const child = spawn(process.execPath, [CLI, 'pre-push', 'origin', 'x'], { cwd: fx.dir, env: baseEnv(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const closed = new Promise((resolve) => child.on('close', (code, signal) => resolve({ code, signal })));
    await new Promise((r) => setTimeout(r, 600));
    child.kill();
    const { code, signal } = await closed;
    assert.ok(code !== 0 || signal !== null, `code=${String(code)} signal=${String(signal)}`);
  });
  it('the shim rejects when the guard script is missing', () => {
    const dir = mkTmp();
    mkdirSync(path.join(dir, '.githooks'), { recursive: true });
    cpSync(SHIM, path.join(dir, '.githooks', 'pre-push'));
    const r = spawnSync('sh', [posix(path.join(dir, '.githooks', 'pre-push')), 'origin', 'x'], { input: '', encoding: 'buffer', windowsHide: true });
    assert.equal(r.status, 1);
    assert.match(r.stderr.toString(), /REJECTED/);
  });
  it('the shim rejects when it cannot find the tools it needs (empty PATH)', () => {
    const r = spawnSync('sh', ['-c', 's=$(command -v sh); PATH=/nonexistent-dir; "$s" "$1"', '_', posix(SHIM)], { input: '', encoding: 'buffer', windowsHide: true });
    assert.equal(r.status, 1);
    assert.match(r.stderr.toString(), /REJECTED|cannot/);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
describe('audit mode (the same engine, read-only)', () => {
  const audit = (args) => runCli(fx.dir, ['audit', ...args]);
  const snapshot = () => git(fx.dir, ['for-each-ref', '--format=%(refname) %(objectname)']).stdout;

  it('reports a finding for bad content and exits 1; reports CLEAN for clean content and exits 0', () => {
    const bad = audit(['--tip', F['bad-text'], '--against', F.c1]);
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /FINDINGS/);
    const ok = audit(['--tip', F.clean, '--against', F.c1]);
    assert.equal(ok.status, 0);
    assert.match(ok.stdout, /CLEAN/);
  });

  it('takes revisions by name, scans the whole history without --against, and several tips at once', () => {
    assert.equal(audit(['--tip', 'clean']).status, 0);
    assert.equal(audit(['--tip', 'bad-history']).status, 1);
    assert.equal(audit(['--tip', 'clean', '--tip', 'bad-message']).status, 1);
  });

  it('applies the develop policy when asked (--remote-ref refs/heads/develop)', () => {
    const r = audit(['--tip', F.sibling, '--against', F.clean, '--remote-ref', 'refs/heads/develop']);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /non-fast-forward/);
  });

  it('gives the SAME decision as the hook for the same data', () => {
    for (const [tip, against] of [[F.clean, F.c1], [F['bad-text'], F.c1], [F.mergeSide, F.c1], [F.evilMerge, F.c1], [F.gitlink, F.c1], [F.tagBlobBad, null]]) {
      const hook = prePush(fx.dir, [update(tip, against ?? ZERO)]).status;
      const args = ['--tip', tip];
      if (against !== null) args.push('--against', against);
      assert.equal(audit(args).status, hook, `${tip} against ${String(against)}`);
    }
  });

  it('is read-only: no ref, no object and no file changes', () => {
    const before = snapshot();
    const status = git(fx.dir, ['status', '--porcelain']).stdout;
    audit(['--tip', 'bad-text']);
    audit(['--tip', 'clean']);
    assert.equal(snapshot(), before);
    assert.equal(git(fx.dir, ['status', '--porcelain']).stdout, status);
  });

  it('usage errors exit 2 and reveal nothing', () => {
    for (const args of [[], ['--tip'], ['--tip', 'no-such-revision'], ['--bogus']]) {
      const r = audit(args);
      assert.equal(r.status, 2, JSON.stringify(args));
      assert.deepEqual(leaks(r, ['no-such-revision']), [], 'the usage error does not echo what the user typed');
    }
  });

  it('its output never contains a protected string or a matched file name', () => {
    const r = audit(['--tip', F['bad-filename']]);
    assert.equal(r.status, 1);
    assert.deepEqual(leaks(r, ['dir/']), []);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
describe('maintenance commands', () => {
  it('init-patterns writes the file and its digest, refuses to overwrite without --replace, never echoes, and check-patterns validates', () => {
    const r = makeRepo({ patterns: false, hook: false });
    const created = initPatterns(r.dir, PATTERNS_TEXT);
    assert.equal(created.status, 0, created.stderr);
    assert.deepEqual(leaks(created), []);
    const dir = path.join(commonDirOf(r.dir), 'privacy-guard');
    const bytes = readFileSync(path.join(dir, 'forbidden.txt'));
    assert.equal(readFileSync(path.join(dir, 'forbidden.sha256'), 'latin1'), `${createHash('sha256').update(bytes).digest('hex')}  forbidden.txt\n`);
    assert.equal(bytes.includes(0x0d), false);
    assert.equal(bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])), false);
    assert.equal(initPatterns(r.dir, PATTERNS_TEXT).status, 1, 'overwrite needs --replace');
    assert.equal(initPatterns(r.dir, 'ONE-SYN-LONGER\n', ['--replace']).status, 0);
    const check = runCli(r.dir, ['check-patterns']);
    assert.equal(check.status, 0);
    assert.deepEqual(leaks(check), []);
    assert.match(check.stdout, /patterns : 1/);
  });

  it('init-patterns rejects an invalid source (too short, CRLF) and leaves the existing files untouched', () => {
    const r = makeRepo();
    const dir = path.join(commonDirOf(r.dir), 'privacy-guard');
    const before = readFileSync(path.join(dir, 'forbidden.txt'));
    assert.equal(initPatterns(r.dir, 'abc\n', ['--replace']).status, 1);
    assert.equal(initPatterns(r.dir, `${TOKEN_ASCII}\r\n`, ['--replace']).status, 1);
    assert.deepEqual(readFileSync(path.join(dir, 'forbidden.txt')), before);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
describe('the shipped hook', () => {
  it('exists, is a POSIX shell script with LF endings, and executes the guard through `exec`', () => {
    const shim = readFileSync(path.join(REPO_ROOT, '.githooks', 'pre-push'));
    assert.equal(shim.includes(0x0d), false, 'CR bytes would break the script');
    assert.match(shim.toString('utf8'), /^#!\/bin\/sh\n/);
    assert.match(shim.toString('utf8'), /exec node "\$cli" pre-push "\$@"/);
  });
});
