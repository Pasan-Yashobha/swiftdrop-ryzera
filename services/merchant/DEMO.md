# SwiftDrop Merchant Service — Demo Script
> Member 3 | EAD Group Project — Ryzera Team

This walkthrough demonstrates the Merchant Service lifecycle end-to-end using `curl` and `jq`.
Run each step in order after starting the service locally. Every request below was checked against the
controllers of this service; the longer story (every endpoint, every error code) is in [README.md](README.md).

---

## Prerequisites

```powershell
# 1. Start backing services (PostgreSQL + RabbitMQ), from the repository root
docker compose up -d postgres rabbitmq

# 2. Start the merchant service (dev profile), from services/merchant
mvn spring-boot:run -Dspring-boot.run.profiles=dev
# Service listens on http://localhost:8080
# (add -Dspring-boot.run.arguments=--server.port=8083 if port 8080 is taken)
```

> **Note:** The dev profile connects to Postgres on host port **5433** (the port `docker-compose.yml` publishes;
> set `POSTGRES_PORT` if you changed it) and enables the `/api/v1/dev/tokens` shortcut that stands in for the Identity
> service. There is no pre-created admin user: you issue your own admin token in step 1.
>
> The service in Docker Compose (`docker compose up -d --build merchant`) is on **http://localhost:8083**; use that
> port in the commands below instead of 8080.

```bash
BASE=http://localhost:8080/api/v1
```

---

## Step 1 — Obtain Tokens

```bash
# A MERCHANT-role token for a new user (sub = the user id)
MERCHANT_TOKEN=$(curl -s -X POST $BASE/dev/tokens \
  -H "Content-Type: application/json" \
  -d '{"sub":"demo-merchant-1","role":"MERCHANT"}' | jq -r '.accessToken')

# An ADMIN-role token
ADMIN_TOKEN=$(curl -s -X POST $BASE/dev/tokens \
  -H "Content-Type: application/json" \
  -d '{"sub":"demo-admin-1","role":"ADMIN"}' | jq -r '.accessToken')

echo "MERCHANT_TOKEN=$MERCHANT_TOKEN"
echo "ADMIN_TOKEN=$ADMIN_TOKEN"
```

---

## Step 2 — Register a Merchant (Status: PENDING)

```bash
MERCHANT_ID=$(curl -s -X POST $BASE/merchants/register \
  -H "Authorization: Bearer $MERCHANT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "businessName": "Demo Shop",
    "contactEmail": "shop@demo.lk",
    "contactPhone": "+94771234567",
    "addressLine": "12 Galle Road",
    "city": "Colombo"
  }' | jq -r '.id')

echo "Merchant ID: $MERCHANT_ID"

# Verify status is PENDING (a merchant user reads its own account at /merchants/me)
curl -s $BASE/merchants/me \
  -H "Authorization: Bearer $MERCHANT_TOKEN" | jq '{id, businessName, status}'
# → { "id": "...", "businessName": "Demo Shop", "status": "PENDING" }
```

---

## Step 3 — Admin Approves the Merchant (Status: APPROVED)

```bash
curl -s -X POST $BASE/admin/merchants/$MERCHANT_ID/approve \
  -H "Authorization: Bearer $ADMIN_TOKEN" | jq '{id, status}'
# → { "id": "...", "status": "APPROVED" }
```

---

## Step 4 — Create a TEST API Key

An approved merchant creates keys for its own account (`/merchants/me/api-keys`). The full key is in the answer
of this call only.

```bash
KEY_RESPONSE=$(curl -s -X POST $BASE/merchants/me/api-keys \
  -H "Authorization: Bearer $MERCHANT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"environment":"TEST","label":"Demo TEST key"}')

RAW_KEY=$(echo $KEY_RESPONSE | jq -r '.apiKey')
KEY_ID=$(echo $KEY_RESPONSE | jq -r '.id')

echo "API key: $RAW_KEY"
# → sd_test_<8 characters>_<43 characters>
```

---

## Step 5 — Ping to Verify API Key

```bash
curl -s $BASE/merchant-api/ping \
  -H "X-API-Key: $RAW_KEY" | jq .
# → {
#     "merchantId": "...",
#     "businessName": "Demo Shop",
#     "environment": "TEST",
#     "scopes": ["orders:write", "orders:read"]
#   }
```

---

## Step 6 — Create a Sandbox Order (TEST Key → SBX tracking number)

