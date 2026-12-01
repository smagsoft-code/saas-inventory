// Unit tests of the privacy-guard engine (no repository needed). Synthetic tokens only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import {
  buildVariants,
  formatErrorReport,
  formatResultReport,
  GuardError,
  LIMITS,
  parsePatternsBytes,
  parseUpdates,
  PATTERNS_HEADER,
  scanBuffer,
  StreamScanner,
  treeHasGitlink,
} from './guard.mjs';
import { cleanup, TOKEN_ASCII, TOKEN_NONASCII, TOOL_DIR, ZERO } from './test-helpers.mjs';

after(cleanup); // the helpers create a temporary git configuration directory when they are imported

const file = (...lines) => Buffer.from(`${[PATTERNS_HEADER, ...lines].join('\n')}\n`, 'utf8');
const code = (fn) => {
  try {
    fn();
  } catch (e) {
    return e instanceof GuardError ? e.code : `other:${String(e)}`;
  }
  return 'no-error';
};

describe('patterns file format (a damaged file must fail LOUDLY, never silently stop matching)', () => {
  it('accepts a well-formed file', () => {
    assert.deepEqual(parsePatternsBytes(file(TOKEN_ASCII, TOKEN_NONASCII)), [TOKEN_ASCII, TOKEN_NONASCII]);
  });

  for (const [name, bytes] of [
    ['empty file', Buffer.alloc(0)],
    ['UTF-8 byte-order mark', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), file(TOKEN_ASCII)])],
    ['CRLF line endings', Buffer.from(`${PATTERNS_HEADER}\r\n${TOKEN_ASCII}\r\n`)],
    ['NUL byte', Buffer.concat([file(TOKEN_ASCII), Buffer.from([0])])],
    ['invalid UTF-8', Buffer.concat([Buffer.from(`${PATTERNS_HEADER}\n`), Buffer.from([0xff, 0xfe, 0x41, 0x42, 0x43, 0x44, 0x0a])])],
    ['no final line feed', Buffer.from(`${PATTERNS_HEADER}\n${TOKEN_ASCII}`)],
    ['missing header', Buffer.from(`${TOKEN_ASCII}\n`)],
    ['wrong header version', Buffer.from(`# privacy-guard patterns v2\n${TOKEN_ASCII}\n`)],
    ['header only (no pattern)', file()],
    ['an empty line (would match everything)', file(TOKEN_ASCII, '', TOKEN_NONASCII)],
    ['an extra comment line', file(TOKEN_ASCII, '# note')],
    ['leading whitespace', file(` ${TOKEN_ASCII}`)],
    ['trailing whitespace', file(`${TOKEN_ASCII} `)],
    ['a pattern shorter than 4 bytes', file('abc')],
    ['a duplicate pattern', file(TOKEN_ASCII, TOKEN_ASCII)],
    ['more than 64 patterns', file(...Array.from({ length: 65 }, (_, i) => `PATTERN-${String(i).padStart(3, '0')}`))],
    ['larger than 64 KiB', Buffer.concat([file(TOKEN_ASCII), Buffer.alloc(70 * 1024, 0x41)])],
  ]) {
    it(`rejects: ${name}`, () => assert.equal(code(() => parsePatternsBytes(bytes)), 'patterns'));
  }
});

describe('byte variants of a pattern (the SAME approved string in other encodings, not new patterns)', () => {
  it('an ASCII pattern has one variant; a Latin-1 pattern also has its Latin-1 bytes; a wider character has only UTF-8', () => {
    assert.equal(buildVariants([TOKEN_ASCII]).length, 1);
    const v = buildVariants([TOKEN_NONASCII]);
    assert.equal(v.length, 2);
    assert.deepEqual(v[1].bytes, Buffer.from(TOKEN_NONASCII, 'latin1'));
    assert.equal(buildVariants(['Ł-SYN-GAMMA']).length, 1);
  });
});

