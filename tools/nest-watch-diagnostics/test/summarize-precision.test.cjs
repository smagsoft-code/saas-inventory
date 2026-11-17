'use strict';
// summarize.cjs: the precision rules of this block — identity of a run by the TYPE of runId, the chronology of originalTs against the run, logStats absent vs null, and hostile content in every new line.
// Pure functions over hand-written records: no process, no file, no log directory.
const test = require('node:test');
const assert = require('node:assert/strict');
const { summarize } = require('../summarize.cjs');

const rec = (seq, event, ts, extra = {}) => ({ ts, seq, event, runId: 'run-1', ...extra });
const runLines = (out) => out.split('\n').filter((l) => /^ {2}run /.test(l));
const warnings = (out) => out.split('\n').filter((l) => /^ {4}warning:/.test(l));
const reemitted = (originalTs, extra = {}) => rec(3, 'WATCHER_STARTED', '2026-01-01T00:00:03.000Z', { reemitted: true, originalTs, ...extra });
const stop = (extra = {}) => rec(9, 'WATCHER_STOPPED', '2026-01-01T00:00:10.000Z', { uptimeMs: 10000, ...extra });

test('Q1 the number 5 and the string "5" are TWO runs with two different titles, each with its own records, and neither title can be forged by a string', () => {
  const out = summarize([
    { ts: '2026-01-01T00:00:00.000Z', seq: 1, event: 'WATCHER_STARTED', runId: 5 },
    { ts: '2026-01-01T00:00:01.000Z', seq: 1, event: 'WATCHER_STARTED', runId: '5' },
    { ts: '2026-01-01T00:00:02.000Z', seq: 2, event: 'WATCHER_STOPPED', runId: '5', uptimeMs: 2000 },
  ]);
  const titles = runLines(out);
  assert.equal(titles.length, 2, out);
  assert.notEqual(titles[0], titles[1]);
  assert.deepEqual(titles, ['  run ⟦number 5⟧:', '  run 5:']);
  // the run of the string has a stop, the run of the number does not: they were not merged
  const [numberBlock, stringBlock] = out.split('  run 5:');
  assert.match(numberBlock, /no WATCHER_STOPPED/);
  assert.match(stringBlock, /stop: 2026-01-01T00:00:02\.000Z/);
  // a string that imitates the label of the number is escaped, so it differs
  const forged = runLines(summarize([{ ts: '2026-01-01T00:00:00.000Z', seq: 1, event: 'X', runId: '⟦number 5⟧' }]));
  assert.notEqual(forged[0], '  run ⟦number 5⟧:');
  assert.match(forged[0], /⟦u27e6⟧number 5⟦u27e7⟧/);
});

/*Q2*/
test('Q3 originalTs: valid and consistent -> a certain start with its delay; invalid or absent -> UNKNOWN; later than the stop -> uncertain, no delay, no corrected date', () => {
  const ok = summarize([rec(1, 'COMPILATION_STARTED', '2026-01-01T00:00:01.000Z'), reemitted('2026-01-01T00:00:00.500Z', { seq: 2 }), { ...stop(), seq: 3 }]);
  assert.match(ok, /start: 2026-01-01T00:00:00\.500Z — instant of the first attempt.*2500 ms later/);
  assert.doesNotMatch(ok, /uncertain/);
  assert.equal(warnings(ok).length, 0, ok);

  for (const bad of ['yesterday', '2026-02-30T00:00:00.000Z', 12345, null, {}, ['2026-01-01T00:00:00.000Z']]) {
    const out = summarize([reemitted(bad), stop()]);
    assert.match(out, /start: UNKNOWN — a re-emitted WATCHER_STARTED whose originalTs is not a valid time/, JSON.stringify(bad));
  }
  assert.match(summarize([{ ...reemitted(undefined) }, stop()]), /originalTs is absent/);

  const after = summarize([reemitted('2026-01-01T00:00:30.000Z'), stop()]);
  assert.match(after, /start \(uncertain\): 2026-01-01T00:00:30\.000Z.*originalTs is later than the ts of WATCHER_STOPPED/);
  assert.doesNotMatch(after, /ms later/, 'no delay is shown for an inconsistent chronology');
  assert.doesNotMatch(after, /-\d+ ms/);
});

