import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import {
  assertDevTarget,
  assertLoopbackPortsFree,
  assertNoPreexistingTestingDir,
  assertPortFree,
  assertServerDataDirectory,
  assertTestingTarget,
  classifyDataDir,
  DEFAULT_TESTING_PORT,
  devInitializedMarker,
  devInitializingMarker,
  EnvironmentGuardError,
  F19_ISOLATED_SERVER_PORT,
  PERSISTENT_MARKER,
  PROTECTED_PORTS,
  realDirProbe,
  removeDisposableDir,
  resolveDevDataDir,
  type DirProbe,
  type PortProbe,
  type PortProbeResult,
} from './env-guard';

const root = mkdtempSync(path.join(tmpdir(), 'pgv-guard-'));
after(() => rmSync(root, { recursive: true, force: true }));
const dev = path.join(root, 'scratchpad', '.dev-pgdata');
const verify = path.join(root, 'tools', '.verify-pgdata');
const target = (over: Partial<{ port: number; dataDir: string; dbName: string }> = {}) => ({ port: DEFAULT_TESTING_PORT, dataDir: verify, dbName: 'saas_inventory_verify', ...over });

describe('assertTestingTarget', () => {
  it('accepts the disposable testing target', () => {
    assert.doesNotThrow(() => assertTestingTarget(target(), dev));
  });
  it('rejects every protected port, including the development one', () => {
    for (const port of PROTECTED_PORTS) assert.throws(() => assertTestingTarget(target({ port }), dev), EnvironmentGuardError);
  });
  it('rejects a database that is not a testing database', () => {
    for (const dbName of ['saas_inventory_dev', 'saas_inventory', 'postgres', 'saas_inventory_verify; drop']) {
      assert.throws(() => assertTestingTarget(target({ dbName }), dev), EnvironmentGuardError);
    }
  });
  it('rejects the development data directory and anything inside or around it', () => {
    for (const dataDir of [dev, path.join(dev, '.verify-pgdata'), path.join(root, 'scratchpad')]) {
      assert.throws(() => assertTestingTarget(target({ dataDir }), dev), EnvironmentGuardError);
    }
  });
  it('rejects a directory that is not named like the disposable one, whatever its location', () => {
    assert.throws(() => assertTestingTarget(target({ dataDir: path.join(root, 'tools', 'pgdata') }), dev), EnvironmentGuardError);
  });
  it('rejects a directory marked as persistent', () => {
    mkdirSync(verify, { recursive: true });
    writeFileSync(path.join(verify, PERSISTENT_MARKER), '');
    assert.throws(() => assertTestingTarget(target(), dev), EnvironmentGuardError);
    rmSync(verify, { recursive: true, force: true });
  });
});

describe('removeDisposableDir', () => {
  it('removes the disposable directory and reports it', () => {
    mkdirSync(verify, { recursive: true });
    writeFileSync(path.join(verify, 'PG_VERSION'), '18');
    assert.equal(removeDisposableDir(verify, dev), true);
    assert.equal(existsSync(verify), false);
    assert.equal(removeDisposableDir(verify, dev), false);
  });
  it('never removes the development directory, even if it looks right', () => {
    mkdirSync(dev, { recursive: true });
    writeFileSync(path.join(dev, 'PG_VERSION'), '18');
    assert.throws(() => removeDisposableDir(dev, dev), EnvironmentGuardError);
    assert.equal(existsSync(path.join(dev, 'PG_VERSION')), true);
  });
  it('never removes a directory named like the disposable one when it lies inside the development directory', () => {
    const inside = path.join(dev, '.verify-pgdata');
    mkdirSync(inside, { recursive: true });
    assert.throws(() => removeDisposableDir(inside, dev), EnvironmentGuardError);
    assert.equal(existsSync(inside), true);
  });
  it('refuses a marked directory and an arbitrary name', () => {
    const marked = path.join(root, 'x', '.verify-pgdata');
    mkdirSync(marked, { recursive: true });
    writeFileSync(path.join(marked, PERSISTENT_MARKER), '');
    assert.throws(() => removeDisposableDir(marked, dev), EnvironmentGuardError);
    assert.throws(() => removeDisposableDir(path.join(root, 'x'), dev), EnvironmentGuardError);
    assert.equal(existsSync(marked), true);
  });
});

