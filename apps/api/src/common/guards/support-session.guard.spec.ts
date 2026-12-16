import { BadRequestException, ForbiddenException, type ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import type { PlatformSupportSessionsRepository } from '../../auth/repositories/platform-support-sessions.repository';
import { SupportSessionGuard } from './support-session.guard';

/**
 * GAP-F19-PARSE-UUID — guards run BEFORE a route's ParseUUIDPipe, so `:tenantId` (read raw from
 * `request.params`) must be validated here before it becomes a PostgreSQL parameter, or a malformed
 * value surfaces as 22P02 -> HTTP 500. No database: the repositories are stand-ins and the assertion
 * is that they are never reached.
 *
 * WSR-H6 U1 / U1b — the live platform-admin status check (`assertPlatformAdminActive`) runs AFTER the
 * cheap request validation and BEFORE the session read. The admin repository stand-in is exposed so
 * that order, and its fail-closed behaviour, can be asserted. Mock-based: not evidence of PostgreSQL behaviour.
 */
const TENANT = '0190a2c4-7b1e-7c3a-9f10-2d4e5f607182';
const ADMIN = '0190a2c4-7b1e-7c3a-9f10-2d4e5f607183';
// B1b: the admin's credentials epoch and the `cv` claim a valid token carries (equal).
const EPOCH = new Date('2026-12-15T12:00:00.123Z');
const EPOCH_MS = EPOCH.getTime();
const NOT_ACTIVE_MESSAGE = 'Platform admin access is not active.';

interface BuildOptions {
  mode?: 'read' | 'write' | undefined;
  principal?: boolean;
  session?: unknown;
  admin?: unknown;
  adminError?: Error;
  method?: string;
}

function build(opts: BuildOptions) {
  const find = vi.fn().mockResolvedValue(opts.session);
  const adminFind = opts.adminError
    ? vi.fn().mockRejectedValue(opts.adminError)
    : vi.fn().mockResolvedValue('admin' in opts ? opts.admin : { id: ADMIN, credentialsValidSince: EPOCH, status: 'active' });
  const repo = { findActiveForAdminAndTenant: find } as unknown as PlatformSupportSessionsRepository;
  const reflector = { getAllAndOverride: vi.fn().mockReturnValue(opts.mode) } as unknown as Reflector;
  const guard = new SupportSessionGuard(reflector, repo, { findById: adminFind } as never);
  const context = (tenantId: string | undefined): { context: ExecutionContext; request: Record<string, unknown> } => {
    const request: Record<string, unknown> = { params: tenantId === undefined ? {} : { tenantId }, method: opts.method ?? 'GET' };
    if (opts.principal !== false) request['platformPrincipal'] = { adminId: ADMIN, credentialsVersion: EPOCH_MS };
    const ctx = {
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    return { context: ctx, request };
  };
  return { guard, find, adminFind, context };
}

describe('SupportSessionGuard — :tenantId validation (GAP-F19-PARSE-UUID)', () => {
  const MALFORMED = ['not-a-uuid', '123', '00000000-0000-0000-0000-00000000000Z', "' OR 1=1;--", '0190a2c4-7b1e-7c3a-9f10-2d4e5f60718', '0190a2c4-7b1e-7c3a-9f10-2d4e5f6071822'];

  it.each(MALFORMED)('rejects %j with 400 before the admin is read and without reading any session', async (bad) => {
    const { guard, find, adminFind, context } = build({ mode: 'read' });
    const { context: ctx, request } = context(bad);
    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(BadRequestException);
    expect(adminFind).not.toHaveBeenCalled();
    expect(find).not.toHaveBeenCalled();
    expect(request['supportSession']).toBeUndefined();
  });

  it('a malformed :tenantId wins over a disabled admin: 400, not 403, and the admin is still not read', async () => {
    const { guard, adminFind, find, context } = build({ mode: 'write', admin: { id: ADMIN, credentialsValidSince: EPOCH, status: 'disabled' } });
    await expect(guard.canActivate(context('not-a-uuid').context)).rejects.toBeInstanceOf(BadRequestException);
    expect(adminFind).not.toHaveBeenCalled();
    expect(find).not.toHaveBeenCalled();
  });

  it('answers with the same message ParseUUIDPipe uses', async () => {
    const { guard, context } = build({ mode: 'read' });
    await expect(guard.canActivate(context('not-a-uuid').context)).rejects.toThrow('Validation failed (uuid is expected)');
  });

  it.each([TENANT, TENANT.toUpperCase()])('passes a well-formed uuid (%s) on to the admin check and the session lookup', async (ok) => {
    const { guard, find, adminFind, context } = build({ mode: 'read', session: undefined });
    await expect(guard.canActivate(context(ok).context)).rejects.toBeInstanceOf(ForbiddenException); // no live session -> 403, not 400
    expect(adminFind).toHaveBeenCalledWith(ADMIN);
    expect(find).toHaveBeenCalledWith(ADMIN, ok);
  });

  it('an unknown-but-well-formed tenant keeps its 403 (the check is not over-broad)', async () => {
    const { guard, context } = build({ mode: 'write', session: undefined });
    await expect(guard.canActivate(context(TENANT).context)).rejects.toThrow(/No active support session/);
  });

  it('a non-platform caller is still refused with 403 before the param is looked at, and the admin is not read', async () => {
    const { guard, find, adminFind, context } = build({ mode: 'read', principal: false });
    await expect(guard.canActivate(context('not-a-uuid').context)).rejects.toBeInstanceOf(ForbiddenException);
    expect(adminFind).not.toHaveBeenCalled();
    expect(find).not.toHaveBeenCalled();
  });

  it('a route without @RequireSupportSession is not affected: no admin read, no session read', async () => {
    const { guard, find, adminFind, context } = build({ mode: undefined });
    await expect(guard.canActivate(context('not-a-uuid').context)).resolves.toBe(true);
    expect(adminFind).not.toHaveBeenCalled();
    expect(find).not.toHaveBeenCalled();
  });

  it('a live session is returned as before', async () => {
    const session = { id: 's1', tenantId: TENANT, credentialsValidSince: EPOCH, mode: 'read', reason: 'r', startedAt: new Date(), expiresAt: new Date(Date.now() + 1000) };
    const { guard, context } = build({ mode: 'read', session });
    const { context: ctx, request } = context(TENANT);
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(request['supportSession']).toMatchObject({ supportSessionId: 's1', tenantId: TENANT, mode: 'read', reason: 'r' });
  });
});

describe('SupportSessionGuard — WSR-H6 U1 live platform-admin status on curated routes', () => {
  const session = { id: 's1', tenantId: TENANT, credentialsValidSince: EPOCH, mode: 'write', reason: 'r', startedAt: new Date(), expiresAt: new Date(Date.now() + 1000) };

  it('active admin + live write session on a PATCH route: continues; the status is read once, by admin id, BEFORE the session', async () => {
    const { guard, find, adminFind, context } = build({ mode: 'write', method: 'PATCH', session });
    const { context: ctx, request } = context(TENANT);

    await expect(guard.canActivate(ctx)).resolves.toBe(true);

    expect(adminFind.mock.calls).toEqual([[ADMIN]]);
    expect(find.mock.calls).toEqual([[ADMIN, TENANT]]);
    expect(adminFind.mock.invocationCallOrder[0]).toBeLessThan(find.mock.invocationCallOrder[0]!);
    expect(request['supportSession']).toMatchObject({ supportSessionId: 's1', tenantId: TENANT, mode: 'write' });
  });

  it('active admin + live read session on a GET curated route: continues', async () => {
    const { guard, adminFind, context } = build({ mode: 'read', method: 'GET', session: { ...session, mode: 'read' } });
    const { context: ctx, request } = context(TENANT);

    await expect(guard.canActivate(ctx)).resolves.toBe(true);

    expect(adminFind).toHaveBeenCalledTimes(1);
    expect(request['supportSession']).toMatchObject({ mode: 'read' });
  });

  const DENIED: Array<[string, Partial<BuildOptions>]> = [
    ['disabled', { admin: { id: ADMIN, credentialsValidSince: EPOCH, status: 'disabled' } }],
    ['missing', { admin: undefined }],
    ['unexpected status "suspended"', { admin: { id: ADMIN, credentialsValidSince: EPOCH, status: 'suspended' } }],
    ['empty status', { admin: { id: ADMIN, credentialsValidSince: EPOCH, status: '' } }],
    ['status lookup error (fail closed)', { adminError: new Error('db down: secret-host') }],
  ];

  describe.each([
    ['write', 'PATCH'],
    ['read', 'GET'],
  ] as const)('%s curated route (%s)', (mode, method) => {
    it.each(DENIED)('admin %s with a still-live session: 403 and the session is never read nor applied', async (_label, arrange) => {
      const { guard, find, adminFind, context } = build({ mode, method, session: { ...session, mode }, ...arrange });
      const { context: ctx, request } = context(TENANT);

      const error = await guard.canActivate(ctx).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).message).toBe(NOT_ACTIVE_MESSAGE);
      expect(adminFind.mock.calls).toEqual([[ADMIN]]);
      expect(find).not.toHaveBeenCalled();
      expect(request['supportSession']).toBeUndefined();
    });
  });

  it('a lookup error is never echoed back to the caller', async () => {
    const { guard, context } = build({ mode: 'write', session, adminError: new Error('db down: secret-host') });
    const error = await guard.canActivate(context(TENANT).context).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ForbiddenException);
    expect(JSON.stringify((error as ForbiddenException).getResponse())).not.toContain('secret-host');
  });

  it('a disabled admin gets the admin refusal, not the "no active support session" one (the check precedes the session read)', async () => {
    const { guard, context } = build({ mode: 'write', session: undefined, admin: { id: ADMIN, credentialsValidSince: EPOCH, status: 'disabled' } });
    await expect(guard.canActivate(context(TENANT).context)).rejects.toThrow(NOT_ACTIVE_MESSAGE);
  });

  it('re-reads the status on every request: disabling between two requests blocks the second', async () => {
    const { guard, find, adminFind, context } = build({ mode: 'write', method: 'PATCH', session });
    adminFind.mockReset();
    adminFind.mockResolvedValueOnce({ id: ADMIN, credentialsValidSince: EPOCH, status: 'active' }).mockResolvedValueOnce({ id: ADMIN, credentialsValidSince: EPOCH, status: 'disabled' });

    await expect(guard.canActivate(context(TENANT).context)).resolves.toBe(true);
    const second = context(TENANT);
    await expect(guard.canActivate(second.context)).rejects.toBeInstanceOf(ForbiddenException);

    expect(adminFind).toHaveBeenCalledTimes(2);
    expect(find).toHaveBeenCalledTimes(1); // only the first request got past the check
    expect(second.request['supportSession']).toBeUndefined();
  });

  it('identity separation: the admin id is only a platform_admins / support-session key (the repositories are the only things it reaches)', async () => {
    const { guard, find, adminFind, context } = build({ mode: 'write', method: 'PATCH', session });
    await guard.canActivate(context(TENANT).context);
    expect(adminFind.mock.calls).toEqual([[ADMIN]]);
    expect(find.mock.calls).toEqual([[ADMIN, TENANT]]);
  });

  it('a write route still refuses a read-mode session (existing rule kept) after the admin check passes', async () => {
    const { guard, adminFind, context } = build({ mode: 'write', method: 'PATCH', session: { ...session, mode: 'read' } });
    await expect(guard.canActivate(context(TENANT).context)).rejects.toThrow(/requires an intervention/);
    expect(adminFind).toHaveBeenCalledTimes(1);
  });

  it('no platform principal: refused before the admin or the session are read', async () => {
    const { guard, find, adminFind, context } = build({ mode: 'write', principal: false, session });
    await expect(guard.canActivate(context(TENANT).context)).rejects.toThrow('Platform admin context required.');
    expect(adminFind).not.toHaveBeenCalled();
    expect(find).not.toHaveBeenCalled();
  });

  it('a route missing :tenantId is refused before the admin or the session are read', async () => {
    const { guard, find, adminFind, context } = build({ mode: 'write', session });
    await expect(guard.canActivate(context(undefined).context)).rejects.toThrow('Route is missing :tenantId.');
    expect(adminFind).not.toHaveBeenCalled();
    expect(find).not.toHaveBeenCalled();
  });
});

