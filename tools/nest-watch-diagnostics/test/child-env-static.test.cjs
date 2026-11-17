'use strict';
// Static check over the test sources: every test that launches a real child process passes `env: childEnv(...)` (test/helpers.cjs), which drops NODE_OPTIONS, NODE_V8_COVERAGE and every NEST_WATCH_DIAG_*
// variable of the operator. Reads source files only; starts nothing.
//
// How: each file is first MASKED (comments, string contents, template literals and regular expressions are blanked, positions kept), so that a launch API named in a comment, a string, a template or a regex
// is never a call. Then the names that really come from `require('node:child_process')` are collected (destructured, the whole module, or an inline `require(...).api(` call). Then every CALL of those
// names is found and checked on its OWN arguments, delimited by its own parentheses: a neighbouring call can never lend its `env`. Hand-made fake objects that only have methods with those names are not
// launches, because they are not bound to the real module.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const LAUNCH_APIS = ['spawnSync', 'spawn', 'exec', 'execFile', 'fork', 'execSync', 'execFileSync'];
const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'instanceof']);

/** the source with comments, string contents, template literals (and what is inside their `${}`) and regex literals replaced by spaces; line breaks and every other character keep their position */
function maskSource(src) {
  const n = src.length;
  const out = src.split('');
  const blank = (i) => {
    if (out[i] !== '\n' && out[i] !== '\r') out[i] = ' ';
  };
  let i = 0;
  let lastSig = '';
  let lastWord = '';

  function skipString(quote) {
    i += 1;
    while (i < n && src[i] !== quote && src[i] !== '\n') {
      if (src[i] === '\\') {
        blank(i);
        i += 1;
      }
      if (i < n) blank(i);
      i += 1;
    }
    if (i < n && src[i] === quote) i += 1;
  }
  function skipLineComment() {
    while (i < n && src[i] !== '\n') {
      blank(i);
      i += 1;
    }
  }
  function skipBlockComment() {
    blank(i);
    blank(i + 1);
    i += 2;
    while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
      blank(i);
      i += 1;
    }
    if (i < n) {
      blank(i);
      blank(i + 1);
      i += 2;
    }
  }
  function scanExpression() {
    let depth = 1;
    while (i < n && depth > 0) {
      const ch = src[i];
      if (ch === "'" || ch === '"') skipString(ch);
      else if (ch === '`') scanTemplate();
      else if (ch === '/' && src[i + 1] === '/') skipLineComment();
      else if (ch === '/' && src[i + 1] === '*') skipBlockComment();
      else {
        if (ch === '{') depth += 1;
        if (ch === '}') depth -= 1;
        blank(i);
        i += 1;
      }
    }
  }
  function scanTemplate() {
    i += 1;
    while (i < n) {
      const ch = src[i];
      if (ch === '\\') {
        blank(i);
        blank(i + 1);
        i += 2;
      } else if (ch === '`') {
        i += 1;
        return;
      } else if (ch === '$' && src[i + 1] === '{') {
        blank(i);
        blank(i + 1);
        i += 2;
        scanExpression();
      } else {
        blank(i);
        i += 1;
      }
    }
  }
  function scanRegex() {
    i += 1;
    let inClass = false;
    while (i < n && src[i] !== '\n') {
      const ch = src[i];
      if (ch === '\\') {
        blank(i);
        blank(i + 1);
        i += 2;
        continue;
      }
      if (ch === '[') inClass = true;
      else if (ch === ']') inClass = false;
      else if (ch === '/' && !inClass) {
        i += 1;
        return;
      }
      blank(i);
      i += 1;
    }
  }

  while (i < n) {
    const ch = src[i];
    if (ch === '/' && src[i + 1] === '/') skipLineComment();
    else if (ch === '/' && src[i + 1] === '*') skipBlockComment();
    else if (ch === "'" || ch === '"') {
      skipString(ch);
      lastSig = ch;
    } else if (ch === '`') {
      scanTemplate();
      lastSig = '`';
    } else if (ch === '/') {
      const regexAllowed = lastSig === '' || '(,=:[!&|?{};+-*%<>~^'.includes(lastSig) || (/[A-Za-z_$]/.test(lastSig) && REGEX_AFTER_WORD.has(lastWord));
      if (regexAllowed) {
        scanRegex();
        lastSig = ')';
      } else {
        lastSig = '/';
        i += 1;
      }
    } else if (/[A-Za-z0-9_$]/.test(ch)) {
      let j = i;
      while (j < n && /[A-Za-z0-9_$]/.test(src[j])) j += 1;
      lastWord = src.slice(i, j);
      lastSig = src[j - 1];
      i = j;
    } else {
      if (!/\s/.test(ch)) lastSig = ch;
      i += 1;
    }
  }
  return out.join('');
}

