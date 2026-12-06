# SwiftDrop frontend

Angular 20 workspace. Every web app of the platform is a project under `projects/`, so they share one
`package.json`, one lockfile, one lint and one test setup. It holds the **customer app** (`projects/customer-app`),
the **merchant portal** (`projects/merchant-portal`) and the **admin console** (`projects/admin-console`), plus the
design system, fonts and images they share (`projects/shared`).

## Requirements

- Node 22.12 or newer (Node 20.19+ also works) and npm 10.
- Google Chrome (or Chromium) for the unit tests. Point `CHROME_BIN` at it when it is not on the default path.

## Workspace layout

```
frontend/
  angular.json                 one entry per project (build, serve, test, lint)
  package.json                 shared scripts and dependencies
  proxy.conf.json              dev-server proxy to the backend (see "How the portal talks to the backend")
  eslint.config.js             shared lint rules (Angular + template accessibility rules)
  Dockerfile.merchant-portal   production image of the merchant portal
  Dockerfile.admin-console     production image of the admin console
  Dockerfile.customer-app      production image of the customer app
  nginx/                       nginx config templates of those images
  projects/
    shared/                                  the design system of all three apps (see "Design system")
    customer-app/                            customer app: src/app with core, features, layout (port 4200 in Docker)
    admin-console/                           admin console: src/app with core, features, layout, shared (port 4202 in Docker)
    merchant-portal/                         merchant portal, dispatcher console and courier app (port 4201 in Docker)
      src/
        index.html, main.ts, styles.css      imports the shared design system, then only this app's own rules
        environments/                        environment.ts (development) and environment.production.ts
        app/
          app.ts, app.routes.ts, app.config.ts
          layout/                            header, skip link, footer
          core/                              auth, HTTP interceptors, API services, models, guards, merchant store
          shared/                            reusable UI (dialogs, toast, form field, badges, ...), forms, pipes, utils
          features/                          one folder per page group: auth, onboarding, status, profile,
                                             dashboard, orders, developers (API keys, webhooks, docs)
```

Conventions: standalone components, signals, new control flow, lazy-loaded routes, `OnPush` everywhere, reactive
forms, `inject()` instead of constructor injection. Selectors start with `app-`. Pages are `*.page.ts` classes
that end in `Page`. Each feature keeps its own components, helpers and specs in its own folder; code that more than
one feature needs lives in `shared/`.

## Design system

