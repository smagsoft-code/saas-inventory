'use strict';
// summarize.cjs, `load()` and the command line (F-5 and F-13): which entries are read, what happens with a damaged line, and what an error is allowed to show.
// Every file lives in a temporary directory created by THIS suite (and removed by it); nothing here touches a real log directory. No child process is launched: the command line is exercised through `run()`.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load, summarize, run } = require('../summarize.cjs');
const { makeTmp } = require('./helpers.cjs');

/** a temporary directory owned by this test and removed when it ends */
function sandbox(t) {
  const dir = makeTmp('nwd-load-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const rec = (seq, runId = 'run-1', extra = {}) => ({ ts: `2026-01-01T00:00:${String(seq).padStart(2, '0')}.000Z`, seq, event: 'X', runId, ...extra });
const lines = (...items) => `${items.map((i) => (typeof i === 'string' ? i : JSON.stringify(i))).join('\n')}\n`;
const write = (dir, name, content) => {
  const file = path.join(dir, name);
  fs.writeFileSync(file, content);
  return file;
};
const probs = (events) => events.problems;
const seqs = (events) => events.map((e) => e.seq);

test('L1 F-5: a .jsonl file given DIRECTLY is read (it used to be ignored: the summary came out empty with exit code 0)', (t) => {
  const dir = sandbox(t);
  const file = write(dir, 'run.jsonl', lines(rec(1), rec(2), rec(3)));
  const events = load([file]);
  assert.deepEqual(seqs(events), [1, 2, 3]);
  assert.deepEqual(probs(events), []);
});

test('L2 F-5: a directory with several .jsonl files and with entries that are NOT .jsonl (a text file, a sub-directory): the .jsonl files are read, the others are ignored without error (it used to fail with EISDIR)', (t) => {
  const dir = sandbox(t);
  write(dir, 'a.jsonl', lines(rec(1, 'a'), rec(2, 'a')));
  write(dir, 'b.jsonl', lines(rec(1, 'b')));
  write(dir, 'notes.txt', 'not a log');
  fs.mkdirSync(path.join(dir, 'sub'));
  const events = load([dir]);
  assert.deepEqual(events.map((e) => `${e.runId}#${e.seq}`).sort(), ['a#1', 'a#2', 'b#1']);
  assert.deepEqual(probs(events), []);
});

test('L3 an empty directory is an empty result, not an error', (t) => {
  const events = load([sandbox(t)]);
  assert.deepEqual([...events], []);
  assert.deepEqual(probs(events), []);
});

test('L4 a path that does not exist is a controlled, reported problem (no exception, no raw message), and the other inputs are still read', (t) => {
  const dir = sandbox(t);
  const good = write(dir, 'ok.jsonl', lines(rec(1)));
  const events = load([path.join(dir, 'missing'), good]);
  assert.deepEqual(seqs(events), [1]);
  assert.equal(probs(events).length, 1);
  assert.equal(probs(events)[0].kind, 'input-missing');
  assert.equal(probs(events)[0].code, 'ENOENT');
});

test('L5 a directory named like a log file (x.jsonl) inside a log directory is a reported read error (EISDIR), and the real files are still read', (t) => {
  const dir = sandbox(t);
  write(dir, 'real.jsonl', lines(rec(1), rec(2)));
  fs.mkdirSync(path.join(dir, 'looks-like-a-log.jsonl'));
  const events = load([dir]);
  assert.deepEqual(seqs(events), [1, 2]);
  assert.equal(probs(events).length, 1);
  assert.equal(probs(events)[0].kind, 'file-error');
  assert.equal(probs(events)[0].code, 'EISDIR');
});

test('L6 a file whose lines are all valid (blank lines and CRLF line ends included) gives every record and no problem', (t) => {
  const dir = sandbox(t);
  const file = write(dir, 'a.jsonl', `${JSON.stringify(rec(1))}\r\n\r\n${JSON.stringify(rec(2))}\r\n   \n${JSON.stringify(rec(3))}`);
  const events = load([file]);
  assert.deepEqual(seqs(events), [1, 2, 3]);
  assert.deepEqual(probs(events), []);
});

test('L7 F-13: ONE damaged line between two valid ones: both valid records are kept, the damaged one is reported with its line number and is never counted as a record (it used to abort the whole summary)', (t) => {
  const dir = sandbox(t);
  const file = write(dir, 'a.jsonl', lines(rec(1), '{"ts":"2026-01-01T00:00:02.000Z","seq":2,"event":"X","runId":"run-1"', rec(3)));
  const events = load([file]);
  assert.deepEqual(seqs(events), [1, 3]);
  assert.equal(probs(events).length, 1);
  const [p] = probs(events);
  assert.equal(p.kind, 'invalid-json');
  assert.equal(p.count, 1);
  assert.deepEqual(p.lines, [2]);
});

test('L8 F-13: SEVERAL damaged lines, in two files: the valid ones are all kept, each file reports its own lines and count', (t) => {
  const dir = sandbox(t);
  write(dir, 'a.jsonl', lines('{broken', rec(2), 'also broken', 'and this', rec(5)));
  write(dir, 'b.jsonl', lines(rec(1, 'b'), '{"cut":'));
  const events = load([dir]);
  assert.deepEqual(events.map((e) => `${e.runId}#${e.seq}`).sort(), ['b#1', 'run-1#2', 'run-1#5']);
  const byFile = Object.fromEntries(probs(events).map((p) => [path.basename(p.file), p]));
  assert.deepEqual([byFile['a.jsonl'].kind, byFile['a.jsonl'].count, byFile['a.jsonl'].lines], ['invalid-json', 3, [1, 3, 4]]);
  assert.deepEqual([byFile['b.jsonl'].kind, byFile['b.jsonl'].count, byFile['b.jsonl'].lines], ['invalid-json', 1, [2]]);
});

test('L9 an error while OPENING a file (permission) is a reported file-error with its code, never a damaged line, and the other files are still read', (t) => {
  const dir = sandbox(t);
  const locked = write(dir, 'locked.jsonl', lines(rec(1, 'locked')));
  write(dir, 'open.jsonl', lines(rec(1, 'open')));
  const original = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (file, ...rest) => {
    if (file === locked) throw Object.assign(new Error(`EACCES: permission denied, open '${file}'`), { code: 'EACCES', path: file });
    return original(file, ...rest);
  });
  const events = load([dir]);
  assert.deepEqual(events.map((e) => e.runId), ['open']);
  assert.equal(probs(events).length, 1);
  assert.deepEqual([probs(events)[0].kind, probs(events)[0].code], ['file-error', 'EACCES']);
});

test('L10 an error while READING (I/O) and an error while examining an input (stat) are told apart from each other and from a damaged line', (t) => {
  const dir = sandbox(t);
  const bad = write(dir, 'bad.jsonl', lines(rec(1)));
  const ok = write(dir, 'ok.jsonl', lines(rec(1, 'ok')));
  const original = fs.readFileSync;
  const originalStat = fs.statSync;
  t.mock.method(fs, 'readFileSync', (file, ...rest) => {
    if (file === bad) throw Object.assign(new Error('EIO: i/o error, read'), { code: 'EIO' });
    return original(file, ...rest);
  });
  const weird = path.join(dir, 'weird-input');
  t.mock.method(fs, 'statSync', (p, ...rest) => {
    if (p === weird) throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
    return originalStat(p, ...rest);
  });
  const events = load([dir, weird, ok]);
  assert.deepEqual(events.map((e) => e.runId), ['ok', 'ok']);
  const kinds = probs(events).map((p) => `${p.kind}:${p.code}`).sort();
  assert.deepEqual(kinds, ['file-error:EIO', 'input-error:EPERM']);
});

test('L11 a direct file that is not .jsonl is not read: it is reported as such (no events from it)', (t) => {
  const dir = sandbox(t);
  const file = write(dir, 'log.txt', lines(rec(1)));
  const events = load([file]);
  assert.deepEqual([...events], []);
  assert.deepEqual(probs(events).map((p) => p.kind), ['not-a-log-file']);
});

test('L12 lines that are valid JSON but not a record (5, null, [], a string, true) are reported as such and are never counted as records; nothing throws', (t) => {
  const dir = sandbox(t);
  const file = write(dir, 'a.jsonl', lines('5', rec(2), 'null', '[1,2]', '"text"', 'true', rec(7)));
  const events = load([file]);
  assert.deepEqual(seqs(events), [2, 7]);
  assert.equal(probs(events).length, 1);
  assert.deepEqual([probs(events)[0].kind, probs(events)[0].count, probs(events)[0].lines], ['not-a-record', 5, [1, 3, 4, 5, 6]]);
});

test('L13 F-13 (sort): records whose ts or seq is not usable never make load() throw, and well-formed data keeps the previous order (same run by seq, different runs by ts)', (t) => {
  const dir = sandbox(t);
  const file = write(dir, 'a.jsonl', lines(
    { ts: 5, seq: 1, event: 'X', runId: 'r1' },
    { seq: 2, event: 'X', runId: 'r2' },
    { ts: null, seq: 'x', event: 'X', runId: 'r3' },
    { event: 'X' },
    { ts: '2026-01-01T00:00:09.000Z', seq: 2, event: 'X', runId: 'late' },
    { ts: '2026-01-01T00:00:01.000Z', seq: 2, event: 'X', runId: 'early' },
    { ts: '2026-01-01T00:00:03.000Z', seq: 9, event: 'X', runId: 'early' },
  ));
  let events;
  assert.doesNotThrow(() => { events = load([file]); });
  assert.equal(events.length, 7, 'nothing is dropped');
  const ordered = load([write(dir, 'b.jsonl', lines(rec(3, 'z'), rec(1, 'z'), rec(2, 'z')))]);
  assert.deepEqual(seqs(ordered), [1, 2, 3], 'the same run is ordered by seq');
  const runs = load([write(dir, 'c.jsonl', lines({ ...rec(1, 'later'), ts: '2026-01-01T00:00:30.000Z' }, { ...rec(1, 'sooner'), ts: '2026-01-01T00:00:10.000Z' }))]);
  assert.deepEqual(runs.map((e) => e.runId), ['sooner', 'later'], 'different runs are ordered by ts');
});

test('L14 SANITISED: nothing raw reaches the output. A damaged line that contains a secret-looking value, and error messages that carry a path and control characters, never appear; only the kind, the code and the line numbers do', (t) => {
  const dir = sandbox(t);
  const secret = 'SECRET-TOKEN-ABC123';
  write(dir, 'a.jsonl', lines(rec(1), `{"password":"${secret}", broken`, rec(3)));
  const locked = write(dir, 'locked.jsonl', lines(rec(1, 'locked')));
  const original = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (file, ...rest) => {
    if (file === locked) throw Object.assign(new Error(`EACCES at C:\\Users\\someone\\private\\x ${secret} \u001b[31mred`), { code: 'EACCES' });
    return original(file, ...rest);
  });
  const result = run([dir]);
  const all = `${result.stdout}\n${result.stderr}`;
  assert.ok(!all.includes(secret), 'the content of the damaged line and the message of the error are not printed');
  assert.ok(!all.includes('someone'), 'no path taken from an error message');
  assert.ok(!all.includes('\u001b'), 'no escape character');
  assert.ok(!/Unexpected token|in JSON at position|JSON\.parse/i.test(all), 'the JSON.parse message is not printed');
  assert.match(result.stdout, /Input problems/);
  assert.match(result.stdout, /invalid-json: .*a\.jsonl.*line 2/);
  assert.match(result.stdout, /file-error \(EACCES\): .*locked\.jsonl/);
  assert.equal(result.code, 1);
});

