// Runs left `running` by a process that stopped: heartbeats while a run executes, and the sweep that marks the stale ones
// `interrupted`.
//
// There is no queue or worker (register §2, decision D4): a run executes inside the request that started it, and a restart,
// a deployment, a crash or a platform time limit kills it with no chance to record anything. What this module gives instead:
//   - the run row is `running` from the start, with `heartbeatAt` refreshed on every step of the graph and on a timer;
//   - its verdicts are stored as they are made (lib/graph/pipeline.ts), so a killed run keeps what it assessed;
//   - `progress` says how far it got, including whether its expected manifest was committed to the signing service;
//   - a run whose heartbeat is older than RUN_STALE_AFTER_SECONDS is marked `interrupted` when runs are read (dashboard,
//     run page, run API, export) and when the server starts. `interrupted` is its own terminal status: not `failed` (nothing
//     reported an error) and not `complete`. Its summary says why, counts only the stored verdicts and labels them partial.
// The update is conditional on the row still being `running` with the heartbeat that was read, so two sweeps, or a sweep
// racing a run that is in fact alive, never both win: the run's next heartbeat makes the sweep's update match nothing.
//
// What it does NOT do: resume a run, retry it, or send the missing completion manifest. An interrupted run is re-run by the
// user; its expected manifest stays on the signing service without a completion, and the run record says so.
import type { PrismaClient } from "@prisma/client";

export const DEFAULT_STALE_AFTER_SECONDS = 600;
const MIN_STALE_AFTER_SECONDS = 60;

/** RUN_STALE_AFTER_SECONDS (integer, at least 60; default 600). It must exceed the heartbeat interval by a wide margin. */
export function staleAfterMs(env: Record<string, string | undefined> = process.env): number {
  const raw = env.RUN_STALE_AFTER_SECONDS?.trim();
  const n = raw ? Number(raw) : DEFAULT_STALE_AFTER_SECONDS;
  return (Number.isInteger(n) && n >= MIN_STALE_AFTER_SECONDS ? n : DEFAULT_STALE_AFTER_SECONDS) * 1000;
}

/** How often a live run refreshes its heartbeat when no step completes: a quarter of the stale delay, at most a minute. */
export const heartbeatIntervalMs = (env: Record<string, string | undefined> = process.env) => Math.min(60_000, Math.floor(staleAfterMs(env) / 4));

export interface RunProgress {
  stage: "started" | "extracted" | "committed" | "assessing" | "storing";
  rowsStored: number;
  itemsExtracted?: number;
  /** Outcome of the expected-manifest commitment, once the commit node ran. */
  expected?: { committed: boolean; manifestSha256?: string; itemCount: number; assessmentStartedAt?: string };
}

type RunDb = { conformanceRun: Pick<PrismaClient["conformanceRun"], "updateMany" | "findMany">;
  evaluatedRequirement: Pick<PrismaClient["evaluatedRequirement"], "findMany"> };

/**
 * Refresh the heartbeat (and the progress, if given) of a run that is still `running`. False when the row is no longer
 * running: a sweep declared it interrupted, and the caller should stop rather than keep paying for a run recorded as stopped.
 */
export async function heartbeat(db: Pick<RunDb, "conformanceRun">, runId: string, progress?: RunProgress, now = new Date()): Promise<boolean> {
  const r = await db.conformanceRun.updateMany({
    where: { id: runId, status: "running" },
    data: { heartbeatAt: now, ...(progress ? { progress: progress as object } : {}) },
  });
  return r.count === 1;
}

interface StoredRow { verdict: string; review: unknown }

