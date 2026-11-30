/**
 * The real operating-system side of embedded-shutdown.ts (FASE 19, block 5.3). Everything that touches the OS is here; the decisions are in the pure module.
 *
 * Validated on Windows only (PowerShell/CIM listing, `taskkill /PID n /F` WITHOUT /T, `pg_ctl stop -m fast`). The POSIX branch (`ps`) is covered by a parser test on a sample
 * of its output, not by an execution on Linux: it is unexecuted code until the remote CI runs it.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { keyOf, type ProcessInfo, type ShutdownOs } from './embedded-shutdown';

interface RunResult {
  readonly code: number | null;
  readonly stdout: string;
}

function run(file: string, args: readonly string[], env: NodeJS.ProcessEnv, timeoutMs = 60_000): Promise<RunResult> {
  return new Promise((resolve) => {
    execFile(file, [...args], { encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 26, env, timeout: timeoutMs }, (error, stdout) => {
      const code = error === null ? 0 : typeof (error as NodeJS.ErrnoException & { code?: unknown }).code === 'number' ? ((error as { code: number }).code) : null;
      resolve({ code, stdout: String(stdout) });
    });
  });
}

/** PowerShell/CIM listing as JSON, UTF-8 without BOM (so non-ASCII characters in a path survive), creation time in epoch milliseconds. */
const cimScript = (pid?: number): string =>
  `[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false; $ErrorActionPreference = 'Stop'; ` +
  `Get-CimInstance Win32_Process${pid === undefined ? '' : ` -Filter "ProcessId=${String(pid)}"`} | ` +
  `Select-Object ProcessId,ParentProcessId,Name,@{n='C';e={ if ($_.CreationDate) { [DateTimeOffset]::new($_.CreationDate).ToUnixTimeMilliseconds() } else { 0 } }},CommandLine | ConvertTo-Json -Compress`;

const stripImageSuffix = (name: string): string => name.replace(/\.exe$/i, '').toLowerCase();

export function parseCimJson(text: string): ProcessInfo[] {
  const clean = text.replace(/^\uFEFF/, '').trim();
  if (clean === '') return [];
  const parsed = JSON.parse(clean) as unknown;
  const items = Array.isArray(parsed) ? parsed : [parsed];
  return items.map((raw) => {
    const r = raw as { ProcessId: number; ParentProcessId: number; Name: string; C: number; CommandLine: string | null };
    return { pid: Number(r.ProcessId), ppid: Number(r.ParentProcessId), name: stripImageSuffix(String(r.Name)), created: Number(r.C), command: r.CommandLine ?? '' };
  });
}

/** `ps -axo pid=,ppid=,lstart=,comm=,args=` (second resolution: `lstart`). */
export function parsePsOutput(text: string): ProcessInfo[] {
  const out: ProcessInfo[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(\d+)\s+(\d+)\s+([A-Za-z]{3}\s+[A-Za-z]{3}\s+\d+\s+\d\d:\d\d:\d\d\s+\d{4})\s+(\S+)\s*(.*)$/.exec(line);
    if (m === null) continue;
    out.push({ pid: Number(m[1]), ppid: Number(m[2]), name: path.basename(m[4] ?? '').toLowerCase(), created: Date.parse(m[3] ?? ''), command: m[5] ?? '' });
  }
  return out;
}

async function bindFree(port: number, host: string): Promise<boolean | 'unsupported'> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', (error: NodeJS.ErrnoException) => resolve(error.code === 'EADDRNOTAVAIL' || error.code === 'EAFNOSUPPORT' ? 'unsupported' : false));
    server.once('listening', () => server.close(() => resolve(true)));
    server.listen(port, host);
  });
}

export interface RealOsOptions {
  readonly platform?: NodeJS.Platform;
  /** Environment for the helper processes (PowerShell, ps, taskkill, pg_ctl): the operating-system essentials only. */
  readonly env: NodeJS.ProcessEnv;
  readonly gracefulStop: () => Promise<{ readonly attempted: boolean; readonly detail: string }>;
  /** The guarded deletion (env-guard.removeDisposableDir in verify). */
  readonly removeDirectory: (dir: string) => void;
}

