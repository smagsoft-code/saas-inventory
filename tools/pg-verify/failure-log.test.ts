import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  DETAIL_MAX_LENGTH,
  FailureLog,
  formatSummary,
  LABEL_MAX_LENGTH,
  runWithSummary,
  sanitizeText,
  sectionIdOf,
  type FailureKind,
  type SummaryDeps,
} from './failure-log';

/** Pure unit tests: no process, no connection, no file written. The only file read is the verifier's own source, for the static checks. */
const FAKE_SECRET = 'fake-secret-value-123';

function capture(): { deps: SummaryDeps; printed: string[][] } {
  const printed: string[][] = [];
  return { printed, deps: { print: (lines) => void printed.push([...lines]), describe: (error) => (error instanceof Error ? `${error.name}: ${error.message}` : String(error)) } };
}

describe('FailureLog', () => {
  it('records the three kinds in insertion order, with section, label and detail', () => {
    const log = new FailureLog();
    log.recordFailure('CHECK', '5', '55 tables exist', 'found 56');
    log.recordFailure('STEP', '9', 'db:seed', 'exited with status 1');
    log.recordFailure('CLEANUP', 'Stopping', 'stopping PostgreSQL', 'REMOVE_FAILED');
    assert.equal(log.count, 3);
    assert.deepEqual(
      log.list().map((r) => [r.kind, r.section, r.label, r.detail]),
      [
        ['CHECK', '5', '55 tables exist', 'found 56'],
        ['STEP', '9', 'db:seed', 'exited with status 1'],
        ['CLEANUP', 'Stopping', 'stopping PostgreSQL', 'REMOVE_FAILED'],
      ],
    );
  });

  it('does not deduplicate: the same label failing twice is two failures (verifySeedResult runs in sections 9 and 10)', () => {
    const log = new FailureLog();
    log.recordFailure('CHECK', '9', 'demo tenant exists after seed/reset');
    log.recordFailure('CHECK', '10', 'demo tenant exists after seed/reset');
    log.recordFailure('CHECK', '10', 'demo tenant exists after seed/reset');
    assert.equal(log.count, 3);
    assert.deepEqual(log.list().map((r) => r.section), ['9', '10', '10']);
  });

  it('the count is the length of the log (there is no parallel counter) and the list is a copy: changing it changes nothing', () => {
    const log = new FailureLog();
    log.recordFailure('CHECK', '5', 'a');
    const copy = log.list() as unknown as unknown[];
    copy.push('intruder');
    copy.length = 0;
    assert.equal(log.count, 1);
    assert.equal(log.list().length, 1);
    assert.throws(() => {
      (log.list()[0] as unknown as { label: string }).label = 'changed';
    }, TypeError);
  });

  it('two logs are independent: a test can never see the residue of another', () => {
    const first = new FailureLog();
    const second = new FailureLog();
    first.recordFailure('STEP', '1', 'only in the first');
    assert.equal(first.count, 1);
    assert.equal(second.count, 0);
    assert.deepEqual(second.list(), []);
  });

  it('keeps every earlier failure when a cleanup failure is recorded afterwards', () => {
    const log = new FailureLog();
    log.recordFailure('CHECK', '5', 'first');
    log.recordFailure('STEP', '9', 'second', 'exited with status 1');
    log.recordFailure('CLEANUP', 'Stopping', 'stopping PostgreSQL', 'STILL_RUNNING');
    assert.deepEqual(log.list().map((r) => r.kind), ['CHECK', 'STEP', 'CLEANUP']);
  });
});

describe('sanitizeText', () => {
  it('redacts secrets, collapses whitespace and newlines into one line, and trims', () => {
    const out = sanitizeText(`  failed:\n\tPGPASSWORD=${FAKE_SECRET}\r\n  and   postgresql://u:${FAKE_SECRET}@h/d  `, 500);
    assert.ok(!out.includes(FAKE_SECRET));
    assert.ok(!/[\r\n\t]/.test(out));
    assert.ok(!/ {2}/.test(out));
    assert.equal(out, out.trim());
    assert.match(out, /PGPASSWORD=\*\*\*/);
  });

  it('truncates to the maximum length, ending in "..." when it was cut, and leaves a short text unchanged', () => {
    const long = sanitizeText('x'.repeat(1000), DETAIL_MAX_LENGTH);
    assert.equal(long.length, DETAIL_MAX_LENGTH);
    assert.ok(long.endsWith('...'));
    assert.equal(sanitizeText('short', DETAIL_MAX_LENGTH), 'short');
    assert.equal(sanitizeText('y'.repeat(DETAIL_MAX_LENGTH), DETAIL_MAX_LENGTH).length, DETAIL_MAX_LENGTH);
  });

  it('the log sanitizes label, detail and section when it stores them', () => {
    const log = new FailureLog();
    const record = log.recordFailure('CHECK', `5\n${'s'.repeat(100)}`, `label\nwith JWT_SECRET=${FAKE_SECRET} ${'l'.repeat(500)}`, `detail\r\nBearer abcdefgh1234567890 ${'d'.repeat(900)}`);
    for (const text of [record.section, record.label, record.detail]) {
      assert.ok(!/[\r\n]/.test(text));
      assert.ok(!text.includes(FAKE_SECRET));
    }
    assert.ok(record.label.length <= LABEL_MAX_LENGTH);
    assert.ok(record.detail.length <= DETAIL_MAX_LENGTH);
    assert.ok(record.section.length <= 40);
    assert.ok(!record.detail.includes('abcdefgh1234567890'));
  });
});

