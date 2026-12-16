import { BadRequestException, ForbiddenException, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { isUUID } from 'class-validator';
import type { FastifyRequest } from 'fastify';
import { PlatformAdminsRepository } from '../../auth/repositories/platform-admins.repository';
import { PlatformSupportSessionsRepository, type SupportSessionMode } from '../../auth/repositories/platform-support-sessions.repository';
import { SUPPORT_SESSION_MODE_KEY } from '../decorators/require-support-session.decorator';
import { epochMatches } from '../../auth/platform-admin-lifecycle/platform-admin-lifecycle.core';
import { assertPlatformAdminActive } from './assert-platform-admin-active';

/**
 * ADR-0036 — the second, additional gate every `@RequireSupportSession()` route needs beyond
 * `@PlatformOnly()`. Runs after `TenantGuard` in the chain (registered per-route via
 * `@UseGuards()`, not globally — only the small, curated set of support-scoped controllers uses
 * it) and answers "does this platform admin currently have a live, unexpired support session on
 * this exact `:tenantId`, in at least the required mode."
 *
 * Deliberately reads a live DB row on every call (`findActiveForAdminAndTenant`), never a JWT
 * claim or anything cached — a session ended or expired must stop working on its very next
 * request, the same "live-check, not frozen-into-a-token" principle `TenantGuard` already applies
 * to tenant/user/identity/membership status (PROMPT 011-A/011-B, ADR-0033). The `:tenantId` route
 * param is trusted only as the *lookup key* into that row, never as authorization by itself — a
 * platform admin with a live session on tenant A cannot satisfy this guard for tenant B by simply
 * changing the URL, because no row exists for that pair.
 */
@Injectable()
export class SupportSessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly supportSessionsRepository: PlatformSupportSessionsRepository,
    private readonly platformAdminsRepository: PlatformAdminsRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredMode = this.reflector.getAllAndOverride<SupportSessionMode | undefined>(SUPPORT_SESSION_MODE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredMode) {
      return true;
    }

    const request = context.switchToHttp().getRequest<FastifyRequest>();
    if (!request.platformPrincipal) {
      throw new ForbiddenException('Platform admin context required.');
    }
    const tenantId = (request.params as Record<string, string | undefined>)?.['tenantId'];
    if (!tenantId) {
      // Programmer error (a route decorated with @RequireSupportSession must carry :tenantId) —
      // never a client-facing condition, so this is not the generic "no session" 403 below.
      throw new ForbiddenException('Route is missing :tenantId.');
    }

    // Guards run BEFORE the route's ParseUUIDPipe, so this raw param would otherwise reach PostgreSQL as a malformed uuid
    // (22P02 -> HTTP 500; GAP-F19-PARSE-UUID). Same check, same answer as the pipe: 400 before any read.
    if (!isUUID(tenantId)) {
      throw new BadRequestException('Validation failed (uuid is expected)');
    }

    // WSR-H6 U1: live admin status on every curated support request, any method (fail closed), before the session read.
    const admin = await assertPlatformAdminActive(this.platformAdminsRepository, request.platformPrincipal.adminId, request.platformPrincipal.credentialsVersion);

    const session = await this.supportSessionsRepository.findActiveForAdminAndTenant(request.platformPrincipal.adminId, tenantId);
    // B1b: a session started under an older credentials epoch (before a disable / re-enable / password change) is never valid.
    if (!session || !epochMatches(session.credentialsValidSince, admin.credentialsValidSince)) {
      throw new ForbiddenException('No active support session for this tenant. Start one from the tenant detail page.');
    }
    if (requiredMode === 'write' && session.mode !== 'write') {
      throw new ForbiddenException('This operation requires an intervention (SUPPORT_WRITE) session, not a read-only one.');
    }

    request.supportSession = {
      supportSessionId: session.id,
      tenantId: session.tenantId,
      mode: session.mode as 'read' | 'write',
      reason: session.reason,
      startedAt: session.startedAt,
      expiresAt: session.expiresAt,
    };
    return true;
  }
}
