# Google sign-in: setup guide

SwiftDrop can let people sign in with their Google account ("Continue with Google" on the sign-in and sign-up pages of
the customer app and the merchant portal). The code is ready; what is missing is a Google OAuth client, which only the
owner of a Google account can create. This guide walks through it once, from an empty Google Cloud Console to a working
button. It takes about 15 minutes.

Until the two values below are set, Google sign-in stays switched off: the buttons are hidden, and an old bookmark to the
Google flow lands on the sign-in page with "Google sign-in is not set up on this server yet."

## 1. How it works (one paragraph)

The button is a plain link to Identity (`/api/v1/auth/google?app=customer` or `?app=merchant`). Identity stores a random
"state" value in a short-lived cookie and sends the browser to Google. After the person picks their account, Google sends
the browser back to Identity's **redirect URI** (`/api/v1/auth/google/callback`) with a one-time code. Identity checks the
state, swaps the code for the person's name, email and picture, signs them in, sets the usual refresh-token cookie and
sends the browser to the app's `/auth/callback` page, which opens the dashboard. The client secret never leaves Identity.

## 2. Create the Google Cloud project

1. Open <https://console.cloud.google.com/> and sign in with the Google account that should own the app.
2. In the top bar, click the project picker (it shows "Select a project" or the name of a project), then **New project**.
3. Project name: `SwiftDrop`. Leave the organisation as it is. Click **Create** and wait for the notification.
4. Make sure the project picker now shows **SwiftDrop**.

No API has to be enabled: sign-in only uses Google's standard OpenID Connect endpoints.

## 3. Configure the consent screen

Google renamed this area to **Google Auth Platform**; older guides call it **APIs & Services > OAuth consent screen**.
Both lead to the same settings.

1. Open the menu (three lines, top left) > **APIs & Services** > **OAuth consent screen** (or search for
   "Google Auth Platform" in the top search bar). If you see **Get started**, click it.
2. **App information**: App name `SwiftDrop`; User support email: your own address. Click **Next**.
3. **Audience**: choose **External** (anyone with a Google account, which includes Gmail addresses). Click **Next**.
4. **Contact information**: your email address again. Click **Next**, tick the agreement, click **Create**.
5. **Scopes** (under **Data Access**, or a "Scopes" step in the older screen): click **Add or remove scopes** and tick
   `openid`, `.../auth/userinfo.email` (`email`) and `.../auth/userinfo.profile` (`profile`). Click **Update**, then
   **Save**. These three are "non-sensitive" scopes, so Google does not need to review the app.
