# SwiftDrop on Kubernetes

The whole platform (3 web apps, 14 Spring Boot services, PostgreSQL, RabbitMQ, Redis and a development mail inbox) as
plain Kustomize manifests and as a Helm chart. Both produce the same objects with the same names as the services in
`docker-compose.yml`, so every URL between services (`http://pricing:8080`, `jdbc:postgresql://postgres:5432/identity_db`)
works unchanged.

- [What is deployed](#what-is-deployed)
- [Layout](#layout)
- [Compose service to Kubernetes objects](#compose-service-to-kubernetes-objects)
- [Run it on a laptop](#run-it-on-a-laptop)
- [Helm](#helm)
- [Secrets](#secrets)
- [Configuration](#configuration)
- [Scaling and sizing](#scaling-and-sizing)
- [Monitoring](#monitoring)
- [Troubleshooting](#troubleshooting)
- [Production notes](#production-notes)
- [How this was validated](#how-this-was-validated)

## What is deployed

```
                     browser
                        |
          ingress-nginx (Ingress "swiftdrop", routes by host)
      +-----------------+------------------+------------------+----------------+
      | swiftdrop.local | merchant.*       | admin.*          | api.*          | mail.* (dev)
      v                 v                  v                  |                v
 customer-app     merchant-portal     admin-console           |             mailpit
 (nginx :8080)    (nginx :8080)       (nginx :8080)           |          (SMTP 1025, UI 8025)
      |  /api/          |  /api/           |  /api/           |                ^
      +-----------------+------------------+------------------+                |
                        v                                                      |
                 gateway :8080  ---- Redis (rate limits)                       |
                        |                                                      |
   identity  merchant  parcel  pricing  dispatch  courier  tracking  notification  webhook
   document  assistant  audit  reporting                (every service listens on :8080)
                        |
        +---------------+-----------------+
        v               v                 v
   PostgreSQL 16    RabbitMQ 3.13       Redis 7
   (StatefulSet,    (StatefulSet,       (StatefulSet,
    one database     events, DLQs)       live positions)
    per service)
```

The merchant portal also sends the public tracking streams (`/api/v1/public/tracking/`) straight to `tracking`, as in
compose. Prometheus and Grafana are an optional add-on ([Monitoring](#monitoring)).

Every pod runs as a non-root user with no privilege escalation, all capabilities dropped and the `RuntimeDefault`
seccomp profile; it has startup, readiness and liveness probes, resource requests and limits, and no service-account
token. Spring services wait for their dependencies in init containers (`pg_isready` for PostgreSQL, a TCP check for
RabbitMQ and Redis, both from the `postgres:16-alpine` image) and drain for up to 30 s on shutdown.

## Layout

```
infra/k8s/
  base/                         all objects, no environment specifics (placeholder hosts *.swiftdrop.example.com)
    kustomization.yaml          namespace swiftdrop, labels, ConfigMap generators
    namespace.yaml
    config/platform.yaml        ConfigMaps swiftdrop-platform (shared Spring settings) and frontend-config (nginx)
    config/secret.yaml          Secret swiftdrop-secrets (DEVELOPMENT DEFAULTS, see Secrets)
    data/                       postgres, rabbitmq (+ rabbitmq-init Job), redis, mailpit
    services/<service>.yaml     per service: ConfigMap <service>-config, Service, Deployment (+ PVC for courier)
    frontends/<app>.yaml        Service and Deployment of each web app
    ingress.yaml
    files/                      copies of infra/postgres and infra/rabbitmq files, plus 90-kubernetes.conf
  components/monitoring/        optional Prometheus + Grafana (Kustomize component) and copies of their config
  overlays/local/               laptop cluster: *.swiftdrop.local over http, smaller memory requests, image tags
  overlays/local-monitoring/    overlays/local + the monitoring component
  helm/swiftdrop/               the Helm chart (values.yaml, values-local.yaml, templates/, files/)
  scripts/validate.mjs          offline checks (see How this was validated)
```

Kustomize and Helm cannot read files outside their own directory, so the PostgreSQL init script, the RabbitMQ plugin
list and definitions, and the Prometheus and Grafana files are copied into `base/files`, `components/monitoring/files`
and `helm/swiftdrop/files`. Each copy names its original in a first comment line (except `definitions.json`: JSON has no
comments); `scripts/validate.mjs` fails as soon as a copy differs from its original. Edit the original in `infra/`, then
copy it over.

## Compose service to Kubernetes objects

| docker-compose service | Kubernetes objects | Notes |
|---|---|---|
| postgres | StatefulSet, Service, PVC `data-postgres-0` (5 Gi), ConfigMaps `postgres-config`, `postgres-init` | init script creates `<service>_db` and `<service>_svc` on first start |
| rabbitmq | StatefulSet, Service (5672, 15672, 15692), PVC `data-rabbitmq-0` (2 Gi), ConfigMap `rabbitmq-config` | plugins as in compose; memory watermark 0.6 of the limit |
| rabbitmq-init | Job `rabbitmq-init`, ConfigMap `rabbitmq-definitions` | imports `definitions.json`; Helm runs it as a post-install/upgrade hook |
| redis | StatefulSet, Service, PVC `data-redis-0` (1 Gi) | password from the Secret |
| mailpit | Deployment, Service (1025, 8025) | development only |
| identity | Deployment, Service, ConfigMap `identity-config` | one replica, `Recreate` (see Secrets) |
| merchant, dispatch, parcel, tracking, notification, webhook, pricing, document, assistant, gateway, audit, reporting | Deployment, Service, ConfigMap `<service>-config` each | |
| courier | Deployment, Service, ConfigMap `courier-config`, PVC `courier-proofs` (1 Gi) | proof photos at `/app/data/proofs`; one replica, `Recreate` |
| customer-app, merchant-portal, admin-console | Deployment, Service | `frontend-config`; probes on `/healthz` |
| prometheus, grafana | Deployment, Service, ConfigMaps `prometheus-config`, `grafana-datasources` | optional, compose profile `observability` |
| (none) | Namespace `swiftdrop`, Secret `swiftdrop-secrets`, ConfigMaps `swiftdrop-platform`, `frontend-config`, Ingress `swiftdrop` | |

Host ports of compose (8081, 4200, ...) have no equivalent: inside the cluster everything listens on the compose
container ports, and the outside world comes in through the Ingress.

## Run it on a laptop

### Prerequisites

- A Kubernetes cluster: Docker Desktop Kubernetes, kind or minikube, with about 8 GB of memory and 4 CPUs for its node
  (see [Scaling and sizing](#scaling-and-sizing)).
- `kubectl` 1.27 or newer (it includes Kustomize). Helm 3 only for the Helm path.
- The ingress-nginx controller (installed below).
- The images, built from the repository root with `docker compose build`. Compose names them `swiftdrop-<service>:latest`
  (`swiftdrop-identity`, ..., `swiftdrop-customer-app`); the manifests use exactly these names with
  `imagePullPolicy: IfNotPresent`. The admin console and merchant portal are built with the `development` configuration
  by compose, which keeps their dev sign-in buttons.

### 1. Install the ingress controller

Docker Desktop (the controller's LoadBalancer is published on localhost):

```bash
helm upgrade --install ingress-nginx ingress-nginx --repo https://kubernetes.github.io/ingress-nginx \
  --namespace ingress-nginx --create-namespace
```

kind (the cluster needs ports 80/443 mapped to the host and the `ingress-ready` label):

```bash
cat <<'EOF' | kind create cluster --name swiftdrop --config -
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
nodes:
  - role: control-plane
    labels:
      ingress-ready: "true"
    extraPortMappings:
      - containerPort: 80
        hostPort: 80
      - containerPort: 443
        hostPort: 443
EOF
kubectl apply -f https://kind.sigs.k8s.io/examples/ingress/deploy-ingress-nginx.yaml
```

minikube:

```bash
minikube start --memory 8192 --cpus 4
minikube addons enable ingress
```

### 2. Make the images available to the cluster

```bash
docker compose build
APPS="identity merchant dispatch parcel courier tracking notification webhook pricing document assistant gateway audit reporting customer-app merchant-portal admin-console"
```

- Docker Desktop (kubeadm cluster): nothing to do, the cluster uses Docker's own image store.
- kind: `for a in $APPS; do kind load docker-image swiftdrop-$a:latest --name swiftdrop; done`
- minikube: `for a in $APPS; do minikube image load swiftdrop-$a:latest; done`

PostgreSQL, RabbitMQ, Redis, Mailpit and curl come from Docker Hub as usual.

### 3. Deploy

```bash
kubectl apply -k infra/k8s/overlays/local
kubectl -n swiftdrop get pods -w
# or wait for everything at once (the Spring services take two to five minutes on a laptop):
kubectl -n swiftdrop wait --for=condition=Available deployment --all --timeout=10m
```

### 4. Hosts file

Point the five host names at the ingress controller.

- Windows (administrator editor): `C:\Windows\System32\drivers\etc\hosts`
- macOS and Linux: `sudo nano /etc/hosts`

```
127.0.0.1 swiftdrop.local merchant.swiftdrop.local admin.swiftdrop.local api.swiftdrop.local mail.swiftdrop.local
```

On minikube use the address of `minikube ip` instead; with the Docker driver on Windows or macOS keep `127.0.0.1` and
run `minikube tunnel` in a second terminal.

### 5. Open the apps

| App | URL |
|---|---|
| Customer app | http://swiftdrop.local |
| Merchant portal (merchants, dispatchers, courier PWA) | http://merchant.swiftdrop.local |
| Admin console | http://admin.swiftdrop.local |
| API gateway (Postman, curl, MCP clients) | http://api.swiftdrop.local/api/v1 |
| Mail inbox (development) | http://mail.swiftdrop.local |

Sign in with the demo accounts listed under "Demo login credentials" in the main [README](../../README.md). They are
seeded by the `dev` profile, which `overlays/local` keeps.

To remove everything, including the namespace and with it the database, broker and photo volumes:

```bash
kubectl delete -k infra/k8s/overlays/local
```

## Helm

The chart in `helm/swiftdrop` renders the same objects from `values.yaml`: Spring services, frontends, ConfigMaps,
the Secret and the Ingress are loops over the `services:` and `frontends:` maps, and PostgreSQL, RabbitMQ, Redis,
Mailpit and monitoring are switched with `postgresql.enabled`, `rabbitmq.enabled`, `redis.enabled`, `mailpit.enabled`
and `monitoring.enabled`. `values-local.yaml` is the equivalent of `overlays/local`.

```bash
helm install swiftdrop infra/k8s/helm/swiftdrop -n swiftdrop --create-namespace \
  -f infra/k8s/helm/swiftdrop/values-local.yaml --timeout 10m
helm upgrade swiftdrop infra/k8s/helm/swiftdrop -n swiftdrop -f infra/k8s/helm/swiftdrop/values-local.yaml --timeout 10m
helm uninstall swiftdrop -n swiftdrop
```

The RabbitMQ import runs as a post-install and post-upgrade hook and Helm waits for it, hence `--timeout 10m`. Object
names are fixed (they are the compose service names), so install one release per namespace and do not mix the Helm and
Kustomize paths in the same namespace. Pods restart by themselves when a ConfigMap or the Secret changes (checksum
annotations). Useful values:

| Value | Default | Meaning |
|---|---|---|
| `global.imageRegistry`, `global.imagePrefix`, `global.imageTag` | `""`, `swiftdrop-`, `latest` | image = registry + prefix + service + tag |
| `hosts.*` | `*.swiftdrop.example.com`, `https` | Ingress hosts and every link the services build |
| `ingress.tls`, `ingress.annotations` | none, nginx body size and timeouts | TLS block and cert-manager example in values.yaml |
| `secrets.existingSecret` | `""` | name a Secret you created; the chart then creates none |
| `services.<name>.replicas`, `.resources`, `.env`, `.secretEnv`, `.probes` | see values.yaml | per-service overrides |
| `postgresql.enabled`, `postgresql.host` | `true`, `postgres` | `false` + host = an external PostgreSQL |
| `monitoring.enabled` | `false` | Prometheus and Grafana |

## Secrets

`base/config/secret.yaml` and `secrets.values` in the chart hold the **public development defaults of
docker-compose.yml**. They are fine on a laptop and must never reach a cluster that other people can use. Keys:

| Key | Used by |
|---|---|
| `POSTGRES_PASSWORD` | PostgreSQL superuser |
| `SERVICE_DB_PASSWORD` | every `<service>_svc` database role |
| `RABBITMQ_PASSWORD`, `REDIS_PASSWORD` | broker and cache |
| `INTERNAL_API_TOKEN` | service-to-service calls |
| `DEV_JWT_HMAC_SECRET` | development tokens (dev profile and the gateway's dev routes) |
| `MERCHANT_TOKEN_SECRET`, `WEBHOOK_ENCRYPTION_KEY` | Merchant API tokens, stored webhook secrets |
| `SMS_API_KEY` | Notification's SMS provider |
| `GRAFANA_ADMIN_PASSWORD` | Grafana (monitoring only) |
| `JWT_PRIVATE_KEY_PEM` | Identity's RS256 signing key; empty slot |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in; empty slots |
| `GEMINI_API_KEY` | optional: Gemini phrases the assistant's answers; empty slot = the built-in assistant answers |

Each pod receives only the keys it needs (`secretKeyRef`); the four empty slots are optional references.

**Signing key.** With `JWT_PRIVATE_KEY_PEM` empty, Identity makes a temporary key pair at every start: each restart signs
everyone out, and a second replica would sign with a different key. That is why Identity runs one replica with the
`Recreate` strategy. Supply a stable key (PEM with real newlines is fine in a Secret):

```bash
openssl genrsa -out jwt-private.pem 2048
```

**Replacing the development Secret.** Choose one:

1. kubectl, from files you keep outside the repository. Remove `config/secret.yaml` from `base/kustomization.yaml` (or,
   for Helm, set `secrets.existingSecret: swiftdrop-secrets`) and create it yourself with every key of the table:

   ```bash
   kubectl -n swiftdrop create secret generic swiftdrop-secrets \
     --from-literal=POSTGRES_PASSWORD="$(openssl rand -base64 24)" \
     --from-literal=SERVICE_DB_PASSWORD="$(openssl rand -base64 24)" \
     --from-literal=RABBITMQ_PASSWORD="$(openssl rand -base64 24)" \
     --from-literal=REDIS_PASSWORD="$(openssl rand -base64 24)" \
     --from-literal=INTERNAL_API_TOKEN="$(openssl rand -hex 32)" \
     --from-literal=DEV_JWT_HMAC_SECRET="$(openssl rand -hex 32)" \
     --from-literal=MERCHANT_TOKEN_SECRET="$(openssl rand -hex 32)" \
     --from-literal=WEBHOOK_ENCRYPTION_KEY="$(openssl rand -base64 32)" \
     --from-literal=SMS_API_KEY=YOUR_SMS_API_KEY \
     --from-literal=GRAFANA_ADMIN_PASSWORD="$(openssl rand -base64 18)" \
     --from-file=JWT_PRIVATE_KEY_PEM=jwt-private.pem \
     --from-literal=GOOGLE_CLIENT_ID=YOUR_GOOGLE_CLIENT_ID \
     --from-literal=GOOGLE_CLIENT_SECRET=YOUR_GOOGLE_CLIENT_SECRET \
     --from-literal=GEMINI_API_KEY=YOUR_GEMINI_API_KEY
   ```

   The database passwords are applied by the init script only when the PostgreSQL volume is first created; on an
   existing volume change them with `ALTER ROLE` as well.
2. [Sealed Secrets](https://github.com/bitnami-labs/sealed-secrets): create the Secret as above with
   `--dry-run=client -o yaml | kubeseal -o yaml > sealed-secret.yaml` and commit the sealed file instead of
   `config/secret.yaml`.
3. [External Secrets Operator](https://external-secrets.io): an `ExternalSecret` with target name `swiftdrop-secrets`
   that reads the keys from your vault (AWS Secrets Manager, Azure Key Vault, HashiCorp Vault, ...).

**Google sign-in.** Create an OAuth client of type "Web application" and register the redirect URI Identity logs at
start-up (`<customer host>/api/v1/auth/google/callback`). Google only accepts `localhost` or a public domain as a
redirect host, so `http://swiftdrop.local` will be refused: on a laptop either run the browser against a real domain
or tunnel that points at the ingress, or use the compose setup. See `docs/auth/google-oauth-setup.md`. Cookies belong
to one host and Identity has one redirect URI, so Google sign-in completes for the customer app only; the merchant portal
(its own host) keeps email-and-password sign-in.

**Gemini (optional).** The assistant answers without any key, through its built-in engine. To let Gemini phrase the
answers, put the key in `GEMINI_API_KEY` and a current Flash-class model name in `GEMINI_MODEL` in `assistant-config` (Helm:
`services.assistant.env.GEMINI_MODEL`); both are needed.

## Configuration

- Shared Spring settings: ConfigMap `swiftdrop-platform` (JVM options identical to compose's `x-jvm` anchor, broker
  host and user, JWKS URI, CORS origins, public tracking link). Per-service settings: `<service>-config` next to each
  Deployment. Changing a plain ConfigMap does not restart pods with Kustomize: run
  `kubectl -n swiftdrop rollout restart deployment/<name>` (Helm restarts them through checksum annotations).
- Hosts: `overlays/local/patches/` sets the five hosts, the CORS origins, the links Identity builds and
  `COOKIE_SECURE=false`. A new environment is a new overlay with its own patches (or a Helm values file).
- Images: the `images:` list in `overlays/local/kustomization.yaml` sets name and tag per image, e.g.
  `newName: registry.example.com/swiftdrop/identity` and `newTag: 1.0.0`, or
  `kustomize edit set image swiftdrop-identity=registry.example.com/swiftdrop/identity:1.0.0`.
- Namespace: the frontends reach the gateway by its full name `gateway.swiftdrop.svc.cluster.local` (see
  Troubleshooting). Deploying into another namespace with Kustomize means changing `frontend-config` too; Helm uses the
  release namespace and `global.clusterDomain` automatically.

## Scaling and sizing

Every workload starts with one replica.

- Scale freely: `gateway`, `pricing`, `assistant` (no scheduled jobs) and the three frontends, e.g.
  `kubectl -n swiftdrop scale deployment/gateway --replicas=2` (Helm: `services.gateway.replicas`,
  `frontends.customer-app.replicas`).
- Keep at one: `identity` (until `JWT_PRIVATE_KEY_PEM` is set) and `courier` (its photo volume is ReadWriteOnce).
- Keep at one until reviewed: merchant, dispatch, parcel, tracking, notification, webhook, document, audit and reporting
  run scheduled jobs or outbox relays that have not been checked for running in two pods at once; dispatch and tracking
  also hold their live streams in memory.
- PostgreSQL, RabbitMQ and Redis are single-instance StatefulSets; for more, use managed services or an operator.

Resource requests, one replica each, as computed by `scripts/validate.mjs`:

| | CPU requests | Memory requests | Memory limits |
|---|---|---|---|
| `base` (Spring services 384 Mi each) | 0.97 CPU | 5.9 GiB | 11.9 GiB |
| `overlays/local` (Spring services 256 Mi each) | 0.97 CPU | 4.2 GiB | 11.9 GiB |
| monitoring component | + 0.1 CPU | + 224 MiB | + 768 MiB |

Each Spring service is capped at 384 MiB of heap and 192 MiB of metaspace (as in compose) and limited to 768 MiB of
memory and one CPU. Expect each JVM to settle at roughly 300 to 400 MiB (an estimate, not measured on a cluster), and
starting all 14 at once is CPU-bound. Estimate: at least **6 GiB of memory and 4 CPUs** for the node (Docker Desktop VM, kind host, minikube),
**8 GiB recommended**, plus what the cluster itself and the ingress controller use.

## Monitoring

Prometheus scrapes `/actuator/prometheus` of the 14 services (the same `prometheus.yml` as compose); Grafana starts
with Prometheus as its data source. Both keep their data in an `emptyDir`. Off by default:

```bash
kubectl apply -k infra/k8s/overlays/local-monitoring       # Kustomize
helm upgrade swiftdrop infra/k8s/helm/swiftdrop -n swiftdrop -f infra/k8s/helm/swiftdrop/values-local.yaml \
  --set monitoring.enabled=true                            # Helm
kubectl -n swiftdrop port-forward svc/grafana 3001:3000    # http://localhost:3001, user admin
```

## Troubleshooting

- **`ErrImagePull` / `ImagePullBackOff` on `swiftdrop-*`**: the cluster cannot see the compose images and tries Docker
  Hub. Build them, load them (kind, minikube) as in step 2, and check the names with `docker images | grep swiftdrop-`.
- **Pods stay in `Init`**: the init containers wait for PostgreSQL, RabbitMQ or Redis.
  `kubectl -n swiftdrop logs <pod> -c wait-for-postgres` shows what they wait for; then look at the StatefulSet's pod.
- **Not ready / restarts**: `kubectl -n swiftdrop describe pod <pod>` shows failed probes and `OOMKilled`;
  `kubectl -n swiftdrop logs deploy/<service>` shows the Spring error (often a missing database or a wrong password
  after the PostgreSQL volume was created with other values: delete the `data-postgres-0` PVC on a laptop).
- **Ingress answers 404**: the host is not in the hosts file, the request has no matching host, or the controller is
  not running (`kubectl -n ingress-nginx get pods`). `kubectl -n swiftdrop get ingress` must show class `nginx`.
- **The app loads but every API call fails with 502**: the frontend's nginx could not resolve the gateway. nginx's
  `resolver` directive does not use the pod's DNS search domains, so `API_UPSTREAM` must be the full name
  `http://gateway.swiftdrop.svc.cluster.local:8080` and `DNS_RESOLVER` the cluster DNS Service
  (`kube-dns.kube-system.svc.cluster.local`; nginx resolves that name once at start-up and does not start when it
  cannot). If your cluster DNS Service has another name, set `DNS_RESOLVER` in `frontend-config` to its ClusterIP
  (`kubectl -n kube-system get svc`).
- **RabbitMQ topology missing in the management UI**: `kubectl -n swiftdrop logs job/rabbitmq-init`. The finished Job
  is deleted after ten minutes and the next `kubectl apply -k` runs it again. If an apply fails with "field is
  immutable" for the Job, delete it (`kubectl -n swiftdrop delete job rabbitmq-init`) and apply again.
- **Signed out after a restart of Identity**: expected without `JWT_PRIVATE_KEY_PEM` (see Secrets).

## Production notes

- `SPRING_PROFILES_ACTIVE` is `dev` (Pricing `dev,demo`), as in compose: it seeds the demo accounts and sample rate
  cards and turns on the passwordless development sign-in, and the gateway's dev routes are on (`GATEWAY_DEV_ROUTES`).
  **Never expose the dev profile publicly.** A production overlay sets another profile in each `<service>-config`,
  `GATEWAY_DEV_ROUTES=false`, and builds the admin console and merchant portal with `NG_CONFIGURATION=production`.
- Replace every development secret (see Secrets), and replace Mailpit with a real SMTP relay
  (`SPRING_MAIL_HOST`/`SPRING_MAIL_PORT` in `identity-config` and `notification-config`).
- Use a managed PostgreSQL (Helm: `postgresql.enabled=false`, `postgresql.host`) with the databases and roles of
  `infra/postgres/init/01-init-databases.sh`, and back it up; the same applies to RabbitMQ and Redis.
- TLS: uncomment the `tls` block and the cert-manager annotation in `base/ingress.yaml` (Helm: `ingress.tls`,
  `ingress.annotations`), switch the hosts to `https` and set `COOKIE_SECURE=true` (Helm does this when `hosts.scheme`
  is `https`).
- Pin images by version or digest from a registry instead of `latest`.
- The annotations are specific to ingress-nginx; with another controller set `ingressClassName` and its own body-size
  and timeout settings. The Kubernetes project has announced the retirement of ingress-nginx, so a production cluster
  should plan for a maintained controller or the Gateway API.

## How this was validated

No cluster was used. What was checked offline:

- `kubectl kustomize` renders `overlays/local` (67 objects) and `overlays/local-monitoring` (73 objects) without errors.
- `node infra/k8s/scripts/validate.mjs` passes. With no argument it renders both overlays itself (with `KUBECONFIG`
  pointing at a missing file) and checks: YAML parses; no two objects share kind and name; Deployment and StatefulSet
  selectors match their pod labels; every Service selects a pod and every `targetPort` is a container port; every
  `envFrom`, `configMapKeyRef`, `secretKeyRef`, ConfigMap, Secret and PVC volume, mount and `subPath` exists; Ingress
  backends name existing Services and ports; env names are unique per container; every container has resources and a
  hardened securityContext and every long-running one has startup, readiness and liveness probes on a real port; no
  `latest` image without `IfNotPresent`; the copied config files equal their originals; every compose service has a
  workload. It also checks a Helm render: `helm template swiftdrop infra/k8s/helm/swiftdrop -n swiftdrop -f
  infra/k8s/helm/swiftdrop/values-local.yaml | node infra/k8s/scripts/validate.mjs -`.
- `helm lint` passes, and `helm template` with the default values, with `values-local.yaml` and with monitoring on
  produces the same kinds, names, ports, settings and environment as the Kustomize renders (apart from Helm's own
  labels, the Namespace, which Helm creates with `--create-namespace`, and the order of environment entries).

Not verified, because no cluster was available: that the pods actually start, the probe timings on a slow laptop, the
non-root user IDs against the images (10001 for the Spring images, 101 nginx, 70 postgres, 999 rabbitmq and redis,
472 grafana, 65534 for the rest), ingress-nginx routing, and the RabbitMQ definitions import.
