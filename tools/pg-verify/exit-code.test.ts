import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  defaultRunDeps,
  describeError,
  finishProcess,
  flushStream,
  redactSecrets,
  runVerifier,
  SENTINEL_RUNNING_MESSAGE,
  stopReportingFailure,
  type FlushableStream,
  type RunDeps,
} from './exit-code';

/** Unit tests of the ending logic with fake streams and fake dependencies: nothing here ends the process. The real process behaviour is in exit-code.process.test.ts. */
const fakeSecret = 'Zq9!fake-not-a-real-secret';
const plainSecret = 'Zq9fakeNotARealSecret';

const recordingStream = (log: string[], name: string, behaviour: 'flushes' | 'never' | 'throws' = 'flushes'): FlushableStream => ({
  write(_chunk: string, callback?: (error?: Error | null) => void): unknown {
    log.push(`${name}.write`);
    if (behaviour === 'throws') throw new Error('write after end');
    if (behaviour === 'flushes') setImmediate(() => { log.push(`${name}.flushed`); callback?.(null); });
    return true;
  },
});

describe('redactSecrets — positive cases (synthetic values only)', () => {
  const cases: ReadonlyArray<readonly [string, string]> = [
    ['PGPASSWORD', `PGPASSWORD=${plainSecret}`],
    ['APP_TENANT_PASSWORD', `APP_TENANT_PASSWORD=${plainSecret}`],
    ['APP_PLATFORM_PASSWORD', `APP_PLATFORM_PASSWORD=${plainSecret}`],
    ['JWT_SECRET', `JWT_SECRET=${plainSecret}`],
    ['JWT_REFRESH_SECRET', `JWT_REFRESH_SECRET=${plainSecret}`],
    ['name ending in _TOKEN', `N8N_EVENTS_AUTH_TOKEN=${plainSecret}`],
    ['name ending in _SECRET', `CLIENT_SECRET=${plainSecret}`],
    ['name ending in _PASSWORD', `MIGRATOR_INCREMENTAL_PASSWORD=${plainSecret}`],
    ['password= parameter', `connect failed (password=${plainSecret})`],
    ['secret= parameter', `secret=${plainSecret}`],
    ['token= parameter', `?token=${plainSecret}&x=1`],
    ['colon and space', `token: ${plainSecret}`],
    ['colon without space', `password:${plainSecret}`],
    ['JSON double quotes', `{"password":"${plainSecret}"}`],
    ['JSON with spaces', `{ "api_key" : "${plainSecret}" }`],
    ['JSON single quotes', `{'jwt_secret': '${plainSecret}'}`],
    ['JSON value with spaces inside the quotes', `{"password":"${plainSecret} with spaces"}`],
    ['Bearer token', `Authorization: Bearer ${plainSecret}.part-2`],
    ['URL credentials', `postgresql://user:${plainSecret}@127.0.0.1:5432/db`],
    ['URL credentials, other scheme', `redis://default:${plainSecret}@cache:6379`],
  ];
  for (const [label, text] of cases) {
    it(`hides the whole value: ${label}`, () => {
      const out = redactSecrets(text);
      assert.ok(!out.includes(plainSecret), `the value is still visible: ${out}`);
      assert.ok(!/Zq9/.test(out), `a fragment of the value is still visible: ${out}`);
      assert.match(out, /\*\*\*/);
    });
  }

  it('keeps the name, the separator and the rest of the message', () => {
    assert.equal(redactSecrets(`failed: PGPASSWORD=${plainSecret} rejected`), 'failed: PGPASSWORD=*** rejected');
    assert.equal(redactSecrets(`{"jwt_secret":"${plainSecret}","port":5432}`), '{"jwt_secret":"***","port":5432}');
    assert.equal(redactSecrets(`token: ${plainSecret}, retry in 5 s`), 'token: ***, retry in 5 s');
    assert.equal(redactSecrets(`postgresql://app:${plainSecret}@db:5432/x?sslmode=disable`), 'postgresql://app:***@db:5432/x?sslmode=disable');
    assert.equal(redactSecrets(`Bearer ${plainSecret}.part-2 was rejected`), 'Bearer *** was rejected');
  });

  it('is applied to several secrets in one message', () => {
    const out = redactSecrets(`PGPASSWORD=${plainSecret} JWT_SECRET=${plainSecret} postgresql://u:${plainSecret}@h/d {"password":"${plainSecret}"}`);
    assert.ok(!out.includes(plainSecret));
    assert.equal((out.match(/\*\*\*/g) ?? []).length, 4);
  });
});

