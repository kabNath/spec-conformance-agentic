// /onboarding: a signed-in user without an active organisation creates one or selects one they are already a member of.
//
// Isolation does not depend on this page. The tenant of every request is the orgId of the verified Clerk session token
// (lib/tenant.ts requireOrg, middleware.ts); nothing reads an organisation from the URL, a header, a cookie or a body.
// Clerk's <OrganizationList> lists only the user's own memberships (and invitations addressed to them), and Clerk refuses
// to activate an organisation the user is not a member of, so selecting here cannot reach another tenant.
// Client-safe: no server import.
import { isAuthFlowPath, safeReturnPath } from "./session-problem";

export const ONBOARDING_DEFAULT_TARGET = "/dashboard";

/**
 * Where to go once an organisation is active: the page the user came from when it is a safe same-origin path
 * (see safeReturnPath), otherwise the dashboard. Never /onboarding itself (a loop) nor the sign-in or sign-up pages.
 */
export function onboardingTarget(redirectUrl: unknown): string {
  const p = safeReturnPath(Array.isArray(redirectUrl) ? redirectUrl[0] : redirectUrl);
  return p && !isAuthFlowPath(p) ? p : ONBOARDING_DEFAULT_TARGET;
}

/** `/onboarding?redirect_url=<path>` for a safe path, plain `/onboarding` otherwise. */
export function onboardingHref(returnPath: unknown): string {
  const target = onboardingTarget(returnPath);
  return target === ONBOARDING_DEFAULT_TARGET ? "/onboarding" : `/onboarding?redirect_url=${encodeURIComponent(target)}`;
}

export type OnboardingView =
  | { kind: "sign-in" }
  | { kind: "ready" }
  | { kind: "continue"; target: string }
  | { kind: "choose"; target: string };

/**
 * What /onboarding shows for this session. With an active organisation and a redirect_url, go on to the (validated) page:
 * creating an organisation activates it and refreshes this page before Clerk's own navigation, which then never happens
 * (found with the real Clerk instance, 30 Dec); without a redirect_url, the "set up" page.
 */
export function onboardingView(session: { userId?: string | null; orgId?: string | null }, redirectUrl: unknown): OnboardingView {
  if (!session.userId) return { kind: "sign-in" };
  if (session.orgId) {
    const asked = Array.isArray(redirectUrl) ? redirectUrl[0] : redirectUrl;
    return asked === undefined ? { kind: "ready" } : { kind: "continue", target: onboardingTarget(asked) };
  }
  return { kind: "choose", target: onboardingTarget(redirectUrl) };
}

/**
 * The props given to Clerk's <OrganizationList>. hidePersonal: the app needs an organisation (the personal account is not a
 * tenant). Both destinations are the validated target, so a crafted redirect_url cannot send the user off-site.
 */
export function organizationListProps(target: string) {
  return {
    hidePersonal: true,
    afterSelectOrganizationUrl: target,
    afterCreateOrganizationUrl: target,
  } as const;
}
