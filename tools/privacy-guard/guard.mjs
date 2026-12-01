// Privacy guard engine (REV-05 / U1). It decides whether a set of ref updates may be published, by inspecting EVERY new object they would send:
// commits (author, committer, message, extra headers), trees (entry names), blobs (text and binary, streamed), annotated tags and their targets.
//
// SAFE BY CONSTRUCTION: anything that cannot be inspected is a rejection, never a pass. The module prints nothing itself; callers format the result.
// It never puts a protected string, a matched file name or the output of git into a message: findings carry an object id, an object type and the
// 1-based INDEX of the pattern, nothing else.
//
// The protected strings are NOT in this repository. They live in `<git-common-dir>/privacy-guard/forbidden.txt` (UTF-8, one string per line) next to
// `forbidden.sha256`. The digest is an INTEGRITY control against accidental corruption (a BOM or CRLF added by an editor would silently stop a pattern
// from matching); it is not authentication: whoever can edit both files can change them.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const PATTERNS_DIR = 'privacy-guard';
export const PATTERNS_FILE = 'forbidden.txt';
export const DIGEST_FILE = 'forbidden.sha256';
export const PATTERNS_HEADER = '# privacy-guard patterns v1';
/** The only branch whose non-fast-forward updates are refused (docs: CONTRIBUTING.md "Never force-push shared branches"). There is deliberately no way to switch this off. */
export const PROTECTED_BRANCH = 'refs/heads/develop';
/** Approved limits. Exceeding ANY of them rejects; there is no truncation and no environment variable that raises them (tests pass smaller ones as an argument). */
export const LIMITS = Object.freeze({ maxBytes: 500 * 1024 * 1024, maxObjects: 200_000, maxMillis: 10 * 60 * 1000 });

const MIN_PATTERN_BYTES = 4; // a shorter pattern would match unrelated text and make every push fail
const MAX_PATTERNS = 64;
const MAX_PATTERNS_FILE_BYTES = 64 * 1024;
const MAX_TAG_DEPTH = 16;
const MAX_FINDINGS_PER_UPDATE = 200;

export class GuardError extends Error {
  /** @param {string} code stable identifier (used by tests and by the recovery hints) */
  constructor(code, message) {
    super(message);
    this.name = 'GuardError';
    this.code = code;
  }
}

const isZeroSha = (sha) => /^0+$/.test(sha);

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Patterns
// ---------------------------------------------------------------------------------------------------------------------------------------------

/**
 * Validates the BYTES of a patterns file and returns the patterns. Strict on purpose: a file that an editor re-saved with a BOM or CRLF would otherwise
 * stop matching without any error, which is the one failure that would be silent.
 * @param {Buffer} bytes
 * @returns {string[]}
 */
export function parsePatternsBytes(bytes) {
  if (bytes.length === 0) throw new GuardError('patterns', 'the patterns file is empty');
  if (bytes.length > MAX_PATTERNS_FILE_BYTES) throw new GuardError('patterns', 'the patterns file is larger than allowed');
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) throw new GuardError('patterns', 'the patterns file starts with a byte-order mark');
  if (bytes.includes(0x0d)) throw new GuardError('patterns', 'the patterns file contains carriage returns (CRLF); it must use LF only');
  if (bytes.includes(0x00)) throw new GuardError('patterns', 'the patterns file contains NUL bytes');
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new GuardError('patterns', 'the patterns file is not valid UTF-8');
  }
  if (!text.endsWith('\n')) throw new GuardError('patterns', 'the patterns file must end with a line feed');
  const lines = text.slice(0, -1).split('\n');
  if (lines[0] !== PATTERNS_HEADER) throw new GuardError('patterns', 'the patterns file does not start with the expected version header');
  const patterns = lines.slice(1);
  if (patterns.length === 0) throw new GuardError('patterns', 'the patterns file defines no pattern');
  if (patterns.length > MAX_PATTERNS) throw new GuardError('patterns', 'the patterns file defines too many patterns');
  const seen = new Set();
  for (const p of patterns) {
    if (p === '') throw new GuardError('patterns', 'the patterns file contains an empty line (an empty pattern matches everything)');
    if (p.startsWith('#')) throw new GuardError('patterns', 'the patterns file contains an unexpected comment line');
    if (p !== p.trim()) throw new GuardError('patterns', 'a pattern has leading or trailing whitespace');
    if (Buffer.byteLength(p, 'utf8') < MIN_PATTERN_BYTES) throw new GuardError('patterns', `a pattern is shorter than ${String(MIN_PATTERN_BYTES)} bytes`);
    if (seen.has(p)) throw new GuardError('patterns', 'the patterns file contains a duplicate pattern');
    seen.add(p);
  }
  return patterns;
}

