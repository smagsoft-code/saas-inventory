// Helpers of the privacy-guard tests. Everything here is SYNTHETIC: the tokens below are invented, no real name or personal datum appears in any fixture,
// and every repository lives in a temporary directory whose name has spaces and non-ASCII characters (the paths the guard must cope with on Windows).
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TOOL_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(TOOL_DIR, '..', '..');
export const CLI = path.join(TOOL_DIR, 'cli.mjs');
export const SHIM = path.join(REPO_ROOT, '.githooks', 'pre-push');

/** An ASCII token and a token with characters inside Latin-1 (so its UTF-16 and Latin-1 forms are exercised). */
export const TOKEN_ASCII = 'ZQX-SYN-ALPHA';
export const TOKEN_NONASCII = 'ÑÜ-SYN-BETA';
export const PATTERNS_TEXT = `${TOKEN_ASCII}\n${TOKEN_NONASCII}\n`;
export const ZERO = '0'.repeat(40);

export const posix = (p) => p.replaceAll('\\', '/');
const roots = [];

export function mkTmp() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'pg ñé '));
  roots.push(root);
  return root;
}

export function cleanup() {
  for (const r of roots.splice(0)) {
    try {
      rmSync(r, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      /* a temporary directory that cannot be removed (an antivirus holding a file) is not a test failure */
    }
  }
}

const NULL_CONFIG = (() => {
  const f = path.join(mkTmp(), 'empty gitconfig');
  writeFileSync(f, '');
  return f;
})();

export function baseEnv(extra = {}) {
  return {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: NULL_CONFIG,
    GIT_TERMINAL_PROMPT: '0',
    GIT_AUTHOR_NAME: 'Synthetic Author',
    GIT_AUTHOR_EMAIL: 'author@example.test',
    GIT_COMMITTER_NAME: 'Synthetic Committer',
    GIT_COMMITTER_EMAIL: 'committer@example.test',
    ...extra,
  };
}

const asBuffer = (input) => (typeof input === 'string' ? Buffer.from(input, 'utf8') : input);

export function git(cwd, args, { env = {}, allowFail = false, input } = {}) {
  const r = spawnSync('git', args, { cwd, env: baseEnv(env), input: asBuffer(input), encoding: 'buffer', windowsHide: true });
  if (r.error) throw r.error;
  if (r.status !== 0 && !allowFail) throw new Error(`git ${args[0]} failed (${String(r.status)}): ${r.stderr.toString('utf8')}`);
  return { status: r.status, stdout: r.stdout.toString('utf8').trim(), stderr: r.stderr.toString('utf8') };
}

export const rev = (dir, r) => git(dir, ['rev-parse', '--verify', r]).stdout;

export function runCli(cwd, args, { input, env = {}, timeout } = {}) {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, input: asBuffer(input), env: baseEnv(env), encoding: 'buffer', windowsHide: true, timeout });
  return { status: r.status, signal: r.signal, stdout: r.stdout.toString('utf8'), stderr: r.stderr.toString('utf8') };
}

export function initPatterns(dir, text, args = []) {
  return runCli(dir, ['init-patterns', ...args], { input: text });
}

/** Points core.hooksPath at a wrapper that runs the REAL shim through `sh` (so the test does not depend on the executable bit of the file). */
export function installHook(dir, root) {
  const hooks = path.join(root, 'hooks wrapper');
  mkdirSync(hooks, { recursive: true });
  const file = path.join(hooks, 'pre-push');
  writeFileSync(file, `#!/bin/sh\nexec sh "${posix(SHIM)}" "$@"\n`);
  chmodSync(file, 0o755);
  git(dir, ['config', 'core.hooksPath', posix(hooks)]);
}

export function makeRepo({ patterns = true, hook = true, name = 'repo dir é' } = {}) {
  const root = mkTmp();
  const dir = path.join(root, name);
  mkdirSync(dir);
  git(dir, ['init', '-q', '-b', 'main']);
  for (const [k, v] of [
    ['user.name', 'Synthetic Author'],
    ['user.email', 'author@example.test'],
    ['commit.gpgsign', 'false'],
    ['core.autocrlf', 'false'],
    ['core.safecrlf', 'false'],
  ]) {
    git(dir, ['config', k, v]);
  }
  if (patterns) {
    const r = initPatterns(dir, PATTERNS_TEXT);
    if (r.status !== 0) throw new Error(`init-patterns failed: ${r.stderr}`);
  }
  if (hook) installHook(dir, root);
  return { root, dir };
}

export function makeBareRemote(root, name = 'remote é.git') {
  const dir = path.join(root, name);
  mkdirSync(dir);
  git(dir, ['init', '-q', '--bare', '-b', 'main']);
  return dir;
}

/** Writes files (a Buffer or a string; null removes), stages everything and commits. */
export function commit(dir, files, message, { env = {} } = {}) {
  for (const [name, content] of Object.entries(files)) {
    const p = path.join(dir, name);
    if (content === null) {
      rmSync(p);
      continue;
    }
    mkdirSync(path.dirname(p), { recursive: true });
    writeFileSync(p, content);
  }
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '--allow-empty', '-m', message], { env });
  return rev(dir, 'HEAD');
}

export const update = (local, remote = ZERO, { localRef = 'refs/heads/topic', remoteRef = 'refs/heads/topic' } = {}) => `${localRef} ${local} ${remoteRef} ${remote}`;
export const deletion = (remote, remoteRef = 'refs/heads/topic') => `(delete) ${ZERO} ${remoteRef} ${remote}`;

export function prePush(dir, lines, opts = {}) {
  const input = lines.length > 0 ? `${lines.join('\n')}\n` : '';
  return runCli(dir, ['pre-push', 'origin', 'https://example.invalid/synthetic'], { input, ...opts });
}

/** Nothing the guard prints may contain a protected string (or a file name that carries one). */
export function leaks(result, extra = []) {
  const text = `${result.stdout}\n${result.stderr}`;
  return [TOKEN_ASCII, TOKEN_NONASCII, ...extra].filter((t) => text.includes(t));
}

export function remoteHas(remoteDir, ref) {
  return git(remoteDir, ['rev-parse', '--verify', '--quiet', ref], { allowFail: true }).status === 0;
}

export function commonDirOf(dir) {
  return path.resolve(git(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir']).stdout);
}
