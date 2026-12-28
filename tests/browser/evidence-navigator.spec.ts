// Browser tests of the evidence navigator (A4): the real client component and the real readEvidence(), over a synthetic graph.
// Harness: tests/browser/harness/. Run: npm run test:browser
import { test as base, expect, type Page } from "@playwright/test";
import { ancestorPaths, MANY_REFERRERS, EXCERPT } from "./harness/graph";

// Every test fails on a console error or warning, an uncaught exception, or a request that leaves 127.0.0.1.
// `expectedConsole` lists the messages one test provokes on purpose (the browser logs every failed HTTP response).
const test = base.extend<{ expectedConsole: RegExp[]; guard: void }>({
  expectedConsole: [[], { option: true }],
  guard: [async ({ page, expectedConsole }, use) => {
    const problems: string[] = [];
    page.on("console", (m) => {
      if ((m.type() === "error" || m.type() === "warning") && !expectedConsole.some((re) => re.test(m.text()))) problems.push(`console.${m.type()}: ${m.text()}`);
    });
    page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
    await page.route("**/*", (route) => {
      const host = new URL(route.request().url()).hostname;
      if (host === "127.0.0.1") return route.continue();
      problems.push(`external request blocked: ${route.request().url()}`);
      return route.abort();
    });
    await use();
    expect(problems, "console errors, page errors or external requests").toEqual([]);
  }, { auto: true }],
});

const navigator = (page: Page) => page.getByRole("region", { name: "Evidence navigator" });
/** The title of the clause on view ("§5.3.3 Session set-up"). */
const heading = (page: Page) => navigator(page).getByRole("heading", { level: 3, name: /^§/ });
const parents = (page: Page) => navigator(page).getByRole("navigation", { name: "Parent clauses" });
/** The list under a "Refers to" / "Referred to by" / "Sub-clauses" heading. */
const list = (page: Page, title: string) => navigator(page).locator("div", { has: page.getByRole("heading", { level: 4, name: new RegExp(`^${title} \\(`) }) }).last();
const open = async (page: Page, row: string, first: RegExp) => { await page.goto(`/?row=${row}`); await expect(heading(page)).toHaveText(first); };

test("renders the cited clause with the quoted sentence and its state", async ({ page }) => {
  await open(page, "row-cited", /^§5\.3\.3 Session set-up$/);
  const nav = navigator(page);
  await expect(nav.getByText("text unchanged", { exact: true })).toBeVisible();
  await expect(nav.getByText("cited by this verdict", { exact: false }).first()).toBeVisible();
  const text = nav.getByRole("region", { name: "Text of clause 5.3.3" });
  await expect(text.locator("mark")).toHaveCount(1);
  await expect(text.locator("mark")).toHaveText(EXCERPT);
  await expect(nav.getByText("The dimmed part was not shown to the assessor.")).toBeVisible();
  await expect(text.locator("span.opacity-50")).toHaveText("Tail sentence not read.");
  // the search record, in order
  await expect(nav.getByRole("heading", { name: "How the clause was found" })).toBeVisible();
  await expect(nav.locator("ol > li")).toHaveText([/^Vector index proposed §5\.3\.3, §5\.4\.$/, /^Opened §5\.3 \(not among the clauses it was offered\)\.$/, /^Selected §5\.3\.3\.$/]);
});

test("a changed clause is flagged and the judged text is shown; no citation says so", async ({ page }) => {
  await open(page, "row-changed", /^§5\.3\.3 Session set-up$/);
  await expect(navigator(page).getByText("text changed", { exact: true })).toBeVisible();
  await expect(navigator(page).getByText("The text that was judged, now different.")).toBeVisible();
  await expect(navigator(page).locator("mark")).toHaveCount(0);
  await page.goto("/?row=row-none");
  await expect(navigator(page).getByText(/no evidence to show/)).toBeVisible();
});

