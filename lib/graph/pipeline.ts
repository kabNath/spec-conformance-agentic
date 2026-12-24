// LangGraph pipeline — the DETERMINISTIC shell as an explicit state machine.
// extract → ( retrieve → compile )*  → END
// Agentic reasoning lives inside retrieve/assess/verify; the graph itself is
// fixed, which is what keeps every row reproducible and clause-addressable.

import { StateGraph, END, START } from "@langchain/langgraph";
import { ConformanceState, type ConformanceStateT } from "./state";
import { extractNode } from "./nodes/extract";
import { retrieveNode } from "./nodes/retrieve";
import { evaluateRequirement } from "../evaluate-requirement";
import { persistRows } from "./persist";
import { prisma } from "../clients/prisma";
import type { RunSummary } from "../conformance-contract";
import {
  EXTRACTOR_VERSION, commitExpected, completeAndReconcile, summarizeRunIntegrity,
  type RunAccounting,
} from "./manifest";

// compile = assess + verify + build one matrix row + advance the cursor
// (the per-requirement logic lives in lib/evaluate-requirement.ts, shared with the MCP server).
async function compileNode(s: ConformanceStateT): Promise<Partial<ConformanceStateT>> {
  const req = s.requirements[s.cursor];
  const row = await evaluateRequirement({
    runId: s.runId, requirement: req.requirement, section: req.section, standardId: s.standardId,
    implDocName: s.implDocName, citations: s.citations, path: s.path, retrieval: s.retrieval, reviewThreshold: s.reviewThreshold,
  });
  return { rows: [row], cursor: s.cursor + 1, citations: [], path: [], retrieval: undefined };
}

// conditional edge: more requirements → retrieve again, else finish.
function hasMore(s: ConformanceStateT): "retrieve" | typeof END {
  return s.cursor < s.requirements.length ? "retrieve" : END;
}

// Commit the expected manifest between extraction and the FIRST assessment.
// Its position in the graph is the guarantee: a commitment made after any
// assessor call can only restate the verdicts the run produced, and no edge
// reaches `retrieve` without passing through here.
async function commitNode(s: ConformanceStateT) {
  const accounting = await commitExpected({
    runId: s.runId,
    orgId: s.orgId,
    implDocText: s.implDocText,
    requirements: s.requirements,
    spec: s.standardMeta,
    extractorConfig: {
      extractorVersion: EXTRACTOR_VERSION,
      reviewThreshold: s.reviewThreshold,
      standardId: s.standardId,
    },
  });
  return { expectedManifest: accounting };
}

export function buildGraph() {
  return new StateGraph(ConformanceState)
    .addNode("extract", extractNode)
    .addNode("commit", commitNode)
    .addNode("retrieve", retrieveNode)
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

/** Execute the graph and persist rows + summary via Prisma. */
export async function runConformance(input: RunInput): Promise<RunSummary> {
  const startedAt = new Date().toISOString();
  const graph = buildGraph();
  const final = (await graph.invoke({
    runId: input.runId, orgId: input.orgId, standardId: input.standardId,
    standardMeta: input.standardMeta, implDocText: input.implDocText,
    implDocName: input.implDocName, reviewThreshold: input.reviewThreshold ?? 0.75,
  })) as ConformanceStateT;

  const rows = final.rows;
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
      calibrationVersion: process.env.CALIBRATION_VERSION ?? "uncalibrated",
      modelIds: {
        assessor: process.env.OPENROUTER_MODEL ?? "unset",
        verifier: process.env.OPENROUTER_VERIFIER_MODEL ?? "unset",
      },
      guardConfig: { gapGuard: process.env.GAP_GUARD ?? "off" },
    },
    final.expectedManifest ?? { committed: false, itemIds: [],
      unavailable: "the commit node did not run" },
  );

  // The run-level integrity claim, aggregated from the per-row traces, goes into the same accounting
  // object as the completeness claim so neither can be read without the other.
  accounting.integrity = summarizeRunIntegrity(
    rows as unknown as { trace?: { integrity?: { status: string } } }[],
  );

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
      status: "complete",
      // The accounting travels with the summary so a reader of the run cannot
      // see the verdict counts without the completeness claim beside them --
      // or without the statement that there is none.
      summary: { ...summary, accounting } as object,
      completedAt: new Date(),
    },
  });
  return summary;
}
