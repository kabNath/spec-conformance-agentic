// Against the owner's real Clerk development instance and the seeded data of scripts/clerk-check.sh (not run in CI: it needs
// the instance's keys). Items refer to docs/CLERK_NEXT16_VALIDATION.md §5.4. Run: bash scripts/clerk-check.sh e2e
import { test, expect } from "@playwright/test";
import { signIn, setOrg, signOut, call, dropSession, world, deleteTempOrg, findOrgByName } from "./helpers.mjs";
import { setupClerkTestingToken } from "@clerk/testing/playwright";
import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
const RUN1 = "/runs/clerk-check-run-org1", API1 = "/api/runs/clerk-check-run-org1";
const EV = "test-results/clerk-live/evidence.json";
const note = (k, v) => { mkdirSync("test-results/clerk-live", { recursive: true }); const ev = existsSync(EV) ? JSON.parse(readFileSync(EV, "utf8")) : {};
  ev[k] = { v, at: new Date().toISOString(), base: process.env.BASE_URL ?? "http://localhost:3000" }; writeFileSync(EV, JSON.stringify(ev, null, 1)); };
const exportBtn = (p) => p.getByRole("button", { name: /Export \.xlsx|Exporting/ });

test("item 1: signed out, protected page goes to /sign-in, widget renders", async ({ page }) => {
  await setupClerkTestingToken({ page });
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/sign-in/);
  await expect(page.locator(".cl-signIn-root, .cl-rootBox").first()).toBeVisible({ timeout: 30_000 });
  const r = await call(page, API1); expect(r[0]).toBe(401); expect(r[2]).toBe('{"error":"Unauthenticated"}'); note("1", { url: page.url().replace(/\?.*/, ""), api: r[0] });
});

test("item 2 (adapted): A with no active organisation is sent to /onboarding; list = Org1+Org2, no Org3, no personal", async ({ page }) => {
  await signIn(page, "A", null);
  for (const p of ["/dashboard", "/runs/new"]) { await page.goto(p); await expect(page).toHaveURL(/\/onboarding/); }
  await expect(page.getByRole("heading", { name: "Choose or create your organization" })).toBeVisible();
  const list = page.locator(".cl-organizationList-root, .cl-rootBox").first(); await expect(list).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Org1", { exact: true })).toBeVisible(); await expect(page.getByText("Org2", { exact: true })).toBeVisible();
  await expect(page.getByText("Org3", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/Personal account/i)).toHaveCount(0);
  await expect(page.getByText(/Create organization/i).first()).toBeVisible();
  const r = await call(page, "/api/runs/x"); expect(r[0]).toBe(403); expect(r[2]).toBe('{"error":"No active organization selected"}');
  note("2", { onboarding: true, api: r });
});

test("item 3 (adapted): B creates an organisation from /onboarding and lands on the page asked for; it is then deleted", async ({ page }) => {
  const name = `E2E temp ${Date.now()}`;
  try {
    await signIn(page, "B", null); await page.goto("/runs/new"); await expect(page).toHaveURL(/\/onboarding\?redirect_url=%2Fruns%2Fnew/);
    await page.getByRole("button", { name: "Create organization" }).click();
    await page.getByLabel(/^Name/).fill(name);
    await page.getByRole("button", { name: /^Create organization$/ }).last().click();
    const skip = page.getByRole("button", { name: /^Skip$/ });
    if (await skip.isVisible({ timeout: 5_000 }).catch(() => false)) await skip.click();
    await expect(page).toHaveURL(/\/runs\/new$/, { timeout: 30_000 });
    const org = await findOrgByName(name); expect(org).toBeTruthy();
    expect(await page.evaluate(() => window.Clerk.organization?.id)).toBe(org.id);
    await page.goto("/dashboard"); await expect(page.getByText("Clerk check Org2")).toHaveCount(0); await expect(page.getByText("Clerk check Org1")).toHaveCount(0);
    expect((await call(page, API1))[0]).toBe(404);
    note("3", { created: true, landed: "/runs/new", newOrgSeesNoRun: true });
  } finally { const org = await findOrgByName(name); if (org) await deleteTempOrg(org.id, org.name); }
});

