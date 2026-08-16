# Learning AEGIS: How This System Works, End to End

*AEGIS — Authenticated Entry & Global Identity Service.*

This is a walkthrough of the whole system — Angular frontend (this repo, AEGIS) and `sso-backend` (the Java/Spring Boot service it talks to) — written for a junior engineer who wants to understand not just *what* the code does but *why* it's shaped this way. Every claim below points at a real file so you can go read it yourself.

---

## 1. The big picture

```mermaid
flowchart LR
    Browser["Your browser"] -->|renders| Angular["AEGIS (Angular SPA)\nthis repo"]
    Angular -->|HTTPS + JSON\nAuthorization: Bearer ...| Backend["sso-backend\n(Spring Boot)"]
    Backend --> Mongo[(MongoDB)]
```

Two completely separate deployable things, talking only over HTTP:

- **sso-backend** owns identity. It stores users, hashes passwords, issues tokens, and decides who's allowed to do what. It has no idea what a button looks like.
- **AEGIS** owns the user experience. It never touches a database, never hashes a password, never decides "is this token real" — it only *asks* the backend and renders the answer.

This split is the whole point of a "backend" and a "frontend" being separate things: each can change, redeploy, or even be rewritten in a different language/framework without the other caring, as long as the HTTP contract between them stays the same.

---

## 2. sso-backend: Ports & Adapters (Hexagonal Architecture)

### The core idea, in one sentence

**The business logic (the "domain") should not know or care *how* it's being called (HTTP? a queue? a test?) or *what* it's storing data in (MongoDB? Postgres? memory?).**

Most beginner projects put everything in one pile: a `LoginController` that directly calls `MongoRepository`, hashes the password inline, and builds the JWT itself. That works, but you can't test it without a real database, and you can't swap MongoDB for something else without touching login logic.

sso-backend avoids this with three layers:

```mermaid
flowchart TD
    subgraph "adapter (outside world)"
        Web["adapter.in.web\nControllers, DTOs"]
        Mongo["adapter.out.persistence.mongo\nSpring Data"]
        Sec["adapter.out.security\nBCrypt, JWT, SecureRandom"]
    end
    subgraph "application (orchestration)"
        Service["*Service classes\ne.g. LoginService"]
        PortIn["port.in\ninterfaces the web layer calls"]
        PortOut["port.out\ninterfaces the app layer needs"]
    end
    subgraph "domain (pure business rules)"
        Dom["User, Client, RefreshToken,\nClientRoleAssignment"]
    end

    Web --> PortIn --> Service
    Service --> PortOut
    Service --> Dom
    Mongo -.implements.-> PortOut
    Sec -.implements.-> PortOut
```

