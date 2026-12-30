import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { OrganizationList } from "@clerk/nextjs";
import Link from "next/link";
import { headers } from "next/headers";
import { demoEnabled } from "@/lib/demo";
import { onboardingView, organizationListProps } from "@/lib/onboarding";

// Create an organisation, or select one the user is already a member of (lib/onboarding.ts explains why this cannot
// reach another tenant).
export default async function Onboarding({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const demo = demoEnabled(process.env, (await headers()).get("host"));
  const session = demo ? { userId: "demo", orgId: "demo" } : await auth();
  const view = onboardingView(session, (await searchParams).redirect_url);
  if (view.kind === "sign-in") redirect("/sign-in");
  if (view.kind === "continue") redirect(view.target); // a safe same-origin path or /dashboard (lib/onboarding.ts)
  if (view.kind === "ready") {
    // already has an active org → skip to the app
    return (
      <div className="max-w-3xl mx-auto py-10 text-center space-y-4">
        <h1 className="font-serif text-3xl font-bold">You're set up</h1>
        <p className="text-mut">Your organization is active.</p>
        <Link href="/runs/new" className="btn-accent">Run your first check →</Link>
      </div>
    );
  }
  return (
    <div className="max-w-xl mx-auto py-10 space-y-6">
      <header className="text-center">
        <h1 className="font-serif text-3xl font-bold">Choose or create your organization</h1>
        <p className="text-mut mt-2">Only the organizations you are a member of are listed.</p>
        <div className="label-mono mt-2">Your org is your tenant — its data is isolated from everyone else</div>
      </header>
      <div className="grid place-items-center"><OrganizationList {...organizationListProps(view.target)} /></div>
    </div>
  );
}
