/* global process, console */
// Fixture for exit-code.process.test.ts. It starts NO server and opens NO connection: it IMPORTS `embedded-postgres` (which registers the async-exit-hook that caused the bug)
// and then ends through the same helpers verify-real-postgres.ts uses. Run with: <runner> exit-code.fixture.mjs <mode>
import EmbeddedPostgres from 'embedded-postgres';
import { defaultRunDeps, runVerifier, stopReportingFailure } from './exit-code.ts';

void EmbeddedPostgres; // import only: no instance is ever created

const mode = process.argv[2] ?? 'success';
const fake = process.env.FIXTURE_FAKE_SECRET ?? 'unset';
let failures = 0;
const onCleanupFailure = (description) => {
  failures += 1;
  console.log(`  [FAIL] stopping PostgreSQL failed — ${description}`);
};

if (mode === 'legacy-bug-canary') {
  // The OLD ending: only set process.exitCode and let the program drain. With embedded-postgres imported this ends with status 0 (the bug). If a future dependency
  // update makes this canary return 1, the library no longer overrides the code and exit-code.ts can be reviewed.
  process.exitCode = 1;
} else if (mode === 'hang') {
  // main() awaits a promise that never settles and nothing else is alive: the event loop empties. The sentinel must turn that into status 1.
  await runVerifier(() => new Promise(() => {}), () => failures);
} else if (mode === 'hang-without-sentinel') {
  // The same hang with the sentinel switched off: shows what the sentinel changes (the library's hook ends the process with 0).
  await runVerifier(() => new Promise(() => {}), () => failures, { ...defaultRunDeps(), armSentinel: () => () => undefined });
} else if (mode === 'failure-count-throws') {
  await runVerifier(async () => undefined, () => {
    throw new Error(`counter broke password=${fake}`);
  });
} else if (mode === 'pending-exit-code-throws') {
  await runVerifier(async () => undefined, () => failures, {
    ...defaultRunDeps(),
    pendingExitCode: () => {
      throw new Error(`exit code unreadable token=${fake}`);
    },
  });
} else {
  const stop = async () => {
    if (mode === 'cleanup-fails' || mode === 'both') throw new Error('cleanup boom');
    if (mode === 'secret') throw new Error(`stop failed password=${fake}`);
  };
  const main = async () => {
    try {
      if (mode === 'failure') {
        failures += 2;
        console.log('  [FAIL] a check failed');
      }
      if (mode === 'throws' || mode === 'both') throw new Error('primary boom');
      if (mode === 'secret') throw new Error(`connect failed postgresql://user:${fake}@127.0.0.1:1/db PGPASSWORD=${fake} {"JWT_SECRET":"${fake}"}`);
      if (mode === 'preset-exitcode') process.exitCode = 3;
      if (mode === 'logs') {
        const line = 'x'.repeat(78);
        for (let i = 0; i < 40000; i += 1) process.stdout.write(`line ${String(i).padStart(6, '0')} ${line}\n`);
        process.stdout.write('LAST-LINE-MARKER\n');
        failures += 1;
      }
      if (mode === 'success') console.log('all good');
    } finally {
      await stopReportingFailure(stop, onCleanupFailure);
    }
  };
  await runVerifier(main, () => failures);
}
