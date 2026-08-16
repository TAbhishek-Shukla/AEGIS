# AEGIS — Angular Frontend for sso-backend

*Authenticated Entry & Global Identity Service*

AEGIS is the Angular frontend for the existing, frozen `sso-backend`. This document covers architecture, workflow, patterns, running the app locally against the real backend, testing, production build, security posture, and the intended OAuth2/OIDC migration path.

---

## 1. Architecture at a glance

```
Angular SPA (this repo)
  │  HTTPS + JSON, Authorization: Bearer <access_token>
  ▼
sso-backend  (Spring Boot, hexagonal architecture, MongoDB) — FROZEN, not modified by this project
```

- **Angular 22**, standalone components only — no `NgModule`s.
- **No UI component library.** Every visual element (`shared/components/*`) is hand-built against a small token-based design system (`shared/styles/`), so a future visual redesign is a token/CSS change, not a rewrite of `core/` or `features/`.
- **No state management library.** Authentication state is one injectable service (`AuthService`) built on Angular signals — the state surface is too small to justify NgRx or similar.
- **Functional guards/interceptors** (`CanActivateFn`, `HttpInterceptorFn`) — no class-based DI boilerplate.

### Folder structure

```
src/app/
├── core/
│   ├── auth/
│   │   ├── auth.service.ts        # session state (signals), login/refresh/logout orchestration
│   │   ├── auth.interceptor.ts    # Bearer attach + single-flight 401 → refresh → replay-once
│   │   ├── auth.guard.ts          # authGuard — UX only, see §4
│   │   ├── guest.guard.ts         # guestGuard — UX only, see §4
│   │   └── jwt-claims.ts          # isolated, display-only base64url JWT decode (no crypto, no verification)
│   ├── api/
│   │   ├── models.ts              # TS mirrors of sso-backend's DTOs, field-for-field
│   │   ├── api-error.ts           # ApiError type + mapHttpError()/violationFor() helpers
│   │   ├── auth-api.service.ts    # POST /api/v1/login, /token/refresh, /logout
│   │   └── registration-api.service.ts  # POST /api/v1/registrations
│   └── config/
│       └── app-config.ts          # AegisEnvironment type + APP_CONFIG injection token
├── features/
│   ├── login/login-page.{ts,html,scss}
│   ├── register/register-page.{ts,html,scss}
│   └── session/session-landing.{ts,html,scss}
├── shared/
│   ├── components/
│   │   ├── auth-card/    # centered-card shell for login/register
│   │   ├── button/       # primary/secondary/danger, loading state
│   │   ├── form-field/   # label + projected input + hint/error, wires aria-describedby ids
│   │   ├── error-summary/# accessible top-level error/status banner
│   │   └── claims-card/  # displays decoded JWT claims on the session page
│   ├── forms/field-error.ts   # shared Reactive Forms → user-facing error text mapping
│   └── styles/
│       ├── _tokens.scss   # THE single source of color/spacing/radii/shadow/type tokens
│       ├── _global.scss   # resets, base element styles, focus-visible, reduced-motion
│       └── _forms.scss    # .aegis-input — shared text-input styling
├── app.routes.ts
├── app.config.ts
└── app.ts
src/environments/
├── environment.ts              # production values (placeholders — see §7)
└── environment.development.ts  # dev values (placeholders — see §7)
```

**Design pattern used throughout `shared/components`:** dumb, presentational, `ChangeDetectionStrategy.OnPush`, signal `input()`/`output()` — no component reaches into `core/` directly. `features/*` pages own all business logic and wire shared components together. This is the classic **container/presentational** split, chosen so the presentational layer can be redesigned without touching `core/auth` or `core/api` — directly satisfying the "modular visual layer" requirement this project was built under.

---

## 2. Authentication flow

```
LoginPage.onSubmit()
  → AuthService.login(email, password)
    → AuthApiService.login()  — POST /api/v1/login  {clientId, clientSecret, email, password}
      ← 200 {access_token, token_type, expires_in, refresh_token}
    → AuthService stores access/refresh token + decoded claims (signals, memory only)
  → router → /session
```