test("neighbour and parent links navigate; Back and Start return", async ({ page }) => {
  await open(page, "row-cited", /^§5\.3\.3 /);
  // two XREF paths to 5.3.5 give one entry
  await expect(list(page, "Refers to").getByRole("button")).toHaveText(["§5.3.5 Session update"]);
  await expect(list(page, "Referred to by").getByRole("button")).toHaveText(["§5.3.5 Session update", "§5.4 Release"]);
  await expect(parents(page).getByRole("button")).toHaveText(["§5", "§5.3"]);

  await list(page, "Refers to").getByRole("button", { name: "§5.3.5 Session update" }).click();
  await expect(heading(page)).toHaveText("§5.3.5 Session update");
  await expect(navigator(page).getByText("not cited by this verdict: shown for context only")).toBeVisible();
  await expect(navigator(page).getByText("text unchanged", { exact: true })).toBeVisible();  // the cited clause's state stays visible
  await expect(navigator(page).locator("mark")).toHaveCount(0);

  await parents(page).getByRole("button", { name: "§5.3", exact: true }).click();
  await expect(heading(page)).toHaveText("§5.3 Session");
  await expect(list(page, "Sub-clauses").getByRole("button")).toHaveText(["§5.3.3 Session set-up", "§5.3.5 Session update"]);

  await navigator(page).getByRole("button", { name: "← Back" }).click();
  await expect(heading(page)).toHaveText("§5.3.5 Session update");
  await parents(page).getByRole("button", { name: "§5.3", exact: true }).click();
  await expect(heading(page)).toHaveText("§5.3 Session");
  await navigator(page).getByRole("button", { name: "Start" }).click();
  await expect(heading(page)).toHaveText("§5.3.3 Session set-up");
  await expect(navigator(page).getByRole("button", { name: "← Back" })).toHaveCount(0);
});

test("a cycle in the graph: no clause is its own ancestor or neighbour, and browsing it terminates", async ({ page }) => {
  // precondition: the synthetic graph really has the cycle (the raw walk reaches 9.1.1 from itself)
  const raw = ancestorPaths("9.1.1").map((r) => r.clause);
  expect(raw).toContain("9.1.1");

  await open(page, "row-cycle", /^§9\.1\.1 Cycle child$/);
  await expect(parents(page).getByRole("button")).toHaveText(["§9", "§9.1"]);
  await expect(list(page, "Sub-clauses").getByRole("button")).toHaveText(["§9.1 Cycle parent"]);
  await expect(list(page, "Refers to")).toContainText("no reference to another clause");   // the self-reference is dropped

  for (let i = 0; i < 3; i++) {   // walk round the cycle: each step answers and renders once
    await parents(page).getByRole("button", { name: "§9.1", exact: true }).click();
    await expect(heading(page)).toHaveText("§9.1 Cycle parent");
    await expect(parents(page).getByRole("button")).toHaveText(["§9", "§9.1.1"]);
    await list(page, "Sub-clauses").getByRole("button", { name: "§9.1.1 Cycle child" }).click();
    await expect(heading(page)).toHaveText("§9.1.1 Cycle child");
    await expect(parents(page).getByRole("button")).toHaveText(["§9", "§9.1"]);
  }
});

test(`the ${MANY_REFERRERS - 200} entries over the limit are counted, not listed`, async ({ page }) => {
  await open(page, "row-many", /^§3\.1 Definitions$/);
  const refs = list(page, "Referred to by");
  await expect(refs.getByRole("heading", { level: 4 })).toHaveText(`Referred to by (${MANY_REFERRERS})`);
  await expect(refs.getByRole("listitem")).toHaveCount(200);
  await expect(refs.getByRole("button").first()).toHaveText("§20.1 Referrer 1");
  await expect(refs.getByRole("button").last()).toHaveText("§20.200 Referrer 200");   // section order, not string order
  await expect(refs.getByText(`${MANY_REFERRERS - 200} more not listed: only the first 200, in section order, are shown.`)).toBeVisible();
  await expect(list(page, "Sub-clauses").getByText(/more not listed/)).toHaveCount(0);
});

