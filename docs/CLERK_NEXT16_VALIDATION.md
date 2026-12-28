# Clerk under Next 16: what was checked locally, and what still needs a real Clerk instance

Branch `chore/npm-advisories` moves the web application from Next 15.5 to Next 16.5.3 (see `docs/NPM_ADVISORIES.md`).
Authentication is Clerk (`@clerk/nextjs`), with the Clerk organisation as the tenant. This note separates what was
verified on a developer machine, without any Clerk account or key, from what can only be verified with the owner's
Clerk development instance and/or a deployment. No Clerk account, instance or key was created for this work.

Date of the checks: 2026-12-28. Node 22.24, npm 10.9.

## 1. Versions and compatibility

| item | value | how it was checked |
|---|---|---|
| `@clerk/nextjs` installed | 6.39.5 (range `^6.0.0` in `package.json`) | `node_modules/@clerk/nextjs/package.json` |
| its `peerDependencies.next` | `^13.5.7 \|\| ^14.2.25 \|\| ^15.2.3 \|\| ^16` | same file: Next 16.5.3 is inside the declared range |
| its `peerDependencies.react` | `^18.0.0 \|\| ~19.0.3 \|\| …` | React 18.3.1 is inside the range |
| `npm ls` | no `invalid` or missing peer in the tree | run |
| latest 6.x on the registry | 6.39.12 | `npm view @clerk/nextjs@6 version` |
| latest major | 7.15.3 (`next ^15.2.8 … \|\| ^16.0.10 …`, Node ≥ 20.9) | `npm view`; **not** adopted here: a major Clerk upgrade is a separate change |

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
| `/onboarding` (page) | yes | 307 → `/sign-in` | passes through (no loop) | the page shows `<CreateOrganization>` |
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
  Side effect to know: the "Export .xlsx" link is a plain `<a href>`; with an expired session it now shows the 401 JSON
  instead of the sign-in page (checklist item 9).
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
  session (needs a Clerk instance: checklist items 2 and 9b).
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

## 5. Checklist of real verifications (owner's Clerk development instance and/or a deployment)

Prerequisites, by the owner: a Clerk **development** instance with Organizations enabled; its publishable key passed at
**build** time and its secret key at run time; the app reachable on an origin allowed by the instance (for a dev
instance, `http://localhost:3000` works). Use a local build (`npm run build && npm start`) for items 1 to 9; items 10 and
11 need a deployment. Two test users (A, B) and two organisations (Org1 with A as member, Org2 with B; then A invited
to Org2) are enough. Record for each item: date, commit, pass/fail, and a note.

| # | action | expected result |
|---|---|---|
| 1 | Open `/dashboard` in a private window | redirect to the Clerk handshake (dev instance) then to `/sign-in`; the sign-in widget renders (no infinite redirect, no 500) |
| 2 | Sign up / sign in as A (no organisation yet) | lands on `/onboarding` with `<CreateOrganization>`; `/dashboard` and `/runs/new` redirect to `/onboarding` (no loop); in the browser console, `fetch("/api/runs/x")` gives 403 JSON `{"error":"No active organization selected"}` |
| 3 | Create Org1 | redirect to `/dashboard`; Sidebar shows Org1 in the `OrganizationSwitcher`; `/settings` shows Org1's id or slug and A's user id |
| 4 | Create a run, open it, download the export (`/api/runs/<id>/export`) | 200; `.xlsx` opens in Excel/LibreOffice; evidence panel loads (`/api/runs/<id>/evidence/<row>`) |
| 5 | Session refresh: keep the run page open for more than 2 minutes (Clerk session tokens last 60 s), then export again and navigate | 200 each time, no redirect to `/sign-in`, no handshake loop (watch the browser network tab: `__session` is refreshed) |
| 6 | Organisation switch: invite A to Org2, accept, switch to Org2 in the `OrganizationSwitcher` | dashboard lists only Org2's runs; opening Org1's run URL or `/api/runs/<org1-run>/export` gives 404; switching back shows Org1's runs again |
| 7 | Cross-tenant: as B (Org2 only), request A's run id on `/runs/<id>`, `/api/runs/<id>`, `/api/runs/<id>/export`, `/api/runs/<id>/evidence/<row>` | 404 each time; no data from Org1 in the response |
| 8 | Sign out with the `UserButton` | back to a public page; `/dashboard` then redirects to `/sign-in` and `/api/runs/<id>` answers 401 JSON (no redirect); the browser Back button does not show protected data after a reload |
| 9 | Session expiry on an API call: sign out in another tab, then (a) start a run creation and open the evidence panel from the first tab, (b) as a signed-in user, leave the active organisation (or delete it) in another tab and repeat | (a) 401 JSON, no redirect, the UI shows an error rather than a JSON parse failure; (b) 403 JSON. The "Export .xlsx" link is a plain link: with an expired session it shows the 401 JSON body; record whether that is acceptable or the link should send to `/sign-in` |
| 10 | API keys: `npm run api-key:create -- <Org1 id>` against the deployment database; call `/api/v1/...` and `/api/mcp` with and without the key | with the key: 200 and only Org1's data; without a key or with a wrong one: 401; no Clerk cookie is needed or used |
| 11 | Deployed image (Fly or Docker): build with `--build-arg NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=<dev publishable key>`, run with `CLERK_SECRET_KEY` as a secret; repeat items 1, 3, 4, 8 on the deployed origin | same results; add the deployed origin to the instance's allowed origins / redirect URLs first |
| 12 | Clerk dashboard: no webhook endpoint is configured for this app | nothing to verify: the repository has no Clerk webhook route (searched: no `webhook`/`svix` code). If one is added later, test signature verification and replay |
| 13 | After a future `middleware.ts` → `proxy.ts` rename: re-run `npx vitest run tests/middleware*.test.ts tests/tenant.test.ts tests/api-tenant-status.test.ts`, then items 1, 4, 5, 8; also open `/runs/a.b` signed out | same results as above; `/runs/a.b` redirects to `/sign-in` (the gate runs on dotted page paths) |

What this checklist does not cover: Clerk production-instance specifics (custom domain, satellite domains, production
OAuth credentials), which only matter when the owner moves to a production instance.
