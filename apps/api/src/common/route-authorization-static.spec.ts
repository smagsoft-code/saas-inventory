import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * GAP-F19-RLS-IDOR-DEPTH — every HTTP route must say who may call it. `PermissionsGuard` lets a route
 * with NO permission declaration through to any authenticated tenant member, so the set of such routes
 * is pinned here: a new one must be added on purpose, with a reason. (Source-level, no database. The
 * behavioural proof — 401 / 403 / 404 per route — is the `test/security/*` HTTP suites.)
 */
const SRC_ROOT = join(__dirname, '..');

/** Routes any authenticated principal may call without a permission code. Every one is scoped by the verified token
 * (own identity / own tenant), never by a client-supplied id. */
const AUTHENTICATED_ONLY: Record<string, string> = {
  "auth/auth.controller.ts Get 'me'": 'the caller’s own session',
  'core/tenant/tenant.controller.ts Get ': 'the caller’s own tenant (tenantId from the token)',
  "core/tenant/tenant.controller.ts Get 'logo'": 'the shell shows the tenant logo to every member (tenantId from the token)',
  'inventory/location-scope/location-scope.controller.ts Get ': 'the caller’s own location assignments',
  "qr/qr-codes/qr-codes.controller.ts Get 'resolve/:code'": 'identity resolution inside the caller’s tenant (mobile.md#qr-on-mobile); RLS bounds the lookup',
};

function controllers(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? controllers(join(dir, e.name)) : e.name.endsWith('.controller.ts') ? [join(dir, e.name)] : [],
  );
}

function routesWithoutAuthorization(): { total: number; open: string[] } {
  const open: string[] = [];
  let total = 0;
  for (const file of controllers(SRC_ROOT)) {
    // The method boundary below is searched with LF. With a CRLF checkout (Windows, core.autocrlf) it was never found,
    // so a route inherited the decorators of every method above it and an unguarded one passed unnoticed.
    const src = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    const cut = src.indexOf('export class');
    const head = src.slice(Math.max(0, src.lastIndexOf('@Controller', cut) - 300), cut);
    const classPerm = /@RequirePermissions|@RequireAnyPermission/.test(head);
    const classPlatform = /@PlatformOnly\(\)/.test(head);
    const classPublic = /@Public\(\)/.test(head);
    const body = src.slice(cut);
    for (const m of body.matchAll(/@(Get|Post|Put|Patch|Delete)\(([^)]*)\)/g)) {
      total += 1;
      const at = m.index ?? 0;
      const prevEnd = Math.max(body.lastIndexOf('\n  }\n', at), 0);
      const nextAsync = body.indexOf('async ', at);
      const decorators = body.slice(prevEnd, nextAsync < 0 ? undefined : nextAsync);
      const guarded =
        classPerm || classPlatform || classPublic || /@RequirePermissions|@RequireAnyPermission|@PlatformOnly\(\)|@Public\(\)/.test(decorators);
      if (!guarded) open.push(`${relative(SRC_ROOT, file).split(sep).join('/')} ${m[1]} ${m[2]}`);
    }
  }
  return { total, open };
}

describe('route authorization declarations (static)', () => {
  const { total, open } = routesWithoutAuthorization();

  it('finds the routes', () => {
    expect(total).toBeGreaterThan(150);
  });

  it('the only routes without a permission, @Public() or @PlatformOnly() declaration are the reviewed authenticated-only ones', () => {
    expect([...open].sort()).toEqual(Object.keys(AUTHENTICATED_ONLY).sort());
  });
});
