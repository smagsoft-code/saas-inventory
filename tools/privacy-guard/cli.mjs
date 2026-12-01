// Privacy guard CLI (REV-05 / U1).
//   node tools/privacy-guard/cli.mjs pre-push <remote> <url>      the Git pre-push hook (reads the ref updates from stdin)
//   node tools/privacy-guard/cli.mjs audit --tip <rev> [--tip <rev>…] [--against <rev>] [--remote-ref <ref>]
//                                                               the SAME engine on revisions, read-only: nothing is published or modified
//   node tools/privacy-guard/cli.mjs check-patterns              validates the patterns file and its digest; prints counts only
//   node tools/privacy-guard/cli.mjs init-patterns [--replace]   creates the patterns file from stdin (UTF-8, one string per line); never echoes them
//
// Exit code: 0 only when the check completed and found nothing; 1 when it found something OR could not complete (including any crash or interrupt);
// 2 for a usage error. The exit code starts as 1 and is set to 0 as the very last action, so no failure path can leave it at 0.
import {
  formatErrorReport,
  formatResultReport,
  GuardError,
  inspectUpdates,
  isZeroSha,
  killAllChildren,
  loadPatterns,
  objectFormat,
  parseUpdates,
  PATTERNS_DIR,
  gitSync,
  resolveCommonDir,
  writePatterns,
} from './guard.mjs';

process.exitCode = 1;

for (const [signal, code] of [
  ['SIGINT', 130],
  ['SIGTERM', 143],
  ['SIGHUP', 129],
]) {
  process.on(signal, () => {
    killAllChildren();
    process.exit(code);
  });
}
process.on('uncaughtException', () => {
  killAllChildren();
  process.stderr.write('privacy-guard: unexpected internal error; the operation was REJECTED.\n');
  process.exit(1);
});
process.on('unhandledRejection', () => {
  killAllChildren();
  process.stderr.write('privacy-guard: unexpected internal error; the operation was REJECTED.\n');
  process.exit(1);
});

async function readAll(stream) {
  const chunks = [];
  for await (const c of stream) chunks.push(c);
  return Buffer.concat(chunks);
}

function usage(out) {
  out.write(
    [
      'usage:',
      '  cli.mjs pre-push <remote> <url>          (the hook; reads the ref updates from stdin)',
      '  cli.mjs audit --tip <rev> [--tip <rev>…] [--against <rev>] [--remote-ref <ref>]',
      '  cli.mjs check-patterns',
      '  cli.mjs init-patterns [--replace]        (patterns on stdin, UTF-8, one per line)',
      '',
    ].join('\n'),
  );
}

function parseAuditArgs(args) {
  const out = { tips: [], against: null, remoteRef: 'refs/heads/audit' };
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    const next = () => {
      i += 1;
      if (i >= args.length || args[i].startsWith('--')) throw new GuardError('usage', `${a} needs a value`);
      return args[i];
    };
    if (a === '--tip') out.tips.push(next());
    else if (a === '--against') out.against = next();
    else if (a === '--remote-ref') out.remoteRef = next();
    else throw new GuardError('usage', `unknown argument ${a}`);
  }
  if (out.tips.length === 0) throw new GuardError('usage', 'audit needs at least one --tip');
  return out;
}

function resolveRev(cwd, rev) {
  const r = gitSync(cwd, ['rev-parse', '--verify', '--quiet', '--end-of-options', rev], { allowFail: true });
  if (r.status !== 0) throw new GuardError('usage', 'a revision could not be resolved');
  return r.stdout.toString('utf8').trim();
}

