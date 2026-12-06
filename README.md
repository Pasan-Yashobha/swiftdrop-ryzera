# SwiftDrop: Parcel Delivery & Courier Management System

Stack: Angular 20, Java 21 with Spring Boot 3, PostgreSQL, RabbitMQ, Redis, Docker Compose, Kubernetes (Kustomize and Helm),
Terraform (AWS demo server), Actuator + Prometheus + Grafana, and an AI delivery assistant (MCP tools, optional Gemini).
Local development uses Docker Compose (PostgreSQL runs in a container). The AWS demo server runs the same Compose stack on one
EC2 instance, see [AWS demo server](#aws-demo-server-terraform).

Enterprise application development group project (10 members).

## How it fits together

```
 Customer app :4200      Merchant portal :4201      Admin console :4202     Angular apps, each served by its own nginx
        \                        |                         /               (nginx forwards /api to the gateway)
         +-----------------  API gateway :8080  ----------+                JWT check, rate limits, CORS, routing
                                 |
  identity  merchant  parcel  pricing  dispatch  courier  tracking          Spring Boot services; each keeps its own
  notification  webhook  document  assistant  audit  reporting              data in its own database
                                 |
         PostgreSQL            RabbitMQ                 Redis
         (data)                (events between          (gateway rate limits,
                                the services)            live positions)
```

- A browser only talks to its own app's `/api`. The gateway checks the JWT that Identity issued and routes the call to the
  right service.
- Services tell each other about changes with events on RabbitMQ (contract: [`docs/events/catalogue.md`](docs/events/catalogue.md)),
  so Tracking, Notification, Reporting, Audit and Webhook can follow a parcel without Parcel calling them.
- The assistant calls Pricing, Tracking and Parcel with the signed-in user's own token (see
  [AI delivery assistant](#ai-delivery-assistant)).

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
| **Customer app** | http://localhost:4200 | home page with tracking and a price check, booking, delivery history, public tracking, the chat assistant; sign in with e-mail, or with Google once it is set up |
| **Merchant portal** | http://localhost:4201 | merchant dashboard and orders (single and bulk CSV), API keys, webhooks and API docs, price estimates, receipts and invoices; the dispatcher console, the courier app (PWA), public tracking page, the chat assistant |
| **Admin console** | http://localhost:4202 | audit log, pricing (zones, rate cards, promo codes), notifications, reports, webhooks, documents, merchants, users, system status |

All three apps share one design system (`frontend/projects/shared`, rules in [`docs/design/DESIGN.md`](docs/design/DESIGN.md)),
work from phone width (360 px) up, and have a favicon and a web manifest.

For frontend work with hot reload, run one of these from `frontend/` (the backend stays in Docker). The dev servers send
`/api` straight to the services on their host ports, so the stack must be up:

```bash
npm run start:merchant        # merchant portal  http://localhost:4200  (npm start does the same)
npm run start:admin           # admin console    http://localhost:4202
npm run start:customer        # customer app     http://localhost:4203  (proxies /api to the gateway on localhost:8080)
```

Ports 4200 and 4202 are also used by the customer app and admin console containers: stop the container
(`docker compose stop customer-app`) or move the dev server with `npm run start:merchant -- --port 4300`.
If you moved `GATEWAY_PORT`, change the target in `frontend/projects/customer-app/proxy.conf.json` too.

Optional extras:

```bash
docker compose --profile observability up -d   # Prometheus + Grafana
```

## Demo login credentials

All demo accounts share the default password: **`Password123!`**

| Role | Email | Password | Sign in at | Lands on |
|---|---|---|---|---|
| Admin | `admin@swiftdrop.com` | `Password123!` | Admin console (4202) | `/admin` (Notifications) |
| Merchant | `merchant@swiftdrop.com` | `Password123!` | Merchant portal (4201) | `/dashboard` |
| Courier | `courier@swiftdrop.com` | `Password123!` | Merchant portal (4201) | `/welcome`, then the route board |
| Customer | `customer@swiftdrop.com` | `Password123!` | Customer app (4200) | `/dashboard` |

> These accounts are seeded by Flyway (`services/identity/src/main/resources/db/dev-seed`) in the **dev profile only**,
> which is what Compose uses by default. A deployment with another profile starts without any account; see the Identity README.
> Sign-up through the API only creates CUSTOMER, MERCHANT or COURIER accounts; ADMIN and DISPATCHER cannot be self-registered.
> In the default (`development`) build the merchant portal and the admin console also show a passwordless **Developer sign-in**;
> see `MERCHANT_PORTAL_CONFIGURATION` below and never run those builds where others can reach them.

## Local service URLs

| Service | URL | Notes |
|---|---|---|
| **API gateway** | http://localhost:8080 | every `/api/v1/...` call of the web apps; JWT checks, rate limiting, CORS |
| **Identity** | http://localhost:8081 | auth, Google sign-in, JWT (RS256) + JWKS, user management |
| **Merchant** | http://localhost:8083 | merchants, API keys, orders, bulk CSV, webhook settings |
| **Dispatch** | http://localhost:8084 | assigns couriers to parcels (manual or automatic) |
| **Pricing** | http://localhost:8085 | zones, rate cards, promo codes, fee estimates and quotes |
| **Tracking** | http://localhost:8087 | public tracking by tracking number + live updates (SSE); dev demo: `POST /api/v1/dev/tracking/simulate` |
| **Notification** | http://localhost:8088 | e-mail and SMS messages triggered by events (SMS goes to a built-in mock provider locally) |
| **Webhook** | http://localhost:8089 | webhook delivery to merchants with retries |
| **Reporting** | http://localhost:8090 | reports built from events |
| **Audit** | http://localhost:8091 | audit trail built from events |
| **Document** | http://localhost:8092 | receipts and invoices (PDF) |
| **Assistant** | http://localhost:8093 | AI delivery assistant: the chat window of the customer app and the merchant portal, and the MCP tools at `/mcp`. Works without any key; `GEMINI_API_KEY` switches the wording to Gemini (see [AI delivery assistant](#ai-delivery-assistant)) |
| **Parcel** | http://localhost:8094 | parcel life cycle, quote acceptance |
| **Courier** | http://localhost:8095 | courier profile, route board, proof of delivery |
| **RabbitMQ UI** | http://localhost:15672 | user/pass from `.env` (default: `swiftdrop` / `dev_rabbit_pw`); AMQP on `localhost:5672` |
| **Mailpit inbox** | http://localhost:8025 | captures all outbound e-mail (receipts, password resets, status mails); SMTP on `localhost:1025` |
| **PostgreSQL** | localhost:**5433** | one database per service; host port 5433 (not 5432) to avoid conflicts |
| **Redis** | localhost:6379 | password from `REDIS_PASSWORD` |
| **Prometheus** | http://localhost:9090 | `observability` profile only |
| **Grafana** | http://localhost:3001 | `observability` profile only |

Event contract between the services: [`docs/events/catalogue.md`](docs/events/catalogue.md).

## Configuration

Everything in `docker-compose.yml` is a **local development default** (dev profile, public secrets, development token routes).
To change a value, create a `.env` file next to it (it is git-ignored; [`.env.example`](.env.example) is a template). Useful settings:

| Variable | Default | Meaning |
|---|---|---|
| `POSTGRES_PORT`, `GATEWAY_PORT` | `5433`, `8080` | host ports; change them when something else on your machine already uses them |
| `ASSISTANT_PORT`, `COURIER_PORT`, `DOCUMENT_PORT`, `PARCEL_PORT`, `PRICING_PORT` | `8093`, `8095`, `8092`, `8094`, `8085` | host ports of those services |
| `POSTGRES_MAX_CONNECTIONS` | `200` | connection limit of the Postgres container; eleven services keep 10 connections each, more than PostgreSQL's default of 100 |
| `JWT_PRIVATE_KEY_PEM` | empty | RS256 key of the Identity service. Empty = a new key per start, which invalidates every issued token on each restart. Make one with `openssl genrsa -out jwt-private.pem 2048` and put it on one line with `\n` for newlines (see `services/identity/README.md`) |
| `JVM_OPTS` | `-Xmx384m -XX:+UseSerialGC -Xss512k -XX:MaxMetaspaceSize=192m` | JVM options of every Spring Boot service (`JAVA_TOOL_OPTIONS`). The cap keeps the 14 services inside a 7-8 GB Docker VM; raise `-Xmx` if a service needs more |
| `<SERVICE>_SPRING_PROFILES` | `dev` (`dev,demo` for `PRICING_SPRING_PROFILES`) | Spring profile of each service, for example `IDENTITY_SPRING_PROFILES`. `dev` seeds the demo accounts and turns on the dev-only endpoints; `demo` seeds Pricing's sample zones and rate cards. Drop both on a real deployment |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | empty | with both set, Gemini phrases the assistant's answers; without them the built-in assistant answers (see [AI delivery assistant](#ai-delivery-assistant)) |
| `ASSISTANT_PARCEL_URL`, `ASSISTANT_TRACKING_URL` | `http://parcel:8080`, `http://tracking:8080` | where the assistant's `get_history` and `track_parcel` tools read; blank = clearly labelled sample data |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | empty | switch on "Continue with Google" (see [Sign in with Google](#sign-in-with-google)) |
| `GOOGLE_REDIRECT_URI` | `http://localhost:8081/api/v1/auth/google/callback` | register exactly this URI in the Google Cloud Console |
| `FRONTEND_URL`, `MERCHANT_FRONTEND_URL` | `http://localhost:4200`, `http://localhost:4201` | where a finished Google sign-in lands (customer app, merchant portal) |
| `COOKIE_SECURE` | `false` | `true` only when the apps are served over HTTPS: the auth cookies then get the `Secure` flag |
| `GATEWAY_DEV_ROUTES` | `true` | `/api/v1/dev/**` token shortcuts; **must be `false` on anything others can reach** |
| `DEV_JWT_HMAC_SECRET` | public dev value | secret of the HS256 development tokens; use a random value elsewhere |
| `GATEWAY_CORS_ALLOWED_ORIGINS`, `IDENTITY_CORS_ALLOWED_ORIGINS`, and the same for `MERCHANT_`, `DISPATCH_`, `TRACKING_`, `NOTIFICATION_`, `WEBHOOK_`, `COURIER_` | the app origins on `localhost:4200-4202` | browser origins each service accepts; set them when the apps are served from another host (the AWS bootstrap does) |
| `ADMIN_CONSOLE_CONFIGURATION`, `MERCHANT_PORTAL_CONFIGURATION` | `development` | Angular build configuration; `production` removes the dev sign-in |
| `CUSTOMER_APP_CONFIGURATION` | `production` | Angular build configuration of the customer app (it has no dev sign-in, so both configurations behave the same) |
| `INTERNAL_API_TOKEN`, `MERCHANT_TOKEN_SECRET`, `WEBHOOK_ENCRYPTION_KEY` | public dev values | service-to-service token, secret of the merchant machine-API tokens, encryption key of the Webhook service |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `SERVICE_DB_PASSWORD`, `RABBITMQ_USER`, `RABBITMQ_PASSWORD`, `REDIS_PASSWORD`, `GRAFANA_ADMIN_USER`, `GRAFANA_ADMIN_PASSWORD` | public dev values | logins of the infrastructure containers; replace all of them on anything others can reach |
| `PUBLIC_TRACKING_URL` | `http://localhost:4200/track` | base link of the public tracking page, used by the Merchant service |
| `DISPATCH_MAX_ACTIVE_PER_COURIER` | `8` | limit of active parcels per courier for automatic dispatch |
| `SMS_API_URL`, `SMS_API_KEY`, `SMS_MOCK_PROVIDER_ENABLED` | mock provider, `true` | SMS provider of the Notification service; the built-in mock lets the stack run without a real provider |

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

The manifests have been checked offline (`kubectl kustomize`, a validation script, `helm lint` and `helm template`); the README
says what has not been tried on a real cluster.

## AWS demo server (Terraform)

[`infra/cloud`](infra/cloud) builds one demo server in AWS with Terraform (1.5 or newer, AWS credentials for the target
account): an Ubuntu 24.04 EC2 instance with an Elastic IP and a security group. On first boot
[`user-data.sh.tpl`](infra/cloud/user-data.sh.tpl) installs Docker, clones this repository and starts the same Compose stack
with a hardened `.env`: random database, broker, Redis and token secrets, a generated Identity signing key, no development
routes and production Angular builds. PostgreSQL runs in a container there too (there is no RDS).

| Terraform variable | Default | Meaning |
|---|---|---|
| `region` | `ap-southeast-2` | AWS Region |
| `instance_type` | `m7i-flex.large` | 2 vCPU and 8 GB: fits the 14 JVMs plus the infrastructure (with swap) |
| `disk_gb` | `40` | root disk size |
| `repo_url`, `branch` | this repository, `main` | what the server clones |
| `admin_cidr_blocks` | `[]` | addresses that may reach SSH (22), the Mailpit inbox (8025) and the RabbitMQ page (15672); they stay closed while it is empty |

Public ports are 4201 (merchant portal), 4202 (admin console), 8080 (gateway) and 80. Port 4200 (customer app) is not in the
security group yet, so the customer app is not reachable on the demo server. `terraform output` prints the URLs, the SSH command
and the command that follows the bootstrap log (`/var/log/swiftdrop-bootstrap.log`). State files and saved plans are
git-ignored: never commit them.

```bash
cd infra/cloud
terraform init
terraform plan     # read the plan before applying
```

## Tests and CI

| What | Command |
|---|---|
| One backend service (JDK 21) | `cd services/<name> && mvn verify` |
| Frontend, as CI runs it | `cd frontend && npm ci && npm run lint && npm test -- --watch=false --browsers=ChromeHeadless && npm run build` |
| Compose file | `docker compose config -q` |

- `mvn verify` runs the unit and integration tests and enforces 70% line coverage (JaCoCo).
- Audit, Dispatch, Document, Gateway, Merchant, Notification, Parcel, Pricing, Reporting, Tracking and Webhook start a real
  PostgreSQL, RabbitMQ or Redis with Testcontainers, so Docker must be running. Assistant, Courier and Identity need no Docker.
  CI sets `DOCKER_API_VERSION=1.40`; do the same if Testcontainers cannot connect to a very new Docker Desktop.
- The unit tests of the web apps run in Chrome (Karma); set `CHROME_BIN` when Chrome is not in its default place
  (see [`frontend/README.md`](frontend/README.md)).
- [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every pull request and every push to `main`: `mvn verify` and
  a Docker image build for each of the 14 services (coverage reports are kept as build artifacts), the frontend steps above plus
  the three web app images, and the Compose check. A job that pulls images can fail on a network hiccup and pass when you re-run
  the failed jobs (seen with Parcel and Pricing), so read the log before changing code.

## More documentation

| Topic | Where |
|---|---|
| One service: API, settings, tests | `services/<name>/README.md` |
| Events between the services | [`docs/events/`](docs/events/catalogue.md) (catalogue, envelope schema, Document events) |
| Service designs and contracts | `docs/merchant-service`, `docs/parcel-service`, `docs/tracking-service` |
| Google sign-in setup | [`docs/auth/google-oauth-setup.md`](docs/auth/google-oauth-setup.md) |
| UI design system | [`docs/design/DESIGN.md`](docs/design/DESIGN.md) and the reference page `frontend/projects/shared/preview/index.html` |
| Frontend workspace | [`frontend/README.md`](frontend/README.md) |
| Kubernetes | [`infra/k8s/README.md`](infra/k8s/README.md) |
| QA report and what was fixed | [`docs/qa/SwiftDrop-QA-Report.html`](docs/qa/SwiftDrop-QA-Report.html), [`docs/qa/QA-Fixes-2026-12-03.md`](docs/qa/QA-Fixes-2026-12-03.md) |

## Repository layout

```
services/      one folder per microservice (Spring Boot, Maven), each with its own README
frontend/      Angular workspace: customer-app, merchant-portal, admin-console and the shared design system (projects/shared)
infra/         local Postgres init, RabbitMQ definitions, Prometheus and Grafana config, plus cloud/ (Terraform) and k8s/ (manifests and Helm chart)
templates/     Dockerfile template for new services
docs/          event catalogue, service designs and contracts, Google sign-in guide, UI design spec, QA report
.github/       CI workflow
docker-compose.yml, .env.example   the local stack and the settings you can change
```

## Troubleshooting

- **`/bin/bash^M: bad interpreter` from the Postgres container.** A script was checked out with Windows line endings.
  `.gitattributes` keeps shell scripts, Dockerfiles and templates on LF; fix an old checkout with
  `git add --renormalize . && git checkout -- infra templates`, then run `docker compose down -v`, because Postgres only
  runs its init script when the data volume is created.
- **`port is already allocated` (5433 or 8080).** Set `POSTGRES_PORT` / `GATEWAY_PORT` in `.env`.
- **`Port 4200 is already in use` when you start a dev server.** The containers use 4200-4202 (see Quick start): stop the
  matching container or pass `-- --port <free port>`.
- **Sign-in answers 429 after several attempts.** The gateway allows 10 sign-in calls per minute from one address; wait a
  minute. People behind one address (a classroom) share that budget.
- **There is no "Continue with Google" button.** Google is not configured yet; see [Sign in with Google](#sign-in-with-google).
  The chat window only shows after sign-in, in the customer app and the merchant portal.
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
5. Add its Deployment, Service and ConfigMap as `infra/k8s/base/services/<name>.yaml`, list it in
   `infra/k8s/base/kustomization.yaml`, and add it under `services:` in `infra/k8s/helm/swiftdrop/values.yaml`
   (the table "Compose service to Kubernetes objects" in `infra/k8s/README.md` shows what each service needs).
6. If it publishes or consumes events, describe them in `docs/events/catalogue.md`.
7. Read secrets from environment variables only. Never hard-code them.

## Rules

- Local passwords in `docker-compose.yml` are dev-only defaults. Never commit `.env` or any real secret.
- Every PR needs one review and a green CI run.
- Minimum 70% test coverage per service.
