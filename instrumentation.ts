// Runs once when the Next.js server starts (Node runtime only; nothing here is loaded in the edge runtime).
//   1. In production, an outbound connection to a public host without TLS is refused before any request is served
//      (lib/transport-policy.ts): the server does not start with such a configuration.
//   2. Runs left `running` by a process that stopped (the previous machine, a crash) are marked `interrupted`
//      (lib/run-recovery.ts). In the background, and a failure is only logged: the same sweep runs again on every read.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { assertTransportAll } = await import("./lib/transport-policy");
  assertTransportAll();
  if (!process.env.DATABASE_URL) return;
  void (async () => {
    const [{ prisma }, { recoverStaleRuns }] = await Promise.all([import("./lib/clients/prisma"), import("./lib/run-recovery")]);
    await recoverStaleRuns(prisma);
  })().catch((e) => console.error("[runs] the start-up sweep of stale runs failed:", e));
}
