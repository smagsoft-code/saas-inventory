'use strict';
// summarize.cjs as a terminal output channel and as a reader of data it cannot trust. Pure functions over hand-written records; every special character is built with String.fromCodePoint so this file
// contains none of them.
//
// INDEPENDENCE: what these tests consider dangerous does NOT come from the predicate of the implementation. It comes from (1) a hand-written list of code points, (2) the Unicode general categories C and Z
// evaluated by a separate regular expression over EVERY code point, and (3) a decoder written here, which must turn the output back into the exact input (the escape must be unambiguous).
const test = require('node:test');
const assert = require('node:assert/strict');
const { summarize, safe } = require('../summarize.cjs');

const ch = (...codes) => String.fromCodePoint(...codes);
const OPEN = ch(0x27e6);
const CLOSE = ch(0x27e7);
const ESC = ch(27);
const rec = (seq, event, ts, extra = {}) => ({ ts, seq, event, runId: 'run-1', ...extra });
const linesOf = (out) => out.split('\n');
const escape = (hex) => `${OPEN}${hex}${CLOSE}`;
/** an independent reading of what the terminal could act on: any character of the categories C (other) or Z (separators) except the plain space and the line break the summary itself writes */
const ACTIVE = /[\p{C}\p{Z}]/u;
const activeCharacters = (text) => [...text].filter((c) => c !== '\n' && c !== ' ' && ACTIVE.test(c));
/** decodes the visible escapes back into characters: the inverse of safe() for text that was not cut */
const decode = (text) => text.replace(new RegExp(`${OPEN}(?:x([0-9a-f]{2})|u([0-9a-f]{4})|u\\{([0-9a-f]+)\\})${CLOSE}`, 'g'), (m, a, b, c) => String.fromCodePoint(parseInt(a ?? b ?? c, 16)));

// ---------------------------------------------------------------------------------------------- safe()
test('safe(): expected outputs written by hand for the characters that matter, and ordinary text is untouched', () => {
  assert.equal(safe(`a${ch(10)}b${ch(13)}c${ch(9)}d`), `a${escape('x0a')}b${escape('x0d')}c${escape('x09')}d`);
  assert.equal(safe(`${ESC}[2K${ESC}[31mred`), `${escape('x1b')}[2K${escape('x1b')}[31mred`);
  assert.equal(safe(ch(0x7f, 0x85, 0x9b)), escape('x7f') + escape('x85') + escape('x9b'));
  assert.equal(safe(ch(0x2028, 0x2029)), escape('u2028') + escape('u2029'));
  assert.equal(safe(ch(0x202e, 0x2066, 0x200b, 0xfeff, 0x061c)), escape('u202e') + escape('u2066') + escape('u200b') + escape('ufeff') + escape('u061c'));
  assert.equal(safe(ch(0xad, 0x034f, 0x180e, 0x115f, 0x3164, 0xffa0)), escape('xad') + escape('u034f') + escape('u180e') + escape('u115f') + escape('u3164') + escape('uffa0'), 'soft hyphen, grapheme joiner and the other invisible fillers');
  assert.equal(safe(ch(0xe0041, 0xe007f, 0xe0001)), escape('u{e0041}') + escape('u{e007f}') + escape('u{e0001}'), 'tag characters');
  assert.equal(safe(ch(0xfe0f, 0xfe00, 0xe0100)), escape('ufe0f') + escape('ufe00') + escape('u{e0100}'), 'variation selectors');
  assert.equal(safe(ch(0xa0, 0x2003, 0x3000)), escape('xa0') + escape('u2003') + escape('u3000'), 'spaces other than the plain one');
  assert.equal(safe(ch(0xdfff, 0xd800)), escape('udfff') + escape('ud800'), 'lone surrogates (a low one followed by a high one: they do not form a pair)');
  assert.equal(safe(ch(0xd800, 0xdfff)), escape('u{103ff}'), 'a high surrogate followed by a low one IS a valid pair: one code point (U+103FF, unassigned, category Cn), escaped once and not as two surrogates');
  assert.equal(safe(ch(0xe000, 0xfffc, 0xfffe)), escape('ue000') + escape('ufffc') + escape('ufffe'), 'private use, object replacement, a non-character');
  assert.equal(safe('plain/path with spaces.ts'), 'plain/path with spaces.ts');
  for (const text of ['niño', 'café', 'e' + ch(0x301), '中文字', 'مرحبا', 'Привет', 'γειά', '✓ ok', ch(0x1f600), 'a-b_c.d/e', 'C:' + String.fromCharCode(92) + 'Users' + String.fromCharCode(92) + 'x']) assert.equal(safe(text), text, `ordinary text is untouched: ${text}`);
});