/**
 * The byte sequences that represent one pattern: its UTF-8 form and, when every character is within Latin-1, the Latin-1 form too. The second one is what
 * the pattern becomes inside UTF-16/UTF-32 text once the NUL bytes are dropped (the scanner also searches a NUL-stripped copy of every object). These are
 * encodings of the SAME approved string, not additional patterns.
 */
export function buildVariants(patterns) {
  const variants = [];
  patterns.forEach((p, i) => {
    const utf8 = Buffer.from(p, 'utf8');
    variants.push({ index: i + 1, bytes: utf8 });
    if ([...p].every((ch) => ch.codePointAt(0) <= 0xff)) {
      const latin1 = Buffer.from(p, 'latin1');
      if (!latin1.equals(utf8)) variants.push({ index: i + 1, bytes: latin1 });
    }
  });
  return variants;
}

// Messages name the location logically (`<git-common-dir>/privacy-guard/...`), never by absolute path: a path carries the Windows user name into logs.
const where = (name) => `<git-common-dir>/${PATTERNS_DIR}/${name}`;

function lstatOrThrow(p, what) {
  try {
    return lstatSync(p);
  } catch {
    throw new GuardError('patterns', `${what} does not exist or cannot be read`);
  }
}

function regularFileBytes(file, what, commonDir) {
  const st = lstatOrThrow(file, what);
  if (st.isSymbolicLink() || !st.isFile()) throw new GuardError('patterns', `${what} must be a regular file, not a link`);
  let real;
  let realCommon;
  try {
    real = realpathSync(file);
    realCommon = realpathSync(commonDir);
  } catch {
    throw new GuardError('patterns', `${what} cannot be resolved`);
  }
  const rel = path.relative(realCommon, real);
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new GuardError('patterns', `${what} is not inside the Git common directory`);
  try {
    return readFileSync(file);
  } catch {
    throw new GuardError('patterns', `${what} cannot be read`);
  }
}

/** @param {string} commonDir absolute path of the Git common directory */
export function loadPatterns(commonDir) {
  const dir = path.join(commonDir, PATTERNS_DIR);
  const dirStat = lstatOrThrow(dir, `the directory ${where('')}`);
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) throw new GuardError('patterns', `${where('')} must be a real directory`);
  const file = path.join(dir, PATTERNS_FILE);
  const digestFile = path.join(dir, DIGEST_FILE);
  const bytes = regularFileBytes(file, `the patterns file ${where(PATTERNS_FILE)}`, commonDir);
  const patterns = parsePatternsBytes(bytes);
  const digestText = regularFileBytes(digestFile, `the digest file ${where(DIGEST_FILE)}`, commonDir).toString('latin1');
  const m = /^([0-9a-f]{64}) {2}forbidden\.txt\n$/.exec(digestText);
  if (m === null) throw new GuardError('patterns', 'the digest file does not have the expected format');
  const digest = createHash('sha256').update(bytes).digest('hex');
  if (digest !== m[1]) throw new GuardError('patterns', 'the patterns file does not match its digest (it was changed or re-saved)');
  return { patterns, variants: buildVariants(patterns), digest, file };
}