async function runPrePush() {
  const cwd = process.cwd();
  const commonDir = resolveCommonDir(cwd);
  const patterns = loadPatterns(commonDir); // before anything else: a missing or damaged patterns file rejects even an empty push
  if (process.stdin.isTTY === true) throw new GuardError('usage', 'the pre-push mode reads the ref updates from stdin; it is meant to be run by Git');
  const fmt = objectFormat(cwd);
  const updates = parseUpdates(await readAll(process.stdin), fmt.hexLen);
  const result = await inspectUpdates(updates, { cwd, patterns });
  const lines = formatResultReport(result, updates, { mode: 'pre-push' });
  process.stderr.write(`${lines.join('\n')}\n`); // Git shows a hook's stderr to the user; stdout is kept for the machine-readable audit
  return result.ok ? 0 : 1;
}

async function runAudit(args) {
  const cwd = process.cwd();
  const opts = parseAuditArgs(args);
  const commonDir = resolveCommonDir(cwd);
  const patterns = loadPatterns(commonDir);
  const fmt = objectFormat(cwd);
  const against = opts.against === null ? null : resolveRev(cwd, opts.against);
  const zero = '0'.repeat(fmt.hexLen);
  const updates = opts.tips.map((tip) => ({
    localRef: '(audit)',
    localSha: resolveRev(cwd, tip),
    remoteRef: opts.remoteRef,
    remoteSha: against ?? zero,
    deletion: false,
    rawLine: null,
  }));
  for (const u of updates) if (isZeroSha(u.localSha)) throw new GuardError('usage', 'a tip resolved to the null object');
  const result = await inspectUpdates(updates, { cwd, patterns });
  process.stdout.write(`${formatResultReport(result, updates, { mode: 'audit' }).join('\n')}\n`);
  return result.ok ? 0 : 1;
}

function runCheckPatterns() {
  const commonDir = resolveCommonDir(process.cwd());
  const p = loadPatterns(commonDir);
  process.stdout.write(
    [
      'privacy-guard: the patterns file is valid.',
      `  location : <git-common-dir>/${PATTERNS_DIR}/ (${p.file})`,
      `  patterns : ${String(p.patterns.length)}`,
      `  encodings: ${String(p.variants.length)} byte sequence(s) searched`,
      `  sha256   : ${p.digest}`,
      '  (the digest is an integrity check against accidental changes; it does not authenticate who wrote the file)',
      '',
    ].join('\n'),
  );
  return 0;
}

async function runInitPatterns(args) {
  const replace = args.includes('--replace');
  if (args.some((a) => a !== '--replace')) throw new GuardError('usage', 'init-patterns accepts only --replace');
  if (process.stdin.isTTY === true) throw new GuardError('usage', 'pipe the patterns (UTF-8, one per line) into init-patterns; they are never echoed');
  const text = (await readAll(process.stdin)).toString('utf8');
  const commonDir = resolveCommonDir(process.cwd());
  const p = writePatterns(commonDir, text, { replace });
  process.stdout.write(`privacy-guard: patterns file written (${String(p.patterns.length)} pattern(s), sha256 ${p.digest.slice(0, 12)}…). Nothing was echoed.\n`);
  return 0;
}

async function main(argv) {
  const [command, ...rest] = argv;
  try {
    let code;
    switch (command) {
      case 'pre-push':
        code = await runPrePush();
        break;
      case 'audit':
        code = await runAudit(rest);
        break;
      case 'check-patterns':
        code = runCheckPatterns();
        break;
      case 'init-patterns':
        code = await runInitPatterns(rest);
        break;
      default:
        usage(process.stderr);
        process.exitCode = 2;
        return;
    }
    process.exitCode = code; // the ONLY place where the exit code can become 0
  } catch (error) {
    if (error instanceof GuardError && error.code === 'usage') {
      process.stderr.write(`privacy-guard: ${error.message}.\n`);
      usage(process.stderr);
      process.exitCode = 2;
      return;
    }
    const mode = command === 'audit' ? 'audit' : command === 'pre-push' ? 'pre-push' : 'tool';
    process.stderr.write(`${formatErrorReport(error, { mode }).join('\n')}\n`);
    process.exitCode = 1;
  } finally {
    killAllChildren();
  }
}

await main(process.argv.slice(2));
