// Post-processing of the RLS mutation harness (B6-C4): reads the raw per-instance outputs and classifies. It decides nothing about closing any item.
import fs from 'node:fs';
import path from 'node:path';

// unreadable or truncated JSON (e.g. a child killed by the timeout) must not abort the analysis and lose the raw results: it reads as null and callers turn it into an infrastructure finding
const readJson = (f) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
};
const exists = (f) => fs.existsSync(f);

const STRUCTURAL = /STRUCTURAL|RLS coverage|ownership|owns nothing|relation owner|live catalog|catalog shape|role attributes/i;

/** The class of one failing test, from its failure message: assertion on data, SQL exception (code), cascade (FK) or other. */
export function failureClass(messages) {
  const text = messages.join('\n');
  if (/^AssertionError|AssertionError:/m.test(text)) return 'aserción';
  if (/23503|violates foreign key/i.test(text)) return 'cascada (FK 23503)';
  if (/42501|row-level security|permission denied/i.test(text)) return 'excepción SQL 42501';
  if (/22P02|invalid input syntax/i.test(text)) return 'excepción SQL 22P02';
  if (/PostgresError/.test(text)) return 'excepción SQL (otra)';
  return 'otro';
}

// messages that mean "the run itself broke" (guard, connection, hook), not "the policy defect was caught"
// Deliberately narrow: only markers of the run itself breaking. Generic words such as "beforeAll" or "PRECONDITION" are NOT here because a
// mutation that breaks a seed or a precondition is a legitimate (if weak) effect of the mutation and must stay visible as a failure.
const INFRA = /SUITE STOPPED|ECONNREFUSED|ECONNRESET|password authentication failed|too many connections|Hook timed out|Cannot find module|TargetGuardError/i;

export function readSuites(jsonFile, group = 'base') {
  if (!exists(jsonFile)) return null;
  const j = readJson(jsonFile);
  if (j === null) return { counters: { discovered: 0, passed: 0, failed: 0, skipped: 0, todo: 0, files: 0 }, files: [], failing: [], fileFailures: [], infra: [`[${group}] unreadable JSON output`] };
  const failing = [];
  const fileFailures = [];
  const infra = [];
  for (const file of j.testResults ?? []) {
    // a suite that fails as a FILE (import error, beforeAll, guard) has no failed assertion: it must never read as "clean" or "not detected"
    if (file.status === 'failed' && !(file.assertionResults ?? []).some((t) => t.status === 'failed')) fileFailures.push(`${path.basename(file.name)}: ${String(file.message ?? '').slice(0, 160)}`);
    for (const t of file.assertionResults ?? []) {
      if (t.status === 'failed' && INFRA.test((t.failureMessages ?? []).join('\n'))) {
        infra.push(`[${group}] ${path.basename(file.name)}: ${t.fullName.slice(-120)}`);
      } else if (t.status === 'failed') {
        failing.push({
          group,
          file: path.basename(file.name),
          name: t.fullName,
          kind: STRUCTURAL.test(t.fullName) || /ownership-catalog/.test(file.name) ? 'estructural' : 'dinámico',
          cls: failureClass(t.failureMessages ?? []),
        });
      }
    }
  }
  return {
    counters: { discovered: j.numTotalTests, passed: j.numPassedTests, failed: j.numFailedTests, skipped: j.numPendingTests, todo: j.numTodoTests, files: j.numTotalTestSuites },
    files: (j.testResults ?? []).map((f) => ({ file: path.basename(f.name), status: f.status, tests: (f.assertionResults ?? []).length })),
    failing,
    fileFailures,
    infra,
  };
}