describe('classifyDataDir / resolveDevDataDir', () => {
  it('tells missing, empty, postgres and unknown directories apart', () => {
    const base = path.join(root, 'classify');
    assert.equal(classifyDataDir(path.join(base, 'a')), 'missing');
    mkdirSync(path.join(base, 'b'), { recursive: true });
    assert.equal(classifyDataDir(path.join(base, 'b')), 'empty');
    mkdirSync(path.join(base, 'c'), { recursive: true });
    writeFileSync(path.join(base, 'c', 'PG_VERSION'), '18');
    assert.equal(classifyDataDir(path.join(base, 'c')), 'postgres');
    mkdirSync(path.join(base, 'd'), { recursive: true });
    writeFileSync(path.join(base, 'd', 'notes.txt'), 'x');
    assert.equal(classifyDataDir(path.join(base, 'd')), 'unknown');
  });
  it('defaults to scratchpad/.dev-pgdata and honours DEV_PGDATA_DIR', () => {
    assert.equal(resolveDevDataDir('/repo', {}), path.join('/repo', 'scratchpad', '.dev-pgdata'));
    assert.equal(resolveDevDataDir('/repo', { DEV_PGDATA_DIR: path.join(root, 'elsewhere') }), path.join(root, 'elsewhere'));
  });
});

describe('assertPortFree', () => {
  it('accepts a free port and rejects a busy one without touching anything', async () => {
    const server = net.createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const busy = (server.address() as net.AddressInfo).port;
    await assert.rejects(assertPortFree(busy), EnvironmentGuardError);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await assert.doesNotReject(assertPortFree(busy));
  });
});

describe('assertNoPreexistingTestingDir (A1: embedded mode refuses any pre-existing disposable data directory)', () => {
  const fresh = (name: string): string => path.join(root, 'a1', name, '.verify-pgdata');
  const FORBIDDEN_ADVICE = [/test:db:reset/i, /\brm\b/i, /remove it/i, /delete it/i, /\bkill\b/i, /terminate/i, /taskkill/i, /Remove-Item/i];

  it('an absent directory passes (real lstat probe on a path that does not exist)', () => {
    assert.doesNotThrow(() => assertNoPreexistingTestingDir(fresh('absent')));
  });

  it('a pre-existing directory is refused, names its absolute path, says nothing was started, stopped or deleted, and is left exactly as it was', () => {
    const dir = fresh('dir');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'PG_VERSION'), '18');
    assert.throws(
      () => assertNoPreexistingTestingDir(dir),
      (error: unknown) => {
        assert.ok(error instanceof EnvironmentGuardError);
        assert.ok(error.message.includes(path.resolve(dir)));
        assert.match(error.message, /already exists/);
        assert.match(error.message, /never deletes or reuses an existing one/);
        assert.match(error.message, /Nothing was started, stopped or deleted/);
        assert.match(error.message, /ownership and all listeners/);
        for (const advice of FORBIDDEN_ADVICE) assert.ok(!advice.test(error.message), `the message must not recommend a recovery action (${String(advice)})`);
        return true;
      },
    );
    assert.equal(existsSync(dir), true, 'the guard deletes nothing');
    assert.equal(readFileSync(path.join(dir, 'PG_VERSION'), 'utf8'), '18');
  });

  it('a FILE with that name is refused too', () => {
    const file = fresh('file');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, 'not a directory');
    assert.throws(() => assertNoPreexistingTestingDir(file), EnvironmentGuardError);
    assert.equal(readFileSync(file, 'utf8'), 'not a directory');
  });

  it('a BROKEN symbolic link with that name is refused (lstat, not exists) — skipped when the platform will not create one', (t) => {
    const link = fresh('link');
    mkdirSync(path.dirname(link), { recursive: true });
    try {
      symlinkSync(path.join(root, 'a1', 'link', 'does-not-exist-target'), link, 'junction');
    } catch {
      try {
        symlinkSync(path.join(root, 'a1', 'link', 'does-not-exist-target'), link);
      } catch {
        t.skip('this environment cannot create a symbolic link');
        return;
      }
    }
    assert.equal(existsSync(link), false, 'precondition: the link is broken, so exists() says false');
    assert.equal(realDirProbe(link), 'present');
    assert.throws(() => assertNoPreexistingTestingDir(link), EnvironmentGuardError);
  });

  it('a state that cannot be determined is refused, with its own wording and without recommending anything', () => {
    const unknown: DirProbe = () => 'unknown';
    assert.throws(
      () => assertNoPreexistingTestingDir(fresh('unknown'), unknown),
      (error: unknown) => {
        assert.ok(error instanceof EnvironmentGuardError);
        assert.match(error.message, /could not be determined/);
        assert.match(error.message, /Nothing was started, stopped or deleted/);
        for (const advice of FORBIDDEN_ADVICE) assert.ok(!advice.test(error.message));
        return true;
      },
    );
  });

  it('the probe decides: absent passes, present and unknown throw', () => {
    const results: Array<['absent' | 'present' | 'unknown', boolean]> = [['absent', false], ['present', true], ['unknown', true]];
    for (const [state, throws] of results) {
      const probe: DirProbe = () => state;
      if (throws) assert.throws(() => assertNoPreexistingTestingDir(fresh('probe'), probe), EnvironmentGuardError);
      else assert.doesNotThrow(() => assertNoPreexistingTestingDir(fresh('probe'), probe));
    }
  });
});