describe('redactSecrets — negative cases: information that is NOT a secret survives', () => {
  const untouched = [
    'password authentication failed for user "postgres"',
    'no password supplied',
    'the secret is not set in this environment',
    'invalid token count',
    'tokenizer: fine',
    'secretary=Ana',
    'NODE_ENV=production',
    'PORT=4000',
    'Bearer authentication scheme is not supported',
    'postgresql://127.0.0.1:5432/saas_inventory_verify',
    'connect ECONNREFUSED 127.0.0.1:5432',
    'The testing port is not a valid unprivileged port.',
    'passwords must differ',
    'cwd=/home/someone/project',
  ];
  for (const text of untouched) {
    it(`unchanged: ${text}`, () => {
      assert.equal(redactSecrets(text), text);
    });
  }
});

describe('describeError', () => {
  it('describes Error objects, plain values and the undefined rejection of embedded-postgres, without secrets', () => {
    assert.match(describeError(new Error(`bad password=${fakeSecret}`)), /^Error: bad password=\*\*\*$/);
    assert.match(describeError(undefined), /rejected without an error object/);
    assert.match(describeError(null), /rejected without an error object/);
    assert.match(describeError('plain'), /^plain$/);
    assert.ok(!describeError({ toString: () => `x://u:${fakeSecret}@h/` }).includes(fakeSecret));
    const withStack = describeError(Object.assign(new Error('boom'), { stack: `Error: boom\n    at a (${'file'}:1:1)\n    at b (file:2:2)` }), true);
    assert.match(withStack, /boom\n\s+at a/);
  });

  it('redacts BEFORE truncating, so a secret cannot survive by straddling the cut', () => {
    const out = describeError(new Error(`${'x'.repeat(3990)} JWT_SECRET=${plainSecret}`));
    assert.ok(!out.includes('Zq9'));
    assert.ok(out.length <= 4000);
  });
});

describe('flushStream / finishProcess — the output is handed over before the process ends', () => {
  it('waits for the callback of an empty write, which fires after every earlier write has been flushed', async () => {
    const log: string[] = [];
    await flushStream(recordingStream(log, 'out'));
    assert.deepEqual(log, ['out.write', 'out.flushed']);
  });

  it('does not wait on a destroyed or non-writable stream, nor forever on one that never answers, nor on one that throws', async () => {
    const log: string[] = [];
    await flushStream({ write: () => true, destroyed: true });
    await flushStream({ write: () => true, writable: false });
    await flushStream(recordingStream(log, 'stuck', 'never'), 20);
    await flushStream(recordingStream(log, 'broken', 'throws'));
    assert.deepEqual(log, ['stuck.write', 'broken.write']);
  });

  it('the flush limit uses a REFERENCED timer: it keeps the event loop alive, so a lost write callback cannot end in beforeExit', async () => {
    const before = process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length;
    const pending = flushStream(recordingStream([], 'stuck', 'never'), 50);
    const during = process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length;
    await pending;
    assert.ok(during > before, 'a Timeout resource is active while the flush is pending (an unref()-ed timer is not listed)');
  });

  it('flushes stdout and stderr FIRST and only then calls exit, with exactly the requested code', async () => {
    const log: string[] = [];
    await finishProcess(7, { streams: [recordingStream(log, 'out'), recordingStream(log, 'err')], exit: (code) => { log.push(`exit(${String(code)})`); }, flushTimeoutMs: 1000 });
    assert.equal(log[log.length - 1], 'exit(7)');
    assert.ok(log.indexOf('out.flushed') < log.indexOf('exit(7)') && log.indexOf('err.flushed') < log.indexOf('exit(7)'));
    assert.equal(log.filter((entry) => entry.startsWith('exit')).length, 1);
  });
});

interface Harness {
  readonly deps: RunDeps;
  readonly errors: string[];
  readonly finished: number[];
  readonly abandoned: Array<{ code: number; message: string }>;
  readonly sentinel: { armed: number; disarmed: number; fire: () => void };
}

function harness(overrides: Partial<RunDeps> & { pending?: number | string | null | undefined } = {}): Harness {
  const errors: string[] = [];
  const finished: number[] = [];
  const abandoned: Array<{ code: number; message: string }> = [];
  let callback: () => void = () => undefined;
  const sentinel = { armed: 0, disarmed: 0, fire: () => callback() };
  const deps: RunDeps = {
    logError: (line) => errors.push(line),
    finish: async (code) => { finished.push(code); },
    pendingExitCode: () => overrides.pending,
    armSentinel: (onAbandoned) => {
      sentinel.armed += 1;
      callback = onAbandoned;
      return () => { sentinel.disarmed += 1; };
    },
    abandon: (code, message) => { abandoned.push({ code, message }); },
    ...overrides,
  };
  return { deps, errors, finished, abandoned, sentinel };
}

