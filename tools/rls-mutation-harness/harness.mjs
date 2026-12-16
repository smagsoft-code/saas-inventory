// RLS mutation harness (B6-C4) — orchestrator.
//   node tools/rls-mutation-harness/harness.mjs <evidenceDir> [--only=ID,ID] [--concurrency=N] [--baseline-only]
// It creates ITS OWN disposable PostgreSQL 16.15 cluster (new data directory, free port in 55461-55499, loopback only), migrates and bootstraps ONE
// template database, and for every mutation instance clones that template into a clean database, applies ONE mutation, runs the oracle and the
// existing baseline RLS suites (unmodified, `--reporter=json`, no -t filter), restores, proves the restoration (extended fingerprint + cmp) and
// removes the clone. The cluster and its directory are stopped/removed in `finally`. No URL is accepted from the outside.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ADMIN, API, APP_ROLES, HERE, PG_BIN, PORT_DENY, PORT_MAX, PORT_MIN, REPO, fingerprint, now, portIsFree, postgres, rand, runNode, samePathOrInside, sha256, writeJson } from './lib.mjs';
import { INSTANCES, PREDICTIONS, ORACLE_TABLES } from './mutations.mjs';
import { classifyRun, evaluateGates } from './analyze.mjs';

const args = process.argv.slice(2);
const evidence = path.resolve(args[0] ?? '');
if (!args[0] || !path.isAbsolute(args[0])) throw new Error('first argument: absolute path of a NEW evidence directory (outside the repository)');
if (samePathOrInside(evidence, REPO)) throw new Error('the evidence directory must be outside the repository');
if (fs.existsSync(evidence)) throw new Error(`evidence directory already exists: ${evidence}`);
const only = (args.find((a) => a.startsWith('--only=')) ?? '').slice(7).split(',').filter(Boolean);
const concurrency = Number((args.find((a) => a.startsWith('--concurrency=')) ?? '--concurrency=3').slice(14));
const baselineOnly = args.includes('--baseline-only');
fs.mkdirSync(evidence, { recursive: true });

const log = (m) => {
  const line = `${now()} ${m}`;
  fs.appendFileSync(path.join(evidence, 'harness.log'), `${line}\n`);
  console.log(line);
};
const TSX = path.join(API, 'node_modules/tsx/dist/cli.mjs');
const VITEST = path.join(API, 'node_modules/vitest/vitest.mjs');
const VITEST_CONFIG = path.join(HERE, 'vitest.config.mjs');
const VITEST_CONFIG_F19ONLY = path.join(HERE, 'vitest.f19only.config.mjs');
const F19ONLY_LOGIN = 'f19_admin'; // superuser created in THIS disposable cluster only: rls-update-check / rls-select-delete-check stop unless the migrator login is that name

// ---- identity of the cluster the harness is about to create -------------------------------------------------------------------------
let port = 0;
for (let p = PORT_MIN + 20; p <= PORT_MAX; p += 1) {
  if (PORT_DENY.has(p)) continue;
  if (await portIsFree(p)) {
    port = p;
    break;
  }
}
if (port === 0) throw new Error('no free port in the range: aborting before creating anything');
const dataRoot = `C:/saas-inventory-rlsmut-data-${Date.now()}`;
if (fs.existsSync(dataRoot)) throw new Error('data root already exists: aborting');
const pgdata = `${dataRoot}/pgdata`;
const secrets = { admin: rand(), migrator: rand(), f19only: rand() };
for (const r of APP_ROLES) secrets[r] = rand();
const urlFor = (user, password, db) => `postgres://${user}:${password}@127.0.0.1:${String(port)}/${db}`;
const TPL = 'saas_inventory_test_rm_tpl';

const ver = spawnSync(path.join(PG_BIN, 'postgres.exe'), ['--version'], { encoding: 'utf8' }).stdout.trim();
if (ver !== 'postgres (PostgreSQL) 16.15') throw new Error(`PostgreSQL binaries are not exactly 16.15: "${ver}" — aborting, no substitution`);

