// Integration tests: real Postgres, Neo4j, Qdrant and signing sidecar. Started by scripts/test-integration.sh, not by `npm test`.
import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  test: { environment: "node", include: ["tests/integration/**/*.itest.ts"], testTimeout: 60000, hookTimeout: 60000, fileParallelism: false },
});