describe('runVerifier — the code comes from the real outcome', () => {
  it('0 when nothing failed; nothing is reported', async () => {
    const h = harness();
    await runVerifier(async () => undefined, () => 0, h.deps);
    assert.deepEqual(h.finished, [0]);
    assert.deepEqual(h.errors, []);
  });

  it('1 when any check failed, even though main itself returned normally', async () => {
    const h = harness();
    await runVerifier(async () => undefined, () => 6, h.deps);
    assert.deepEqual(h.finished, [1]);
  });

  it('1 when main throws synchronously, throws asynchronously or rejects (also with undefined), logging a secret-free report and never rejecting', async () => {
    const sync = harness();
    await runVerifier((() => { throw new Error(`sync postgresql://u:${plainSecret}@h/d`); }) as () => Promise<void>, () => 0, sync.deps);
    const asynchronous = harness();
    await runVerifier(async () => { throw new Error(`boom PGPASSWORD=${plainSecret}`); }, () => 0, asynchronous.deps);
    const undef = harness();
    await runVerifier(() => Promise.reject(undefined), () => 0, undef.deps); // embedded-postgres rejects like this
    for (const h of [sync, asynchronous, undef]) assert.deepEqual(h.finished, [1]);
    assert.ok(!sync.errors.join('\n').includes(plainSecret) && !asynchronous.errors.join('\n').includes(plainSecret));
    assert.match(sync.errors.join('\n'), /Verification harness crashed: Error: sync postgresql:\/\/u:\*\*\*@h\/d/);
    assert.match(asynchronous.errors.join('\n'), /PGPASSWORD=\*\*\*/);
  });

  it('1 when somebody already set a non-zero exit code, and 0 stays 0', async () => {
    for (const [pending, expected] of [[3, 1], ['2', 1], ['not-a-number', 1], [0, 0], ['0', 0], [undefined, 0], [null, 0]] as const) {
      const h = harness({ pending });
      await runVerifier(async () => undefined, () => 0, h.deps);
      assert.deepEqual(h.finished, [expected], `pending exit code ${String(pending)}`);
    }
  });

  it('finishes exactly once', async () => {
    const h = harness();
    await runVerifier(async () => { throw new Error('x'); }, () => 4, h.deps);
    assert.equal(h.finished.length, 1);
  });
});

describe('runVerifier — a problem in its own helpers can only make the code non-zero', () => {
  it('failuresOf() throws -> 1, reported without secrets, no rejection', async () => {
    const h = harness();
    await runVerifier(async () => undefined, () => { throw new Error(`counter broke password=${plainSecret}`); }, h.deps);
    assert.deepEqual(h.finished, [1]);
    assert.match(h.errors.join('\n'), /could not read the failure count: Error: counter broke password=\*\*\*/);
    assert.ok(!h.errors.join('\n').includes(plainSecret));
  });

  it('failuresOf() returns something that is not a finite number (NaN, a string) -> 1', async () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, 'many' as unknown as number]) {
      const h = harness();
      await runVerifier(async () => undefined, () => value, h.deps);
      assert.deepEqual(h.finished, [1], String(value));
      assert.match(h.errors.join('\n'), /not a finite number/);
    }
  });

  it('pendingExitCode() throws -> 1, reported without secrets', async () => {
    const h = harness({ pendingExitCode: () => { throw new Error(`unreadable token=${plainSecret}`); } });
    await runVerifier(async () => undefined, () => 0, h.deps);
    assert.deepEqual(h.finished, [1]);
    assert.match(h.errors.join('\n'), /could not read the pending exit code: Error: unreadable token=\*\*\*/);
    assert.ok(!h.errors.join('\n').includes(plainSecret));
  });

  it('logError() throws -> the code is still decided and finish still runs (a diagnostic failure turns nothing into success)', async () => {
    const h = harness({ logError: () => { throw new Error('stderr closed'); } });
    await runVerifier(async () => { throw new Error('primary'); }, () => 0, h.deps);
    assert.deepEqual(h.finished, [1]);
    const ok = harness({ logError: () => { throw new Error('stderr closed'); } });
    await runVerifier(async () => undefined, () => 0, ok.deps);
    assert.deepEqual(ok.finished, [0], 'and a clean run is still 0');
  });

  it('the primary error is reported even when a helper fails afterwards (nothing replaces it)', async () => {
    const h = harness({ pendingExitCode: () => { throw new Error('secondary'); } });
    await runVerifier(async () => { throw new Error('primary'); }, () => { throw new Error('tertiary'); }, h.deps);
    const text = h.errors.join('\n');
    assert.ok(text.indexOf('primary') !== -1 && text.indexOf('tertiary') !== -1 && text.indexOf('secondary') !== -1, text);
    assert.ok(text.indexOf('primary') < text.indexOf('tertiary') && text.indexOf('tertiary') < text.indexOf('secondary'));
    assert.deepEqual(h.finished, [1]);
  });

  it('a failing finish() is reported and the process is ended through abandon() with the decided code', async () => {
    const h = harness({ finish: async () => { throw new Error('flush exploded'); } });
    await runVerifier(async () => undefined, () => 2, h.deps);
    assert.deepEqual(h.abandoned.map((a) => a.code), [1]);
    assert.match(h.errors.join('\n'), /could not finish cleanly: Error: flush exploded/);
    assert.equal(h.sentinel.disarmed, 1);
  });

  it('a sentinel that cannot be armed is reported and the run goes on', async () => {
    const h = harness({ armSentinel: () => { throw new Error('no process object'); } });
    await runVerifier(async () => undefined, () => 0, h.deps);
    assert.deepEqual(h.finished, [0]);
    assert.match(h.errors.join('\n'), /could not arm the completion sentinel/);
  });
});