/** Merges the two vitest groups of one run (5 baseline suites + the two F19-only suites). */
export function readRun(dir, label) {
  const g1 = readSuites(path.join(dir, `${label}.json`), 'base');
  const g2 = readSuites(path.join(dir, `${label}-f19only.json`), 'f19only');
  if (g1 === null && g2 === null) return null;
  // a group whose output is missing or discovered nothing is an INFRASTRUCTURE failure, never "clean" and never a detection
  const infra = [...(g1?.infra ?? []), ...(g2?.infra ?? [])];
  if (g1 === null) infra.push('[base] no JSON output');
  if (g2 === null) infra.push('[f19only] no JSON output');
  if (g1 !== null && !(g1.counters.discovered > 0)) infra.push('[base] discovered 0 tests');
  if (g2 !== null && !(g2.counters.discovered > 0)) infra.push('[f19only] discovered 0 tests');
  const sum = (k) => (g1?.counters[k] ?? 0) + (g2?.counters[k] ?? 0);
  return {
    counters: { discovered: sum('discovered'), passed: sum('passed'), failed: sum('failed'), skipped: sum('skipped'), todo: sum('todo') },
    groups: { base: g1?.counters ?? null, f19only: g2?.counters ?? null },
    failing: [...(g1?.failing ?? []), ...(g2?.failing ?? [])],
    fileFailures: [...(g1?.fileFailures ?? []), ...(g2?.fileFailures ?? []).map((x) => `[f19only] ${x}`)],
    infra,
  };
}

const abbr = (r) => {
  if (r === undefined) return 'n/a';
  if (r.kind === 'ok') return `ok(count=${String(r.count)},rows=${String(r.rows)}${r.n === undefined ? '' : `,n=${String(r.n)}`})`;
  if (r.kind === 'error') return `error(${String(r.code)}/${r.cls}${r.routine ? `/${r.routine}` : ''})`;
  return `${r.kind}`;
};

const DELETE_PROBES = new Set(['delete_foreign', 'delete_own', 'delete_global']);
export function diffOracle(baseTable, mutTable) {
  const out = [];
  if (!baseTable || !mutTable) return out;
  const leafOk = baseTable.controls?.delete_leaf_check_b?.ok === true;
  for (const k of Object.keys(baseTable)) {
    if (k === 'meta' || k === 'controls') continue;
    const a = abbr(baseTable[k]);
    const b = abbr(mutTable[k]);
    if (a !== b) {
      const note = DELETE_PROBES.has(k) && !leafOk ? ' [NO ATRIBUIBLE A RLS: las filas ajenas tienen dependientes/triggers (leaf check)]' : '';
      out.push({ probe: k, baseline: a, mutated: b + note });
    }
  }
  return out;
}

/**
 * Gates on the UNMUTATED oracle (before any mutation). HARD = the comparison would be meaningless (abort). VACUOUS = the probe cannot show RLS in this table and
 * must not be read as "protected" or "not detected" (listed in the summary). NOTES = facts to read the oracle correctly.
 */