- **`domain`** (`com.ssobackend.domain.*`) — plain Java classes with zero Spring/Mongo/HTTP imports. `User`, `Client`, `RefreshToken`. These enforce their own invariants (e.g. `Client`'s constructor throws if `clientId` is blank) regardless of where they came from.
- **`application`** (`LoginService`, `RegisterUserService`, `RefreshTokenService`, `LogoutService`) — the actual business steps ("authenticate the client, then the user, then issue tokens"). These classes only ever talk to **interfaces** (`port.in`, `port.out`), never to a concrete `MongoRepository` or `BCryptPasswordEncoder` class.
- **`adapter`** — the concrete implementations. `adapter.in.web.LoginController` translates an HTTP POST into a call on the `LoginUseCase` interface. `adapter.out.persistence.mongo.UserRepositoryAdapter` implements the `UserRepository` interface against real MongoDB.

**Why this matters practically:** `LoginServiceTest` tests all of `LoginService`'s logic — client authentication, dummy-hash timing defense, role lookup, token issuance — with plain Mockito mocks and **no database, no Spring context, no HTTP**. It runs in milliseconds. That's only possible because `LoginService` never imported a Mongo class in the first place.

### Walking one request end to end: login

```
1. Browser → POST /api/v1/login {clientId, clientSecret, email, password}
2. LoginController (adapter.in.web) — deserializes the JSON into a LoginRequest DTO,
   validates it (@NotBlank on every field via Jakarta Validation), wraps it in a
   LoginCommand, calls loginUseCase.login(command)
3. LoginService (application) — the actual orchestration:
     a. authenticateClient(clientId, clientSecret)
          → ClientRepository.findByClientId()   [an interface — the real MongoDB
            lookup happens in ClientRepositoryAdapter, which LoginService never sees]
          → PasswordHasher.matches(secret, hashedSecret)  [BCrypt]
          → if not found: still run a dummy BCrypt comparison anyway (see §4 below)
     b. same two steps again for the user's email/password
     c. ClientRoleRepository.findByUserIdAndClientId() — what roles does this
        user have for THIS specific client?
     d. AccessTokenIssuer.issue(user, clientId, roles) — signs a JWT (RS256)
     e. RefreshTokenFactory.issue(...) — generates a random opaque string, hashes
        it, saves the hash to MongoDB, returns the RAW string (never saved anywhere)
4. LoginController wraps the result in a TokenResponse and returns 200
5. Browser now has an access_token (JWT) and a refresh_token (opaque string)
```

Every arrow in step 3 crosses an interface boundary. That's Ports & Adapters in action — `LoginService` is 100 lines of orchestration and zero lines of "how do I talk to Mongo."

### Design patterns you'll actually find in this codebase

A junior-engineer-friendly definition of each, plus exactly where it lives:

| Pattern | Plain-English definition | Where in sso-backend |
|---|---|---|
| **Repository** | "A collection-like interface for fetching/saving domain objects, hiding the database." | `UserRepository`, `ClientRepository`, `RefreshTokenRepository` (interfaces) + their `*Adapter` implementations |
| **Adapter** | "A class that translates between two shapes that don't match — here, a Mongo document ↔ a domain object." | `UserRepositoryAdapter.toDomain()` — converts `UserDocument` (Mongo) into `User` (domain) and back |
| **Dependency Injection / Inversion** | "A class asks for what it needs via its constructor instead of creating it itself; something else (Spring) decides what concrete thing to hand it." | Every `*Service` constructor takes interfaces; `config.UseCaseConfig` wires which concrete class Spring actually instantiates |
| **Strategy** | "An interface with one algorithm today, swappable for another later without touching the caller." | `PasswordHasher` — currently BCrypt only, but `LoginService` doesn't know that; it just calls `.matches()` |
| **Factory** | "A named method that builds a properly-initialized object instead of calling `new` everywhere." | `RefreshTokenFactory.issue()` (generate → hash → save → return raw value, three steps every caller needs); `User.newUnverifiedUser()` |
| **Command** | "A small data-only object representing 'do this thing', decoupling the caller's shape from the use case's input." | `LoginCommand`, `RegisterUserCommand`, `RefreshTokenCommand`, `LogoutCommand` — all plain `record`s |
| **Chain of Responsibility (as a Filter)** | "A pipeline of small steps a request passes through, each handling one concern." | `JwtAuthenticationFilter` — sits in Spring Security's filter chain, only concern is "if there's a valid Bearer token, populate who's making this request" |
| **Controller Advice / centralized exception handling** | "One place that turns any exception into the right HTTP response, instead of try/catch in every controller." | `GlobalExceptionHandler` — turns `InvalidCredentialsException` into 401, a validation failure into 400, etc., all with the same JSON shape |

### Security ideas worth understanding, not just using

**Why hash passwords with BCrypt instead of storing them plainly?** If the database ever leaks, plaintext passwords are an immediate catastrophe (people reuse passwords everywhere). BCrypt is a *one-way* function — you can check "does this password match?" without ever being able to recover the original from the hash.

**Why does a JWT need a signature (RS256)?** A JWT's claims (`sub`, `client_id`, `roles`) are just base64-encoded JSON — anyone can *read* them without any key. The signature is what stops anyone from *forging* one — you'd need the private key, which only `sso-backend` has (`JwtSigningKeyProvider`). This is why the frontend's `jwt-claims.ts` decode function is explicitly documented as "not verification" — decoding just reads the (public) claims; only the backend, holding the private key, can prove they're genuine.

**Why is the refresh token "opaque" (a random string) instead of also a JWT?** A JWT can't be un-issued once signed — there's no way to "delete" it early without extra machinery. A refresh token needs to be revocable (stolen? logged out? rotate it away) and lives for 30 days, so it's stored server-side (as a hash, so even a database leak doesn't hand out usable tokens) and can be looked up and killed.