describe('assertLoopbackPortsFree (A1: both loopback families are probed; fake probes, no socket is opened)', () => {
  function recording(results: Partial<Record<'127.0.0.1' | '::1', PortProbeResult>>): { probe: PortProbe; calls: string[] } {
    const calls: string[] = [];
    const probe: PortProbe = (host, port) => {
      calls.push(`${host}:${String(port)}`);
      return Promise.resolve(results[host] ?? 'free');
    };
    return { probe, calls };
  }

  it('passes when IPv4 and IPv6 are free, and BOTH probes ran, for that port', async () => {
    const { probe, calls } = recording({ '127.0.0.1': 'free', '::1': 'free' });
    await assert.doesNotReject(assertLoopbackPortsFree(55450, probe));
    assert.deepEqual(calls, ['127.0.0.1:55450', '::1:55450']);
  });

  it('passes when IPv6 is not supported by the machine', async () => {
    const { probe, calls } = recording({ '127.0.0.1': 'free', '::1': 'unsupported' });
    await assert.doesNotReject(assertLoopbackPortsFree(55450, probe));
    assert.equal(calls.length, 2);
  });

  it('refuses a busy IPv4 port, and still probes IPv6', async () => {
    const { probe, calls } = recording({ '127.0.0.1': 'busy', '::1': 'free' });
    await assert.rejects(assertLoopbackPortsFree(55450, probe), EnvironmentGuardError);
    assert.equal(calls.length, 2, 'the second probe is not skipped because the first failed');
  });

  it('refuses a busy IPv6 port', async () => {
    const { probe } = recording({ '127.0.0.1': 'free', '::1': 'busy' });
    await assert.rejects(assertLoopbackPortsFree(55450, probe), EnvironmentGuardError);
  });

  it('refuses when IPv4 cannot be probed at all ("unsupported" is acceptable only for IPv6)', async () => {
    const { probe } = recording({ '127.0.0.1': 'unsupported', '::1': 'free' });
    await assert.rejects(assertLoopbackPortsFree(55450, probe), EnvironmentGuardError);
  });

  it('the message names the port and what each family answered, and recommends no recovery action', async () => {
    const { probe } = recording({ '127.0.0.1': 'busy', '::1': 'busy' });
    await assert.rejects(assertLoopbackPortsFree(55450, probe), (error: unknown) => {
      assert.ok(error instanceof EnvironmentGuardError);
      assert.match(error.message, /55450/);
      assert.match(error.message, /127\.0\.0\.1: busy/);
      assert.match(error.message, /::1: busy/);
      assert.match(error.message, /Nothing was started, stopped or deleted/);
      assert.ok(!/test:db:reset|kill|terminate|taskkill/i.test(error.message));
      return true;
    });
  });
});

