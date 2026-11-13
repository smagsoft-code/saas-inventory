import { BadRequestException, ForbiddenException, type ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import type { PlatformSupportSessionsRepository } from '../../auth/repositories/platform-support-sessions.repository';
import { SupportSessionGuard } from './support-session.guard';

/**
 * GAP-F19-PARSE-UUID — guards run BEFORE a route's ParseUUIDPipe, so `:tenantId` (read raw from
 * `request.params`) must be validated here before it becomes a PostgreSQL parameter, or a malformed
 * value surfaces as 22P02 -> HTTP 500. No database: the repository is a stand-in and the assertion
 * is that it is never reached.
 */
const TENANT = '0190a2c4-7b1e-7c3a-9f10-2d4e5f607182';
const ADMIN = '0190a2c4-7b1e-7c3a-9f10-2d4e5f607183';

function build(opts: { mode?: 'read' | 'write' | undefined; principal?: boolean; session?: unknown }) {
  const find = vi.fn().mockResolvedValue(opts.session);
  const repo = { findActiveForAdminAndTenant: find } as unknown as PlatformSupportSessionsRepository;
  const reflector = { getAllAndOverride: vi.fn().mockReturnValue(opts.mode) } as unknown as Reflector;
  const guard = new SupportSessionGuard(reflector, repo);
  const context = (tenantId: string | undefined): ExecutionContext => {
    const request: Record<string, unknown> = { params: tenantId === undefined ? {} : { tenantId } };
    if (opts.principal !== false) request.platformPrincipal = { adminId: ADMIN };
    return {
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
  };
  return { guard, find, context };
}

describe('SupportSessionGuard — :tenantId validation (GAP-F19-PARSE-UUID)', () => {
  const MALFORMED = ['not-a-uuid', '123', '00000000-0000-0000-0000-00000000000Z', "' OR 1=1;--", '0190a2c4-7b1e-7c3a-9f10-2d4e5f60718', '0190a2c4-7b1e-7c3a-9f10-2d4e5f6071822'];

  it.each(MALFORMED)('rejects %j with 400 and never queries the database', async (bad) => {
    const { guard, find, context } = build({ mode: 'read' });
    await expect(guard.canActivate(context(bad))).rejects.toBeInstanceOf(BadRequestException);
    expect(find).not.toHaveBeenCalled();
  });

  it('answers with the same message ParseUUIDPipe uses', async () => {
    const { guard, context } = build({ mode: 'read' });
    await expect(guard.canActivate(context('not-a-uuid'))).rejects.toThrow('Validation failed (uuid is expected)');
  });

  it.each([TENANT, TENANT.toUpperCase()])('passes a well-formed uuid (%s) on to the session lookup', async (ok) => {
    const { guard, find, context } = build({ mode: 'read', session: undefined });
    await expect(guard.canActivate(context(ok))).rejects.toBeInstanceOf(ForbiddenException); // no live session -> 403, not 400
    expect(find).toHaveBeenCalledWith(ADMIN, ok);
  });

  it('an unknown-but-well-formed tenant keeps its 403 (the check is not over-broad)', async () => {
    const { guard, context } = build({ mode: 'write', session: undefined });
    await expect(guard.canActivate(context(TENANT))).rejects.toThrow(/No active support session/);
  });

  it('a non-platform caller is still refused with 403 before the param is looked at', async () => {
    const { guard, find, context } = build({ mode: 'read', principal: false });
    await expect(guard.canActivate(context('not-a-uuid'))).rejects.toBeInstanceOf(ForbiddenException);
    expect(find).not.toHaveBeenCalled();
  });

  it('a route without @RequireSupportSession is not affected', async () => {
    const { guard, find, context } = build({ mode: undefined });
    await expect(guard.canActivate(context('not-a-uuid'))).resolves.toBe(true);
    expect(find).not.toHaveBeenCalled();
  });

  it('a live session is returned as before', async () => {
    const session = { id: 's1', tenantId: TENANT, mode: 'read', reason: 'r', startedAt: new Date(), expiresAt: new Date(Date.now() + 1000) };
    const { guard, context } = build({ mode: 'read', session });
    await expect(guard.canActivate(context(TENANT))).resolves.toBe(true);
  });
});