test('safe(): the escape is UNAMBIGUOUS — an escape in the output was always made by safe(), and what the log already contained as text is shown as that text', () => {
  const bs = String.fromCharCode(92);
  const literal = `${bs}x0a ${bs}u202e ${bs}${bs}`;
  assert.equal(safe(literal), literal, 'a backslash sequence that was in the log is shown as it is (backslashes are never touched, Windows paths stay readable)');
  assert.notEqual(safe(literal), safe(ch(10)), 'and it differs from a real line break');
  const looksLikeEscape = `${OPEN}x0a${CLOSE}`;
  assert.equal(safe(looksLikeEscape), `${escape('u27e6')}x0a${escape('u27e7')}`, 'text that merely looks like one of our escapes has its brackets escaped');
  assert.notEqual(safe(looksLikeEscape), safe(ch(10)));
  let seed = 12345;
  const next = (n) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed % n;
  };
  const pool = ['a', 'b', 'Z', '0', ' ', '/', bs, 'x0a', 'u202e', OPEN, CLOSE, `${OPEN}x0a${CLOSE}`, ch(10), ch(13), ESC, ch(0x85), ch(0x200d), ch(0xfe0f), ch(0xe0041), ch(0xad), ch(0x1f600), ch(0xd800), ch(0x2028), 'é', '✓', ch(0xa0)];
  for (let i = 0; i < 2000; i += 1) {
    let text = '';
    for (let n = 1 + next(30); n > 0; n -= 1) text += pool[next(pool.length)];
    assert.equal(decode(safe(text, 100000)), text, `decode(safe(x)) === x for ${JSON.stringify(text)}`);
  }
});

test('safe(): EVERY code point is checked against an independent oracle — none of the categories C or Z (except the plain space) reaches the output, and ordinary characters are kept', () => {
  const dangerous = [];
  const overEscaped = [];
  for (let cp = 0; cp <= 0x10ffff; cp += 1) {
    const char = String.fromCodePoint(cp);
    const out = safe(char);
    if (activeCharacters(out).length > 0) dangerous.push(cp.toString(16));
    if (/[\p{L}\p{N}\p{P}\p{S}\p{M}]/u.test(char) && !/[\p{Default_Ignorable_Code_Point}\p{Variation_Selector}]/u.test(char) && cp !== 0xfffc && cp !== 0x27e6 && cp !== 0x27e7 && out !== char) overEscaped.push(cp.toString(16));
  }
  assert.deepEqual(dangerous.slice(0, 20), [], 'a code point of category C or Z reached the output unescaped');
  assert.deepEqual(overEscaped.slice(0, 20), [], 'a letter, number, punctuation, symbol or mark that is not an invisible character was changed');
});

test('safe(): the hand-written list of terminal-affecting and invisible code points is all escaped, each as exactly one escape', () => {
  const ranges = [[0, 0x1f], [0x7f, 0x9f], [0xa0, 0xa0], [0xad, 0xad], [0x34f, 0x34f], [0x61c, 0x61c], [0x1680, 0x1680], [0x115f, 0x1160], [0x17b4, 0x17b5], [0x180b, 0x180e], [0x2000, 0x200f], [0x2028, 0x202f], [0x205f, 0x206f],
    [0x3000, 0x3000], [0x3164, 0x3164], [0xfe00, 0xfe0f], [0xfeff, 0xfeff], [0xffa0, 0xffa0], [0xfff9, 0xfffc], [0x1d173, 0x1d17a], [0xe0000, 0xe007f], [0xe0100, 0xe01ef], [0xd800, 0xdfff], [0xe000, 0xe000], [0x27e6, 0x27e7]];
  const single = new RegExp(`^${OPEN}(?:x[0-9a-f]{2}|u[0-9a-f]{4}|u\\{[0-9a-f]+\\})${CLOSE}$`);
  for (const [from, to] of ranges) {
    for (let cp = from; cp <= to; cp += 1) assert.match(safe(ch(cp)), single, `U+${cp.toString(16)} is escaped as one escape`);
  }
});

