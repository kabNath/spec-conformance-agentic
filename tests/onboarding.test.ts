// /onboarding lets a signed-in user without an active organisation create one or select one they are a member of
// (lib/onboarding.ts, app/onboarding/page.tsx). The page is rendered with Clerk, next/headers and next/navigation mocked;
// the component Clerk would draw is replaced by a stand-in that records its props.
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const w = vi.hoisted(() => ({
  session: { userId: null, orgId: null } as { userId: string | null; orgId: string | null },
  host: "app.example.test",
  listProps: [] as Record<string, unknown>[],
  createRendered: 0,
}));
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => w.session }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: w.host }) }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { to }); } }));
vi.mock("next/link", async () => {
  const { createElement } = await import("react");
  return { default: (p: { href: string; children?: import("react").ReactNode }) => createElement("a", { href: p.href }, p.children) };
});
vi.mock("@clerk/nextjs", () => ({
  OrganizationList: (p: Record<string, unknown>) => { w.listProps.push(p); return null; },
  CreateOrganization: () => { w.createRendered++; return null; },
}));

import { onboardingHref, onboardingTarget, onboardingView, organizationListProps } from "../lib/onboarding";
import Onboarding from "../app/onboarding/page";

afterEach(() => { vi.unstubAllEnvs(); w.host = "app.example.test"; w.listProps = []; w.createRendered = 0; });

async function render(redirect_url?: string | string[]) {
  const el = await Onboarding({ searchParams: Promise.resolve(redirect_url === undefined ? {} : { redirect_url }) });
  return renderToStaticMarkup(el);
}

describe("onboardingTarget: where to go once an organisation is active", () => {
  it("a same-origin path is kept, with its query", () => {
    expect(onboardingTarget("/runs/abc?row=r1")).toBe("/runs/abc?row=r1");
  });
  it.each([
    undefined, "", "runs/abc", "//evil.example", "/\\evil.example", "https://evil.example/x", "javascript:alert(1)",
    "/\tevil", "/runs/a b", 42, null, {},
  ])("%j is refused: the dashboard", (v) => {
    expect(onboardingTarget(v)).toBe("/dashboard");
  });
  it.each(["/onboarding", "/onboarding?x=1", "/onboarding/step", "/sign-in", "/sign-in/sso-callback", "/sign-up"])(
    "%s would loop: the dashboard", (v) => expect(onboardingTarget(v)).toBe("/dashboard"));
  it("an array (repeated query parameter): the first value only, validated", () => {
    expect(onboardingTarget(["/runs/x", "//evil"])).toBe("/runs/x");
    expect(onboardingTarget(["//evil", "/runs/x"])).toBe("/dashboard");
  });
  it("onboardingHref encodes the target and drops an unsafe one", () => {
    expect(onboardingHref("/runs/x?a=1&b=2")).toBe("/onboarding?redirect_url=%2Fruns%2Fx%3Fa%3D1%26b%3D2");
    expect(onboardingHref("//evil")).toBe("/onboarding");
  });
});

describe("onboardingView", () => {
  it("signed out → sign-in; active organisation → ready; otherwise choose, with a validated target", () => {
    expect(onboardingView({ userId: null, orgId: null }, "/runs/x")).toEqual({ kind: "sign-in" });
    expect(onboardingView({ userId: "u", orgId: "org_1" }, undefined)).toEqual({ kind: "ready" });
    expect(onboardingView({ userId: "u", orgId: "org_1" }, "/runs/x")).toEqual({ kind: "continue", target: "/runs/x" });
    for (const bad of ["https://evil.example/x", "//evil.example/x", "/\\evil.example", "/sign-in", "/onboarding?redirect_url=/x", ""])
      expect(onboardingView({ userId: "u", orgId: "org_1" }, bad)).toEqual({ kind: "continue", target: "/dashboard" });
    expect(onboardingView({ userId: "u", orgId: null }, "/runs/x")).toEqual({ kind: "choose", target: "/runs/x" });
    expect(onboardingView({ userId: "u", orgId: null }, "https://evil")).toEqual({ kind: "choose", target: "/dashboard" });
  });
  it("organizationListProps: no personal account, and both destinations are the validated target", () => {
    expect(organizationListProps("/runs/x")).toEqual({ hidePersonal: true, afterSelectOrganizationUrl: "/runs/x", afterCreateOrganizationUrl: "/runs/x" });
  });
});

describe("the /onboarding page", () => {
  it("signed in without an organisation: Clerk's organisation list (select or create), personal account hidden", async () => {
    w.session = { userId: "user_a", orgId: null };
    const html = await render("/runs/abc?row=r1");
    expect(html).toContain("Choose or create your organization");
    expect(html).toContain("Only the organizations you are a member of are listed.");
    expect(w.listProps).toEqual([{ hidePersonal: true, afterSelectOrganizationUrl: "/runs/abc?row=r1", afterCreateOrganizationUrl: "/runs/abc?row=r1" }]);
    expect(w.createRendered).toBe(0);
  });
  it("the organisation list is given no organisation ids: what it lists comes from the user's own Clerk memberships", async () => {
    w.session = { userId: "user_a", orgId: null };
    await render("/runs/x");
    const keys = Object.keys(w.listProps[0]).sort();
    expect(keys).toEqual(["afterCreateOrganizationUrl", "afterSelectOrganizationUrl", "hidePersonal"]);
  });
  it("a crafted redirect_url cannot send the user off-site after selecting or creating", async () => {
    w.session = { userId: "user_a", orgId: null };
    for (const bad of ["//evil.example", "https://evil.example", "/\\evil.example", "/onboarding"]) {
      w.listProps = [];
      await render(bad);
      expect(w.listProps[0]).toMatchObject({ afterSelectOrganizationUrl: "/dashboard", afterCreateOrganizationUrl: "/dashboard" });
    }
  });
  it("signed out: redirect to /sign-in, nothing rendered", async () => {
    w.session = { userId: null, orgId: null };
    await expect(render()).rejects.toMatchObject({ to: "/sign-in" });
    expect(w.listProps).toEqual([]);
  });
  it("an active organisation: no list, the 'set up' page", async () => {
    w.session = { userId: "user_a", orgId: "org_1" };
    const html = await render();
    expect(html).toContain("You&#x27;re set up");
    expect(w.listProps).toEqual([]);
  });
  // Real Clerk instance, 30 Dec: after "Create organization" the page refreshed into the "set up" view and stayed there.
  it("an active organisation with a redirect_url: straight on to that page", async () => {
    w.session = { userId: "user_a", orgId: "org_1" };
    await expect(render("/runs/new")).rejects.toMatchObject({ to: "/runs/new" });
    await expect(render(["/runs/abc?x=1"])).rejects.toMatchObject({ to: "/runs/abc?x=1" });
  });
  it.each(["https://evil.example/x", "//evil.example", "/\\evil.example", "/sign-in?x", "javascript:alert(1)"])(
    "an active organisation with a hostile redirect_url (%s): the dashboard, never off-site", async (bad) => {
      w.session = { userId: "user_a", orgId: "org_1" };
      await expect(render(bad)).rejects.toMatchObject({ to: "/dashboard" });
    });
});