**What's "refresh token rotation" and why do you get a *new* refresh token every time you refresh?** Every time you use a refresh token, sso-backend gives you a brand new one and kills the old one. If someone ever steals a refresh token and uses it, and *then* the real user's app also tries to use its (now-dead) copy, the backend sees a dead token being reused — a strong signal of theft — and revokes the *entire family* of tokens, logging both the attacker and the real device out. This is why AEGIS's frontend goes out of its way (`AuthService.refreshAccessToken()`, see §4 below) to never let two requests refresh at the same time with the same token — that would trigger this exact "theft" signal against yourself.

**What's "enumeration resistance" / the dummy-hash trick?** If a login endpoint says "no such user" for a bad email but "wrong password" for a bad password, an attacker can silently discover which emails have accounts by trying each one and watching the message change — and even by watching how *long* the response takes (checking a password against a real BCrypt hash takes measurably longer than an instant "no such user" reply). `LoginService` closes both channels: same generic message either way, *and* it runs a dummy BCrypt comparison against a hardcoded fake hash even when no user was found, so the timing looks the same either way.

---

## 3. AEGIS (Angular frontend): the same ideas, different language

### Why standalone components, no NgModules

Older Angular required every component to be declared in an `NgModule`. Modern Angular (what this project uses) lets a component just list what it needs (`imports: [...]`) directly. Less indirection, easier to see what a file actually depends on just by opening it.

### The folder split: `core/`, `features/`, `shared/`

This mirrors the backend's layering instinct, adapted for a frontend:

- **`core/`** — the "no UI" layer. `AuthService`, the interceptor, guards, API services. This is where all the *decisions* happen (is the user logged in? what does this API return?).
- **`features/`** — one folder per screen (`login`, `register`, `session`). These are the only files allowed to *combine* `core/` services with `shared/` components into an actual page.
- **`shared/`** — dumb, reusable, presentational pieces (`AppButton`, `AppFormField`) that know nothing about auth or APIs — they just render whatever `input()`s they're given and emit `output()`s when clicked. This is called the **container/presentational pattern**: `features/*` are "containers" (they know *what* is happening), `shared/components/*` are "presentational" (they only know *how to draw it*).

Why split it this way? Because it's exactly the thing that lets you redesign the whole visual look of AEGIS later (swap `shared/styles/_tokens.scss`, rewrite `AppButton`'s template) without touching a single line of `core/auth` — the login logic and the login *button's pixels* are entirely decoupled.

### Signals vs. Observables — the two reactive tools this project uses

If you're newer to Angular, these look similar but solve different problems:

