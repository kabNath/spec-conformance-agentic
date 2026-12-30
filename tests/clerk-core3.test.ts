// Clerk Core 3 (@clerk/nextjs 7): a development instance reports Core 2 SDKs as outdated on the sign-in page. These checks
// fail if the dependency falls back to Core 2 or if a prop that Core 3 removed comes back (docs/CLERK_NEXT16_VALIDATION.md §1).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const major = (v: string) => Number(v.replace(/^[^\d]*/, "").split(".")[0]);

describe("Clerk Core 3", () => {
  it("package.json asks for @clerk/nextjs 7 or later, and that is what is installed", () => {
    const pkg = JSON.parse(read("package.json"));
    expect(major(pkg.dependencies["@clerk/nextjs"])).toBeGreaterThanOrEqual(7);
    const installed = JSON.parse(read("node_modules/@clerk/nextjs/package.json")).version as string;
    expect(major(installed)).toBeGreaterThanOrEqual(7);
    expect(pkg.dependencies["@clerk/clerk-react"]).toBeUndefined();   // renamed @clerk/react in Core 3
    expect(pkg.dependencies["@clerk/types"]).toBeUndefined();
  });
  it("<ClerkProvider> is inside <body>, and carries afterSignOutUrl", () => {
    const layout = read("app/layout.tsx");
    expect(layout).toMatch(/<html[^>]*>\s*<body>\s*<ClerkProvider afterSignOutUrl="\/">[\s\S]*<\/ClerkProvider>\s*<\/body>\s*<\/html>/);
    expect(layout).not.toMatch(/<ClerkProvider[^>]*>\s*<html/);
  });
  it("no prop removed in Core 3 is used", () => {
    const files = ["components/Sidebar.tsx", "app/sign-in/[[...sign-in]]/page.tsx", "app/sign-up/[[...sign-up]]/page.tsx",
      "app/onboarding/page.tsx", "lib/onboarding.ts", "app/layout.tsx"];
    for (const f of files) {
      const src = read(f);
      expect(src, f).not.toMatch(/afterSignInUrl|afterSignUpUrl|afterSwitchOrganizationUrl|\bhideSlug\b|<SignedIn|<SignedOut|<Protect\b/);
      expect(src, f).not.toMatch(/<UserButton[^>]*afterSignOutUrl/);
    }
    expect(read("app/sign-up/[[...sign-up]]/page.tsx")).toMatch(/<SignUp fallbackRedirectUrl="\/onboarding" \/>/);
  });
});