/** Writes a new patterns file and its digest (maintenance command). Patterns are given as UTF-8 text, one per line, and never echoed. */
export function writePatterns(commonDir, patternsText, { replace = false } = {}) {
  const lines = patternsText.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const bytes = Buffer.from(`${PATTERNS_HEADER}\n${lines.join('\n')}\n`, 'utf8');
  parsePatternsBytes(bytes); // the same strict validation the guard applies when it loads the file
  const dir = path.join(commonDir, PATTERNS_DIR);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const dirStat = lstatOrThrow(dir, `the directory ${where('')}`);
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) throw new GuardError('patterns', `${where('')} must be a real directory`);
  const file = path.join(dir, PATTERNS_FILE);
  const digestFile = path.join(dir, DIGEST_FILE);
  if (!replace) {
    for (const f of [file, digestFile]) {
      try {
        lstatSync(f);
        throw new GuardError('patterns', 'the patterns file already exists; use --replace to overwrite it');
      } catch (e) {
        if (e instanceof GuardError) throw e;
      }
    }
  }
  const digest = createHash('sha256').update(bytes).digest('hex');
  for (const [target, content] of [
    [file, bytes],
    [digestFile, Buffer.from(`${digest}  forbidden.txt\n`, 'latin1')],
  ]) {
    const tmp = `${target}.${String(process.pid)}.tmp`;
    writeFileSync(tmp, content, { flag: 'w', mode: 0o600 });
    renameSync(tmp, target);
  }
  return loadPatterns(commonDir); // verify what was written, with the same code path the hook uses
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Byte scanning
// ---------------------------------------------------------------------------------------------------------------------------------------------

/**
 * Incremental matcher: feed chunks in order; a pattern split across two chunks is still found (a tail of maxLength-1 bytes is kept). Two streams are
 * searched in parallel — the raw bytes and the same bytes with every NUL removed — so UTF-16 and UTF-32 text is found without decoding anything.
 */
export class StreamScanner {
  /** @param {{index:number, bytes:Buffer}[]} variants */
  constructor(variants) {
    this.variants = variants;
    this.keep = Math.max(...variants.map((v) => v.bytes.length)) - 1;
    this.rawTail = Buffer.alloc(0);
    this.stripTail = Buffer.alloc(0);
    this.found = new Set();
    this.total = new Set(variants.map((v) => v.index)).size;
  }

  #search(chunk, tailKey) {
    const tail = this[tailKey];
    const hay = tail.length > 0 ? Buffer.concat([tail, chunk]) : chunk;
    for (const v of this.variants) {
      if (!this.found.has(v.index) && hay.indexOf(v.bytes) !== -1) this.found.add(v.index);
    }
    this[tailKey] = Buffer.from(hay.subarray(Math.max(0, hay.length - this.keep)));
  }

  /** @param {Uint8Array} chunk */
  push(chunk) {
    if (this.found.size === this.total || chunk.length === 0) return;
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    this.#search(buf, 'rawTail');
    this.#search(buf.includes(0) ? Buffer.from(buf.filter((b) => b !== 0)) : buf, 'stripTail');
  }

  matched() {
    return [...this.found].sort((a, b) => a - b);
  }
}