```bash
ORDER=$(curl -s -X POST $BASE/merchant-api/orders \
  -H "X-API-Key: $RAW_KEY" \
  -H "Idempotency-Key: demo-order-001" \
  -H "Content-Type: application/json" \
  -d '{
    "externalRef": "DEMO-001",
    "recipient": {
      "name": "Jane Perera",
      "phone": "+94779876543"
    },
    "pickup": {
      "addressLine": "12 Galle Road",
      "city": "Colombo",
      "postalCode": "00300"
    },
    "dropoff": {
      "addressLine": "45 Temple Street",
      "city": "Kandy",
      "postalCode": "20000"
    },
    "parcel": {
      "weightKg": 1.5,
      "size": "SMALL",
      "description": "Demo parcel"
    }
  }')

echo $ORDER | jq '{trackingNo, status, sandbox}'
# → { "trackingNo": "SBX123456789", "status": "CREATED", "sandbox": true }

TRACKING_NO=$(echo $ORDER | jq -r '.trackingNo')
ORDER_ID=$(echo $ORDER | jq -r '.id')
```

---

## Step 7 — Idempotency Replay (Same Idempotency-Key)

```bash
curl -s -X POST $BASE/merchant-api/orders \
  -H "X-API-Key: $RAW_KEY" \
  -H "Idempotency-Key: demo-order-001" \
  -H "Content-Type: application/json" \
  -d '{ "externalRef": "DEMO-001", "recipient": {"name":"Jane Perera","phone":"+94779876543"}, "pickup": {"addressLine":"12 Galle Road","city":"Colombo","postalCode":"00300"}, "dropoff": {"addressLine":"45 Temple Street","city":"Kandy","postalCode":"20000"}, "parcel": {"weightKg":1.5,"size":"SMALL","description":"Demo parcel"} }' \
  -D - | head -20
# → HTTP/1.1 200
#   Idempotent-Replayed: true
#   (same body as step 6, and no second order)
```

---

## Step 8 — Advance Sandbox Order Through All States

The sandbox simulator moves the order one step on each POST to the advance endpoint. The order is addressed by its
tracking number, and only a TEST key may advance (a LIVE key gets `403 SANDBOX_ONLY`).

```bash
# 1. CREATED → ASSIGNED
curl -s -X POST $BASE/merchant-api/sandbox/orders/$TRACKING_NO/advance \
  -H "X-API-Key: $RAW_KEY" | jq '{trackingNo, status}'
# → { "trackingNo": "SBX...", "status": "ASSIGNED" }

# 2. ASSIGNED → PICKED_UP
curl -s -X POST $BASE/merchant-api/sandbox/orders/$TRACKING_NO/advance \
  -H "X-API-Key: $RAW_KEY" | jq '{trackingNo, status}'
# → { "status": "PICKED_UP" }

# 3. PICKED_UP → IN_TRANSIT
curl -s -X POST $BASE/merchant-api/sandbox/orders/$TRACKING_NO/advance \
  -H "X-API-Key: $RAW_KEY" | jq '{trackingNo, status}'
# → { "status": "IN_TRANSIT" }

# 4. IN_TRANSIT → OUT_FOR_DELIVERY
curl -s -X POST $BASE/merchant-api/sandbox/orders/$TRACKING_NO/advance \
  -H "X-API-Key: $RAW_KEY" | jq '{trackingNo, status}'
# → { "status": "OUT_FOR_DELIVERY" }

# 5. OUT_FOR_DELIVERY → DELIVERED
curl -s -X POST $BASE/merchant-api/sandbox/orders/$TRACKING_NO/advance \
  -H "X-API-Key: $RAW_KEY" | jq '{trackingNo, status}'
# → { "status": "DELIVERED" }

# A sixth call is answered 409 INVALID_STATE: DELIVERED is the end of the lifecycle.
# Instead of the next step a delivery can fail: -d '{"outcome":"FAILED","reason":"Recipient not available"}'
```

---

## Step 9 — Configure Webhook & Send Test Ping

A merchant has one webhook configuration (`/merchants/me/webhook`). `events` is `["*"]` or a list of
`parcel.created`, `parcel.status.<picked_up|in_transit|out_for_delivery|delivered|failed|rescheduled|returned>` and
`parcel.cancelled`. The URL must be `https://` (plain `http://` only with `WEBHOOK_ALLOW_INSECURE_URLS=true`), and the
test ping is a real call, so it needs an endpoint that answers 2xx and an internet connection.

```bash
# Create the webhook; the signing secret is in this answer only
WEBHOOK=$(curl -s -X PUT $BASE/merchants/me/webhook \
  -H "Authorization: Bearer $MERCHANT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://webhook.site/your-unique-url",
    "events": ["parcel.created", "parcel.status.delivered"],
    "active": true
  }')

echo $WEBHOOK | jq '{url, active, events, secret}'

# Send a test ping (event type webhook.test, signed with the secret)
curl -s -X POST $BASE/merchants/me/webhook/test \
  -H "Authorization: Bearer $MERCHANT_TOKEN" | jq .
# → { "delivered": true, "httpStatus": 200, "durationMs": 142, "error": null }
```