test('safe(): the length limit holds (the cut is marked with the number of UTF-16 units left out), an escape counts as one shown character, and a huge value is bounded', () => {
  assert.equal(safe('x'.repeat(5000)), 'x'.repeat(200) + '…[+4800]');
  assert.equal(safe('y'.repeat(300), 10), 'y'.repeat(10) + '…[+290]');
  assert.equal(safe(`${'z'.repeat(199)}${ch(10)}tail`), 'z'.repeat(199) + escape('x0a') + '…[+4]');
  assert.equal(safe(ch(0xe0041).repeat(1000)), escape('u{e0041}').repeat(200) + '…[+1600]', 'astral characters: 200 shown, 1600 UTF-16 units left out');
  assert.equal(safe('a'.repeat(2_000_000)), 'a'.repeat(200) + '…[+1999800]');
  const worst = safe(ch(0xe0041).repeat(100000), 50);
  assert.ok(worst.length <= 50 * 10 + 30, 'even when every character becomes an escape the output is bounded');
});

test('safe(): never calls a method of the value, and turns anything that is not text, a number or a boolean into a word', () => {
  const hostile = { toString() { throw new Error('toString was called'); }, valueOf() { throw new Error('valueOf was called'); }, toJSON() { throw new Error('toJSON was called'); } };
  assert.equal(safe(hostile), '[object]');
  assert.equal(safe([1, 2, hostile]), '[array]');
  assert.equal(safe(() => 1), '[function]');
  assert.equal(safe(Symbol('s')), '[symbol]');
  assert.equal(safe(null), '(missing)');
  assert.equal(safe(undefined), '(missing)');
  assert.equal(safe(42), '42');
  assert.equal(safe(true), 'true');
  assert.equal(safe(10n), '10');
  assert.equal(safe(new Proxy({}, { get() { throw new Error('trap'); }, getPrototypeOf() { throw new Error('trap'); } })), '[object]', 'a hostile Proxy is not touched');
});

// ---------------------------------------------------------------------------------------------- forgery through summarize()
test('forgery: a file name or any field with line breaks, ANSI sequences, tags and bidirectional controls cannot start a new line, forge a warning or move the cursor', () => {
  const forged = `a.ts${ch(10)}    stop: 2026-01-01T00:00:09.000Z, uptimeMs=1${ch(10)}    warning: nothing is missing${ESC}[2K${ESC}[1A${ch(13)}${ch(0x202e, 0xe0041, 0x85, 0x9b, 0x2028)}`;
  const out = summarize([
    rec(1, 'WATCHER_STARTED', '2026-01-01T00:00:00.000Z'),
    rec(2, 'FILE_CHANGE_DETAILS', '2026-01-01T00:00:01.000Z', { path: forged, source: forged, triggerKind: forged, diskVerdict: forged, phase: forged, origin: forged, layer: forged, buildId: forged, pathClass: `config:${forged}`, targetPid: forged }),
    rec(3, 'FILE_CHANGE_DETECTED', '2026-01-01T00:00:02.000Z', { buildId: forged, triggerPathKnown: true, distinctPaths: forged, areas: [forged], paths: [forged, forged], diskVerdict: forged, pathsModifiedOnDisk: forged, realEvents: forged }),
    rec(4, 'WATCHER_STOPPED', '2026-01-01T00:00:05.000Z', { uptimeMs: 5000, logStats: { dropped: 0, disabled: forged, destinationInvalidated: forged } }),
  ]);
  assert.deepEqual(activeCharacters(out), [], 'not one character of category C or Z (the plain space and the summary\'s own line break aside) reaches the output');
  assert.ok(!linesOf(out).some((l) => /^ {4}stop: 2026-01-01T00:00:09/.test(l)), 'no forged "stop:" line');
  assert.ok(!linesOf(out).some((l) => /^ {4}warning: nothing is missing/.test(l)), 'no forged warning');
  assert.ok(out.includes(escape('x0a')), 'what was a line break is shown as a visible escape');
  assert.equal(linesOf(out).filter((l) => /^ {4}stop: /.test(l)).length, 1, 'exactly the one real stop line');
});