/** @returns {number[]} pattern indexes found in a whole buffer */
export function scanBuffer(variants, buf) {
  const s = new StreamScanner(variants);
  s.push(buf);
  return s.matched();
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Git plumbing
// ---------------------------------------------------------------------------------------------------------------------------------------------

const activeChildren = new Set();
/** Used by the signal handlers of the CLI: ends every git child that is still running. */
export function killAllChildren() {
  for (const c of activeChildren) {
    try {
      c.kill();
    } catch {
      /* already gone */
    }
  }
}

function gitEnv() {
  // Replacement objects would show a different content from the one a push sends (pack-objects ignores them), so they are disabled for every command.
  return { ...process.env, GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0' };
}

function gitSync(cwd, args, { allowFail = false } = {}) {
  const r = spawnSync('git', args, { cwd, env: gitEnv(), maxBuffer: 256 * 1024 * 1024, windowsHide: true });
  if (r.error !== undefined && r.error !== null) {
    throw new GuardError(r.error.code === 'ENOENT' ? 'git-unavailable' : 'git-failed', `cannot run git (${r.error.code ?? 'error'})`);
  }
  if (r.status !== 0 && !allowFail) throw new GuardError('git-failed', `git ${args[0]} failed (exit ${String(r.status)})`);
  return r;
}

/** @returns {string} the absolute Git common directory (shared by the main worktree, linked worktrees and bare clones) */
export function resolveCommonDir(cwd) {
  const out = gitSync(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir']).stdout.toString('utf8').trim();
  if (out === '' || out.includes('\0') || !path.isAbsolute(out)) throw new GuardError('git-failed', 'git did not return an absolute common directory');
  return path.resolve(out);
}

export function objectFormat(cwd) {
  const fmt = gitSync(cwd, ['rev-parse', '--show-object-format']).stdout.toString('utf8').trim();
  if (fmt === 'sha1') return { hexLen: 40, rawLen: 20 };
  if (fmt === 'sha256') return { hexLen: 64, rawLen: 32 };
  throw new GuardError('git-failed', 'unknown object format');
}

/** Returns the object type, or null when the object does not exist. */
function catType(cwd, oid) {
  const r = gitSync(cwd, ['cat-file', '-t', oid], { allowFail: true });
  return r.status === 0 ? r.stdout.toString('utf8').trim() : null;
}

class Reader {
  constructor(stream) {
    this.it = stream[Symbol.asyncIterator]();
    this.buf = Buffer.alloc(0);
    this.done = false;
  }

  async fill() {
    if (this.done) return false;
    const r = await this.it.next();
    if (r.done === true) {
      this.done = true;
      return false;
    }
    this.buf = this.buf.length > 0 ? Buffer.concat([this.buf, r.value]) : r.value;
    return true;
  }

  /** @returns {Promise<Buffer|null>} a line without its LF; null at a clean end of output */
  async readLineOrEof() {
    for (;;) {
      const i = this.buf.indexOf(0x0a);
      if (i >= 0) {
        const line = this.buf.subarray(0, i);
        this.buf = this.buf.subarray(i + 1);
        return line;
      }
      if (!(await this.fill())) {
        if (this.buf.length === 0) return null;
        throw new GuardError('bad-object', 'git output ended in the middle of a line');
      }
    }
  }

  async readLine() {
    const l = await this.readLineOrEof();
    if (l === null) throw new GuardError('bad-object', 'git output ended unexpectedly');
    return l;
  }

  async readExact(n, onChunk) {
    let left = n;
    while (left > 0) {
      if (this.buf.length === 0 && !(await this.fill())) throw new GuardError('bad-object', 'git output ended inside an object');
      const take = Math.min(left, this.buf.length);
      onChunk(this.buf.subarray(0, take));
      this.buf = this.buf.subarray(take);
      left -= take;
    }
  }
}

function spawnTracked(ctx, args) {
  const child = spawn('git', args, { cwd: ctx.cwd, env: gitEnv(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  child.spawnError = null;
  child.on('error', (e) => {
    child.spawnError = e;
  });
  child.stdin.on('error', () => undefined); // a closed pipe surfaces as a read error below
  child.stderr.resume(); // git's own messages can contain paths: they are discarded, never shown
  activeChildren.add(child);
  ctx.children.add(child);
  child.on('close', () => {
    activeChildren.delete(child);
    ctx.children.delete(child);
  });
  return child;
}

function exitCode(child) {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve(child.exitCode ?? -1); // ended by a signal: never 0
      return;
    }
    child.once('close', (code) => resolve(code ?? -1));
    child.once('error', () => resolve(-1));
  });
}

function mapChildFailure(ctx, error) {
  if (ctx.abortReason !== null) return new GuardError('limit', ctx.abortReason);
  if (error instanceof GuardError) return error;
  return new GuardError('git-failed', 'a git process failed while the objects were being read');
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------------------------------------------------------------------------

/**
 * Parses the stdin of a pre-push hook: one line `<local ref> <local sha> <remote ref> <remote sha>` per ref. Anything else is rejected.
 * @param {Buffer} input
 * @returns {{localRef:string, localSha:string, remoteRef:string, remoteSha:string, deletion:boolean, rawLine:Buffer|null}[]}
 */
export function parseUpdates(input, hexLen) {
  const shaRe = new RegExp(`^[0-9a-f]{${String(hexLen)}}$`);
  const updates = [];
  let start = 0;
  while (start < input.length) {
    let end = input.indexOf(0x0a, start);
    if (end === -1) throw new GuardError('bad-input', 'the last line of the push description has no line feed');
    const raw = input.subarray(start, end);
    start = end + 1;
    if (raw.includes(0x0d) || raw.includes(0x00)) throw new GuardError('bad-input', `line ${String(updates.length + 1)} of the push description contains an invalid character`);
    const fields = raw.toString('utf8').split(' ');
    if (fields.length !== 4) throw new GuardError('bad-input', `line ${String(updates.length + 1)} of the push description does not have 4 fields`);
    const [localRef, localSha, remoteRef, remoteSha] = fields;
    if (!shaRe.test(localSha) || !shaRe.test(remoteSha)) throw new GuardError('bad-input', `line ${String(updates.length + 1)} of the push description has an invalid object name`);
    if (localRef === '' || remoteRef === '') throw new GuardError('bad-input', `line ${String(updates.length + 1)} of the push description has an empty ref name`);
    const deletion = isZeroSha(localSha);
    if (deletion && (localRef !== '(delete)' || isZeroSha(remoteSha))) throw new GuardError('bad-input', `line ${String(updates.length + 1)} is not a valid deletion`);
    if (!deletion && localRef === '(delete)') throw new GuardError('bad-input', `line ${String(updates.length + 1)} is not a valid ref update`);
    updates.push({ localRef, localSha, remoteRef, remoteSha, deletion, rawLine: Buffer.from(raw) });
  }
  return updates;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Object inspection
// ---------------------------------------------------------------------------------------------------------------------------------------------

/** True when a raw tree object contains a gitlink (mode 160000): a pointer to a commit of another repository, which cannot be inspected from here. */
export function treeHasGitlink(tree, rawLen) {
  let i = 0;
  while (i < tree.length) {
    const sp = tree.indexOf(0x20, i);
    const nul = sp === -1 ? -1 : tree.indexOf(0x00, sp + 1);
    if (sp === -1 || nul === -1 || nul + 1 + rawLen > tree.length) throw new GuardError('bad-object', 'a tree object is malformed');
    if (tree.toString('latin1', i, sp) === '160000') return true;
    i = nul + 1 + rawLen;
  }
  return false;
}

async function inspectObject(ctx, batch, oid) {
  if (ctx.deadline <= Date.now()) {
    ctx.abort('the time limit was exceeded');
    throw new GuardError('limit', ctx.abortReason);
  }
  batch.child.stdin.write(`${oid}\n`);
  const header = (await batch.reader.readLine()).toString('latin1');
  const m = /^([0-9a-f]+) (blob|tree|commit|tag) (\d+)$/.exec(header);
  if (m === null || m[1] !== oid) throw new GuardError('bad-object', 'an object is missing or cannot be read');
  const [, , type, sizeText] = m;
  const size = Number(sizeText);
  if (ctx.bytes + size > ctx.limits.maxBytes) {
    ctx.abort('the byte limit was exceeded');
    throw new GuardError('limit', ctx.abortReason);
  }
  ctx.bytes += size;
  const scanner = new StreamScanner(ctx.variants);
  const parts = [];
  await batch.reader.readExact(size, (chunk) => {
    scanner.push(chunk);
    if (type !== 'blob') parts.push(Buffer.from(chunk));
  });
  let last = -1;
  await batch.reader.readExact(1, (chunk) => {
    last = chunk[0];
  });
  if (last !== 0x0a) throw new GuardError('bad-object', 'git returned a malformed object');
  const gitlink = type === 'tree' ? treeHasGitlink(Buffer.concat(parts), ctx.rawLen) : false;
  return { type, patterns: scanner.matched(), gitlink };
}

async function listObjects(ctx, tips, frontier) {
  const args = ['rev-list', '--objects', ...tips];
  if (frontier.length > 0) args.push('--not', ...frontier);
  const child = spawnTracked(ctx, args);
  const reader = new Reader(child.stdout);
  const oids = new Set();
  try {
    for (;;) {
      const line = await reader.readLineOrEof();
      if (line === null) break;
      const mm = /^([0-9a-f]+)(?: .*)?$/s.exec(line.toString('latin1'));
      if (mm === null || mm[1].length !== ctx.hexLen) throw new GuardError('bad-object', 'rev-list returned an unexpected line');
      oids.add(mm[1]);
      if (oids.size > ctx.limits.maxObjects) {
        ctx.abort('the object-count limit was exceeded');
        throw new GuardError('limit', ctx.abortReason);
      }
    }
  } catch (e) {
    throw mapChildFailure(ctx, e);
  }
  const code = await exitCode(child);
  if (child.spawnError !== null) throw new GuardError(child.spawnError.code === 'ENOENT' ? 'git-unavailable' : 'git-failed', 'cannot run git');
  if (code !== 0) throw mapChildFailure(ctx, new GuardError('git-failed', 'git rev-list could not compute the objects to publish'));
  return [...oids];
}

/** Follows an annotated-tag chain to its first non-tag target. Every link must resolve; a loop or an overlong chain is rejected. */
function peelTagChain(ctx, oid) {
  let cur = oid;
  for (let depth = 0; depth < MAX_TAG_DEPTH; depth += 1) {
    const type = catType(ctx.cwd, cur);
    if (type === null) throw new GuardError('bad-object', 'a tag points at an object that is not available');
    if (type !== 'tag') return cur;
    const body = gitSync(ctx.cwd, ['cat-file', 'tag', cur]).stdout.toString('latin1');
    const m = /^object ([0-9a-f]+)\n/.exec(body);
    if (m === null || m[1].length !== ctx.hexLen) throw new GuardError('bad-object', 'a tag object is malformed');
    cur = m[1];
  }
  throw new GuardError('bad-object', 'a tag chain is too deep');
}

function fastForwardProblem(ctx, u, localType) {
  if (localType !== 'commit') return 'not-a-commit';
  if (catType(ctx.cwd, u.remoteSha) === null) return 'cannot-verify';
  const r = gitSync(ctx.cwd, ['merge-base', '--is-ancestor', u.remoteSha, u.localSha], { allowFail: true });
  if (r.status === 0) return null;
  return r.status === 1 ? 'non-fast-forward' : 'cannot-verify';
}

async function inspectUpdate(ctx, batch, u, index) {
  const result = { index, findings: [], notes: [] };
  const refMatches = scanBuffer(ctx.variants, u.rawLine ?? Buffer.alloc(0));
  if (refMatches.length > 0) result.findings.push({ kind: 'ref', patterns: refMatches });
  if (u.deletion) return result; // a deletion sends no object
  const localType = catType(ctx.cwd, u.localSha);
  if (localType === null) throw new GuardError('bad-input', `the local object of update ${String(index + 1)} does not exist`);
  if (!['commit', 'tag', 'tree', 'blob'].includes(localType)) throw new GuardError('bad-input', `the local object of update ${String(index + 1)} has an unsupported type`);
  if (u.remoteRef === PROTECTED_BRANCH && !isZeroSha(u.remoteSha)) {
    const problem = fastForwardProblem(ctx, u, localType);
    if (problem !== null) result.findings.push({ kind: 'policy', code: problem });
  }
  let frontier = [];
  if (u.frontier !== undefined) {
    frontier = u.frontier;
  } else if (!isZeroSha(u.remoteSha)) {
    if (catType(ctx.cwd, u.remoteSha) !== null) frontier = [u.remoteSha];
    else result.notes.push('remote-tip-unknown-locally');
  }
  const tips = [u.localSha];
  if (localType === 'tag') tips.push(peelTagChain(ctx, u.localSha));
  const oids = await listObjects(ctx, tips, frontier);
  for (const oid of oids) {
    let r = ctx.results.get(oid);
    if (r === undefined) {
      if (ctx.results.size >= ctx.limits.maxObjects) {
        ctx.abort('the object-count limit was exceeded');
        throw new GuardError('limit', ctx.abortReason);
      }
      try {
        r = await inspectObject(ctx, batch, oid);
      } catch (e) {
        throw mapChildFailure(ctx, e);
      }
      ctx.results.set(oid, r);
    }
    if (r.patterns.length > 0) result.findings.push({ kind: 'object', oid, type: r.type, patterns: r.patterns });
    if (r.gitlink) result.findings.push({ kind: 'gitlink', oid, type: r.type, patterns: [] });
    if (result.findings.length >= MAX_FINDINGS_PER_UPDATE) {
      result.notes.push('findings-truncated');
      break;
    }
  }
  return result;
}

/**
 * Inspects every update. Throws GuardError when the check cannot be completed (the caller must reject); otherwise returns the findings.
 * @param {ReturnType<typeof parseUpdates>} updates
 * @param {{cwd:string, patterns:ReturnType<typeof loadPatterns>, limits?:{maxBytes:number,maxObjects:number,maxMillis:number}}} options
 */
export async function inspectUpdates(updates, options) {
  const limits = { ...LIMITS, ...(options.limits ?? {}) };
  const fmt = objectFormat(options.cwd);
  const ctx = {
    cwd: options.cwd,
    variants: options.patterns.variants,
    limits,
    hexLen: fmt.hexLen,
    rawLen: fmt.rawLen,
    results: new Map(),
    bytes: 0,
    children: new Set(),
    abortReason: null,
    deadline: Date.now() + limits.maxMillis,
    abort(reason) {
      if (ctx.abortReason === null) ctx.abortReason = reason;
      for (const c of ctx.children) {
        try {
          c.kill();
        } catch {
          /* already gone */
        }
      }
    },
  };
  const timer = setTimeout(() => ctx.abort('the time limit was exceeded'), Math.max(0, limits.maxMillis));
  timer.unref();
  const batchChild = spawnTracked(ctx, ['cat-file', '--batch']);
  const batch = { child: batchChild, reader: new Reader(batchChild.stdout) };
  try {
    const results = [];
    for (const [i, u] of updates.entries()) results.push(await inspectUpdate(ctx, batch, u, i));
    batchChild.stdin.end();
    const code = await exitCode(batchChild);
    if (batchChild.spawnError !== null) throw new GuardError(batchChild.spawnError.code === 'ENOENT' ? 'git-unavailable' : 'git-failed', 'cannot run git');
    if (code !== 0) throw new GuardError('git-failed', 'git cat-file ended with an error');
    const rejected = results.some((r) => r.findings.length > 0);
    return { ok: !rejected, updates: results, stats: { objects: ctx.results.size, bytes: ctx.bytes } };
  } catch (e) {
    if (ctx.abortReason !== null) throw new GuardError('limit', ctx.abortReason);
    if (batchChild.spawnError !== null) throw new GuardError(batchChild.spawnError.code === 'ENOENT' ? 'git-unavailable' : 'git-failed', 'cannot run git');
    throw e;
  } finally {
    clearTimeout(timer);
    ctx.abort(ctx.abortReason ?? 'finished'); // ends any child still running; the reason is only kept when it was a real limit
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Reporting (no pattern, no path, no git output ever appears here)
// ---------------------------------------------------------------------------------------------------------------------------------------------

const HINTS = {
  'git-unavailable': 'Make sure `git` is installed and on the PATH, then push again.',
  'git-failed': 'Run `pnpm privacy-guard:audit -- --tip <ref>` locally to see whether the repository can be inspected; fix the repository (or fetch the missing objects) and push again.',
  'bad-input': 'Git described the push in an unexpected way. Do not bypass the check; report this.',
  'bad-object': 'An object could not be read. Check the repository (`git fsck`) and fetch any missing objects, then push again.',
  patterns: 'Re-create the patterns with `node tools/privacy-guard/cli.mjs init-patterns --replace` (see tools/privacy-guard/README.md). The protected strings are not stored in the repository.',
  limit: 'The check did not finish within the approved limits, so nothing was sent. Publish fewer commits per push or ask for the limits to be reviewed.',
};

/** @returns {string[]} lines for stderr/stdout */
export function formatErrorReport(error, { mode }) {
  const code = error instanceof GuardError ? error.code : 'internal';
  const msg = error instanceof GuardError ? error.message : 'unexpected internal error';
  const lines = [`privacy-guard: the check could not be completed (${code}): ${msg}.`];
  lines.push(mode === 'audit' ? 'Result: NOT VERIFIED.' : mode === 'tool' ? 'The command did not complete; nothing was changed.' : 'The push was REJECTED and nothing was sent.');
  lines.push(HINTS[code] ?? 'Do not bypass the check; report this.');
  return lines;
}

export function formatResultReport(result, updates, { mode }) {
  const lines = [];
  if (result.ok) {
    lines.push(mode === 'audit' ? 'privacy-guard: CLEAN — no protected content found.' : 'privacy-guard: no protected content found; the push may continue.');
    lines.push(`(${String(result.stats.objects)} object(s), ${String(result.stats.bytes)} byte(s) inspected)`);
    return lines;
  }
  lines.push(mode === 'audit' ? 'privacy-guard: FINDINGS — protected content or a refused update was found.' : 'privacy-guard: the push was REJECTED and nothing was sent.');
  for (const r of result.updates) {
    if (r.findings.length === 0) continue;
    lines.push(`  update ${String(r.index + 1)} of ${String(updates.length)}:`);
    for (const f of r.findings.slice(0, 20)) {
      if (f.kind === 'policy') {
        lines.push(`    ${f.code === 'non-fast-forward' ? 'non-fast-forward update of the protected branch is not allowed' : f.code === 'not-a-commit' ? 'the protected branch can only be updated with a commit' : 'the update of the protected branch cannot be verified as a fast-forward'} (${PROTECTED_BRANCH})`);
      } else if (f.kind === 'ref') {
        lines.push(`    a ref name matches protected pattern(s) #${f.patterns.join(', #')}`);
      } else if (f.kind === 'gitlink') {
        lines.push(`    ${f.type} ${f.oid.slice(0, 12)} contains a gitlink (submodule pointer), which cannot be inspected`);
      } else {
        lines.push(`    ${f.type} ${f.oid.slice(0, 12)} matches protected pattern(s) #${f.patterns.join(', #')}`);
      }
    }
    if (r.findings.length > 20) lines.push(`    … and ${String(r.findings.length - 20)} more`);
  }
  if (result.updates.some((r) => r.findings.some((f) => f.kind === 'object' || f.kind === 'gitlink'))) {
    lines.push('Locate an object locally with `git log --all --find-object=<id>`; remove the content (this needs a history change if it is already committed) before publishing.');
  }
  if (result.updates.some((r) => r.findings.some((f) => f.kind === 'policy'))) {
    lines.push('A non-fast-forward update of the protected branch is refused on purpose; integrate the remote work first (there is no switch to override it).');
  }
  return lines;
}

export { isZeroSha, gitSync, catType };
