# Clerk under Next 16: what was checked locally, and what still needs a real Clerk instance

Branch `chore/npm-advisories` moves the web application from Next 15.5 to Next 16.5.3 (see `docs/NPM_ADVISORIES.md`).
Authentication is Clerk (`@clerk/nextjs`), with the Clerk organisation as the tenant. This note separates what was
verified on a developer machine, without any Clerk account or key, from what can only be verified with the owner's
Clerk development instance and/or a deployment. No Clerk account, instance or key was created for this work.

Date of the checks: 2026-12-28; Clerk Core 3 migration and re-checks 2026-12-30. Node 22.24, npm 10.9.

## 1. Versions and compatibility

**Clerk Core 3 since 30 Dec 2026.** The owner's first real check (a new development instance) showed on the sign-in page
that the SDK was outdated and asked for the Core 2 → Core 3 migration. Cause: `@clerk/nextjs` 6.x is Clerk Core 2, and
`package.json` held it at `^6.0.0`; Core 3 is `@clerk/nextjs` 7. Migrated following Clerk's guide
(`https://clerk.com/docs/guides/development/upgrading/upgrade-guides/core-3`).

| item | value | how it was checked |
|---|---|---|
| `@clerk/nextjs` installed | **7.15.3** (range `^7.15.3`; it brings `@clerk/react` 6.22.4, `@clerk/shared` 4.55.0, `@clerk/backend` 3.41.0) | `node_modules/*/package.json`, `npm ls` |
| before | 6.39.5 (Core 2), with `@clerk/clerk-react` 5.61.8, `@clerk/shared` 3.47.7, `@clerk/backend` 2.33.5, `@clerk/types` 4.101.25 | same, on `dab9f23` |
| its `peerDependencies.next` | `^15.2.8 … \|\| ^16.0.10 \|\| ^16.1.0-0` | Next 16.5.3 is inside the declared range |
| its `peerDependencies.react` | `^18.0.0 \|\| ~19.0.3 \|\| …` | React 18.3.1 is inside the range |
| Node | Core 3 needs ≥ 20.9.0 | Node 22.24 locally; the image and CI use Node 22 |
| `npm ls` | no `invalid` or missing peer; no `@clerk/clerk-react` or `@clerk/types` left in the tree | run |

Changes required by Core 3 in this application (everything else it uses is unchanged in Core 3: `clerkMiddleware`,
`createRouteMatcher`, `auth()`, `auth.protect()`, `<SignIn fallbackRedirectUrl>`, `<OrganizationList>` and
`<OrganizationSwitcher hidePersonal>`):

| where | Core 2 | Core 3 |
|---|---|---|
| `app/layout.tsx` | `<ClerkProvider>` wrapped `<html>` | `<ClerkProvider>` inside `<body>` |
| `components/Sidebar.tsx` | `<UserButton afterSignOutUrl="/">` | `<UserButton />`; `afterSignOutUrl="/"` on `<ClerkProvider>` |
| `app/sign-up/.../page.tsx` | `<SignUp afterSignUpUrl="/onboarding">` (removed prop) | `<SignUp fallbackRedirectUrl="/onboarding">` |
| `middleware.ts` | demo-mode check inside the Clerk handler | demo-mode check before Clerk runs (same condition: `DEMO_MODE=1`, development, localhost; throws in production) |
| `tests/middleware.test.ts` | "Missing publishableKey" | the missing-key message is now "Clerk keys are missing…" (the gate still throws); the harness installs `globalThis.AsyncLocalStorage` before imports, as Next's runtime does |

Not used here, so not concerned: `<SignedIn>`/`<SignedOut>`/`<Protect>` (now `<Show>`), `appearance.layout`,
`setActive({ beforeEmit })`, `@clerk/types` imports, `clerkMiddleware({ secretKey })` (would need `CLERK_ENCRYPTION_KEY`).

Next 16 prints two deprecation warnings during `npm run build`, both reproduced here:

- `The "middleware" file convention is deprecated. Please use "proxy" instead.` The build output lists the gate as
  `ƒ Proxy (Middleware)`: Next 16 still runs `middleware.ts`.
- `React 18 support is deprecated in Next.js 16 and will be removed in Next.js 17.`

**`middleware.ts` was not renamed on this branch, on purpose.** The rename (`npx @next/codemod middleware-to-proxy .`)
also changes how the gate runs: with the `middleware` name, Next 16 builds it for the Edge runtime (the build puts it
under `.next/server/edge/`); a `proxy.ts` runs on the Node.js runtime. That is a change to the authentication gate
and should be its own reviewed PR, re-running the tests below and the manual checklist of section 4.

## 2. Automated tests added (run locally, offline)

