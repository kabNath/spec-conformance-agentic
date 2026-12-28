// lib/run-recovery.ts on an in-memory table that applies the same conditions as Postgres would (the integration test runs it
// on real Postgres). A run left `running` by a process that stopped becomes `interrupted`, once, with what it had stored.
import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_STALE_AFTER_SECONDS, heartbeat, heartbeatIntervalMs, interruptedSummary, recoverStaleRuns, staleAfterMs, type RunProgress,
} from "../lib/run-recovery";
import { partialNotice, runIsPartial } from "../lib/conformance-contract";

interface Run { id: string; orgId: string; status: string; heartbeatAt: Date | null; createdAt: Date; progress: unknown; summary?: unknown; completedAt?: Date }
type Where = { id?: string; orgId?: string; status?: string; heartbeatAt?: Date | null; OR?: Where[] } & Record<string, unknown>;

function table(runs: Run[], rows: { runId: string; orgId: string; verdict: string; review: unknown }[] = []) {
  const match = (r: Run, w: Where): boolean => Object.entries(w).every(([k, v]) => {
    if (k === "OR") return (v as Where[]).some((o) => match(r, o));
    const have = (r as unknown as Record<string, unknown>)[k];
    if (v && typeof v === "object" && "lt" in (v as object)) return have instanceof Date && have < (v as { lt: Date }).lt;
    if (v instanceof Date) return have instanceof Date && have.getTime() === v.getTime();
    return have === v;
  });
  const db = {
    conformanceRun: {
      findMany: vi.fn(async ({ where }: { where: Where }) => runs.filter((r) => match(r, where)).map((r) => ({ ...r }))),
      updateMany: vi.fn(async ({ where, data }: { where: Where; data: Partial<Run> }) => {
        const hit = runs.filter((r) => match(r, where));
        for (const r of hit) Object.assign(r, data);
        return { count: hit.length };
      }),
    },
    evaluatedRequirement: { findMany: vi.fn(async ({ where }: { where: { runId: string; orgId: string } }) => rows.filter((x) => x.runId === where.runId && x.orgId === where.orgId)) },
  };
  return db as unknown as Parameters<typeof recoverStaleRuns>[0] & typeof db;
}

const NOW = new Date("2026-12-28T12:00:00Z");
const ago = (s: number) => new Date(NOW.getTime() - s * 1000);
const committed: RunProgress = { stage: "assessing", rowsStored: 2, itemsExtracted: 5, expected: { committed: true, manifestSha256: "ab".repeat(32), itemCount: 5 } };

describe("staleAfterMs", () => {
  it("defaults to 600 s, accepts an integer of at least 60, ignores anything else", () => {
    expect(staleAfterMs({})).toBe(DEFAULT_STALE_AFTER_SECONDS * 1000);
    expect(staleAfterMs({ RUN_STALE_AFTER_SECONDS: "120" })).toBe(120_000);
    for (const bad of ["59", "0", "-5", "1.5", "ten", ""]) expect(staleAfterMs({ RUN_STALE_AFTER_SECONDS: bad })).toBe(600_000);
  });
  it("a live run beats at least four times per stale delay, and at least once a minute", () => {
    expect(heartbeatIntervalMs({ RUN_STALE_AFTER_SECONDS: "120" })).toBe(30_000);
    expect(heartbeatIntervalMs({})).toBe(60_000);
  });
});