export function evaluateGates(oracle, tables) {
  const hard = [];
  const vacuous = [];
  const notes = [];
  if (oracle === null) return { hard: ['the oracle produced no output'], vacuous, notes };
  for (const [t, e] of Object.entries(oracle.errors ?? {})) hard.push(`${t}: oracle error ${e}`);
  for (const t of tables) {
    const o = oracle.tables?.[t];
    if (o === undefined) {
      hard.push(`${t}: no oracle result`);
      continue;
    }
    const c = o.controls ?? {};
    if (!(c.b_rows_via_superuser > 0 && c.a_rows_via_superuser > 0)) hard.push(`${t}: seeded rows missing (A=${String(c.a_rows_via_superuser)}, B=${String(c.b_rows_via_superuser)})`);
    if (o.meta?.rls?.rls !== true) hard.push(`${t}: RLS not enabled in the baseline`);
    for (const [name, r] of Object.entries(o)) {
      if (name === 'meta' || name === 'controls' || r?.kind !== 'ok') continue;
      if (r.who?.current_user !== 'app_tenant') hard.push(`${t}.${name}: current_user is ${String(r.who?.current_user)}, not app_tenant`);
    }
    const ok = (n) => o[n]?.kind === 'ok';
    if (!ok('select_foreign') || o.select_foreign.count !== 0) hard.push(`${t}: the baseline does not hide the foreign row (select_foreign=${abbr(o.select_foreign)})`);
    if (!ok('select_own') || !(o.select_own.count > 0)) hard.push(`${t}: positive control failed (select_own=${abbr(o.select_own)})`);
    for (const n of ['select_noctx_never', 'select_noctx_empty', 'select_noctx_after_reset']) if (!ok(n) || o[n].count !== 0) hard.push(`${t}: no-context SELECT is not closed in the baseline (${n}=${abbr(o[n])})`);
    if (o.select_noctx_never?.who?.ctx_is_null !== true) notes.push(`${t}: select_noctx_never did NOT run with the GUC unset (ctx_is_null=${String(o.select_noctx_never?.who?.ctx_is_null)}): "never set" is not distinguishable here`);
    if (o.select_noctx_after_reset?.who?.ctx_is_null === true) notes.push(`${t}: after a reverted set_config the GUC is still NULL (unexpected)`);
    // probes that cannot show an RLS effect in the baseline
    for (const n of ['update_own', 'update_foreign', 'update_foreign_returning', 'update_noctx_never', 'update_noctx_after_reset', 'move_own_to_foreign_where', 'move_all_nowhere', 'steal_foreign_to_own_where', 'steal_all_nowhere', 'update_global', 'insert_own', 'insert_noctx_never', 'insert_noctx_after_reset', 'insert_foreign_plain', 'insert_foreign_returning', 'insert_null_tenant_plain', 'insert_null_tenant_returning', 'select_global', 'lock_foreign']) {
      const r = o[n];
      if (r === undefined) continue;
      if (r.kind === 'error' && (r.cls === 'grant' || r.cls === 'trigger' || r.cls === 'fk' || r.cls === 'other')) vacuous.push(`${t}.${n}: baseline error ${r.code}/${r.cls} — not RLS evidence in this table`);
    }
    if (o.insert_own !== undefined && !(ok('insert_own') && o.insert_own.count === 1)) vacuous.push(`${t}.insert_own: positive control did not insert exactly one row (${abbr(o.insert_own)})`);
    if (o.update_own !== undefined && ok('update_own') && !(o.update_own.count > 0)) vacuous.push(`${t}.update_own: updated 0 own rows — foreign UPDATE results are vacuous`);
    if (o.meta?.privileges?.delete) {
      if (o.controls.delete_leaf_check_b?.ok !== true) vacuous.push(`${t}.delete_*: foreign rows are not deletable even by the superuser (${JSON.stringify(o.controls.delete_leaf_check_b)}): a DELETE result is NOT attributable to RLS`);
      if (!ok('delete_own') || o.delete_own.count < 1) vacuous.push(`${t}.delete_own: positive control did not delete an own row (${abbr(o.delete_own)})`);
      if (ok('delete_foreign') && o.delete_foreign.count !== 0) hard.push(`${t}: the baseline deletes foreign rows`);
    }
    for (const n of ['move_own_to_foreign_where', 'move_all_nowhere', 'steal_foreign_to_own_where', 'steal_all_nowhere']) {
      const r = o[n];
      // steal_all_nowhere has no WHERE: it also rewrites A's OWN rows to A (a no-op), so the baseline count must equal A's own row count and never exceed it
      const allowed = n === 'steal_all_nowhere' ? (o.controls.a_rows_via_superuser ?? 0) : 0;
      if (r !== undefined && r.kind === 'ok' && r.count > allowed) hard.push(`${t}.${n}: the baseline lets a tenant move rows (${abbr(r)}, allowed<=${String(allowed)})`);
    }
    for (const n of ['insert_foreign_plain', 'insert_noctx_never', 'insert_noctx_after_reset', 'insert_null_tenant_plain']) if (o[n]?.kind === 'ok') hard.push(`${t}.${n}: the baseline accepts a row it must refuse`);
    if (o.select_global !== undefined && !(o.controls.global_rows_via_superuser > 0)) hard.push(`${t}: no global (tenant NULL) row was seeded`);
    if (o.select_global?.kind === 'ok' && o.select_global.count !== 0) hard.push(`${t}: the baseline shows global rows to app_tenant`);
  }
  return { hard, vacuous, notes };
}

const INFRA_LABEL = 'FALLO DE INFRAESTRUCTURA / INFRASTRUCTURE FAILURE (no clasificable como detección)';

