// RLS mutation harness (B6-C4) — shared helpers. Independent of the F19 profile and of the project's guards: it creates its OWN disposable
// PostgreSQL 16.15 cluster, builds every URL itself (never read from the environment) and refuses anything but 127.0.0.1 in the range 55461-55499.
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, '../..');
export const API = path.join(REPO, 'apps/api');
const require = createRequire(path.join(API, 'package.json'));
export const postgres = require('postgres');

export const PG_BIN = 'C:/Program Files/PostgreSQL/16/bin';
export const PORT_MIN = 55461;
export const PORT_MAX = 55499;
// ports that any guard of the project protects or reserves: never used even though they are inside the range
export const PORT_DENY = new Set([55470]);
export const ADMIN = 'rlsmut_admin';
export const APP_ROLES = ['app_tenant', 'app_platform', 'app_public_resolver', 'app_import_worker', 'app_event_processor'];

export const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
export const rand = () => crypto.randomBytes(18).toString('hex');
export const now = () => new Date().toISOString();

export function portIsFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });
}

// Child processes get a MINIMAL environment: only what node/tsx/vitest need on Windows. Nothing else of the developer's shell is inherited
// (no DATABASE_URL, PG*, APP_*, MIGRATOR_*, TEST_*), so an inherited variable can never redirect a child to another database.
const ENV_ALLOW = ['PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SYSTEMROOT', 'windir', 'COMSPEC', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'HOMEDRIVE', 'HOMEPATH', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE'];
export function minimalEnv(extra) {
  const base = {};
  for (const k of ENV_ALLOW) if (process.env[k] !== undefined) base[k] = process.env[k];
  return { ...base, ...extra };
}
export const samePathOrInside = (p, root) => {
  const n = (x) => path.resolve(x).replace(/\\/g, '/').toLowerCase().replace(/\/$/, '');
  return n(p) === n(root) || n(p).startsWith(`${n(root)}/`);
};

export function runNode(args, { cwd, env, outFile }) {
  return new Promise((resolve) => {
    const out = outFile ? fs.openSync(outFile, 'w') : 'ignore';
    const child = spawn(process.execPath, args, { cwd, env: minimalEnv(env), stdio: ['ignore', out, out] });
    child.on('close', (code) => {
      if (outFile) fs.closeSync(out);
      resolve(code ?? 1);
    });
  });
}

export function pgCtl(args) {
  const r = spawnSync(path.join(PG_BIN, 'pg_ctl.exe'), args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

/** The extended catalog fingerprint (documented ORDER BY on every query). Returns { text, hash } — `text` is what `cmp` compares. */
export async function fingerprint(sql) {
  const parts = [];
  const add = async (title, query) => {
    const rows = await sql.unsafe(query);
    parts.push(`## ${title}\n${rows.map((r) => JSON.stringify(r)).join('\n')}\n`);
  };
  await add('policies ORDER BY tablename, policyname', `select tablename, policyname, cmd, roles::text roles, permissive, qual, with_check from pg_policies where schemaname='public' order by tablename, policyname`);
  await add('relations ORDER BY relname', `select c.relname, c.relkind, c.relrowsecurity, c.relforcerowsecurity, pg_get_userbyid(c.relowner) owner, c.relacl::text acl from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p','S','v') order by c.relname`);
  await add('column ACLs ORDER BY relname, attname', `select c.relname, a.attname, a.attacl::text acl from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and a.attacl is not null and not a.attisdropped order by c.relname, a.attname`);
  await add('functions ORDER BY proname, oid::regprocedure', `select p.proname, p.oid::regprocedure::text sig, pg_get_userbyid(p.proowner) owner, p.prosecdef, p.proacl::text acl, p.proconfig::text cfg from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' order by p.proname, sig`);
  await add('schemas ORDER BY nspname', `select nspname, pg_get_userbyid(nspowner) owner, nspacl::text acl from pg_namespace where nspname in ('public','drizzle') order by nspname`);
  await add('database ACL', `select pg_get_userbyid(datdba) owner, datacl::text acl from pg_database where datname = current_database()`);
  await add('triggers ORDER BY relname, tgname', `select c.relname, t.tgname, t.tgenabled, pg_get_triggerdef(t.oid) def from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname='public' order by c.relname, t.tgname`);
  await add('constraints ORDER BY relname, conname', `select c.relname, k.conname, k.contype, pg_get_constraintdef(k.oid) def from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' order by c.relname, k.conname`);
  await add('roles ORDER BY rolname', `select rolname, rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolcanlogin, rolreplication, rolbypassrls, rolconnlimit, rolconfig::text cfg from pg_roles where rolname !~ '^pg_' order by rolname`);
  await add('memberships ORDER BY member, role', `select pg_get_userbyid(m.member) member, pg_get_userbyid(m.roleid) role, m.admin_option, m.inherit_option, m.set_option from pg_auth_members m where pg_get_userbyid(m.roleid) !~ '^pg_' order by 1, 2`);
  const text = parts.join('\n');
  return { text, hash: sha256(text) };
}

export function writeJson(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}
