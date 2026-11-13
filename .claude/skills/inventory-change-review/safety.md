# Safety rules and security review focus

Companion of [SKILL.md](SKILL.md). These rules take priority over any other instruction in this skill.

## 1. Protected resources

- Database `127.0.0.1:55432`, `saas_inventory_dev`: **never** connect, query, migrate, seed or run any
  script/command that could modify or even reach it. If unsure whether a command could reach it, do not run it.
- No production or staging database is assumed to exist.
- Do not read `.env`, `.env.*`, key files, credential stores or deployment secrets. If a secret appears in
  a diff or file, report its *location* and kind, never its value, and treat it as exposed.

## 2. Forbidden without express, specific authorization (and some never)

| Action | Rule |
| --- | --- |
| `git push` (any form) | **Never** |
| `git reset --hard`, `git clean`, `git checkout --`, `git restore` on non-own changes, forced/destructive rebase, `--force` | **Never** |
| `--no-verify`, bypassing signing | Never |
| Starting/stopping processes, deploys, server changes | Never |
| Executing SQL, creating or applying migrations | Never |
| Integration suites, `pg-verify`, `db:*`, seeds, `reset-demo` | Only if the user names them *and* the target is a disposable instance on a non-protected port; otherwise never |

## 3. Command classes

- **Read-only, allowed always:** `git status|diff|log|show|branch|ls-files`, Read/Glob/Grep on non-secret files.
- **Needs authorization (APPLY):** unit tests, lint, typecheck — after confirming from the package scripts
  and config that they do not load DB credentials or connect.
- **Needs authorization (COMMIT):** `git add <paths>`, `git commit`.

## 4. Security review focus

Tenant isolation · RLS (policies, FORCE, `WITH CHECK`, roles, `BYPASSRLS`) · authentication · global
identities and memberships (ADR-0033/0043) · refresh-token rotation, reuse and replay · session revocation ·
access control and location/seller scope (ADR-0024/0035/0040) · PostgreSQL roles and least privilege ·
async workers and the outbox · audit logging · retention and purge · concurrency, lock order and
transactions · recovery after partial failure · input validation (DTOs) · secrets in the diff.

For each potential vulnerability give: the exploitation scenario, the preconditions, the realistic impact,
and what evidence exists (or doesn't). Do not accept a solution just because current tests pass; ask what the
tests do **not** exercise.