function matchingParen(masked, open) {
  let depth = 0;
  for (let k = open; k < masked.length; k += 1) {
    if (masked[k] === '(') depth += 1;
    else if (masked[k] === ')') {
      depth -= 1;
      if (depth === 0) return k;
    }
  }
  return -1;
}

/** every call, in `src`, of a launch API that comes from the real child_process module, with its own arguments */
function findLaunches(src) {
  const masked = maskSource(src);
  const direct = new Map();
  const modules = new Set();
  const sites = [];
  const lineOf = (index) => src.slice(0, index).split('\n').length;
  const record = (api, open) => {
    const close = matchingParen(masked, open);
    if (close < 0) return;
    if (/^\s*\{/.test(masked.slice(close + 1))) return; // `name(...) {` is a definition (a method or a function), not a call
    const args = masked.slice(open + 1, close);
    sites.push({ api, line: lineOf(open), hasChildEnv: /\benv\s*:\s*childEnv\s*\(/.test(args), hasCwd: /\bcwd\s*:/.test(args) });
  };

  const requireCall = /\brequire\s*\(\s*(['"])/g;
  let m;
  while ((m = requireCall.exec(masked))) {
    const quoteAt = m.index + m[0].length - 1;
    const closeQuote = masked.indexOf(m[1], quoteAt + 1);
    if (closeQuote < 0) continue;
    const moduleName = src.slice(quoteAt + 1, closeQuote);
    if (moduleName !== 'node:child_process' && moduleName !== 'child_process') continue;
    const before = masked.slice(Math.max(0, m.index - 400), m.index);
    const destructured = /(?:const|let|var)\s*\{([^{}]*)\}\s*=\s*$/.exec(before);
    const whole = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*$/.exec(before);
    if (destructured) {
      for (const part of destructured[1].split(',')) {
        const names = /^\s*([A-Za-z_$][\w$]*)\s*(?::\s*([A-Za-z_$][\w$]*))?\s*$/.exec(part);
        if (names && LAUNCH_APIS.includes(names[1])) direct.set(names[2] || names[1], names[1]);
      }
    } else if (whole) modules.add(whole[1]);
    else {
      const inline = /^\s*\)\s*\.\s*([A-Za-z_$][\w$]*)\s*\(/.exec(masked.slice(closeQuote + 1));
      if (inline && LAUNCH_APIS.includes(inline[1])) record(inline[1], closeQuote + 1 + inline[0].length - 1);
    }
  }
  for (const [local, api] of direct) {
    const call = new RegExp(`(?<![\\w$.])${local.replace(/\$/g, '\\$')}\\s*\\(`, 'g');
    while ((m = call.exec(masked))) {
      if (/function\s*\*?\s*$/.test(masked.slice(Math.max(0, m.index - 40), m.index))) continue;
      record(api, m.index + m[0].length - 1);
    }
  }
  for (const local of modules) {
    const call = new RegExp(`(?<![\\w$.])${local.replace(/\$/g, '\\$')}\\s*\\.\\s*(${LAUNCH_APIS.join('|')})\\s*\\(`, 'g');
    while ((m = call.exec(masked))) record(m[1], m.index + m[0].length - 1);
  }
  return sites.sort((a, b) => a.line - b.line);
}

const sample = (...lines) => lines.join('\n');

test('the analyzer: comments, strings, templates and regexes that NAME a launch are not launches', () => {
  const src = sample(
    "const { spawnSync } = require('node:child_process');",
    '// spawnSync(process.execPath, [], {}) in a comment',
    '/* spawnSync(x) in a block comment */',
    'const a = "spawnSync(process.execPath)";',
    "const b = 'spawnSync(process.execPath)';",
    'const c = `spawnSync(process.execPath) ${ "spawnSync(" } and a nested ${ `spawnSync(${1})` }`;',
    "const d = /spawnSync\\(process'/.test(a);",
    "const e = x / 2; const f = y / spawnSync;",
  );
  assert.deepEqual(findLaunches(src), []);
});

test('the analyzer: a real call is found with its OWN arguments, and a neighbour can never lend its env', () => {
  const src = sample(
    "const { spawnSync } = require('node:child_process');",
    "const { childEnv } = require('./helpers.cjs');",
    "const ok = spawnSync(process.execPath, ['-e', 'x'], { env: childEnv({ A: '1' }), encoding: 'utf8' });",
    "const raw = spawnSync(process.execPath, ['-e', 'x'], { env: { ...process.env } }); const next = spawnSync(process.execPath, [], { env: childEnv() });",
    'const multi = spawnSync(',
    '  process.execPath,',
    "  ['-e', 'x'],",
    '  { cwd: here, env: childEnv({}) },',
    ');',
  );
  assert.deepEqual(findLaunches(src).map((s) => [s.api, s.line, s.hasChildEnv, s.hasCwd]), [
    ['spawnSync', 3, true, false],
    ['spawnSync', 4, false, false],
    ['spawnSync', 4, true, false],
    ['spawnSync', 5, true, true],
  ]);
});

test('the analyzer: every launch API, renamed bindings, the whole module and an inline require are all found; fake objects and definitions are not', () => {
  const src = sample(
    "const { spawn, exec: run, execFile, fork } = require('child_process');",
    "const cp = require('node:child_process');",
    'spawn(a); run(b); execFile(c); fork(d);',
    'cp.execSync(e); cp.execFileSync(f); cp.spawnSync(g);',
    "require('node:child_process').spawn(h);",
    'const fake = {}; fake.spawn(i); fake.exec = () => {};',
    'function execFile() {} const o = { fork() {} };',
    'const text = cp.spawn;',
  );
  assert.deepEqual(findLaunches(src).map((s) => s.api), ['spawn', 'exec', 'execFile', 'fork', 'execSync', 'execFileSync', 'spawnSync', 'spawn']);
  assert.ok(findLaunches(src).every((s) => s.hasChildEnv === false));
  assert.deepEqual(findLaunches('const cp = {}; cp.spawn(x); function spawnSync() {}'), [], 'nothing is bound to the real module');
});

test('every real child-process launch in the test sources passes `env: childEnv(...)` in its own arguments', () => {
  const offenders = [];
  let seen = 0;
  for (const file of fs.readdirSync(__dirname).filter((f) => f.endsWith('.cjs')).sort()) {
    for (const site of findLaunches(fs.readFileSync(path.join(__dirname, file), 'utf8'))) {
      seen += 1;
      if (!site.hasChildEnv) offenders.push(`${file}:${site.line} (${site.api})`);
    }
  }
  assert.ok(seen > 0, 'the scan found launches: it is not vacuous');
  assert.deepEqual(offenders, [], 'a launch without childEnv would hand the operator environment (NODE_OPTIONS, coverage, NEST_WATCH_DIAG_*) to a child');
});

test('the check is not vacuous: the launches known today are all found, per file and per API', () => {
  const perFile = {};
  for (const file of fs.readdirSync(__dirname).filter((f) => f.endsWith('.cjs'))) {
    const sites = findLaunches(fs.readFileSync(path.join(__dirname, file), 'utf8'));
    if (sites.length > 0) perFile[file] = sites.map((s) => s.api);
  }
  assert.deepEqual(perFile, {
    'log-path.test.cjs': ['spawnSync', 'spawnSync'],
    'preload-guard.test.cjs': ['spawnSync', 'spawnSync', 'spawnSync', 'spawnSync', 'spawnSync', 'spawnSync', 'spawnSync'],
    'preload-static.test.cjs': ['spawnSync'],
  });
});

test('no test child is given a working directory by accident: only F-10.11, which tests the cwd on purpose, sets one', () => {
  const withCwd = [];
  for (const file of fs.readdirSync(__dirname).filter((f) => f.endsWith('.cjs')).sort()) {
    for (const site of findLaunches(fs.readFileSync(path.join(__dirname, file), 'utf8'))) if (site.hasCwd) withCwd.push(file);
  }
  assert.deepEqual(withCwd, ['log-path.test.cjs', 'log-path.test.cjs']);
});