test("keyboard: every control is reachable with Tab, in reading order, with a visible focus; Enter and Space open a clause", async ({ page }) => {
  await open(page, "row-cited", /^§5\.3\.3 /);
  const stops: { name: string; visible: boolean }[] = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    stops.push(await page.evaluate(() => {
      const e = document.activeElement as HTMLElement;
      const s = getComputedStyle(e);
      return { name: e === document.body ? "<body>" : e.getAttribute("aria-label") ?? e.textContent?.trim() ?? "",
        visible: s.textDecorationLine.includes("underline") || (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) };
    }));
  }
  expect(stops.map((s) => s.name)).toEqual([
    "§5", "§5.3",                                                        // parent clauses
    "Text of clause 5.3.3",                                              // the scrollable clause text
    "§5.3.5 Session update", "§5.3.5 Session update", "§5.4 Release",    // refers to, referred to by
    "§5.3.3.1 Set-up timer",                                             // sub-clauses
    "§5.3.3", "§5.4", "§5.3", "§5.3.3",                                  // the search record
    "<body>",                                                            // and out of the page
  ]);
  expect(stops.slice(0, 11).filter((s) => !s.visible).map((s) => s.name), "stops without a visible focus").toEqual([]);

  // Enter on "Refers to §5.3.5"
  await list(page, "Refers to").getByRole("button").focus();
  await page.keyboard.press("Enter");
  await expect(heading(page)).toHaveText("§5.3.5 Session update");
  // Space on Back
  await navigator(page).getByRole("button", { name: "← Back" }).focus();
  await page.keyboard.press("Space");
  await expect(heading(page)).toHaveText("§5.3.3 Session set-up");
});

test("controls and landmarks have accessible names", async ({ page }) => {
  await open(page, "row-cited", /^§5\.3\.3 /);
  await list(page, "Refers to").getByRole("button").click();   // so that Back exists too
  await parents(page).getByRole("button", { name: "§5.3", exact: true }).click();   // and Start
  await expect(heading(page)).toHaveText("§5.3 Session");
  const buttons = page.getByRole("button");
  const n = await buttons.count();
  expect(n).toBeGreaterThan(4);
  for (let i = 0; i < n; i++) await expect(buttons.nth(i)).toHaveAccessibleName(/\S/);
  await expect(navigator(page).getByRole("button", { name: "← Back" })).toBeVisible();
  await expect(navigator(page).getByRole("button", { name: "Start" })).toBeVisible();
  await expect(parents(page)).toBeVisible();
  await expect(navigator(page).getByRole("region", { name: "Text of clause 5.3" })).toBeVisible();
  // each clause link carries the full id and title as its description
  await expect(parents(page).getByRole("button", { name: "§5", exact: true })).toHaveAttribute("title", "5 Procedures");
});

test.describe("errors", () => {
  test.use({ expectedConsole: [/^Failed to load resource: the server responded with a status of 404 \(Not Found\)$/] });

  test("a failed load is announced and can be retried", async ({ page }) => {
    let calls = 0;
    page.on("request", (r) => { if (r.url().includes("/evidence/row-unknown")) calls++; });
    await page.goto("/?row=row-unknown");
    const alert = navigator(page).getByRole("alert");
    await expect(alert).toContainText("Not found.");
    await expect.poll(() => calls).toBeGreaterThan(0);
    const before = calls;
    await alert.getByRole("button", { name: "Try again" }).click();
    await expect.poll(() => calls).toBe(before + 1);
    await expect(alert).toContainText("Not found.");
  });
});