describe('sectionIdOf', () => {
  it('takes the number (with an optional letter) of a numbered title, or the first word of an unnumbered one', () => {
    assert.equal(sectionIdOf('5. Schema verification against pg_catalog'), '5');
    assert.equal(sectionIdOf('14. permissions catalog — exact match'), '14');
    assert.equal(sectionIdOf('8b. app_tenant real capabilities'), '8b');
    assert.equal(sectionIdOf('Stopping PostgreSQL (data directory is wiped)'), 'Stopping');
    assert.equal(sectionIdOf('SUMMARY'), 'SUMMARY');
    assert.equal(sectionIdOf(''), '?');
  });
});

describe('formatSummary', () => {
  it('a completed run with no failure keeps the historical phrase and lists nothing', () => {
    assert.deepEqual(formatSummary([], { status: 'completed' }), ['Status: COMPLETED', 'Failures recorded: 0', 'All checks PASSED.']);
  });

  it('a completed run with failures keeps the historical phrase and lists every failure, numbered, with kind, section, label and detail', () => {
    const log = new FailureLog();
    log.recordFailure('CHECK', '5', '55 tables exist', 'found 56');
    log.recordFailure('STEP', '11', 'test:integration', 'exited with status 1');
    assert.deepEqual(formatSummary(log.list(), { status: 'completed' }), [
      'Status: COMPLETED',
      'Failures recorded: 2',
      '2 check(s) FAILED — see [FAIL] lines above.',
      'Failed checks:',
      '  1. [CHECK 5] 55 tables exist — found 56',
      '  2. [STEP 11] test:integration — exited with status 1',
    ]);
  });

  it('a failure without detail has no dangling separator', () => {
    const log = new FailureLog();
    log.recordFailure('CHECK', '8', 'app_tenant does NOT have BYPASSRLS');
    assert.equal(formatSummary(log.list(), { status: 'completed' })[4], '  1. [CHECK 8] app_tenant does NOT have BYPASSRLS');
  });

  it('an aborted run says so, lists what was recorded before the abort, gives the reason and never says "All checks PASSED."', () => {
    const log = new FailureLog();
    log.recordFailure('CHECK', '5', 'first', 'found 1');
    log.recordFailure('CLEANUP', 'Stopping', 'stopping PostgreSQL', 'REMOVE_FAILED');
    const withFailures = formatSummary(log.list(), { status: 'aborted', reason: 'Error: boom' });
    assert.deepEqual(withFailures, [
      'Status: ABORTED by an exception',
      'Failures recorded: 2',
      'Failed checks:',
      '  1. [CHECK 5] first — found 1',
      '  2. [CLEANUP Stopping] stopping PostgreSQL — REMOVE_FAILED',
      'Abort reason: Error: boom',
    ]);
    const without = formatSummary([], { status: 'aborted', reason: 'Error: boom' });
    assert.deepEqual(without, ['Status: ABORTED by an exception', 'Failures recorded: 0', 'Abort reason: Error: boom']);
    assert.ok(!without.join('\n').includes('All checks PASSED'));
  });

  it('the abort reason is sanitized and cut as well', () => {
    const lines = formatSummary([], { status: 'aborted', reason: `Error: failed\nPGPASSWORD=${FAKE_SECRET} ${'z'.repeat(900)}` });
    const reason = lines[lines.length - 1] ?? '';
    assert.ok(!reason.includes(FAKE_SECRET));
    assert.ok(!reason.includes('\n'));
    assert.ok(reason.length <= 'Abort reason: '.length + DETAIL_MAX_LENGTH);
  });
});

