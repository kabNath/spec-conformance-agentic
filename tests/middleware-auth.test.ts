// The handler of middleware.ts with Clerk's `auth` mocked: which routes call auth.protect() or auth(), and what the
// gate answers for a signed-out user, a signed-in user without an active organisation, and a signed-in member.
// createRouteMatcher is Clerk's real one; only clerkMiddleware is replaced by a wrapper that hands the handler a fake
// `auth`. This is the part that a signed-in session would exercise; whether Clerk then accepts a real session is
// a manual check (docs/CLERK_NEXT16_VALIDATION.md).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Session = { userId: string | null; orgId: string | null };
const w = vi.hoisted(() => ({ protect: [] as unknown[], authCalls: 0, session: { userId: null, orgId: null } as { userId: string | null; orgId: string | null } }));
vi.mock("@clerk/nextjs/server", async (importActual) => {
  const actual = await importActual<typeof import("@clerk/nextjs/server")>();
  type Handler = (auth: unknown, req: Request) => unknown;
  // Signed out, the real auth.protect() with `unauthenticatedUrl` redirects (tests/middleware.test.ts); here it throws a marker.
  const signedOut = new Error("protect: signed out, redirect to sign-in");
  const auth = Object.assign(async () => { w.authCalls++; return w.session; }, {
    protect: async (opts: unknown) => { w.protect.push(opts); if (!w.session.userId) throw signedOut; return w.session; },
  });
  return { ...actual, clerkMiddleware: (handler: Handler) => (req: Request) => handler(auth, req) };
});

const SIGN_IN = { unauthenticatedUrl: "https://app.example.test/sign-in" };
const run = async (path: string, session: Session, headers: Record<string, string> = {}) => {
  const { NextRequest } = await import("next/server");
  const mw = (await import("../middleware")).default as unknown as (req: Request) => Promise<Response | undefined>;
  w.protect = []; w.authCalls = 0; w.session = session;
  const res = await mw(new NextRequest(`https://app.example.test${path}`, { headers }));
  return {
    protect: w.protect, authCalls: w.authCalls, status: res?.status ?? null, location: res?.headers.get("location") ?? null,
    body: res?.headers.get("content-type")?.startsWith("application/json") ? await res.json() : null,
  };
};
const member: Session = { userId: "user_a", orgId: "org_1" };
const noOrg: Session = { userId: "user_a", orgId: null };
const signedOut: Session = { userId: null, orgId: null };
beforeEach(() => { w.session = signedOut; });
afterEach(() => vi.unstubAllEnvs());

const PAGES = ["/dashboard", "/dashboard/x", "/runs", "/runs/abc", "/runs/new", "/runs/a.b", "/settings"];
const APIS = ["/api/runs", "/api/runs/abc", "/api/runs/abc/export", "/api/runs/abc/evidence/r1", "/api/runs/a.b/export"];

describe("protected pages call auth.protect() with the sign-in URL", () => {
  it.each([...PAGES, "/onboarding"])("%s, member: protect() then passes through", async (path) =>
    expect(await run(path, member)).toMatchObject({ protect: [SIGN_IN], status: null }));
  it.each([...PAGES, "/onboarding"])("%s, signed out: protect() handles it (redirect to sign-in)", async (path) =>
    await expect(run(path, signedOut)).rejects.toThrow(/signed out/));
  it("protect() only requires a session, not a role or permission: the organisation is checked after it", async () => {
    expect((await run("/dashboard", member)).protect).toEqual([SIGN_IN]); // no { role } / { permission } condition
  });
});

describe("F3, pages: signed in without an active organisation", () => {
  it("/dashboard: 307 to /onboarding (the dashboard is where onboarding ends anyway)", async () =>
    expect(await run("/dashboard", noOrg)).toMatchObject({ status: 307, location: "https://app.example.test/onboarding" }));
  // Found with the real Clerk instance (30 Dec): the redirect dropped the page, so after choosing an organisation the user
  // landed on /dashboard instead of the run they had open.
  it.each(PAGES.filter((p) => p !== "/dashboard"))("%s: 307 to /onboarding with the page as redirect_url", async (path) =>
    expect(await run(path, noOrg)).toMatchObject({ status: 307,
      location: `https://app.example.test/onboarding?redirect_url=${encodeURIComponent(path)}` }));
  it("the query string is kept", async () =>
    expect((await run("/runs/abc?tab=2", noOrg)).location).toBe(`https://app.example.test/onboarding?redirect_url=${encodeURIComponent("/runs/abc?tab=2")}`));
  // A protected page path always starts with /dashboard, /runs or /settings, so the return path is same-origin by
  // construction; onboardingHref still re-checks it (tests/onboarding.test.ts covers hostile values).
  it.each(["/onboarding", "/onboarding/step"])("%s itself: passes through (no redirect loop)", async (path) =>
    expect(await run(path, noOrg)).toMatchObject({ protect: [SIGN_IN], status: null, location: null }));
});

describe("F1/F3, protected API routes answer JSON statuses, never a redirect", () => {
  it.each(APIS)("%s, signed out: 401 JSON", async (path) =>
    expect(await run(path, signedOut)).toEqual({ protect: [], authCalls: 1, status: 401, location: null, body: { error: "Unauthenticated" } }));
  it.each(APIS)("%s, signed in without an active organisation: 403 JSON", async (path) =>
    expect(await run(path, noOrg)).toEqual({ protect: [], authCalls: 1, status: 403, location: null, body: { error: "No active organization selected" } }));
  it.each(APIS)("%s, member: passes through to the route", async (path) =>
    expect(await run(path, member)).toEqual({ protect: [], authCalls: 1, status: null, location: null, body: null }));
});

describe("public routes are not gated", () => {
  it.each(["/", "/sign-in", "/sign-in/factor-one", "/sign-up", "/api/other", "/robots.txt"])("%s", async (path) => {
    for (const s of [signedOut, noOrg]) expect(await run(path, s)).toEqual({ protect: [], authCalls: 0, status: null, location: null, body: null });
  });
});

it("demo mode on localhost skips the gate, pages and API alike", async () => {
  vi.stubEnv("DEMO_MODE", "1"); vi.stubEnv("NODE_ENV", "development");
  expect(await run("/dashboard", signedOut, { host: "localhost:3000" })).toMatchObject({ protect: [], authCalls: 0, status: null });
  expect(await run("/api/runs/abc", signedOut, { host: "localhost:3000" })).toMatchObject({ authCalls: 0, status: null });
  expect((await run("/dashboard", member, { host: "app.example.test" })).protect).toHaveLength(1);
  expect((await run("/api/runs/abc", signedOut, { host: "app.example.test" })).status).toBe(401);
});
