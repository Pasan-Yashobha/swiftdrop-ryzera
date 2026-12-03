# SwiftDrop: Parcel Delivery & Courier Management System

Stack: Angular, Java Spring Boot, PostgreSQL (AWS RDS), RabbitMQ, Docker, Kubernetes, AWS CDK or OpenTofu, Actuator + Prometheus + Grafana.
Local development uses Docker Compose (Postgres runs in a container); the cloud deployment uses RDS.

Enterprise application development group project (10 members).

## Quick start (whole platform)

Docker Desktop needs about 7 GB of memory: the 14 Spring Boot services, PostgreSQL, RabbitMQ and Redis use roughly 5 GB
when they all run. No `.env` file is needed.

```bash
docker compose up -d --build   # Postgres, RabbitMQ, Redis, Mailpit, the 14 services and the three web apps (the first build takes a while)
docker compose ps              # everything should become "healthy" (allow a few minutes after the first start)
```

Then open the web apps (they all talk to the API gateway, nothing else is needed):

| App | URL | For |
|---|---|---|
| **Customer app** | http://localhost:4200 | price estimate, booking, history, public tracking |
| **Merchant portal** | http://localhost:4201 | merchant console, dispatcher console, courier PWA, public tracking page |
| **Admin console** | http://localhost:4202 | audit log, pricing, notifications, reports, webhooks, documents, merchants, users |

For frontend work with hot reload, run one of these from `frontend/` (the backend stays in Docker):

```bash
npm start                     # merchant portal on http://localhost:4200 (dev proxy)
npm run start:admin           # admin console
npm run start:customer        # customer app
```

Optional extras:

```bash
docker compose --profile observability up -d   # Prometheus + Grafana
```

## Demo login credentials

All demo accounts share the default password: **`Password123!`**

| Role | Email | Password | Landing page |
|---|---|---|---|
| Admin | `admin@swiftdrop.com` | `Password123!` | `/welcome` |
| Merchant | `merchant@swiftdrop.com` | `Password123!` | `/dashboard` |
| Courier | `courier@swiftdrop.com` | `Password123!` | `/welcome` |
| Customer | `customer@swiftdrop.com` | `Password123!` | `/welcome` |

> These accounts are seeded by Flyway (`services/identity/src/main/resources/db/dev-seed`) in the **dev profile only**,
> which is what Compose uses by default. A deployment with another profile starts without any account; see the Identity README.
> Sign-up through the API only creates CUSTOMER, MERCHANT or COURIER accounts; ADMIN and DISPATCHER cannot be self-registered.

## Local service URLs

| Service | URL | Notes |
|---|---|---|
| **API gateway** | http://localhost:8080 | every `/api/v1/...` call of the web apps; JWT checks, rate limiting, CORS |
| **Identity** | http://localhost:8081 | auth, JWT (RS256) + JWKS, user management |
| **Merchant** | http://localhost:8083 | merchants, API keys, orders, bulk CSV, webhook settings |
| **Dispatch** | http://localhost:8084 | assigns couriers to parcels (manual or automatic) |
| **Pricing** | http://localhost:8085 | zones, rate cards, promo codes, fee estimates and quotes |
| **Tracking** | http://localhost:8087 | public tracking by tracking number + live updates (SSE); dev demo: `POST /api/v1/dev/tracking/simulate` |
| **Notification** | http://localhost:8088 | e-mail and SMS messages triggered by events |
| **Webhook** | http://localhost:8089 | webhook delivery to merchants with retries |
| **Reporting** | http://localhost:8090 | reports built from events |
| **Audit** | http://localhost:8091 | audit trail built from events |
| **Document** | http://localhost:8092 | receipts and invoices (PDF) |
| **Assistant** | http://localhost:8093 | chat assistant (needs `GEMINI_API_KEY` in `.env`; the MCP tools work without it) |
| **Parcel** | http://localhost:8094 | parcel life cycle, quote acceptance |
| **Courier** | http://localhost:8095 | courier profile, route board, proof of delivery |
| **RabbitMQ UI** | http://localhost:15672 | user/pass from `.env` (default: `swiftdrop` / `dev_rabbit_pw`) |
| **Mailpit inbox** | http://localhost:8025 | captures all outbound e-mail (receipts, password resets, status mails) |
| **PostgreSQL** | localhost:**5433** | one database per service; host port 5433 (not 5432) to avoid conflicts |
| **Prometheus** | http://localhost:9090 | `observability` profile only |
| **Grafana** | http://localhost:3001 | `observability` profile only |

