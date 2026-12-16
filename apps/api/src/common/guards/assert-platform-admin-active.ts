import { ForbiddenException } from '@nestjs/common';
import type { PlatformAdminRow, PlatformAdminsRepository } from '../../auth/repositories/platform-admins.repository';

/**
 * WSR-H6 U1 / ADR-0036 / ADR-0032 addendum 2026-12-15 — live check of the platform admin behind a request.
 * Reads `platform_admins` on EVERY call (never the JWT, never a value cached from an earlier request), so an admin
 * disabled mid-session loses access on the very next request instead of when the access token (~15 min) or the
 * support session (~30 min) expires.
 *
 * B1b adds the credentials epoch: the token's `cv` claim must EQUAL `platform_admins.credentials_valid_since`. A token
 * issued before a disable / re-enable / password change carries an older value and is refused for good, even after the
 * admin is active again. A token without `cv` (issued before B1b) is refused too.
 *
 * Fails closed: a missing row, any status other than `active`, a missing / different epoch, or ANY error while reading
 * ends in the same 403. `adminId` is only ever a `platform_admins.id` lookup key here — it is never treated as a
 * `users.id` and grants nothing by itself. Returns the row it just read so callers can compare other credentials
 * (support sessions) against the same epoch without a second read.
 */
export async function assertPlatformAdminActive(
  platformAdminsRepository: Pick<PlatformAdminsRepository, 'findById'>,
  adminId: string,
  credentialsVersion: number | undefined,
  options: { allowInactive?: boolean } = {},
): Promise<PlatformAdminRow> {
  let admin: PlatformAdminRow | undefined;
  let valid = false;
  try {
    admin = await platformAdminsRepository.findById(adminId);
    valid = (options.allowInactive === true || admin?.status === 'active') && admin !== undefined && credentialsVersion !== undefined && admin.credentialsValidSince instanceof Date && admin.credentialsValidSince.getTime() === credentialsVersion;
  } catch {
    valid = false;
  }
  if (!valid || !admin) {
    throw new ForbiddenException('Platform admin access is not active.');
  }
  return admin;
}