describe('StreamScanner', () => {
  const variants = buildVariants([TOKEN_ASCII, TOKEN_NONASCII]);
  const haystacks = {
    'UTF-8 ASCII token': Buffer.from(`aaaa ${TOKEN_ASCII} bbbb`),
    'UTF-8 non-ASCII token': Buffer.from(`aaaa ${TOKEN_NONASCII} bbbb`),
    'Latin-1 non-ASCII token': Buffer.from(`aaaa ${TOKEN_NONASCII} bbbb`, 'latin1'),
    'UTF-16LE ASCII token': Buffer.from(`aaaa ${TOKEN_ASCII} bbbb`, 'utf16le'),
    'UTF-16LE non-ASCII token': Buffer.from(`aaaa ${TOKEN_NONASCII} bbbb`, 'utf16le'),
    'UTF-16BE non-ASCII token': Buffer.from(`aaaa ${TOKEN_NONASCII} bbbb`, 'utf16le').swap16(),
  };

  for (const [name, hay] of Object.entries(haystacks)) {
    it(`finds the ${name} however the stream is cut into chunks`, () => {
      for (let i = 1; i < hay.length; i += 1) {
        const s = new StreamScanner(variants);
        s.push(hay.subarray(0, i));
        s.push(hay.subarray(i));
        assert.equal(s.matched().length, 1, `split at ${String(i)}`);
      }
      for (let i = 1; i < hay.length - 1; i += 3) {
        for (let j = i + 1; j < hay.length; j += 2) {
          const s = new StreamScanner(variants);
          s.push(hay.subarray(0, i));
          s.push(hay.subarray(i, j));
          s.push(hay.subarray(j));
          assert.equal(s.matched().length, 1, `splits at ${String(i)} and ${String(j)}`);
        }
      }
    });
  }

  it('reports the 1-based index of the pattern that matched', () => {
    assert.deepEqual(scanBuffer(variants, Buffer.from(`x ${TOKEN_NONASCII}`)), [2]);
    assert.deepEqual(scanBuffer(variants, Buffer.from(`${TOKEN_ASCII} ${TOKEN_NONASCII}`)), [1, 2]);
  });

  it('does NOT match near-misses: other case, a prefix, the ASCII-folded form of an accented pattern, generic names', () => {
    for (const text of [TOKEN_ASCII.toLowerCase(), TOKEN_ASCII.slice(0, -1), 'NU-SYN-BETA', 'Hector', 'hector@example.test', 'HECTOR~1', 'ZQX SYN ALPHA']) {
      assert.deepEqual(scanBuffer(variants, Buffer.from(`before ${text} after`)), [], text);
    }
  });

  it('an empty chunk and an empty buffer match nothing', () => {
    assert.deepEqual(scanBuffer(variants, Buffer.alloc(0)), []);
  });
});

describe('stdin of the pre-push hook', () => {
  const sha = (c) => c.repeat(40);
  const ok = (line) => parseUpdates(Buffer.from(`${line}\n`), 40);

  it('parses updates, creations, deletions and several refs', () => {
    const u = parseUpdates(Buffer.from(`refs/heads/a ${sha('a')} refs/heads/a ${sha('b')}\nrefs/heads/n ${sha('c')} refs/heads/n ${ZERO}\n(delete) ${ZERO} refs/heads/z ${sha('d')}\n`), 40);
    assert.equal(u.length, 3);
    assert.deepEqual(u.map((x) => x.deletion), [false, false, true]);
  });

  it('empty input is an empty push', () => assert.deepEqual(parseUpdates(Buffer.alloc(0), 40), []));

  for (const [name, line] of [
    ['3 fields', `refs/heads/a ${sha('a')} refs/heads/a`],
    ['5 fields', `refs/heads/a ${sha('a')} refs/heads/a ${sha('b')} extra`],
    ['a non-hex object name', `refs/heads/a ${'z'.repeat(40)} refs/heads/a ${sha('b')}`],
    ['an object name of the wrong length', `refs/heads/a ${'a'.repeat(39)} refs/heads/a ${sha('b')}`],
    ['an uppercase object name', `refs/heads/a ${'A'.repeat(40)} refs/heads/a ${sha('b')}`],
    ['an empty ref name', ` ${sha('a')} refs/heads/a ${sha('b')}`],
    ['a null local object with a normal ref name', `refs/heads/a ${ZERO} refs/heads/a ${sha('b')}`],
    ['a deletion with a null remote object', `(delete) ${ZERO} refs/heads/a ${ZERO}`],
    ['"(delete)" with a real object', `(delete) ${sha('a')} refs/heads/a ${sha('b')}`],
    ['a carriage return', `refs/heads/a ${sha('a')} refs/heads/a ${sha('b')}\r`],
  ]) {
    it(`rejects: ${name}`, () => assert.equal(code(() => ok(line)), 'bad-input'));
  }

  it('rejects a last line without a line feed', () => {
    assert.equal(code(() => parseUpdates(Buffer.from(`refs/heads/a ${sha('a')} refs/heads/a ${sha('b')}`), 40)), 'bad-input');
  });

  it('understands the 64-character object names of a SHA-256 repository', () => {
    const s = 'a'.repeat(64);
    assert.equal(parseUpdates(Buffer.from(`refs/heads/a ${s} refs/heads/a ${'0'.repeat(64)}\n`), 64).length, 1);
    assert.equal(code(() => parseUpdates(Buffer.from(`refs/heads/a ${s} refs/heads/a ${'0'.repeat(40)}\n`), 64)), 'bad-input');
  });
});

