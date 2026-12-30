// requireOrg() (lib/tenant.ts) throws a typed error carrying the HTTP status, and tenantOrResponse() turns it into a
// JSON 401/403 for API route handlers instead of a 500. Clerk's auth() and next/headers are mocked.
import { afterEach, describe, expect, it, vi } from "vitest";

const w = vi.hoisted(() => ({ session: { userId: null, orgId: null } as { userId: string | null; orgId: string | null }, host: "app.example.test", extra: {} as Record<string, string> }));
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => w.session }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: w.host, ...w.extra }) }));

import { requireOrg, TenantError } from "../lib/tenant";
import { tenantErrorResponse, tenantOrResponse } from "../lib/tenant-error";

afterEach(() => { vi.unstubAllEnvs(); w.host = "app.example.test"; w.extra = {}; });

describe("requireOrg", () => {
  it("signed out: TenantError 401", async () => {
    w.session = { userId: null, orgId: null };
    await expect(requireOrg()).rejects.toMatchObject({ name: "TenantError", status: 401, message: "Unauthenticated" });
  });
  it("signed in without an active organisation: TenantError 403", async () => {
    w.session = { userId: "user_a", orgId: null };
    const e = await requireOrg().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(TenantError);
    expect(e).toMatchObject({ status: 403, message: "No active organization selected" });
  });
  it("member: the organisation is the tenant", async () => {
    w.session = { userId: "user_a", orgId: "org_1" };
    expect(await requireOrg()).toEqual({ orgId: "org_1", userId: "user_a" });
  });
  it("demo mode on localhost: the fixed demo tenant, unchanged", async () => {
    vi.stubEnv("DEMO_MODE", "1"); vi.stubEnv("NODE_ENV", "development"); w.host = "localhost:3000";
    w.session = { userId: null, orgId: null };
    const { DEMO_ORG_ID, DEMO_USER_ID } = await import("../lib/demo");
    expect(await requireOrg()).toEqual({ orgId: DEMO_ORG_ID, userId: DEMO_USER_ID });
  });
});

describe("tenantOrResponse / tenantErrorResponse", () => {
  it.each([[401, "Unauthenticated"], [403, "No active organization selected"]] as const)("TenantError %i: JSON response with that status", async (status, message) => {
    const r = await tenantOrResponse(async () => { throw new TenantError(status, message); });
    expect(r).toBeInstanceOf(Response);
    expect((r as Response).status).toBe(status);
    expect((r as Response).headers.get("content-type")).toMatch(/^application\/json/);
    expect(await (r as Response).json()).toEqual({ error: message });
  });
  it("any other error is rethrown, not turned into 401/403", async () => {
    await expect(tenantOrResponse(async () => { throw new Error("db down"); })).rejects.toThrow("db down");
    expect(tenantErrorResponse(new Error("Unauthenticated"))).toBeNull();
  });
  it("the tenant is passed through", async () => {
    expect(await tenantOrResponse(async () => ({ orgId: "o", userId: "u" }))).toEqual({ orgId: "o", userId: "u" });
  });
});

describe("requireOrg: the tenant comes from the verified session only", () => {
  it("organisation hints in the request headers and cookies are ignored: the session's orgId is the tenant", async () => {
    w.session = { userId: "user_a", orgId: "org_1" };
    w.extra = { "x-org-id": "org_2", "x-clerk-org-id": "org_2", cookie: "__session=forged; org=org_2; __clerk_active_org=org_2" };
    expect(await requireOrg()).toEqual({ orgId: "org_1", userId: "user_a" });
  });
  it("lib/tenant.ts derives the tenant from auth() and reads no organisation from headers, cookies, query or body", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../lib/tenant.ts", import.meta.url), "utf8");
    expect(src).toMatch(/const \{ orgId, userId \} = await auth\(\);/);
    expect(src).not.toMatch(/searchParams|cookies\(|\.json\(\)|get\(["'](x-)?org/i);
  });
});
