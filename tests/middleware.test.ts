// The authentication gate (middleware.ts) under Next 16 and the installed @clerk/nextjs, run for real but offline.
// No Clerk instance and no real key: the keys below are syntactically valid but invented (the publishable key only
// encodes a made-up frontend API host), and `fetch` is replaced so that any network call fails the test.
// Without a session cookie Clerk decides "signed out" locally, so the signed-out route matrix can be checked here.
// The signed-in side needs a session token signed by a Clerk instance; it is covered with a mocked `auth` in
// tests/middleware-auth.test.ts and by the manual checklist in docs/CLERK_NEXT16_VALIDATION.md.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Next's server runtime installs globalThis.AsyncLocalStorage before it loads any of its modules; Clerk Core 3
// (@clerk/nextjs 7) reaches Next's request storage in development. Outside Next (this harness) it is installed the same
// way, before the imports below (vi.hoisted runs first), otherwise Next falls back to a store that always throws.
vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { AsyncLocalStorage } = require("node:async_hooks") as typeof import("node:async_hooks");
  (globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage ??= AsyncLocalStorage;
});
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { config } from "../middleware";

const fapi = (host: string) => Buffer.from(`${host}$`).toString("base64");
const LIVE_PK = `pk_live_${fapi("clerk.app.example.test")}`; // production-instance format: no dev-browser handshake
const DEV_PK = `pk_test_${fapi("example.clerk.accounts.dev")}`; // development-instance format
const FAKE_SK = (kind: "live" | "test") => `sk_${kind}_${"0".repeat(40)}`; // not a key: only its prefix is read offline
const ORIGIN = "https://app.example.test";

let fetchCalls: string[] = [];

