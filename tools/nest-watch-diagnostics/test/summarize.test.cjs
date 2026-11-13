'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { summarize } = require('../summarize.cjs');
const { makeWorld } = require('./helpers.cjs');

const status = (w, code, text, errors) => w.diag.onWatchStatus({ code, messageText: text }, errors);

test('the summary states, per file-change compilation, whether a trigger path was observed', () => {
  const w = makeWorld();
  status(w, 6031, 'Starting compilation in watch mode...');
  status(w, 6194, 'Found 0 errors. Watching for file changes.', 0);
  status(w, 6032, 'File change detected. Starting incremental compilation...'); // no file event before it
  status(w, 6194, 'Found 0 errors. Watching for file changes.', 0);
  status(w, 6032, 'File change detected. Starting incremental compilation...');
  const out = summarize(w.events());
  assert.match(out, /build 2 at \S+: NO concrete path was delivered after initialization — the trigger is unknown \(none-observed\)/);
  assert.match(out, /COMPILATION_SUCCEEDED/);
});