let started = false;
const state = { port, dataRoot, pgdata, binaries: ver, started_utc: now() };

function pgctl(argv, name) {
  const fd = fs.openSync(path.join(evidence, `${name}.txt`), 'w');
  const r = spawnSync(path.join(PG_BIN, 'pg_ctl.exe'), argv, { stdio: ['ignore', fd, fd] });
  fs.closeSync(fd);
  return r.status;
}

let cloneChain = Promise.resolve();
const withCloneLock = (fn) => {
  const next = cloneChain.then(fn, fn);
  cloneChain = next.catch(() => undefined);
  return next;
};

async function admin(db) {
  return postgres(urlFor(ADMIN, secrets.admin, db), { max: 1, onnotice: () => {} });
}

function suiteEnv(db, migratorUser = ADMIN, migratorPassword = secrets.admin) {
  const e = {
    RLSMUT_PORT: String(port),
    RLSMUT_DB: db,
    TEST_MIGRATOR_DATABASE_URL: urlFor(migratorUser, migratorPassword, db),
    TEST_APP_TENANT_DATABASE_URL: urlFor('app_tenant', secrets.app_tenant, db),
    TEST_APP_PLATFORM_DATABASE_URL: urlFor('app_platform', secrets.app_platform, db),
    TEST_APP_PUBLIC_RESOLVER_DATABASE_URL: urlFor('app_public_resolver', secrets.app_public_resolver, db),
    TEST_APP_IMPORT_WORKER_DATABASE_URL: urlFor('app_import_worker', secrets.app_import_worker, db),
    TEST_APP_EVENT_PROCESSOR_DATABASE_URL: urlFor('app_event_processor', secrets.app_event_processor, db),
  };
  return e; // runNode passes ONLY these variables plus a minimal OS allow-list (no TEST_DB_PROFILE, no inherited DATABASE_URL/PG*/APP_*/MIGRATOR_*)
}

async function runGroup(db, dir, label, config, env, configName) {
  const jsonFile = path.join(dir, `${label}.json`);
  const argv = [VITEST, 'run', '--config', config, '--no-file-parallelism', '--reporter=json', `--outputFile=${jsonFile}`];
  const t0 = now();
  const code = await runNode(argv, { cwd: API, env, outFile: path.join(dir, `${label}.stdout.txt`) });
  fs.writeFileSync(path.join(dir, `${label}.cmd.txt`), `cwd=apps/api\nnode ${path.relative(REPO, VITEST)} run --config tools/rls-mutation-harness/${configName} --no-file-parallelism --reporter=json --outputFile=<${label}.json>\nenv: RLSMUT_PORT, RLSMUT_DB and the six TEST_*_DATABASE_URL (credentials not recorded) + minimal OS allow-list; TEST_DB_PROFILE not set\nstarted=${t0}\nfinished=${now()}\nexit=${String(code)}\n`);
  fs.writeFileSync(path.join(dir, `${label}.exit.txt`), `${String(code)}\n`);
  return { code, jsonFile };
}

/** Group 1 = the five baseline suites (superuser login rlsmut_admin); group 2 = rls-update-check + rls-select-delete-check (superuser login f19_admin of this cluster). */
async function runSuites(db, dir, label) {
  const base = await runGroup(db, dir, label, VITEST_CONFIG, suiteEnv(db), 'vitest.config.mjs');
  const f19only = await runGroup(db, dir, `${label}-f19only`, VITEST_CONFIG_F19ONLY, suiteEnv(db, F19ONLY_LOGIN, secrets.f19only), 'vitest.f19only.config.mjs');
  return { code: base.code, jsonFile: base.jsonFile, f19only };
}

