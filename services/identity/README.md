# Identity Service

Spring Boot service of the SwiftDrop platform (Member 2). It owns **identity & authentication**: user registration,
credential verification, JWT access token issuance (RS256 with published JWKS), refresh token rotation (RTR) with reuse
detection and session family tracking, account lockout defense against brute-force attacks, profile management, and RBAC
enforcement across all platform roles (`CUSTOMER`, `MERCHANT`, `COURIER`, `ADMIN`, `DISPATCHER`).

| Item | Value |
|---|---|
| Stack | Java 21, Spring Boot 3.5, Spring Data JPA, Flyway, Spring Security, Nimbus JOSE JWT |
| Database | PostgreSQL `identity_db`, role `identity_svc`, schema in `src/main/resources/db/migration/V1__init.sql` |
| Ports | `8080` inside container, `8081` on host (docker-compose) |
| Health and metrics | `/actuator/health` and `/actuator/prometheus` |
| JWKS endpoint | `/.well-known/jwks.json` and `/api/v1/auth/.well-known/jwks.json` |
| Events | `user.*` audit events through a transactional outbox to RabbitMQ (see "Events") |

## Sign-up and roles

`POST /api/v1/auth/signup` (and the first Google sign-in) let a person pick `CUSTOMER` (the default), `MERCHANT` or
`COURIER`. Any other role, `ADMIN` and `DISPATCHER` included, is refused with `400 VALIDATION_FAILED` (Google sign-in
ignores it and creates a customer). An admin gives
those roles with `PUT /api/v1/admin/users/{id}/role`.

## Google sign-in

Server-side authorization-code flow; setup for the owner in `docs/auth/google-oauth-setup.md`.

| Endpoint | What it does |
|---|---|
| `GET /api/v1/auth/providers` | `{"google": true}` only when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are both set. Public. |
| `GET /api/v1/auth/google?app=customer\|merchant&role=...` | Sets the `oauth_state`, `oauth_app` and `oauth_role` cookies (10 minutes) and redirects to Google. Not configured: `302` to `<app>/login?error=google_unavailable`. |
| `GET /api/v1/auth/google/callback` | Checks the state (constant time, single use), exchanges the code, signs the person in, sets the `refreshToken` cookie and redirects to `<app>/auth/callback`. |

`app` picks `FRONTEND_URL` (customer app, the default) or `MERCHANT_FRONTEND_URL` (merchant portal); no URL is ever taken
from the request. Failures redirect to `<app>/login?error=` `google_denied` (cancelled at Google), `google_failed` (state,
code exchange or anything unexpected), `google_unverified` (Google has not verified the email) or `google_blocked`
(administrator accounts, and accounts linked to a different Google account). Only a verified Google email creates or
links an account; a new account is `CUSTOMER` unless `MERCHANT` or `COURIER` was requested; an existing account keeps its
role. A Google sign-in that matches an existing password account links it, removes the password and revokes its sessions
(anti pre-hijacking). At start-up Identity logs the redirect URI to register at Google, or one warning when Google is off.

Every auth cookie is `HttpOnly`, `SameSite=Lax`, `Path=/api/v1/auth`; `Secure` follows `COOKIE_SECURE` (default `false`,
set `true` behind HTTPS).

## Signing key

Access tokens are RS256. Set `JWT_PRIVATE_KEY_PEM` (PKCS#8 or PKCS#1 PEM without a password; newlines may be written as
`\n`) so the key survives restarts. The public key is derived from it; `JWT_PUBLIC_KEY_PEM` is optional and must match
when set. Without a private key a temporary key pair is generated: fine for development, but every restart then
invalidates all issued tokens. The JWK `kid` is the RFC 7638 thumbprint of the public key, so a different key always has
a different id and the gateway (which reloads the key set when it sees an unknown `kid`) picks it up.

```bash
openssl genrsa -out jwt-private.pem 2048
# the same key as one line for an .env file or a secret:
awk 'NF {sub(/\r/, ""); printf "%s\\n", $0}' jwt-private.pem
```

## Demo accounts (dev profile only)

`admin@swiftdrop.com`, `merchant@swiftdrop.com`, `courier@swiftdrop.com` and `customer@swiftdrop.com` are created by the
Flyway migrations V2 and V3 in `src/main/resources/db/dev-seed`. Only `application-dev.yml` adds that folder to Flyway's
locations, so every other profile starts with an empty `users` table. There the first admin is made by hand: sign up,
then `update users set role = 'ADMIN' where email = '<that address>';` and sign in again. A database created by an older
version keeps its demo accounts; delete them before using it outside development.

## Deleting users

`DELETE /api/v1/admin/users/{id}` is a soft delete. It also releases the email address and the Google id (the row keeps
the placeholder email `deleted-<id>@deleted.invalid`) and drops name, phone and avatar, so the person can sign up, reset
a password or sign in with Google again. Migration V5 does the same for users deleted before it.

## Events

Identity writes these events to the `outbox_events` table in the same transaction as the change; a relay publishes them
every second to the `swiftdrop.events` topic exchange with publisher confirms (envelope:
`docs/events/envelope.schema.json`). When RabbitMQ is down they wait in the table and sign-in is not affected. The audit
service listens to `user.#`. `aggregateId` is the id of the user concerned and `data` holds ids and codes only (no email,
phone or name).

| eventType | When | data |
|---|---|---|
| `user.registered` | sign-up with a password or with Google | `userId, role, method` (`PASSWORD` or `GOOGLE`) |
| `user.locked` | the account is locked after too many failed sign-ins | `userId, failedAttempts, lockedUntil` |
| `user.unlocked` | an admin unlocks the account | `userId, actorId, actorRole` |
| `user.role_changed` | an admin changes the role (only when it really changes) | `userId, actorId, actorRole, previousRole, newRole` |
| `user.deleted` | an admin deletes the user | `userId, actorId, actorRole` |
| `user.password_changed` | a signed-in user changes their password | `userId` |
| `user.password_reset` | a password is set with a reset link | `userId` |

## Settings (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `JWT_PRIVATE_KEY_PEM`, `JWT_PUBLIC_KEY_PEM` | empty | signing key (see above) |
| `JWT_ISSUER` | `swiftdrop-identity` | `iss` claim of the tokens |
| `INTERNAL_API_TOKEN` | none (dev profile: `dev-internal-token`) | token of the `/internal/**` API |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:4200,http://localhost:4201,http://localhost:4202` | only matters when a browser calls Identity directly: the gateway answers CORS and does not forward `Origin` |
| `SPRING_RABBITMQ_HOST`, `_PORT`, `_USERNAME`, `_PASSWORD` | dev profile: `localhost`, `5672`, `swiftdrop`, `dev_rabbit_pw` | broker the events are published to |