6. **Test users** (under **Audience**): while the app's publishing status is **Testing**, only the accounts listed here can
   sign in. Click **Add users** and add every Google address you will test with (yours, your team mates', the
   examiner's). Up to 100 addresses.

Leave the app in **Testing** for the assignment. Publishing it ("In production") removes the test-user list but makes
Google show a "Google hasn't verified this app" notice until it is verified; neither is needed for a demo.

## 4. Create the OAuth client

1. Go to **Clients** (Google Auth Platform) or **APIs & Services > Credentials > Create credentials > OAuth client ID**.
2. Application type: **Web application**. Name: `SwiftDrop local` (only you see it).
3. **Authorized JavaScript origins**: leave empty. SwiftDrop never talks to Google from the browser's JavaScript.
4. **Authorized redirect URIs**: click **Add URI** and paste exactly:

   ```
   http://localhost:8081/api/v1/auth/google/callback
   ```

   This is the default and the recommended one for Docker Compose: it goes straight to Identity's own port. You may add
   more URIs to the same client (one per line) if you use another way in; the one Identity sends must match one of them
   character for character (scheme, host, port, path, no trailing slash):

   | Where the callback goes | Redirect URI to register | Set in `.env` |
   |---|---|---|
   | Identity directly (default) | `http://localhost:8081/api/v1/auth/google/callback` | nothing |
   | Through the API gateway | `http://localhost:18080/api/v1/auth/google/callback` | `GOOGLE_REDIRECT_URI=` that value |
   | Through the customer app's nginx | `http://localhost:4200/api/v1/auth/google/callback` | `GOOGLE_REDIRECT_URI=` that value |
   | Kubernetes ingress | `https://YOUR_INGRESS_HOST/api/v1/auth/google/callback` | `GOOGLE_REDIRECT_URI=` that value |

   Use your gateway's real host port in the second row (it is `GATEWAY_PORT` in `.env`, 18080 on the reference machine).
   All three local variants work, because browsers share cookies across the ports of one host name. Do not mix
   `localhost` and `127.0.0.1`: they are different hosts for cookies, so open the apps with the same host name the
   redirect URI uses.
5. Click **Create**. A dialog shows the **Client ID** (ends in `.apps.googleusercontent.com`) and the **Client secret**.
   Copy both now (you can download the JSON as well). Treat the secret like a password: it goes into `.env` only, never
   into Git, a screenshot, a chat or a report.

Changes to redirect URIs can take a few minutes to reach Google's servers.

## 5. Put the values into `.env` and restart Identity

`.env` sits next to `docker-compose.yml` and is ignored by Git. Add (or fill in) these two lines:

```dotenv
GOOGLE_CLIENT_ID=YOUR_GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET=YOUR_GOOGLE_CLIENT_SECRET
```

Optional settings, all with working defaults for Docker Compose on one machine:

| Variable | Default | What it is |
|---|---|---|
| `GOOGLE_REDIRECT_URI` | `http://localhost:8081/api/v1/auth/google/callback` | Must equal a redirect URI registered in step 4. |
| `FRONTEND_URL` | `http://localhost:4200` | Customer app address. Google sign-ins started there return there. |
| `MERCHANT_FRONTEND_URL` | `http://localhost:4201` | Merchant portal address. Google sign-ins started there return there. |
| `COOKIE_SECURE` | `false` | `true` only when the apps are served over HTTPS (Kubernetes with TLS). |

Apply them (only Identity reads them):

```bash
docker compose up -d identity
```

The first time after this feature was added, Identity, the customer app and the merchant portal must also be rebuilt
(`docker compose up -d --build identity customer-app merchant-portal`). After that, changing `.env` needs only the
command above.

Identity's log then shows one line with the redirect URI to register:

```bash
docker compose logs identity | grep "Google sign-in"
# ... Google sign-in is on. Authorized redirect URI to register in Google Cloud Console: http://localhost:8081/...
```

Without the two values it shows `Google sign-in is off. To switch it on, set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET`.

## 6. Test it

1. `curl -s http://localhost:8081/api/v1/auth/providers` answers `{"google":true}`.
2. Open <http://localhost:4200/login> in a private window. Under the form there is "or" and **Continue with Google**.
3. Click it, pick one of the test users from step 3.6, accept. You land on "Signing you in" and then on the overview,
   signed in. A new person gets a customer account.
4. Open <http://localhost:4201/signup>, pick "A business", click **Sign up with Google** with another test user: you land
   on the business registration (onboarding) page, because the new account is a merchant without a business yet.
5. Cancel once on Google's screen: you are back on the sign-in page with "You cancelled Google sign-in."

## 7. What SwiftDrop receives and stores

Only what the `openid email profile` scopes give: Google's account id, the email address, the name and the profile
picture address. SwiftDrop stores the account id, the email, the name and the picture address on the user. It never
receives the Google password and keeps no Google tokens: the code is used once and thrown away.

Rules Identity applies:

- **The email must be verified by Google.** An unverified Google email never creates or signs in to an account
  ("Your Google email address is not verified").
- **New people** become customers. On the merchant portal's sign-up page they can choose a business or courier account
  instead; nobody can get an administrator or dispatcher account this way.
- **Administrators never sign in with Google.** An admin account keeps its password as the only way in, so a Google
  account controlled by someone else (a recycled or shared address) can never reach it ("This account cannot sign in
  with Google").
- **An account already linked to a different Google account** is refused the same way.
- **Existing accounts keep their role.**

### What happens to an existing password account

If someone signs in with Google using an email that already has a SwiftDrop password account, the two are joined: the
Google account is linked, **the password is removed and every earlier session of that account is signed out**. From then
on that person signs in with Google (or sets a new password with "Forgot your password?").

This protects against "pre-hijacking": an attacker could register a SwiftDrop account with someone else's address before
its owner ever arrives, set a password, and wait. When the real owner later signs in with Google, which proves they own
the address, the attacker's password and sessions stop working instead of sharing the account.

## 8. Troubleshooting

| What you see | Why | Fix |
|---|---|---|
| Google: "Error 400: redirect_uri_mismatch" | The redirect URI Identity sent is not in the client's list. | Copy the URI from Identity's start-up log line into **Authorized redirect URIs** exactly (http vs https, `localhost` vs `127.0.0.1`, port, no trailing slash). Wait a few minutes. |
| Google: "Access blocked: SwiftDrop has not completed the Google verification process" or "... can only be used within its organisation" | The account is not a test user while the app is in Testing, or the audience is Internal. | Add the address under **Audience > Test users**, or choose **External**. |
| No "Continue with Google" button | `/api/v1/auth/providers` says `false` (or Identity is down). | Set both values in `.env`, run `docker compose up -d identity`, check the log line. |
| "Google sign-in is not set up on this server yet" | Same as above, reached through an old link. | Same as above. |
| "Google sign-in did not work" right after choosing the account | The state cookie was missing or did not match (took longer than 10 minutes, a second tab started another attempt, the apps were opened on `127.0.0.1` while the redirect URI uses `localhost`), or the code exchange failed (wrong secret, the client was deleted, no internet from the Identity container). | Start again from the sign-in page in one tab, use the same host name everywhere, check `docker compose logs identity` for the one-line reason, check the secret. |
| Back on the sign-in page with "Google sign-in did not work" after "Signing you in" | The app could not turn the cookie into a session: the browser blocked the cookie. | Same host name everywhere; with plain `http://` keep `COOKIE_SECURE=false`. |
| Works on HTTPS only after a refresh, or never | `COOKIE_SECURE=false` behind HTTPS is fine; `COOKIE_SECURE=true` on plain `http://localhost` is not: browsers drop Secure cookies there. | `COOKIE_SECURE=true` only when every app and the API are served over `https://`. |
| "Your Google email address is not verified" | Google has not confirmed the address (rare; some Workspace or non-Gmail accounts). | Verify the address in the Google account settings, or sign in with email and password. |
| "This account cannot sign in with Google" | The account is an administrator, or is linked to another Google account. | Sign in with email and password. |

## 9. Kubernetes

Use the ingress host for everything and serve it over HTTPS:

```dotenv
GOOGLE_REDIRECT_URI=https://YOUR_INGRESS_HOST/api/v1/auth/google/callback
FRONTEND_URL=https://YOUR_INGRESS_HOST
MERCHANT_FRONTEND_URL=https://YOUR_MERCHANT_HOST
COOKIE_SECURE=true
```

`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` go into a Secret, the rest into the Identity ConfigMap. Register the
ingress redirect URI in the same OAuth client (step 4); the localhost one can stay.

One limit: cookies belong to a single host name, and Identity has a single redirect URI. The sign-in state cookie and the
session cookie therefore only meet again for the app served on the redirect URI's host, which is the customer app. The
manifests give the merchant portal its own host, so on Kubernetes the merchant portal keeps email-and-password sign-in;
"Continue with Google" works there only when both apps are served from one host name.