test('L15 the command line (run): a clean directory gives the summary, no problem section and exit code 0; a direct file works; --run still selects a run', (t) => {
  const dir = sandbox(t);
  write(dir, 'a.jsonl', lines(rec(1, 'ra'), rec(2, 'ra'), rec(1, 'rb')));
  const all = run([dir]);
  assert.equal(all.code, 0);
  assert.equal(all.stderr, '');
  assert.doesNotMatch(all.stdout, /Input problems/);
  assert.match(all.stdout, /run ra:/);
  assert.match(all.stdout, /run rb:/);
  const one = run([dir, '--run', 'rb']);
  assert.equal(one.code, 0);
  assert.doesNotMatch(one.stdout, /run ra:/);
  assert.match(one.stdout, /run rb:/);
  const direct = run([path.join(dir, 'a.jsonl')]);
  assert.equal(direct.code, 0);
  assert.match(direct.stdout, /run ra:/);
});

test('L16 the command line with no argument prints the usage and exits with 2; a missing path still prints a summary of what could be read, names the problem and exits with 1', (t) => {
  const usage = run([]);
  assert.equal(usage.code, 2);
  assert.match(usage.stderr, /^usage: summarize\.cjs/);
  assert.equal(usage.stdout, '');
  const dir = sandbox(t);
  write(dir, 'a.jsonl', lines(rec(1, 'ra')));
  const partial = run([dir, path.join(dir, 'nope')]);
  assert.equal(partial.code, 1);
  assert.match(partial.stdout, /run ra:/, 'what could be read is summarised');
  assert.match(partial.stdout, /input-missing \(ENOENT\)/);
});

