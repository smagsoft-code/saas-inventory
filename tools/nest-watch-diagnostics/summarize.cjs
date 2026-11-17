#!/usr/bin/env node
'use strict';
// Read-only timeline of the diagnostics runs in a log DIRECTORY:  node tools/nest-watch-diagnostics/summarize.cjs <log dir> [--run <runId>]
// Prints one line per event and, per compilation, whether a trigger path was observed. It reads the logs and writes nothing.
// Inputs: a DIRECTORY (every entry ending in .jsonl is read, the other entries are ignored) or individual .jsonl files. Nothing is thrown for a bad input: a path that does not exist, an entry that cannot be read
// and a damaged line are collected as PROBLEMS (kind, file, code, line numbers; never the text of the line or the message of the error), the records that could be read are still summarised, the problems are listed in the
// section "Input problems", and the exit code is 1 (it is 0 only when nothing went wrong, 2 for a usage error). F-5 (the dangling `else` that ignored direct files and read directories as files) and F-13 (one damaged
// line aborting everything, raw messages, a record that is not an object breaking the sort) are fixed here.
// A run with no warning in the "Runs" section is NOT proven complete: only losses that left a trace (sequence-number gaps, the counters of WATCHER_STOPPED) can be reported.
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');

/** the error code of a failure as a harmless token ("EACCES"), or "ERROR": the message of an error (it carries paths and sometimes text of the file) is never kept. Total: it cannot throw. */
function codeOf(error) {
  try {
    const code = error !== null && typeof error === 'object' ? error.code : undefined;
    return typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,30}$/.test(code) ? code : 'ERROR';
  } catch {
    return 'ERROR';
  }
}
const MAX_PROBLEM_LINES = 5;
/** the order of the records: the same run by seq, different runs by ts. A value that cannot be compared (no ts, no seq, not a string / number) never throws: it compares as equal. */
function byRunThenTime(a, b) {
  if (a.runId === b.runId) return Number.isFinite(a.seq) && Number.isFinite(b.seq) ? a.seq - b.seq : 0;
  return typeof a.ts === 'string' && typeof b.ts === 'string' ? a.ts.localeCompare(b.ts) : 0;
}
/**
 * Reads log records from directories (entries ending in .jsonl) and from .jsonl files. Returns the records, sorted; the array has a non-enumerable `problems` property listing everything that could not be read, one
 * entry per kind and file, each with `kind` and `file` and, as it applies, `code` (an error code), `count` and `lines` (the first line numbers, 1-based):
 *   input-missing (the path does not exist), input-error (it could not be examined), directory-error (it could not be listed), file-error (it could not be opened or read: permission, I/O, it is a directory ...),
 *   not-a-log-file (a direct file that is not .jsonl), not-a-file-or-directory, invalid-json (a line that is not JSON), not-a-record (valid JSON that is not an object).
 * A problem with one input or one line never stops the others, and a damaged line is never counted as a record.
 */
function load(inputs) {
  const problems = [];
  const events = [];
  const files = [];
  for (const input of inputs) {
    let stat;
    try {
      stat = fs.statSync(input);
    } catch (error) {
      const code = codeOf(error);
      problems.push({ kind: code === 'ENOENT' || code === 'ENOTDIR' ? 'input-missing' : 'input-error', file: input, code });
      continue;
    }
    if (stat.isDirectory()) {
      let names;
      try {
        names = fs.readdirSync(input);
      } catch (error) {
        problems.push({ kind: 'directory-error', file: input, code: codeOf(error) });
        continue;
      }
      for (const name of names) if (name.endsWith('.jsonl')) files.push(path.join(input, name));
    } else if (stat.isFile()) {
      if (input.endsWith('.jsonl')) files.push(input);
      else problems.push({ kind: 'not-a-log-file', file: input });
    } else {
      problems.push({ kind: 'not-a-file-or-directory', file: input });
    }
  }
  for (const file of files) {
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (error) {
      problems.push({ kind: 'file-error', file, code: codeOf(error) });
      continue;
    }
    const damaged = { 'invalid-json': { kind: 'invalid-json', file, count: 0, lines: [] }, 'not-a-record': { kind: 'not-a-record', file, count: 0, lines: [] } };
    const note = (kind, number) => {
      const entry = damaged[kind];
      entry.count += 1;
      if (entry.lines.length < MAX_PROBLEM_LINES) entry.lines.push(number);
    };
    const all = text.split('\n');
    for (let i = 0; i < all.length; i += 1) {
      if (!all[i].trim()) continue;
      let record;
      try {
        record = JSON.parse(all[i]);
      } catch {
        note('invalid-json', i + 1);
        continue;
      }
      if (isRecord(record)) events.push(record);
      else note('not-a-record', i + 1);
    }
    for (const entry of Object.values(damaged)) if (entry.count > 0) problems.push(entry);
  }
  events.sort(byRunThenTime);
  Object.defineProperty(events, 'problems', { value: problems, enumerable: false });
  return events;
}

