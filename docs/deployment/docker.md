# Docker strategy

## Files

- [docker-compose.dev.yml](../../docker-compose.dev.yml) — local development: `postgres`, `redis`,
  `minio`/`minio-init` (S3-compatible object storage, Prompt 10 — `minio-init` is a one-shot bucket
  creator, not a long-running service), `api`, `import-worker` (the ADR-0029 Import Worker
  deployable, Prompt 10 — `pnpm --filter @saas-inventory/api worker:import:dev`, a separate
  container from `api`, never the same process), `web`. The app services run via `pnpm dev`/
  `worker:import:dev` against a bind-mounted repo for fast iteration (no image build required).
  Postgres/Redis/MinIO are bound to `127.0.0.1` only, for local convenience.
- [docker-compose.prod.yml](../../docker-compose.prod.yml) — production: `postgres`, `redis`,
  `api`, `web`, `caddy`. `api` and `web` are built from the multi-stage Dockerfiles in
  [infrastructure/docker/](../../infrastructure/docker/). Postgres and Redis publish **no** ports —
  they are reachable only from other containers on the compose network. `caddy` is the only
  service exposed on `80`/`443` and reverse-proxies `/api/*` to `api` and everything else to `web`.
  **Not yet updated for Prompt 10** — a production object-storage endpoint (managed S3 or a
  production-grade MinIO deployment) and an `import-worker` service/image are real, open work for
  FASE 21 (Production Deployment); `docker-compose.prod.yml` and `infrastructure/docker/` are
  deliberately out of this phase's scope, same as this file's own `## Status` note below already
  establishes for the dev/prod split in general.

  **Decision J-5 (2026-11-11, design only):** the planned production database is a **managed PostgreSQL**
  ([environments.md](../architecture/environments.md)). The `postgres` and `redis` services in `docker-compose.prod.yml` are
  scaffolding for a self-hosted layout that is **not** the target architecture, and the file does not describe a deployed
  environment (it has not been run end-to-end; no staging or production is configured and no provider is selected). Its
  database connection placeholder is not the target either: no application connection uses the PostgreSQL bootstrap login or a
  superuser, and each service has its own role (K9/J-3 — [ADR-0043](../decisions/0043-global-identity-and-tenant-memberships.md),
  conceptual catalogue; no such roles exist yet). The file is **not** to be treated as a production artifact, and this note
  authorises neither changing it nor deploying anything.

## n8n

n8n is treated as separate infrastructure, not a service in either compose file here — it is not
coupled to the backend's build or lifecycle. The **Event Processor** deployable (FASE 15) needs
`N8N_EVENTS_ENABLED`, `N8N_EVENTS_WEBHOOK_URL`, `N8N_EVENTS_AUTH_TOKEN` and
`N8N_EVENTS_TIMEOUT_MS` to forward events to it (the `api` service itself makes no outbound n8n
call); it never receives or stores the Telegram bot token, which n8n owns exclusively (ADR-0012).
The full production worker service is wired up in FASE 21. See
[integrations/n8n.md](../integrations/n8n.md).

## Secrets

Neither compose file contains real secret values. Required secrets (`POSTGRES_PASSWORD`,
`JWT_SECRET`, `JWT_REFRESH_SECRET`, `N8N_EVENTS_AUTH_TOKEN`, ...) are read from the environment via
`${VAR:?set VAR}`, which makes `docker compose` fail fast with a clear error if a required secret
is missing, instead of silently starting with an empty value. Production secrets are provided
through the deployment environment (e.g. an `.env` file outside version control, or a secret
manager), never hardcoded in the compose files.

## Networking

- Dev: `api`/`web` reach Postgres/Redis by service name (`postgres`, `redis`) on the default
  compose network; the app ports are also published to localhost for direct access from the host.
- Prod: only `caddy` is published externally. `postgres` and `redis` are never exposed publicly,
  per [SECURITY.md](../../SECURITY.md).

## Deployment architecture

```mermaid
flowchart TB
    Internet(("Internet"))

    subgraph Host["Docker host"]
        Caddy["caddy\n(reverse proxy, TLS termination)\nports 80/443 published"]

        subgraph Internal["Internal Docker network — no published ports"]
            Web["web (Next.js)\nbuilt from infrastructure/docker/web.Dockerfile"]
            Api["api (NestJS)\nbuilt from infrastructure/docker/api.Dockerfile"]
            Postgres[("postgres")]
            Redis[("redis")]
        end
    end

    N8N["n8n\n(separate infrastructure,\nnot in this compose file)"]

    Internet --> Caddy
    Caddy -- "/*" --> Web
    Caddy -- "/api/*" --> Api
    Api --> Postgres
    Api --> Redis
    Api -- "webhook" --> N8N
```

Only `caddy` is reachable from outside the Docker host. `web` and `api` are reachable only via
Caddy; `postgres` and `redis` are reachable only from `api`, never published and never reachable
from `web` or the internet, per [multi-tenancy.md](../architecture/multi-tenancy.md) and
[SECURITY.md](../../SECURITY.md) — the frontend has no path to the database that doesn't go
through the API.

## Status

This is infrastructure scaffolding. `docker-compose.dev.yml`/`docker-compose.prod.yml` and the
Dockerfiles have not been run end-to-end (no Docker runtime is available in this environment) —
the API's own build/boot was validated directly with Node during Prompt 00 (see its final report),
but the containerized path itself is exercised in the Infrastructure phase (FASE 2 of the
[roadmap](../roadmap/roadmap.md)).
