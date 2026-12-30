// Real-Clerk checks (docs/CLERK_NEXT16_VALIDATION.md §5.5): run by `bash scripts/clerk-check.sh e2e`, never in CI.
import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/clerk-live", testMatch: /.*\.spec\.mjs/, workers: 1, fullyParallel: false, timeout: 240_000, retries: 0,
  globalSetup: "./tests/clerk-live/global-setup.mjs",
  reporter: [["list"], ["json", { outputFile: "test-results/clerk-live/report.json" }]],
  use: { baseURL: process.env.BASE_URL ?? "http://localhost:3000", acceptDownloads: true, trace: "retain-on-failure" },
  outputDir: "test-results/clerk-live/artifacts",
});