`clientId`/`clientSecret` are **never** form fields — they come from build configuration (`APP_CONFIG`) and are injected into the request by `AuthApiService`, per the backend's actual login contract (`LoginRequest.java` requires both, `@NotBlank`).

## 3. Token lifecycle & storage decision

sso-backend returns both the access token and the refresh token as plain JSON fields — there is no cookie mechanism anywhere in the backend (`docs/security/token-strategy.md`'s HttpOnly-cookie plan was never built). The only persistent browser storage available for a JSON-returned value is `localStorage`/`sessionStorage`, and both are fully readable by any script on the page — a real XSS exposure for a 30-day-lived refresh token.

**Decision made for this build: tokens live in memory only** (`AuthService`'s signals), never written to any Web Storage or cookie.

**Consequence, by design, not a bug:** a full page reload or a closed tab always ends the session. There is no "remember me." This trades convenience for closing the storage exposure today; it can be revisited if the backend ever adds a cookie-based flow (Option A in the original contract analysis).

| Token | Lifetime (backend default) | Verifiable client-side? | Where it lives |
|---|---|---|---|
| Access token | 900s (`app.security.access-token.lifetime-seconds`) | No — signature checked server-side only | `AuthService` signal, memory |
| Refresh token | 2,592,000s / 30 days (`app.security.refresh-token.lifetime-seconds`) | N/A — opaque, hashed server-side | `AuthService` signal, memory |

## 4. Guards are UX, not security

`authGuard` and `guestGuard` control client-side navigation only. **sso-backend's `SecurityConfig` currently has `anyRequest().permitAll()` at the URL level** — verified directly in source — so there is no backend-enforced protected endpoint for these guards to reflect. If you add a real `@PreAuthorize`-protected endpoint later, these guards still won't be the enforcement point; the backend's own 401/403 responses are, and the interceptor already handles those.

## 5. HTTP interceptor & refresh concurrency

`core/auth/auth.interceptor.ts`:

1. Requests outside `apiBaseUrl` are passed through untouched — the access token is never attached to a third-party origin.
2. `login`, `registrations`, `token/refresh`, `logout`, `ping` never get a bearer header (they authenticate some other way, or not at all).
3. Every other authenticated request gets `Authorization: Bearer <access_token>`.
4. On a 401, the interceptor calls `AuthService.refreshAccessToken()` and replays the original request **exactly once** with the new token. A 401 on the retried request is not retried again — it propagates as a real error. This is what prevents an infinite loop.

**Why single-flight matters here specifically:** sso-backend rotates the refresh token on every use (`RefreshTokenService.refresh()` via an atomic `rotateIfActive`), and treats a second concurrent presentation of the same token as replay — revoking the *entire token family*. If N requests each independently called `/token/refresh` after a simultaneous 401, only one would win and the rest would each trigger a family-wide revocation, logging the user out unnecessarily.

`AuthService.refreshAccessToken()` solves this with a cached, `shareReplay(1)`'d observable: the first caller triggers the real HTTP call; every concurrent caller gets the *same* observable and therefore the *same* result, with only one network request ever sent. See `auth.service.spec.ts` and `auth.interceptor.spec.ts` for the concurrency tests.

## 6. Client credential limitation (read this before deploying)

`POST /api/v1/login` requires `clientId` **and** `clientSecret` in the request body — this is `sso-backend`'s actual, current, frozen contract (`LoginRequest.java`). A browser SPA cannot keep a value confidential once it ships to the client: `environment.ts`'s `clientSecret` **is visible to anyone who opens devtools or reads the bundled JS**, in every environment, always.

This is not a bug being carried forward — it's the documented cost of the backend's current confidential-client-shaped login endpoint being used from a public client (a browser). No amount of frontend obfuscation, splitting, or "encryption" changes this, and none was attempted here.

What this value *does* still provide: identification of which registered application is calling (for the client-scoped-roles model), not confidentiality. A leaked frontend `clientSecret` does not let anyone impersonate an individual user — a real password is still required — but it means the client-authentication layer provides no protection specific to this application once deployed.

**Never**: log it, persist it beyond the in-memory login request, display it in the UI, or send it to any origin other than `apiBaseUrl`.

## 7. Environment configuration

```ts
// src/environments/environment.development.ts (dev)
export const environment: AegisEnvironment = {
  production: false,
  apiBaseUrl: '',   // relative — see §8, the dev-server proxy handles this
  clientId: 'aegis-web',
  clientSecret: 'REPLACE_WITH_DEV_CLIENT_SECRET',
};
```

`environment.ts` (used for `ng build --configuration production`) ships with `REPLACE_WITH_PRODUCTION_*` placeholders, including a real `https://` `apiBaseUrl` you must fill in — verified in this build's output bundle that these are what actually ship, not the dev values. Real production values must come from your deployment pipeline (build-time file replacement or a config-injection step) — never commit a real secret to either file.

## 8. CORS — outside this project's scope, worked around for local dev only

**Verified: zero CORS configuration exists anywhere in `sso-backend`'s source** (`grep -r cors src/` → no matches; no `CorsConfigurationSource` bean in `SecurityConfig`). This frontend was built against that reality without modifying the backend, per this task's explicit "do not modify the backend" boundary — CORS is enforced by the *browser* against the *server's* response headers, so no amount of frontend code can add a header the server never sends.

**What's fixed here, and how:** `ng serve` now runs with `proxy.conf.json` (wired via `angular.json`'s `serve.options.proxyConfig`), which forwards any `/api/*` and `/actuator/*` request made to `localhost:4200` straight through to `localhost:8080` **on the Node dev-server side**, invisibly to the browser. The browser only ever talks to `localhost:4200` — same origin as the page itself — so no CORS preflight happens at all, and nothing on the backend had to change. This is why `environment.development.ts`'s `apiBaseUrl` is now `''` (relative): `AuthApiService` builds requests like `/api/v1/login`, which the browser resolves against its own origin, and the proxy takes it from there. `auth.interceptor.ts`'s origin-matching logic (`isApiRequest()`) was written to handle this case explicitly — when `apiBaseUrl` is empty, it still only matches genuinely relative URLs, so the bearer token still never leaks to an absolute third-party URL (covered by `auth.interceptor.spec.ts`'s "dev-server proxy mode" tests).

**What's still not fixed, and can't be from here:** this proxy only exists while `ng serve` is running. The moment this app is built (`ng build`) and deployed anywhere as static files, there is no Node process left to proxy anything — a real fix is still required before any non-same-origin deployment works:
- Add explicit per-environment CORS origin allow-listing to the backend (never a wildcard) — someone with access to `sso-backend` needs to do this.
- Or reverse-proxy the deployed Angular build behind the same origin as the API (e.g. an nginx/CDN rule), sidestepping CORS entirely — no backend change needed, but it's an infrastructure decision, not something this repository controls.

### Which `apiBaseUrl` to use, for each situation you'll actually hit

The right value depends entirely on *where the browser is loading AEGIS from* and *where the backend actually lives* — not on which file you happen to be editing. Pick the row that matches what you're doing:

| You're doing this | Backend is at | `apiBaseUrl` should be | Why |
|---|---|---|---|
| Local dev, `npm start` / `ng serve` | `localhost:8080`, same machine | `''` (empty — already the default in `environment.development.ts`) | The dev-server proxy (§8) forwards `/api/*` for you. Setting a real origin here would *skip* the proxy and hit the CORS wall again. |
| Local dev, but the backend is deployed somewhere remote (a shared dev/staging server) instead of on your machine | e.g. `https://api-dev.example.com` | Edit `proxy.conf.json`'s `target` to that URL, keep `apiBaseUrl: ''` | Same reasoning as above — you still want the *browser* talking only to `localhost:4200`; only the proxy's forward target changes. Do **not** put the remote URL directly into `apiBaseUrl` unless that remote backend already has CORS configured for your local origin (it almost certainly doesn't). |
| Production build (`ng build --configuration production`), deployed to its own domain, calling a backend on a **different** domain | e.g. `https://api.example.com` | The real absolute URL, e.g. `https://api.example.com`, in `environment.ts` | There is no dev-server proxy in a static production build — this is the one case where a real cross-origin `apiBaseUrl` is unavoidable, **and it requires the backend to have CORS configured for your production frontend's exact origin** (§8) or the browser will block it exactly like local dev did before the proxy fix. |
| Production build, deployed behind the same origin as the backend (reverse-proxied so both are served from one domain) | Same domain as the frontend, e.g. both behind `https://app.example.com` | `''` (empty), same as local dev | Same-origin means no CORS check ever applies — this sidesteps §8's backend requirement entirely, at the cost of an infrastructure reverse-proxy rule instead. |

The one wrong move to avoid: putting `http://localhost:8080` into `apiBaseUrl` for anything other than a manual/offline sanity check (e.g. `curl`) — that value bypasses the dev proxy, so a browser using it will hit the exact CORS error this section fixed.

---

## 9. Running it locally

### Backend (`sso-backend`, separate repo at `C:\Users\abhis\Downloads\sso-backend`)

Requires: Java 21, Maven, a local MongoDB.

```sh
# 1. Start MongoDB locally (any method — Docker shown here) on the default port
docker run -d --name sso-mongo -p 27017:27017 mongo:7

# 2. From the sso-backend directory, run the backend (dev profile is the default)
cd C:\Users\abhis\Downloads\sso-backend
mvn spring-boot:run
```

- Listens on **http://localhost:8080** by default (`SERVER_PORT`, unset).
- Dev profile falls back to `mongodb://localhost:27017/sso_backend_dev` if `MONGODB_URI` is unset.
- JWT signing keys are optional in dev (an ephemeral in-memory RSA keypair is generated — every token is invalidated on backend restart; this is fine for local testing, just re-login after restarting the backend).
- **CORS is not configured** (see §8) — if you hit CORS errors calling from `http://localhost:4200`, that's this, not a frontend bug; someone with access to `sso-backend` needs to add it.

**A `Client` document must exist before any login can succeed — there is no default client.** One-time setup, run once against your local Mongo:

```sh
# Generate a raw secret
openssl rand -base64 32
# → copy this value, you'll need it below AND in environment.development.ts

# Build the backend jar once (from the sso-backend directory)
mvn -q clean package -DskipTests

# Hash the secret with the exact BCrypt config the backend verifies against
java -cp target/sso-backend-0.1.0-SNAPSHOT.jar \
  -Dloader.main=com.ssobackend.tooling.GenerateBcryptHash \
  org.springframework.boot.loader.launch.PropertiesLauncher
# Paste the raw secret when prompted → copy the printed BCrypt hash

# Insert the client document, matching environment.development.ts's clientId
mongosh "mongodb://localhost:27017/sso_backend_dev" --eval '
db.clients.insertOne({
  clientId: "aegis-web",
  hashedSecret: "PASTE_THE_HASH_HERE"
})
'
```

Then put the **raw** secret from step 1 (not the hash) into `src/environments/environment.development.ts`'s `clientSecret`. This file is version-controlled like any other source file — treat your local edit as a workstation-only change (e.g. `git update-index --assume-unchanged` or a local stash) rather than committing your real dev secret over the placeholder.

### Frontend (this repo)

```sh
npm install        # first time only
npm start           # = ng serve, http://localhost:4200
```

Then open **http://localhost:4200** — it redirects to `/login`. Register a user via `/register`, then sign in.

### Production build

```sh
npm run build        # = ng build --configuration production
```

Output in `dist/aegis/browser/`. Verified in this build: no `localhost` URLs, no dev placeholder values, only the `REPLACE_WITH_PRODUCTION_*` placeholders ship — confirm your deployment pipeline replaces these before going live.

---

## 10. Testing

```sh
npm test        # = ng test — Vitest via @angular/build:unit-test, headless jsdom
```

46 tests across 12 spec files as of this build. Coverage map:

| Area | File | What's covered |
|---|---|---|
| Auth state | `core/auth/auth.service.spec.ts` | login/logout/refresh success+failure, memory-only storage, **single-flight refresh concurrency**, no-refresh-token short-circuit |
| Interceptor | `core/auth/auth.interceptor.spec.ts` | header attach/skip rules, cross-origin exclusion, 401→refresh→replay-once, **no infinite loop on repeated 401**, **concurrent 401 coordination** |
| Guards | `core/auth/auth.guard.spec.ts`, `guest.guard.spec.ts` | both directions, explicit non-enforcement assertion |
| JWT decode | `core/auth/jwt-claims.spec.ts` | valid decode, malformed token, missing claims, bad base64 — all non-throwing |
| API shape | `core/api/*.spec.ts` | exact request bodies incl. snake_case `TokenResponse`, exact endpoint paths |
| Error mapping | `core/api/api-error.spec.ts` | real `ApiError` recognition vs. network-failure fallback |
| Forms/pages | `features/*/*.spec.ts` | required/email/minlength validation, backend violation → field mapping, generic-message enumeration resistance, success/loading states, logout wiring |

## 11. Security audit summary

| # | Area | Finding | Classification |
|---|---|---|---|
| 1 | Token storage | Memory-only, never Web Storage/cookies | Resolved (accepted UX cost: no persistence across reload) |
| 2 | Client secret exposure | Unavoidable given current backend contract; documented, never logged/persisted/displayed | ACCEPTED/DEFERRED — backend change required to fully resolve |
| 3 | XSS / unsafe HTML | No `innerHTML`, no `bypassSecurityTrust*`, all output via interpolation | Resolved |
| 4 | Refresh rotation / concurrency | Single-flight `shareReplay(1)` in `AuthService`; tested | Resolved |
| 5 | Interceptor recursion / infinite retry | Retry exactly once, direct `next()` call (not re-entrant); tested | Resolved |
| 6 | Logout | Clears local state synchronously, backend call best-effort | Resolved |
| 7 | Guards as security | Explicitly documented as UX-only in code and here | Resolved (by disclosure) |
| 8 | CORS | Not present on backend; cannot be fixed frontend-side | BLOCKER for any cross-origin deployment until backend adds it |
| 9 | HTTPS | Not enforced by the SPA itself (deployment-layer concern); `apiBaseUrl` in prod template uses `https://` | Deployment responsibility, documented |
| 10 | Logging | No token/secret/password logged anywhere in `core/` | Resolved |
| 11 | Dependencies | Zero non-Angular runtime dependencies added | Resolved |
| 12 | Production config | Verified via built bundle: no localhost/dev leakage into prod build | Resolved |

No unresolved **BLOCKER** originating in this codebase. Item 8 (CORS) is a blocker for real cross-origin deployment but is explicitly out of this project's scope per the task boundary ("do not modify the backend").

---

## 12. Future: OAuth2/OIDC Authorization Code + PKCE migration

`sso-backend` is **not** currently an OAuth2/OIDC authorization server — no `/authorize`, `/token` (OAuth-shaped), `/jwks`, or discovery endpoint exists. This frontend was deliberately built so that migrating to Authorization Code + PKCE later is a change to the authentication *adapter*, not to every feature:

- `AuthService`'s public surface (`login()`, `refreshAccessToken()`, `logout()`, `claims()`, `isAuthenticated()`) is the only thing `features/*`, guards, and the interceptor depend on.
- Migrating means replacing `AuthApiService`'s internals (direct POST → redirect + code exchange) and `AuthService.login()`'s implementation. `LoginPage`'s form, `SessionLanding`, the guards, and the interceptor's Bearer-attach logic are unaffected, because they only ever consume "is there a live access token" — never how it was obtained.
- The current `clientSecret` requirement (§6) disappears entirely under PKCE — a public client proves possession via a code verifier, not a shared secret. That's the actual fix for §6, not anything achievable in Angular alone today.

---

## 13. What was deliberately not built

Per this task's explicit boundary — no backend changes — the following do not exist in this frontend because the backend has no endpoint for them:

- Password reset / "forgot password"
- Email verification flow
- `GET /api/v1/me` — the session page shows only what the access token's claims carry (`sub`, `client_id`, `roles`, `exp`)
- Any role-gated UI backed by a real protected endpoint (none exists yet — see §4)
