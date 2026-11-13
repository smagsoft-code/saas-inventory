#!/usr/bin/env node
'use strict';
// Read-only timeline of one diagnostics run:  node tools/nest-watch-diagnostics/summarize.cjs <log dir | .jsonl files...> [--run <runId>]
// Prints one line per event and, per compilation, whether a trigger path was observed. It reads the logs and writes nothing.
const fs = require('node:fs');
const path = require('node:path');

function load(inputs) {
  const files = [];
  for (const input of inputs) {
    if (fs.statSync(input).isDirectory()) for (const f of fs.readdirSync(input)) if (f.endsWith('.jsonl')) files.push(path.join(input, f));
    else files.push(input);
  }
  const events = [];
  for (const file of files) for (const line of fs.readFileSync(file, 'utf8').split('\n')) if (line.trim()) events.push(JSON.parse(line));
  return events.sort((a, b) => (a.runId === b.runId ? a.seq - b.seq : a.ts.localeCompare(b.ts)));
}

function summarize(events) {
  const lines = [];
  const builds = new Map();
  for (const e of events) {
    const bits = [e.ts, `#${e.seq}`, e.event];
    if (e.buildId != null) bits.push(`build=${e.buildId}`);
    if (e.path) bits.push(`path=${e.path}`);
    if (e.source) bits.push(`via=${e.source}`);
    if (e.targetPid != null) bits.push(`target=${e.targetPid}${e.targetIsTrackedChild ? '(tracked child)' : ''}`);
    if (e.childPid != null) bits.push(`child=${e.childPid}`);
    if (e.errorCount != null) bits.push(`errors=${e.errorCount}`);
    if (e.triggerPathKnown != null) bits.push(`triggerPathKnown=${e.triggerPathKnown}`);
    if (e.triggerKind) bits.push(`triggerKind=${e.triggerKind}`);
    if (e.diskVerdict) bits.push(`diskVerdict=${e.diskVerdict}`);
    if (e.configFileEvents && e.configFileEvents.length) bits.push(`configFileEvents=${e.configFileEvents.length}`);
    if (e.pathClass && e.pathClass.startsWith('config:')) bits.push(`class=${e.pathClass}`);
    if (e.phase) bits.push(`phase=${e.phase}`, `origin=${e.origin}`, `layer=${e.layer}`);
    lines.push(bits.join('  '));
    if (e.event === 'FILE_CHANGE_DETECTED') builds.set(e.buildId, e);
  }
  lines.push('', 'Compilations started by a file-change status:');
  if (builds.size === 0) lines.push('  none');
  for (const [id, e] of builds) {
    const detail = e.triggerPathKnown ? `${e.distinctPaths} real path(s) (${e.areas.join(', ')}): ${e.paths.join(' | ')}` : `NO concrete path was delivered after initialization — the trigger is unknown (${e.triggerKind || 'no classification'})`;
    lines.push(`  build ${id} at ${e.ts}: ${detail}; disk=${e.diskVerdict ?? 'n/a'} (modified ${e.pathsModifiedOnDisk ?? 0}, unmodified ${e.pathsUnmodifiedOnDisk ?? 0}, unverified ${e.pathsUnverified ?? 0}); config-file events=${(e.configFileEvents || []).length}; real events=${e.realEvents ?? e.eventsSinceLastBuild}, unknown-origin=${e.unknownOriginEvents ?? 0}, initialization=${e.initializationEvents ?? 0}`);
  }
  return lines.join('\n');
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const runIndex = args.indexOf('--run');
  const runId = runIndex >= 0 ? args.splice(runIndex, 2)[1] : null;
  if (args.length === 0) {
    process.stderr.write('usage: summarize.cjs <log dir | .jsonl files...> [--run <runId>]\n');
    process.exit(2);
  }
  const events = load(args).filter((e) => !runId || e.runId === runId);
  process.stdout.write(`${summarize(events)}\n`);
}

module.exports = { load, summarize };