describe('runWithSummary', () => {
  it('prints a COMPLETED summary when main returns, and resolves', async () => {
    const log = new FailureLog();
    const { deps, printed } = capture();
    await runWithSummary(
      () => {
        log.recordFailure('CHECK', '5', 'x');
        return Promise.resolve();
      },
      log,
      deps,
    );
    assert.equal(printed.length, 1);
    assert.equal(printed[0]?.[0], 'Status: COMPLETED');
    assert.equal(printed[0]?.[1], 'Failures recorded: 1');
  });

  it('prints an ABORTED summary and rethrows EXACTLY the same value (same identity) when main throws', async () => {
    const log = new FailureLog();
    const { deps, printed } = capture();
    const original = new Error('fatal');
    let caught: unknown;
    try {
      await runWithSummary(() => Promise.reject(original), log, deps);
    } catch (error) {
      caught = error;
    }
    assert.equal(caught, original);
    assert.equal(printed.length, 1);
    assert.equal(printed[0]?.[0], 'Status: ABORTED by an exception');
    assert.ok(printed[0]?.includes('Abort reason: Error: fatal'));
  });

  it('also rethrows a value that is not an Error (the same primitive)', async () => {
    const { deps, printed } = capture();
    await assert.rejects(runWithSummary(() => Promise.reject('plain string'), new FailureLog(), deps), (error: unknown) => error === 'plain string');
    assert.ok(printed[0]?.includes('Abort reason: plain string'));
  });

  it('a timeout is recorded exactly once: by the step that throws, never again for the exception that follows', async () => {
    const log = new FailureLog();
    const { deps, printed } = capture();
    const timeout = new Error('Step "db:seed" timed out after 15 minutes.');
    await assert.rejects(
      runWithSummary(
        () => {
          // what run() does: record the failure, then throw
          log.recordFailure('STEP', '9', 'db:seed', 'did not finish within 15 minutes and was killed');
          return Promise.reject(timeout);
        },
        log,
        deps,
      ),
      (error: unknown) => error === timeout,
    );
    assert.equal(log.count, 1, 'the exception is the abort reason, not a second record');
    assert.ok(printed[0]?.includes('  1. [STEP 9] db:seed — did not finish within 15 minutes and was killed'));
    assert.ok(printed[0]?.includes('Abort reason: Error: Step "db:seed" timed out after 15 minutes.'));
  });

  it('keeps the failures recorded before the abort when a cleanup failure is recorded in the middle of the unwinding', async () => {
    const log = new FailureLog();
    const { deps, printed } = capture();
    const boom = new Error('connection refused');
    await assert.rejects(
      runWithSummary(
        () => {
          log.recordFailure('CHECK', '5', 'first');
          log.recordFailure('CHECK', '8', 'second');
          // the finally of main(): the stop fails while an exception is already in flight
          log.recordFailure('CLEANUP', 'Stopping', 'stopping PostgreSQL', 'STILL_RUNNING');
          return Promise.reject(boom);
        },
        log,
        deps,
      ),
      (error: unknown) => error === boom,
    );
    assert.equal(log.count, 3);
    assert.deepEqual(printed[0]?.filter((line) => /^ {2}\d\./.test(line)), [
      '  1. [CHECK 5] first',
      '  2. [CHECK 8] second',
      '  3. [CLEANUP Stopping] stopping PostgreSQL — STILL_RUNNING',
    ]);
  });

  it('a failure to PRINT does not replace the original exception', async () => {
    const original = new Error('the real problem');
    const deps: SummaryDeps = {
      print: () => {
        throw new Error('stdout closed');
      },
      describe: (error) => String(error),
    };
    let caught: unknown;
    try {
      await runWithSummary(() => Promise.reject(original), new FailureLog(), deps);
    } catch (error) {
      caught = error;
    }
    assert.equal(caught, original);
  });

  it('a failure to print does not turn a completed run into a crash', async () => {
    const deps: SummaryDeps = {
      print: () => {
        throw new Error('stdout closed');
      },
      describe: (error) => String(error),
    };
    await runWithSummary(() => Promise.resolve(), new FailureLog(), deps);
  });

  it('a failure to DESCRIBE the error does not replace it either: the reason stays generic', async () => {
    const original = new Error('the real problem');
    const printed: string[][] = [];
    const deps: SummaryDeps = {
      print: (lines) => void printed.push([...lines]),
      describe: () => {
        throw new Error('describe failed');
      },
    };
    let caught: unknown;
    try {
      await runWithSummary(() => Promise.reject(original), new FailureLog(), deps);
    } catch (error) {
      caught = error;
    }
    assert.equal(caught, original);
    assert.ok(printed[0]?.includes('Abort reason: unknown error'));
  });
});