async function gate(env: Record<string, string>) {
  vi.resetModules();
  for (const k of ["NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "CLERK_SECRET_KEY", "DEMO_MODE"]) vi.stubEnv(k, "");
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  const { NextRequest } = await import("next/server");
  const mw = (await import("../middleware")).default as unknown as (req: unknown, ev: unknown) => Promise<Response | undefined>;
  return async (path: string, init: { page?: boolean; headers?: Record<string, string>; method?: string } = {}) => {
    const headers = { "sec-fetch-dest": init.page ? "document" : "empty", accept: init.page ? "text/html" : "application/json", ...init.headers };
    const res = await mw(new NextRequest(ORIGIN + path, { method: init.method ?? "GET", headers }), { waitUntil: () => undefined });
    const contentType = res?.headers.get("content-type") ?? null;
    return { status: res?.status ?? 200, location: res?.headers.get("location") ?? null, authStatus: res?.headers.get("x-clerk-auth-status") ?? null,
      contentType, body: contentType?.startsWith("application/json") ? await res!.json() : null };
  };
}

beforeEach(() => {
  fetchCalls = [];
  vi.stubGlobal("fetch", async (u: unknown) => { fetchCalls.push(String(u)); throw new Error(`network call attempted: ${String(u)}`); });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); expect(fetchCalls).toEqual([]); });

describe("config.matcher (evaluated by Next's own matcher code)", () => {
  const runs = (url: string) => unstable_doesMiddlewareMatch({ config, url });
  it.each(["/", "/dashboard", "/runs/abc", "/runs/new", "/settings", "/onboarding", "/sign-in", "/sign-up/verify",
    "/api/runs", "/api/runs/abc/export", "/api/runs/abc/evidence/r1", "/api/mcpx", "/api/v1x", "/api/healthzz", "/trpc/x"])(
    "runs the gate on %s", (url) => expect(runs(url)).toBe(true));
  it.each(["/api/mcp", "/api/mcp/x", "/api/v1", "/api/v1/runs", "/api/healthz", "/api/v1/runs/a.b", "/api/mcp/x.json", "/api/healthz/x.css"])(
    "keeps the API-key / health route %s out of the gate", (url) => expect(runs(url)).toBe(false));
  it.each(["/_next/static/chunk.js", "/_next/image", "/favicon.ico", "/logo.png", "/img/a.jpeg", "/img/a.webp", "/img/a.svg", "/styles/a.css",
    "/fonts/a.woff2", "/fonts/a.ttf", "/site.webmanifest", "/sample.csv", "/sample.xlsx", "/sample.docx", "/bundle.zip", "/x.html"])(
    "keeps the static asset %s out of the gate", (url) => expect(runs(url)).toBe(false));
  // F2: only static asset extensions are skipped; a page path that merely contains a dot goes through the gate.
  it.each(["/runs/a.b", "/runs/v1.2.3", "/dashboard/x.y", "/settings/a.json", "/onboarding/.hidden", "/robots.txt",
    "/api/runs/a.b", "/api/runs/a.b/export", "/api/runs/a.b/evidence/r.1", "/api/runs/abc/export.xlsx", "/api/other.json"])(
    "runs the gate on the dotted path %s", (url) => expect(runs(url)).toBe(true));
});

describe("real clerkMiddleware, signed out (production-format key, no cookie)", () => {
  it.each(["/dashboard", "/runs/abc", "/runs/new", "/settings", "/onboarding"])("page %s: 307 to /sign-in", async (path) => {
    const go = await gate({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: LIVE_PK, CLERK_SECRET_KEY: FAKE_SK("live") });
    expect(await go(path, { page: true })).toMatchObject({ status: 307, location: `${ORIGIN}/sign-in`, authStatus: "signed-out" });
  });
  it("a protected page path with a dot (/runs/a.b): 307 to /sign-in, like any other page", async () => {
    const go = await gate({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: LIVE_PK, CLERK_SECRET_KEY: FAKE_SK("live") });
    expect(await go("/runs/a.b", { page: true })).toMatchObject({ status: 307, location: `${ORIGIN}/sign-in` });
  });
  it.each(["/", "/sign-in", "/sign-up"])("public page %s: passes through", async (path) => {
    const go = await gate({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: LIVE_PK, CLERK_SECRET_KEY: FAKE_SK("live") });
    const r = await go(path, { page: true });
    expect(r.status).toBe(200);
    expect(r.location).toBeNull();
  });
  // F1: protected API routes answer 401 JSON to a signed-out request, never a redirect to the sign-in HTML page.
  it.each([["GET", "/api/runs"], ["GET", "/api/runs/abc"], ["GET", "/api/runs/abc/export"], ["GET", "/api/runs/abc/evidence/r1"],
    ["POST", "/api/runs"], ["DELETE", "/api/runs/abc"], ["GET", "/api/runs/a.b/export"]])(
    "API %s %s: 401 JSON, no redirect", async (method, path) => {
      const go = await gate({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: LIVE_PK, CLERK_SECRET_KEY: FAKE_SK("live") });
      expect(await go(path, { method })).toMatchObject({ status: 401, location: null, contentType: expect.stringMatching(/^application\/json/), body: { error: "Unauthenticated" } });
    });
  it("an API call made like a page load (Accept: text/html) still gets 401 JSON, not the sign-in page", async () => {
    const go = await gate({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: LIVE_PK, CLERK_SECRET_KEY: FAKE_SK("live") });
    expect(await go("/api/runs/abc/export", { page: true })).toMatchObject({ status: 401, location: null, body: { error: "Unauthenticated" } });
  });
  it("a forged bearer token on /api/runs is refused locally with 401, without a network call", async () => {
    const go = await gate({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: LIVE_PK, CLERK_SECRET_KEY: FAKE_SK("live") });
    expect(await go("/api/runs/abc", { headers: { authorization: "Bearer not-a-jwt" } })).toMatchObject({ status: 401, location: null, body: { error: "Unauthenticated" } });
  });
  it("other API routes are not protected by the gate (no 401 added)", async () => {
    const go = await gate({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: LIVE_PK, CLERK_SECRET_KEY: FAKE_SK("live") });
    expect(await go("/api/other")).toMatchObject({ status: 200, location: null });
  });
  it("a forged __session cookie on a protected page does not open it (Clerk sends the browser to its handshake)", async () => {
    const go = await gate({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: LIVE_PK, CLERK_SECRET_KEY: FAKE_SK("live") });
    const r = await go("/dashboard", { page: true, headers: { cookie: "__session=not-a-jwt; __client_uat=0" } });
    expect(r.status).toBe(307);
    expect(r.authStatus).toBe("handshake");
    expect(r.location).toMatch(/^https:\/\/clerk\.app\.example\.test\/v1\/client\/handshake\?/);
  });
});

describe("real clerkMiddleware, development-format key", () => {
  it("a page request without the dev-browser cookie is sent to the Clerk handshake first (what a dev instance does)", async () => {
    const go = await gate({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: DEV_PK, CLERK_SECRET_KEY: FAKE_SK("test") });
    const r = await go("/dashboard", { page: true });
    expect(r.status).toBe(307);
    expect(r.authStatus).toBe("handshake");
    expect(r.location).toMatch(/^https:\/\/example\.clerk\.accounts\.dev\/v1\/client\/handshake\?redirect_url=https%3A%2F%2Fapp\.example\.test%2Fdashboard/);
  });
  it("an API request is not sent to the handshake: 401 JSON", async () => {
    const go = await gate({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: DEV_PK, CLERK_SECRET_KEY: FAKE_SK("test") });
    expect(await go("/api/runs/abc")).toMatchObject({ status: 401, location: null, body: { error: "Unauthenticated" } });
  });
});

describe("missing or malformed keys fail closed (the gate throws, Next answers 500)", () => {
  it.each([
    // Clerk Core 3 words it "Clerk keys are missing"; Core 2 said "Missing publishableKey". Either way the gate throws.
    ["no key at all", {}, /Missing publishableKey|Clerk keys are missing/],
    ["publishable key only", { NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: LIVE_PK }, /Missing secretKey/],
    ["placeholder values", { NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_placeholder", CLERK_SECRET_KEY: "sk_test_placeholder" }, /Publishable key not valid/],
  ])("%s", async (_name, env, error) => {
    const go = await gate(env as Record<string, string>);
    for (const path of ["/dashboard", "/", "/api/runs"]) await expect(go(path, { page: !path.startsWith("/api") })).rejects.toThrow(error);
  });
});

describe("local demo mode in the real gate", () => {
  it("DEMO_MODE=1 outside production on localhost: no redirect", async () => {
    const go = await gate({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: LIVE_PK, CLERK_SECRET_KEY: FAKE_SK("live"), DEMO_MODE: "1", NODE_ENV: "development" });
    expect((await go("/dashboard", { page: true, headers: { host: "localhost:3000" } })).location).toBeNull();
  });
  it("DEMO_MODE=1 with another Host: gate applies", async () => {
    const go = await gate({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: LIVE_PK, CLERK_SECRET_KEY: FAKE_SK("live"), DEMO_MODE: "1", NODE_ENV: "development" });
    expect(await go("/dashboard", { page: true })).toMatchObject({ status: 307, location: `${ORIGIN}/sign-in` });
  });
  it("DEMO_MODE=1 with NODE_ENV=production: throws (fails closed)", async () => {
    const go = await gate({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: LIVE_PK, CLERK_SECRET_KEY: FAKE_SK("live"), DEMO_MODE: "1", NODE_ENV: "production" });
    await expect(go("/dashboard", { page: true, headers: { host: "localhost:3000" } })).rejects.toThrow(/DEMO_MODE=1 is not allowed/);
  });
});
