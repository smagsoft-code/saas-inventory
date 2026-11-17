'use strict';
// summarize.cjs, section "Compilations started by a file-change status": a build is identified by the identity of its RUN (type and whole value) together with its buildId, because buildId can repeat between runs.
// Every assertion reads the observable summary (the printed build lines), never an internal structure.
const test = require('node:test');
const assert = require('node:assert/strict');
const { summarize } = require('../summarize.cjs');

const ABSENT = Symbol('absent');
let counter = 0;
/** a FILE_CHANGE_DETECTED record; `file` is what tells the builds apart in the output */
const build = (runId, buildId, file, extra = {}) => {
  counter += 1;
  return {
    ts: `2026-01-01T00:00:${String(counter % 60).padStart(2, '0')}.000Z`,
    seq: counter,
    event: 'FILE_CHANGE_DETECTED',
    ...(runId === ABSENT ? {} : { runId }),
    ...(buildId === ABSENT ? {} : { buildId }),
    triggerPathKnown: true,
    distinctPaths: 1,
    areas: ['src'],
    paths: [file],
    ...extra,
  };
};
const buildLines = (out) => out.split('\n').filter((l) => /^ {2}build /.test(l));
const UNATTRIBUTED = /cannot be attributed to a run and a build/;

test('B1 the same buildId in two DIFFERENT runs keeps both builds, each with its own paths and its own run', () => {
  const lines = buildLines(summarize([build('run-a', 1, 'a.ts'), build('run-b', 1, 'b.ts')]));
  assert.equal(lines.length, 2);
  assert.match(lines[0], /build 1 at .*a\.ts.*; run run-a$/);
  assert.match(lines[1], /build 1 at .*b\.ts.*; run run-b$/);
});

test('B2 the same buildId in the SAME run keeps the previous semantics: one build, the later record replaces the earlier', () => {
  const lines = buildLines(summarize([build('run-a', 1, 'first.ts'), build('run-a', 1, 'second.ts')]));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /second\.ts/);
  assert.doesNotMatch(lines[0], /first\.ts/);
});

test('B3 runId 5 (number) and "5" (string) with the same buildId are two builds, titled differently', () => {
  const lines = buildLines(summarize([build(5, 1, 'n.ts'), build('5', 1, 's.ts')]));
  assert.equal(lines.length, 2);
  assert.match(lines[0], /n\.ts.*; run ⟦number 5⟧$/);
  assert.match(lines[1], /s\.ts.*; run 5$/);
});

