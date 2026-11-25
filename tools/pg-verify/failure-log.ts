/**
 * Structured failure log of `verify-real-postgres.ts` (Unit B of the pg-verify hardening).
 *
 * Until now every failed check, failed external step and failed cleanup only incremented a counter, so the final line said "2 check(s) FAILED" and the names were gone as soon as the
 * scrollback was lost. This module keeps, in memory and append-only for the length of one run, WHAT failed (kind, section, label, detail) and formats a summary that can be printed both
 * when the run completes and when it is aborted by an exception.
 *
 * WHAT IS A FAILURE HERE: only the five places that used to do `failures += 1` (a failed `check()`, a step that exited non-zero, a step that timed out, and the two failed stops of the
 * server). A FATAL EXCEPTION IS NOT A RECORD: it is the REASON the run was aborted and is reported as such, never counted. That is also why a timeout is recorded exactly once, by `run()`
 * just before it throws: the exception that then reaches `runVerifier` is only reported, never recorded again.
 *
 * NOT DEDUPLICATED: two failures with the same label are two failures (`verifySeedResult` runs twice with identical labels, in sections 9 and 10).
 *
 * SECRETS: every text goes through `redactSecrets` (best effort, see exit-code.ts), is collapsed to ONE line and truncated. External commands are never captured (their output stays on the
 * inherited stdio); the caller records only a status, a signal name or an error code, never an error message or a command line.
 *
 * ISOLATION: a log is an instance (`new FailureLog()`), not a module-level singleton, so a test can never see the residue of another.
 *
 * The exit code is NOT decided here: `runVerifier` (exit-code.ts) keeps that responsibility.
 */
import { redactSecrets } from './exit-code';

export type FailureKind = 'CHECK' | 'STEP' | 'CLEANUP';

export const LABEL_MAX_LENGTH = 200;
export const DETAIL_MAX_LENGTH = 300;
const SECTION_MAX_LENGTH = 40;

export interface FailureRecord {
  readonly kind: FailureKind;
  readonly section: string;
  readonly label: string;
  readonly detail: string;
}

/** Redacts secrets, collapses every run of whitespace (newlines included) into one space and truncates to `maxLength` characters (the last three being `...` when it was cut). */
export function sanitizeText(text: string, maxLength: number): string {
  const oneLine = redactSecrets(text).replace(/\s+/g, ' ').trim();
  return oneLine.length <= maxLength ? oneLine : `${oneLine.slice(0, Math.max(0, maxLength - 3))}...`;
}

/** The identifier of a section from its title: "14. permissions catalog…" -> "14", "8b. app_tenant…" -> "8b", "Stopping PostgreSQL (…)" -> "Stopping". */
export function sectionIdOf(title: string): string {
  const numbered = /^(\d+[a-z]?)\./.exec(title);
  const id = numbered?.[1];
  if (id !== undefined) return id;
  return /^[^\s(]+/.exec(title.trim())?.[0] ?? '?';
}

/** Append-only record of the failures of ONE run. */
export class FailureLog {
  private readonly records: FailureRecord[] = [];

  /** Records one failure and returns the stored (sanitized, frozen) record. Never deduplicates. */
  recordFailure(kind: FailureKind, section: string, label: string, detail = ''): FailureRecord {
    const record: FailureRecord = Object.freeze({
      kind,
      section: sanitizeText(section, SECTION_MAX_LENGTH),
      label: sanitizeText(label, LABEL_MAX_LENGTH),
      detail: sanitizeText(detail, DETAIL_MAX_LENGTH),
    });
    this.records.push(record);
    return record;
  }

  /** The number of failures: the only counter (there is no parallel one). */
  get count(): number {
    return this.records.length;
  }

  /** A copy, in insertion order: changing it cannot change the log. */
  list(): readonly FailureRecord[] {
    return [...this.records];
  }
}

export type RunOutcome = { readonly status: 'completed' } | { readonly status: 'aborted'; readonly reason: string };

export function formatFailureLine(index: number, record: FailureRecord): string {
  return `  ${String(index)}. [${record.kind} ${record.section}] ${record.label}${record.detail === '' ? '' : ` — ${record.detail}`}`;
}

/**
 * The summary lines. The two phrases the harness has always printed ("All checks PASSED." / "N check(s) FAILED — see [FAIL] lines above.") are kept verbatim for a COMPLETED run, so anything
 * that looks for them keeps working. An ABORTED run never prints "All checks PASSED.", whatever was recorded before the abort.
 */
export function formatSummary(records: readonly FailureRecord[], outcome: RunOutcome): string[] {
  const lines = [`Status: ${outcome.status === 'completed' ? 'COMPLETED' : 'ABORTED by an exception'}`, `Failures recorded: ${String(records.length)}`];
  if (outcome.status === 'completed') {
    lines.push(records.length === 0 ? 'All checks PASSED.' : `${String(records.length)} check(s) FAILED — see [FAIL] lines above.`);
  }
  if (records.length > 0) {
    lines.push('Failed checks:');
    records.forEach((record, index) => lines.push(formatFailureLine(index + 1, record)));
  }
  if (outcome.status === 'aborted') lines.push(`Abort reason: ${sanitizeText(outcome.reason, DETAIL_MAX_LENGTH)}`);
  return lines;
}

export interface SummaryDeps {
  /** Writes the summary (the real one prints a header and the lines to stdout). It may throw: that never replaces the run's own exception. */
  readonly print: (lines: readonly string[]) => void;
  /** A printable, secret-free description of a thrown value (the real one is `describeError` of exit-code.ts, WITHOUT the stack). It may throw: the reason then stays generic. */
  readonly describe: (error: unknown) => string;
}

/**
 * Runs `main` and prints the summary afterwards, whether it completed or threw. A throw is rethrown AS THE SAME VALUE after the summary, so whoever called this (`runVerifier`) sees
 * exactly what it saw before and decides the exit code exactly as before. Nothing the summary does can replace that value: its own failures are swallowed.
 */
export async function runWithSummary(main: () => Promise<void>, log: FailureLog, deps: SummaryDeps): Promise<void> {
  let outcome: RunOutcome = { status: 'completed' };
  try {
    await main();
  } catch (error) {
    let reason = 'unknown error';
    try {
      reason = deps.describe(error);
    } catch {
      // keep the generic reason: describing the error must never replace it
    }
    outcome = { status: 'aborted', reason };
    throw error;
  } finally {
    try {
      deps.print(formatSummary(log.list(), outcome));
    } catch {
      // the summary is a diagnostic: a failure to print it must never replace the original exception (or turn a completed run into a crash)
    }
  }
}
