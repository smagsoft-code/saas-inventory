'use strict';
// summarize.cjs and the "Runs" section: a normal start, a RE-EMITTED start, an ABSENT start, an UNCERTAIN start, the gaps and counters that say what is missing from the log, and odd input.
// Pure function over hand-written records: no process, no file, no log directory.
const test = require('node:test');
const assert = require('node:assert/strict');
const { summarize } = require('../summarize.cjs');

const rec = (seq, event, ts, extra = {}) => ({ ts, seq, event, runId: 'run-1', ...extra });
const warningLines = (out) => out.split('\n').filter((l) => /^ {4}warning:/.test(l));

test('a normal, complete run: the start is the ts of WATCHER_STARTED, the stop shows uptimeMs and the counters, and there is no warning', () => {
  const out = summarize([
    rec(1, 'WATCHER_STARTED', '2026-01-01T00:00:00.000Z'),
    rec(2, 'COMPILATION_STARTED', '2026-01-01T00:00:01.000Z'),
    rec(3, 'WATCHER_STOPPED', '2026-01-01T00:00:05.000Z', { uptimeMs: 5000, logStats: { dropped: 0, transientRefusals: 0, disabled: null } }),
  ]);
  assert.match(out, /run run-1:/);
  assert.match(out, /start: 2026-01-01T00:00:00\.000Z\n/);
  assert.match(out, /stop: 2026-01-01T00:00:05\.000Z, uptimeMs=5000 \(measured since the process started, not since the preload was activated\)/);
  assert.match(out, /stop statistics: dropped=0 transientRefusals=0\n/, 'a null `disabled` is not printed as a value');
  assert.deepEqual(warningLines(out), []);
  assert.doesNotMatch(out, /RE-EMITTED|uncertain|UNKNOWN/);
  assert.match(out, /A run with no warning is not proven complete/, 'the summary never claims completeness');
});