test("item 4: run page, navigator for each row, xlsx export by click and keyboard", async ({ page }) => {
  await signIn(page, "A", "Org1");
  await page.goto(RUN1); await expect(page).toHaveURL(new RegExp(RUN1));
  const rows = page.locator("tbody tr"); await expect(rows).toHaveCount(2);
  for (let i = 0; i < 2; i++) { await rows.nth(i).click(); await expect(page.getByText(/there is no evidence to show/)).toBeVisible(); await expect(page.locator("main [role=alert], [role=region] [role=alert]")).toHaveCount(0); }
  const [d1] = await Promise.all([page.waitForEvent("download"), exportBtn(page).click()]);
  expect(d1.suggestedFilename()).toBe("Clerk_check_Org1_conformance.xlsx"); await d1.saveAs("test-results/clerk-live/export-click.xlsx");
  await exportBtn(page).focus(); const [d2] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Enter")]);
  await d2.saveAs("test-results/clerk-live/export-keyboard.xlsx"); note("4", { file: d1.suggestedFilename() });
});

test("item 5: session refresh after > 2 minutes", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, "A", "Org1"); await page.goto(RUN1);
  await page.waitForTimeout(130_000);
  const [d] = await Promise.all([page.waitForEvent("download"), exportBtn(page).click()]); expect(d.suggestedFilename()).toMatch(/\.xlsx$/);
  await page.locator("tbody tr").nth(1).click(); await expect(page.getByText(/there is no evidence to show/)).toBeVisible();
  expect(page.url()).toContain(RUN1); note("5", { refreshed: true });
});

test("item 6: expired session, export shows the notice; API 401 JSON; link returns to the run", async ({ page }) => {
  await signIn(page, "A", "Org1"); await page.goto(RUN1); await expect(page.locator("tbody tr")).toHaveCount(2);
  await dropSession(page); await exportBtn(page).click();
  const link = page.getByRole("link", { name: "Sign in again" }); await expect(link).toBeVisible();
  await expect(page.getByText("Your session has expired. Sign in again to continue.")).toBeVisible();
  expect(await link.getAttribute("href")).toBe("/sign-in?redirect_url=%2Fruns%2Fclerk-check-run-org1");
  await dropSession(page); const r = await call(page, API1 + "/export"); expect(r.slice(0, 1).concat(r[2])).toEqual([401, '{"error":"Unauthenticated"}']);
  await link.click(); await expect(page).toHaveURL(new RegExp(RUN1 + "$"), { timeout: 30_000 }); note("6", { notice: true, api: r[0], back: page.url().replace(/^https?:\/\/[^/]+/, "") });
});

test("item 7: expired session, evidence and new run", async ({ page }) => {
  await signIn(page, "A", "Org1"); await page.goto(RUN1); await expect(page.locator("tbody tr")).toHaveCount(2);
  await dropSession(page); await page.locator("tbody tr").nth(1).click();
  const l = page.getByRole("link", { name: "Sign in again" }); await expect(l).toBeVisible(); await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  expect(await l.getAttribute("href")).toBe("/sign-in?redirect_url=%2Fruns%2Fclerk-check-run-org1");
  await page.goto("/runs/new"); const inputs = page.locator('input[type="file"]');
  const n = await inputs.count(); for (let i = 0; i < n; i++) await inputs.nth(i).setInputFiles({ name: `f${i}.txt`, mimeType: "text/plain", buffer: Buffer.from("The device shall log every access.\n") });
  const posts = []; page.on("response", (r) => { if (r.url().endsWith("/api/runs") && r.request().method() === "POST") posts.push(r.status()); });
  await dropSession(page); await page.getByRole("button", { name: /Run conformance check/ }).click();
  const l2 = page.getByRole("link", { name: "Sign in again" }); await expect(l2).toBeVisible();
  expect(await l2.getAttribute("href")).toBe("/sign-in?redirect_url=%2Fruns%2Fnew"); expect(posts).toEqual([401]); note("7", { posts });
});

test("item 8: sign-out in another tab", async ({ page, context }) => {
  await signIn(page, "A", "Org1"); await page.goto(RUN1);
  const t2 = await context.newPage(); await t2.goto("/dashboard"); await signOut(t2);
  await page.bringToFront(); await page.waitForTimeout(3000);
  let outcome;
  if (/\/sign-in/.test(page.url())) outcome = "tab 1 moved to /sign-in by itself";
  else { await exportBtn(page).click(); await page.waitForTimeout(3000);
    outcome = /\/sign-in/.test(page.url()) ? "moved to /sign-in on click" : (await page.getByText("Your session has expired").isVisible()) ? "expired-session notice" : "OTHER"; }
  expect(outcome).not.toBe("OTHER"); expect(await page.content()).not.toContain('{"error"'); note("8", { outcome });
});