/** The summary of an interrupted run: counts of the stored verdicts, the reason, and the manifest accounting it can state. */
export function interruptedSummary(i: { progress: RunProgress | null; rows: StoredRow[]; lastSeen: Date; now: Date; staleMs: number }) {
  const review = (r: StoredRow) => !!(r.review as { required?: boolean } | null)?.required;
  const count = (v: string) => i.rows.filter((r) => r.verdict === v && !review(r)).length;
  const p = i.progress, exp = p?.expected;
  const seconds = Math.round(i.staleMs / 1000);
  const reason =
    `No sign of life from the process executing this run since ${i.lastSeen.toISOString()} (more than ${seconds} s): it was most ` +
    `likely stopped (restart, deployment, crash or time limit). Recorded as interrupted, not as failed and not as complete.`;
  const stored = i.rows.length;
  const of = p?.itemsExtracted !== undefined ? ` of ${p.itemsExtracted} extracted requirements` : "";
  const expected = exp
    ? exp.committed
      ? { committed: true, manifestSha256: exp.manifestSha256 }
      : { committed: false, unavailable: "the expected manifest could not be committed before the run was interrupted, so there is nothing to reconcile against" }
    : { committed: false, unavailable: `the run was interrupted before its expected manifest was committed (stage: ${p?.stage ?? "unknown"})` };
  const completion = exp?.committed
    ? { committed: false, unavailable:
        `the run was interrupted before the application sent its completion manifest. The expected manifest ` +
        `${exp.manifestSha256 ?? ""} (${exp.itemCount} items) is committed on the signing service; when the run was declared ` +
        `interrupted, this application had recorded no completion for it. The run is not reconciled.` }
    : undefined;
  return {
    total: stored,
    conformant: count("conformant"),
    gaps: count("gap"),
    insufficientEvidence: count("insufficient_evidence"),
    needsReview: i.rows.filter(review).length,
    partial: true,
    interrupted: { at: i.now.toISOString(), lastHeartbeatAt: i.lastSeen.toISOString(), staleAfterSeconds: seconds, reason,
      rowsStored: stored, itemsExtracted: p?.itemsExtracted ?? null, stage: p?.stage ?? null },
    accounting: {
      expected,
      ...(completion ? { completion } : {}),
      scope: [
        `THIS RUN WAS INTERRUPTED: the ${stored} verdict(s) shown${of} are the ones stored before it stopped; the others were never assessed. These are partial results.`,
        "NO RECONCILIATION WAS PERFORMED: completeness is unknown rather than confirmed",
        "it is NOT evidence that any verdict is factually correct",
      ],
    },
  };
}

/**
 * Mark every run of `orgId` (or of every organisation) that is `running` with a heartbeat older than the stale delay as
 * `interrupted`. Idempotent; safe under concurrency (conditional update). Returns the ids it marked.
 */
export async function recoverStaleRuns(db: RunDb, o: { orgId?: string; now?: Date; staleMs?: number } = {}): Promise<string[]> {
  const now = o.now ?? new Date();
  const staleMs = o.staleMs ?? staleAfterMs();
  const cutoff = new Date(now.getTime() - staleMs);
  const stale = await db.conformanceRun.findMany({
    where: { status: "running", ...(o.orgId ? { orgId: o.orgId } : {}),
      OR: [{ heartbeatAt: { lt: cutoff } }, { heartbeatAt: null, createdAt: { lt: cutoff } }] },
    select: { id: true, orgId: true, heartbeatAt: true, createdAt: true, progress: true },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  const marked: string[] = [];
  for (const run of stale) {
    const rows = await db.evaluatedRequirement.findMany({ where: { runId: run.id, orgId: run.orgId }, select: { verdict: true, review: true } });
    const summary = interruptedSummary({ progress: run.progress as RunProgress | null, rows, lastSeen: run.heartbeatAt ?? run.createdAt, now, staleMs });
    const r = await db.conformanceRun.updateMany({
      where: { id: run.id, status: "running", heartbeatAt: run.heartbeatAt }, // compare-and-set: a fresh heartbeat wins
      data: { status: "interrupted", completedAt: now, summary: summary as object },
    });
    if (r.count === 1) marked.push(run.id);
  }
  if (marked.length) console.warn(`[runs] marked ${marked.length} run(s) interrupted: no heartbeat for ${Math.round(staleMs / 1000)} s`);
  return marked;
}

/** The sweep before a read: a failure is logged, never shown instead of the runs. */
export async function recoverBeforeRead(db: RunDb, orgId: string): Promise<void> {
  try { await recoverStaleRuns(db, { orgId }); }
  catch (e) { console.error("[runs] the stale-run sweep failed:", e); }
}