test('Q4 originalTs EARLIER than the process itself (stop ts minus uptimeMs): uncertain, explicit warning, no delay; without a valid uptime there is no lower bound and nothing is invented', () => {
  // the process started at 00:00:00 (stop 00:00:10, uptime 10 s); the "first attempt" claims to be days before
  const early = summarize([reemitted('2025-12-25T00:00:00.000Z'), stop()]);
  assert.match(early, /start \(uncertain\): 2025-12-25T00:00:00\.000Z.*earlier than the moment the process started/);
  assert.doesNotMatch(early, /ms later/);
  // exactly at the process start (within the 1 s tolerance) is fine
  assert.doesNotMatch(summarize([reemitted('2026-01-01T00:00:00.000Z'), stop()]), /uncertain/);
  // invalid uptime: no lower bound can be computed, so the record is not flagged for that reason (and no date is computed either)
  const noUptime = summarize([reemitted('2025-12-25T00:00:00.000Z'), stop({ uptimeMs: 'abc' })]);
  assert.doesNotMatch(noUptime, /earlier than the moment the process started/);
  assert.match(noUptime, /uptimeMs of WATCHER_STOPPED is not valid/);
});

test('Q5 STOPPED.ts and uptimeMs: valid, absent and invalid are told apart and an invalid one is never used in a computation', () => {
  const valid = summarize([rec(1, 'WATCHER_STARTED', '2026-01-01T00:00:00.000Z'), stop()]);
  assert.match(valid, /stop: 2026-01-01T00:00:10\.000Z, uptimeMs=10000/);
  const absentTs = summarize([rec(1, 'WATCHER_STARTED', '2026-01-01T00:00:00.000Z'), { ...stop(), ts: undefined }]);
  assert.match(absentTs, /stop: \(ts absent\)/);
  const badTs = summarize([rec(1, 'WATCHER_STARTED', '2026-01-01T00:00:00.000Z'), stop({ ts: '2026-13-45T99:99:99Z' })]);
  assert.match(badTs, /the ts of WATCHER_STOPPED is not a valid time/);
  for (const bad of ['10000', -1, Infinity, 1e20, [5], { valueOf: 1, toString: 1 }, true, null]) {
    const out = summarize([reemitted('2026-01-01T00:00:00.500Z'), stop({ uptimeMs: bad })]);
    assert.match(out, /uptimeMs of WATCHER_STOPPED is not valid/, JSON.stringify(bad));
    assert.doesNotMatch(out, /uptimeMs=\d/, JSON.stringify(bad));
  }
});

test('Q6 logStats ABSENT, NULL, and valid are three different messages; null is not shown as a missing field, and nothing is coerced', () => {
  const base = [rec(1, 'WATCHER_STARTED', '2026-01-01T00:00:00.000Z')];
  const absent = summarize([...base, stop()]);
  const nul = summarize([...base, stop({ logStats: null })]);
  const valid = summarize([...base, stop({ logStats: { dropped: 0, transientRefusals: 0 } })]);
  assert.match(absent, /stop statistics: not present in this WATCHER_STOPPED/);
  assert.match(nul, /stop statistics: logStats is present but null/);
  assert.doesNotMatch(nul, /\(missing\)|not present in this WATCHER_STOPPED/);
  assert.match(valid, /stop statistics: dropped=0 transientRefusals=0/);
  for (const bad of [[5], 'text', 7, true]) assert.match(summarize([...base, stop({ logStats: bad })]), /logStats is not an object/, JSON.stringify(bad));
});

