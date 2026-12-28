// Evidence navigator, server side: what one verdict rests on, and the clauses around it.
//
// Two questions a reviewer asks and the matrix could not answer: "show me the sentence in its clause" and "is the clause still
// the text that was judged?". The stored citation is a window of the clause as it was at evaluation time; the graph holds the
// clause as it is now. They are compared on every read and a difference is reported, never smoothed over.
import type { ClauseContext } from "./clients/neo4j";
import type { ClauseCitation } from "./conformance-contract";
import { clauseDigest } from "./corpus-integrity";
import { locateExcerpt, type EvidenceBody, type EvidenceState, type Range } from "./evidence-text";
import type { RetrievalRecord } from "./retrieval-trace";

export function evidenceState(c: ClauseCitation, digestAtVerdict: string | undefined, now: string | null): EvidenceState {
  if (now === null) return "missing";
  if (digestAtVerdict) return clauseDigest(now) === digestAtVerdict ? "unchanged" : "changed";
  return typeof c.charStart === "number" && typeof c.charEnd === "number" && now.slice(c.charStart, c.charEnd) === c.text ? "window_unchanged" : "changed";
}

export interface EvidenceDeps {
  row(orgId: string, runId: string, rowId: string): Promise<{ source: unknown; citations: unknown; trace: unknown; retrievalPath: unknown } | null>;
  hasStandard(orgId: string, standardId: string): Promise<boolean>;
  clause(standardId: string, clause: string): Promise<ClauseContext | null>;
}

export type EvidenceResult = { status: 200; body: EvidenceBody } | { status: 400 | 403 | 404; error: string };

const CLAUSE_ID = /^[A-Za-z0-9][A-Za-z0-9.-]{0,39}$/;

export async function readEvidence(deps: EvidenceDeps, i: { orgId: string; runId: string; rowId: string; clause?: string | null }): Promise<EvidenceResult> {
  if (i.clause && !CLAUSE_ID.test(i.clause)) return { status: 400, error: "Invalid clause id" };
  const row = await deps.row(i.orgId, i.runId, i.rowId); // org-scoped: another tenant's row is "not found"
  if (!row) return { status: 404, error: "Not found" };

  const citation = ((row.citations as ClauseCitation[] | null) ?? [])[0];
  const trace = (row.trace ?? {}) as { retrieval?: RetrievalRecord; integrity?: { actual?: string } };
  const base = { retrieval: trace.retrieval ?? null, path: (row.retrievalPath as string[] | null) ?? [] };
  const wanted = i.clause ?? citation?.clause;
  if (!wanted) return { status: 200, body: { cited: null, view: null, ...base } };

  const standardId = (row.source as { documentId?: string } | null)?.documentId;
  if (!standardId || !(await deps.hasStandard(i.orgId, standardId)))
    return { status: 403, error: "This organisation has not ingested the standard, so its clauses cannot be shown" };

  const ctx = await deps.clause(standardId, wanted);
  const isCited = !!citation && wanted === citation.clause;
  if (!ctx && !isCited) return { status: 404, error: `Clause ${wanted} is not in the ingested standard` };

  // The state of the CITED clause is reported on every view, so it stays visible while browsing its neighbours.
  const citedNow = !citation ? null : isCited ? ctx : await deps.clause(standardId, citation.clause);
  const state = citation && evidenceState(citation, trace.integrity?.actual, citedNow ? String(citedNow.node.text) : null);
  const intact = state === "unchanged" || state === "window_unchanged";

  const text = ctx ? String(ctx.node.text) : "";
  // Offsets were taken in the text that was judged: on a changed clause they would highlight the wrong words.
  const window: Range | null = isCited && intact && typeof citation!.charStart === "number" && typeof citation!.charEnd === "number" ? [citation!.charStart, citation!.charEnd] : null;
  return { status: 200, body: {
    cited: citation ? { clause: citation.clause, display: citation.display, text: citation.text, excerpt: citation.excerpt ?? null, state: state! } : null,
    view: ctx && {
      clause: ctx.node.clause, title: ctx.node.title, text, normative: ctx.node.normative ?? null, isCited, window,
      excerpt: isCited && intact ? locateExcerpt(text, citation!.excerpt, window ?? undefined) : null,
      ancestors: ctx.ancestors, children: ctx.children, xrefsOut: ctx.xrefsOut, xrefsIn: ctx.xrefsIn,
      ...(ctx.omitted ? { omitted: ctx.omitted } : {}),
    },
    ...base,
  } };
}