- **`Observable<T>`** (from RxJS) — models a *stream of events over time*, especially async ones like an HTTP call. You `subscribe()` to find out what happened. `AuthApiService.login()` returns an `Observable<TokenResponse>` because "make an HTTP call and eventually get a response" is inherently async and might never resolve (network failure) or might error.
- **`signal<T>()`** (Angular's newer primitive) — models a *piece of state right now*, and automatically re-renders any template that reads it when it changes. `AuthService.accessToken` is a signal because "is the user logged in, right now" is a simple value the UI needs to react to instantly, not a stream of events.

You'll see the pattern repeatedly in this codebase: an `Observable` is used for the *action* (calling `login()`), and its result is used to *update* a `signal` (`AuthService.applyTokens()`), which the UI then reads reactively.

### `AuthService`: single source of truth

Every piece of "am I logged in, and as whom" lives in exactly one place — `core/auth/auth.service.ts`. `LoginPage` doesn't know what a JWT looks like. `SessionLanding` doesn't know how tokens get refreshed. They just call `AuthService.login()` / read `AuthService.claims()` / call `AuthService.logout()`. This is the same instinct as the backend's `LoginService` being the one place that knows the full login algorithm — one class owns one responsibility completely, and everything else just asks it questions.

### The trickiest part: the interceptor's single-flight refresh

This is worth slowing down on, because it's a genuinely subtle concurrency problem.

**The naive (broken) approach:** every time any HTTP call gets a 401, immediately call `/token/refresh`. If your session page fires 3 API calls at once and the access token just expired, you'd get *3 separate* refresh calls, all racing to use the *same* (still valid, for a few more milliseconds) refresh token. Per §2's rotation explanation above, sso-backend only lets **one** of those three win — the other two look exactly like token theft to the backend, and it revokes the whole family. Your user gets logged out by their *own* browser's own requests.

**The fix — a "single-flight" pattern:**

```ts
// core/auth/auth.service.ts (simplified)
private refreshInFlight$: Observable<TokenResponse> | null = null;

refreshAccessToken(): Observable<TokenResponse> {
  if (this.refreshInFlight$) {
    return this.refreshInFlight$;   // <-- callers #2 and #3 land here
  }
  this.refreshInFlight$ = this.authApi.refresh(token).pipe(
    tap(applyNewTokens),
    finalize(() => (this.refreshInFlight$ = null)),
    shareReplay(1),                 // <-- the actual magic
  );
  return this.refreshInFlight$;
}
```

`shareReplay(1)` turns a normally "one subscriber, one HTTP call" Observable into "many subscribers, one shared HTTP call, everyone gets the same answer." So: 3 concurrent 401s → the interceptor calls `refreshAccessToken()` 3 times → the *first* call actually fires the network request → the 2nd and 3rd get handed the *same* in-flight Observable instead of starting their own → exactly one `/token/refresh` request goes out, and all 3 original requests get retried once it resolves. See `auth.service.spec.ts`'s "coordinates concurrent refresh calls into exactly one HTTP request" test — that test is *proving* this exact scenario doesn't break.

### Guards: navigation convenience, never security

`authGuard`/`guestGuard` decide which route Angular *renders*. They do **not** decide what the backend will accept — sso-backend's own `SecurityConfig` (`anyRequest().permitAll()` right now, verified) is the only real authority on that. If you disabled JavaScript and hand-crafted an HTTP request, guards wouldn't stop you — and they're not supposed to. This is a common junior mistake worth internalizing early: **anything enforced only in the browser is a UX nicety, not a security boundary**, because the user fully controls their own browser.

### Reactive Forms + the validation strategy

`LoginPage`/`RegisterPage` use Angular's `FormGroup`/`Validators` to give instant feedback ("this is required," "not a valid email") without a network round-trip. But the *actual* source of truth is still the backend — see `applyError()` in `register-page.ts`: when the backend rejects a submission with a 400, its `violations[]` array gets mapped onto the *same* form controls (`control.setErrors({ server: message })`), so a client-side check and a server-side rejection render identically to the user. Client-side validation is a UX shortcut; server-side validation is the real rule.

### Design tokens: one file controls the whole look

`shared/styles/_tokens.scss` defines every color, spacing value, radius, and shadow as a CSS custom property (`--aegis-color-accent`, `--aegis-space-4`, etc.). Every component's `.scss` file reads these variables instead of hardcoding a hex color or a pixel value. The payoff: to reskin the entire app (new brand colors, different spacing scale), you edit *one file*, not forty.

---

## 4. One click, traced across both codebases

Putting it all together — what actually happens when a user types their email/password and clicks "Sign in":

```
1.  Browser: user clicks submit → LoginPage.onSubmit() (Angular)
2.  Angular: form is valid → AuthService.login(email, password)
3.  Angular: AuthApiService.login() builds the request body,
    injecting clientId/clientSecret from environment config
    → HttpClient.post('/api/v1/login', body)   [relative — see step 4]
4.  [ crosses the network. In local dev this URL is relative on purpose:
    ng serve's proxy.conf.json forwards /api/* to localhost:8080 itself, so
    the browser never leaves localhost:4200 and CORS never applies (see
    README §8). A real deployment has no such proxy — there, apiBaseUrl is a
    real cross-origin URL and the backend must have CORS configured for it,
    or be reverse-proxied onto the same origin as the frontend instead
    (README §8's "Which apiBaseUrl to use" table). ]
5.  Backend: LoginController receives it, validates the DTO, builds a LoginCommand
6.  Backend: LoginService.login() — client auth, user auth, role lookup,
    JWT signed (RS256), refresh token generated + hashed + saved to MongoDB
7.  Backend: 200 OK, body = {access_token, token_type, expires_in, refresh_token}
8.  Angular: AuthService.applyTokens() — stores both tokens + decoded JWT claims
    in memory-only signals (never localStorage — see README §3)
9.  Angular: LoginPage's subscribe(next: ...) fires → router.navigateByUrl('/session')
10. Angular: authGuard checks AuthService.isAuthenticated() → true → SessionLanding renders
11. Angular: SessionLanding reads AuthService.claims() (already decoded in step 8)
    and displays sub/client_id/roles/exp via AppClaimsCard — no extra network call,
    because sso-backend has no GET /api/v1/me to call (see README §13)
```

Notice that steps 1–4 and 8–11 are entirely Angular's concern, and steps 5–7 are entirely the backend's — the *only* thing they share is the shape of the HTTP request/response, defined once in `core/api/models.ts` (frontend) and mirrored exactly by the real Java DTOs (backend). That shared contract, and nothing else, is what lets these two codebases evolve independently.

---

## 5. Reusing this system in production, across multiple applications

Neither half of this system was built as a one-off. Here's how each is actually meant to be reused once there's more than one application in the picture (a web app, a mobile app, an internal admin tool, a partner integration…).

### The backend was built multi-tenant from day one

sso-backend's whole reason for the `clientId` concept (§2 above) is so that **one identity store serves many applications**, each with its own trust level:

```mermaid
graph TD
    Users[(One users collection\none password per human)]
    Users -->|clientId: web-app| RolesWeb["USER"]
    Users -->|clientId: admin-console| RolesAdmin["ADMIN"]
    Users -->|clientId: mobile-app| RolesMobile["no assignment → no roles"]
```

The same person (`Alice`) can be an ordinary `USER` in the customer-facing web app, an `ADMIN` in the internal admin console, and hold no role at all in a mobile app — from the *same* underlying account, the *same* password, the *same* `users` document. Nothing about `LoginService`, `RefreshTokenService`, or the JWT-issuing code changes per application; only which `clientId` is presented at login, and which `client_role_assignments` row (if any) exists for that `(userId, clientId)` pair.

**To onboard a new application in production**, an operator does exactly what `docs/operations/client-provisioning.md` describes (see README §9's walkthrough): generate a secret, hash it, `mongosh` a new `clients` document with a new `clientId`. No backend code changes, no redeploy — that's the entire point of the client-scoped model existing.

**What this does *not* give you for free:** a shared login session across applications (true "single sign-on," where logging into one app logs you into another without re-entering credentials) isn't implemented — each application still calls `/api/v1/login` independently with its own `clientId`. Getting real cross-application SSO (one login, many apps trust it silently) is exactly what the OAuth2/OIDC Authorization Code + PKCE migration (§12 of the README) would add — that's the standard, well-understood way to solve it, and it's why the backend's own docs treat it as the intended eventual shape rather than something to hand-rolled here.

### The frontend was built so `core/` and `shared/` outlive any one application

Look back at the `core/` vs `features/` split in §3. That boundary isn't just tidiness — it's the actual reuse seam:

| Reusable as-is for a new app | Rebuilt per application |
|---|---|
| `core/auth/*` — token lifecycle, single-flight refresh, guards | `features/*` — the actual screens, forms, business flows |
| `core/api/*` — the DTO contract, error mapping | Application-specific API calls beyond auth |
| `shared/components/*` — button, form-field, error-summary | Branding: logo, copy, the specific screens shown |
| `shared/styles/_tokens.scss` — the *mechanism* for theming | The *values* in that file (a new app's actual brand colors) |

**In practice, there are two honest ways to reuse this for a second application**, and which one makes sense depends on how different the second app is:

1. **Fork this repo, change the `features/` folder and the token values.** Fastest, zero new tooling. Right choice if you're standing up one more full frontend soon and don't yet have three+ consumers.
2. **Extract `core/` + `shared/` into a private npm package** (e.g. `@yourorg/aegis-core`), version it, and have each application's Angular repo depend on it — each app then only contains its own `features/`. Right choice once you actually have multiple frontends in production and are fixing the same auth bug in more than one repo — that's the concrete signal it's time, not a guess made up front. (This project deliberately did **not** pre-build that packaging — see the process rule in `sso-backend/CLAUDE.md` §4, "don't build infrastructure ahead of the feature that actually needs it," which applies here too: a monorepo/package split before a second real consumer exists would be speculative work with no one to validate it against.)

Either way, the same `clientId`/`clientSecret` limitation (README §6) and the same CORS requirement (README §8) apply per-application — each new frontend needs its own registered `Client` document, and the backend's CORS allow-list needs that application's real origin added before it can be deployed anywhere but the same origin as the API.

---

## 6. Quick glossary

| Term | One-line definition |
|---|---|
| **DTO** (Data Transfer Object) | A plain object shaped exactly like what goes over the wire — not a domain object, just a shipping container for data. |
| **Hexagonal Architecture / Ports & Adapters** | Business logic depends on interfaces ("ports"); concrete tech (DB, HTTP) "plugs in" as an "adapter" implementing those interfaces. |
| **Dependency Injection (DI)** | A class receives its dependencies from the outside (usually via constructor) instead of constructing them itself. |
| **JWT (JSON Web Token)** | A signed, self-contained token — anyone can read its claims, but only the signer's key can prove they're genuine. |
| **Opaque token** | A token with no readable structure — just a random string; meaning only exists server-side, via a database lookup. |
| **Interceptor** | Code that runs on every outgoing/incoming HTTP request, without each call site having to remember to do it. |
| **Guard** | Code that runs before a route change, deciding whether to allow it. |
| **Observable** | An RxJS stream of async values over time — you `subscribe()` to react to them. |
| **Signal** | An Angular reactive value — reading it in a template automatically re-renders when it changes. |
| **Enumeration resistance** | Design that prevents an attacker from discovering which accounts/emails/clients exist by watching how error responses differ. |
| **CORS** | A browser security rule blocking a page from origin A calling an API on origin B, unless B explicitly allows it. AEGIS's local dev sidesteps this with a dev-server proxy (README §8) instead of a backend change; a real deployment still needs the backend to allow the frontend's origin, or the two to share one origin. |
| **XSS** (Cross-Site Scripting) | An attack where malicious script runs in your page — the reason tokens should never sit in storage a script can read. |
| **PKCE** | An extension to OAuth2 letting a public client (like a browser SPA) prove it's the same app that started a login flow, without needing a secret. |

---

## 7. Where to keep exploring

- Backend: start at `sso-backend/docs/PROJECT_ARCHITECTURE.md` — it's exhaustive and cites real test names for every claim.
- Frontend: start at `README.md` in this repo for the operational side (running, testing, deploying), and re-read `core/auth/auth.service.ts` + `core/auth/auth.interceptor.ts` together — that pair is the most conceptually dense part of this codebase.
- Try breaking something on purpose: comment out `shareReplay(1)` in `auth.service.ts` and re-run `auth.service.spec.ts`'s concurrency test — watching a test you understand go red is one of the fastest ways to *really* understand why a line of code exists.