test('L17 an input path with control characters, a line break or an ANSI sequence is shown escaped in the problem section (it cannot forge a line)', () => {
  const hostile = 'no-such-dir\u001b[2J\nforged line';
  const result = run([hostile]);
  assert.equal(result.code, 1);
  assert.ok(!result.stdout.includes('\u001b'));
  assert.ok(result.stdout.split('\n').every((l) => !/^forged line/.test(l)));
  assert.match(result.stdout, /Input problems/);
});

test('L18 a directory that cannot be listed (a simulated EBUSY from readdir) is a reported directory-error with its code: exit code 1, never a silent empty result and never the raw message (this is NOT the unexpected-failure branch of run(): see L20)', (t) => {
  const dir = sandbox(t);
  write(dir, 'a.jsonl', lines(rec(1)));
  t.mock.method(fs, 'readdirSync', () => { throw Object.assign(new Error('boom at C:\\private\\path'), { code: 'EBUSY' }); });
  const result = run([dir]);
  assert.equal(result.code, 1, 'a directory that cannot be listed is a reported problem, not a silent empty result');
  assert.ok(!`${result.stdout}${result.stderr}`.includes('private'));
  assert.match(result.stdout, /directory-error \(EBUSY\)/);
});

test('L19 summarize() without problems prints exactly what it printed before (no problem section)', () => {
  const out = summarize([rec(1)]);
  assert.doesNotMatch(out, /Input problems/);
  assert.equal(out, summarize([rec(1)], []));
});

