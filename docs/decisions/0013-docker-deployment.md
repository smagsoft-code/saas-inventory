# ADR-0013: Docker-based Deployment

## Status

Accepted

## Context

The platform needs a deployment model a small team can run and reason about, consistent between
development and production, that keeps the database and cache off the public internet and puts a
single, well-understood component (a reverse proxy) in charge of TLS and public exposure. See
[docker.md](../deployment/docker.md).

## Decision

Docker containers for every component (`web`, `api`, `postgres`, `redis`), orchestrated with
Docker Compose — `docker-compose.dev.yml` for local development, `docker-compose.prod.yml` for
production, both scaffolded in Prompt 00. Caddy is the reverse proxy, the only container with
published ports in production, handling TLS termination and routing `/api/*` to `api` and
everything else to `web`. See the deployment architecture diagram in
[docker.md#deployment-architecture](../deployment/docker.md#deployment-architecture).

## Alternatives considered

- **Kubernetes.** Provides more sophisticated orchestration (auto-scaling, rolling deploys,
  self-healing) but at a large operational-complexity cost that isn't justified at current or
  near-term scale — see [scalability.md](../architecture/scalability.md); Docker Compose is
  sufficient for the "single deployable modular monolith + a handful of supporting containers"
  shape this architecture describes. Revisit if/when the platform's scale or team size changes the
  calculus.
- **A managed PaaS (e.g. Render, Railway, Fly.io) instead of self-managed Docker Compose.** Not
  rejected outright — remains a plausible way to *run* the same Docker images — but not decided
  here; this ADR fixes "the unit of deployment is a set of Docker containers," not which
  infrastructure provider runs them. `PENDING DECISION` on hosting provider, tracked for FASE 16
  (Production Deployment) in the [roadmap](../roadmap/roadmap.md).
- **Nginx instead of Caddy as reverse proxy.** Caddy was already the approved choice in Prompt 00
  primarily for automatic TLS certificate management (no manual Let's Encrypt/certbot setup); no
  requirement surfaced in this architecture phase argues for reopening it.

## Consequences

- `postgres` and `redis` publish no ports in production — reachable only from `api` on the internal
  Docker network — per [SECURITY.md](../../SECURITY.md#docker-security), already reflected in
  `docker-compose.prod.yml`.
- Rolling out a new version means building new `api`/`web` images and redeploying the compose
  stack; rollback means redeploying the previous image tag — no blue/green or canary mechanism is
  designed yet (`PENDING DECISION`, FASE 16).
- Secrets are injected as environment variables from outside version control (see
  [docker.md#secrets](../deployment/docker.md#secrets)) — a dedicated secret manager is an
  optional future upgrade, not required by this decision.

## Addendum (2026-11-11) — Base de datos de producción: PostgreSQL gestionada (decisión J-5)

Fuente normativa: [ADR-0043](0043-global-identity-and-tenant-memberships.md), «Consolidación documental de las
decisiones J-1 a J-5…». Texto histórico conservado arriba. **Decisión `APROBADA — DISEÑO` (2026-11-11), exclusivamente
de diseño: no autoriza implementación, despliegue ni operaciones de infraestructura.**

- El modelo **previsto** para la base de datos de producción es **PostgreSQL gestionada**, como ya expresaba
  [environments.md](../architecture/environments.md). Docker Compose con un contenedor `postgres` es **andamiaje local
  o de desarrollo**, no la arquitectura objetivo de producción.
- Se mantiene de este ADR la unidad de despliegue de la **aplicación** (contenedores `web`, `api`, `caddy` y los
  workers) y el reparto de puertos. Dejan de describir la arquitectura objetivo de producción las referencias a
  `postgres` como contenedor de producción (Decisión y Consecuencias) y el rollback por «redeploying the previous image
  tag» sin mecanismo diseñado, que sigue siendo `PENDING DECISION`.
- **No** se afirma que exista un proveedor seleccionado, que staging o producción estén configurados ni
  desplegados, ni que `docker-compose.prod.yml` represente un entorno real: la documentación lo describe como
  andamiaje no ejecutado ([docker.md](../deployment/docker.md)). Selección del proveedor, configuración, credenciales,
  copias, restauración probada, orden de despliegue y rollback siguen **pendientes de evidencia** (K3; J-8 *[nota de vigencia 2026-11-12: J-8 quedó aprobado como diseño en ADR-0043, decisión D-4 (PostgreSQL 16.x, parche mínimo 16.15, orden de despliegue por fases); el proveedor y la versión de producción siguen sin definirse]*).
- La referencia «FASE 16 (Production Deployment)» de este ADR corresponde a la fase que el
  [roadmap](../roadmap/roadmap.md) denomina hoy **FASE 21 — Production Deployment**.
- Regla: ninguna conexión de aplicación utiliza el login de arranque de PostgreSQL ni un superusuario; cada servicio usa
  el rol que le corresponde (K9/J-3, catálogo conceptual en ADR-0043).