test('B4 an ABSENT runId is never merged with an identified run, nor with another record without runId: each one is shown on its own and says it cannot be attributed', () => {
  const lines = buildLines(summarize([build('run-a', 1, 'a.ts'), build(ABSENT, 1, 'x.ts'), build(ABSENT, 1, 'y.ts')]));
  assert.equal(lines.length, 3);
  assert.match(lines[0], /a\.ts.*; run run-a$/);
  assert.match(lines[1], /x\.ts.*; run ⟦no runId⟧ \(this record cannot be attributed/);
  assert.match(lines[2], /y\.ts.*; run ⟦no runId⟧ \(this record cannot be attributed/);
  assert.doesNotMatch(lines[0], UNATTRIBUTED);
  // the textual marker of the Runs section is just a string here
  const marker = buildLines(summarize([build('unknown-run', 1, 'm.ts'), build(ABSENT, 1, 'z.ts')]));
  assert.equal(marker.length, 2);
  assert.match(marker[0], /m\.ts.*; run unknown-run$/);
  assert.match(marker[1], UNATTRIBUTED);
});

test('B5 an INVALID runId (null, object, array, boolean) is never assigned to another run: every record stays on its own, labelled, with no replacement between them', () => {
  const invalid = [null, { toString: 1 }, ['run-a'], true];
  const lines = buildLines(summarize([build('run-a', 1, 'real.ts'), ...invalid.map((v, i) => build(v, 1, `bad${i}.ts`)), ...invalid.map((v, i) => build(v, 1, `again${i}.ts`))]));
  assert.equal(lines.length, 1 + 8, 'nothing was replaced or merged');
  assert.match(lines[0], /real\.ts.*; run run-a$/);
  for (let i = 1; i < lines.length; i += 1) assert.match(lines[i], UNATTRIBUTED);
  assert.match(lines[1], /bad0\.ts.*⟦null runId⟧/);
  assert.match(lines[2], /bad1\.ts.*⟦invalid runId: object⟧/);
  assert.match(lines[3], /bad2\.ts.*⟦invalid runId: array⟧/);
  assert.match(lines[4], /bad3\.ts.*⟦invalid runId: boolean⟧/);
  assert.doesNotMatch(lines[0], /bad|again/, 'the identified run did not absorb any of them');
});

test('B6 records of several runs INTERLEAVED: every build of every run is kept, builds appear in the order they first appear, and a repeated build is updated in place', () => {
  const lines = buildLines(summarize([
    build('r1', 1, 'r1-b1-first.ts'),
    build('r2', 1, 'r2-b1.ts'),
    build('r1', 2, 'r1-b2.ts'),
    build('r3', 1, 'r3-b1.ts'),
    build('r2', 2, 'r2-b2.ts'),
    build('r1', 1, 'r1-b1-later.ts'),
  ]));
  assert.equal(lines.length, 5);
  const expected = [['r1-b1-later.ts', 'r1', '1'], ['r2-b1.ts', 'r2', '1'], ['r1-b2.ts', 'r1', '2'], ['r3-b1.ts', 'r3', '1'], ['r2-b2.ts', 'r2', '2']];
  expected.forEach(([file, run, id], i) => {
    assert.match(lines[i], new RegExp(`build ${id} at .*${file.replace('.', '\\.')}.*; run ${run}$`), lines[i]);
  });
  assert.ok(!lines.join('\n').includes('r1-b1-first.ts'), 'the earlier record of the same build of the same run was replaced');
});

test('B7 several DIFFERENT builds inside one run are all kept', () => {
  const lines = buildLines(summarize([build('r', 1, 'a.ts'), build('r', 2, 'b.ts'), build('r', 3, 'c.ts')]));
  assert.equal(lines.length, 3);
  ['a', 'b', 'c'].forEach((f, i) => assert.match(lines[i], new RegExp(`build ${i + 1} at .*${f}\\.ts.*; run r$`)));
});

test('B8 buildId keeps its type inside a run (1 and "1" are two builds) and a record with an absent or invalid buildId is not merged with anything', () => {
  const lines = buildLines(summarize([build('r', 1, 'n.ts'), build('r', '1', 's.ts'), build('r', ABSENT, 'u1.ts'), build('r', ABSENT, 'u2.ts'), build('r', { a: 1 }, 'o.ts')]));
  assert.equal(lines.length, 5);
  assert.doesNotMatch(lines[0], UNATTRIBUTED);
  assert.doesNotMatch(lines[1], UNATTRIBUTED);
  for (const i of [2, 3, 4]) assert.match(lines[i], UNATTRIBUTED);
});

test('B9 the Runs section and the builds agree on identity: the run titled in "Runs" is the one named on the build line, for numeric, string and hostile run ids; and the title cannot forge a line', () => {
  const hostile = 'a\x1b[2J\r\nforged line‮';
  const out = summarize([build(5, 1, 'n.ts'), build('5', 1, 's.ts'), build(hostile, 1, 'h.ts')]);
  const runs = out.split('\n').filter((l) => /^ {2}run /.test(l));
  const lines = buildLines(out);
  assert.equal(runs.length, 3);
  assert.equal(lines.length, 3);
  runs.forEach((r, i) => assert.ok(lines[i].endsWith(`; run ${r.replace(/^ {2}run /, '').replace(/:$/, '')}`), `${r} / ${lines[i]}`));
  assert.ok(out.split('\n').every((l) => !/^forged line/.test(l)));
  assert.match(out, /⟦x1b⟧/);
});

test('B10 no build at all: the section still says none', () => {
  assert.match(summarize([{ ts: '2026-01-01T00:00:00.000Z', seq: 1, event: 'X', runId: 'r' }]), /Compilations started by a file-change status:\n {2}none/);
});
