// LangGraph pipeline — the DETERMINISTIC shell as an explicit state machine.
// extract → ( retrieve → compile )*  → END
// Agentic reasoning lives inside retrieve/assess/verify; the graph itself is
// fixed, which is what keeps every row reproducible and clause-addressable.

import { StateGraph, END, START } from "@langchain/langgraph";
import { ConformanceState, type ConformanceStateT } from "./state";
import { extractMaxWindows, extractNode, MAX_REQUIREMENTS, RunError } from "./nodes/extract";
import { retrieveNode } from "./nodes/retrieve";
import { evaluateRequirement } from "../evaluate-requirement";
import { persistRows, type RowToPersist } from "./persist";
import { prisma } from "../clients/prisma";
import type { RunSummary } from "../conformance-contract";
import { traced, tracedRun } from "../telemetry";
import {
  EXTRACTOR_VERSION, commitExpected, completeAndReconcile, summarizeRunIntegrity,
  type RunAccounting,
} from "./manifest";
import { gapGuard } from "./judge";
import { assessorModel, verifierModel } from "../clients/openrouter";

// compile = assess + verify + build one matrix row + advance the cursor
// (the per-requirement logic lives in lib/evaluate-requirement.ts, shared with the MCP server).
async function compileNode(s: ConformanceStateT): Promise<Partial<ConformanceStateT>> {
  const req = s.requirements[s.cursor];
  const row = await traced({ runId: s.runId, orgId: s.orgId, name: "conformance.evaluate", attributes: { "item.index": s.cursor } }, () => evaluateRequirement({
    runId: s.runId, requirement: req.requirement, section: req.section, standardId: s.standardId,
    implDocName: s.implDocName, citations: s.citations, path: s.path, retrieval: s.retrieval, reviewThreshold: s.reviewThreshold,
  }), (r) => ({ "verdict": r.verdict, "review.required": r.review.required, "review.reason": r.review.reason, "guard.reason": r.trace?.guard.reason ?? undefined }));
  return { rows: [row], cursor: s.cursor + 1, citations: [], path: [], retrieval: undefined };
}

const tracedExtract = (s: ConformanceStateT) => traced({ runId: s.runId, orgId: s.orgId, name: "conformance.extract" }, () => extractNode(s),
  (r) => ({ "items": r.requirements?.length, "document.chars": r.extraction?.charsTotal, "document.truncated": r.extraction?.truncated }));
const tracedRetrieve = (s: ConformanceStateT) => traced({ runId: s.runId, orgId: s.orgId, name: "conformance.retrieve", attributes: { "item.index": s.cursor } }, () => retrieveNode(s),
  (r) => ({ "retrieval.stopped": r.retrieval?.stopped, "retrieval.hops": r.retrieval?.hops.length, "retrieval.reseeds": r.retrieval?.seeds.length }));

// conditional edge: more requirements → retrieve again, else finish.
function hasMore(s: ConformanceStateT): "retrieve" | typeof END {
  return s.cursor < s.requirements.length ? "retrieve" : END;
}

// Commit the expected manifest between extraction and the FIRST assessment.
// Its position in the graph is the guarantee: a commitment made after any
// assessor call can only restate the verdicts the run produced, and no edge
// reaches `retrieve` without passing through here.
async function commitNode(s: ConformanceStateT) {
  // commitExpected does not throw when the sidecar is down: the run goes on without a commitment. The span is where an
  // operator sees it; the run's own record says it too (accounting.expected.unavailable).
  const accounting = await traced({ runId: s.runId, orgId: s.orgId, name: "conformance.commit" }, () => commitExpected({
    runId: s.runId,
    orgId: s.orgId,
    implDocText: s.implDocText,
    requirements: s.requirements,
    spec: s.standardMeta,
    extractorConfig: {
      extractorVersion: EXTRACTOR_VERSION,
      reviewThreshold: s.reviewThreshold,
      standardId: s.standardId,
      maxWindows: extractMaxWindows(),
    },
  }), (a) => ({ "manifest.committed": a.committed, "items": a.itemIds.length }), (a) => (a.committed ? undefined : "ManifestNotCommitted"));
  return { expectedManifest: accounting };
}

export function buildGraph() {
  return new StateGraph(ConformanceState)
    .addNode("extract", tracedExtract)
    .addNode("commit", commitNode)
    .addNode("retrieve", tracedRetrieve)
    .addNode("compile", compileNode)
    .addEdge(START, "extract")
    .addEdge("extract", "commit")
    .addConditionalEdges("commit", hasMore, { retrieve: "retrieve", [END]: END })
    .addEdge("retrieve", "compile")
    .addConditionalEdges("compile", hasMore, { retrieve: "retrieve", [END]: END })
    .compile();
}

export interface RunInput {
  runId: string; orgId: string;
  standardId: string; standardMeta: { spec: string; version: string; release: string };
  implDocText: string; implDocName: string; reviewThreshold?: number;
}

/**
 * Two steps per requirement, plus extraction and commitment. LangGraph stops at 25 by default: a document with 12
 * requirements failed at the last one, after every model call had been paid, and nothing was stored.
 */
export const RECURSION_LIMIT = 2 * MAX_REQUIREMENTS + 10;

/** Execute the graph and persist rows + summary via Prisma. If the run stops on an error, what was assessed is kept. */
export function runConformance(input: RunInput): Promise<RunSummary> {
  return tracedRun({ runId: input.runId, orgId: input.orgId, name: "conformance.run" }, () => execute(input),
    (s) => ({ "items": s.total, "conformant": s.conformant, "gaps": s.gaps, "needs_review": s.needsReview }));
}