// ---- B-1: the unexpected-failure branch of run(); B-2: the whitelist of error codes; B-3: the limits of the problem section ----
const ORIGINAL_FS = { statSync: fs.statSync, readFileSync: fs.readFileSync, readdirSync: fs.readdirSync };

test('L20 the UNEXPECTED-FAILURE branch of run() (a failure load() does not catch: here stat().isDirectory() throws): stdout stays empty, stderr is exactly one fixed line with the error code only, exit code 1, and the raw message, the path and the secret never appear', (t) => {
  const dir = sandbox(t);
  const target = path.join(dir, 'target');
  const secret = 'SECRET-TOKEN-ABC123';
  const original = fs.statSync;
  let thrown;
  const mock = t.mock.method(fs, 'statSync', (p, ...rest) => {
    if (p !== target) return original(p, ...rest);
    return { isDirectory() { throw thrown; } };
  });
  const cases = [
    ['an Error with a valid code', Object.assign(new Error(`boom at C:\\Users\\someone\\private ${secret}`), { code: 'EBUSY' }), 'summarize: unexpected error (EBUSY)\n'],
    ['an Error without a code', new Error(`boom at C:\\Users\\someone\\private ${secret}`), 'summarize: unexpected error (ERROR)\n'],
    ['an Error whose code is a path', Object.assign(new Error('x'), { code: `C:\\Users\\someone\\private\\${secret}` }), 'summarize: unexpected error (ERROR)\n'],
    ['a thrown string', `plain text with ${secret} and C:\\private`, 'summarize: unexpected error (ERROR)\n'],
    ['a thrown null', null, 'summarize: unexpected error (ERROR)\n'],
  ];
  for (const [label, error, expectedStderr] of cases) {
    thrown = error;
    const result = run([target]);
    assert.equal(result.stdout, '', `${label}: nothing is printed to stdout`);
    assert.equal(result.stderr, expectedStderr, `${label}: one fixed line`);
    assert.equal(result.code, 1, label);
    assert.ok(!`${result.stdout}${result.stderr}`.includes(secret) && !`${result.stdout}${result.stderr}`.includes('someone') && !`${result.stdout}${result.stderr}`.includes('private'), `${label}: nothing raw`);
  }
  assert.ok(mock.mock.calls.length >= cases.length, 'the mocked stat really was reached for every case');
});