describe('development markers protect a directory from the testing side', () => {
  it('refuses to treat as disposable, or delete, a directory a development marker points to', () => {
    const marked = path.join(root, 'm', '.verify-pgdata');
    mkdirSync(marked, { recursive: true });
    for (const marker of [devInitializingMarker(marked), devInitializedMarker(marked)]) {
      writeFileSync(marker, '{}');
      assert.throws(() => assertTestingTarget(target({ dataDir: marked }), dev), EnvironmentGuardError);
      assert.throws(() => removeDisposableDir(marked, dev), EnvironmentGuardError);
      assert.equal(existsSync(marked), true);
      rmSync(marker, { force: true });
    }
    assert.equal(removeDisposableDir(marked, dev), true);
  });
});

describe('assertDevTarget', () => {
  it('accepts a normal development target', () => {
    assert.doesNotThrow(() => assertDevTarget(dev, 55432));
  });
  it('rejects the testing directory name and the default testing port', () => {
    assert.throws(() => assertDevTarget(verify, 55432), EnvironmentGuardError);
    assert.throws(() => assertDevTarget(dev, DEFAULT_TESTING_PORT), EnvironmentGuardError);
    assert.throws(() => assertDevTarget(dev, 80), EnvironmentGuardError);
  });
});

describe('assertServerDataDirectory', () => {
  it('accepts the same directory in the spellings PostgreSQL and Node use', () => {
    assert.doesNotThrow(() => assertServerDataDirectory(dev.replaceAll('\\', '/'), dev));
    assert.doesNotThrow(() => assertServerDataDirectory(dev, dev));
  });
  it('rejects a server that owns a different directory, or none', () => {
    assert.throws(() => assertServerDataDirectory(path.join(root, 'other'), dev), EnvironmentGuardError);
    assert.throws(() => assertServerDataDirectory('', dev), EnvironmentGuardError);
  });
});

describe('the isolated FASE 19 server (127.0.0.1:55460) is a protected destination for pg-verify', () => {
  it('55460 is named explicitly in PROTECTED_PORTS and is not the default testing port', () => {
    assert.equal(F19_ISOLATED_SERVER_PORT, 55460);
    assert.ok(PROTECTED_PORTS.includes(55460));
    assert.ok(!PROTECTED_PORTS.includes(DEFAULT_TESTING_PORT), 'pg-verify keeps its own default disposable port');
  });

  it('assertTestingTarget refuses 55460 for any database name', () => {
    for (const dbName of ['saas_inventory_verify', 'saas_inventory_test', 'saas_inventory_test_f19']) {
      assert.throws(() => assertTestingTarget(target({ port: 55460, dbName }), dev), EnvironmentGuardError);
    }
  });

  it('the habitual testing target is still accepted', () => {
    assert.doesNotThrow(() => assertTestingTarget(target({ port: DEFAULT_TESTING_PORT }), dev));
  });

  it('PG_VERIFY_SERVER_URL is checked against the protected ports before pg-verify opens any connection to it', () => {
    const source = readFileSync(new URL('./verify-real-postgres.ts', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    const start = source.indexOf('async function startAttached()');
    const body = source.slice(start, source.indexOf('let failures', start));
    assert.ok(start > -1 && body.length > 0, 'startAttached not found');
    const protectedCheck = body.indexOf('PROTECTED_PORTS.includes(PORT)');
    assert.ok(protectedCheck > -1, 'startAttached does not check the protected ports');
    assert.ok(protectedCheck < body.indexOf('postgres('), 'the protected-port check must come before the first connection');
    // the attached port is the one in the URL, and main() also passes it through assertTestingTarget
    assert.match(source, /assertTestingTarget\(\{ port: PORT, dataDir: DATA_DIR, dbName: DB_NAME \}, DEV_DATA_DIR\)/);
  });
});
