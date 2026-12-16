-- FASE 19 B1b (ADR-0032 addendum 2026-12-15) — the platform-admin credentials epoch. ADDITIVE, no data rewrite, no new grant (app_platform already has table-level
-- SELECT/INSERT/UPDATE on the three tables). `platform_admins.credentials_valid_since` is NOT NULL DEFAULT now(): existing admins get the migration time, so every
-- platform access token issued before this migration (it carries no `cv` claim) stops validating once the code is deployed — a one-time forced re-login of platform
-- admins, intended. The two other columns are NULLABLE and stay NULL for rows issued before B1b; a NULL epoch is never valid (they are expired/short-lived anyway).
-- Operational reversibility: the columns can be dropped by a later migration (never by editing this one); the code that reads them must be rolled back first.
ALTER TABLE "platform_admins" ADD COLUMN "credentials_valid_since" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_admin_refresh_tokens" ADD COLUMN "credentials_valid_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "platform_support_sessions" ADD COLUMN "credentials_valid_since" timestamp with time zone;