test('L21 codeOf, seen through load(): only a string error code that matches the whitelist ([A-Z][A-Z0-9_], 2 to 31 characters) is kept; every other value becomes ERROR, and nothing sensitive from a code, a message or the thrown value reaches the problem', (t) => {
  const dir = sandbox(t);
  const secret = 'SECRET-TOKEN-ABC123';
  const throwingCode = {};
  Object.defineProperty(throwingCode, 'code', { get() { throw new Error(`getter exploded ${secret}`); } });
  const E = (code, message = `failure with ${secret} at C:\\Users\\someone\\private`) => Object.assign(new Error(message), { code });
  const table = [
    // [what is thrown, the code kept in the problem, the kind of problem]
    [E('EACCES'), 'EACCES', 'input-error'],
    [E('EPERM'), 'EPERM', 'input-error'],
    [E('ERR_FS_EISDIR'), 'ERR_FS_EISDIR', 'input-error'],
    [E('E1'), 'E1', 'input-error'],
    [E(`E${'A'.repeat(30)}`), `E${'A'.repeat(30)}`, 'input-error'],
    [E('ENOENT'), 'ENOENT', 'input-missing'],
    [E('ENOTDIR'), 'ENOTDIR', 'input-missing'],
    [E(`E${'A'.repeat(31)}`), 'ERROR', 'input-error'],
    [E('E'), 'ERROR', 'input-error'],
    [E(''), 'ERROR', 'input-error'],
    [E('eacces'), 'ERROR', 'input-error'],
    [E('1EACCES'), 'ERROR', 'input-error'],
    [E('EACCES\nforged line'), 'ERROR', 'input-error'],
    [E('EACCES\n'), 'ERROR', 'input-error'],
    [E('EACCES '), 'ERROR', 'input-error'],
    [E('EAC-CES'), 'ERROR', 'input-error'],
    [E(`C:\\Users\\someone\\private\\${secret}`), 'ERROR', 'input-error'],
    [E(secret), 'ERROR', 'input-error'],
    [E(13), 'ERROR', 'input-error'],
    [E(undefined), 'ERROR', 'input-error'],
    [E(null), 'ERROR', 'input-error'],
    [E(['EACCES']), 'ERROR', 'input-error'],
    [E({ toString: () => 'EACCES' }), 'ERROR', 'input-error'],
    [throwingCode, 'ERROR', 'input-error'],
    [secret, 'ERROR', 'input-error'],
    [null, 'ERROR', 'input-error'],
    [42, 'ERROR', 'input-error'],
  ];
  const inputs = table.map((_, i) => path.join(dir, `input-${i}`));
  const original = fs.statSync;
  t.mock.method(fs, 'statSync', (p, ...rest) => {
    const i = inputs.indexOf(p);
    if (i < 0) return original(p, ...rest);
    throw table[i][0];
  });
  const problems = load(inputs).problems;
  assert.equal(problems.length, table.length, 'one problem per input');
  table.forEach(([, code, kind], i) => {
    assert.deepEqual([problems[i].kind, problems[i].code], [kind, code], `case ${i}`);
  });
  const printed = JSON.stringify(problems).replace(new RegExp(dir.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'), 'g'), '');
  assert.ok(!printed.includes(secret) && !printed.includes('someone') && !printed.includes('private'), 'nothing sensitive from a code, a message or a thrown value is kept');
});

test('L22 LIMIT of five line numbers per file and kind: the count is exact, only the first five line numbers are kept, and the printed section says there are more (", …") only when there are; the limit holds for not-a-record too', (t) => {
  const dir = sandbox(t);
  const file12 = write(dir, 'twelve.jsonl', lines(...Array.from({ length: 12 }, (_, i) => `{broken ${i}`), rec(13)));
  const events = load([file12]);
  assert.deepEqual([probs(events)[0].kind, probs(events)[0].count, probs(events)[0].lines], ['invalid-json', 12, [1, 2, 3, 4, 5]]);
  assert.match(run([file12]).stdout, /invalid-json: .*twelve\.jsonl: 12 lines, line 1, 2, 3, 4, 5, …$/m);

  const file5 = write(dir, 'five.jsonl', lines(...Array.from({ length: 5 }, (_, i) => `{broken ${i}`)));
  assert.deepEqual([probs(load([file5]))[0].count, probs(load([file5]))[0].lines], [5, [1, 2, 3, 4, 5]], 'exactly five: all kept');
  assert.match(run([file5]).stdout, /five\.jsonl: 5 lines, line 1, 2, 3, 4, 5$/m, 'exactly five: no ellipsis');

  const file6 = write(dir, 'six.jsonl', lines(...Array.from({ length: 6 }, (_, i) => `{broken ${i}`)));
  assert.deepEqual([probs(load([file6]))[0].count, probs(load([file6]))[0].lines], [6, [1, 2, 3, 4, 5]], 'six: the sixth is counted but its line is not kept');
  assert.match(run([file6]).stdout, /six\.jsonl: 6 lines, line 1, 2, 3, 4, 5, …$/m, 'six: the ellipsis appears');

  const notRecords = write(dir, 'numbers.jsonl', lines(...Array.from({ length: 8 }, (_, i) => String(i))));
  const nr = probs(load([notRecords]))[0];
  assert.deepEqual([nr.kind, nr.count, nr.lines], ['not-a-record', 8, [1, 2, 3, 4, 5]]);
  assert.match(run([notRecords]).stdout, /not-a-record: .*numbers\.jsonl: 8 lines, line 1, 2, 3, 4, 5, …$/m);
});

test('L23 LIMIT of fifty problems in the printed section: exactly 50 are all listed with no marker, 51 list 50 and say "…[+1 more]", 60 list 50 and say "…[+10 more]"; the exit code stays 1 and load() still holds every problem', (t) => {
  const dir = sandbox(t);
  const missing = (n) => Array.from({ length: n }, (_, i) => path.join(dir, `missing-${i}`));
  const listed = (out) => out.split('\n').filter((l) => /^ {2}input-missing \(ENOENT\): /.test(l)).length;
  const more = (out) => out.split('\n').filter((l) => /^ {2}…\[\+\d+ more\]$/.test(l));

  const at50 = run(missing(50));
  assert.equal(listed(at50.stdout), 50);
  assert.deepEqual(more(at50.stdout), [], 'exactly fifty: no marker');
  assert.equal(at50.code, 1);

  const at51 = run(missing(51));
  assert.equal(listed(at51.stdout), 51 - 1, 'fifty lines for fifty-one problems');
  assert.deepEqual(more(at51.stdout), ['  …[+1 more]']);

  const inputs60 = missing(60);
  const at60 = run(inputs60);
  assert.equal(listed(at60.stdout), 50);
  assert.deepEqual(more(at60.stdout), ['  …[+10 more]']);
  assert.equal(at60.code, 1);
  assert.equal(load(inputs60).problems.length, 60, 'the limit is only in what is printed: every problem is still collected');
  assert.ok(at60.stdout.includes(`missing-49`) && !at60.stdout.includes('missing-50'), 'the FIRST fifty are the ones listed');
});

test('L24 the mocks of this suite are restored: after every test above fs.statSync, fs.readFileSync and fs.readdirSync are the original functions again (this test runs last on purpose)', () => {
  assert.equal(fs.statSync, ORIGINAL_FS.statSync);
  assert.equal(fs.readFileSync, ORIGINAL_FS.readFileSync);
  assert.equal(fs.readdirSync, ORIGINAL_FS.readdirSync);
});