async function execute(input: RunInput): Promise<RunSummary> {
  const startedAt = new Date().toISOString();
  let final: ConformanceStateT | undefined;
  let failure: unknown;
  try {
    // Streamed, not invoked: `invoke` returns nothing at all when a node throws, and the verdicts already made were lost.
    const states = await buildGraph().stream({
      runId: input.runId, orgId: input.orgId, standardId: input.standardId,
      standardMeta: input.standardMeta, implDocText: input.implDocText,
      implDocName: input.implDocName, reviewThreshold: input.reviewThreshold ?? 0.75,
    }, { streamMode: "values", recursionLimit: RECURSION_LIMIT });
    for await (const s of states) final = s as ConformanceStateT;
  } catch (e) { failure = e ?? new Error("unknown failure"); }

  const rows: RowToPersist[] = final?.rows ?? [];
  if (failure) {
    // Recording a failure must not hide it: whatever goes wrong here, the first error is the one reported.
    try { await store(input, final, rows, startedAt, true); }
    catch (e) { console.error(`[run ${input.runId}] the failed run could not be recorded:`, e); }
    if (failure instanceof RunError) throw failure;
    const total = final?.requirements?.length ?? 0;
    throw new RunError(total ? `The run stopped after ${rows.length} of ${total} requirements. The verdicts already made are kept.` : "The run stopped before any requirement was extracted.",
      { cause: failure });
  }
  return store(input, final!, rows, startedAt, false);
}

/** What the store span says about the accounting: booleans only, never a message (they name hosts). */
export function accountingAttributes(a: RunAccounting): Record<string, boolean> {
  return {
    "manifest.expected_committed": !!a.expected?.committed,
    "manifest.completion_committed": !!a.completion?.committed,
    "manifest.reconciled": !!a.reconciliation,
    "manifest.reconciliation_complete": !!a.reconciliation?.complete,
  };
}

/**
 * Why a stored run is degraded, as a fixed label, or undefined. A commitment that was made but could not be completed or
 * reconciled is a sidecar failure the run swallowed (it is RECONCILABLE LATER); a run that never committed was already
 * reported by the commit span. A reconciliation that ran and found gaps is a result, not an operational failure.
 */
export function accountingDegraded(a: RunAccounting): string | undefined {
  if (!a.expected?.committed) return undefined;
  if (!a.completion?.committed) return "CompletionNotCommitted";
  if (!a.reconciliation) return "ReconciliationUnavailable";
  return undefined;
}

function store(input: RunInput, final: ConformanceStateT | undefined, rows: RowToPersist[], startedAt: string, failed: boolean): Promise<RunSummary> {
  let acc: RunAccounting | undefined;
  return traced({ runId: input.runId, orgId: input.orgId, name: "conformance.store", attributes: { "rows": rows.length, "run.failed": failed } },
    () => storeRun(input, final, rows, startedAt, failed, (a) => { acc = a; }),
    () => (acc ? accountingAttributes(acc) : {}), () => (acc ? accountingDegraded(acc) : undefined));
}

async function storeRun(input: RunInput, final: ConformanceStateT | undefined, rows: RowToPersist[], startedAt: string, failed: boolean,
  seen: (a: RunAccounting) => void): Promise<RunSummary> {
  await persistRows(prisma, input.orgId, rows);

  // Completion and reconciliation, after every verdict exists and before the
  // run is reported complete. A run marked complete whose manifests were never
  // reconciled would present an unchecked completeness claim.
  const accounting: RunAccounting = await completeAndReconcile(
    {
      runId: input.runId,
      rows,
      startedAt,
      completedAt: new Date().toISOString(),
      // These go into a signed record: what was used, not what the environment happens to define. With the variables unset
      // it used to say "uncalibrated", "unset" and guard "off" about calibrated verdicts of the default model and guard.
      calibrationVersion: [...new Set(rows.map((r) => r.attestation?.calibrationVersion).filter(Boolean))].sort().join("+") || "uncalibrated",
      modelIds: { assessor: assessorModel(), verifier: verifierModel() ?? "unset" },
      guardConfig: { gapGuard: gapGuard() },
      failed,
    },
    final?.expectedManifest ?? { committed: false, itemIds: [],
      unavailable: "the commit node did not run" },
  );

  // The run-level integrity claim, aggregated from the per-row traces, goes into the same accounting
  // object as the completeness claim so neither can be read without the other.
  seen(accounting);
  accounting.integrity = summarizeRunIntegrity(
    rows as unknown as { trace?: { integrity?: { status: string } } }[],
  );

  if (final?.extraction) {
    accounting.extraction = final.extraction;
    if (final.extraction.truncated) accounting.scope.push(
      `ONLY THE FIRST ${final.extraction.charsRead} OF ${final.extraction.charsTotal} CHARACTERS OF THE DOCUMENT WERE READ: requirements in the rest were neither extracted nor assessed`);
  }

  const summary: RunSummary = {
    total: rows.length,
    conformant: rows.filter((r) => r.verdict === "conformant" && !r.review.required).length,
    gaps: rows.filter((r) => r.verdict === "gap" && !r.review.required).length,
    insufficientEvidence: rows.filter((r) => r.verdict === "insufficient_evidence" && !r.review.required).length,
    needsReview: rows.filter((r) => r.review.required).length,
  };
  await prisma.conformanceRun.update({
    where: { id: input.runId },
    data: {
      status: failed ? "failed" : "complete",
      // The accounting travels with the summary so a reader of the run cannot
      // see the verdict counts without the completeness claim beside them --
      // or without the statement that there is none.
      summary: { ...summary, accounting } as object,
      completedAt: new Date(),
    },
  });
  return summary;
}