---

## Step 10 — View Webhook Delivery Log

Real deliveries of parcel events are made by the Webhook Delivery Service, which keeps the log; this service asks it.
`available` is `false` (and the list empty) while that service cannot be reached.

```bash
curl -s "$BASE/merchants/me/webhook/deliveries?page=0&size=10" \
  -H "Authorization: Bearer $MERCHANT_TOKEN" | jq '{available, totalElements, content: [.content[] | {eventType, status, attempts, lastHttpStatus, lastAttemptAt}]}'
```

---

## Step 11 — API Key Rotation

```bash
# Rotate the TEST key (the old key keeps working for 24 hours; add {"graceHours": n} to change that, 0 to revoke it at once)
NEW_KEY_RESPONSE=$(curl -s -X POST $BASE/merchants/me/api-keys/$KEY_ID/rotate \
  -H "Authorization: Bearer $MERCHANT_TOKEN")
echo $NEW_KEY_RESPONSE | jq '{id, keyPrefix, status}'

NEW_RAW_KEY=$(echo $NEW_KEY_RESPONSE | jq -r '.apiKey')

# Old key still works (grace window)
curl -s -o /dev/null -w "%{http_code}\n" $BASE/merchant-api/ping \
  -H "X-API-Key: $RAW_KEY"
# → 200

# New key also works
curl -s -o /dev/null -w "%{http_code}\n" $BASE/merchant-api/ping \
  -H "X-API-Key: $NEW_RAW_KEY"
# → 200
```

---

## Step 12 — Unapproved Merchant Blocked (403)

A merchant that is not APPROVED (still PENDING, REJECTED or SUSPENDED) can not create API keys or orders; every call
with an existing credential is answered `403 MERCHANT_NOT_APPROVED` as well.

```bash
# Register a second merchant — stays PENDING
PENDING_TOKEN=$(curl -s -X POST $BASE/dev/tokens \
  -H "Content-Type: application/json" \
  -d '{"sub":"demo-pending-1","role":"MERCHANT"}' | jq -r '.accessToken')

curl -s -X POST $BASE/merchants/register \
  -H "Authorization: Bearer $PENDING_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"businessName":"Pending Shop","contactEmail":"pending@demo.lk","contactPhone":"+94771111111","addressLine":"1 Main St","city":"Colombo"}' | jq '{id, status}'

# Attempt to create an API key — BLOCKED
curl -s -X POST $BASE/merchants/me/api-keys \
  -H "Authorization: Bearer $PENDING_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"environment":"TEST","label":"Pending key"}' | jq '{code, status}'
# → { "code": "MERCHANT_NOT_APPROVED", "status": 403 }
```

---

## Optional — A LIVE order books a real parcel

A LIVE key (`"environment":"LIVE"`) creates a real order: the Merchant service calls the Parcel service
(`PARCEL_SERVICE_URL`, `http://localhost:8094` in the dev profile) without a price. The Parcel service asks the Pricing
service for one, so this step needs the whole chain (`docker compose up -d --build postgres rabbitmq pricing parcel`
and the Merchant service) and, in Pricing, an active zone named after each city of the order (here Colombo and Kandy)
with a rate card for the route. A route Pricing cannot price is refused with `422 PARCEL_REJECTED` and the reason; while
the Parcel service is down the answer is `503 PARCEL_SERVICE_UNAVAILABLE` and the order can be retried with the same
`Idempotency-Key`. A booked LIVE order has `"sandbox": false` and a tracking number from the Parcel service (`SD...`,
not `SBX...`).

---

## Summary

| Step | Action | Expected Result |
|------|--------|----------------|
| 1 | Obtain tokens | `accessToken` for MERCHANT + ADMIN |
| 2 | Register merchant | Status: `PENDING` |
| 3 | Admin approve | Status: `APPROVED` |
| 4 | Create TEST key | `apiKey`: `sd_test_...` |
| 5 | Ping | `environment: TEST` |
| 6 | Create sandbox order | `trackingNo: SBX...`, `sandbox: true` |
| 7 | Replay same key | `HTTP 200`, `Idempotent-Replayed: true` |
| 8 | Advance × 5 | `CREATED → DELIVERED` |
| 9 | Webhook test ping | `delivered: true` |
| 10 | View delivery log | Paginated delivery history |
| 11 | Rotate key | Old key grace window, new key active |
| 12 | PENDING merchant | `403 MERCHANT_NOT_APPROVED` |
