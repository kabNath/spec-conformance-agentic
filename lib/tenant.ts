// Tenant scoping — replaces Supabase RLS. With Clerk, the active organization id
// is the tenant. EVERY data-access call must go through orgId from here.
import { auth } from "@clerk/nextjs/server";
import { headers } from "next/headers";
import { demoEnabled, DEMO_ORG_ID, DEMO_USER_ID } from "./demo";
import { TenantError } from "./tenant-error";
import { NO_ACTIVE_ORG_ERROR } from "./session-problem";

export { TenantError } from "./tenant-error";

// Throws a TenantError (401 signed out, 403 no active organisation): API route handlers turn it into that status
// with tenantErrorResponse() instead of a 500.
export async function requireOrg(): Promise<{ orgId: string; userId: string }> {
  // Local demo mode: one fixed demo organisation, never a real tenant (lib/demo.ts).
  if (demoEnabled(process.env, (await headers()).get("host"))) return { orgId: DEMO_ORG_ID, userId: DEMO_USER_ID };
  const { orgId, userId } = await auth();
  if (!userId) throw new TenantError(401, "Unauthenticated");
  if (!orgId) throw new TenantError(403, NO_ACTIVE_ORG_ERROR);
  return { orgId, userId };
}
