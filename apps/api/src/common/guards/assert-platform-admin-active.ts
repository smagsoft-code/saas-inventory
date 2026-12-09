import { ForbiddenException } from '@nestjs/common';
import type { PlatformAdminsRepository } from '../../auth/repositories/platform-admins.repository';

/**
 * WSR-H6 U1 / ADR-0036 — live status check of the platform admin behind a support-associated request.
 * Reads `platform_admins.status` on EVERY call (never the JWT, never a value cached from an earlier
 * request), so an admin disabled mid-session loses access on the very next request instead of when
 * the access token (~15 min) or the support session (~30 min) expires.
 *
 * Fails closed: a missing row, any status other than `active`, or ANY error while reading it ends in
 * the same 403. `adminId` is only ever a `platform_admins.id` lookup key here — it is never treated
 * as a `users.id` and grants nothing by itself.
 */
export async function assertPlatformAdminActive(
  platformAdminsRepository: Pick<PlatformAdminsRepository, 'findById'>,
  adminId: string,
): Promise<void> {
  let active = false;
  try {
    const admin = await platformAdminsRepository.findById(adminId);
    active = admin?.status === 'active';
  } catch {
    active = false;
  }
  if (!active) {
    throw new ForbiddenException('Platform admin access is not active.');
  }
}
