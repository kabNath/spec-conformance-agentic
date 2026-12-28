// Entry point of the stdio server (bin/conformance-mcp.mjs and `npm run mcp`).
import { createRealDeps } from "./real-deps";
import { runStdio } from "./stdio";
import { assertTransportAll } from "../lib/transport-policy";

// In production, refuse plaintext to a public host before the first tool call (lib/transport-policy.ts).
Promise.resolve().then(() => assertTransportAll()).then(() => runStdio(createRealDeps())).catch((e) => {
  console.error(`[conformance-mcp] ${(e as Error).message}`);
  process.exit(1);
});
