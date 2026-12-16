import { Inject, Injectable } from '@nestjs/common';
import { PLATFORM_DATABASE } from '../../database/database.module';
import type { PlatformDatabase } from '../../database/platform-client';
import {
  changePlatformAdminPassword,
  disablePlatformAdmin,
  enablePlatformAdmin,
  type ChangePasswordOptions,
  type DisableOptions,
  type EnableOptions,
  type LifecycleResult,
} from './platform-admin-lifecycle.core';

/**
 * FASE 19 B1b (ADR-0032 addendum 2026-12-15) — disable / re-enable / password change of a platform admin.
 *
 * Deliberately NOT exposed over HTTP (owner decision): it is used by the operator scripts (`database/seeds/platform-admin-lifecycle.ts`,
 * `database/seeds/platform-admin.ts`), which call the same framework-free functions of `platform-admin-lifecycle.core.ts` on their own `app_platform` connection,
 * and by tests. Every operation is a single `app_platform` transaction (see the core for the guarantees). Authorization of the operator is the possession of the
 * `APP_PLATFORM_DATABASE_URL` credential — there is no authenticated operator identity, so the audit actor is `system`.
 */
@Injectable()
export class PlatformAdminLifecycleService {
  constructor(@Inject(PLATFORM_DATABASE) private readonly platformDb: PlatformDatabase) {}

  disable(options: DisableOptions): Promise<LifecycleResult> {
    return disablePlatformAdmin(this.platformDb, options);
  }

  enable(options: EnableOptions): Promise<LifecycleResult> {
    return enablePlatformAdmin(this.platformDb, options);
  }

  changePassword(options: ChangePasswordOptions): Promise<LifecycleResult> {
    return changePlatformAdminPassword(this.platformDb, options);
  }
}
