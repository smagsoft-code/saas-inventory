import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { postgresBinaryEnv } from './child-env';
import { EmbeddedShutdownError, keyOf, shutdownAndRemove, type ProcessInfo, type ShutdownPlan } from './embedded-shutdown';
import { createRealShutdownOs, parseCimJson, parsePsOutput, snapshotKeys } from './embedded-shutdown-os';

/**
 * The shutdown procedure and its operating-system adapter against REAL processes — but no PostgreSQL: a small Node program plays the postmaster (it listens on a real port picked by the OS
 * and starts a child), another one is an innocent bystander that must survive. Every process a test starts is ended by that test, by PID, in `finally`.
 * Validated on Windows. The POSIX branch of the adapter (`ps`, SIGKILL) is exercised by the same tests but has NOT been run on Linux yet.
 */
const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'pgv-shutdown-')));
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }));
const TEST_TIMEOUT = 120_000;
const env = postgresBinaryEnv();

const FAKE_POSTMASTER = `
import { spawn } from 'node:child_process';
import net from 'node:net';
const [, script, dataDir, role, behavior] = process.argv;
if (role === 'child') {
  setInterval(() => {}, 1000);
} else {
  const server = net.createServer(() => {});
  server.listen(0, '127.0.0.1', () => {
    // detached: on Windows libuv puts a non-detached child in a job object that is closed (and its processes killed) when the parent dies; the stubborn child must outlive it
    const child = spawn(process.execPath, [script, dataDir, 'child', behavior], { stdio: 'ignore', detached: true, windowsHide: true });
    console.log(JSON.stringify({ port: server.address().port, child: child.pid }));
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (data) => {
      if (!String(data).includes('quit')) return;
      server.close();
      if (behavior !== 'stubborn') { try { child.kill(); } catch {} }
      setTimeout(() => process.exit(0), 50);
    });
  });
}
`;
const scriptPath = path.join(root, 'fake-postmaster.mjs');
writeFileSync(scriptPath, FAKE_POSTMASTER);

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
};
const forceEnd = (pid: number | undefined): void => {
  if (pid === undefined) return;
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // already gone
  }
};
async function until(condition: () => boolean, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (condition()) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return condition();
}

interface Fake {
  readonly child: ChildProcess;
  readonly pid: number;
  readonly childPid: number;
  readonly port: number;
  readonly dataDir: string;
}
async function startFake(behavior: 'normal' | 'stubborn'): Promise<Fake> {
  const dataDir = path.join(root, `data-${behavior}-${String(Date.now())}`, '.verify-pgdata');
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(path.join(dataDir, 'PG_VERSION'), '18');
  const child = spawn(process.execPath, [scriptPath, dataDir, 'postmaster', behavior], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  const line = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('the fake postmaster did not report in time')), 20_000);
    child.stdout?.once('data', (chunk: Buffer) => {
      clearTimeout(timer);
      resolve(chunk.toString('utf8'));
    });
    child.once('error', reject);
  });
  const info = JSON.parse(line.split('\n')[0] ?? '{}') as { port: number; child: number };
  return { child, pid: child.pid ?? 0, childPid: info.child, port: info.port, dataDir };
}
/** A process that names a directory on its command line but is not the "server": a shell sleeping for a while (its image name is cmd / sh, never the fake server's "node"). */
function holderOf(dir: string): ChildProcess {
  return process.platform === 'win32'
    ? spawn('cmd.exe', ['/d', '/c', `ping -n 40 127.0.0.1 >nul & rem "${dir}"`], { stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true })
    : spawn('sh', ['-c', 'sleep 40', dir], { stdio: 'ignore' });
}
function bystander(extraArg?: string): ChildProcess {
  return spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', ...(extraArg === undefined ? [] : [extraArg])], { stdio: 'ignore', windowsHide: true });
}