Event contract between the services: [`docs/events/catalogue.md`](docs/events/catalogue.md).

## Configuration

Everything in `docker-compose.yml` is a **local development default** (dev profile, public secrets, development token routes).
To change a value, create a `.env` file next to it (it is git-ignored). Useful settings:

| Variable | Default | Meaning |
|---|---|---|
| `POSTGRES_PORT`, `GATEWAY_PORT` | `5433`, `8080` | host ports; change them when something else on your machine already uses them |
| `JWT_PRIVATE_KEY_PEM` | empty | RS256 key of the Identity service. Empty = a new key per start, which invalidates every issued token on each restart. Make one with `openssl genrsa -out jwt-private.pem 2048` and put it on one line with `\n` for newlines (see `services/identity/README.md`) |
| `JVM_OPTS` | `-Xmx384m -XX:+UseSerialGC -Xss512k -XX:MaxMetaspaceSize=192m` | JVM options of every Spring Boot service (`JAVA_TOOL_OPTIONS`). The cap keeps the 14 services inside a 7-8 GB Docker VM; raise `-Xmx` if a service needs more |
| `GEMINI_API_KEY` | empty | enables the chat assistant |
| `GATEWAY_DEV_ROUTES` | `true` | `/api/v1/dev/**` token shortcuts; **must be `false` on anything others can reach** |
| `DEV_JWT_HMAC_SECRET` | public dev value | secret of the HS256 development tokens; use a random value elsewhere |
| `ADMIN_CONSOLE_CONFIGURATION`, `MERCHANT_PORTAL_CONFIGURATION` | `development` | Angular build configuration; `production` removes the dev sign-in |

`infra/cloud/user-data.sh.tpl` (the AWS demo server) writes a hardened `.env` at first boot: random database, broker, Redis and
token secrets, a generated Identity signing key, no development routes and production Angular builds. SSH, the Mailpit inbox and
the RabbitMQ page stay closed unless you pass `admin_cidr_blocks` to Terraform.

## Repository layout

```
services/      one folder per microservice (Spring Boot, Maven)
frontend/      Angular workspace: merchant-portal, admin-console, customer-app
infra/         local Postgres init, RabbitMQ definitions, Prometheus, Grafana config, plus cloud/ and k8s/
templates/     Dockerfile template for services
.github/       CI workflows
docs/          design documents, event catalogue and diagrams
```

## Troubleshooting

- **`/bin/bash^M: bad interpreter` from the Postgres container.** A script was checked out with Windows line endings.
  `.gitattributes` keeps shell scripts, Dockerfiles and templates on LF; fix an old checkout with
  `git add --renormalize . && git checkout -- infra templates`, then run `docker compose down -v`, because Postgres only
  runs its init script when the data volume is created.
- **`port is already allocated` (5433 or 8080).** Set `POSTGRES_PORT` / `GATEWAY_PORT` in `.env`.
- **Pricing says a parcel "cannot be priced".** Pricing needs zones named after the cities and a rate card for each route
  (admin console, Pricing). Compose runs Pricing with the `demo` profile, which seeds Colombo, Kandy, Galle and Jaffna with
  rate cards for every route between them (`services/pricing/src/main/resources/db/demo-seed`).
- **Containers get killed or the machine swaps.** Give Docker Desktop more memory, or start only what you need, for example
  `docker compose up -d gateway identity pricing parcel dispatch courier tracking`.
- **Image pulls or Maven downloads fail with TLS or EOF errors.** The network dropped the connection; run the command again.

## Adding a new service

1. Create `services/<name>/` with a Maven `pom.xml` and `src/`.
2. Copy `templates/Dockerfile.service` to `services/<name>/Dockerfile`.
3. Add the service block to `docker-compose.yml` (set `SERVER_PORT: 8080` if the service defaults to another port: inside the
   network every service listens on 8080) and add it to the CI matrix in `.github/workflows/ci.yml`.
4. Expose `/actuator/health` and `/actuator/prometheus`, and add it to `infra/prometheus/prometheus.yml`.
5. Read secrets from environment variables only. Never hard-code them.

## Rules

- Local passwords in `docker-compose.yml` are dev-only defaults. Never commit `.env` or any real secret.
- Every PR needs one review and a green CI run.
- Minimum 70% test coverage per service.
