// Synthetic standard for the browser tests of the evidence navigator. Every clause text is invented here: no specification text.
//
// The graph is walked the way the Cypher query of lib/clients/neo4j.ts (clauseContext) walks Neo4j: one entry per PATH, so a
// clause reachable twice comes twice, and a cycle of CHILD edges reaches the viewed clause itself. The raw lists then go through
// the same navigatorList() as production. What this does not exercise: Neo4j itself, Postgres, Clerk and the Next.js route.
import type { ClauseContext, ClauseRef } from "../../../lib/clients/neo4j";
import type { ClauseCitation } from "../../../lib/conformance-contract";
import { clauseDigest } from "../../../lib/corpus-integrity";
import type { EvidenceDeps } from "../../../lib/evidence";
import { navigatorList } from "../../../lib/evidence-text";
import type { RetrievalRecord } from "../../../lib/retrieval-trace";

export const STANDARD = "LCP-100-v1";
export const MANY_REFERRERS = 250;

interface Node { clause: string; title: string; text: string; normative: string | null }
const nodes = new Map<string, Node>();
const child: [string, string][] = [];  // parent -> child
const xref: [string, string][] = [];   // from -> to
const add = (clause: string, title: string, text: string, normative: string | null = null) => nodes.set(clause, { clause, title, text, normative });

export const CITED_TEXT = "Intro sentence. The terminal shall answer the session request within the set-up timer. Tail sentence not read.";
export const EXCERPT = "The terminal shall answer the session request within the set-up timer.";
add("5", "Procedures", "Synthetic procedures chapter.");
add("5.3", "Session", "Synthetic session section.", "shall");
add("5.3.3", "Session set-up", CITED_TEXT, "shall");
add("5.3.3.1", "Set-up timer", "Synthetic sub-clause on the set-up timer.", "should");
add("5.3.5", "Session update", "Synthetic clause on session update. See 5.3.3.", "shall");
add("5.4", "Release", "Synthetic release clause. See 5.3.3.", "may");
child.push(["5", "5.3"], ["5.3", "5.3.3"], ["5.3.3", "5.3.3.1"], ["5.3", "5.3.5"], ["5", "5.4"]);
// two references from 5.3.3 to 5.3.5 (two paths), and 5.3.5 and 5.4 refer back
xref.push(["5.3.3", "5.3.5"], ["5.3.3", "5.3.5"], ["5.3.5", "5.3.3"], ["5.4", "5.3.3"]);

// A cycle of CHILD edges (bad ingestion): 9 -> 9.1 -> 9.1.1 -> 9.1. Without the fix, 9.1.1 listed itself as its own ancestor.
add("9", "Cycle chapter", "Synthetic chapter above a cycle.");
add("9.1", "Cycle parent", "Synthetic clause in a cycle.", "shall");
add("9.1.1", "Cycle child", "Synthetic clause in a cycle. It is cited.", "shall");
child.push(["9", "9.1"], ["9.1", "9.1.1"], ["9.1.1", "9.1"]);
xref.push(["9.1.1", "9.1.1"]);  // a self-reference, too

// A definitions clause referred to by many clauses: the list is cut at NAV_LIST_MAX.
add("3", "Definitions chapter", "Synthetic definitions chapter.");
add("3.1", "Definitions", "Synthetic definitions clause.", null);
child.push(["3", "3.1"]);
for (let i = 1; i <= MANY_REFERRERS; i++) {
  const id = `20.${i}`;
  add(id, `Referrer ${i}`, `Synthetic clause ${i} that uses a definition.`);
  xref.push([id, "3.1"]);
}

export const ref = (id: string): ClauseRef => { const n = nodes.get(id)!; return { clause: n.clause, title: n.title, normative: n.normative }; };

