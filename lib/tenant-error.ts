// The typed error of requireOrg() (lib/tenant.ts), kept apart from it so that tests which mock lib/tenant still get it.
import { NextResponse } from "next/server";

export class TenantError extends Error {
  constructor(readonly status: 401 | 403, message: string) {
    super(message);
    this.name = "TenantError";
  }
}

/** For API route handlers: a JSON 401/403 for a TenantError, null for any other error (which the caller rethrows). */
export function tenantErrorResponse(e: unknown): Response | null {
  return e instanceof TenantError ? NextResponse.json({ error: e.message }, { status: e.status }) : null;
}

/** `const t = await tenantOrResponse(requireOrg); if (t instanceof Response) return t;` in an API route handler. */
export async function tenantOrResponse<T>(get: () => Promise<T>): Promise<T | Response> {
  try {
    return await get();
  } catch (e) {
    const r = tenantErrorResponse(e);
    if (r) return r;
    throw e;
  }
}