test('Q7 duplicated WATCHER_STARTED / WATCHER_STOPPED are warned about as sequence anomalies in the same run', () => {
  const out = summarize([rec(1, 'WATCHER_STARTED', '2026-01-01T00:00:00.000Z'), rec(2, 'WATCHER_STARTED', '2026-01-01T00:00:01.000Z'), stop(), rec(10, 'WATCHER_STOPPED', '2026-01-01T00:00:11.000Z', { uptimeMs: 11000 })]);
  assert.match(out, /sequence anomaly: 2 WATCHER_STARTED records/);
  assert.match(out, /sequence anomaly: 2 WATCHER_STOPPED records/);
});

test('Q8 entries that are not records (null, numbers, strings, arrays) are counted and ignored without throwing', () => {
  const out = summarize([null, 5, 'x', [1], rec(1, 'WATCHER_STARTED', '2026-01-01T00:00:00.000Z')]);
  assert.match(out, /warning: 4 entries of the input are not a log record and were ignored/);
});

test('Q9 hostile content in every field the new lines print (runId, originalTs, ts, logStats) never reaches the output as a raw control, bidirectional or line-break character', () => {
  const evil = 'a\x1b[31mred\x1b[0m\r\nforged line ‮ ​\u0085';
  const out = summarize([
    { ts: evil, seq: 1, event: 'WATCHER_STARTED', runId: evil, reemitted: true, originalTs: evil },
    { ts: evil, seq: 2, event: 'WATCHER_STOPPED', runId: evil, uptimeMs: evil, logStats: evil },
  ]);

  const raw = [...out.split('\n').join('')].filter((ch) => { const c = ch.codePointAt(0); return c < 0x20 || (c >= 0x7f && c <= 0x9f) || (c >= 0x202a && c <= 0x202e) || c === 0x2028 || c === 0x2029 || c === 0x200b; });
  assert.deepEqual(raw, [], 'no raw control character');
  assert.ok(out.split('\n').every((l) => !/^forged line/.test(l)), 'no forged line begins in the output');
  assert.match(out, /⟦x1b⟧/);
});

// ---- B6: identity and title of a run, and flags that are not read by truthiness ----
const r = (runId, seq = 1, extra = {}) => ({ ts: '2026-01-01T00:00:00.000Z', seq, event: 'X', ...(runId === ABSENT ? {} : { runId }), ...extra });
const ABSENT = Symbol('absent');

test('Q2 an absent runId, a null runId, the string "unknown-run", an empty string and each kind of invalid runId are SEVEN different runs with seven different titles; none of the bracketed titles can be written by a string', () => {
  const out = summarize([r(ABSENT, 1), r(null, 2), r('unknown-run', 3), r('', 4), r({ toString: 1 }, 5), r(['a'], 6), r(true, 7)]);
  assert.deepEqual(runLines(out), ['  run ⟦no runId⟧:', '  run ⟦null runId⟧:', '  run unknown-run:', '  run ⟦empty runId⟧:', '  run ⟦invalid runId: object⟧:', '  run ⟦invalid runId: array⟧:', '  run ⟦invalid runId: boolean⟧:']);
  assert.equal(new Set(runLines(out)).size, 7);
  // strings imitating the markers are escaped, so they differ from the real ones
  for (const imitation of ['⟦no runId⟧', '⟦null runId⟧', '⟦empty runId⟧', '⟦invalid runId: object⟧', '⟦number 5⟧']) {
    const title = runLines(summarize([r(imitation)]))[0];
    assert.ok(!['  run ⟦no runId⟧:', '  run ⟦null runId⟧:', '  run ⟦empty runId⟧:', '  run ⟦invalid runId: object⟧:', '  run ⟦number 5⟧:'].includes(title), `${imitation} -> ${title}`);
    assert.match(title, /⟦u27e6⟧/);
  }
});

