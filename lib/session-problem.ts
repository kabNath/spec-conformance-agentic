// What the UI tells the user when an authenticated API route answers 401 or 403 (middleware.ts, lib/tenant-error.ts).
// The API keeps its JSON 401/403 answers; the client turns them into a message with a way out:
//   401 → the session has expired: sign in again, then come back to the page the user was on;
//   403 → no active organisation: choose one on /onboarding.
// Any other status gives null: the caller keeps its own message.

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

/** `/sign-in?redirect_url=<path, URL-encoded>`, or plain `/sign-in` when the path is not a safe same-origin path. */
export function signInHref(returnPath: unknown): string {
  const p = safeReturnPath(returnPath);
  return p ? `/sign-in?redirect_url=${encodeURIComponent(p)}` : "/sign-in";
}

/** The message and link for a 401 or 403 answer; null for any other status. `returnPath` is the current path and query. */
export function sessionProblem(status: number, returnPath: unknown): SessionProblem | null {
  if (status === 401) {
    return { status, message: "Your session has expired. Sign in again to continue.", href: signInHref(returnPath), linkLabel: "Sign in again" };
  }
  if (status === 403) {
    return { status, message: "No organisation is selected.", href: "/onboarding", linkLabel: "Choose an organisation" };
  }
  return null;
}

/** The current path and query in the browser ("/" outside a browser). */
export function currentPath(): string {
  return typeof window === "undefined" ? "/" : window.location.pathname + window.location.search;
}
