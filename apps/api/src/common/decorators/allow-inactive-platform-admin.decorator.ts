import { SetMetadata } from '@nestjs/common';

/**
 * ADR-0032 addendum 2026-12-15 (F19-PLATFORM-ADMIN-STATUS, B1a) — waives ONLY the live
 * `platform_admins.status` check that `TenantGuard` runs on every `@PlatformOnly()` route, so a
 * non-active admin can still reach the handler. It waives nothing else: a verified access token, a
 * `platformPrincipal`, CSRF and every other control still apply.
 *
 * Read from the HANDLER only (`getAllAndOverride(KEY, [handler])`), never from the class: a marker on
 * a controller class is deliberately ignored, so it can never silently open every route of that
 * controller. Put it on a single method, and only where a disabled admin must still be able to act
 * (today: ending their own support session). Never on a `@Public()` route.
 */
export const ALLOW_INACTIVE_PLATFORM_ADMIN_KEY = 'allowInactivePlatformAdmin';
export const AllowInactivePlatformAdmin = () => SetMetadata(ALLOW_INACTIVE_PLATFORM_ADMIN_KEY, true);