describe('runVerifier — the completion sentinel', () => {
  it('is armed once and disarmed once on every normal ending (success, failed checks, exception)', async () => {
    for (const [main, failures] of [[async () => undefined, 0], [async () => undefined, 3], [async () => { throw new Error('x'); }, 0]] as const) {
      const h = harness();
      await runVerifier(main, () => failures, h.deps);
      assert.deepEqual([h.sentinel.armed, h.sentinel.disarmed], [1, 1]);
      assert.deepEqual(h.abandoned, []);
    }
  });

  it('is armed BEFORE main starts, so a main that hangs from its first await is already covered', async () => {
    let armedWhenMainStarted = -1;
    const h = harness();
    await runVerifier(async () => { armedWhenMainStarted = h.sentinel.armed; }, () => 0, h.deps);
    assert.equal(armedWhenMainStarted, 1);
  });

  it('if the loop empties while main is still pending, abandon() is called with status 1 and a message that says why — whatever the failure count says', async () => {
    const h = harness();
    let release: () => void = () => undefined;
    const run = runVerifier(() => new Promise<void>((resolve) => { release = resolve; }), () => 0, h.deps);
    await new Promise((resolve) => setImmediate(resolve));
    h.sentinel.fire();
    assert.deepEqual(h.abandoned, [{ code: 1, message: SENTINEL_RUNNING_MESSAGE }]);
    assert.deepEqual(h.finished, [], 'nothing was decided or finished');
    release();
    await run; // lets the test finish cleanly: a real abandon() would already have ended the process
    assert.equal(h.sentinel.disarmed, 1);
  });

  it('if the loop empties while the output is being flushed, abandon() uses the DECIDED code (0 for a clean run, 1 for a failed one)', async () => {
    for (const [failures, expected] of [[0, 0], [5, 1]] as const) {
      let unblock: () => void = () => undefined;
      const h = harness({ finish: (code) => new Promise<void>((resolve) => { h.finished.push(code); unblock = resolve; }) });
      const run = runVerifier(async () => undefined, () => failures, h.deps);
      await new Promise((resolve) => setImmediate(resolve));
      h.sentinel.fire();
      assert.equal(h.abandoned.length, 1);
      assert.equal(h.abandoned[0]?.code, expected);
      assert.match(h.abandoned[0]?.message ?? '', /while the output was being flushed/);
      unblock();
      await run;
    }
  });

  it('the real dependencies register ONE beforeExit listener and remove it on disarm (no leak, no second listener)', () => {
    const before = process.listenerCount('beforeExit');
    const disarm = defaultRunDeps().armSentinel(() => undefined);
    assert.equal(process.listenerCount('beforeExit'), before + 1);
    disarm();
    assert.equal(process.listenerCount('beforeExit'), before);
  });
});

describe('stopReportingFailure — the cleanup can fail without hiding or replacing anything', () => {
  it('does nothing when stop succeeds', async () => {
    const reported: string[] = [];
    await stopReportingFailure(async () => undefined, (d) => reported.push(d));
    assert.deepEqual(reported, []);
  });

  it('reports a failing stop (secret-free) instead of throwing, so a primary error in flight keeps propagating', async () => {
    const reported: string[] = [];
    await stopReportingFailure(async () => { throw new Error(`stop failed password=${plainSecret}`); }, (d) => reported.push(d));
    assert.equal(reported.length, 1);
    assert.match(reported[0] ?? '', /stop failed password=\*\*\*/);
    assert.ok(!(reported[0] ?? '').includes(plainSecret));

    const primary = new Error('primary');
    const caught = await (async (): Promise<unknown> => {
      try {
        try {
          throw primary;
        } finally {
          await stopReportingFailure(async () => { throw new Error('cleanup'); }, () => undefined);
        }
      } catch (error) {
        return error;
      }
    })();
    assert.equal(caught, primary, 'the original error is what reaches the caller');
  });

  it('a stop() that throws synchronously is handled too', async () => {
    const reported: string[] = [];
    await stopReportingFailure((() => { throw new Error('sync stop'); }) as () => Promise<void>, (d) => reported.push(d));
    assert.equal(reported.length, 1);
  });
});