/**
 * THE ONE place where a value read from a log reaches the terminal. A log is data written by a process and may have been damaged or crafted, and some of its fields come from file names; printing it raw would let
 * a name carrying a line break, an ANSI/escape sequence or a bidirectional control forge a line such as "stop: ..." or hide a warning. Every value is therefore (1) reduced to text without ever calling a method of
 * the value (an object or array becomes the word in brackets), (2) cut to `max` characters (the cut is marked with how many UTF-16 units were left out), and (3) every character that is not shown as itself is
 * replaced by a visible escape made of the brackets U+27E6 / U+27E7 and the code point: ⟦x0a⟧, ⟦u202e⟧, ⟦u{e0041}⟧.
 * WHICH characters: every code point of the Unicode general categories C (control, format, surrogate, private use, unassigned) and Z (separators: line, paragraph, and every space except the ASCII one), every
 * Default_Ignorable_Code_Point and Variation_Selector (soft hyphen, combining grapheme joiner, Hangul fillers, zero-width and bidirectional marks, variation selectors, the tag characters), U+FFFC and the range
 * U+E0000-E007F, plus the two brackets themselves. THE ESCAPE IS UNAMBIGUOUS: because the brackets are escaped too, an escape that appears in the output was always made here, and a backslash sequence such as
 * \x0a that was already in the log is shown as the text it is (backslashes, including those of Windows paths, are never touched). Legitimate text that happens to contain such characters is changed too (for
 * example the zero-width joiner inside an emoji sequence or the variation selector after a check mark); that is the price of a rule that does not depend on guessing intent.
 * This is a bounded defence of the DISPLAY of values taken from a log, made of the categories listed above: it is not a claim that every character that can look odd or be invisible in every terminal and font is
 * covered, and it does not make a log that someone crafted trustworthy.
 */
const MAX_VALUE = 200;
const ESC_OPEN = '⟦';
const ESC_CLOSE = '⟧';
const HIDDEN = /[\p{C}\p{Zl}\p{Zp}\p{Zs}\p{Default_Ignorable_Code_Point}\p{Variation_Selector}]/u;
function isHidden(ch) {
  if (ch === ESC_OPEN || ch === ESC_CLOSE) return true;
  const code = ch.codePointAt(0);
  if (code === 0x20) return false;
  return HIDDEN.test(ch) || code === 0xfffc || (code >= 0xe0000 && code <= 0xe007f);
}
function escapeOf(ch) {
  const code = ch.codePointAt(0);
  const hex = code.toString(16);
  return `${ESC_OPEN}${code <= 0xff ? `x${hex.padStart(2, '0')}` : code <= 0xffff ? `u${hex.padStart(4, '0')}` : `u{${hex}}`}${ESC_CLOSE}`;
}
function safe(value, max = MAX_VALUE) {
  let text;
  if (typeof value === 'string') text = value;
  else if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') text = String(value);
  else if (value === null || value === undefined) text = '(missing)';
  else text = Array.isArray(value) ? '[array]' : `[${typeof value}]`;
  let units = Math.min(text.length, max * 4);
  // a cut must not split a surrogate pair
  if (units < text.length && units > 0 && (text.charCodeAt(units - 1) & 0xfc00) === 0xd800 && (text.charCodeAt(units) & 0xfc00) === 0xdc00) units -= 1;
  let out = '';
  let shown = 0;
  let consumed = 0;
  for (const ch of text.slice(0, units)) {
    if (shown >= max) break;
    out += isHidden(ch) ? escapeOf(ch) : ch;
    shown += 1;
    consumed += ch.length;
  }
  const left = text.length - consumed;
  return left > 0 ? `${out}…[+${left}]` : out;
}
const safeList = (value, separator) => (Array.isArray(value) ? `${value.slice(0, 50).map((v) => safe(v)).join(separator)}${value.length > 50 ? `${separator}…[+${value.length - 50} more]` : ''}` : safe(value));
const isRecord = (e) => e !== null && typeof e === 'object' && !Array.isArray(e);

