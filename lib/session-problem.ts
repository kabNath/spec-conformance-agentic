// What the UI tells the user when an authenticated API route answers 401 or 403 (middleware.ts, lib/tenant-error.ts).
// The API keeps its JSON 401/403 answers; the client turns them into a message with a way out:
//   401 → the session has expired: sign in again, then come back to the page the user was on;
//   403 with the body {"error": NO_ACTIVE_ORG_ERROR} → no active organisation: choose or create one on /onboarding,
//   then come back to the page the user was on.
// Any other answer gives null, including a 403 for another reason (the evidence route answers 403 when the organisation has
// not ingested the standard): the caller keeps its own message.
// Client-safe: no server import, so that client components can use it.

/** The error of the 403 that the gate (middleware.ts) and requireOrg() (lib/tenant.ts) give without an active organisation. */
export const NO_ACTIVE_ORG_ERROR = "No active organization selected";

export interface SessionProblem {
  status: 401 | 403;
  message: string;
  href: string;
  linkLabel: string;
}

const BASE = "http://same-origin.invalid";

/**
 * The path to return to after signing in, or null if it is not a plain same-origin path.
 * Accepted: a string that starts with exactly one "/" ("/runs/x?tab=1"). Refused: "//host", "/\host", absolute URLs,
 * relative paths, and any backslash, whitespace or control character (browsers strip or rewrite those, which can turn
 * "/\t/host" into "//host").
 */
export function safeReturnPath(path: unknown): string | null {
  if (typeof path !== "string" || !/^\/(?![/\\])/.test(path)) return null;
  if (/[\\\s\u0000-\u001f\u007f]/.test(path)) return null;
  try {
    const u = new URL(path, BASE);
    if (u.origin !== BASE) return null;
  } catch {
    return null;
  }
  return path;
}

/** True for /onboarding, /sign-in and /sign-up (and their sub-paths): never a destination after them (no loop). */
export function isAuthFlowPath(path: string): boolean {
  return /^\/(onboarding|sign-in|sign-up)(\/|[?#]|$)/.test(path);
}

/** `/sign-in?redirect_url=<path, URL-encoded>`, or plain `/sign-in` when the path is not a safe same-origin path. */
export function signInHref(returnPath: unknown): string {
  const p = safeReturnPath(returnPath);
  return p ? `/sign-in?redirect_url=${encodeURIComponent(p)}` : "/sign-in";
}

/**
 * The message and link for a 401, or for a 403 whose parsed JSON body is the no-organisation error; null otherwise.
 * `returnPath` is the current path and query.
 */
export function sessionProblem(status: number, returnPath: unknown, body?: unknown): SessionProblem | null {
  if (status === 401) {
    return { status, message: "Your session has expired. Sign in again to continue.", href: signInHref(returnPath), linkLabel: "Sign in again" };
  }
  if (status === 403 && (body as { error?: unknown } | null | undefined)?.error === NO_ACTIVE_ORG_ERROR) {
    const p = safeReturnPath(returnPath);
    const href = p && !isAuthFlowPath(p) ? `/onboarding?redirect_url=${encodeURIComponent(p)}` : "/onboarding";
    return { status, message: "No organisation is selected.", href, linkLabel: "Choose an organisation" };
  }
  return null;
}

/** The current path and query in the browser ("/" outside a browser). */
export function currentPath(): string {
  return typeof window === "undefined" ? "/" : window.location.pathname + window.location.search;
}
