# SwiftDrop Dispatch Service

Part of the **SwiftDrop** Parcel Delivery & Courier Management System.
Implemented by **Member 6: W.A.I. Seelaka (234190R) - Group 11 (Ryzera)**.

## Overview
The Dispatch Service manages the unassigned parcel queue, monitors real-time courier workload, and assigns parcels to couriers either manually or automatically via pluggable assignment strategies.

## Technology Stack
- **Java 21** (Eclipse Temurin)
- **Spring Boot 3.4.3 / 3.5.x** (Spring MVC, Spring Data JPA, Spring Security, Spring AMQP)
- **PostgreSQL 16** (`dispatch_db`, owner `dispatch_svc`)
- **Flyway** schema migrations
- **RabbitMQ 3.13** (Topic exchange: `swiftdrop.events`, Dead-letter exchange: `swiftdrop.dlx`)
- **Server-Sent Events (SSE)** for real-time Dispatcher Console updates

## Key Architecture & Design Patterns
- **Strategy Pattern & Template Method**:
  - `AssignmentStrategy` interface
  - `AbstractCapacityAwareStrategy` template method ensuring capacity and availability checks
  - `LeastLoadedStrategy`: Chooses courier with minimum active deliveries; breaks ties with oldest `lastAssignedAt`
  - `ZoneBasedStrategy`: Prioritizes home zone match; cascades to neighbouring zones (10-min cache)
  - `AssignmentStrategyFactory`: Registry dynamically populated with all strategy beans
- **Transactional Outbox Pattern**:
  - Assignment mutations and outbox records saved atomically in one transaction
  - `OutboxRelay` background daemon relays events to `swiftdrop.events`
- **Concurrency Control**:
  - **Same parcel, two couriers**: Partial unique index on active assignments (`ux_assignment_active_parcel`) prevents duplicate assignment -> `409 Conflict`.
  - **Same courier, two parcels**: Pessimistic write lock (`SELECT ... FOR UPDATE`) with `@Version` ensures courier capacity is never exceeded -> `422 Unprocessable Entity`.
  - **Double-click / retry**: `Idempotency-Key` header with 24h cache -> idempotent 201 response.

## REST API Endpoints (`/api/v1/dispatch`)
| Method | Path | Description | Roles |
|---|---|---|---|
| `GET` | `/parcels/unassigned` | Oldest unassigned parcels queue with zone & size filters | `DISPATCHER`, `ADMIN` |
| `GET` | `/couriers/workload` | Courier workload board (active, max, status, zone) | `DISPATCHER`, `ADMIN` |
| `POST` | `/assignments` | Manual parcel assignment | `DISPATCHER`, `ADMIN` |
| `POST` | `/assignments/auto` | Auto-assignment with strategy selection | `DISPATCHER`, `ADMIN` |
| `POST` | `/assignments/{parcelId}/reassign` | Reassign parcel with mandatory audit reason | `DISPATCHER`, `ADMIN` |
| `GET` | `/assignments` | Assignment audit history | `DISPATCHER`, `ADMIN` |
| `POST` | `/stream-ticket` | Single-use ticket (valid 60 s) for the live stream: `{"ticket","expiresInSeconds"}` | `DISPATCHER`, `ADMIN` |
| `GET` | `/stream?ticket=...` | Server-Sent Events stream for live board updates (events `assignment.created`, `assignment.reassigned`, `workload.changed`, a `:keep-alive` comment every 20 s). EventSource cannot send a bearer token, so the ticket authorises it: `401` when it is missing, unknown, expired or already used; `429` above the cap of concurrent streams (`DISPATCH_STREAM_MAX_EMITTERS`, default 100) | ticket |

## Integration with the other services
- **Parcel** (`PARCEL_SERVICE_URL`, `INTERNAL_API_TOKEN` sent as `X-Internal-Token`): the queue is Parcel's `CREATED` and `RESCHEDULED` parcels. Every assignment and reassignment is written back with `PATCH /internal/parcels/{id}/status` (`courierId`, `status=ASSIGNED`, `source=DISPATCH`) before it is committed; when Parcel is unreachable the API answers `503` (`502` if Parcel rejects the internal token) instead of showing data that does not exist.
- **Events**: `parcel.assigned` and `parcel.reassigned` leave through the transactional outbox as raw JSON envelopes and an event counts as sent only after the broker's publisher confirm. `courier.availability.changed` (`dispatch.courier.q`) registers couriers and their availability; `parcel.status.delivered|failed|returned|rescheduled` and `parcel.cancelled` (`dispatch.parcel.q`) close the assignment and release the courier's capacity. Both listeners acknowledge automatically, retry 3 times and then dead-letter to `<queue>.dlq`.
- **Pricing** (`PRICING_SERVICE_URL`): `ZONE_BASED` asks `GET /internal/zones/{id}/neighbours`, which Pricing does not provide yet. Parcel does not report a pickup zone yet either. Whenever a zone or its neighbours are unknown the strategy uses the least-loaded courier and logs it.
- **Identity**: RS256 tokens are verified against `IDENTITY_JWKS_URI` with issuer `JWT_ISSUER` (default `swiftdrop-identity`). In the `dev` and `test` profiles HS256 development tokens are accepted as well, but only when `DEV_JWT_HMAC_SECRET` is set.