// ---- what is accepted as a time, a duration, a counter and a flag; everything else is reported, never converted ----
/** a log written by this tool cannot hold a time before 2000 or from 2100 on, so such a "time" is a damaged or invented value */
const MIN_TIME = Date.UTC(2000, 0, 1);
const MAX_TIME = Date.UTC(2100, 0, 1);
/** a watcher that has run for more than ten years is not an uptime: it is a damaged or invented value */
const MAX_UPTIME_MS = 10 * 365.25 * 24 * 3600 * 1000;
const ISO_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|([+-])(\d{2}):(\d{2}))$/;
const daysIn = (year, month) => [31, year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
/**
 * The instant, in milliseconds, of a timestamp as the logger writes it (ISO 8601 with a zone), or null. The calendar is checked field by field, because Date.parse may normalise or accept an impossible date
 * (30 February, hour 24, second 60 are refused here: the logger writes none of them), and the result must lie inside [MIN_TIME, MAX_TIME).
 */
function timeOf(value) {
  if (typeof value !== 'string') return null;
  const m = ISO_TIME.exec(value);
  if (!m) return null;
  const [year, month, day, hour, minute, second] = m.slice(1, 7).map(Number);
  if (month < 1 || month > 12 || day < 1 || day > daysIn(year, month) || hour > 23 || minute > 59 || second > 59) return null;
  if (m[7] !== undefined && (Number(m[8]) > 23 || Number(m[9]) > 59)) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && ms >= MIN_TIME && ms < MAX_TIME ? ms : null;
}
/** absent (the field is not there), valid (with its value) or invalid (there, but not usable): the three are told apart */
const timeState = (value) => (value === undefined ? { state: 'absent' } : timeOf(value) === null ? { state: 'invalid' } : { state: 'valid', ms: timeOf(value) });
const finiteNumber = (v) => typeof v === 'number' && Number.isFinite(v);
/** a duration the logger could have written: a primitive, finite number in [0, MAX_UPTIME_MS] (never a string, an object, an array, a boolean, NaN or an infinity, and no coercion is ever applied) */
const uptimeOf = (v) => (finiteNumber(v) && v >= 0 && v <= MAX_UPTIME_MS ? v : null);
/** a boolean marker as the logger writes it: only the boolean true means yes and only false (or no field at all) means no; "false", 1, null, [] ... are `invalid` and are never read as true */
const flagState = (v) => (v === true ? 'yes' : v === false || v === undefined ? 'no' : 'invalid');
const seqList = (records) => records.slice(0, 5).map((r) => `#${safe(r.seq, 20)}`).join(', ') + (records.length > 5 ? ', …' : '');

// IDENTITY of a run (the key of the map) and its TITLE (what is printed) are separate things. The identity keeps the TYPE and the whole value: the number 5, the string "5", an absent runId, a null runId and each
// kind of invalid runId (an object, an array, a boolean) are all different runs, and two strings are the same run only if they are equal. The title of a run that is not a plain string uses the escape brackets,
// which `safe` never lets a string produce, so no string runId can imitate it. A string longer than 80 UTF-16 units is shown cut (`…[+N]`, by `safe`) followed by the first 12 hex digits of the SHA-256 of the
// WHOLE value, so two long strings that share their first 80 characters get different titles (a 48-bit prefix: a collision is not impossible, only improbable, and the identity never depends on the title).
/** the identity of a value that identifies a run or a build: its TYPE and its WHOLE value (never a string conversion) */
const runKey = (id) => (typeof id === 'string' ? `string:${id}` : finiteNumber(id) ? `number:${id}` : id === undefined ? 'absent' : id === null ? 'null' : `invalid:${Array.isArray(id) ? 'array' : typeof id}`);
const bracket = (text) => `${ESC_OPEN}${text}${ESC_CLOSE}`;
const runLabel = (id) => {
  if (typeof id === 'string') {
    if (id === '') return bracket('empty runId');
    return id.length > 80 ? `${safe(id, 80)}${bracket(`sha256:${crypto.createHash('sha256').update(id, 'utf8').digest('hex').slice(0, 12)}`)}` : safe(id, 80);
  }
  if (finiteNumber(id)) return bracket(`number ${id}`);
  if (id === undefined) return bracket('no runId');
  if (id === null) return bracket('null runId');
  return bracket(`invalid runId: ${Array.isArray(id) ? 'array' : typeof id}`);
};

/** a value that can identify a run or a build: a string or a finite number (an absent, null, object, array or boolean value cannot) */
const identifies = (value) => typeof value === 'string' || finiteNumber(value);
/**
 * The identity of a build in the "Compilations" section: the identity of its RUN (type and whole value, `runKey`) together with its `buildId` (same rule), because a buildId only means something inside one
 * process and can repeat between runs. Two records of the same build of the same run are one build (the later replaces the earlier, as before). A record that does not name its run with a string or a number, or that
 * has no usable buildId, cannot be attributed to anything: it is never merged with any other record (its identity is its position in the input) and its line says so.
 */
function buildIdentity(e, position) {
  return identifies(e.runId) && identifies(e.buildId) ? JSON.stringify(['build', runKey(e.runId), runKey(e.buildId)]) : JSON.stringify(['unattributed', position]);
}

/**
 * When each run started and stopped, and what the log itself says about what is missing from it. `ts` of a WATCHER_STARTED is the instant it was WRITTEN: if the start was refused when the watcher launched it
 * is re-emitted later (`reemitted: true`) and the instant of the first attempt is `originalTs`. A run is never given the `ts` of a re-emitted start as its start time, an `originalTs` that is absent, malformed
 * or inconsistent with the run is never shown as a certain start, and a start that cannot be trusted is labelled `start (uncertain)`. Nothing is invented: statistics are printed only when WATCHER_STOPPED carries
 * them as valid numbers or strings, a duration is used only if it is valid, an estimate only if it is consistent with the timestamps of the run, gaps are reported only from the sequence numbers present, duplicated
 * WATCHER_STARTED / WATCHER_STOPPED records are warned about (never dropped silently), a field that is absent, one that is invalid and one that is valid are told apart, and the absence of a warning is not a claim
 * that the timeline is complete. Memory and time are linear in the number of records, and no array is ever spread into function arguments.
 */
function describeRuns(events, ignored = 0) {
  // (identity helpers `runKey` / `runLabel` are shared with the builds section, see `buildIdentity`)
  const runs = new Map();
  for (const e of events) {
    const key = runKey(e.runId);
    let run = runs.get(key);
    if (!run) {
      run = { label: runLabel(e.runId), starts: [], stops: [], seqs: [], earliest: null };
      runs.set(key, run);
    }
    if (Number.isInteger(e.seq)) run.seqs.push(e.seq);
    const at = timeOf(e.ts);
    if (at !== null && (run.earliest === null || at < run.earliest)) run.earliest = at;
    if (e.event === 'WATCHER_STARTED') run.starts.push(e);
    if (e.event === 'WATCHER_STOPPED') run.stops.push(e);
  }
  const lines = [];
  if (ignored > 0) lines.push(`  warning: ${ignored} entr${ignored === 1 ? 'y' : 'ies'} of the input ${ignored === 1 ? 'is' : 'are'} not a log record and ${ignored === 1 ? 'was' : 'were'} ignored`);
  for (const run of runs.values()) {
    const seqs = [...new Set(run.seqs)].sort((a, b) => a - b);
    const firstSeq = seqs.length > 0 ? seqs[0] : null;
    const started = run.starts[0] ?? null;
    const stopped = run.stops.length > 0 ? run.stops[run.stops.length - 1] : null;
    const uptime = stopped ? uptimeOf(stopped.uptimeMs) : null;
    const stopTime = stopped ? timeState(stopped.ts) : { state: 'absent' };
    const earliest = run.earliest;
    const earliestText = earliest === null ? null : new Date(earliest).toISOString();
    lines.push(`  run ${run.label}:`);
    if (!started) {
      lines.push('    start: UNKNOWN — there is no WATCHER_STARTED in the log for this run (it was never written, or the log was cut)');
      if (stopped && uptime !== null && stopTime.state === 'valid') {
        const estimate = stopTime.ms - uptime;
        if (estimate >= MIN_TIME && (earliest === null || estimate <= earliest + 1000)) lines.push(`    start estimate: about ${new Date(estimate).toISOString()} (WATCHER_STOPPED.ts minus uptimeMs: the moment the process started, a little before the preload was activated; an estimate, not a record)`);
        else lines.push('    warning: uptimeMs is inconsistent with the timestamps of this run (the estimate would be before the year 2000 or after the first record): no start estimate is given');
      } else if (stopped && uptime !== null) lines.push(`    warning: no start estimate: the ts of WATCHER_STOPPED is ${stopTime.state === 'absent' ? 'absent' : 'not a valid time'}`);
    } else {
      const mark = flagState(started.reemitted);
      const truncated = flagState(started.truncated);
      const reasons = [];
      if (mark === 'invalid') reasons.push(`the field reemitted has an unexpected value (${safe(started.reemitted, 40)}) and is NOT read as a re-emission`);
      if (truncated === 'yes') reasons.push('the record is truncated (its fields were dropped, so a re-emission would have lost its marker)');
      else if (truncated === 'invalid') reasons.push(`the field truncated has an unexpected value (${safe(started.truncated, 40)})`);
      if (run.starts.length > 1) reasons.push(`this run has ${run.starts.length} WATCHER_STARTED records, so the first one is used but it cannot be trusted`);
      const written = timeState(started.ts);
      if (written.state !== 'valid') reasons.push(`its ts is ${written.state === 'absent' ? 'absent' : 'not a valid time'}`);
      if (mark === 'yes') {
        const original = timeState(started.originalTs);
        if (original.state !== 'valid') {
          lines.push(`    start: UNKNOWN — a re-emitted WATCHER_STARTED whose originalTs is ${original.state === 'absent' ? 'absent' : `not a valid time (${safe(started.originalTs, 60)})`}; the record was written at ${safe(started.ts, 60)}, which is NOT the start${reasons.length > 0 ? ` (also: ${reasons.join('; ')})` : ''}`);
        } else {
          if (written.state === 'valid' && original.ms > written.ms) reasons.push(`originalTs is LATER than the ts of the record (${safe(started.ts, 60)}): clock skew or a damaged record, so no delay is given`);
          if (earliest !== null && original.ms > earliest + 1000) reasons.push(`originalTs is later than the earliest record of this run (${earliestText}): a first attempt cannot come after records written by the same process`);
          // the first attempt cannot be after the stop, nor before the process existed (stop time minus uptime): both need a valid stop time and, for the second, a valid uptime. No corrected date is ever computed.
          if (stopTime.state === 'valid' && original.ms > stopTime.ms + 1000) reasons.push(`originalTs is later than the ts of WATCHER_STOPPED (${safe(stopped.ts, 60)}): the first attempt cannot come after the stop`);
          if (stopTime.state === 'valid' && uptime !== null && original.ms < stopTime.ms - uptime - 1000) reasons.push('originalTs is earlier than the moment the process started (WATCHER_STOPPED.ts minus uptimeMs): the first attempt cannot come before the process existed, so no delay is given');
          const when = reasons.length === 0 && written.state === 'valid' && written.ms >= original.ms ? `, ${written.ms - original.ms} ms later` : '';
          lines.push(reasons.length === 0
            ? `    start: ${safe(started.originalTs, 60)} — instant of the first attempt (WATCHER_STARTED was RE-EMITTED; ts ${safe(started.ts, 60)} is when it was written${when})`
            : `    start (uncertain): ${safe(started.originalTs, 60)} — instant of the first attempt claimed by a RE-EMITTED WATCHER_STARTED (ts ${safe(started.ts, 60)} is when it was written), but ${reasons.join('; ')}`);
        }
        lines.push('    note: records refused between the first attempt and the re-emission are not in this log; records written in that interval, if any, are');
      } else {
        if (!Number.isInteger(started.seq)) reasons.push('it has no sequence number');
        else if (firstSeq !== null && started.seq > firstSeq) reasons.push(`it was written AFTER other records (the first is #${firstSeq})`);
        else if (started.seq > 1) reasons.push(`its sequence number is #${started.seq}, not #1: earlier records were refused or the log is cut, and it may be a re-emission whose marker was lost`);
        if (written.state === 'valid' && earliest !== null && written.ms > earliest + 1000) reasons.push(`its ts is later than the earliest record of this run (${earliestText})`);
        lines.push(reasons.length === 0 ? `    start: ${safe(started.ts, 60)}` : `    start (uncertain): ${safe(started.ts, 60)} — the ts of this record is when it was WRITTEN, not necessarily when the watcher started: ${reasons.join('; ')}`);
      }
    }
    if (run.starts.length > 1) lines.push(`    warning: sequence anomaly: ${run.starts.length} WATCHER_STARTED records in this run (${seqList(run.starts)}); the data do not say which one is the real start; all of them are listed above and only the first is used`);
    if (run.stops.length > 1) lines.push(`    warning: sequence anomaly: ${run.stops.length} WATCHER_STOPPED records in this run (${seqList(run.stops)}); the data do not say which one is the real stop; all of them are listed above and the LAST one is used for the stop line`);
    if (firstSeq !== null && firstSeq > 1) lines.push(`    warning: the first record of this run in the log is #${firstSeq}: records #1 to #${firstSeq - 1} are not in the log (refused, or the log is cut)`);
    const gaps = [];
    for (let i = 1; i < seqs.length; i += 1) if (seqs[i] - seqs[i - 1] > 1) gaps.push([seqs[i - 1], seqs[i]]);
    if (gaps.length > 0) {
      const missing = gaps.reduce((sum, [a, b]) => sum + (b - a - 1), 0);
      const shown = gaps.slice(0, 5).map(([a, b]) => `after #${a} comes #${b}`).join('; ');
      lines.push(`    warning: ${missing} sequence number(s) are missing in ${gaps.length} place(s) (${shown}${gaps.length > 5 ? '; …' : ''}): those records were refused or dropped, or this log is incomplete`);
    }
    if (!stopped) {
      lines.push('    stop: no WATCHER_STOPPED (a hard kill; a destination that could not be written; the logger switched itself off, for example at its file limit or after repeated write errors; WATCHER_STOPPED itself was refused; the exit handler failed, see the stderr of the watcher; or the log was cut)');
      lines.push('    warning: without WATCHER_STOPPED the counters of lost records are unknown, so the timeline may be incomplete');
      continue;
    }
    const uptimeText = uptime !== null ? `, uptimeMs=${uptime} (measured since the process started, not since the preload was activated)` : '';
    lines.push(`    stop: ${stopTime.state === 'absent' ? '(ts absent)' : safe(stopped.ts, 60)}${uptimeText}`);
    if (stopTime.state === 'absent') lines.push('    warning: WATCHER_STOPPED has no ts: when it was written is unknown');
    else if (stopTime.state === 'invalid') lines.push(`    warning: the ts of WATCHER_STOPPED is not a valid time (${safe(stopped.ts, 60)}): when it was written is unknown`);
    if (stopped.uptimeMs === undefined) lines.push('    note: WATCHER_STOPPED has no uptimeMs');
    else if (uptime === null) lines.push(`    warning: uptimeMs of WATCHER_STOPPED is not valid (${safe(stopped.uptimeMs, 40)}): it must be a finite number from 0 to ten years; it is not used`);
    const stats = stopped.logStats && typeof stopped.logStats === 'object' && !Array.isArray(stopped.logStats) ? stopped.logStats : null;
    if (!stats) {
      lines.push(stopped.logStats === undefined ? '    stop statistics: not present in this WATCHER_STOPPED' : stopped.logStats === null ? '    stop statistics: logStats is present but null, so it carries no statistics and is not used' : `    stop statistics: logStats is not an object (${safe(stopped.logStats, 40)}) and is not used`);
      continue;
    }
    const shownStats = [];
    const invalidStats = [];
    for (const key of ['dropped', 'transientRefusals']) {
      if (stats[key] === undefined) continue;
      if (finiteNumber(stats[key])) shownStats.push(`${key}=${stats[key]}`);
      else invalidStats.push(`${key} (${safe(stats[key], 40)})`);
    }
    for (const key of ['disabled', 'destinationInvalidated']) {
      if (stats[key] === undefined || stats[key] === null) continue;
      if (typeof stats[key] === 'string') shownStats.push(`${key}=${safe(stats[key], 120)}`);
      else invalidStats.push(`${key} (${safe(stats[key], 40)})`);
    }
    lines.push(shownStats.length > 0 ? `    stop statistics: ${shownStats.join(' ')}` : '    stop statistics: none of dropped / transientRefusals / disabled / destinationInvalidated is present and valid');
    if (invalidStats.length > 0) lines.push(`    warning: logStats fields that are present but not valid and were NOT used: ${invalidStats.join(', ')}`);
    const dropped = finiteNumber(stats.dropped) && stats.dropped > 0 ? stats.dropped : 0;
    const refusals = finiteNumber(stats.transientRefusals) && stats.transientRefusals > 0 ? stats.transientRefusals : 0;
    const lost = [dropped > 0 ? `${dropped} record(s) dropped` : null, refusals > 0 ? `${refusals} transient refusal(s)` : null, typeof stats.disabled === 'string' && stats.disabled ? `the logger was disabled (${safe(stats.disabled, 120)})` : null, typeof stats.destinationInvalidated === 'string' && stats.destinationInvalidated ? 'the destination was invalidated' : null].filter(Boolean);
    if (lost.length > 0) lines.push(`    warning: the timeline is INCOMPLETE: ${lost.join('; ')} (the counters say how many, not which events)`);
  }
  lines.push('  A run with no warning is not proven complete: only losses that left a trace (sequence-number gaps, the counters of WATCHER_STOPPED) are reported.');
  return lines;
}

function summarize(input, problems = []) {
  const events = input.filter(isRecord);
  const lines = [];
  const builds = new Map();
  let position = 0;
  for (const e of events) {
    const bits = [safe(e.ts, 60), `#${safe(e.seq, 20)}`, safe(e.event, 80)];
    const mark = flagState(e.reemitted);
    if (e.event === 'WATCHER_STARTED' && mark === 'yes') bits.push('RE-EMITTED', `originalTs=${e.originalTs === undefined ? 'unknown' : safe(e.originalTs, 60)}`, '(ts is when it was written, not when the watcher started)');
    else if (e.event === 'WATCHER_STARTED' && mark === 'invalid') bits.push(`(reemitted has an unexpected value ${safe(e.reemitted, 40)}: not read as a re-emission)`);
    if (e.event === 'WATCHER_STOPPED' && uptimeOf(e.uptimeMs) !== null) bits.push(`uptimeMs=${uptimeOf(e.uptimeMs)}`);
    if (e.buildId != null) bits.push(`build=${safe(e.buildId, 40)}`);
    if (e.path !== undefined && e.path !== null && e.path !== '') bits.push(`path=${safe(e.path)}`);
    if (e.source) bits.push(`via=${safe(e.source, 80)}`);
    const tracked = flagState(e.targetIsTrackedChild);
    if (e.targetPid != null) bits.push(`target=${safe(e.targetPid, 20)}${tracked === 'yes' ? '(tracked child)' : tracked === 'invalid' ? `(targetIsTrackedChild has an unexpected value ${safe(e.targetIsTrackedChild, 40)}: not read as true)` : ''}`);
    if (e.childPid != null) bits.push(`child=${safe(e.childPid, 20)}`);
    if (e.errorCount != null) bits.push(`errors=${safe(e.errorCount, 20)}`);
    if (e.triggerPathKnown != null) bits.push(`triggerPathKnown=${safe(e.triggerPathKnown, 20)}`);
    if (e.triggerKind) bits.push(`triggerKind=${safe(e.triggerKind, 80)}`);
    if (e.diskVerdict) bits.push(`diskVerdict=${safe(e.diskVerdict, 80)}`);
    if (Array.isArray(e.configFileEvents) && e.configFileEvents.length) bits.push(`configFileEvents=${e.configFileEvents.length}`);
    if (typeof e.pathClass === 'string' && e.pathClass.startsWith('config:')) bits.push(`class=${safe(e.pathClass, 80)}`);
    if (e.phase) bits.push(`phase=${safe(e.phase, 40)}`, `origin=${safe(e.origin, 40)}`, `layer=${safe(e.layer, 40)}`);
    lines.push(bits.join('  '));
    if (e.event === 'FILE_CHANGE_DETECTED') builds.set(buildIdentity(e, position), e);
    position += 1;
  }
  lines.push('', 'Runs (start and stop; the start of a re-emitted WATCHER_STARTED is its originalTs):', ...describeRuns(events, input.length - events.length));
  lines.push('', 'Compilations started by a file-change status:');
  if (builds.size === 0) lines.push('  none');
  for (const e of builds.values()) {
    const id = e.buildId;
    const known = flagState(e.triggerPathKnown);
    // fail closed: only the boolean true says that a concrete path was delivered; a value that cannot be read as a flag is reported as undeterminable and is NEVER read as true (nor silently as false)
    const detail = known === 'invalid' ? `the trigger cannot be determined: triggerPathKnown has an unexpected value (${safe(e.triggerPathKnown, 40)}) and is not read as true` : known === 'yes' ? `${safe(e.distinctPaths, 20)} real path(s) (${safeList(e.areas, ', ')}): ${safeList(e.paths, ' | ')}` : `NO concrete path was delivered after initialization — the trigger is unknown (${e.triggerKind ? safe(e.triggerKind, 80) : 'no classification'})`;
    lines.push(`  build ${safe(id, 40)} at ${safe(e.ts, 60)}: ${detail}; disk=${e.diskVerdict === undefined || e.diskVerdict === null ? 'n/a' : safe(e.diskVerdict, 80)} (modified ${safe(e.pathsModifiedOnDisk ?? 0, 20)}, unmodified ${safe(e.pathsUnmodifiedOnDisk ?? 0, 20)}, unverified ${safe(e.pathsUnverified ?? 0, 20)}); config-file events=${(Array.isArray(e.configFileEvents) ? e.configFileEvents : []).length}; real events=${safe(e.realEvents ?? e.eventsSinceLastBuild, 20)}, unknown-origin=${safe(e.unknownOriginEvents ?? 0, 20)}, initialization=${safe(e.initializationEvents ?? 0, 20)}; run ${runLabel(e.runId)}${identifies(e.runId) && identifies(e.buildId) ? '' : ' (this record cannot be attributed to a run and a build: it is shown on its own, never merged with another)'}`);
  }
  if (Array.isArray(problems) && problems.length > 0) lines.push('', ...describeProblems(problems));
  return lines.join('\n');
}

/** the section "Input problems": kind, file (escaped), error code, and the first line numbers; never the text of a line or the message of an error */
function describeProblems(problems) {
  const out = ['Input problems (the summary above uses only the records that could be read):'];
  for (const p of problems.slice(0, 50)) {
    const code = typeof p.code === 'string' ? ` (${safe(p.code, 40)})` : '';
    const lines = Array.isArray(p.lines) ? `: ${p.count} line${p.count === 1 ? '' : 's'}, line ${p.lines.map((n) => safe(n, 20)).join(', ')}${p.count > p.lines.length ? ', …' : ''}` : '';
    out.push(`  ${safe(p.kind, 40)}${code}: ${safe(p.file, 200)}${lines}`);
  }
  if (problems.length > 50) out.push(`  …[+${problems.length - 50} more]`);
  return out;
}

/** the command line without the process: returns what would be printed and the exit code (0 nothing went wrong, 1 there were problems, 2 usage) */
function run(argv) {
  const args = [...argv];
  const runIndex = args.indexOf('--run');
  const runId = runIndex >= 0 ? args.splice(runIndex, 2)[1] : null;
  if (args.length === 0) return { stdout: '', stderr: 'usage: summarize.cjs <log dir | .jsonl file>... [--run <runId>]\n', code: 2 };
  try {
    const events = load(args);
    const selected = events.filter((e) => !runId || e.runId === runId);
    return { stdout: `${summarize(selected, events.problems)}\n`, stderr: '', code: events.problems.length > 0 ? 1 : 0 };
  } catch (error) {
    return { stdout: '', stderr: `summarize: unexpected error (${codeOf(error)})\n`, code: 1 };
  }
}

if (require.main === module) {
  const result = run(process.argv.slice(2));
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  process.exitCode = result.code;
}

module.exports = { load, summarize, run, safe };
