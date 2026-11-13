'use strict';
// Runs the REAL TypeScript watch machinery (the one Nest drives) on a throw-away project in the operating-system temp directory.
// No Nest, no API, no PostgreSQL, and nothing inside the repository is read or written. TypeScript is the copy installed for apps/api.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeTmp, makeWorld, waitFor } = require('./helpers.cjs');

const API_DIR = path.resolve(__dirname, '..', '..', '..', 'apps', 'api');
const realTs = require(require.resolve('typescript', { paths: [API_DIR] }));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('the real TypeScript watcher: status codes, watcher paths, a positive control, and NO recursive recompilation caused by the log', { timeout: 120_000 }, async (t) => {
  const tmp = makeTmp('nwd-real-');
  const repo = path.join(tmp, 'repo');
  const apiDir = path.join(repo, 'apps', 'api');
  const srcDir = path.join(apiDir, 'src');
  const logDir = path.join(repo, 'scratchpad', 'diagnostics', 'nest-watch'); // same relative place as the real default
  fs.mkdirSync(srcDir, { recursive: true });
  fs.writeFileSync(path.join(apiDir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { noEmit: true, target: 'es2020', module: 'commonjs', moduleResolution: 'node', types: [], skipLibCheck: true }, include: ['src'] }));
  // a bare import that cannot be resolved (one TypeScript error) makes TypeScript watch the ancestor directories of the project for it (as it does for the real API)
  const file = path.join(srcDir, 'a.ts');
  fs.writeFileSync(file, "import { z } from 'zzz-package-that-does-not-exist';\nexport const a = z;\n");

  const world = makeWorld({ tmp, repoRoot: repo, logDir, now: () => Date.now(), logger: { maxBytes: 4096, maxFiles: 500 } });
  const restoreFs = world.diag.installFsWatch(fs);
  const tsx = world.diag.wrapTypescript(realTs);
  const statuses = [];
  const host = tsx.createWatchCompilerHost(path.join(apiDir, 'tsconfig.json'), {}, tsx.sys, tsx.createEmitAndSemanticDiagnosticsBuilderProgram, () => {}, (diagnostic) => statuses.push(diagnostic.code));
  const watchProgram = tsx.createWatchProgram(host);
  const count = (name) => world.events().filter((e) => e.event === name).length;
  try {
    await t.test('real status codes are mapped: the initial compilation is started and finished with its error count', () => {
      const ev = world.events();
      assert.ok(statuses.includes(6031), `statuses: ${statuses}`);
      assert.equal(ev.find((e) => e.event === 'COMPILATION_STARTED').kind, 'initial');
      const done = ev.find((e) => e.event === 'COMPILATION_FAILED' || e.event === 'COMPILATION_SUCCEEDED');
      assert.ok(done, 'a result event exists');
      assert.equal(done.errorCount, 1);
      assert.equal(done.buildId, 1);
    });

    await sleep(1500); // let the watchers settle
    const buildsBefore = count('COMPILATION_STARTED');

    await t.test('11. the log writing many files (with rotation) in scratchpad/diagnostics does NOT cause a recompilation', async () => {
      const noise = 'x'.repeat(200);
      for (let i = 0; i < 200; i += 1) {
        world.logger.log('TEST_NOISE', { i, noise });
        if (i % 20 === 0) await sleep(30);
      }
      await sleep(2500);
      assert.ok(world.logger.stats().fileIndex > 5, 'the noise really rotated across several files');
      assert.equal(count('COMPILATION_STARTED'), buildsBefore, 'no compilation started while only the log directory changed');
      assert.equal(count('FILE_CHANGE_DETECTED'), 0);
      t.diagnostic(`self events suppressed (log directory / ancestors seen by watchers): ${world.diag.state.selfEventsSuppressed}`);
      t.diagnostic(`log files written: ${world.logger.stats().fileIndex}`);
    });

    await t.test('positive control: touching a watched source file IS detected, with its path, and starts a second compilation', async () => {
      fs.writeFileSync(file, "import { z } from 'zzz-package-that-does-not-exist';\nexport const a = z + 1;\n");
      const detected = await waitFor(() => world.events().find((e) => e.event === 'FILE_CHANGE_DETECTED'), 20_000, 'FILE_CHANGE_DETECTED');
      assert.equal(detected.buildId, 2);
      assert.equal(detected.triggerPathKnown, true);
      assert.equal(detected.triggerKind, 'path-observed');
      assert.ok(detected.paths.some((p) => p.toLowerCase() === file.toLowerCase()), `paths: ${JSON.stringify(detected.paths)}`);
      assert.ok(detected.areas.includes('apps/api/src'));
      const details = world.events().filter((e) => e.event === 'FILE_CHANGE_DETAILS' && e.path && e.path.toLowerCase() === file.toLowerCase());
      assert.ok(details.length > 0);
      assert.ok(details.some((e) => e.source === 'typescript.sys.watchFile' || e.source === 'typescript.sys.watchDirectory' || e.source === 'fs.watch'));
      await waitFor(() => world.events().some((e) => e.event === 'COMPILATION_FAILED' && e.buildId === 2), 20_000, 'second compilation result');
      t.diagnostic(`sources that reported the change: ${[...new Set(details.map((e) => e.source))].join(', ')}`);
    });

    await t.test('informational: unrelated files created next to the project (repo root, scratchpad) — recorded, not asserted', async () => {
      const before = count('COMPILATION_STARTED');
      fs.writeFileSync(path.join(repo, 'unrelated.txt'), 'x');
      fs.writeFileSync(path.join(repo, 'scratchpad', 'unrelated.txt'), 'x');
      await sleep(2500);
      t.diagnostic(`compilations started by unrelated files: ${count('COMPILATION_STARTED') - before}`);
    });
  } finally {
    watchProgram.close();
    restoreFs();
  }
  // nothing was written outside the temporary directory by the instrumentation: its only output is the log directory
  assert.ok(fs.existsSync(logDir));
});