test("item 9: no active organisation, choose an existing one, back to the run", async ({ page }) => {
  await signIn(page, "A", "Org1"); await page.goto(RUN1); await expect(page.locator("tbody tr")).toHaveCount(2);
  await setOrg(page, null); await page.waitForTimeout(3000);
  let mode;
  if (/\/onboarding/.test(page.url())) mode = "moved to /onboarding by itself";
  else { await exportBtn(page).click(); const l = page.getByRole("link", { name: "Choose an organisation" }); await expect(l).toBeVisible();
    expect(await l.getAttribute("href")).toBe("/onboarding?redirect_url=%2Fruns%2Fclerk-check-run-org1"); mode = "notice"; }
  const r = await call(page, API1); expect([r[0], r[2]]).toEqual([403, '{"error":"No active organization selected"}']);
  if (mode === "notice") await page.getByRole("link", { name: "Choose an organisation" }).click();
  await expect(page.getByText("Org1", { exact: true })).toBeVisible({ timeout: 30_000 }); await expect(page.getByText("Org3", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: /Org1$/ }).click();
  await expect(page).toHaveURL(new RegExp(RUN1 + "$"), { timeout: 30_000 }); await expect(page.locator("tbody tr")).toHaveCount(2); note("9", { mode, api: r[0] });
});

test("item 9b: Org3 (not a member) cannot be activated; //evil redirect stays on site", async ({ page }) => {
  const w = await world(); await signIn(page, "A", "Org1"); await page.goto("/dashboard"); await page.waitForFunction(() => window.Clerk?.loaded === true);
  const res = await page.evaluate(async (id) => window.Clerk.setActive({ organization: id }).then(() => "activated", (e) => "refused: " + (e.errors?.[0]?.code ?? e.message)), w.Org3);
  const cur = await page.evaluate(() => window.Clerk.organization?.id);
  const st = (await call(page, API1))[0];
  expect(res).toMatch(/^refused/); expect(cur).toBe(w.Org1); expect(st).toBe(200);
  await setOrg(page, null); await page.goto("/onboarding?redirect_url=//evil.example/x");
  await page.getByRole("button", { name: /Org1$/ }).click(); await page.waitForURL(/\/dashboard/, { timeout: 30_000 });
  expect(new URL(page.url()).host).toBe(new URL(page.context()._options?.baseURL ?? "http://localhost:3000").host);
  note("9b", { setActive: res.replace(/[A-Za-z0-9_]{20,}/g, "…"), orgUnchanged: cur === w.Org1, api: st, landed: new URL(page.url()).pathname });
});

test("item 10: switch to Org2: Org1 data invisible, 404s; back to Org1", async ({ page }) => {
  await signIn(page, "A", "Org2"); await page.goto("/dashboard");
  await expect(page.getByText("Clerk check Org2")).toBeVisible(); await expect(page.getByText("Clerk check Org1")).toHaveCount(0);
  await page.goto(RUN1); await expect(page).toHaveURL(/\/dashboard/);
  const a = (await call(page, API1 + "/export"))[0], b = (await call(page, API1 + "/evidence/clerk-check-row-org1"))[0], c = (await call(page, API1))[0];
  expect([a, b, c]).toEqual([404, 404, 404]);
  await setOrg(page, (await world()).Org1); await page.goto("/dashboard"); await expect(page.getByText("Clerk check Org1")).toBeVisible(); note("10", [a, b, c]);
});

test("item 11: user B (Org2, Org3) never sees Org1", async ({ page }) => {
  for (const org of ["Org2", "Org3"]) {
    await signIn(page, "B", org); await page.goto(RUN1); await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText("Clerk check Org1")).toHaveCount(0);
    const s = [];
    for (const u of [API1 + "/export", API1 + "/evidence/clerk-check-row-org1", API1, API1 + "/evidence/clerk-check-row-org1-b"]) s.push((await call(page, u))[0]);
    expect(s).toEqual([404, 404, 404, 404]); note("11-" + org, s);
    await signOut(page);
  }
});

test("item 12: sign out; protected page and API refuse; back + reload show nothing", async ({ page }) => {
  await signIn(page, "A", "Org1"); await page.goto(RUN1); await expect(page.locator("tbody tr")).toHaveCount(2);
  await signOut(page);
  await page.goto("/dashboard"); await expect(page).toHaveURL(/\/sign-in/);
  const r = await call(page, API1); expect(r).toEqual([401, null, '{"error":"Unauthenticated"}']);
  await page.goBack(); await page.reload(); await expect(page.getByText("Clerk check Org1")).toHaveCount(0);
  expect(new URL(page.url()).pathname).toMatch(/^\/$|^\/sign-in/);   // a public page
  note("12", { api: r[0], after: new URL(page.url()).pathname });
});