describe('SupportSessionGuard — B1b credentials epoch', () => {
  const live = (credentialsValidSince: Date | null) => ({ id: 's1', tenantId: TENANT, credentialsValidSince, mode: 'write', reason: 'r', startedAt: new Date(), expiresAt: new Date(Date.now() + 1000) });

  it.each([
    ['an older epoch (the session survived a disable / re-enable)', new Date(EPOCH_MS - 1)],
    ['a newer epoch', new Date(EPOCH_MS + 1)],
    ['NULL (a row from before B1b)', null],
  ])('a session started under %s is refused with the no-active-session 403 and sets nothing', async (_label, sessionEpoch) => {
    const { guard, context } = build({ mode: 'write', session: live(sessionEpoch) });
    const { context: ctx, request } = context(TENANT);
    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(ForbiddenException);
    expect(request['supportSession']).toBeUndefined();
  });

  it('a token whose epoch differs from the admin epoch is refused before the session is read', async () => {
    const { guard, find, adminFind, context } = build({ mode: 'read', session: live(new Date(EPOCH_MS)), admin: { id: ADMIN, status: 'active', credentialsValidSince: new Date(EPOCH_MS + 7) } });
    const { context: ctx } = context(TENANT);
    await expect(guard.canActivate(ctx)).rejects.toThrow(NOT_ACTIVE_MESSAGE);
    expect(adminFind).toHaveBeenCalledTimes(1);
    expect(find).not.toHaveBeenCalled();
  });
});
