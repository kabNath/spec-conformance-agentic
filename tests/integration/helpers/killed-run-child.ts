// Child process of tests/integration/run-recovery.itest.ts: plays a run that has committed its expected manifest and stored
// one verdict, then beats until the test kills it with SIGKILL (no handler can run: nothing is recorded at exit).
//   node --import tsx killed-run-child.ts <runId> <orgId>
import { randomUUID } from "node:crypto";
import { prisma } from "../../../lib/clients/prisma";
import { heartbeat, type RunProgress } from "../../../lib/run-recovery";

const [runId, orgId] = process.argv.slice(2);
const expected = { committed: true, manifestSha256: "cd".repeat(32), itemCount: 3 };

(async () => {
  await heartbeat(prisma, runId, { stage: "committed", rowsStored: 0, itemsExtracted: 3, expected });
  await prisma.evaluatedRequirement.create({ data: {
    id: randomUUID(), runId, orgId, requirement: "The terminal shall start timer T901 (stored before the kill).", source: {}, citations: [],
    verdict: "conformant", confidence: 0.9, verifier: {}, review: { required: false },
  } });
  const progress: RunProgress = { stage: "assessing", rowsStored: 1, itemsExtracted: 3, expected };
  await heartbeat(prisma, runId, progress);
  process.stdout.write("READY\n");
  setInterval(() => { void heartbeat(prisma, runId); }, 200);
})().catch((e) => { console.error(e); process.exit(1); });