function osFor(fake: Fake, over: { removeDirectory?: (dir: string) => void } = {}): ReturnType<typeof createRealShutdownOs> {
  return createRealShutdownOs({
    env,
    gracefulStop: async () => {
      fake.child.stdin?.write('quit\n');
      return { attempted: true, detail: 'sent quit to the fake postmaster' };
    },
    removeDirectory: over.removeDirectory ?? ((dir) => rmSync(dir, { recursive: true, force: true })),
  });
}
async function planFor(fake: Fake, baseline: ReadonlySet<string>, over: Partial<ShutdownPlan> = {}): Promise<ShutdownPlan> {
  const os = createRealShutdownOs({ env, gracefulStop: async () => ({ attempted: false, detail: '' }), removeDirectory: () => undefined });
  const rootInfo = (await os.listProcesses()).find((p) => p.pid === fake.pid);
  return {
    rootPid: fake.pid,
    rootCreated: rootInfo?.created,
    dataDir: fake.dataDir,
    port: fake.port,
    baseline,
    processName: 'node',
    gracefulTimeoutMs: 4_000,
    killTimeoutMs: 8_000,
    portTimeoutMs: 3_000,
    pollMs: 300,
    removeAttempts: 2,
    ...over,
  };
}

describe('shutdownAndRemove against real processes', () => {
  it('clean path: the "server" and its child end, the port is released, the directory is removed — and an innocent bystander survives', { timeout: TEST_TIMEOUT }, async () => {
    const base = createRealShutdownOs({ env, gracefulStop: async () => ({ attempted: false, detail: '' }), removeDirectory: () => undefined });
    const baseline = await snapshotKeys(base);
    const other = bystander();
    const fake = await startFake('normal');
    try {
      const plan = await planFor(fake, baseline);
      const report = await shutdownAndRemove(plan, osFor(fake));
      assert.equal(report.removed, true);
      assert.deepEqual(report.endedByPid, [], 'a graceful stop was enough: nothing had to be ended');
      assert.equal(existsSync(fake.dataDir), false, 'the directory is gone');
      assert.equal(isAlive(fake.pid), false);
      assert.equal(isAlive(fake.childPid), false);
      assert.equal(await createRealShutdownOs({ env, gracefulStop: async () => ({ attempted: false, detail: '' }), removeDirectory: () => undefined }).portIsFree(fake.port), true, 'the port is free');
      assert.equal(isAlive(other.pid ?? 0), true, 'the bystander was not touched');
    } finally {
      forceEnd(fake.pid);
      forceEnd(fake.childPid);
      forceEnd(other.pid);
    }
  });

  it('a descendant that outlives its parent is ended individually, and the bystander is still not touched', { timeout: TEST_TIMEOUT }, async () => {
    const base = createRealShutdownOs({ env, gracefulStop: async () => ({ attempted: false, detail: '' }), removeDirectory: () => undefined });
    const baseline = await snapshotKeys(base);
    const other = bystander();
    const fake = await startFake('stubborn');
    try {
      const plan = await planFor(fake, baseline);
      const report = await shutdownAndRemove(plan, osFor(fake));
      assert.equal(report.removed, true);
      assert.equal(report.drainedGracefully, false, 'the child did not leave on its own');
      assert.equal(report.endedByPid.length, 1);
      assert.match(report.endedByPid[0] ?? '', new RegExp(`#${String(fake.childPid)}\\b`));
      assert.equal(isAlive(fake.childPid), false);
      assert.equal(existsSync(fake.dataDir), false);
      assert.equal(isAlive(other.pid ?? 0), true, 'the bystander was not touched');
    } finally {
      forceEnd(fake.pid);
      forceEnd(fake.childPid);
      forceEnd(other.pid);
    }
  });

  it('a process that is not ours but names the directory: DIRECTORY_IN_USE, nothing ended, the directory kept', { timeout: TEST_TIMEOUT }, async () => {
    const base = createRealShutdownOs({ env, gracefulStop: async () => ({ attempted: false, detail: '' }), removeDirectory: () => undefined });
    const baseline = await snapshotKeys(base);
    const fake = await startFake('normal');
    const holder = holderOf(fake.dataDir); // keeps "the directory" on its command line, like an editor or a scanner would; it is not a "node" process, so it is not ours
    try {
      const plan = await planFor(fake, baseline);
      await assert.rejects(shutdownAndRemove(plan, osFor(fake)), (e: unknown) => e instanceof EmbeddedShutdownError && e.code === 'DIRECTORY_IN_USE' && e.details.some((d) => d.includes(`#${String(holder.pid)}`)));
      assert.equal(existsSync(fake.dataDir), true, 'the directory was kept');
      assert.equal(isAlive(holder.pid ?? 0), true, 'the holder was not ended');
    } finally {
      forceEnd(fake.pid);
      forceEnd(fake.childPid);
      forceEnd(holder.pid);
    }
  });

  it('a port that stays occupied after the stop: PORT_BUSY, the directory kept', { timeout: TEST_TIMEOUT }, async () => {
    const base = createRealShutdownOs({ env, gracefulStop: async () => ({ attempted: false, detail: '' }), removeDirectory: () => undefined });
    const baseline = await snapshotKeys(base);
    const fake = await startFake('normal');
    // somebody else takes the "server's" port as soon as it is released
    const squatter = net.createServer();
    try {
      const plan = await planFor(fake, baseline, { portTimeoutMs: 2_000 });
      const os = osFor(fake);
      const original = os.requestGracefulStop;
      const withSquatter = { ...os, requestGracefulStop: async () => {
        const outcome = await original();
        await until(() => !isAlive(fake.pid), 10_000);
        await new Promise<void>((resolve, reject) => { squatter.once('error', reject); squatter.listen(fake.port, '127.0.0.1', resolve); });
        return outcome;
      } };
      await assert.rejects(shutdownAndRemove(plan, withSquatter), (e: unknown) => e instanceof EmbeddedShutdownError && e.code === 'PORT_BUSY');
      assert.equal(existsSync(fake.dataDir), true);
    } finally {
      squatter.close();
      forceEnd(fake.pid);
      forceEnd(fake.childPid);
    }
  });

  it('a deletion that fails: REMOVE_FAILED, the directory is still there', { timeout: TEST_TIMEOUT }, async () => {
    const base = createRealShutdownOs({ env, gracefulStop: async () => ({ attempted: false, detail: '' }), removeDirectory: () => undefined });
    const baseline = await snapshotKeys(base);
    const fake = await startFake('normal');
    try {
      const plan = await planFor(fake, baseline);
      const os = osFor(fake, { removeDirectory: () => { throw new Error('EBUSY: resource busy or locked'); } });
      await assert.rejects(shutdownAndRemove(plan, os), (e: unknown) => e instanceof EmbeddedShutdownError && e.code === 'REMOVE_FAILED' && /EBUSY/.test(e.message));
      assert.equal(existsSync(fake.dataDir), true);
    } finally {
      forceEnd(fake.pid);
      forceEnd(fake.childPid);
    }
  });
});