/** Start nodes of every relationship-unique path of 1..12 CHILD edges ending at `clause` (Cypher `(a)-[:CHILD*1..12]->(c)`). */
export function ancestorPaths(clause: string): ClauseRef[] {
  const out: ClauseRef[] = [];
  const walk = (at: string, used: Set<number>, depth: number) => {
    if (depth === 12) return;
    child.forEach(([p, c], i) => {
      if (c !== at || used.has(i)) return;
      out.push(ref(p));
      walk(p, new Set([...used, i]), depth + 1);
    });
  };
  walk(clause, new Set(), 0);
  return out;
}

export function clauseContext(clause: string): ClauseContext | null {
  const node = nodes.get(clause);
  if (!node) return null;
  const raw = {
    ancestors: ancestorPaths(clause),
    children: child.filter(([p]) => p === clause).map(([, c]) => ref(c)),
    xrefsOut: xref.filter(([f]) => f === clause).map(([, t]) => ref(t)),
    xrefsIn: xref.filter(([, t]) => t === clause).map(([f]) => ref(f)),
  };
  const [ancestors, children, xrefsOut, xrefsIn] = (["ancestors", "children", "xrefsOut", "xrefsIn"] as const).map((k) => navigatorList(clause, raw[k]));
  return { node, ancestors: ancestors.list, children: children.list, xrefsOut: xrefsOut.list, xrefsIn: xrefsIn.list,
    omitted: { children: children.omitted, xrefsOut: xrefsOut.omitted, xrefsIn: xrefsIn.omitted } };
}

const citation = (clause: string, text: string, over: Partial<ClauseCitation> = {}): ClauseCitation => ({
  spec: "LCP 100", version: "1.0.0", release: "Rel-1", clause, clauseTitle: nodes.get(clause)?.title, text, normative: "shall",
  display: `Synthetic LCP 100 v1.0.0 §${clause}`, ...over } as ClauseCitation);

const retrieval: RetrievalRecord = { version: "retrieval-v1", origin: "vector_candidates", seeds: [["5.3.3", "5.4"]], selected: "5.3.3", stopped: "selected",
  hops: [{ round: 1, from: null, to: "5.3", offered: false, outcome: "opened" }, { round: 1, from: "5.3", to: "5.3.3", offered: true, outcome: "selected" }] };

const start = CITED_TEXT.indexOf(EXCERPT);
const rows: Record<string, { source: unknown; citations: unknown; trace: unknown; retrievalPath: unknown }> = {
  // the cited sentence in its clause, digest recorded at verdict time and unchanged; the assessor read up to the end of the excerpt
  "row-cited": { source: { documentId: STANDARD }, retrievalPath: ["5.3", "5.3.3"],
    citations: [citation("5.3.3", CITED_TEXT.slice(0, start + EXCERPT.length), { excerpt: EXCERPT, charStart: 0, charEnd: start + EXCERPT.length })],
    trace: { retrieval, integrity: { actual: clauseDigest(CITED_TEXT) } } },
  // the graph changed since the verdict
  "row-changed": { source: { documentId: STANDARD }, retrievalPath: [],
    citations: [citation("5.3.3", "The text that was judged, now different.", { excerpt: "The text that was judged, now different.", charStart: 0, charEnd: 40 })],
    trace: { integrity: { actual: clauseDigest("The text that was judged, now different.") } } },
  "row-cycle": { source: { documentId: STANDARD }, retrievalPath: [], citations: [citation("9.1.1", "Synthetic clause in a cycle.", { charStart: 0, charEnd: 28 })], trace: {} },
  "row-many": { source: { documentId: STANDARD }, retrievalPath: [], citations: [citation("3.1", "Synthetic definitions clause.", { charStart: 0, charEnd: 29 })], trace: {} },
  "row-none": { source: { documentId: STANDARD }, retrievalPath: [], citations: [], trace: {} },
};

export const deps: EvidenceDeps = {
  row: async (_org, _run, rowId) => rows[rowId] ?? null,
  hasStandard: async (_org, standardId) => standardId === STANDARD,
  clause: async (standardId, clause) => (standardId === STANDARD ? clauseContext(clause) : null),
};
