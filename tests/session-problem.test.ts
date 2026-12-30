// The message and link shown when an authenticated API route answers 401 or 403 (lib/session-problem.ts).
import { describe, expect, it } from "vitest";
import { NO_ACTIVE_ORG_ERROR, safeReturnPath, sessionProblem, signInHref } from "../lib/session-problem";

describe("sessionProblem", () => {
  it("401: the session has expired, sign in again and come back to the current page", () => {
    expect(sessionProblem(401, "/runs/abc?row=r1&x=a%20b")).toEqual({
      status: 401,
      message: "Your session has expired. Sign in again to continue.",
      href: "/sign-in?redirect_url=%2Fruns%2Fabc%3Frow%3Dr1%26x%3Da%2520b",
      linkLabel: "Sign in again",
    });
  });

  it("403 with the no-organisation error: choose one on /onboarding, then come back", () => {
    expect(NO_ACTIVE_ORG_ERROR).toBe("No active organization selected");   // the body of middleware.ts and lib/tenant.ts
    expect(sessionProblem(403, "/runs/abc?row=r1", { error: NO_ACTIVE_ORG_ERROR })).toEqual({
      status: 403, message: "No organisation is selected.", href: "/onboarding?redirect_url=%2Fruns%2Fabc%3Frow%3Dr1", linkLabel: "Choose an organisation",
    });
  });

  it("403: an unsafe or looping return path gives plain /onboarding", () => {
    for (const p of ["//evil.example", "https://evil.example", "/\\evil", "/onboarding", "/sign-in?x=1", undefined]) {
      expect(sessionProblem(403, p, { error: NO_ACTIVE_ORG_ERROR })?.href).toBe("/onboarding");
    }
  });

  it("a 403 for another reason (or without a JSON body) gives null: it is not about the organisation selection", () => {
    expect(sessionProblem(403, "/runs/abc", { error: "This organisation has not ingested the standard, so its clauses cannot be shown" })).toBeNull();
    expect(sessionProblem(403, "/runs/abc", null)).toBeNull();
    expect(sessionProblem(403, "/runs/abc")).toBeNull();
    expect(sessionProblem(403, "/runs/abc", "No active organization selected")).toBeNull();
  });

  it("any other status gives null: the caller keeps its own message", () => {
    for (const s of [200, 204, 400, 404, 409, 413, 429, 500, 502, 0]) expect(sessionProblem(s, "/runs/abc")).toBeNull();
  });
});

describe("the return path is a same-origin path, never an open redirect", () => {
  it("encodes the path and query into redirect_url, which decodes back to the same path", () => {
    const p = "/runs/run%201?row=a&b=%2F#frag";   // as location gives it: spaces already encoded
    const href = signInHref(p);
    expect(href.startsWith("/sign-in?redirect_url=")).toBe(true);
    expect(new URL(href, "http://x.invalid").searchParams.get("redirect_url")).toBe(p);
    expect(href).not.toMatch(/redirect_url=[^&]*[/?&# ]/);   // nothing of the path escapes the parameter
  });

  it.each([
    ["//evil.com"], ["//evil.com/runs"], ["/\\evil.com"], ["/\t/evil.com"], ["/\n/evil.com"], [" /runs"],
    ["https://evil.com/"], ["http://localhost:3000/runs"], ["javascript:alert(1)"], ["runs/abc"], [""], ["/runs\\x"], ["/runs/a b"],
  ])("refuses %j and links to plain /sign-in", (p) => {
    expect(safeReturnPath(p)).toBeNull();
    expect(signInHref(p)).toBe("/sign-in");
    expect(sessionProblem(401, p)?.href).toBe("/sign-in");
  });

  it("refuses values that are not strings", () => {
    for (const v of [undefined, null, 42, {}, ["/runs"]]) expect(signInHref(v)).toBe("/sign-in");
  });

  it("accepts a plain path", () => {
    expect(safeReturnPath("/")).toBe("/");
    expect(safeReturnPath("/runs/abc?row=1")).toBe("/runs/abc?row=1");
  });
});
