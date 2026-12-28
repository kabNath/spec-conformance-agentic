// Interrupted runs on REAL Postgres: a process is killed in the middle of a run (SIGKILL: it records nothing at exit), and the
// sweep marks its run `interrupted`, keeps the verdict it had stored, labels it partial and says the completion manifest was
// never sent. Also: a stale row inserted directly, concurrent sweeps, and the read paths (API, export) that run the sweep.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const tenant = vi.hoisted(() => ({ orgId: "" }));
vi.mock("../../lib/tenant", () => ({ requireOrg: async () => ({ orgId: tenant.orgId, userId: "user_it" }) }));

const tag = Date.now().toString(36);
const ORG = `org_it_rec_${tag}`, OTHER = `org_it_rec_b_${tag}`;
let prisma: typeof import("../../lib/clients/prisma")["prisma"];
let rec: typeof import("../../lib/run-recovery");

beforeAll(async () => {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set: run scripts/test-integration.sh");
  ({ prisma } = await import("../../lib/clients/prisma"));
  rec = await import("../../lib/run-recovery");
  tenant.orgId = ORG;
  await prisma.organization.createMany({ data: [{ id: ORG, name: ORG }, { id: OTHER, name: OTHER }] });
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterAll(async () => {
  await prisma?.organization.deleteMany({ where: { id: { in: [ORG, OTHER] } } });
  await prisma?.$disconnect();
});

const newRun = (over: Record<string, unknown> = {}) => prisma.conformanceRun.create({ data: { orgId: ORG, name: "it recovery", status: "running", heartbeatAt: new Date(), ...over } });

describe("a run whose process is killed", () => {
  it("is marked interrupted after the stale delay, never while its process still beats, with its stored verdict kept as partial", async () => {
    const run = await newRun();
    const child = spawn(process.execPath, ["--import", "tsx", fileURLToPath(new URL("./helpers/killed-run-child.ts", import.meta.url)), run.id, ORG],
      { env: process.env, stdio: ["ignore", "pipe", "inherit"] });
    try {
      await new Promise<void>((ok, fail) => {
        child.stdout!.on("data", (b: Buffer) => { if (b.toString().includes("READY")) ok(); });
        child.on("exit", (code) => fail(new Error(`the child exited early (${code})`)));
        setTimeout(() => fail(new Error("the child did not get ready")), 30_000);
      });
      await new Promise((r) => setTimeout(r, 1500));
      expect(await rec.recoverStaleRuns(prisma, { orgId: ORG, staleMs: 1000 })).toEqual([]); // alive: beats every 200 ms
    } finally {
      child.kill("SIGKILL");
    }
    await new Promise((r) => child.exitCode !== null || child.signalCode ? r(null) : child.on("exit", r));
    expect((await prisma.conformanceRun.findUniqueOrThrow({ where: { id: run.id } })).status).toBe("running"); // nothing recorded at the kill
    await new Promise((r) => setTimeout(r, 1500));

    expect(await rec.recoverStaleRuns(prisma, { orgId: ORG, staleMs: 1000 })).toEqual([run.id]);
    const after = await prisma.conformanceRun.findUniqueOrThrow({ where: { id: run.id }, include: { requirements: true } });
    expect(after.status).toBe("interrupted");
    expect(after.completedAt).not.toBeNull();
    expect(after.requirements).toHaveLength(1);
    const s = after.summary as { total: number; conformant: number; partial: boolean; interrupted: { itemsExtracted: number; stage: string };
      accounting: { expected: { committed: boolean }; completion: { committed: boolean; unavailable: string } } };
    expect(s).toMatchObject({ total: 1, conformant: 1, partial: true, interrupted: { itemsExtracted: 3, stage: "assessing" } });
    expect(s.accounting.expected.committed).toBe(true);
    expect(s.accounting.completion).toMatchObject({ committed: false });
    expect(s.accounting.completion.unavailable).toContain("interrupted before the application sent its completion manifest");

    // Terminal: a late heartbeat (a process that was only frozen) does not bring it back, and a second sweep changes nothing.
    expect(await rec.heartbeat(prisma, run.id)).toBe(false);
    expect(await rec.recoverStaleRuns(prisma, { orgId: ORG, staleMs: 1000 })).toEqual([]);
    expect((await prisma.conformanceRun.findUniqueOrThrow({ where: { id: run.id } })).summary).toEqual(after.summary);
  }, 60_000);
});

describe("the sweep on real Postgres", () => {
  it("concurrent sweeps mark a stale run exactly once", async () => {
    const old = new Date(Date.now() - 3_600_000);
    const ids = await Promise.all([1, 2, 3].map(async () => (await newRun({ heartbeatAt: old })).id));
    const results = await Promise.all(Array.from({ length: 6 }, () => rec.recoverStaleRuns(prisma, { orgId: ORG, staleMs: 600_000 })));
    expect(results.flat().sort()).toEqual([...ids].sort());
    const runs = await prisma.conformanceRun.findMany({ where: { id: { in: ids } } });
    expect(runs.every((r) => r.status === "interrupted")).toBe(true);
  });
  it("a sweep scoped to an organisation does not touch another's runs; RUN_STALE_AFTER_SECONDS is the default delay", async () => {
    const theirs = await prisma.conformanceRun.create({ data: { orgId: OTHER, name: "b", status: "running", heartbeatAt: new Date(Date.now() - 3_600_000) } });
    const recent = await newRun({ heartbeatAt: new Date(Date.now() - 120_000) });
    vi.stubEnv("RUN_STALE_AFTER_SECONDS", "600");
    try { expect(await rec.recoverStaleRuns(prisma, { orgId: ORG })).toEqual([]); } finally { vi.unstubAllEnvs(); }
    expect((await prisma.conformanceRun.findUniqueOrThrow({ where: { id: theirs.id } })).status).toBe("running");
    expect((await prisma.conformanceRun.findUniqueOrThrow({ where: { id: recent.id } })).status).toBe("running");
    await prisma.conformanceRun.update({ where: { id: recent.id }, data: { status: "complete" } });
    await prisma.conformanceRun.delete({ where: { id: theirs.id } });
  });
  it("the run API and the export run the sweep: a stale row is read as interrupted and partial, its verdicts visible", async () => {
    const run = await newRun({ heartbeatAt: null, createdAt: new Date(Date.now() - 7_200_000), progress: { stage: "extracted", rowsStored: 0, itemsExtracted: 2 } });
    const { GET } = await import("../../app/api/runs/[id]/route");
    const res = await GET(new Request("http://t/x"), { params: Promise.resolve({ id: run.id }) });
    const body = await res.json();
    expect(body).toMatchObject({ run: { status: "interrupted" }, partial: true, requirements: [] });
    expect(body.run.summary.accounting.expected.unavailable).toContain("stage: extracted");

    const done = await newRun({ status: "complete" });
    const r2 = await GET(new Request("http://t/x"), { params: Promise.resolve({ id: done.id }) });
    expect((await r2.json()).partial).toBe(false);

    const { GET: exportGet } = await import("../../app/api/runs/[id]/export/route");
    const x = await exportGet(new Request("http://t/x"), { params: Promise.resolve({ id: run.id }) });
    expect(x.status).toBe(200);
    const readXlsxFile = (await import("read-excel-file/node")).default;
    const sheets = await readXlsxFile(Buffer.from(await x.arrayBuffer()));
    const info = sheets.find((s: { sheet: string }) => s.sheet === "Run")!;
    const cells = info.data.flat().map(String).join(" | ");
    expect(cells).toContain("interrupted");
    expect(cells).toContain("Partial results");
  });
});
