// The handler of middleware.ts with Clerk's `auth` mocked: which routes call auth.protect(), and with what.
// createRouteMatcher is Clerk's real one; only clerkMiddleware is replaced by a wrapper that hands the handler a fake
// `auth`. This is the part that a signed-in session would exercise; whether Clerk then accepts a real session is
// a manual check (docs/CLERK_NEXT16_VALIDATION.md).
import { afterEach, describe, expect, it, vi } from "vitest";

const w = vi.hoisted(() => ({ protect: [] as unknown[] }));
vi.mock("@clerk/nextjs/server", async (importActual) => {
  const actual = await importActual<typeof import("@clerk/nextjs/server")>();
  type Handler = (auth: unknown, req: Request) => unknown;
  return {
    ...actual,
    clerkMiddleware: (handler: Handler) => (req: Request) =>
      handler({ protect: async (opts: unknown) => { w.protect.push(opts); } }, req),
  };
});

const run = async (path: string, headers: Record<string, string> = {}) => {
  const { NextRequest } = await import("next/server");
  const mw = (await import("../middleware")).default as unknown as (req: Request) => Promise<unknown>;
  w.protect = [];
  await mw(new NextRequest(`https://app.example.test${path}`, { headers }));
  return w.protect;
};
afterEach(() => vi.unstubAllEnvs());

describe("protected routes call auth.protect() with the sign-in URL", () => {
  it.each(["/dashboard", "/dashboard/x", "/runs", "/runs/abc", "/runs/new", "/settings", "/onboarding", "/api/runs", "/api/runs/abc/export", "/api/runs/abc/evidence/r1"])(
    "%s", async (path) => expect(await run(path)).toEqual([{ unauthenticatedUrl: "https://app.example.test/sign-in" }]));
});
describe("public routes do not", () => {
  it.each(["/", "/sign-in", "/sign-in/factor-one", "/sign-up", "/api/other"])("%s", async (path) => expect(await run(path)).toEqual([]));
});
it("protect() only requires a session, not an active organisation: the org check is requireOrg()/AppShell's job", async () => {
  expect(await run("/dashboard")).toEqual([{ unauthenticatedUrl: "https://app.example.test/sign-in" }]); // no { role } / { permission } / org condition
});
it("demo mode on localhost skips protect()", async () => {
  vi.stubEnv("DEMO_MODE", "1"); vi.stubEnv("NODE_ENV", "development");
  expect(await run("/dashboard", { host: "localhost:3000" })).toEqual([]);
  expect(await run("/dashboard", { host: "app.example.test" })).toHaveLength(1);
});