describe("recoverStaleRuns", () => {
  it("marks a stale running run interrupted, with its stored verdicts counted and labelled partial", async () => {
    const runs: Run[] = [{ id: "r1", orgId: "o1", status: "running", heartbeatAt: ago(900), createdAt: ago(1000), progress: committed }];
    const db = table(runs, [
      { runId: "r1", orgId: "o1", verdict: "conformant", review: { required: false } },
      { runId: "r1", orgId: "o1", verdict: "gap", review: { required: true } },
      { runId: "r1", orgId: "other", verdict: "gap", review: { required: false } }, // another organisation's row is never counted
    ]);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(await recoverStaleRuns(db, { now: NOW, staleMs: 600_000 })).toEqual(["r1"]);
    expect(runs[0]).toMatchObject({ status: "interrupted", completedAt: NOW });
    expect(runs[0].summary).toMatchObject({ total: 2, conformant: 1, gaps: 0, needsReview: 1, partial: true,
      interrupted: { lastHeartbeatAt: ago(900).toISOString(), staleAfterSeconds: 600, rowsStored: 2, itemsExtracted: 5, stage: "assessing" } });
  });
  it("leaves alone a run with a recent heartbeat, a run that ended, and another organisation's run when scoped", async () => {
    const runs: Run[] = [
      { id: "fresh", orgId: "o1", status: "running", heartbeatAt: ago(30), createdAt: ago(5000), progress: null },
      { id: "done", orgId: "o1", status: "complete", heartbeatAt: ago(5000), createdAt: ago(5000), progress: null },
      { id: "failed", orgId: "o1", status: "failed", heartbeatAt: ago(5000), createdAt: ago(5000), progress: null },
      { id: "theirs", orgId: "o2", status: "running", heartbeatAt: ago(5000), createdAt: ago(5000), progress: null },
    ];
    expect(await recoverStaleRuns(table(runs), { orgId: "o1", now: NOW, staleMs: 600_000 })).toEqual([]);
    expect(runs.map((r) => r.status)).toEqual(["running", "complete", "failed", "running"]);
  });
  it("judges a run that never beat (written before this column existed) by its creation time", async () => {
    const runs: Run[] = [
      { id: "old", orgId: "o1", status: "running", heartbeatAt: null, createdAt: ago(3600), progress: null },
      { id: "new", orgId: "o1", status: "running", heartbeatAt: null, createdAt: ago(10), progress: null },
    ];
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(await recoverStaleRuns(table(runs), { now: NOW, staleMs: 600_000 })).toEqual(["old"]);
    expect((runs[0].summary as { accounting: { expected: { unavailable: string } } }).accounting.expected.unavailable).toContain("stage: unknown");
  });
  it("is idempotent: a second sweep changes nothing and keeps the first record", async () => {
    const runs: Run[] = [{ id: "r1", orgId: "o1", status: "running", heartbeatAt: ago(900), createdAt: ago(1000), progress: committed }];
    const db = table(runs);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await recoverStaleRuns(db, { now: NOW, staleMs: 600_000 });
    const first = JSON.stringify(runs[0]);
    expect(await recoverStaleRuns(db, { now: new Date(NOW.getTime() + 60_000), staleMs: 600_000 })).toEqual([]);
    expect(JSON.stringify(runs[0])).toBe(first);
  });
  it("loses to a heartbeat that arrives between its read and its write (compare-and-set on the heartbeat)", async () => {
    const runs: Run[] = [{ id: "r1", orgId: "o1", status: "running", heartbeatAt: ago(900), createdAt: ago(1000), progress: committed }];
    const db = table(runs);
    const read = db.conformanceRun.findMany.getMockImplementation()!;
    db.conformanceRun.findMany.mockImplementationOnce(async (a) => {
      const seen = await read(a);
      await heartbeat(db, "r1", undefined, NOW); // the run is alive after all
      return seen;
    });
    expect(await recoverStaleRuns(db, { now: NOW, staleMs: 600_000 })).toEqual([]);
    expect(runs[0]).toMatchObject({ status: "running", heartbeatAt: NOW });
  });
  it("two concurrent sweeps mark a run once", async () => {
    const runs: Run[] = [{ id: "r1", orgId: "o1", status: "running", heartbeatAt: ago(900), createdAt: ago(1000), progress: committed }];
    const db = table(runs);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const [a, b] = await Promise.all([recoverStaleRuns(db, { now: NOW, staleMs: 600_000 }), recoverStaleRuns(db, { now: NOW, staleMs: 600_000 })]);
    expect([...a, ...b]).toEqual(["r1"]);
  });
});

describe("heartbeat", () => {
  it("refreshes a running run and reports false once the run is no longer running", async () => {
    const runs: Run[] = [{ id: "r1", orgId: "o1", status: "running", heartbeatAt: ago(100), createdAt: ago(100), progress: null }];
    const db = table(runs);
    expect(await heartbeat(db, "r1", committed, NOW)).toBe(true);
    expect(runs[0]).toMatchObject({ heartbeatAt: NOW, progress: committed });
    runs[0].status = "interrupted";
    expect(await heartbeat(db, "r1", undefined, new Date())).toBe(false);
    expect(runs[0].heartbeatAt).toEqual(NOW);
  });
});

describe("interruptedSummary: what the record says about the manifests", () => {
  const base = { rows: [], lastSeen: ago(900), now: NOW, staleMs: 600_000 };
  it("an expected manifest without a completion: says the completion was never sent and that nothing is reconciled", () => {
    const s = interruptedSummary({ ...base, progress: committed });
    expect(s.accounting.expected).toEqual({ committed: true, manifestSha256: "ab".repeat(32) });
    expect(s.accounting.completion?.committed).toBe(false);
    expect(s.accounting.completion?.unavailable).toMatch(/interrupted before the application sent its completion manifest.*5 items.*not reconciled/s);
    expect(s.accounting.scope.join(" ")).toContain("NO RECONCILIATION WAS PERFORMED");
  });
  it("a commitment that had failed: no completion is claimed missing, completeness is unknown", () => {
    const s = interruptedSummary({ ...base, progress: { ...committed, expected: { committed: false, itemCount: 5 } } });
    expect(s.accounting.expected.committed).toBe(false);
    expect(s.accounting.completion).toBeUndefined();
  });
  it("killed before the commitment: says at which stage", () => {
    const s = interruptedSummary({ ...base, progress: { stage: "extracted", rowsStored: 0, itemsExtracted: 4 } });
    expect(s.accounting.expected.unavailable).toContain("stage: extracted");
    expect(s.interrupted.reason).toMatch(/not as failed and not as complete/);
  });
});

describe("partial labels", () => {
  it("only a complete run is not partial", () => {
    expect(["running", "failed", "interrupted", "queued"].map(runIsPartial)).toEqual([true, true, true, true]);
    expect(runIsPartial("complete")).toBe(false);
    expect(partialNotice("complete", 3)).toBeNull();
  });
  it("the run page says what an interrupted run holds", () => {
    const n = partialNotice("interrupted", 2, { at: NOW.toISOString(), lastHeartbeatAt: ago(900).toISOString(), staleAfterSeconds: 600, reason: "No sign of life.", rowsStored: 2, itemsExtracted: 5 })!;
    expect(n).toMatch(/^Interrupted: partial results\. The 2 verdicts below were stored before the run stopped, out of 5 extracted requirements; the rest were never assessed\. No sign of life\./);
    expect(partialNotice("failed", 1)).toContain("Failed: partial results. The 1 verdict below was");
    expect(partialNotice("running", 0)).toContain("In progress");
  });
});