export function createRealShutdownOs(options: RealOsOptions): ShutdownOs {
  const windows = (options.platform ?? process.platform) === 'win32';

  async function query(pid?: number): Promise<ProcessInfo[]> {
    const result = windows
      ? await run('powershell', ['-NoProfile', '-NonInteractive', '-Command', cimScript(pid)], options.env)
      : await run('ps', pid === undefined ? ['-axo', 'pid=,ppid=,lstart=,comm=,args='] : ['-o', 'pid=,ppid=,lstart=,comm=,args=', '-p', String(pid)], options.env);
    const list = windows ? parseCimJson(result.stdout) : parsePsOutput(result.stdout);
    // An empty process table is impossible: it means the listing failed, and "nothing is running" must never be concluded from a failed listing.
    if (pid === undefined && list.length === 0) throw new Error('could not list the processes of the system (the listing returned nothing)');
    return list;
  }

  return {
    listProcesses: () => query(),
    requestGracefulStop: options.gracefulStop,
    async killExact(p) {
      const fresh = (await query(p.pid)).find((x) => x.pid === p.pid);
      if (fresh === undefined || keyOf(fresh) !== keyOf(p) || fresh.name !== p.name) return false;
      if (windows) return (await run('taskkill', ['/PID', String(p.pid), '/F'], options.env)).code === 0; // never /T
      try {
        process.kill(p.pid, 'SIGKILL');
        return true;
      } catch {
        return false;
      }
    },
    async portIsFree(port) {
      const v4 = await bindFree(port, '127.0.0.1');
      if (v4 !== true) return false;
      return (await bindFree(port, '::1')) !== false;
    },
    removeDirectory: options.removeDirectory,
    directoryExists: (dir) => existsSync(dir),
    createDirectoryExclusive(dir) {
      // UA-03: NOT recursive — with `recursive: true` mkdir does not fail on an existing path and would stop being an exclusive claim. Only EEXIST means "somebody else's"; every other error propagates.
      try {
        mkdirSync(dir);
        return 'created';
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') return 'exists';
        throw error;
      }
    },
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    timer(ms) {
      let handle: NodeJS.Timeout | undefined;
      const promise = new Promise<void>((resolve) => {
        handle = setTimeout(resolve, ms);
      });
      return { promise, cancel: () => clearTimeout(handle) };
    },
    now: () => Date.now(),
  };
}

/** Windows: `pg_ctl stop -m fast -w` — the postmaster waits for its backends and exits. A non-zero exit is reported, not thrown: the procedure verifies the processes itself. */
export function windowsGracefulStop(options: { pgCtl: string; dataDir: string; timeoutSeconds: number; env: NodeJS.ProcessEnv }): () => Promise<{ attempted: boolean; detail: string }> {
  return async () => {
    if (!existsSync(options.pgCtl)) return { attempted: false, detail: 'pg_ctl.exe was not found next to the embedded postgres binary' };
    const r = await run(options.pgCtl, ['stop', '-D', options.dataDir, '-m', 'fast', '-w', '-t', String(options.timeoutSeconds)], options.env, (options.timeoutSeconds + 10) * 1000);
    return { attempted: true, detail: `pg_ctl stop -m fast exited with ${r.code === null ? 'no code' : String(r.code)}` };
  };
}

/** The `pg_ctl.exe` shipped by the embedded Windows package (the library itself never uses it). Undefined where the package is not the Windows one. */
export async function resolveEmbeddedPgCtl(): Promise<string | undefined> {
  try {
    const entry = fileURLToPath((import.meta as unknown as { resolve(specifier: string): string }).resolve('embedded-postgres'));
    const windowsPackage = createRequire(entry).resolve('@embedded-postgres/windows-x64');
    const module = (await import(pathToFileURL(windowsPackage).href)) as { pg_ctl?: unknown };
    return typeof module.pg_ctl === 'string' ? module.pg_ctl : undefined;
  } catch {
    return undefined;
  }
}

/** Keys (pid|created) of every process that exists now: the baseline taken BEFORE the server is initialised. */
export async function snapshotKeys(os: Pick<ShutdownOs, 'listProcesses'>): Promise<Set<string>> {
  return new Set((await os.listProcesses()).map(keyOf));
}