Four vitest files, picked up by `npx vitest run` / `npm test` (so by CI's `npm test` step):

- `tests/middleware.test.ts` runs the **real** `middleware.ts` and the **real** `clerkMiddleware` of the installed
  `@clerk/nextjs`, with invented keys that are syntactically valid (the publishable key only encodes a made-up host
  such as `clerk.app.example.test`). Global `fetch` is replaced by a function that records and fails any call; every
  test asserts that no network call was attempted. The matcher is evaluated with Next's own
  `unstable_doesMiddlewareMatch` (`next/experimental/testing/server`), not with a re-implementation.
- `tests/middleware-auth.test.ts` keeps Clerk's real `createRouteMatcher` and replaces only `clerkMiddleware` with a
  wrapper that hands the handler a fake `auth`, to check which routes call `auth.protect()` and with which options.
  This is the code path a signed-in request takes; a real signed-in session cannot be produced offline (a session token
  must be signed by a Clerk instance, and creating a signing key for a test is not allowed here). It covers the three
  session states: signed out, signed in without an active organisation, member of an organisation.
- `tests/tenant.test.ts` checks `requireOrg()` (`lib/tenant.ts`) with Clerk's `auth()` mocked: it throws a typed
  `TenantError` with status 401 (signed out) or 403 (no active organisation), and `tenantOrResponse()`
  (`lib/tenant-error.ts`) turns that error, and only that error, into a JSON response.
- `tests/api-tenant-status.test.ts` calls the four API route handlers that use `requireOrg()` (`POST /api/runs`,
  `GET /api/runs/[id]`, `/export`, `/evidence/[rowId]`) with `requireOrg()` throwing: 401/403 JSON, and no database,
  graph, vector store, upload or pipeline call is made first. Any other error still propagates (not disguised as 401/403).

Result (after the fixes of section 4): 4 files, 146 tests, all pass. The first version of these files (before the
fixes) had 2 files and 63 tests; a deliberate mutation then (removing `/settings(.*)` from the protected list) made 2 of
them fail. Each fix of section 4 was also reverted on its own, the tests run, and the fix restored:

| fix reverted | tests that fail |
|---|---|
| F1: API routes call `auth.protect({ unauthenticatedUrl })` again | 16 (both middleware files) |
| F2: the old matcher (`.*\..*`) | 6 (matcher tests in `tests/middleware.test.ts`) |
| F3 in the gate: no 403 on API routes, no redirect to `/onboarding` | 12 (`tests/middleware-auth.test.ts`) |
| F3 in `requireOrg()`: a plain `Error` again | 2 (`tests/tenant.test.ts`) |
| F3 in the route handlers: `await requireOrg()` without `tenantOrResponse` | 8 (`tests/api-tenant-status.test.ts`) |

### Route matrix, as asserted by the tests

| route | gate runs? | signed out | signed in, no active organisation | notes |
|---|---|---|---|---|
| `/dashboard`, `/runs/<id>`, `/runs/new`, `/settings` (page), including dotted paths such as `/runs/a.b` | yes | 307 → `/sign-in` (production-format key) | 307 → `/onboarding` (mocked `auth`) | with a development-format key and no dev-browser cookie: 307 to the Clerk handshake on the instance's frontend API first, as Clerk does for dev instances |
| `/onboarding` (page) | yes | 307 → `/sign-in` | passes through (no loop) | the page shows `<OrganizationList hidePersonal>`: select an organisation the user is a member of, or create one |
| `/`, `/sign-in/*`, `/sign-up/*`, `/robots.txt` | yes | passes through (no redirect) | passes through | |
| `/api/runs`, `/api/runs/<id>`, `/api/runs/<id>/export`, `/api/runs/<id>/evidence/<row>` (any method, dotted ids too) | yes | **401** `{"error":"Unauthenticated"}`, no redirect, also with `Accept: text/html` | **403** `{"error":"No active organization selected"}` (mocked `auth`) | fixes F1 and F3; a member passes through to the route |
| forged `Authorization: Bearer …` on `/api/runs/*` | yes | 401 JSON, decided locally (no network call) | | |
| forged `__session` cookie on a page | yes | 307 to the Clerk handshake, the page is not served | | |
| `/api/mcp`, `/api/v1/*`, `/api/healthz` (dotted sub-paths too) | **no** | handled by the route (API key / public health check) | | by design: these work without any Clerk configuration (`docs/SELF_HOSTING.md`) |
| `/api/mcpx`, `/api/v1x`, `/api/healthzz`, `/trpc/*`, other `/api/*` | yes | public unless listed as protected | | the exclusion is exact (`mcp`, `v1`, `healthz` followed by `/` or end) |
| `/_next/*`, static asset files (`.ico`, `.png`, `.css`, `.js`, `.woff2`, `.webmanifest`, `.xlsx`, …) | no | static | | only these extensions are skipped (fixes F2) |

On pages, `auth.protect()` is called with `{ unauthenticatedUrl: "<origin>/sign-in" }` and no role or permission
condition; the gate then sends a session without an active organisation to `/onboarding`. On `/api/runs*` the gate
reads `auth()` and answers 401/403 itself. Behind the gate the organisation is still checked: `requireOrg()`
(`lib/tenant.ts`, every `/api/runs*` route and the run/dashboard pages) and `AppShell` (redirect to `/onboarding`).

### Missing or malformed keys (fail closed)

| configuration | result in the gate (tested) | result in the built server |
|---|---|---|
| no Clerk variable | throws `Missing publishableKey` → Next answers 500 | pages 500 (`docs/SELF_HOSTING.md`); API-key routes still work because the gate does not run on them |
| publishable key only | throws `Missing secretKey` → 500 | |
| placeholders such as `pk_test_placeholder` | throws `Publishable key not valid` → 500 | |
| `DEMO_MODE=1`, `NODE_ENV` not production, Host `localhost` | gate skipped (local demo) | |
| `DEMO_MODE=1`, other Host | gate applies | |
| `DEMO_MODE=1` with `NODE_ENV=production` | throws (refuses to disable authentication) | |

Not tested, read only: in `next dev` (`NODE_ENV=development`) with no keys, `@clerk/nextjs` 6 can switch to its
"keyless" mode, which contacts Clerk to create a temporary instance (`canUseKeyless` in
`@clerk/nextjs/dist/cjs/utils/feature-flags.js`; disabled by `CLERK_KEYLESS_DISABLED`). Do not start `npm run dev`
without keys on a machine where that call is unwanted. `npm run dev:demo` does not need Clerk at all.

## 3. Build-time vs run-time configuration (checked on a local build)

- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` is **inlined at build time**, in the browser bundle and in the server and Edge
  (middleware) bundles. Checked: after `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=<invented production-format key> npm run build`,
  the value is present in `.next/static/chunks/…`, `.next/server/chunks/…` and `.next/server/edge/chunks/…`. Then the
  standalone server was started with a *different* (development-format) publishable key in its environment: the
  gate still behaved as for the build-time key (307 to `/sign-in`, no handshake to the other host). The run-time value
  is ignored.
- Consequence, already handled: the `Dockerfile` takes it as `ARG NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` in the `build`
  stage, and `ops/fly/deploy.sh` passes it with `--build-arg` (`ops/fly/app.fly.toml` has an empty `[build.args]`
  placeholder). An image built without it serves Clerk pages with 500 (observed in the earlier Docker check in
  `docs/NPM_ADVISORIES.md`). Rotating or changing the publishable key requires a **rebuild**, not a restart.
- `CLERK_SECRET_KEY` is read at run time (a Fly secret), never at build time: `app/layout.tsx` sets
  `dynamic = "force-dynamic"`, so the build does not need any Clerk key (the build above had only the publishable one;
  the earlier branch builds had none).

Standalone smoke test of that build, **before the fixes of section 4** (port bound to 127.0.0.1, invented production-format keys, no database, the
Clerk frontend host does not resolve):

| request | status |
|---|---|
| `GET /dashboard`, `/runs/abc`, `/settings`, `/onboarding` | 307 → `/sign-in` |
| `GET /api/runs/abc`, `/api/runs/abc/export`, `POST /api/runs` | 307 → `/sign-in` |
| `GET /runs/a.b` (path with a dot, gate does not run) | 500: `auth()` refuses to run without `clerkMiddleware` (fails closed, nothing served) |
| `GET /api/mcp` | 405 (no Clerk involved) |
| `GET /api/healthz` | 503 (no database) |
| `GET /`, `GET /sign-in` (unchanged by the fixes) | no answer within 15 s: `<ClerkProvider>` / `<SignIn>` wait for the Clerk frontend API, which does not exist here. Same as with the Next 15 build (`docs/NPM_ADVISORIES.md`). Needs a real instance (section 4). |

## 4. Findings and their fixes (fixed on this branch, tested offline)

The four findings of the first check were fixed on this branch. What changed, and how it is tested:

- **F1. Protected API routes answered a redirect to `/sign-in`, not 401.** `middleware.ts` passed `unauthenticatedUrl`
  to `auth.protect()` for every protected route, so a `fetch` to `/api/runs*` whose session had expired received the
  sign-in HTML. **Fix:** `/api/runs(.*)` is no longer handled by `auth.protect()`; the gate reads `auth()` and answers
  `401` with `{"error":"Unauthenticated"}` (JSON, no `Location`). Pages keep the redirect to `/sign-in`. **Tested:** the
  real `clerkMiddleware` returns 401 JSON for GET/POST/DELETE on every `/api/runs*` route, for a forged bearer token, for
  a development-format key (no handshake) and for a request sent with `Accept: text/html`; pages still get 307.
  The UI turns these JSON answers into a readable notice with a sign-in or onboarding link; the "Export .xlsx" link,
  which showed the 401 JSON body, is now a button that fetches the file (section 5.1, checklist items 6 to 9).
- **F2. Page paths containing a dot skipped the gate.** The matcher excluded every path containing a dot. **Fix:** the
  first matcher entry now skips only static asset extensions, in the style Clerk recommends
  (`[^?]*\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)`), still a static
  literal; the exclusions of `_next`, `api/mcp`, `api/v1`, `api/healthz` and the second entry for the other API routes
  are unchanged. **Tested** with Next's `unstable_doesMiddlewareMatch`: `/runs/a.b`, `/runs/v1.2.3`, `/dashboard/x.y`,
  `/settings/a.json`, `/robots.txt` and dotted `/api/runs/*` paths are matched; `/favicon.ico`, images, fonts, CSS/JS,
  `/site.webmanifest`, `.csv`/`.xlsx`/`.docx`/`.zip`/`.html` files and `/_next/*` are not; `/api/mcp`, `/api/v1/*` and
  `/api/healthz` stay excluded, dotted sub-paths included. Remaining by design: a page path that ends in one of the
  listed asset extensions (for example `/runs/a.css`) still skips the gate; such a request fails closed (Clerk's
  `auth()` refuses to run without `clerkMiddleware`, and the pages call `requireOrg()` or go through `AppShell`), and run
  ids contain no dot.
- **F3. Signed in without an active organisation on `/api/runs*` gave a 500.** **Fix, in two layers:** (a) the gate
  answers `403` with `{"error":"No active organization selected"}` on `/api/runs*`, and sends a page request to
  `/onboarding` (except `/onboarding` itself, so there is no loop); (b) behind the gate, `requireOrg()` now throws a
  typed `TenantError` carrying the status (401 or 403, `lib/tenant-error.ts`), and the four API route handlers that call
  it (found with `grep -rn requireOrg`) use `tenantOrResponse(requireOrg)`, which returns that status as JSON instead of
  a 500 and rethrows any other error. The two pages that call `requireOrg()` are behind the gate and `AppShell`, which
  redirect first. **Tested:** with a mocked `auth`, every `/api/runs*` route gives 403 JSON and every protected page
  307 → `/onboarding`; `requireOrg()` throws `TenantError` 401/403; each route handler returns 401/403 JSON without
  touching the database, the graph, the vector store, uploads or the pipeline. Not tested end to end with a real Clerk
  session (needs a Clerk instance: checklist items 2 and 9).
- **F4.** Comments said "Next.js 15" (`Dockerfile` line 1, `README.md`). **Fix:** now "Next.js 16".

Standalone smoke test **after** the fixes (same method as section 3: `npm run build` with an invented production-format
publishable key, `.next/standalone/server.js` bound to 127.0.0.1, invented secret key, no database, the Clerk host does
not resolve):

| request | status |
|---|---|
| `GET /dashboard`, `/runs/abc`, `/onboarding` | 307 → `/sign-in` |
| `GET /runs/a.b`, `/runs/v1.2.3` (dotted page paths) | 307 → `/sign-in` (the gate now runs; was 500) |
| `GET /api/runs/abc`, `/api/runs/abc/export`, `/api/runs/a.b/export`, `POST /api/runs` | 401 `application/json` `{"error":"Unauthenticated"}` (was 307) |
| `GET /api/runs/abc/export` with `Accept: text/html`, `Sec-Fetch-Dest: document` | 401, no redirect |
| `GET /api/mcp` | 405 (no Clerk involved) |
| `GET /api/healthz` | 503 (no database) |
| `GET /favicon.ico` | 404 from Next (no such file; the gate does not run on it) |

Demo mode is unchanged: with `DEMO_MODE=1`, outside production and on `localhost`, the gate is skipped for pages and
API routes alike, and `requireOrg()` returns the fixed demo tenant (tested in both middleware files and in
`tests/tenant.test.ts`).

## 5. Checklist of real verifications (owner's Clerk development instance)

Everything in this section needs a signed-in Clerk session, which cannot be produced offline (a session token is signed
by a Clerk instance). It is written to be run by the owner, on the owner's own Clerk **development** instance, on a
local machine. No Clerk account, instance or key was created for this work, and none is needed by anything in 5.1.

### 5.1 Already verified locally, without Clerk (no action needed)

| what | how | result |
|---|---|---|
| API routes keep JSON 401/403 when the session has expired or no organisation is active | `tests/middleware.test.ts`, `tests/middleware-auth.test.ts`, `tests/tenant.test.ts`, `tests/api-tenant-status.test.ts` (section 2) | pass |
| The UI turns a 401 into "Your session has expired. Sign in again to continue." with a "Sign in again" link to `/sign-in?redirect_url=<current path and query>`, and the no-organisation 403 into "No organisation is selected." with a "Choose an organisation" link to `/onboarding`; any other 403 keeps its own message; `redirect_url` is only ever a same-origin path (`//host`, backslashes, control characters and absolute URLs are refused) | `lib/session-problem.ts`, `components/SessionNotice.tsx`; `tests/session-problem.test.ts` (vitest) | pass |
| "Export .xlsx" is a button that fetches the file: download under the server's file name, busy state, notice on 401/403, short message on another error | `app/(app)/runs/[id]/ExportButton.tsx`, `lib/export-download.ts`; `tests/export-download.test.ts` (vitest, mocked fetch) and `tests/browser/evidence-navigator.spec.ts` (Playwright, real component in the harness) | pass |
| Evidence navigator: the notice instead of "Try again" on 401 and on the no-organisation 403; the "Sign in again" link followed from the keyboard lands on `/sign-in` with the right `redirect_url` (a stand-in page in the harness, not Clerk) | `tests/browser/evidence-navigator.spec.ts` | pass |
| New run (`POST /api/runs`): the notice on 401/403; a non-JSON body or a network failure no longer throws | `app/(app)/runs/new/NewRunClient.tsx` (shares the tested helper); **no browser test** (the page needs the Next router) | read and type-checked only |
| The seed of 5.3 inserts cleanly into a database migrated with `prisma migrate deploy`, twice (idempotent); the run page component renders its rows; the export workbook is written; the evidence of each row answers 200 for its organisation and 404 for the other | throw-away Postgres 16 container, `docs/clerk-check-seed.sql`, invented organisation ids | pass |
| The sign-in page honours `redirect_url` | `<SignIn fallbackRedirectUrl="/dashboard" />` (the Core 3 name; `afterSignInUrl` is removed in Core 3) (Clerk: a `redirect_url` query parameter wins over a fallback, not over a force redirect) | read only: **item 6 below verifies it** |
| `/onboarding` lets a user without an active organisation **select one they are a member of or create one**: `<OrganizationList hidePersonal>`, both destinations set to the page the user came from when it is a safe same-origin path (else `/dashboard`; never `/onboarding`, `/sign-in`, `/sign-up`) | `lib/onboarding.ts`, `app/onboarding/page.tsx`; `tests/onboarding.test.ts` (page rendered with Clerk mocked: the list gets no organisation ids, only `hidePersonal` and the two validated URLs; 12 refused `redirect_url` forms; signed out → `/sign-in`; active organisation → no list) | pass; mutation-checked (old create-only page, personal account shown, `redirect_url` not validated) |
| The no-organisation notice links to `/onboarding?redirect_url=<current path>` (safe paths only) | `lib/session-problem.ts`; `tests/session-problem.test.ts`, `tests/export-download.test.ts`, `tests/browser/evidence-navigator.spec.ts` | pass |
| The tenant of every request is the `orgId` of the verified session, never a header, cookie, query or body value | `lib/tenant.ts`; `tests/tenant.test.ts` (forged `x-org-id` / `__clerk_active_org` / cookie hints ignored; source check) | pass; mutation-checked (tenant read from a header) |
| Which organisations the list offers, and that Clerk refuses to activate one the user does not belong to | Clerk itself (session token claims, Frontend API) | **needs the owner's instance: items 2, 3, 9 and 9b** |
| Core 3 (`@clerk/nextjs` 7.15.3) on Next 16.5.3: route matrix with the real `clerkMiddleware`, missing or malformed keys fail closed, demo mode, build, Docker image | `tests/middleware.test.ts` and the other suites (vitest 513); `npm run build`; `docker build` with an invented production-format key, then the running image signed out: pages (including `/onboarding`, `/runs/a.b`) 307 → `/sign-in`, `GET /api/runs`, `GET /api/runs/<id>/export`, `POST /api/runs` 401 JSON, `/sign-in` 200 | pass (30 Dec) |
| The sign-in page no longer reports an outdated SDK; sign-in, sessions and organisations with Core 3 | the owner's instance | **needs the owner's instance: items 1 to 14 and 9b, rebuilt on the Core 3 commit** |

### 5.2 One-time setup in the Clerk dashboard (owner)

Labels are those of the Clerk dashboard at the time of writing; they may differ slightly.

1. Sign in at `https://dashboard.clerk.com`, **Create application**, name it for example `spec-conformance-dev`, sign-in
   option **Email** (with password or email code). A new application starts on its **Development** instance: check
   that the instance selector at the top shows *Development*.
2. **Configure → Organization management → Settings** (or **Organizations**): turn on **Enable organizations**. Keep
   "Allow users to create organizations" on (the app's `/onboarding` page uses `<OrganizationList>`, which lists the
   user's own organisations and offers to create one).
3. **Users → Create user** twice: user A and user B (email + password). In a development instance an address of the
   form `name+clerk_test@example.com` accepts the verification code `424242`, so no real mailbox is needed.
4. **Organizations → Create organization**: `Org2`, with B as its admin, and `Org3`, with B as its admin. A is a member
   of neither (A joins Org2 in item 9; A never joins Org3, which serves the "organisation not authorised" item 9b).
   Org1 is created by A through the app in item 3.
5. **Configure → API keys** (or **API Keys**): copy the **Publishable key** (`pk_test_…`) and the **Secret key**
   (`sk_test_…`) into a file `.env.local` at the root of the checkout (template below). Never commit it: check with
   `git check-ignore -v .env.local` (expected: `.gitignore:16:.env.*` followed by `.env.local`) and `git status --short` (it must not
   appear). The Docker build context excludes it too (`.dockerignore`).
6. Nothing else: for a development instance `http://localhost:3000` is accepted without adding an origin, and the app
   needs no webhook (item 13).

`.env.local` for this checklist (only Postgres is needed: the seeded rows have no citation, so neither Neo4j, Qdrant,
the sidecar nor a model is called). Leave `OPENROUTER_API_KEY` **unset**, so that no paid call can happen even if a run
is started by mistake:

```
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...   # from step 5
CLERK_SECRET_KEY=sk_test_...                    # from step 5
DATABASE_URL=postgresql://postgres:clerkcheck@127.0.0.1:5432/conformance
```

### 5.3 Local start against the instance (owner, on the commit under test)

`scripts/clerk-check.sh` prepares everything except the keys: a throw-away Postgres on `127.0.0.1:55432` (random password,
container `sca-clerk-pg`), `.env.local` with `DATABASE_URL` and two empty key lines (mode 600, ignored by git), the
migrations, the build, the start (with `OPENROUTER_API_KEY` forced empty: no paid call is possible) and the synthetic rows.
It never prints, copies or sends the keys.

```
bash scripts/clerk-check.sh up        # database, .env.local, migrations
#   now open .env.local in your editor and paste the two keys of 5.2 step 5 after the '=' signs
bash scripts/clerk-check.sh keys      # says "present" for both (it checks the pk_test_/sk_test_ prefixes, never shows them)
bash scripts/clerk-check.sh build     # the publishable key is inlined now (section 3): rebuild after changing it
bash scripts/clerk-check.sh start     # http://localhost:3000 ; the warning '"next start" does not work with "output: standalone"' is expected here
```

After item 3 (Org1 exists), in a second terminal, with the two organisation ids (`org_…`, in **Organizations** in the
dashboard, or on the app's `/settings` page), insert the synthetic runs (no model call; not conformance results):

```
bash scripts/clerk-check.sh seed <Org1 id> <Org2 id>     # idempotent; prints the seeded runs and their organisations
bash scripts/clerk-check.sh status
```

It creates `clerk-check-run-org1` (rows `clerk-check-row-org1` and `clerk-check-row-org1-b`; the second one's text starts
with `=1+1` and has two lines) and `clerk-check-run-org2` (row `clerk-check-row-org2`). At the end:
`bash scripts/clerk-check.sh down`, then `rm .env.local`.

Browser: a private window, with the developer tools open on the **Console** and **Network** tabs. "Console:" below means
typing the line in the console of the app's tab.

### 5.4 Items (owner fills the last column: date, commit, pass/fail, note)

| # | steps | expected result | observed |
|---|---|---|---|
| 1 | Signed out, open `http://localhost:3000/dashboard` | redirect through the Clerk handshake (development instance) to `/sign-in`; the sign-in widget renders; no infinite redirect, no 500 | |
| 2 | Sign in as A (no organisation yet). Then open `/dashboard` and `/runs/new`. Console: `await fetch("/api/runs/x").then(async r => [r.status, await r.text()])` | lands on `/onboarding` with "Choose or create your organization": Clerk's organisation list with **Create organization** and no organisation listed (A belongs to none; no personal account entry); `/dashboard` and `/runs/new` redirect to `/onboarding` (no loop); the fetch gives `[403, '{"error":"No active organization selected"}']` | |
| 3 | On `/onboarding`, click **Create organization**, create `Org1`. Then open `/settings`. Then run the seed command of 5.3 | redirect to `/dashboard`; the sidebar's organisation switcher shows Org1; `/settings` shows Org1's id and A's user id; the seed prints three `INSERT` lines and no error | |
| 4 | Open `/runs/clerk-check-run-org1`. Click each row: the evidence navigator answers. Click **Export .xlsx** (also once with the keyboard: Tab to it, Enter). Open the file in **Microsoft Excel** (and LibreOffice if available) | the matrix shows the two synthetic rows; the navigator shows "no evidence to show" for each (no error); the button shows "Exporting…" briefly, then a file `Clerk_check_Org1_conformance.xlsx` is downloaded; Excel opens it **without a repair prompt**; sheets `Conformance matrix` and `Run`; bold header row; column widths applied; the `=1+1 …` cell shows that text, not `2`; the two-line cell shows two lines | |
| 5 | Session refresh: keep `/runs/clerk-check-run-org1` open for more than 2 minutes (session tokens last 60 s), then click **Export .xlsx** again and click a row | the export downloads and the row loads; no redirect to `/sign-in`; in the Network tab, no handshake loop | |
| 6 | **Expired session, export (new UI).** On `/runs/clerk-check-run-org1`, console: `document.cookie.split("; ").map(c => c.split("=")[0]).filter(n => /^__session(_|$)/.test(n)).forEach(n => document.cookie = n + "=; Max-Age=0; path=/")` (Clerk Core 3 also sets a suffixed `__session_<suffix>` cookie, which the server reads: deleting `__session` alone no longer ends the session), then **immediately** click **Export .xlsx** (Clerk recreates the cookie within about a minute; if the export downloads, repeat faster). Console, right after the same cookie deletion: `await fetch(location.pathname.replace("/runs/", "/api/runs/") + "/export").then(async r => [r.status, await r.text()])`. Then click the **Sign in again** link | under the button: "Your session has expired. Sign in again to continue." and a link **Sign in again** whose address is `/sign-in?redirect_url=%2Fruns%2Fclerk-check-run-org1`; no download, no JSON shown as a page; the fetch gives `[401, '{"error":"Unauthenticated"}']`; the link opens `/sign-in`, and after signing in (or at once, A being still signed in for Clerk) the browser is back on `/runs/clerk-check-run-org1`, **not** on `/dashboard` | |
| 7 | **Expired session, evidence and new run (new UI).** (a) On the run page, delete the cookie as in 6, then immediately click the other row. (b) Open `/runs/new`, choose any two small `.txt` files, delete the cookie as in 6, then immediately click **Run conformance check** | (a) the evidence navigator shows the same notice with **Sign in again** (no "Try again"), link `redirect_url=%2Fruns%2Fclerk-check-run-org1`; (b) under the form, the same notice, link `redirect_url=%2Fruns%2Fnew`; no run is created (`/dashboard` lists no new run) and the Network tab shows `POST /api/runs` → 401. If Clerk recreated the cookie first, the run starts and then fails, since no model key is configured (no paid call is possible): repeat faster | |
| 8 | **Real sign-out in another tab.** Keep `/runs/clerk-check-run-org1` open in tab 1; in tab 2, sign out with the user button. Back in tab 1, click **Export .xlsx** | either tab 1 moves to `/sign-in` by itself (Clerk notices the sign-out), or the button shows the expired-session notice; record which. Never a JSON page, never a download. Sign in again: back on the run page (if the notice was used) | |
| 9 | **No active organisation, then select an existing one (new UI).** First add A to Org2 (dashboard: **Organizations → Org2 → Members → Add**). On `/runs/clerk-check-run-org1`, console: `await window.Clerk.setActive({ organization: null })`, then click **Export .xlsx**. Console: `await fetch("/api/runs/clerk-check-run-org1").then(async r => [r.status, await r.text()])`. Click **Choose an organisation**. In the list, select **Org1** | either the page moves to `/onboarding` by itself, or the button shows "No organisation is selected." with a link **Choose an organisation** to `/onboarding?redirect_url=%2Fruns%2Fclerk-check-run-org1` (record which). The fetch gives `[403, '{"error":"No active organization selected"}']`. The list shows **Org1 and Org2 only** (A's memberships), plus **Create organization**, and **not Org3**. After selecting Org1 the browser is back on `/runs/clerk-check-run-org1` with its rows | |
| 9b | **Organisation not authorised.** Still as A. (a) Copy Org3's id from the dashboard. Console: `await window.Clerk.setActive({ organization: "<Org3 id>" }).then(() => "activated", e => "refused: " + (e.errors?.[0]?.code ?? e.message))`, then `await fetch("/api/runs/clerk-check-run-org1").then(r => r.status)` and `window.Clerk.organization?.id`. (b) Open `http://localhost:3000/onboarding?redirect_url=//evil.example/x` after `await window.Clerk.setActive({ organization: null })`, select Org1 | (a) **refused** (Clerk does not activate an organisation A is not a member of); `window.Clerk.organization?.id` is unchanged (not Org3); the fetch gives the status of A's current organisation (200 for Org1, never Org3 data). (b) after selecting, the browser stays on `http://localhost:3000` (`/dashboard`), never `evil.example` | |
| 10 | **Organisation switch.** (A is a member of Org2 since item 9.) In the app, switch to Org2 with the sidebar switcher. Open `/runs/clerk-check-run-org1`. Console: `await fetch("/api/runs/clerk-check-run-org1/export").then(r => r.status)` and `await fetch("/api/runs/clerk-check-run-org1/evidence/clerk-check-row-org1").then(r => r.status)`. Switch back to Org1 | `/dashboard` lists only `Clerk check Org2`; the Org1 run page redirects to `/dashboard`; both fetches give `404`; after switching back, `Clerk check Org1` is listed again | |
| 11 | **Cross-tenant.** Sign out, sign in as B (Org2 only). Open `/runs/clerk-check-run-org1`; console: the same two fetches as in 10, plus `await fetch("/api/runs/clerk-check-run-org1").then(r => r.status)` | the page redirects to `/dashboard`, which lists only `Clerk check Org2`; each fetch gives `404`; nothing from Org1 appears | |
| 12 | **Sign out.** Sign out with the user button; open `/dashboard`; console: `await fetch("/api/runs/clerk-check-run-org1").then(async r => [r.status, r.headers.get("location"), await r.text()])`; press Back, then reload | back on a public page; `/dashboard` redirects to `/sign-in`; the fetch gives `[401, null, '{"error":"Unauthenticated"}']` (no redirect); after the reload no protected data is shown | |
| 13 | Clerk dashboard: **Webhooks** | nothing to configure: the repository has no Clerk webhook route (no `webhook`/`svix` code). If one is added later, test signature verification and replay | |
| 14 | **Docker image** (same instance; `npm start` may keep running on 3000). `bash scripts/clerk-check.sh docker` builds the image and runs it on `http://localhost:3100` (published on 127.0.0.1 only; the database is reached through the host gateway, because `--network host` does not reach the host under Docker Desktop or WSL without an extra setting: checked 30 Dec). Then `BASE_URL=http://localhost:3100 bash scripts/clerk-check.sh e2e`. Formerly: `docker run --rm --name sca-clerk-web --network host -e HOSTNAME=127.0.0.1 -e PORT=3000 -e CLERK_SECRET_KEY -e DATABASE_URL sca-web:clerk-check` (in the shell where `.env.local` was loaded, 5.3). Repeat items 1, 4, 6 and 12 | same results as on the local build. `--network host` lets the container reach the database on 127.0.0.1 (Linux engine; Docker Desktop needs host networking turned on in its settings); `HOSTNAME=127.0.0.1` keeps the server off other interfaces. At the end: `docker rmi sca-web:clerk-check` | |

### 5.5 Automated run against the real instance (30 Dec 2026)

`tests/clerk-live/` (Playwright, `playwright.clerk-live.config.mjs`) drives the owner's development instance with the users and
organisations of 5.2, found by name. Run: `bash scripts/clerk-check.sh e2e` (add `BASE_URL=http://localhost:3100` for the
Docker image). It is never run in CI: it needs the instance's keys, read from `.env.local` and never printed. Signing in
uses Clerk's testing helpers (`@clerk/testing`, development dependency): a sign-in token created with the secret key, so no
password is typed or stored, and Clerk's bot protection is passed with a testing token. Item 3 creates an organisation
named `E2E temp <time>` and deletes it at the end (the helper refuses to delete any other). Evidence:
`test-results/clerk-live/evidence.json` (statuses and paths only).

Results on the Docker image of this branch (item 14), 13 of 13 passed, then the same on `next start`:

| item | observed |
|---|---|
| 1 | signed out: `/dashboard` → `/sign-in`, widget rendered; `GET /api/runs/...` 401 `{"error":"Unauthenticated"}` |
| 2 (adapted: A is now a member of Org1 and Org2) | no active organisation: `/dashboard`, `/runs/new` → `/onboarding`; list Org1, Org2, **Create organization**; no Org3, no personal account; API 403 `No active organization selected` |
| 3 (adapted: B, temporary organisation) | from `/runs/new` → `/onboarding?redirect_url=%2Fruns%2Fnew` → create → back on `/runs/new` with the new organisation active; it sees no run; Org1's run 404 |
| 4 | two rows; navigator answers for each, no error; `Clerk_check_Org1_conformance.xlsx` by click and by keyboard; parsed with openpyxl: sheets `Conformance matrix` and `Run`, bold header, widths, **no formula**, the `=1+1` cell is a string, the two-line cell kept. **Correction (30 Dec, after the merge):** the earlier wording said LibreOffice had opened the file before it had: headless LibreOffice Calc crashed at start-up in an Alpine container (twice, before reading the file). It was then opened by **LibreOffice Calc 7.4.7 (Debian image, headless)**, which read both sheets (3 rows each) and kept the `=1+1` cell as text, not `2`. Microsoft Excel (and its repair prompt) is not available here |
| 5 | after 130 s: export and row still work, no redirect |
| 6 | Core 3 cookies deleted: notice and **Sign in again** → `/sign-in?redirect_url=%2Fruns%2Fclerk-check-run-org1`; API 401 JSON; the link brings the browser back to the run |
| 7 | same notice in the navigator (no "Try again") and under the new-run form (`redirect_url=%2Fruns%2Fnew`); `POST /api/runs` → 401, no run created |
| 8 | sign-out in tab 2: **tab 1 moved to `/sign-in` by itself** |
| 9 | `setActive({ organization: null })`: **the page moved to `/onboarding` by itself**; API 403; list without Org3; selecting Org1 returns to the run |
| 9b | activating Org3 **refused** by Clerk, active organisation unchanged, API 200 for Org1's run; `redirect_url=//evil.example/x` → `/dashboard` on the same host |
| 10 | A on Org2: only `Clerk check Org2`; Org1's run page → `/dashboard`; export, evidence, run: 404 ×3 |
| 11 | B on Org2 and on Org3: Org1's run page → `/dashboard`; four Org1 endpoints 404 each |
| 12 | after sign-out: `/dashboard` → `/sign-in`; API `[401, null, Unauthenticated]`; Back then reload: a public page, no data |
| 13 | no webhook route in the repository (no `webhook` or `svix` code in `app/` or `lib/`): nothing to configure |

**Two defects found by this run and fixed on this branch** (each with a test that fails without the fix):

- the middleware sent a signed-in user without an active organisation to plain `/onboarding`, so after choosing an
  organisation they landed on `/dashboard` instead of the page they had open (item 9). It now passes the page as
  `redirect_url` (`tests/middleware-auth.test.ts`);
- after **Create organization** on `/onboarding?redirect_url=...`, the page refreshed into the "You're set up" view and
  stayed there: activating the new organisation re-rendered the page before Clerk navigated (item 3). With an active
  organisation and a `redirect_url`, the page now redirects to the validated target (`tests/onboarding.test.ts`).

Not automated, and why: the e-mail verification of a new sign-up (needs a mailbox: the owner did it by hand on 29–30
Dec); Microsoft Excel's repair prompt (no Excel here).

Optional, outside this checklist: API keys (`npm run api-key:create -- <Org1 id>`, then `/api/v1/...` and `/api/mcp`
with and without the key: 200 with only Org1's data, 401 without) do not involve Clerk and are covered by
`tests/api` and `tests/mcp`; a deployment (Fly) needs the deployed origin added to the instance first and is not part of
this branch. After a future `middleware.ts` → `proxy.ts` rename: re-run
`npx vitest run tests/middleware*.test.ts tests/tenant.test.ts tests/api-tenant-status.test.ts`, then items 1, 4, 5, 6
and 12, and open `/runs/a.b` signed out (expected: redirect to `/sign-in`).

What this checklist does not cover: Clerk production-instance specifics (custom domain, satellite domains, production
OAuth credentials), which only matter when the owner moves to a production instance.