describe('gitlinks', () => {
  const entry = (mode, name, id) => Buffer.concat([Buffer.from(`${mode} ${name}\0`), id]);
  it('detects a submodule pointer (mode 160000) and ignores ordinary entries', () => {
    const id = Buffer.alloc(20, 7);
    assert.equal(treeHasGitlink(Buffer.concat([entry('100644', 'a.txt', id), entry('40000', 'dir', id)]), 20), false);
    assert.equal(treeHasGitlink(Buffer.concat([entry('100644', 'a.txt', id), entry('160000', 'sub', id)]), 20), true);
    assert.equal(treeHasGitlink(Buffer.alloc(0), 20), false);
  });
  it('rejects a malformed tree instead of guessing (SHA-256 ids are 32 bytes)', () => {
    assert.equal(code(() => treeHasGitlink(Buffer.from('100644 a.txt\0short'), 20)), 'bad-object');
    assert.equal(code(() => treeHasGitlink(entry('100644', 'a.txt', Buffer.alloc(20)), 32)), 'bad-object');
  });
});

describe('reports never reveal a protected string, a path or git output', () => {
  const result = {
    ok: false,
    stats: { objects: 3, bytes: 100 },
    updates: [
      {
        index: 0,
        findings: [
          { kind: 'object', oid: 'a'.repeat(40), type: 'blob', patterns: [1, 2] },
          { kind: 'ref', patterns: [1] },
          { kind: 'gitlink', oid: 'b'.repeat(40), type: 'tree', patterns: [] },
          { kind: 'policy', code: 'non-fast-forward' },
        ],
        notes: [],
      },
    ],
  };
  it('the finding report names object ids, types and pattern INDEXES only', () => {
    const text = formatResultReport(result, [{}], { mode: 'pre-push' }).join('\n');
    assert.match(text, /REJECTED/);
    assert.match(text, /pattern\(s\) #1, #2/);
    assert.equal(text.includes(TOKEN_ASCII), false);
  });
  it('an error report states that the push was rejected and gives a recovery hint', () => {
    for (const c of ['git-unavailable', 'git-failed', 'bad-input', 'bad-object', 'patterns', 'limit']) {
      const text = formatErrorReport(new GuardError(c, 'something failed'), { mode: 'pre-push' }).join('\n');
      assert.match(text, /REJECTED/);
      assert.ok(text.split('\n').length >= 3, c);
    }
    assert.match(formatErrorReport(new Error('boom'), { mode: 'pre-push' }).join('\n'), /internal/);
  });
});

describe('approved limits and the absence of any switch', () => {
  it('limits are exactly 500 MB, 200 000 objects and 10 minutes, and cannot be changed', () => {
    assert.deepEqual({ ...LIMITS }, { maxBytes: 500 * 1024 * 1024, maxObjects: 200_000, maxMillis: 600_000 });
    assert.equal(Object.isFrozen(LIMITS), true);
  });
  it('no environment variable can raise a limit, switch the checks off or allow a non-fast-forward: the only environment read is the one that SETS git variables', () => {
    const guard = readFileSync(path.join(TOOL_DIR, 'guard.mjs'), 'utf8');
    const cli = readFileSync(path.join(TOOL_DIR, 'cli.mjs'), 'utf8');
    assert.equal((cli.match(/process\.env/g) ?? []).length, 0);
    assert.deepEqual(guard.match(/process\.env[^\n]*/g), ['process.env, GIT_NO_REPLACE_OBJECTS: \'1\', GIT_TERMINAL_PROMPT: \'0\' };']);
  });
  it('the shim does not read any switch either', () => {
    const shim = readFileSync(path.join(TOOL_DIR, '..', '..', '.githooks', 'pre-push'), 'utf8');
    assert.equal(/\$\{?[A-Z_]{4,}\}?/.test(shim.replace(/\$\{?(?:PATH)\}?/g, '')), false);
  });
});