`projects/shared` is the one look behind all three apps. It holds `styles/` (tokens, base, layout, components and
utilities; each app's `styles.css` imports `swiftdrop-ui.css`), the self-hosted DM Sans and DM Mono fonts in
`assets/fonts`, the icon sprite and the photos in `assets/img` (photo credits in `assets/img/photos/CREDITS.md`), and a
static reference page, `preview/index.html`. `angular.json` copies `assets/img` to `/img` in every app. The rules
(colours, type, spacing, components, accessibility) are in [`docs/design/DESIGN.md`](../docs/design/DESIGN.md).

Every app also has `public/favicon.ico` and `public/manifest.webmanifest`; the SVG favicon, the Apple touch icon and the
192 and 512 px icons are in `assets/img`.

## Commands

Run everything from this folder.

| Task | Command |
|---|---|
| Install exactly what the lockfile says | `npm ci` |
| Merchant portal dev server with the backend proxy (http://localhost:4200) | `npm run start:merchant` (`npm start` does the same) |
| Admin console dev server (http://localhost:4202) | `npm run start:admin` |
| Customer app dev server (http://localhost:4203) | `npm run start:customer` |
| Unit tests once, headless (what CI runs) | `npm test -- --watch=false --browsers=ChromeHeadless` |
| Unit tests while developing | `npm test` |
| Unit tests of one app | `npm run test:admin`, `npm run test:customer` or `npx ng test merchant-portal --watch=false --browsers=ChromeHeadless` |
| Lint (TypeScript and templates, including accessibility rules) | `npm run lint` |
| Lint one app | `npm run lint:customer` or `npx ng lint admin-console` |
| Format with Prettier | `npm run format` |
| Production build of every project into `dist/` | `npm run build` |
| Production build of one app | `npm run build:merchant`, `npm run build:admin` or `npm run build:customer` |
| Development build (no optimisation, source maps) | `npx ng build merchant-portal --configuration development` |

The compose containers use ports 4200 (customer app), 4201 (merchant portal) and 4202 (admin console). A dev server on 4200
or 4202 needs that container stopped first, or another port: `npm run start:merchant -- --port 4300`.

On Windows PowerShell set Chrome for the tests with
`$env:CHROME_BIN='C:\Program Files\Google\Chrome\Application\chrome.exe'`; in Git Bash use
`export CHROME_BIN='C:\Program Files\Google\Chrome\Application\chrome.exe'`.

### Docker image

```bash
docker build -f Dockerfile.merchant-portal -t swiftdrop/merchant-portal .
docker run -p 4201:8080 -e API_UPSTREAM=http://gateway:8080 swiftdrop/merchant-portal
```

The admin console (`Dockerfile.admin-console`, host port 4202) and the customer app (`Dockerfile.customer-app`,
host port 4200) are built and run the same way; both take `API_UPSTREAM` (default `http://gateway:8080`) and
`DNS_RESOLVER`.

- The build context is this folder. `NG_CONFIGURATION` selects the Angular configuration and defaults to
  `production`: `docker build --build-arg NG_CONFIGURATION=development ...`. The root `docker-compose.yml` passes
  `development` (variable `MERCHANT_PORTAL_CONFIGURATION`) so the developer sign-in works before Identity exists.
  Never ship a `development` image.
- The runtime image is `nginxinc/nginx-unprivileged`: it runs as a non-root user and **listens on 8080**, so map a
  host port to 8080 (compose uses 4201).
- Run-time settings are environment variables, substituted into the nginx template at start-up:
  `API_UPSTREAM` (default `http://gateway:8080`: the portal calls the auth, merchant, pricing, document, dispatch,
  courier and assistant APIs, which only the gateway routes; no path and no trailing slash), `TRACKING_UPSTREAM`
  (default `http://tracking:8080`, the public tracking pages) and `DNS_RESOLVER` (default
  `127.0.0.11`, Docker's embedded DNS; use the cluster DNS service in Kubernetes). No secret is baked into the image.
- `GET /healthz` answers `200 ok` for health checks.

## Environments

The Angular build swaps `src/environments/environment.ts` for `environment.production.ts` in the `production`
configuration. Both have the same shape (`AppConfig` in `core/config/app-config.ts`):

| Setting | development | production | Meaning |
|---|---|---|---|
| `apiBase` | `/api/v1` | `/api/v1` | Relative base URL of every API call. There is no host in the bundle. |
| `devLogin` | `true` | `false` | Shows the "Developer sign-in" panel on the login page. It signs in through the merchant service's dev token endpoint (`POST /api/v1/dev/tokens`, only present in its `dev` profile) so the portal can be used before Identity exists. |

The portal reads its configuration from the injected `APP_CONFIG` token, never from `environment` directly, so
specs can override it. With `devLogin: false` the panel is not rendered and nothing calls the dev token endpoint.

Browser storage: the session (access token, refresh token, user) lives in memory and in `sessionStorage` under
`swiftdrop.merchant-portal.session`, which ends with the tab. Nothing is written to `localStorage`, cookies or the
URL, and one-time secrets (API keys, client secrets, webhook secrets) are held only while their dialog is open.

## How the merchant portal talks to the backend

Every request goes to the **same origin** under `/api/v1`, so the browser needs no CORS and the bundle needs no
host name.

- **In development** (`npm run start:merchant`) the dev server proxies according to `proxy.conf.json`: each prefix goes to
  the service that owns it on its host port (`/api/v1/auth` to Identity on 8081, `/api/v1/pricing` to Pricing on 8085, the
  public tracking pages to Tracking on 8087, receipts and invoices to Document on 8092, the assistant on 8093), the courier
  and dispatch calls go through the gateway on 8080, and everything else under `/api` goes to the merchant service on 8083.
  More specific prefixes must stay first. The admin console and the customer app have their own `proxy.conf.json` in their
  project folder (the customer app sends all of `/api` to the gateway on 8080).
- **In the container** nginx serves the build and reverse-proxies `/api/` to `API_UPSTREAM` with the request path
  unchanged (`/api/v1/merchants/me` reaches the API as `/api/v1/merchants/me`). The upstream is resolved at request
  time, so the portal can start before the API. Unknown paths fall back to `index.html` (client-side routes), hashed
  build files are cached for a year and `index.html` never is, and the responses carry a restrictive
  Content-Security-Policy plus the usual security headers (`script-src 'self'`; styles may be inline because Angular
  injects component styles at run time).
- **Authentication**: Identity's `POST /api/v1/auth/login`, `/signup` and `/refresh` are wrapped by one class,
  `core/auth/auth-api.service.ts`. The access token is attached by `auth.interceptor.ts`; a `401` triggers one
  token refresh and then a redirect to the login page. Route guards (`core/guards`) send a user without a
  merchant to `/onboarding` and an unapproved merchant to `/status`.
- **Merchant API calls** live in four typed services under `core/api` (`MerchantApi`, `CredentialApi`, `OrderApi`,
  `WebhookApi`). Their request and response types are in `core/models` and mirror `docs/merchant-service/CONTRACT.md`.
- **Errors**: `error.interceptor.ts` turns every failed call into an `AppError` (status, code, a message that is safe
  to show, field details, correlation id). Components show it with `<app-error-alert>`; they never print raw server
  text.

## Adding another app to the workspace

1. Generate it from this folder: `npx ng generate application <name> --style=css --routing --ssr=false`
   (use the project name the team agreed on). The CLI adds the `angular.json` entry and the project folder under
   `projects/<name>`.
2. Give it the same targets as `merchant-portal` in `angular.json`: a `test` target with `zone.js/testing`
   polyfills, and a `lint` target that points at `projects/<name>/eslint.config.js`. Copy that file from
   `merchant-portal` (it extends the root config) and keep the `app` selector prefix or choose your own.
3. Add the project's tsconfig files to the `references` list in the root `tsconfig.json`.
4. Add npm scripts next to `start:merchant` / `build:merchant`, for example `"start:customer"` and
   `"build:customer"`. `npm run lint`, `npm test` and `npm run build` already run every project.
5. If it is deployed as a container, add `Dockerfile.<name>` (copy `Dockerfile.merchant-portal` and change the
   project name) and an nginx template. Each app needs its own image because its build output and proxy rules differ.
6. Add its own dev-server proxy entries to `proxy.conf.json` only if it needs different routes; otherwise reuse the
   file. Keep longer, more specific prefixes before shorter ones.
7. Styles, fonts and images shared between apps already live in `projects/shared`: import `swiftdrop-ui.css` first in the
   app's `styles.css`, add the favicon and `manifest.webmanifest` like the other apps, and copy the `assets` entry of an
   existing project in `angular.json`. Shared TypeScript code should go into a library (`npx ng generate library
   shared-ui`) instead of being copied.

Keep the workspace green: `npm ci`, `npm run lint`, `npm test -- --watch=false --browsers=ChromeHeadless` and
`npm run build` must all pass before merging.

## Quality notes

- The unit tests run in real Chrome (Karma and Jasmine) and cover services, interceptors, guards, shared
  components and every page. Add a spec with each change.
- Accessibility is part of the definition of done: every control has a label, tables have captions, dialogs use the
  native `<dialog>` element (focus trap, Escape, focus return), colour is never the only signal (status badges also
  carry a symbol and a word), headings stay in order with one `h1` per page, and results of asynchronous actions are
  announced through a live region or by moving focus to them. After a page change focus moves to the main area;
  list filters and in-page links keep focus where it is.
- Never use `innerHTML` or `bypassSecurityTrust*`, and never log secrets or tokens.
