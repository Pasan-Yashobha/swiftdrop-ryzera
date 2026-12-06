# SwiftDrop: Parcel Delivery & Courier Management System

Stack: Angular, Java Spring Boot, PostgreSQL (AWS RDS), RabbitMQ, Docker, Kubernetes, AWS CDK or OpenTofu, Actuator + Prometheus + Grafana.
Local development uses Docker Compose (Postgres runs in a container); the cloud deployment uses RDS.

Enterprise application development group project (10 members).

## Quick start (whole platform)

Docker Desktop needs about 7 GB of memory: the 14 Spring Boot services, PostgreSQL, RabbitMQ and Redis use roughly 5 GB
when they all run. No `.env` file is needed; to change ports or switch on Google sign-in and Gemini, copy
[`.env.example`](.env.example) to `.env` and edit it.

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
| **Assistant** | http://localhost:8093 | AI delivery assistant: the chat window of the customer app and the merchant portal, and the MCP tools at `/mcp`. Works without any key; `GEMINI_API_KEY` switches the wording to Gemini (see [AI delivery assistant](#ai-delivery-assistant)) |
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
| `POSTGRES_MAX_CONNECTIONS` | `200` | connection limit of the Postgres container; eleven services keep 10 connections each, more than PostgreSQL's default of 100 |
| `JWT_PRIVATE_KEY_PEM` | empty | RS256 key of the Identity service. Empty = a new key per start, which invalidates every issued token on each restart. Make one with `openssl genrsa -out jwt-private.pem 2048` and put it on one line with `\n` for newlines (see `services/identity/README.md`) |
| `JVM_OPTS` | `-Xmx384m -XX:+UseSerialGC -Xss512k -XX:MaxMetaspaceSize=192m` | JVM options of every Spring Boot service (`JAVA_TOOL_OPTIONS`). The cap keeps the 14 services inside a 7-8 GB Docker VM; raise `-Xmx` if a service needs more |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | empty | with both set, Gemini phrases the assistant's answers; without them the built-in assistant answers (see [AI delivery assistant](#ai-delivery-assistant)) |
| `ASSISTANT_PARCEL_URL`, `ASSISTANT_TRACKING_URL` | `http://parcel:8080`, `http://tracking:8080` | where the assistant's `get_history` and `track_parcel` tools read; blank = clearly labelled sample data |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | empty | switch on "Continue with Google" (see [Sign in with Google](#sign-in-with-google)) |
| `GOOGLE_REDIRECT_URI` | `http://localhost:8081/api/v1/auth/google/callback` | register exactly this URI in the Google Cloud Console |
| `FRONTEND_URL`, `MERCHANT_FRONTEND_URL` | `http://localhost:4200`, `http://localhost:4201` | where a finished Google sign-in lands (customer app, merchant portal) |
| `COOKIE_SECURE` | `false` | `true` only when the apps are served over HTTPS: the auth cookies then get the `Secure` flag |
| `GATEWAY_DEV_ROUTES` | `true` | `/api/v1/dev/**` token shortcuts; **must be `false` on anything others can reach** |
| `DEV_JWT_HMAC_SECRET` | public dev value | secret of the HS256 development tokens; use a random value elsewhere |
| `ADMIN_CONSOLE_CONFIGURATION`, `MERCHANT_PORTAL_CONFIGURATION` | `development` | Angular build configuration; `production` removes the dev sign-in |

`infra/cloud/user-data.sh.tpl` (the AWS demo server) writes a hardened `.env` at first boot: random database, broker, Redis and
token secrets, a generated Identity signing key, no development routes and production Angular builds. SSH, the Mailpit inbox and
the RabbitMQ page stay closed unless you pass `admin_cidr_blocks` to Terraform.

## AI delivery assistant

A chat window in the customer app and the merchant portal (bottom right, after sign-in). It answers questions such as
"Where is my parcel?" and "How much to send 2 kg to Kandy?" by calling the real backend through MCP tools:
`track_parcel`, `get_history`, `list_zones` and `estimate_fee`, always with the signed-in user's own token. The same tools
are exposed as an MCP server at `http://localhost:8093/mcp` for any MCP client.

- **It works out of the box.** Without a key, a built-in rule-based assistant answers (English replies; it understands common
  English, Sinhala, Tamil and Singlish phrasings). No network, nothing to configure.
- **Gemini is optional.** Put `GEMINI_API_KEY` and `GEMINI_MODEL` (a current Flash-class model name from Google AI Studio)
  in `.env`, then `docker compose up -d assistant`. Gemini then phrases the answers; the tools and the rules stay the same.
- **SwiftDrop topics only.** A scope guard before the model, a strict system prompt and an output check after it keep it on
  parcels, fees, history and how SwiftDrop works. Anything else, and any attempt to change or read its rules, gets one
  fixed refusal. "Tuning" here means prompt, generation settings and guardrails; no model is trained.

Details, scope policy, example conversations and limits: [`services/assistant/README.md`](services/assistant/README.md).

## Sign in with Google

"Continue with Google" appears on the sign-in and sign-up pages of the customer app and the merchant portal once Google is
configured. It is off by default, because it needs an OAuth client that only you can create in your own Google Cloud
project. The step-by-step guide (about 15 minutes, no API to enable) is
[`docs/auth/google-oauth-setup.md`](docs/auth/google-oauth-setup.md). In short: create the client, register the redirect URI
`http://localhost:8081/api/v1/auth/google/callback`, put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env`, then run
`docker compose up -d identity`. Open the apps at `http://localhost:…` (not `127.0.0.1`), so the cookies match the redirect URI.

## Kubernetes

The whole system (14 services, the three web apps, PostgreSQL, RabbitMQ, Redis, Mailpit) is described for Kubernetes in
[`infra/k8s/`](infra/k8s/README.md): Kustomize manifests with ConfigMaps, Secrets, Services, Deployments and an Ingress, a
local overlay (kind, minikube or Docker Desktop with ingress-nginx), an optional monitoring overlay, and a Helm chart
(`infra/k8s/helm/swiftdrop`). The README there covers the cluster steps, the hosts file, secrets, sizing and troubleshooting.

```bash
kubectl apply -k infra/k8s/overlays/local      # after building the images and installing an ingress controller, see the README
```

## Repository layout

```
services/      one folder per microservice (Spring Boot, Maven)
frontend/      Angular workspace: merchant-portal, admin-console, customer-app
infra/         local Postgres init, RabbitMQ definitions, Prometheus, Grafana config, plus cloud/ and k8s/ (manifests and Helm chart)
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