// An expired session (401) or no active organisation (403): the API keeps its JSON answer; the page shows a readable
// message with a link to sign in again (back to the same page) or to choose an organisation.
test.describe("session expired or no organisation", () => {
  test.use({ expectedConsole: [/^Failed to load resource: the server responded with a status of 40[13] \((Unauthorized|Forbidden)\)$/] });

  test("evidence navigator, 401: the session notice with a working sign-in link back to the page", async ({ page }) => {
    await page.goto("/?row=row-401&x=a%20b");
    const alert = navigator(page).getByRole("alert");
    await expect(alert).toContainText("Your session has expired. Sign in again to continue.");
    await expect(alert.getByRole("button", { name: "Try again" })).toHaveCount(0);
    const link = alert.getByRole("link", { name: "Sign in again" });
    await expect(link).toHaveAttribute("href", `/sign-in?redirect_url=${encodeURIComponent("/?row=row-401&x=a%20b")}`);
    await expect(navigator(page).getByRole("status")).toHaveCount(0);   // no "Loading…" left behind
    await link.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Sign-in stand-in" })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/sign-in");
    expect(new URL(page.url()).searchParams.get("redirect_url")).toBe("/?row=row-401&x=a%20b");
  });

  test("evidence navigator, 403: the notice sends to /onboarding", async ({ page }) => {
    await page.goto("/?row=row-403");
    const alert = navigator(page).getByRole("alert");
    await expect(alert).toContainText("No organisation is selected.");
    await alert.getByRole("link", { name: "Choose an organisation" }).click();
    await expect(page.getByRole("heading", { name: "Onboarding stand-in" })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/onboarding");
    expect(new URL(page.url()).searchParams.get("redirect_url")).toBe("/?row=row-403");
  });

  test("evidence navigator, a 403 for another reason: its own message and Try again, not the organisation notice", async ({ page }) => {
    await page.goto("/?row=row-403-standard");
    const alert = navigator(page).getByRole("alert");
    await expect(alert).toContainText("This organisation has not ingested the standard, so its clauses cannot be shown.");
    await expect(alert.getByRole("button", { name: "Try again" })).toBeVisible();
    await expect(alert.getByRole("link")).toHaveCount(0);
  });

  test("export button, 401 and 403: the notice instead of a download", async ({ page }) => {
    let downloads = 0;
    page.on("download", () => downloads++);
    await page.goto("/?view=export&run=run-401");
    await page.getByRole("button", { name: "Export .xlsx" }).click();
    await expect(page.getByRole("alert")).toContainText("Your session has expired. Sign in again to continue.");
    await expect(page.getByRole("link", { name: "Sign in again" })).toHaveAttribute("href", `/sign-in?redirect_url=${encodeURIComponent("/?view=export&run=run-401")}`);
    await expect(page.getByRole("button", { name: "Export .xlsx" })).toBeEnabled();

    await page.goto("/?view=export&run=run-403");
    await page.getByRole("button", { name: "Export .xlsx" }).click();
    await expect(page.getByRole("link", { name: "Choose an organisation" })).toHaveAttribute("href", `/onboarding?redirect_url=${encodeURIComponent("/?view=export&run=run-403")}`);
    expect(downloads).toBe(0);
  });
});

test.describe("export button", () => {
  test("downloads the file under the name of its Content-Disposition, from the keyboard, with a busy state", async ({ page }) => {
    let release: () => void = () => {};
    const held = new Promise<void>((r) => { release = r; });
    await page.route("**/api/runs/run-ok/export", async (route) => { await held; await route.continue(); });
    await page.goto("/?view=export&run=run-ok");
    await page.getByRole("button", { name: "Export .xlsx" }).focus();
    const download = page.waitForEvent("download");
    await page.keyboard.press("Enter");
    const busy = page.getByRole("button", { name: "Exporting…" });
    await expect(busy).toBeDisabled();
    await expect(busy).toHaveAttribute("aria-busy", "true");
    release();
    const d = await download;
    expect(d.suggestedFilename()).toBe("Synthetic_run_conformance.xlsx");
    const chunks: Buffer[] = [];
    for await (const c of (await d.createReadStream())) chunks.push(c as Buffer);
    expect(Buffer.concat(chunks).toString()).toBe("PK synthetic export bytes");
    await expect(page.getByRole("button", { name: "Export .xlsx" })).toBeEnabled();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test.describe(() => {
    test.use({ expectedConsole: [/^Failed to load resource: the server responded with a status of 500 \(Internal Server Error\)$/] });
    test("another error: a short message, no download", async ({ page }) => {
      await page.goto("/?view=export&run=run-500");
      await page.getByRole("button", { name: "Export .xlsx" }).click();
      await expect(page.getByRole("alert")).toHaveText("The export could not be downloaded (500).");
    });
  });
});