export function classifyRun(evidence, results) {
  const dir = (id) => path.join(evidence, 'instances', id);
  const baseOracleFile = path.join(evidence, 'gate', 'oracle-baseline.json');
  const baseOracle = exists(baseOracleFile) ? readJson(baseOracleFile) : null; // null also when unreadable: the oracle diff is then simply absent
  const gateFile0 = path.join(evidence, 'gate', 'oracle-gates.json');
  const gateSuites = exists(gateFile0) ? readJson(gateFile0)?.suites ?? null : null; // counters of the UNMUTATED run, measured before any mutation
  const byInst = new Map();
  for (const r of results.instances) {
    if (!byInst.has(r.instance)) byInst.set(r.instance, {});
    byInst.get(r.instance)[`r${String(r.rep)}`] = r;
  }
  const rows = [];
  for (const [inst, reps] of byInst) {
    const r1 = reps.r1;
    const r2 = reps.r2;
    const row = { instance: inst, type: r1?.type ?? r2?.type, table: r1?.table ?? r2?.table };
    const mut1 = r1 ? readRun(dir(r1.id), 'suites-mutated') : null;
    const mut2 = r2 ? readRun(dir(r2.id), 'suites-mutated') : null;
    const r3 = reps.r3;
    const post = r3 ? readRun(dir(r3.id), 'suites-post-restore') : null;
    row.run1 = mut1 && { exit: `${String(r1.suites?.code)}/${String(r1.suites?.f19only?.code)}`, ...mut1.counters, groups: mut1.groups, fileFailures: mut1.fileFailures, infra: mut1.infra };
    row.run2 = mut2 && { exit: `${String(r2.suites?.code)}/${String(r2.suites?.f19only?.code)}`, ...mut2.counters, groups: mut2.groups, fileFailures: mut2.fileFailures, infra: mut2.infra };
    row.post_restore = post && { exit: `${String(r3.post_suites?.code)}/${String(r3.post_suites?.f19only?.code)}`, ...post.counters, groups: post.groups, fileFailures: post.fileFailures, infra: post.infra };
    row.errors = [r1, r2, r3].filter((x) => x?.error).map((x) => `r${String(x.rep)}: ${x.error}`);
    // counters must be comparable with the unmutated baseline: same discovered per group, and after restoration also the same passed/skipped
    row.count_checks = [];
    if (gateSuites) {
      for (const [name, run] of [['run1', mut1], ['run2', mut2], ['post_restore', post]]) {
        if (!run) continue;
        for (const g of ['base', 'f19only']) {
          if (run.groups[g] === null) row.count_checks.push(`${name}.${g}: no output`);
          else if (run.groups[g].discovered !== gateSuites[g]?.discovered) row.count_checks.push(`${name}.${g}: discovered ${String(run.groups[g].discovered)} != baseline ${String(gateSuites[g]?.discovered)}`);
          else if (name === 'post_restore' && (run.groups[g].passed !== gateSuites[g].passed || run.groups[g].skipped !== gateSuites[g].skipped || run.groups[g].failed !== 0)) row.count_checks.push(`post_restore.${g}: passed/skipped/failed differ from baseline`);
        }
      }
    }
    row.infra = [...(mut1?.infra ?? []), ...(mut2?.infra ?? []), ...(post?.infra ?? [])];
    // infrastructure failures that make the instance unclassifiable AS A WHOLE (never a detection, never "n/a"): a required vitest JSON that is absent/unreadable
    // in any mutated run or in the post-restore run, or a child that did not run (exit 127 spawn failure / 124 timeout)
    const badExit = (label, c) => (c === 124 ? [`${label}: exit 124 (timeout)`] : c === 127 ? [`${label}: exit 127 (the child did not start)`] : []);
    const infraFailure = [];
    for (const [n, r, run] of [[1, r1, mut1], [2, r2, mut2]]) {
      if (!r) continue;
      if (run === null) infraFailure.push(`run${String(n)}: no vitest JSON output in any group`);
      infraFailure.push(...badExit(`run${String(n)}.base`, r.suites?.code), ...badExit(`run${String(n)}.f19only`, r.suites?.f19only?.code));
    }
    if (r3) {
      if (post === null) infraFailure.push('post_restore: no vitest JSON output in any group');
      infraFailure.push(...badExit('post_restore.base', r3.post_suites?.code), ...badExit('post_restore.f19only', r3.post_suites?.f19only?.code));
    }
    infraFailure.push(...badExit('oracle', r1?.oracle?.code));
    infraFailure.push(...row.infra.filter((m) => /no JSON output|unreadable JSON/.test(m)));
    row.infra_failure = [...new Set(infraFailure)];
    row.infra = [...new Set([...row.infra, ...row.infra_failure])];
    row.restoration_exact = [r1?.restoration_exact, r2?.restoration_exact, r3?.restoration_exact];
    row.fingerprints = { original: r1?.fingerprint_original, mutated: r1?.fingerprint_mutated, restored: r1?.fingerprint_restored };
    row.changed_lines_vs_original = r1?.changed_lines_vs_original;
    row.mutation_sql = r1?.mutation_sql;
    if (mut1) {
      const t = row.table;
      const onTable = mut1.failing.filter((f) => t && new RegExp(`\\b${t}\\b`).test(f.name));
      const offTable = mut1.failing.filter((f) => !onTable.includes(f));
      const dynA = onTable.filter((f) => f.kind === 'dinámico' && f.cls === 'aserción');
      const dynE = onTable.filter((f) => f.kind === 'dinámico' && f.cls !== 'aserción');
      const stru = mut1.failing.filter((f) => f.kind === 'estructural');
      row.failing_on_table = onTable.map((f) => `[${f.group}] ${f.file} | ${f.kind} | ${f.cls} | ${f.name.slice(-170)}`);
      row.detected_by_group = { base: onTable.some((f) => f.group === 'base'), f19only: onTable.some((f) => f.group === 'f19only') }; // dynamic, on this table
      row.structural_failure_by_group = { base: stru.some((f) => f.group === 'base'), f19only: stru.some((f) => f.group === 'f19only') }; // policy-text tests, not behaviour
      row.detection_modes = { assertion: dynA.length, exception_or_cascade: dynE.length, structural_failures_any_table: stru.length };
      row.failing_other_tables = offTable.length;
      row.failing_structural = stru.map((f) => `${f.file} | ${f.cls} | ${f.name.slice(-140)}`);
      row.detection =
        inst === 'BASELINE'
          ? mut1.failing.length === 0 && mut1.fileFailures.length === 0 && row.infra.length === 0 && row.count_checks.length === 0 ? 'baseline limpia' : 'BASELINE CON FALLOS'
          : row.infra_failure.length > 0 ? INFRA_LABEL // a missing output or a child that did not run cannot be read as a detection even if some test failed
          : (row.infra.length > 0 || row.count_checks.some((c) => /^run[12]\./.test(c))) && dynA.length === 0 ? INFRA_LABEL // incl. a mutated run whose suites did not all load
          : mut1.fileFailures.length > 0 && dynA.length === 0 ? 'FALLO DE ARCHIVO (no clasificable como detección)'
          : dynA.length > 0 ? 'dinámica por aserción'
          : dynE.length > 0 ? 'dinámica solo por excepción/cascada'
          : stru.length > 0 ? 'solo estructural'
          : offTable.length > 0 ? 'fallos solo en otras tablas (no atribuible)'
          : 'no detectado';
      row.repeat_consistent = mut2 ? JSON.stringify(mut1.failing.map((f) => f.name).sort()) === JSON.stringify(mut2.failing.map((f) => f.name).sort()) : null;
    }
    else row.detection = r1 ? INFRA_LABEL : 'sin datos (la repetición 1 no se ejecutó)'; // no readable vitest output for run 1: never "n/a"
    if (r1?.table && !exists(path.join(dir(r1.id), 'oracle.json'))) row.oracle_diff_missing = true;
    if (baseOracle && r1?.table && exists(path.join(dir(r1.id), 'oracle.json'))) {
      const mo = readJson(path.join(dir(r1.id), 'oracle.json'));
      if (mo === null) row.oracle_failed = 'oracle.json unreadable';
      else if (mo.errors?.[r1.table] || !mo.tables?.[r1.table] || !baseOracle.tables?.[r1.table]) row.oracle_failed = String(mo.errors?.[r1.table] ?? 'table missing from the oracle output');
      else row.oracle_diff = diffOracle(baseOracle.tables[r1.table], mo.tables[r1.table]);
    }
    rows.push(row);
  }
  const lines = [`RLS mutation harness summary (generated ${new Date().toISOString()})`, ''];
  const gateFile = path.join(evidence, 'gate', 'oracle-gates.json');
  if (exists(gateFile)) {
    const g = readJson(gateFile);
    if (g === null) lines.push('BASELINE GATE: oracle-gates.json unreadable');
    else {
    lines.push(`BASELINE GATE: hard_failures=${String(g.hard.length)} vacuous_probes=${String(g.vacuous.length)} notes=${String(g.notes.length)}`);
    for (const v of g.vacuous) lines.push(`  VACUOUS ${v}`);
    for (const n of g.notes) lines.push(`  NOTE ${n}`);
    lines.push('');
    }
  }
  for (const r of rows) {
    lines.push(`${r.instance} [${r.type}] table=${r.table ?? '-'} detection=${r.detection ?? 'n/a'} restored=${JSON.stringify(r.restoration_exact)} repeat_consistent=${String(r.repeat_consistent)}`);
    if (r.run1) lines.push(`  run1 exit(base/f19only)=${String(r.run1.exit)} discovered=${String(r.run1.discovered)} passed=${String(r.run1.passed)} failed=${String(r.run1.failed)} skipped=${String(r.run1.skipped)} groups=${JSON.stringify(r.run1.groups)}${r.run1.fileFailures.length ? ` FILE-FAILURES=${JSON.stringify(r.run1.fileFailures)}` : ''}`);
    if (r.run2) lines.push(`  run2 exit(base/f19only)=${String(r.run2.exit)} discovered=${String(r.run2.discovered)} passed=${String(r.run2.passed)} failed=${String(r.run2.failed)} skipped=${String(r.run2.skipped)} groups=${JSON.stringify(r.run2.groups)}${r.run2.fileFailures.length ? ` FILE-FAILURES=${JSON.stringify(r.run2.fileFailures)}` : ''}`);
    if (r.post_restore) lines.push(`  post-restore exit(base/f19only)=${String(r.post_restore.exit)} discovered=${String(r.post_restore.discovered)} passed=${String(r.post_restore.passed)} failed=${String(r.post_restore.failed)} skipped=${String(r.post_restore.skipped)}`);
    if (r.detected_by_group) lines.push(`  detected_by_group=${JSON.stringify(r.detected_by_group)} modes=${JSON.stringify(r.detection_modes)}`);
    if (r.oracle_diff_missing) lines.push('  ORACLE AUSENTE O FALLIDO para esta instancia');
    if (r.oracle_failed) lines.push(`  ORACLE FALLIDO: ${r.oracle_failed}`);
    if (r.structural_failure_by_group) lines.push(`  structural_failure_by_group=${JSON.stringify(r.structural_failure_by_group)} (tests of policy text, not of behaviour)`);
    for (const e of r.errors ?? []) lines.push(`  INSTANCE ERROR ${e}`);
    for (const c of r.count_checks ?? []) lines.push(`  COUNT CHECK ${c}`);
    for (const i of r.infra ?? []) lines.push(`  INFRA ${i}`);
    for (const l of r.failing_on_table ?? []) lines.push(`  F(table) ${l}`);
    for (const l of r.failing_structural ?? []) lines.push(`  F(structural) ${l}`);
    if (r.failing_other_tables) lines.push(`  F(other tables) ${String(r.failing_other_tables)} tests`);
    for (const d of r.oracle_diff ?? []) lines.push(`  oracle ${d.probe}: ${d.baseline} -> ${d.mutated}`);
    lines.push('');
  }
  return { rows, summaryText: lines.join('\n') };
}

/**
 * Builds summary.txt: FATAL / NOT EXECUTED head + the classification. A failing analysis is itself FATAL (analysisFailed=true, the harness exits non-zero) and
 * its error text is kept in the summary; the raw data was written before this runs.
 */
export function buildSummary(evidence, results, jobs, fatal, classify = classifyRun) {
  const ran = new Set(results.instances.map((r) => `${r.instance}#${String(r.rep)}`));
  const notRun = jobs.filter((j) => !ran.has(`${j.inst.id}#${String(j.rep)}`)).map((j) => `${j.inst.id} r${String(j.rep)}`);
  const head = [fatal === null ? null : `FATAL: ${fatal}`, notRun.length > 0 ? `NOT EXECUTED (${String(notRun.length)}): ${notRun.join(', ')}` : null].filter(Boolean);
  let analysis = null;
  let analysisFailed = false;
  try {
    analysis = classify(evidence, results);
  } catch (e) {
    analysisFailed = true;
    head.push(`FATAL: analysis failed: ${String(e.message ?? e)} (raw data in results-raw.json)`);
  }
  return { text: `${head.join('\n')}${head.length > 0 ? '\n\n' : ''}${analysis?.summaryText ?? ''}`, analysis, analysisFailed, notRun };
}
