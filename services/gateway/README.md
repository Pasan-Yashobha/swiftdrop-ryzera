# Gateway service

The single entry point of SwiftDrop. Spring Cloud Gateway (reactive), Java 21, port **8080**.
All Angular apps and merchant systems call `http://localhost:8080/api/v1/...`; the gateway checks
the caller and forwards the request to the right service.

## What it does

| Step | Behaviour |
|---|---|
| Correlation ID | Keeps the caller's `X-Correlation-Id` or creates one; sent to the service and returned in the response; one access-log line per request (no headers, tokens or bodies) |
| Authentication | Verifies Identity's RS256 access token with Identity's public keys (`/.well-known/jwks.json`): signature, expiry, issuer. The key set is cached and reloaded when a token names a key id the gateway does not know (Identity's key id is the RFC 7638 thumbprint of its key, so a new key is noticed). Missing or bad token: `401` |
| Authorization (coarse) | `/api/v1/admin/**` ADMIN (reports: ADMIN or DISPATCHER), `/api/v1/dispatch/**` DISPATCHER or ADMIN, `/api/v1/courier/**` COURIER or ADMIN. Everything else needs any valid token. Wrong role: `403`. **Services still enforce their own fine-grained rules.** |
| Rate limiting | Redis token bucket shared by all gateway instances. `429` when exceeded |
| Routing + circuit breaker | Prefix to service (table below). Service down or breaker open: `503` in the standard error format |
| CORS | Only the Angular origins in `CORS_ALLOWED_ORIGINS`. The gateway answers CORS (preflight included) on its own: the browser's `Origin` header is **not** passed on, so no service applies its own origin list again |
| Errors | Same JSON as Identity and Merchant: `timestamp, status, error, code, message, path, correlationId` |

The gateway **passes the `Authorization` header through unchanged**. Identity and Merchant also validate
the token themselves (defense in depth). It does not inject `X-User-*` headers.

### Not authenticated at the gateway (public)
`/api/v1/auth/**`, `/.well-known/**`, `/api/v1/public/**`, and the Merchant machine API
`/api/v1/oauth/token` and `/api/v1/merchant-api/**`. Merchant tokens and API keys are issued and checked by the
Merchant service (they are not Identity tokens). An `Authorization` header on these paths is ignored by the gateway,
so an expired token sent to `/auth/refresh` does not cause a 401.

Also open, for **GET only**: `/api/v1/dispatch/stream` (the dispatch console's live feed). A browser `EventSource` cannot
send an `Authorization` header, so the Dispatch service checks the one-time `?ticket=` itself. The ticket comes from
`POST /api/v1/dispatch/stream-ticket`, which is routed to Dispatch and stays behind a normal token (DISPATCHER or ADMIN).
The stream route has no circuit breaker (long-lived connection) and is rate limited per IP.

`/internal/**` is **never** routed or reachable from outside.

Merchant's development-only token endpoint (`/api/v1/dev/**`) is routed and left open **only** when `GATEWAY_DEV_ROUTES=true`
(default `false`; never enable it on AWS).

## Development tokens (local only)

Merchant's `/api/v1/dev/tokens` issues HS256 tokens so the admin console and merchant portal work before Identity is used.
When `DEV_JWT_HMAC_SECRET` is set, the gateway accepts those tokens **in addition to** Identity's RS256 tokens, and
`GATEWAY_DEV_ROUTES=true` routes `/api/v1/dev/**`. docker-compose sets both for local development.
**Never set either on AWS or in a demo that must look secure**: with them off (the default) only Identity's tokens work.

## Routes

| Path prefix | Service | Rate limit |
|---|---|---|
| `GET /api/v1/auth/providers` | identity | 5 req/s per IP (public limit: every sign-in page makes this call, so it must not use up the sign-in budget below) |
| `/api/v1/auth/**`, `/.well-known/**` | identity | 10 req/min per IP |
| `/api/v1/users/**`, `/api/v1/admin/users/**` | identity | 10 req/s per user |
| `/api/v1/merchants/**`, `/api/v1/admin/merchants/**` | merchant | 10 req/s per user |
| `/api/v1/merchant-api/**`, `/api/v1/oauth/token` | merchant | 30 req/s per credential |
| `/api/v1/parcels/**` | parcel | per user |
| `/api/v1/quotes/**`, `/api/v1/zones/**`, `/api/v1/admin/pricing/**`, `/api/v1/admin/zones/**` | pricing | per user |
| `/api/v1/dispatch/**` | dispatch | per user |
| `GET /api/v1/dispatch/stream` (live feed, no token, no breaker) | dispatch | per IP |
| `/api/v1/courier/**` | courier | per user |
| `/api/v1/public/tracking/**` | tracking | 5 req/s per IP |
| `GET /api/v1/tracking/{trackingNo}` (the customer app's lookup, no token) | parcel | 5 req/s per IP |
| `/api/v1/tracking/**` (live stream, no breaker; every other path under the prefix) | tracking | per user |
| `/api/v1/admin/audit-logs/**` | audit | per user |
| `/api/v1/admin/notifications/**` | notification | per user |
| `/api/v1/admin/webhooks/**` | webhook | per user |
| `/api/v1/admin/reports/**` | reporting | per user |
| `/api/v1/merchant/reports/**` (the merchant's own orders report; Reporting checks the MERCHANT role) | reporting | per user |
| `/api/v1/receipts/**` | document | per user |
| `GET /api/v1/admin/system/health` | handled by the gateway itself (feeds the System Status page, ADMIN only) | - |

Add a service: add one `.route(...)` in `RoutesConfig` and its URI in `application.yml`. Limits are in `application.yml`
(`swiftdrop.gateway.rate-limits`).

## Run it

```bash
docker compose up -d redis                    # Redis is needed for rate limiting
cd services/gateway
mvn spring-boot:run                           # port 8080; expects identity on 8081 and merchant on 8083 (see application.yml)
```

Or in Docker: paste `docker-compose.snippet.yml` into the root `docker-compose.yml`, then
`docker compose up -d --build gateway`.

Try it (Identity must be running):

```bash
curl -i http://localhost:8080/api/v1/users/me                       # 401, standard error body
curl -i -X POST http://localhost:8080/api/v1/auth/login -H "Content-Type: application/json" -d "{...}"
curl -i http://localhost:8080/api/v1/parcels/1                      # 401 without a token, 503 with a token until Parcel exists
curl -i http://localhost:8080/actuator/health
```

### Point the Angular apps at the gateway
In the frontend dev proxy (`proxy.conf.json`), send `/api` to `http://localhost:8080` instead of `8081`/`8083`.
Optionally set `GOOGLE_REDIRECT_URI` to `http://localhost:8080/api/v1/auth/google/callback`
(and add it in the Google console).

## Settings (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `IDENTITY_URI`, `MERCHANT_URI`, `PARCEL_URI`, ... | `http://localhost:808x` | where each service runs |
| `IDENTITY_JWKS_URI` | `${IDENTITY_URI}/.well-known/jwks.json` | public keys used to verify tokens |
| `DEV_JWT_HMAC_SECRET` | empty (off) | local development only: also accept HS256 dev tokens signed with this secret |
| `GATEWAY_DEV_ROUTES` | `false` | expose Merchant's dev-token endpoint (local development only) |
| `JWT_ISSUER` | `swiftdrop-identity` | expected `iss` claim |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:4200,http://localhost:4201,http://localhost:4202` | browser origins allowed (customer app, merchant portal, admin console) |
| `SPRING_DATA_REDIS_HOST/PORT/PASSWORD` | `localhost / 6379 / dev_redis_pw` | rate limit store |

## Tests
`mvn verify` runs `GatewayIntegrationTest` (needs Docker: it starts a real Redis) and enforces 70% line coverage (JaCoCo).
It checks: 401 without token, public routes, token forwarding and correlation ID, forged/expired/wrong-issuer tokens, a
token signed with a new key id after Identity restarted (key set reload), role rules (customer vs admin vs dispatcher),
`/internal/**` blocked, CORS answered by the gateway only (the `Origin` header is not forwarded), the merchant reports
route, the dispatch live feed (open for GET without a token, streamed without buffering, no circuit breaker) and its
ticket endpoint (DISPATCHER/ADMIN only), 503 when a service is down (the test uses a just-released port), 404 format, 429
rate limit, system health.

## Known limits
- A `429` from the rate limiter has an empty body (status only); other errors use the JSON format.
- Rate limiting by IP uses the connection's address. Behind a load balancer the real client IP needs the
  forwarded-header settings of Spring Cloud Gateway (to do for the AWS deployment).
- `/actuator/health` and `/actuator/prometheus` are open on port 8080 for probes and Prometheus; on AWS only `/api` is exposed by the load balancer.