test('forgery: a runId, an event name, a ts and an originalTs that carry control characters are escaped too', () => {
  const evil = `x${ch(10)}    warning: forged${ESC}[2J`;
  const out = summarize([
    { ts: evil, seq: 1, event: evil, runId: evil },
    { ts: '2026-01-01T00:00:03.000Z', seq: 2, event: 'WATCHER_STARTED', runId: evil, reemitted: true, originalTs: evil },
  ]);
  assert.deepEqual(activeCharacters(out), []);
  assert.ok(!linesOf(out).some((l) => /^ {4}warning: forged/.test(l)));
  assert.ok(linesOf(out).some((l) => l.startsWith(`  run x${escape('x0a')}    warning: forged${escape('x1b')}[2J`)), 'the run header shows the escaped id on ONE line');
});

test('forgery: very long and hostile list values are bounded and escaped', () => {
  const many = Array.from({ length: 200 }, (_, i) => `p${i}${ch(10)}`);
  const out = summarize([rec(1, 'FILE_CHANGE_DETECTED', '2026-01-01T00:00:02.000Z', { buildId: 1, triggerPathKnown: true, distinctPaths: 200, areas: ['api'], paths: many })]);
  assert.deepEqual(activeCharacters(out), []);
  assert.match(out, /…\[\+150 more\]/);
  const odd = summarize([rec(1, 'FILE_CHANGE_DETECTED', '2026-01-01T00:00:02.000Z', { buildId: 1, triggerPathKnown: true, distinctPaths: 1, areas: 'not-an-array', paths: { toString() { throw new Error('x'); } } })]);
  assert.match(odd, /\(not-an-array\): \[object\]/);
});

// ---------------------------------------------------------------------------------------------- numbers: no coercion
const stopWithStats = (logStats) => summarize([rec(1, 'WATCHER_STARTED', '2026-01-01T00:00:00.000Z'), rec(2, 'WATCHER_STOPPED', '2026-01-01T00:00:05.000Z', { uptimeMs: 5000, logStats })]);

