// Browser tests of the evidence navigator (A4). See docs/EVIDENCE_NAVIGATOR.md, "Browser tests".
// They run against a test-only harness (tests/browser/harness/server.ts) on 127.0.0.1: no Clerk, no database, no network.
import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.BROWSER_TEST_PORT ?? 4317);

export default defineConfig({
  testDir: "tests/browser",
  testMatch: "**/*.spec.ts",
  outputDir: "test-results/browser",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,                       // a flaky test must show up as a failure, not be retried into a pass
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],
  use: { baseURL: `http://127.0.0.1:${port}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npx tsx tests/browser/harness/server.ts",
    env: { PORT: String(port) },
    url: `http://127.0.0.1:${port}/healthz`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
