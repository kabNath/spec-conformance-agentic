import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { demoEnabled } from "./lib/demo";
import { NO_ACTIVE_ORG_ERROR } from "./lib/session-problem";
import { onboardingHref } from "./lib/onboarding";

const isProtectedPage = createRouteMatcher(["/dashboard(.*)", "/runs(.*)", "/onboarding(.*)", "/settings(.*)"]);
// Session-authenticated API routes: answered with a JSON status, never with a redirect to an HTML page.
const isProtectedApi = createRouteMatcher(["/api/runs(.*)"]);
const isOnboarding = createRouteMatcher(["/onboarding(.*)"]);

const gate = clerkMiddleware(async (auth, req) => {
  if (isProtectedApi(req)) {
    const { userId, orgId } = await auth();
    if (!userId) return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
    // The organisation is the tenant: without an active one there is no data scope (lib/tenant.ts).
    if (!orgId) return NextResponse.json({ error: NO_ACTIVE_ORG_ERROR }, { status: 403 });
    return;
  }
  if (isProtectedPage(req)) {
    const { orgId } = await auth.protect({
      unauthenticatedUrl: new URL("/sign-in", req.url).toString(),
    });
    // Signed in without an active organisation: create or pick one first (not on /onboarding itself: no loop), then come back
    // to the page asked for. onboardingHref keeps only a safe same-origin path (lib/session-problem.ts safeReturnPath).
    if (!orgId && !isOnboarding(req)) {
      return NextResponse.redirect(new URL(onboardingHref(req.nextUrl.pathname + req.nextUrl.search), req.url));
    }
  }
});

export default function middleware(req: NextRequest, ev: NextFetchEvent) {
  // Local demo mode (DEMO_MODE=1, development, localhost only — see lib/demo.ts): no Clerk gate. Decided before Clerk runs,
  // so Clerk's development-only request handling is not entered either; demoEnabled() throws in production (fails closed).
  if (demoEnabled(process.env, req.headers.get("host"))) return;
  return gate(req, ev);
}

// /api/mcp, /api/v1 and /api/healthz authenticate with an API key (or are public), never with a Clerk session: they are kept out of
// the Clerk middleware so they also work in a deployment that has no Clerk configuration (API-only self-hosting).
// Only static asset files are skipped by extension (the pattern Clerk recommends): a page path that merely contains a dot,
// such as /runs/a.b, still goes through the gate. Every other API route is matched by the second entry, extension or not.
// The matcher must be a static literal (Next analyses it at build time): no template strings.
export const config = {
  matcher: [
    "/((?!_next|api/mcp|api/v1|api/healthz|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api(?!/(?:mcp|v1|healthz)(?:/|$))|trpc)(.*)",
  ],
};