test('a RE-EMITTED start: the run starts at originalTs (never at the ts of the re-emission), with the delay, and the gaps left by the refused records are warned about', () => {
  const out = summarize([
    rec(2, 'COMPILATION_STARTED', '2026-01-01T00:00:03.000Z'),
    rec(4, 'WATCHER_STARTED', '2026-01-01T00:00:04.000Z', { reemitted: true, originalTs: '2026-01-01T00:00:00.000Z' }),
    rec(5, 'WATCHER_STOPPED', '2026-01-01T00:00:09.000Z', { uptimeMs: 9000 }),
  ]);
  assert.match(out, /2026-01-01T00:00:04\.000Z {2}#4 {2}WATCHER_STARTED {2}RE-EMITTED {2}originalTs=2026-01-01T00:00:00\.000Z {2}\(ts is when it was written, not when the watcher started\)/, 'the event line is marked');
  assert.match(out, /start: 2026-01-01T00:00:00\.000Z — instant of the first attempt \(WATCHER_STARTED was RE-EMITTED; ts 2026-01-01T00:00:04\.000Z is when it was written, 4000 ms later\)/);
  assert.doesNotMatch(out, /start: 2026-01-01T00:00:04\.000Z/, 'the write instant is never presented as the start');
  assert.match(out, /records refused between the first attempt and the re-emission are not in this log; records written in that interval, if any, are/);
  assert.match(out, /warning: the first record of this run in the log is #2: records #1 to #1 are not in the log/);
  assert.match(out, /warning: 1 sequence number\(s\) are missing in 1 place\(s\) \(after #2 comes #4\)/);
});

test('a re-emitted start whose originalTs is LATER than its ts (clock skew or damage) is labelled uncertain, gives no delay and says why', () => {
  const out = summarize([rec(2, 'WATCHER_STARTED', '2026-01-01T00:00:00.000Z', { reemitted: true, originalTs: '2026-01-01T00:00:05.000Z' })]);
  assert.match(out, /start \(uncertain\): 2026-01-01T00:00:05\.000Z — instant of the first attempt claimed by a RE-EMITTED WATCHER_STARTED \(ts 2026-01-01T00:00:00\.000Z is when it was written\), but originalTs is LATER than the ts of the record \(2026-01-01T00:00:00\.000Z\): clock skew or a damaged record, so no delay is given/);
  assert.doesNotMatch(out, / ms later/);
});

test('an ABSENT start: the start is UNKNOWN, and the estimate from STOPPED.ts minus uptimeMs is labelled as the process start and as an estimate', () => {
  const out = summarize([
    rec(3, 'COMPILATION_STARTED', '2026-01-01T00:00:03.000Z'),
    rec(7, 'WATCHER_STOPPED', '2026-01-01T00:01:00.000Z', { uptimeMs: 60000 }),
  ]);
  assert.match(out, /start: UNKNOWN — there is no WATCHER_STARTED in the log for this run/);
  assert.match(out, /start estimate: about 2026-01-01T00:00:00\.000Z \(WATCHER_STOPPED\.ts minus uptimeMs: the moment the process started, a little before the preload was activated; an estimate, not a record\)/);
});

test('an absent start AND an absent stop: both are said, the possible causes are listed (including a failed exit handler), no estimate is invented, and the counters are declared unknown', () => {
  const out = summarize([rec(1, 'COMPILATION_STARTED', '2026-01-01T00:00:03.000Z')]);
  assert.match(out, /start: UNKNOWN/);
  assert.doesNotMatch(out, /start estimate/);
  assert.match(out, /stop: no WATCHER_STOPPED \(a hard kill; a destination that could not be written; the logger switched itself off, for example at its file limit or after repeated write errors; WATCHER_STOPPED itself was refused; the exit handler failed, see the stderr of the watcher; or the log was cut\)/);
  assert.match(out, /warning: without WATCHER_STOPPED the counters of lost records are unknown, so the timeline may be incomplete/);
});

test('a WATCHER_STARTED written AFTER other records, without the marker, is labelled `start (uncertain)` and never given as the start', () => {
  const out = summarize([
    rec(2, 'COMPILATION_STARTED', '2026-01-01T00:00:03.000Z'),
    rec(4, 'WATCHER_STARTED', '2026-01-01T00:00:04.000Z'),
  ]);
  assert.match(out, /start \(uncertain\): 2026-01-01T00:00:04\.000Z — the ts of this record is when it was WRITTEN, not necessarily when the watcher started: it was written AFTER other records \(the first is #2\)/);
  assert.doesNotMatch(out, /^ {4}start: /m);
});

test('the only record is a TRUNCATED WATCHER_STARTED with seq above 1 (a truncated re-emission written at exit): uncertain, with BOTH reasons, and the missing earlier records warned about', () => {
  const out = summarize([rec(3, 'WATCHER_STARTED', '2026-01-01T00:00:09.000Z', { truncated: true })]);
  assert.match(out, /start \(uncertain\): 2026-01-01T00:00:09\.000Z/);
  assert.match(out, /the record is truncated \(its fields were dropped, so a re-emission would have lost its marker\)/);
  assert.match(out, /its sequence number is #3, not #1: earlier records were refused or the log is cut/);
  assert.match(out, /warning: the first record of this run in the log is #3: records #1 to #2 are not in the log/);
});

test('the counters of WATCHER_STOPPED are printed only when present, and any loss turns into an INCOMPLETE warning that says how many, not which', () => {
  const out = summarize([
    rec(1, 'WATCHER_STARTED', '2026-01-01T00:00:00.000Z'),
    rec(2, 'WATCHER_STOPPED', '2026-01-01T00:00:05.000Z', { uptimeMs: 5000, logStats: { dropped: 3, transientRefusals: 2, disabled: 'dir-invalid', destinationInvalidated: 'a link loop' } }),
  ]);
  assert.match(out, /stop statistics: dropped=3 transientRefusals=2 disabled=dir-invalid destinationInvalidated=a link loop/);
  assert.match(out, /warning: the timeline is INCOMPLETE: 3 record\(s\) dropped; 2 transient refusal\(s\); the logger was disabled \(dir-invalid\); the destination was invalidated \(the counters say how many, not which events\)/);
  const bare = summarize([rec(1, 'WATCHER_STARTED', '2026-01-01T00:00:00.000Z'), rec(2, 'WATCHER_STOPPED', '2026-01-01T00:00:05.000Z', { uptimeMs: 5000 })]);
  assert.match(bare, /stop statistics: not present in this WATCHER_STOPPED/, 'nothing is invented when logStats is absent');
  assert.doesNotMatch(bare, /dropped=|transientRefusals=/);
});

test('sequence-number gaps between written records are reported with their position (at most five are listed)', () => {
  const events = [1, 2, 4, 7, 9, 12, 14, 17, 20].map((n) => rec(n, 'X', '2026-01-01T00:00:00.000Z'));
  const out = summarize(events);
  assert.match(out, /warning: 11 sequence number\(s\) are missing in 7 place\(s\) \(after #2 comes #4; after #4 comes #7; after #7 comes #9; after #9 comes #12; after #12 comes #14; …\)/);
});

test('an empty uptimeMs is not read as zero, and odd input (no runId, no seq, no ts, no events at all) never throws', () => {
  const out = summarize([rec(1, 'WATCHER_STARTED', '2026-01-01T00:00:00.000Z'), rec(2, 'WATCHER_STOPPED', '2026-01-01T00:00:05.000Z', { uptimeMs: '' })]);
  assert.doesNotMatch(out, /uptimeMs=/);
  assert.doesNotThrow(() => summarize([{ event: 'WATCHER_STARTED' }, { event: 'WATCHER_STOPPED', seq: 'x', ts: 'not a date', uptimeMs: 'abc' }, { event: 'X', runId: 'b', seq: 1.5 }]));
  const empty = summarize([]);
  assert.match(empty, /Runs \(start and stop/);
  assert.match(empty, /A run with no warning is not proven complete/);
});

test('two runs in one log are described separately', () => {
  const out = summarize([
    { ts: '2026-01-01T00:00:00.000Z', seq: 1, event: 'WATCHER_STARTED', runId: 'a' },
    { ts: '2026-01-01T00:00:00.500Z', seq: 1, event: 'WATCHER_STARTED', runId: 'b', reemitted: true, originalTs: '2026-01-01T00:00:00.100Z' },
  ]);
  assert.match(out, /run a:\n {4}start: 2026-01-01T00:00:00\.000Z\n/);
  assert.match(out, /run b:\n {4}start: 2026-01-01T00:00:00\.100Z — instant of the first attempt/);
});
