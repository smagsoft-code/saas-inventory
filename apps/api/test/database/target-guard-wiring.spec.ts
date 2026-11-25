import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, relative, resolve, dirname, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONNECTION_VARIABLE_TO_TEST_VARIABLE } from './target-guard';

/**
 * Static wiring audit for the destination guard (FASE 19, PG-VERIFY-FULL-RUN). It reads source files only — no environment, no
 * connection — and fails the moment a change adds a way to reach a database that does not go through `target-guard.ts`.
 * Written but NOT executed when it was added: pnpm --filter @saas-inventory/api test -- test/database/target-guard-wiring.spec.ts
 */
const API_ROOT = join(__dirname, '..', '..');
const TEST_ROOT = join(API_ROOT, 'test');
const read = (file: string): string => readFileSync(file, 'utf8');
const rel = (file: string): string => relative(API_ROOT, file).split(sep).join('/');

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(join(dir, e.name))) : e.name.endsWith('.ts') ? [join(dir, e.name)] : [],
  );
}

/** Drops whole-line and trailing `//` comments and block comments, so prose that mentions a function does not count as a call. */
function code(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

const GUARD_FILES = new Set(['test/database/target-guard.ts', 'test/database/target-guard.spec.ts', 'test/database/target-guard-wiring.spec.ts']);
const testFiles = walk(TEST_ROOT).filter((f) => !f.includes(`${sep}migration-harness${sep}`) && !GUARD_FILES.has(rel(f)));

describe('helpers.ts — every connection and every destructive step is guarded', () => {
  const helpers = code(read(join(TEST_ROOT, 'database', 'helpers.ts')));
  const functions = helpers.split(/\n(?=(?:export )?(?:async )?function )/).filter((chunk) => /^(?:export )?(?:async )?function /.test(chunk));
  const nameOf = (chunk: string): string => /function (\w+)/.exec(chunk)?.[1] ?? '?';

  it('finds the functions', () => {
    expect(functions.map(nameOf)).toEqual(
      expect.arrayContaining(['dropEverything', 'runMigrations', 'resetAndMigrate', 'getMigratorDb', 'getAppTenantClient']),
    );
  });

  it('every function that opens a postgres client calls assertDestination() before the first postgres( call', () => {
    const offenders: string[] = [];
    for (const fn of functions) {
      const open = fn.indexOf('postgres(');
      if (open === -1) continue;
      const guard = fn.indexOf('assertDestination();');
      if (guard === -1 || guard > open) offenders.push(nameOf(fn));
    }
    expect(offenders).toEqual([]);
  });

  it('every exported URL getter calls assertDestination()', () => {
    const getters = functions.filter((fn) => /function get\w+DatabaseUrl\(/.test(fn));
    expect(getters.length).toBeGreaterThanOrEqual(4);
    for (const fn of getters) expect(fn, nameOf(fn)).toContain('assertDestination();');
  });

  it('resetAndMigrate() and dropEverything() start with the guard, before any other statement', () => {
    for (const name of ['resetAndMigrate', 'dropEverything']) {
      const fn = functions.find((f) => nameOf(f) === name);
      expect(fn, name).toBeDefined();
      const firstStatement = (fn ?? '').split('\n').slice(1).find((line) => line.trim() !== '');
      expect(firstStatement?.trim().startsWith('assertDestination();'), `${name}: first statement`).toBe(true);
    }
  });

  it('every step of the destructive path calls assertResetAllowed() right after assertDestination(), before any connection', () => {
    const destructive = [
      'resetAndMigrate',
      'dropEverything',
      'runMigrations',
      'bootstrapAppTenantPassword',
      'bootstrapAppPlatformPassword',
      'bootstrapAppPublicResolverPassword',
      'bootstrapAppImportWorkerPassword',
      'bootstrapAppEventProcessorPassword',
    ];
    for (const name of destructive) {
      const fn = functions.find((f) => nameOf(f) === name);
      expect(fn, name).toBeDefined();
      const statements = (fn ?? '').split('\n').slice(1).map((line) => line.trim()).filter((line) => line !== '');
      expect(statements[0]?.startsWith('assertDestination();'), `${name}: first statement`).toBe(true);
      expect(statements[1]?.startsWith('assertResetAllowed();'), `${name}: second statement`).toBe(true);
    }
  });

  it('assertResetAllowed() is private and only delegates to assertDestructiveResetAllowed(), which the getters and clients never call', () => {
    expect(helpers).not.toMatch(/export (?:async )?function assertResetAllowed/);
    expect(helpers).toMatch(/function assertResetAllowed\(\): void \{\s*assertDestructiveResetAllowed\(\{ \.\.\.process\.env, \.\.\.LOADED_TEST_URLS \}\);\s*\}/);
    const nonDestructive = functions.filter((fn) => /function (?:getMigratorDb|getAppTenantClient|get\w+DatabaseUrl|withTenantSql)\(/.test(fn));
    expect(nonDestructive.length).toBeGreaterThanOrEqual(6);
    for (const fn of nonDestructive) expect(fn, nameOf(fn)).not.toContain('assertResetAllowed');
  });

  it('assertDestination() validates the values the module connects with and the live environment', () => {
    expect(helpers).toMatch(/assertTestDatabaseTargets\(\{ \.\.\.process\.env, \.\.\.LOADED_TEST_URLS \}\)/);
    expect(helpers).toMatch(/changed after the test helpers loaded/);
  });
});

describe('no other way to reach a database from the integration suites', () => {
  it('resetAndMigrate() is called only from the global setup', () => {
    const callers = [...walk(TEST_ROOT), ...walk(join(API_ROOT, 'src'))]
      .filter((f) => !GUARD_FILES.has(rel(f)) && rel(f) !== 'test/database/helpers.ts')
      .filter((f) => /\bresetAndMigrate\s*\(/.test(code(read(f))))
      .map(rel);
    expect(callers).toEqual(['test/database/global-setup.ts']);
  });

  it('dropEverything() is private to helpers.ts', () => {
    expect(code(read(join(TEST_ROOT, 'database', 'helpers.ts')))).not.toMatch(/export (?:async )?function dropEverything/);
    const others = testFiles.filter((f) => rel(f) !== 'test/database/helpers.ts' && /\bdropEverything\b/.test(code(read(f)))).map(rel);
    expect(others).toEqual([]);
  });

  it('no suite creates a postgres client except helpers.ts, or from one of the guarded URL getters', () => {
    const offenders: string[] = [];
    for (const file of testFiles) {
      if (rel(file) === 'test/database/helpers.ts') continue;
      for (const match of code(read(file)).matchAll(/\bpostgres\((?!\s*get\w+DatabaseUrl\(\))([^\n]{0,40})/g)) {
        offenders.push(`${rel(file)}: postgres(${(match[1] ?? '').trim()}…)`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('no suite assigns a database variable from anything but a TEST_* value or a guarded getter', () => {
    const allowed = /^(?:process\.env\['TEST_APP_[A-Z_]+_DATABASE_URL'\]|get\w+DatabaseUrl\(\))!?$/;
    const offenders: string[] = [];
    let seen = 0;
    for (const file of testFiles) {
      for (const match of code(read(file)).matchAll(/process\.env\['(DATABASE_URL|APP_[A-Z_]*DATABASE_URL|MIGRATOR[A-Z_]*|TEST_[A-Z_]*DATABASE_URL)'\]\s*=\s*([^;]+);/g)) {
        seen += 1;
        if (!allowed.test((match[2] ?? '').trim())) offenders.push(`${rel(file)}: ${match[1] ?? '?'}`);
      }
    }
    expect(seen).toBeGreaterThan(40);
    expect(offenders).toEqual([]);
  });

  it('every test file that boots the app assigns DATABASE_URL, APP_PLATFORM_DATABASE_URL and APP_PUBLIC_RESOLVER_DATABASE_URL (itself or through a harness it imports)', () => {
    const importsOf = (file: string): string[] =>
      [...read(file).matchAll(/(?:from|import\()\s*['"](\.[^'"]*)['"]/g)]
        .map((m) => resolve(dirname(file), m[1] ?? ''))
        .flatMap((base) => [`${base}.ts`, join(base, 'index.ts')])
        .filter((candidate) => candidate.startsWith(TEST_ROOT) && existsSync(candidate));
    const closure = (file: string, seen = new Set<string>()): Set<string> => {
      if (seen.has(file)) return seen;
      seen.add(file);
      for (const next of importsOf(file)) closure(next, seen);
      return seen;
    };
    const required = ['DATABASE_URL', 'APP_PLATFORM_DATABASE_URL', 'APP_PUBLIC_RESOLVER_DATABASE_URL'];
    const offenders: string[] = [];
    let booting = 0;
    for (const file of testFiles.filter((f) => f.endsWith('.test.ts') && /\bbuildApp\b/.test(code(read(f))))) {
      booting += 1;
      const sources = [...closure(file)].map((f) => code(read(f))).join('\n');
      for (const name of required) {
        if (!new RegExp(`process\\.env\\['${name}'\\]\\s*=`).test(sources)) offenders.push(`${rel(file)}: ${name}`);
      }
    }
    expect(booting).toBeGreaterThan(40);
    expect(offenders).toEqual([]);
  });
});

describe('run configuration', () => {
  const config = (name: string): string => code(read(join(API_ROOT, name)));

  it.each(['vitest.integration.config.ts', 'vitest.integration.serial.config.ts'])('%s validates the destination in the main process and in every worker', (name) => {
    expect(config(name)).toContain("globalSetup: ['test/database/global-setup.ts']");
    expect(config(name)).toContain("setupFiles: ['test/database/setup-guard.ts']");
  });

  it('the global setup runs the guard before anything else', () => {
    const setup = code(read(join(TEST_ROOT, 'database', 'global-setup.ts')));
    const body = setup.slice(setup.indexOf('export default async function setup'));
    expect(body.indexOf('assertTestDatabaseTargets();')).toBeGreaterThan(-1);
    expect(body.indexOf('assertTestDatabaseTargets();')).toBeLessThan(body.indexOf('integrationTestsEnabled'));
    expect(body.indexOf('assertTestDatabaseTargets();')).toBeLessThan(body.indexOf('resetAndMigrate()'));
  });

  it('the global setup refuses the F19 server as a reset target as its first statement, before the destination check', () => {
    const setup = code(read(join(TEST_ROOT, 'database', 'global-setup.ts')));
    const body = setup.slice(setup.indexOf('export default async function setup'));
    const statements = body.split('\n').slice(1).map((line) => line.trim()).filter((line) => line !== '');
    expect(statements[0]).toBe('assertDestructiveResetAllowed();');
    expect(body.indexOf('assertDestructiveResetAllowed();')).toBeLessThan(body.indexOf('assertTestDatabaseTargets();'));
  });

  it('the non-destructive F19 global setup cannot reach the reset: it never imports helpers.ts', () => {
    const setup = code(read(join(TEST_ROOT, 'database', 'global-setup-noreset.ts')));
    expect(setup).not.toMatch(/from\s+['"]\.\/helpers['"]/);
    expect(setup).not.toMatch(/\bresetAndMigrate\b|\bdropEverything\b/);
  });

  it('the worker setup file validates the destination, then registers the connection verifier, and does nothing else', () => {
    const text = code(read(join(TEST_ROOT, 'database', 'setup-guard.ts'))).trim();
    expect(text).toContain("import { setConnectionUrlVerifier } from '../../src/database/connection-url-verifier';");
    expect(text).toContain("import { assertTestDatabaseTargets, createConnectionUrlVerifier } from './target-guard';");
    const statements = text.split('\n').filter((line) => line.trim() !== '' && !line.startsWith('import '));
    expect(statements).toEqual(['assertTestDatabaseTargets();', 'setConnectionUrlVerifier(createConnectionUrlVerifier());']);
  });

  it.each([
    ['vitest.integration.f19.config.ts', './vitest.integration.config'],
    ['vitest.integration.f19.serial.config.ts', './vitest.integration.serial.config'],
  ])('%s forces the f19 profile while loading and extends the matching base config', (name, base) => {
    const text = config(name);
    expect(text).toContain("import { forceF19Profile } from './test/database/target-guard';");
    expect(text).toContain(`from '${base}'`);
    expect(text.indexOf('forceF19Profile();')).toBeGreaterThan(text.indexOf('import base'));
    expect(text).toContain('mergeConfig(base, {})');
  });

  it('package.json exposes the F19 scripts on the F19 configs, and the plain scripts are unchanged', () => {
    const scripts = (JSON.parse(read(join(API_ROOT, 'package.json'))) as { scripts: Record<string, string> }).scripts;
    expect(scripts['test:integration:f19']).toBe('vitest run --config vitest.integration.f19.config.ts');
    expect(scripts['test:integration:f19:serial']).toBe('vitest run --config vitest.integration.f19.serial.config.ts');
    expect(scripts['test:integration']).toBe('vitest run --config vitest.integration.config.ts');
    expect(scripts['test:integration:serial']).toBe('vitest run --config vitest.integration.serial.config.ts');
  });
});

describe('application clients — every connection the app opens passes the verifier (src/database)', () => {
  const SRC_DATABASE = join(API_ROOT, 'src', 'database');
  const CLIENT_FILES = ['client.ts', 'platform-client.ts', 'public-resolver-client.ts', 'import-worker-client.ts', 'event-processor-client.ts'];
  /** Not application clients: operator tools (role bootstrap, migration runner, test-image seeding). The integration suites never call them. */
  const NOT_APPLICATION_CLIENTS = new Set(['src/database/bootstrap-dev-roles.ts', 'src/database/migration-runner/run-migrations.ts', 'src/database/seed-test-product-images.ts']);

  it.each(CLIENT_FILES)('%s opens its client only through verifyConnectionUrl(<VARIABLE>, getRequiredEnvVar(<VARIABLE>))', (name) => {
    const text = code(read(join(SRC_DATABASE, name)));
    expect(text).toContain("import { verifyConnectionUrl } from './connection-url-verifier';");
    const calls = [...text.matchAll(/\bpostgres\(/g)];
    expect(calls).toHaveLength(1);
    const match = /postgres\(verifyConnectionUrl\('(\w+)', getRequiredEnvVar\('(\w+)'\)\)\)/.exec(text);
    expect(match, `${name}: the single postgres( call is not wrapped`).not.toBeNull();
    expect(match?.[1]).toBe(match?.[2]);
    expect(Object.keys(CONNECTION_VARIABLE_TO_TEST_VARIABLE), `${name}: variable not mapped to a validated TEST_* URL`).toContain(match?.[1]);
  });

  it('the five clients cover exactly the variables the guard knows how to verify', () => {
    const variables = CLIENT_FILES.map((name) => /getRequiredEnvVar\('(\w+)'\)/.exec(code(read(join(SRC_DATABASE, name))))?.[1]).sort();
    expect(variables).toEqual(Object.keys(CONNECTION_VARIABLE_TO_TEST_VARIABLE).sort());
  });

  it('no other application source file creates a postgres client', () => {
    const offenders = walk(join(API_ROOT, 'src'))
      .filter((f) => !f.endsWith('.spec.ts') && !CLIENT_FILES.map((n) => `src/database/${n}`).includes(rel(f)) && !NOT_APPLICATION_CLIENTS.has(rel(f)))
      .filter((f) => /\bpostgres\(/.test(code(read(f))))
      .map(rel);
    expect(offenders).toEqual([]);
  });

  it('the verifier is inert unless something registers it, and is registered only by the integration worker setup', () => {
    const registrars = [...walk(TEST_ROOT), ...walk(join(API_ROOT, 'src'))]
      .filter((f) => !f.endsWith('.spec.ts') && rel(f) !== 'src/database/connection-url-verifier.ts')
      .filter((f) => /\bsetConnectionUrlVerifier\(/.test(code(read(f))))
      .map(rel);
    expect(registrars).toEqual(['test/database/setup-guard.ts']);
  });
});

describe('F19-RESET-GUARD U1 — the neutral veto module', () => {
  const VETO_FILE = join(API_ROOT, 'src', 'database', 'f19-reset-veto.ts');
  const veto = code(read(VETO_FILE));

  /** True when `source` (already stripped of comments by `code()`) loads another module in any form: `import … from`, a side-effect
   * `import './m'`, `export … from`, `require()` or a dynamic `import()`. */
  const loadsAnotherModule = (source: string): boolean =>
    [/^\s*import\s/m, /\bimport\s*['"]/, /\bfrom\s*['"]/, /\brequire\s*\(/, /\bimport\s*\(/].some((pattern) => pattern.test(source));

  /** True when `source` (comments stripped) declares `name` itself at the start of a line — an import list or a re-export does not count. */
  const definesSymbol = (source: string, name: string): boolean =>
    new RegExp(`^(?:export )?(?:const|let|var|function|class|type|interface) ${name}\\b`, 'm').test(source);

  it('has no import, require or dynamic import at all: nothing from test/, no I/O library, no cycle possible', () => {
    expect(veto).not.toMatch(/^\s*import\s/m);
    expect(veto).not.toMatch(/\bfrom\s+['"]/);
    expect(veto).not.toMatch(/\brequire\s*\(/);
    expect(veto).not.toMatch(/\bimport\s*\(/);
    expect(loadsAnotherModule(veto)).toBe(false); // also covers a side-effect import: import './module'
  });

  it('the module-loading detector finds every form, and ignores comments, words that merely contain "import" and plain code', () => {
    const loads = [
      "import './side-effect';",
      "import'./side-effect-no-space';",
      'import "./side-effect-double-quotes";',
      "const a = 1; import './same-line-side-effect';",
      "import { a } from './m';",
      "import type { T } from '../../test/database/target-guard';",
      "export * from './m';",
      "export { a } from './m';",
      "const m = require('./m');",
      "const m = await import('./m');",
    ];
    for (const source of loads) expect(loadsAnotherModule(code(source)), source).toBe(true);
    const clean = [
      'export const a = 1;',
      "const important = 'x';",
      "// import './commented-out';",
      "/* import { a } from './commented-out'; */\nexport const b = 2;",
      'export function importRows(): void {}',
    ];
    for (const source of clean) expect(loadsAnotherModule(code(source)), source).toBe(false);
  });

  it('the redefinition detector finds a real declaration of each kind, and ignores imports, re-exports and longer names', () => {
    const defined: Array<[string, string]> = [
      ['TargetGuardError', 'export class TargetGuardError extends Error {}'],
      ['TargetGuardError', 'class TargetGuardError extends Error {}'],
      ['F19_TARGET', "export const F19_TARGET = { port: '55460' } as const;"],
      ['F19_ADMIN_USER', "const F19_ADMIN_USER = 'f19_admin';"],
      ['assertDestructiveResetAllowed', 'export function assertDestructiveResetAllowed(): void {}'],
      ['TargetEnvironment', 'export type TargetEnvironment = Readonly<Record<string, string>>;'],
      ['TargetEnvironment', 'type TargetEnvironment = Record<string, string>;'],
      ['INHERITED_URL_ROLES', 'const INHERITED_URL_ROLES = {};'],
      ['TargetGuardError', 'let x = 1;\nexport class TargetGuardError {}'],
    ];
    for (const [name, source] of defined) expect(definesSymbol(source, name), `${name} in: ${source}`).toBe(true);
    const notDefined: Array<[string, string]> = [
      ['F19_TARGET', "import {\n  F19_TARGET,\n  type TargetEnvironment,\n} from '../../src/database/f19-reset-veto';"],
      ['TargetEnvironment', "import {\n  type TargetEnvironment,\n} from '../../src/database/f19-reset-veto';"],
      ['TargetGuardError', "export { TargetGuardError } from '../../src/database/f19-reset-veto';"],
      ['TargetEnvironment', "export type { TargetEnvironment } from '../../src/database/f19-reset-veto';"],
      ['F19_TARGET', 'const F19_TARGET_EXTRA = 1;'], // a longer name is not the same symbol: the word boundary must hold
      ['TargetGuardError', 'class TargetGuardErrorLike {}'],
      ['F19_ADMIN_USER', "  const F19_ADMIN_USER = 'indented, not a top-level declaration';"],
    ];
    for (const [name, source] of notDefined) expect(definesSymbol(source, name), `${name} in: ${source}`).toBe(false);
  });

  it('the redefinition detector is not vacuous against the real neutral module: it does see the symbols declared there', () => {
    for (const name of ['TargetGuardError', 'F19_TARGET', 'F19_TEST_URL_ROLES', 'INHERITED_URL_ROLES', 'F19_ADMIN_USER', 'TEST_DB_PROFILE_VARIABLE', 'assertDestructiveResetAllowed', 'TargetEnvironment']) {
      expect(definesSymbol(veto, name), `${name} should be declared in the neutral module`).toBe(true);
    }
  });

  it('opens no client, reads no file and never assigns to process.env', () => {
    expect(veto).not.toMatch(/\bpostgres\s*\(/);
    expect(veto).not.toMatch(/\b(?:readFileSync|writeFileSync|readFile|writeFile|existsSync|dotenv)\b/);
    expect(veto).not.toMatch(/process\.env\s*(?:\[[^\]]*\]|\.\w+)\s*=[^=]/);
  });

  it('keeps the required signature', () => {
    expect(veto).toContain('export function assertDestructiveResetAllowed(env: TargetEnvironment = process.env): void {');
  });

  it('no application source file imports anything from a test/ directory', () => {
    const offenders = walk(join(API_ROOT, 'src'))
      .filter((f) => /(?:from|import\(|require\()\s*['"](?:[^'"]*\/)?test\//.test(code(read(f))))
      .map(rel);
    expect(offenders).toEqual([]);
  });

  it('target-guard.ts takes the veto from the neutral module and defines none of it again', () => {
    const guard = code(read(join(TEST_ROOT, 'database', 'target-guard.ts')));
    expect(guard).toContain("from '../../src/database/f19-reset-veto'");
    for (const name of [
      'assertDestructiveResetAllowed',
      'TargetGuardError',
      'TargetEnvironment',
      'F19_TARGET',
      'F19_TEST_URL_ROLES',
      'INHERITED_URL_ROLES',
      'F19_ADMIN_USER',
      'TEST_DB_PROFILE_VARIABLE',
    ]) {
      expect(definesSymbol(guard, name), `${name} must not be defined again in target-guard.ts`).toBe(false);
    }
  });
});