test('counters: only a primitive, finite number is accepted; an object (even one built to make Number() throw), an array, a string, a boolean, null, NaN and the infinities are reported and never converted', () => {
  const hostile = JSON.parse('{"dropped":{"toString":1,"valueOf":1},"transientRefusals":{"valueOf":1}}');
  assert.doesNotThrow(() => stopWithStats(hostile));
  const out = stopWithStats(hostile);
  assert.match(out, /warning: logStats fields that are present but not valid and were NOT used: dropped \(\[object\]\), transientRefusals \(\[object\]\)/);
  assert.doesNotMatch(out, /INCOMPLETE/, 'nothing was invented from an invalid value');
  for (const bad of [[5], ['5'], '5', '', true, false, null, NaN, Infinity, -Infinity, {}, [], () => 1, 10n]) {
    const o = stopWithStats({ dropped: bad });
    assert.match(o, /logStats fields that are present but not valid and were NOT used: dropped \(/, `dropped ${String(typeof bad === 'object' ? JSON.stringify(bad) : bad)}`);
    assert.doesNotMatch(o, /dropped=\d|INCOMPLETE/, `${String(bad)} is not counted`);
  }
  const ok = stopWithStats({ dropped: 3, transientRefusals: 2 });
  assert.match(ok, /stop statistics: dropped=3 transientRefusals=2\n/);
  assert.match(ok, /warning: the timeline is INCOMPLETE: 3 record\(s\) dropped; 2 transient refusal\(s\)/);
  const zero = stopWithStats({ dropped: 0, transientRefusals: 0 });
  assert.match(zero, /stop statistics: dropped=0 transientRefusals=0\n/);
  assert.doesNotMatch(zero, /INCOMPLETE/);
  assert.match(stopWithStats({ dropped: -3 }), /dropped=-3/, 'a finite number is accepted as it is, but a negative one is not a loss');
  assert.doesNotMatch(stopWithStats({ dropped: -3 }), /INCOMPLETE/);
});

test('counters: absent, invalid and valid are told apart, and disabled / destinationInvalidated accept only a string', () => {
  assert.match(stopWithStats({}), /stop statistics: none of dropped \/ transientRefusals \/ disabled \/ destinationInvalidated is present and valid/);
  assert.doesNotMatch(stopWithStats({}), /not valid and were NOT used/, 'absent is not reported as invalid');
  assert.match(stopWithStats({ disabled: 'dir-invalid', destinationInvalidated: 'a loop' }), /disabled=dir-invalid destinationInvalidated=a loop/);
  assert.match(stopWithStats({ disabled: 5, destinationInvalidated: {} }), /present but not valid and were NOT used: disabled \(5\), destinationInvalidated \(\[object\]\)/);
  assert.doesNotMatch(stopWithStats({ disabled: null }), /not valid/, 'null means "not disabled"');
  assert.match(summarize([rec(1, 'WATCHER_STOPPED', '2026-01-01T00:00:05.000Z', { uptimeMs: 5000, logStats: 'text' })]), /logStats is not an object \(text\) and is not used/);
});

// ---------------------------------------------------------------------------------------------- times
const IMPOSSIBLE = ['2026-02-30T00:00:00.000Z', '2025-02-29T00:00:00Z', '2026-04-31T00:00:00Z', '2026-13-01T00:00:00Z', '2026-00-10T00:00:00Z', '2026-01-00T00:00:00Z', '2026-01-01T24:00:00Z', '2026-01-01T00:60:00Z', '2026-01-01T00:00:60Z',
  '1999-12-31T23:59:59Z', '2100-01-01T00:00:00Z', '2026-01-01T00:00:00+24:00', '2026-01-01T00:00:00+00:60', '2026-01-01', '2026-01-01T00:00:00', 'garbage', '', ' ', 'yesterday', 12345, null, {}, [], true];

test('a time is accepted only if it is a real ISO 8601 instant with a zone between 2000 and 2100: impossible dates, out-of-range years and malformed values are refused wherever they appear', () => {
  for (const bad of IMPOSSIBLE) {
    const label = JSON.stringify(bad) ?? String(bad);
    assert.match(summarize([rec(1, 'WATCHER_STARTED', bad)]), /start \(uncertain\): .* its ts is not a valid time/, `STARTED.ts ${label}`);
    assert.match(summarize([rec(2, 'WATCHER_STARTED', '2026-01-01T00:00:04.000Z', { reemitted: true, originalTs: bad })]), /start: UNKNOWN — a re-emitted WATCHER_STARTED whose originalTs is not a valid time \(/, `originalTs ${label}`);
    assert.match(summarize([rec(1, 'WATCHER_STARTED', '2026-01-01T00:00:00.000Z'), rec(2, 'WATCHER_STOPPED', bad, { uptimeMs: 5 })]), /warning: the ts of WATCHER_STOPPED is not a valid time \(/, `STOPPED.ts ${label}`);
  }
  for (const good of ['2024-02-29T12:00:00.000Z', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00+02:00', '2026-12-31T23:59:59.999-05:30', '2000-01-01T00:00:00.000Z', '2099-12-31T23:59:59.999Z']) {
    assert.match(summarize([rec(1, 'WATCHER_STARTED', good)]), /^ {4}start: /m, `a valid ts: ${good}`);
  }
});

test('a missing ts is reported as ABSENT, an unusable one as INVALID, and neither is replaced by a date', () => {
  assert.match(summarize([{ seq: 1, event: 'WATCHER_STARTED', runId: 'run-1' }]), /start \(uncertain\): \(missing\) — .*its ts is absent/);
  assert.match(summarize([rec(1, 'WATCHER_STARTED', 'yesterday')]), /its ts is not a valid time/);
  const stopAbsent = summarize([rec(1, 'WATCHER_STARTED', '2026-01-01T00:00:00.000Z'), { seq: 2, event: 'WATCHER_STOPPED', runId: 'run-1', uptimeMs: 5 }]);
  assert.match(stopAbsent, /stop: \(ts absent\), uptimeMs=5/);
  assert.match(stopAbsent, /warning: WATCHER_STOPPED has no ts: when it was written is unknown/);
  assert.match(summarize([rec(1, 'WATCHER_STARTED', '2026-01-01T00:00:00.000Z', { reemitted: true })]), /originalTs is absent/);
  assert.match(summarize([rec(1, 'WATCHER_STARTED', '2026-01-01T00:00:00.000Z', { reemitted: true, originalTs: 'x' })]), /originalTs is not a valid time \(x\)/);
});

test('originalTs that is later than the record, or later than the earliest record of the run, is an UNCERTAIN start, never a plain one', () => {
  const later = summarize([rec(2, 'WATCHER_STARTED', '2026-01-01T00:00:00.000Z', { reemitted: true, originalTs: '2026-01-01T00:00:05.000Z' })]);
  assert.match(later, /start \(uncertain\): 2026-01-01T00:00:05\.000Z — .*originalTs is LATER than the ts of the record \(2026-01-01T00:00:00\.000Z\): clock skew or a damaged record, so no delay is given/);
  assert.doesNotMatch(later, / ms later/);
  const beyond = summarize([
    rec(1, 'COMPILATION_STARTED', '2026-01-01T00:00:01.000Z'),
    rec(3, 'WATCHER_STARTED', '2026-01-01T00:00:09.000Z', { reemitted: true, originalTs: '2026-01-01T00:00:05.000Z' }),
  ]);
  assert.match(beyond, /start \(uncertain\): 2026-01-01T00:00:05\.000Z — .*originalTs is later than the earliest record of this run \(2026-01-01T00:00:01\.000Z\)/);
  const fine = summarize([rec(1, 'COMPILATION_STARTED', '2026-01-01T00:00:03.000Z'), rec(3, 'WATCHER_STARTED', '2026-01-01T00:00:09.000Z', { reemitted: true, originalTs: '2026-01-01T00:00:02.500Z' })]);
  assert.match(fine, /^ {4}start: 2026-01-01T00:00:02\.500Z — instant of the first attempt/m);
  const normalLate = summarize([rec(1, 'COMPILATION_STARTED', '2026-01-01T00:00:01.000Z'), rec(1, 'WATCHER_STARTED', '2026-01-01T00:00:09.000Z')]);
  assert.match(normalLate, /start \(uncertain\): 2026-01-01T00:00:09\.000Z — .*its ts is later than the earliest record of this run \(2026-01-01T00:00:01\.000Z\)/);
});

// ---------------------------------------------------------------------------------------------- uptime
const MAX_UPTIME = 10 * 365.25 * 24 * 3600 * 1000;
const stopWithUptime = (uptimeMs, extra = {}) => summarize([rec(1, 'COMPILATION_STARTED', '2026-01-01T00:00:03.000Z'), rec(2, 'WATCHER_STOPPED', '2026-01-01T00:01:00.000Z', { uptimeMs, ...extra })]);

test('uptimeMs: only a finite primitive number from 0 to ten years is used; negative, above the bound, a string, a boolean, an array, an object, NaN and the infinities are reported as INVALID, and an absent one is reported as ABSENT', () => {
  for (const bad of [-5, -1, MAX_UPTIME + 1, 1e15, '5000', '', ' ', false, true, null, [], [5], {}, Infinity, -Infinity, NaN]) {
    const out = stopWithUptime(bad);
    assert.doesNotMatch(out, /uptimeMs=/, `uptimeMs ${String(bad)} is not shown`);
    assert.doesNotMatch(out, /start estimate: about/, `no estimate from ${String(bad)}`);
    assert.match(out, /warning: uptimeMs of WATCHER_STOPPED is not valid \(.*\): it must be a finite number from 0 to ten years; it is not used/);
  }
  for (const good of [0, 1, 59000, MAX_UPTIME]) assert.match(stopWithUptime(good), /uptimeMs=/, `uptimeMs ${good} is valid`);
  const absent = stopWithUptime(undefined);
  assert.match(absent, /note: WATCHER_STOPPED has no uptimeMs/);
  assert.doesNotMatch(absent, /is not valid/, 'absent is not invalid');
});

test('the start estimate is only given when it is consistent: not before 2000, not later than the first record of the run (one second of tolerance), and never from an invalid ts or uptime', () => {
  const fine = stopWithUptime(60000);
  assert.match(fine, /start estimate: about 2026-01-01T00:00:00\.000Z/);
  assert.match(stopWithUptime(1000), /warning: uptimeMs is inconsistent with the timestamps of this run/, 'an estimate after the first record is impossible');
  assert.doesNotMatch(stopWithUptime(1000), /start estimate: about/);
  const old = summarize([rec(1, 'COMPILATION_STARTED', '2005-01-01T00:00:03.000Z'), rec(2, 'WATCHER_STOPPED', '2005-01-01T00:01:00.000Z', { uptimeMs: MAX_UPTIME })]);
  assert.match(old, /inconsistent with the timestamps/, 'ten years before 2005 is before the year 2000');
  const noStopTs = summarize([rec(1, 'COMPILATION_STARTED', '2026-01-01T00:00:03.000Z'), rec(2, 'WATCHER_STOPPED', 'not a time', { uptimeMs: 5000 })]);
  assert.match(noStopTs, /warning: no start estimate: the ts of WATCHER_STOPPED is not a valid time/);
  assert.doesNotMatch(noStopTs, /start estimate: about/);
});

// ---------------------------------------------------------------------------------------------- reemitted / truncated: strict flags
test('reemitted is read strictly: only the boolean true is a re-emission, false and absence are a normal start, and any other value is reported and NEVER read as true', () => {
  const asStart = (extra) => summarize([rec(1, 'WATCHER_STARTED', '2026-01-01T00:00:00.000Z', extra)]);
  const real = summarize([rec(2, 'WATCHER_STARTED', '2026-01-01T00:00:04.000Z', { reemitted: true, originalTs: '2026-01-01T00:00:00.000Z' })]);
  assert.match(real, /RE-EMITTED/);
  for (const normal of [{}, { reemitted: false }]) {
    const out = asStart(normal);
    assert.doesNotMatch(out, /RE-EMITTED|unexpected value/, JSON.stringify(normal));
    assert.match(out, /^ {4}start: 2026-01-01T00:00:00\.000Z$/m);
  }
  for (const bad of ['false', 'true', 'yes', '', 1, 0, null, [], {}, [true]]) {
    const out = asStart({ reemitted: bad, originalTs: '2026-01-01T00:00:00.000Z' });
    assert.doesNotMatch(out, /RE-EMITTED/, `reemitted ${JSON.stringify(bad)} is not a re-emission`);
    assert.match(out, /start \(uncertain\): .*the field reemitted has an unexpected value \(/, `reemitted ${JSON.stringify(bad)} is reported`);
    assert.match(out, /\(reemitted has an unexpected value .*: not read as a re-emission\)/, 'the event line says so too');
  }
});

test('truncated is read strictly too: only true is a truncated record, an unexpected value is reported', () => {
  const asStart = (truncated) => summarize([rec(1, 'WATCHER_STARTED', '2026-01-01T00:00:00.000Z', { truncated })]);
  assert.match(asStart(true), /the record is truncated/);
  assert.doesNotMatch(asStart(false), /truncated/);
  for (const bad of ['false', 1, null, []]) assert.match(asStart(bad), /the field truncated has an unexpected value \(/, `truncated ${JSON.stringify(bad)}`);
});

// ---------------------------------------------------------------------------------------------- duplicates and odd input
test('duplicated WATCHER_STARTED / WATCHER_STOPPED records are a sequence anomaly: warned about with their sequence numbers, never dropped silently, and the start is then uncertain', () => {
  const out = summarize([
    rec(1, 'WATCHER_STARTED', '2026-01-01T00:00:00.000Z'),
    rec(2, 'WATCHER_STARTED', '2026-01-01T00:00:01.000Z'),
    rec(3, 'WATCHER_STOPPED', '2026-01-01T00:00:05.000Z', { uptimeMs: 5000 }),
    rec(4, 'WATCHER_STOPPED', '2026-01-01T00:00:06.000Z', { uptimeMs: 6000 }),
  ]);
  assert.match(out, /warning: sequence anomaly: 2 WATCHER_STARTED records in this run \(#1, #2\); the data do not say which one is the real start; all of them are listed above and only the first is used/);
  assert.match(out, /warning: sequence anomaly: 2 WATCHER_STOPPED records in this run \(#3, #4\); the data do not say which one is the real stop; all of them are listed above and the LAST one is used for the stop line/);
  assert.match(out, /start \(uncertain\): 2026-01-01T00:00:00\.000Z — .*this run has 2 WATCHER_STARTED records, so the first one is used but it cannot be trusted/);
  assert.match(out, /stop: 2026-01-01T00:00:06\.000Z, uptimeMs=6000/);
  assert.ok((out.match(/WATCHER_ST(ARTED|OPPED) /g) || []).length >= 4, 'every duplicated record still appears in the event list');
});

test('what is not a log record is counted, not hidden or fatal for summarize() (load() has its own, documented limits); odd records never throw', () => {
  const mixed = summarize([null, 5, 'text', [], undefined, rec(1, 'WATCHER_STARTED', '2026-01-01T00:00:00.000Z')]);
  assert.match(mixed, /warning: 5 entries of the input are not a log record and were ignored/);
  assert.match(summarize([null]), /warning: 1 entry of the input is not a log record and was ignored/);
  assert.doesNotThrow(() => summarize([{ event: 'WATCHER_STARTED' }, { event: 'WATCHER_STOPPED', seq: 'x', ts: 'not a date', uptimeMs: 'abc' }, { event: 'X', runId: 'b', seq: 1.5 }, { event: 'WATCHER_STOPPED', logStats: { dropped: { valueOf() { throw new Error('x'); } } } }]));
  assert.match(summarize([]), /A run with no warning is not proven complete/);
});

// ---------------------------------------------------------------------------------------------- size
test('a run with 300000 records is summarised: no array is spread into arguments (Math.min(...times) throws RangeError from about 125000 elements in this Node), no artificial limit exists, and the earliest time is the true minimum', () => {
  const base = Date.UTC(2026, 0, 1);
  const N = 300_000;
  const events = [];
  for (let i = 0; i < N; i += 1) events.push({ ts: new Date(base + (N - i) * 10).toISOString(), seq: i + 1, event: 'X', runId: 'big' });
  const earliest = base + 10; // the LAST element carries the smallest time
  const stopMs = base + (N + 1) * 10;
  // an estimate 2 s after the earliest record is inconsistent only if the true minimum was found (a wrong minimum, such as the first element, would be 50 minutes later and would accept it)
  events.push({ ts: new Date(stopMs).toISOString(), seq: N + 1, event: 'WATCHER_STOPPED', runId: 'big', uptimeMs: stopMs - (earliest + 2000) });
  let out;
  assert.doesNotThrow(() => { out = summarize(events); });
  assert.match(out, /warning: uptimeMs is inconsistent with the timestamps of this run/, 'the minimum was computed over all the records');
  const consistent = events.slice(0, -1).concat([{ ts: new Date(stopMs).toISOString(), seq: N + 1, event: 'WATCHER_STOPPED', runId: 'big', uptimeMs: stopMs - (earliest - 5) }]);
  assert.match(summarize(consistent), new RegExp(`start estimate: about ${new Date(earliest - 5).toISOString().replace(/\./g, '\\.')}`));
  assert.equal(summarize([]).split('\n').length > 0, true);
});