describe('the operating-system adapter', () => {
  const os = createRealShutdownOs({ env, gracefulStop: async () => ({ attempted: false, detail: '' }), removeDirectory: () => undefined });

  it('lists the processes with the minimal environment (no PowerShell/ps surprises): this very process is in the list, with a plausible creation time and path-safe text', { timeout: TEST_TIMEOUT }, async () => {
    const list = await os.listProcesses();
    const me = list.find((p) => p.pid === process.pid);
    assert.ok(list.length > 10);
    assert.ok(me !== undefined, 'the current process is listed');
    assert.equal(me.name, 'node');
    assert.ok(me.created > Date.now() - 7 * 24 * 3600 * 1000 && me.created <= Date.now(), `creation time ${String(me.created)} is not plausible`);
    assert.ok(!me.command.includes('\uFFFD'), 'no replacement characters: UTF-8 survived the pipe');
  });

  it('killExact ends exactly the process whose PID + creation time + name match, and REFUSES one that does not match (a stale or reused identity)', { timeout: TEST_TIMEOUT }, async () => {
    const victim = bystander();
    try {
      await until(() => isAlive(victim.pid ?? 0), 5_000);
      const info = (await os.listProcesses()).find((p) => p.pid === victim.pid) as ProcessInfo;
      assert.ok(info !== undefined);
      assert.equal(await os.killExact({ ...info, created: info.created + 1 }), false, 'wrong creation time: refused');
      assert.equal(await os.killExact({ ...info, name: 'postgres' }), false, 'wrong name: refused');
      assert.equal(isAlive(victim.pid ?? 0), true, 'still alive after the refusals');
      assert.equal(await os.killExact(info), true);
      assert.equal(await until(() => !isAlive(victim.pid ?? 0), 10_000), true);
    } finally {
      forceEnd(victim.pid);
    }
  });

  it('killExact NEVER takes a tree: ending a parent leaves its child alive (this is what taskkill /T would have taken)', { timeout: TEST_TIMEOUT }, async () => {
    const parent = spawn(process.execPath, ['-e', "const c = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', detached: true, windowsHide: true }); console.log(c.pid); setInterval(() => {}, 1000);"], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    let childPid = 0;
    try {
      childPid = Number(await new Promise<string>((resolve) => parent.stdout?.once('data', (d: Buffer) => resolve(d.toString('utf8').trim()))));
      assert.ok(childPid > 0);
      const list = await os.listProcesses();
      const parentInfo = list.find((p) => p.pid === parent.pid) as ProcessInfo;
      assert.equal(await os.killExact(parentInfo), true);
      assert.equal(await until(() => !isAlive(parent.pid ?? 0), 10_000), true);
      assert.equal(isAlive(childPid), true, 'the child survived: no tree was taken');
      const childInfo = (await os.listProcesses()).find((p) => p.pid === childPid) as ProcessInfo;
      assert.equal(await os.killExact(childInfo), true);
    } finally {
      forceEnd(parent.pid);
      forceEnd(childPid);
    }
  });

  it('a listing that comes back empty is an error, never "nothing is running"', async () => {
    const broken = createRealShutdownOs({ env: { PATH: '' }, platform: process.platform, gracefulStop: async () => ({ attempted: false, detail: '' }), removeDirectory: () => undefined });
    await assert.rejects(broken.listProcesses(), /could not list/);
  });

  it('timer(): a cancelled timer leaves nothing pending and never fires', async () => {
    const t = os.timer(50);
    t.cancel();
    let fired = false;
    void t.promise.then(() => { fired = true; });
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(fired, false);
  });
});

describe('the parsers of the two listings (static: sample text, no process is started)', () => {
  it('PowerShell/CIM JSON: one object or an array, with BOM, without a command line, with a .exe suffix and non-ASCII paths', () => {
    const one = parseCimJson('\uFEFF{"ProcessId":10,"ParentProcessId":4,"Name":"Postgres.EXE","C":1700000000000,"CommandLine":"\\"C:\\\\Users\\\\Ñandú\\\\x\\\\postgres.exe\\" -D C:\\\\Users\\\\Ñandú\\\\d -p 5"}');
    assert.deepEqual(one.map((p) => [p.pid, p.ppid, p.name, p.created]), [[10, 4, 'postgres', 1_700_000_000_000]]);
    assert.ok(one[0]?.command.includes('Ñandú'));
    const many = parseCimJson('[{"ProcessId":1,"ParentProcessId":0,"Name":"System","C":0,"CommandLine":null},{"ProcessId":2,"ParentProcessId":1,"Name":"node.exe","C":5,"CommandLine":"node a"}]');
    assert.equal(many.length, 2);
    assert.equal(many[0]?.command, '');
    assert.deepEqual(parseCimJson('  '), []);
  });

  it('ps output (POSIX): pid, ppid, lstart, comm and args', () => {
    const sample = ['    1     0 Mon Nov  2 07:31:28 2026 systemd         /sbin/init splash', ' 4242  4000 Mon Nov  2 12:34:53 2026 postgres        /usr/lib/postgresql/16/bin/postgres -D /tmp/x/data -p 55481', 'garbage line'].join('\n');
    const list = parsePsOutput(sample);
    assert.equal(list.length, 2);
    assert.equal(list[1]?.pid, 4242);
    assert.equal(list[1]?.ppid, 4000);
    assert.equal(list[1]?.name, 'postgres');
    assert.ok(list[1]?.command.includes('-D /tmp/x/data'));
    assert.ok(Number.isFinite(list[1]?.created ?? Number.NaN));
  });

  it('keyOf joins PID and creation time (a reused PID has another key)', () => {
    assert.notEqual(keyOf({ pid: 7, created: 1 }), keyOf({ pid: 7, created: 2 }));
  });
});