describe('verify-real-postgres.ts uses the log (static: nothing is run)', () => {
  const read = (file: string): string => readFileSync(new URL(file, import.meta.url), 'utf8');
  /** Source without comment lines, so a sentence that mentions a call cannot satisfy or break a check. Block comments are only removed when they START a line (a "/*" inside a string or a glob must not swallow code). */
  const code = (file: string): string => read(file).replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, '').replace(/^\s*\/\/.*$/gm, '');
  const source = code('verify-real-postgres.ts');

  it('no emitter increments a counter any more, and there is no parallel counter', () => {
    assert.ok(!/\bfailures\s*\+=/.test(source));
    assert.ok(!/\blet failures\b/.test(source));
  });

  it('exactly eight emitters record a failure, once each: 1 CHECK, 2 STEP (non-zero exit, timeout), 5 CLEANUP (the two stops, the secondary close error of the identity-check client, and the two of a failed external start: its cleanup and the close of its admin client)', () => {
    const calls = [...source.matchAll(/\brecordFailure\(\s*'(CHECK|STEP|CLEANUP)'/g)].map((m) => m[1] as FailureKind);
    assert.equal(calls.length, 8);
    assert.deepEqual([...calls].sort(), ['CHECK', 'CLEANUP', 'CLEANUP', 'CLEANUP', 'CLEANUP', 'CLEANUP', 'STEP', 'STEP']);
  });

  it('the secondary close error is recorded as CLEANUP exactly once, from the onCloseError callback of createDatabaseOnVerifiedServer (never as an exception)', () => {
    assert.equal([...source.matchAll(/recordFailure\('CLEANUP', 'closing the identity-check client'/g)].length, 1);
    const callbackStart = source.indexOf('createDatabaseOnVerifiedServer(client');
    const recorded = source.indexOf("recordFailure('CLEANUP', 'closing the identity-check client'");
    assert.ok(callbackStart !== -1 && recorded > callbackStart, 'the record sits inside the call that receives the callback');
    assert.equal([...source.matchAll(/recordFailure\('CLEANUP'/g)].length, 5);
  });

  it('the two emitters of a failed external start record CLEANUP exactly once each, and both live inside startExternal (never as an exception)', () => {
    const external = source.slice(source.indexOf('async function startExternal'), source.indexOf('async function startAttached'));
    assert.ok(external.length > 0);
    assert.equal([...external.matchAll(/recordFailure\('CLEANUP', 'cleaning up after a failed external start'/g)].length, 1);
    assert.equal([...external.matchAll(/recordFailure\('CLEANUP', 'closing the external admin client after a failed start'/g)].length, 1);
    assert.equal([...external.matchAll(/\brecordFailure\(/g)].length, 2, 'startExternal has exactly these two emitters');
  });

  it('the timeout records and THEN throws, and the exit-code path records nothing about the exception', () => {
    const timeoutBlock = /if \(timedOut\) \{[\s\S]*?\n {2}\}/.exec(source)?.[0] ?? '';
    assert.ok(timeoutBlock.indexOf("recordFailure('STEP'") !== -1 && timeoutBlock.indexOf("recordFailure('STEP'") < timeoutBlock.indexOf('throw new Error'));
    assert.equal([...timeoutBlock.matchAll(/recordFailure\(/g)].length, 1);
  });

  it('the failure count is the length of the one log, handed to runVerifier, and the run is wrapped by runWithSummary', () => {
    assert.match(source, /const failureLog = new FailureLog\(\);/);
    assert.equal([...source.matchAll(/new FailureLog\(\)/g)].length, 1);
    assert.match(source, /runWithSummary\(main, failureLog,/);
    assert.match(source, /void runVerifier\(mainWithSummary, \(\) => failureLog\.count\);/);
  });

  it('a failing exit status records once, in the branch after the timeout block, and run() has exactly those two emitters (never both for one step)', () => {
    const runBody = source.slice(source.indexOf('async function run('), source.indexOf('async function main('));
    assert.ok(runBody.length > 0);
    assert.equal([...runBody.matchAll(/recordFailure\(\s*'STEP'/g)].length, 2);
    assert.equal([...runBody.matchAll(/recordFailure\(/g)].length, 2);
    // the timeout branch ends with a throw, so the status branch that follows it is never reached for a step that timed out
    assert.match(runBody, /if \(timedOut\) \{[\s\S]*?throw new Error\([\s\S]*?\n {2}\}\s*if \(result\.status !== 0\) \{\s*recordFailure\('STEP'/);
  });

  it('external commands keep inheriting stdio and no error message or command line is recorded', () => {
    assert.match(source, /stdio: 'inherit'/);
    assert.ok(!/recordFailure\([^)]*(error\.message|\.stderr|\.stdout|\.output)/.test(source));
    assert.ok(!/recordFailure\([^)]*\bargs\b/.test(source));
  });
});