test('Q10 two long strings that share their first 80 characters (and their length) are two runs with two DIFFERENT titles; a long string is shown cut with the digest of the whole value; a string of exactly 80 characters is shown whole', () => {
  const head = 'r'.repeat(80);
  const a = `${head}-a`;
  const b = `${head}-b`;
  const out = summarize([r(a, 1), r(b, 1), r(a, 2)]);
  const titles = runLines(out);
  assert.equal(titles.length, 2, 'the identity is the whole value');
  assert.notEqual(titles[0], titles[1]);
  for (const title of titles) assert.match(title, /^ {2}run r{80}…\[\+2\]⟦sha256:[0-9a-f]{12}⟧:$/);
  assert.deepEqual(runLines(summarize([r(head)])), [`  run ${head}:`]);
  // identical values are the same run, and the title is stable
  assert.deepEqual(runLines(summarize([r(a, 1), r(a, 2)])), [titles[0]]);
});

test('Q11 no collision in the internal identity: 5 / "5" / "number:5" / "string:5" / 5.0 are what they are (5 and 5.0 are the same number), and a hostile title cannot merge or split runs', () => {
  const out = summarize([r(5, 1), r('5', 1), r('number:5', 1), r('string:5', 1), r(5.0, 2), r('⟦number 5⟧', 1)]);
  assert.equal(runLines(out).length, 5);
  assert.equal(new Set(runLines(out)).size, 5);
  const hostile = 'a\x1b[2J\r\nforged line‮';
  const hostileOut = summarize([r(hostile), r(`${hostile}2`)]);
  assert.equal(runLines(hostileOut).length, 2);
  assert.ok(hostileOut.split('\n').every((l) => !/^forged line/.test(l)));
  assert.match(hostileOut, /⟦x1b⟧/);
});

test('Q12 flags are NEVER read by truthiness: triggerPathKnown and targetIsTrackedChild with true, false, "true", "false", null, absent, 1, 0, {} and [] — only the boolean true counts as yes, "false" is never true, and an undeterminable value is reported, not guessed', () => {
  const values = [true, false, 'true', 'false', null, ABSENT, 1, 0, {}, []];
  for (const value of values) {
    const known = value === ABSENT ? {} : { triggerPathKnown: value };
    const build = summarize([{ ts: '2026-01-01T00:00:01.000Z', seq: 1, event: 'FILE_CHANGE_DETECTED', runId: 'r', buildId: 1, ...known, distinctPaths: 1, areas: ['a'], paths: ['p.ts'] }]);
    const buildLine = build.split('\n').find((l) => /^ {2}build /.test(l));
    const label = JSON.stringify(value);
    if (value === true) assert.match(buildLine, /1 real path\(s\)/, label);
    else assert.doesNotMatch(buildLine, /real path\(s\)/, `${label} must not be read as true`);
    if (value === false || value === ABSENT) assert.match(buildLine, /NO concrete path was delivered/, label);
    if (value !== true && value !== false && value !== ABSENT) assert.match(buildLine, /the trigger cannot be determined: triggerPathKnown has an unexpected value/, label);

    const child = summarize([{ ts: '2026-01-01T00:00:01.000Z', seq: 1, event: 'CHILD_SIGNAL', runId: 'r', targetPid: 4, ...(value === ABSENT ? {} : { targetIsTrackedChild: value }) }]);
    if (value === true) assert.match(child, /target=4\(tracked child\)/, label);
    else assert.doesNotMatch(child, /\(tracked child\)/, `${label} must not be read as true`);
    if (value !== true && value !== false && value !== ABSENT) assert.match(child, /targetIsTrackedChild has an unexpected value/, label);
  }
});

test('Q13 `path` is shown only when it is present and not empty, with no truthiness: 0 and false are shown as what they are, an empty string, null and absent are not shown, an object is shown as a type word', () => {
  const line = (path) => summarize([{ ts: '2026-01-01T00:00:01.000Z', seq: 1, event: 'X', runId: 'r', ...(path === ABSENT ? {} : { path }) }]).split('\n')[0];
  assert.match(line('a/b.ts'), /path=a\/b\.ts/);
  assert.match(line(0), /path=0/);
  assert.match(line(false), /path=false/);
  assert.match(line({ x: 1 }), /path=\[object\]/);
  for (const none of ['', null, ABSENT]) assert.doesNotMatch(line(none), /path=/);
});
