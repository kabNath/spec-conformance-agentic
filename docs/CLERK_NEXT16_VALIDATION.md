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

Two vitest files, picked up by `npx vitest run` / `npm test` (so by CI's `npm test` step):

- `tests/middleware.test.ts` runs the **real** `middleware.ts` and the **real** `clerkMiddleware` of the installed
  `@clerk/nextjs`, with invented keys that are syntactically valid (the publishable key only encodes a made-up host
  such as `clerk.app.example.test`). Global `fetch` is replaced by a function that records and fails any call; every
  test asserts that no network call was attempted. The matcher is evaluated with Next's own
  `unstable_doesMiddlewareMatch` (`next/experimental/testing/server`), not with a re-implementation.
- `tests/middleware-auth.test.ts` keeps Clerk's real `createRouteMatcher` and replaces only `clerkMiddleware` with a
  wrapper that hands the handler a fake `auth`, to check which routes call `auth.protect()` and with which options.
  This is the code path a signed-in request takes; a real signed-in session cannot be produced offline (a session token
  must be signed by a Clerk instance, and creating a signing key for a test is not allowed here).

Result: 2 files, 63 tests, all pass. A deliberate mutation (removing `/settings(.*)` from the protected list) makes 2
of them fail, so the matrix is not vacuous.

### Route matrix (signed out), as asserted by the tests

| route | gate runs? | signed-out result | notes |
|---|---|---|---|
| `/dashboard`, `/runs/<id>`, `/runs/new`, `/settings`, `/onboarding` (page) | yes | 307 → `/sign-in` (production-format key) | with a development-format key and no dev-browser cookie: 307 to the Clerk handshake on the instance's frontend API first, as Clerk does for dev instances |
| `/`, `/sign-in/*`, `/sign-up/*` | yes | passes through (no redirect) | |
| `/api/runs`, `/api/runs/<id>`, `/api/runs/<id>/export`, `/api/runs/<id>/evidence/<row>` (any method) | yes | **307 → `/sign-in`, not 401** | see finding F1 |
| forged `Authorization: Bearer …` on `/api/runs/*` | yes | 307 → `/sign-in` (`token-invalid`), decided locally | |
| forged `__session` cookie on a page | yes | 307 to the Clerk handshake, the page is not served | |
| `/api/mcp`, `/api/v1/*`, `/api/healthz` | **no** | handled by the route (API key / public health check) | by design: these work without any Clerk configuration (`docs/SELF_HOSTING.md`) |
| `/api/mcpx`, `/api/v1x`, `/api/healthzz`, `/trpc/*`, other `/api/*` | yes | public unless listed as protected | the exclusion is exact (`mcp`, `v1`, `healthz` followed by `/` or end) |
| `/_next/*`, any path containing a dot (`/favicon.ico`) | no | static | see finding F2 for page paths with a dot |

`auth.protect()` is called with `{ unauthenticatedUrl: "<origin>/sign-in" }` and no role, permission or organisation
condition: the middleware only requires a session. The active-organisation requirement is enforced later, by
`requireOrg()` (`lib/tenant.ts`, every `/api/runs*` route and the run/dashboard pages) and by `AppShell`
(redirect to `/onboarding` when there is no active organisation).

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

Standalone smoke test of that build (port bound to 127.0.0.1, invented production-format keys, no database, the
Clerk frontend host does not resolve):

| request | status |
|---|---|
| `GET /dashboard`, `/runs/abc`, `/settings`, `/onboarding` | 307 → `/sign-in` |
| `GET /api/runs/abc`, `/api/runs/abc/export`, `POST /api/runs` | 307 → `/sign-in` |
| `GET /runs/a.b` (path with a dot, gate does not run) | 500: `auth()` refuses to run without `clerkMiddleware` (fails closed, nothing served) |
| `GET /api/mcp` | 405 (no Clerk involved) |
| `GET /api/healthz` | 503 (no database) |
| `GET /`, `GET /sign-in` | no answer within 15 s: `<ClerkProvider>` / `<SignIn>` wait for the Clerk frontend API, which does not exist here. Same as with the Next 15 build (`docs/NPM_ADVISORIES.md`). Needs a real instance (section 4). |

## 4. Findings (not changed on this branch)

- **F1. API routes answer a redirect, not 401.** Because `middleware.ts` passes `unauthenticatedUrl`, Clerk redirects
  every unauthenticated request on a protected route, including `fetch` calls to `/api/runs*` (without that option it
  would answer 404 to non-page requests). A browser call whose session expired gets the sign-in HTML after the
  redirect instead of an error status, and the UI then fails to parse JSON. Suggested fix, in its own PR: call
  `auth.protect()` without `unauthenticatedUrl` for `/api/*` and return `401` (e.g. check `(await auth()).userId` and
  answer `NextResponse.json({ error: "Unauthenticated" }, { status: 401 })`), keep the redirect for pages; update the
  four "307 (not 401)" tests deliberately.
- **F2. Page paths containing a dot skip the gate.** The matcher excludes `.*\..*` (static files). A page URL such as
  `/runs/a.b` therefore reaches the page without the middleware. It fails closed today (500, Clerk's `auth()` refuses
  to run; the pages also call `requireOrg()` or go through `AppShell`), and run ids contain no dot. Keep every
  protected page calling `requireOrg()`/`auth()` itself; consider a 404 instead of a 500 later.
- **F3. Signed in without an active organisation on `/api/runs*`.** `requireOrg()` throws (`No active organization
  selected`), which Next turns into a 500, not a 403 (read in `lib/tenant.ts`; not exercised end to end). Pages redirect
  to `/onboarding` instead.
- **F4.** Comments still say "Next.js 15" (`Dockerfile` line 1, `README.md`); cosmetic, left as is.

## 5. Checklist of real verifications (owner's Clerk development instance and/or a deployment)

Prerequisites, by the owner: a Clerk **development** instance with Organizations enabled; its publishable key passed at
**build** time and its secret key at run time; the app reachable on an origin allowed by the instance (for a dev
instance, `http://localhost:3000` works). Use a local build (`npm run build && npm start`) for items 1 to 9; items 10 and
11 need a deployment. Two test users (A, B) and two organisations (Org1 with A as member, Org2 with B; then A invited
to Org2) are enough. Record for each item: date, commit, pass/fail, and a note.

| # | action | expected result |
|---|---|---|
| 1 | Open `/dashboard` in a private window | redirect to the Clerk handshake (dev instance) then to `/sign-in`; the sign-in widget renders (no infinite redirect, no 500) |
| 2 | Sign up / sign in as A (no organisation yet) | lands on `/onboarding` with `<CreateOrganization>`; `/dashboard` also redirects to `/onboarding` |
| 3 | Create Org1 | redirect to `/dashboard`; Sidebar shows Org1 in the `OrganizationSwitcher`; `/settings` shows Org1's id or slug and A's user id |
| 4 | Create a run, open it, download the export (`/api/runs/<id>/export`) | 200; `.xlsx` opens in Excel/LibreOffice; evidence panel loads (`/api/runs/<id>/evidence/<row>`) |
| 5 | Session refresh: keep the run page open for more than 2 minutes (Clerk session tokens last 60 s), then export again and navigate | 200 each time, no redirect to `/sign-in`, no handshake loop (watch the browser network tab: `__session` is refreshed) |
| 6 | Organisation switch: invite A to Org2, accept, switch to Org2 in the `OrganizationSwitcher` | dashboard lists only Org2's runs; opening Org1's run URL or `/api/runs/<org1-run>/export` gives 404; switching back shows Org1's runs again |
| 7 | Cross-tenant: as B (Org2 only), request A's run id on `/runs/<id>`, `/api/runs/<id>`, `/api/runs/<id>/export`, `/api/runs/<id>/evidence/<row>` | 404 each time; no data from Org1 in the response |
| 8 | Sign out with the `UserButton` | back to a public page; `/dashboard` and `/api/runs/<id>` then redirect to `/sign-in`; the browser Back button does not show protected data after a reload |
| 9 | Session expiry on an API call: sign out in another tab, then trigger an export or a run creation from the first tab | today: the request is redirected to `/sign-in` (finding F1); record what the UI shows |
| 10 | API keys: `npm run api-key:create -- <Org1 id>` against the deployment database; call `/api/v1/...` and `/api/mcp` with and without the key | with the key: 200 and only Org1's data; without a key or with a wrong one: 401; no Clerk cookie is needed or used |
| 11 | Deployed image (Fly or Docker): build with `--build-arg NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=<dev publishable key>`, run with `CLERK_SECRET_KEY` as a secret; repeat items 1, 3, 4, 8 on the deployed origin | same results; add the deployed origin to the instance's allowed origins / redirect URLs first |
| 12 | Clerk dashboard: no webhook endpoint is configured for this app | nothing to verify: the repository has no Clerk webhook route (searched: no `webhook`/`svix` code). If one is added later, test signature verification and replay |
| 13 | After a future `middleware.ts` → `proxy.ts` rename: re-run `npx vitest run tests/middleware*.test.ts`, then items 1, 4, 5, 8 | same results as above |

What this checklist does not cover: Clerk production-instance specifics (custom domain, satellite domains, production
OAuth credentials), which only matter when the owner moves to a production instance.
