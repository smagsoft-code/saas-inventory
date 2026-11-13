'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { sanitizeArgv, sanitizeCommandLine, sanitizeText, sanitizeValue } = require('../lib/sanitize.cjs');
const { createLogger, logDirProblem } = require('../lib/log.cjs');
const { makeTmp, readEvents } = require('./helpers.cjs');

// every "secret" below is assembled at run time from harmless pieces, so no credential-shaped literal exists in the source
const word = (...parts) => parts.join('');
const FAKE = word('not', '-a-', 'real', '-value');
const FAKE_JWT = word('eyJ', 'hbGciOiJIUzI1NiJ9', '.', 'eyJzdWIiOiJ0ZXN0In0', '.', 'c2ln');

test('8. sanitising: option values that name a secret are hidden, in both spellings', () => {
  const out = sanitizeArgv([word('--pass', 'word=', FAKE), word('--api', '-key'), FAKE, '--port', '4000', word('--to', 'ken:', FAKE)]);
  assert.deepEqual(out, [word('--pass', 'word=[redacted]'), word('--api', '-key'), '[redacted]', '--port', '4000', word('--to', 'ken:[redacted]')]);
  assert.ok(!JSON.stringify(out).includes(FAKE));
});

test('8. sanitising: URLs with credentials, JWTs, long opaque tokens and NAME=value assignments never survive', () => {
  const url = word('postgres', '://user:', FAKE, '@localhost:5432/db');
  const line = sanitizeCommandLine(`node main.js ${url} ${FAKE_JWT} ${'a'.repeat(40)} ${word('DATABASE_', 'URL=', url)}`);
  assert.ok(!line.includes(FAKE), line);
  assert.ok(!line.includes(FAKE_JWT));
  assert.ok(!line.includes('a'.repeat(40)));
  assert.match(line, /\[redacted\]@localhost/);
  assert.match(line, /DATABASE_URL=\[redacted\]/);
});

test('8. sanitising: free text and nested values', () => {
  assert.equal(sanitizeText(word('login ', 'pass', 'word=', FAKE, ' done')).includes(FAKE), false);
  const v = sanitizeValue({ ok: 'fine', nested: { [word('api', 'Key')]: FAKE, list: [word('Bearer', ' ', FAKE_JWT)] } });
  assert.ok(!JSON.stringify(v).includes(FAKE));
  assert.ok(!JSON.stringify(v).includes(FAKE_JWT));
  assert.equal(v.ok, 'fine');
});

test('8. sanitising: an argument that cannot be shown to be safe is omitted (too long, not a string)', () => {
  const out = sanitizeArgv(['x'.repeat(500), 42, null]);
  assert.deepEqual(out, ['[argument omitted: too long]', '[non-string argument omitted]', '[non-string argument omitted]']);
});

test('1. timestamps are UTC with millisecond precision, and seq/after correlate each event with the previous one', () => {
  const dir = path.join(makeTmp(), 'logs');
  let t = Date.parse('2026-11-04T13:41:18.821Z');
  const logger = createLogger({ dir, runId: 'r1', now: () => t, pid: 10, ppid: 20, stderr: () => {} });
  const a = logger.log('COMPILATION_STARTED', { buildId: 1 });
  t += 7;
  const b = logger.log('COMPILATION_SUCCEEDED', { buildId: 1, durationMs: 7 });
  const events = readEvents(logger.files());
  assert.equal(events[0].ts, '2026-11-04T13:41:18.821Z');
  assert.equal(events[1].ts, '2026-11-04T13:41:18.828Z');
  assert.match(events[0].ts, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  assert.deepEqual([events[0].seq, events[0].after, events[1].seq, events[1].after], [a, null, b, a]);
  assert.deepEqual([events[0].runId, events[0].pid, events[0].ppid], ['r1', 10, 20]);
});

test('the fixed keys cannot be overridden by a field of the same name', () => {
  const dir = path.join(makeTmp(), 'logs');
  const logger = createLogger({ dir, runId: 'r2', now: () => 0, stderr: () => {} });
  logger.log('X', { seq: 999, ts: 'forged', event: 'FORGED', runId: 'forged' });
  const [e] = readEvents(logger.files());
  assert.deepEqual([e.seq, e.event, e.runId, e.ts], [1, 'X', 'r2', '1970-01-01T00:00:00.000Z']);
});

test('9. a failing write never throws, is reported once, and the log gives up after repeated failures', () => {
  const messages = [];
  const failing = { mkdirSync: () => {}, appendFileSync: () => { const e = new Error('disk full'); e.code = 'ENOSPC'; throw e; } };
  const logger = createLogger({ dir: 'unused', runId: 'r3', fsImpl: failing, stderr: (m) => messages.push(m) });
  for (let i = 0; i < 10; i += 1) assert.equal(logger.log('X', { i }), null);
  assert.equal(messages.length, 1);
  assert.match(messages[0], /ENOSPC/);
  assert.ok(!messages[0].includes('disk full'));
  const s = logger.stats();
  assert.equal(s.disabled, 'write-errors');
  assert.equal(s.writeErrors, 5);
});

test('9. a directory that cannot be created does not throw either', () => {
  const failing = { mkdirSync: () => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); }, appendFileSync: () => { throw new Error('unreachable'); } };
  const logger = createLogger({ dir: 'unused', runId: 'r4', fsImpl: failing, stderr: () => {} });
  assert.doesNotThrow(() => logger.log('X'));
});

test('10. size limit: the log moves to a NEW file, never deletes, and stops after maxFiles', () => {
  const dir = path.join(makeTmp(), 'logs');
  const messages = [];
  const logger = createLogger({ dir, runId: 'r5', maxBytes: 600, maxFiles: 3, stderr: (m) => messages.push(m) });
  for (let i = 0; i < 100; i += 1) logger.log('NOISE', { i, pad: 'p'.repeat(40) });
  const files = fs.readdirSync(dir);
  assert.equal(files.length, 3);
  for (const f of files) assert.ok(fs.statSync(path.join(dir, f)).size <= 600, f);
  const first = readEvents([path.join(dir, 'nest-watch-r5.jsonl')]);
  assert.equal(first[0].seq, 1, 'the first file still holds the first event: nothing was deleted');
  assert.equal(logger.stats().disabled, 'file-limit');
  assert.equal(messages.length, 1);
  assert.ok(logger.stats().dropped > 0);
});

test('11. the log directory is refused inside the graph that Nest/TypeScript watch or write', () => {
  const root = path.join(makeTmp(), 'repo');
  assert.equal(logDirProblem(path.join(root, 'scratchpad', 'diagnostics', 'nest-watch'), root), null);
  for (const bad of ['apps/api/src/x', 'apps/api/dist', 'apps/api', 'packages/shared', 'database/migrations', 'tools/pg-verify/logs', 'node_modules/.cache/x']) {
    assert.match(logDirProblem(path.join(root, ...bad.split('/')), root) || '', /inside/, bad);
  }
});