async function runOracle(db, dir, tables, label) {
  const outFile = path.join(dir, `${label}.json`);
  const code = await runNode([TSX, path.join(HERE, 'oracle.mjs'), outFile, ...tables], {
    cwd: API,
    env: { ORACLE_ADMIN_URL: urlFor(ADMIN, secrets.admin, db), RLSMUT_PORT: String(port) },
    outFile: path.join(dir, `${label}.stdout.txt`),
  });
  return { code, outFile };
}

async function cloneDb(db) {
  await withCloneLock(async () => {
    const s = await admin('postgres');
    try {
      await s.unsafe(`create database ${db} template ${TPL}`);
    } finally {
      await s.end();
    }
  });
}
async function dropDb(db) {
  const s = await admin('postgres');
  try {
    await s.unsafe(`drop database if exists ${db} with (force)`);
  } finally {
    await s.end();
  }
}

// ---- one instance ---------------------------------------------------------------------------------------------------------------
async function runInstance(inst, rep, tplFp) {
  const id = `${inst.id}_r${String(rep)}`;
  const dir = path.join(evidence, 'instances', id);
  fs.mkdirSync(dir, { recursive: true });
  const db = `saas_inventory_test_rm_${inst.id.toLowerCase().replace(/[^a-z0-9]/g, '_')}_r${String(rep)}`.slice(0, 60);
  const rec = { id, instance: inst.id, rep, db, type: inst.type, table: inst.table ?? null, stages: {} };
  const stage = (name) => {
    rec.stages[name] = now();
  };
  stage('start');
  await cloneDb(db);
  const sql = await admin(db);
  let mutated = false;
  let restoreSql = null;
  let error = null;
  let fp0 = null;
  try {
    fp0 = await fingerprint(sql);
    fs.writeFileSync(path.join(dir, 'fingerprint-0-original.txt'), fp0.text);
    rec.fingerprint_original = fp0.hash;
    const noDbAcl = (t) => t.replace(/## database ACL\n[^\n]*\n/, '');
    rec.template_comparison = 'clone vs template, excluding the database ACL section (CREATE DATABASE ... TEMPLATE does not copy datacl)';
    if (sha256(noDbAcl(fp0.text)) !== sha256(noDbAcl(tplFp.text))) throw new Error(`${id}: the clone does not match the template fingerprint — aborting this instance`);
    if (inst.mutate !== undefined) {
      const original = (await sql`select qual, with_check from pg_policies where schemaname='public' and tablename=${inst.table} and policyname=${`${inst.table}_tenant_isolation`}`)[0] ?? null;
      if (original === null && inst.type !== 'M7' && inst.type !== 'M6a' && inst.type !== 'M6b') throw new Error(`${id}: original policy not found`);
      fs.writeFileSync(path.join(dir, 'policy-original.txt'), `table=${inst.table} policy=${inst.table}_tenant_isolation\n${JSON.stringify(original, null, 1)}\nsha256=${sha256(JSON.stringify(original))}\n`);
      const m = inst.mutate(original);
      fs.writeFileSync(path.join(dir, 'mutation.sql.txt'), `${m.sql}\n-- restore:\n${m.restore}\n`);
      rec.mutation_sql = m.sql;
      restoreSql = m.restore;
      stage('mutate');
      await sql.unsafe(m.sql);
      mutated = true;
      const fp1 = await fingerprint(sql);
      fs.writeFileSync(path.join(dir, 'fingerprint-1-mutated.txt'), fp1.text);
      rec.fingerprint_mutated = fp1.hash;
      const a = fp0.text.split('\n');
      const b = fp1.text.split('\n');
      rec.changed_lines_vs_original = b.filter((l) => !a.includes(l)).length + a.filter((l) => !b.includes(l)).length;
      rec.mutated_fingerprint_differs = fp1.hash !== fp0.hash;
    }
    const tables = inst.table !== undefined ? [inst.table] : ORACLE_TABLES;
    if (rep === 1) {
      stage('oracle');
      rec.oracle = await runOracle(db, dir, tables, 'oracle');
    }
    if (rep !== 3) {
      stage('suites');
      rec.suites = await runSuites(db, dir, 'suites-mutated');
      stage('suites_done');
    }
  } catch (e) {
    error = e;
    rec.error = String(e.message ?? e);
  }
  // restoration ALWAYS runs, and is ALWAYS verified, whatever happened above
  if (mutated) {
    try {
      await sql.unsafe(restoreSql);
      stage('restored');
    } catch (e) {
      rec.restore_error = String(e.code ?? e.message);
      error = error ?? e;
    }
  }
  try {
    if (fp0 !== null) {
      const fp2 = await fingerprint(sql);
      fs.writeFileSync(path.join(dir, 'fingerprint-2-restored.txt'), fp2.text);
      rec.fingerprint_restored = fp2.hash;
      rec.restoration_exact = fs.readFileSync(path.join(dir, 'fingerprint-0-original.txt'), 'utf8') === fp2.text; // equivalent to `cmp` (re-checked with cmp(1) in the postflight)
      if (!rec.restoration_exact) error = new Error(`${id}: RESTORATION DOES NOT MATCH — campaign must stop`);
    }
    if (rep === 3 && rec.restoration_exact === true && error === null) {
      stage('post_suites');
      rec.post_suites = await runSuites(db, dir, 'suites-post-restore');
    }
  } catch (e) {
    error = error ?? e;
    rec.error = rec.error ?? String(e.message ?? e);
  } finally {
    await sql.end();
    if (rec.restoration_exact === true) await dropDb(db);
    stage('done');
    writeJson(path.join(dir, 'record.json'), rec);
  }
  if (error !== null) throw error;
  return rec;
}

// ---- baseline gate: before ANY mutation, the unmutated clone must show the isolation the comparisons rely on ---------------------
async function baselineGate(tplFp) {
  const dir = path.join(evidence, 'gate');
  fs.mkdirSync(dir, { recursive: true });
  const db = 'saas_inventory_test_rm_gate_r1';
  await cloneDb(db);
  try {
    const o = await runOracle(db, dir, ORACLE_TABLES, 'oracle-baseline');
    const oracleJson = fs.existsSync(o.outFile) ? JSON.parse(fs.readFileSync(o.outFile, 'utf8')) : null;
    const gates = evaluateGates(oracleJson, ORACLE_TABLES);
    gates.oracle_exit = o.code;
    writeJson(path.join(dir, 'oracle-gates.json'), gates);
    log(`baseline gate: hard_failures=${String(gates.hard.length)} vacuous_probes=${String(gates.vacuous.length)} notes=${String(gates.notes.length)}`);
    if (o.code !== 0 || gates.hard.length > 0) throw new Error(`baseline gate failed (hard=${gates.hard.slice(0, 3).join(' | ')}): no mutation is run on a base that does not show the expected isolation`);
  } finally {
    await dropDb(db);
  }
}

// ---- main -----------------------------------------------------------------------------------------------------------------------
const results = { started_utc: now(), port, instances: [] };
let fatal = null;
try {
  log(`harness start; port=${String(port)}; dataRoot=${dataRoot}; binaries="${ver}"`);
  fs.mkdirSync(dataRoot, { recursive: true });
  fs.writeFileSync(`${dataRoot}/su.pw`, secrets.admin);
  const init = spawnSync(path.join(PG_BIN, 'initdb.exe'), ['-D', pgdata, '-U', ADMIN, `--pwfile=${dataRoot}/su.pw`, '-A', 'scram-sha-256', '-E', 'UTF8', '--locale=C'], { encoding: 'utf8' });
  fs.writeFileSync(path.join(evidence, 'initdb.stdout.txt'), `${init.stdout}\n${init.stderr}`);
  if (init.status !== 0) throw new Error('initdb failed');
  fs.rmSync(`${dataRoot}/su.pw`);
  const st = pgctl(['-D', pgdata, '-l', `${dataRoot}/server.log`, '-o', `-p ${String(port)} -c listen_addresses=127.0.0.1`, '-w', 'start'], 'pg_ctl-start');
  if (st !== 0) throw new Error('pg_ctl start failed');
  started = true;
  const pidLine = fs.readFileSync(`${pgdata}/postmaster.pid`, 'utf8').split('\n');
  state.postmaster_pid = Number(pidLine[0]);

  const s0 = await admin('postgres');
  const id = {
    version: (await s0`select version() v`)[0].v,
    data_directory: (await s0`show data_directory`)[0].data_directory,
    server_port: (await s0`select inet_server_port() p`)[0].p,
    roles: (await s0`select rolname from pg_roles where rolname !~ '^pg_' order by 1`).map((r) => r.rolname),
    non_template_databases: (await s0`select datname from pg_database where not datistemplate order by 1`).map((r) => r.datname),
    encoding_collation: (await s0`select pg_encoding_to_char(encoding) enc, datcollate, datctype from pg_database where datname='postgres'`)[0],
    timezone: (await s0`show timezone`)[0].TimeZone,
  };
  const dd = String(id.data_directory).replace(/\\/g, '/');
  if (!/^PostgreSQL 16\.15[ ,]/.test(id.version)) throw new Error(`server version is not 16.15: ${id.version}`);
  if (dd.toLowerCase() !== pgdata.toLowerCase()) throw new Error(`data_directory mismatch: ${dd}`);
  if (Number(id.server_port) !== port) throw new Error('server port mismatch');
  if (id.roles.length !== 1 || id.roles[0] !== ADMIN) throw new Error(`unexpected roles in a new cluster: ${id.roles.join(',')}`);
  if (id.non_template_databases.join(',') !== 'postgres') throw new Error('unexpected databases in a new cluster');
  writeJson(path.join(evidence, 'identity-cluster.json'), { ...state, identity: id, checked_utc: now() });
  log('cluster identity verified (16.15, new data directory, only the harness superuser, no other database)');

  await s0.unsafe(`create database ${TPL}`);
  await s0.end();
  const base = { MIGRATOR_EXPECTED_DATABASE: TPL, MIGRATOR_BOOTSTRAP_DATABASE_URL: urlFor(ADMIN, secrets.admin, TPL) };
  const mig = await runNode([TSX, 'src/database/migrate.ts'], {
    cwd: API,
    env: { ...base, MIGRATOR_INCREMENTAL_LOGIN: 'rlsmut_migrator', MIGRATOR_INCREMENTAL_PASSWORD: secrets.migrator },
    outFile: path.join(evidence, 'db-migrate.out.txt'),
  });
  fs.writeFileSync(path.join(evidence, 'db-migrate.exit.txt'), `${String(mig)}\n`);
  if (mig !== 0) throw new Error('db:migrate failed on the template database');
  const boot = await runNode([TSX, 'src/database/bootstrap-dev-roles.ts'], {
    cwd: API,
    env: {
      ...base,
      APP_TENANT_PASSWORD: secrets.app_tenant,
      APP_PLATFORM_PASSWORD: secrets.app_platform,
      APP_PUBLIC_RESOLVER_PASSWORD: secrets.app_public_resolver,
      APP_EVENT_PROCESSOR_PASSWORD: secrets.app_event_processor,
      APP_IMPORT_WORKER_PASSWORD: secrets.app_import_worker,
    },
    outFile: path.join(evidence, 'bootstrap-roles.out.txt'),
  });
  fs.writeFileSync(path.join(evidence, 'bootstrap-roles.exit.txt'), `${String(boot)}\n`);
  if (boot !== 0) throw new Error('db:bootstrap-dev-roles failed');

  const sRole = await admin('postgres');
  await sRole.unsafe(`create role ${F19ONLY_LOGIN} superuser login password '${secrets.f19only}'`);
  await sRole.end();
  log(`role ${F19ONLY_LOGIN} (superuser) created in the disposable cluster for the two F19-only suites`);
  const tplSql = await admin(TPL);
  const tplFp = await fingerprint(tplSql);
  fs.writeFileSync(path.join(evidence, 'fingerprint-template.txt'), tplFp.text);
  const roleAttrs = await tplSql`select rolname, rolsuper, rolbypassrls from pg_roles where rolname in ('app_tenant','app_platform','app_migrator') order by 1`;
  const counts = { tables: (await tplSql`select count(*)::int n from pg_tables where schemaname='public'`)[0].n, policies: (await tplSql`select count(*)::int n from pg_policies where schemaname='public'`)[0].n };
  await tplSql.end();
  writeJson(path.join(evidence, 'template.json'), { fingerprint: tplFp.hash, roleAttrs, counts, predictions_file: 'predictions.json' });
  writeJson(path.join(evidence, 'predictions.json'), PREDICTIONS);
  log(`template ready: fingerprint=${tplFp.hash} tables=${String(counts.tables)} policies=${String(counts.policies)}`);

  await baselineGate(tplFp);
  const list = [{ id: 'BASELINE', type: 'baseline' }, ...(baselineOnly ? [] : INSTANCES)].filter((i) => only.length === 0 || only.includes(i.id) || i.id === 'BASELINE');
  const jobs = [];
  for (const inst of list) for (const rep of inst.id === 'BASELINE' ? [1, 2] : [1, 2, 3]) jobs.push({ inst: { ...inst }, rep });
  let next = 0;
  const worker = async () => {
    while (fatal === null) {
      const j = jobs[next++];
      if (j === undefined) return;
      log(`instance ${j.inst.id} rep ${String(j.rep)} start`);
      try {
        const rec = await runInstance(j.inst, j.rep, tplFp);
        results.instances.push(rec);
        log(`instance ${j.inst.id} rep ${String(j.rep)} done exit=${String(rec.suites?.code)} restored=${String(rec.restoration_exact)}`);
      } catch (e) {
        fatal = `${j.inst.id} r${String(j.rep)}: ${String(e.message ?? e)}`;
        log(`FATAL ${fatal}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  results.finished_utc = now();
  const analysis = classifyRun(evidence, results);
  writeJson(path.join(evidence, 'results.json'), { ...results, analysis, fatal });
  fs.writeFileSync(path.join(evidence, 'summary.txt'), analysis.summaryText);
} catch (e) {
  fatal = fatal ?? String(e.message ?? e);
  log(`FATAL ${fatal}`);
} finally {
  // cleanup: ONLY what this run created (its cluster, identified by the data directory it created)
  const cleanup = { stopped: null, removed: null, port_free: null, processes_left: null };
  if (started) cleanup.stopped = pgctl(['-D', pgdata, '-m', 'fast', '-w', 'stop'], 'pg_ctl-stop');
  await new Promise((r) => setTimeout(r, 1500));
  if (fs.existsSync(dataRoot) && dataRoot.startsWith('C:/saas-inventory-rlsmut-data-') && pgdata === `${dataRoot}/pgdata`) {
    fs.rmSync(dataRoot, { recursive: true, force: true });
    cleanup.removed = !fs.existsSync(dataRoot);
  }
  cleanup.port_free = await portIsFree(port);
  const ps = spawnSync('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "Name='postgres.exe'" | Where-Object { $_.CommandLine -like '*${dataRoot.replace(/\//g, '*')}*' } | Select-Object -ExpandProperty ProcessId`], { encoding: 'utf8' });
  cleanup.processes_left = ps.stdout.trim() === '' ? 0 : ps.stdout.trim().split(/\s+/).length;
  writeJson(path.join(evidence, 'cleanup.json'), { ...cleanup, finished_utc: now(), fatal });
  log(`cleanup ${JSON.stringify(cleanup)}`);
  process.exitCode = fatal === null ? 0 : 1;
}
