// Neo4j — the clause cross-reference GRAPH. This is the substrate the vectorless
// navigator walks: (:Clause)-[:CHILD]->(:Clause) and (:Clause)-[:XREF]->(:Clause).
import neo4j, { type Driver } from "neo4j-driver";
import { navigatorList } from "../evidence-text";
import { assertTransport } from "../transport-policy";

// Lazily construct the driver on first use (not at import) so `next build` and
// other tooling can load this module without NEO4J_* env vars set. Cached on
// globalThis so hot-reload / repeated calls reuse a single driver.
const g = globalThis as unknown as { neo4j?: Driver };
export function driver(): Driver {
  if (!g.neo4j) assertTransport("NEO4J_URI", process.env.NEO4J_URI); // production: neo4j+s:// unless private (lib/transport-policy.ts)
  return (g.neo4j ??= neo4j.driver(
    process.env.NEO4J_URI!,
    neo4j.auth.basic(process.env.NEO4J_USER!, process.env.NEO4J_PASSWORD!),
  ));
}

/** Cross-references one hop out from a clause (the graph-walk edges). */
export async function neighbours(standardId: string, clause: string): Promise<string[]> {
  const session = driver().session();
  try {
    const r = await session.run(
      `MATCH (c:Clause {standardId:$standardId, clause:$clause})-[:XREF]->(n:Clause)
       RETURN n.clause AS clause`,
      { standardId, clause }
    );
    return r.records.map((rec) => rec.get("clause"));
  } finally { await session.close(); }
}

export interface StandardInfo { spec: string; version: string; release: string }

/** Which document the clauses of a standard come from, as recorded at ingestion. Null if it was ingested before this was recorded. */
export async function standardInfo(standardId: string): Promise<StandardInfo | null> {
  const session = driver().session();
  try {
    const r = await session.run("MATCH (s:Standard {standardId:$standardId}) RETURN s {.spec, .version, .release} AS s LIMIT 1", { standardId });
    return (r.records[0]?.get("s") as StandardInfo | undefined) ?? null;
  } finally { await session.close(); }
}

export interface ClauseRef { clause: string; title: string; normative: string | null }
export interface ClauseContext {
  node: ClauseNode; ancestors: ClauseRef[]; children: ClauseRef[]; xrefsOut: ClauseRef[]; xrefsIn: ClauseRef[];
  /** How many neighbours each list left out (lib/evidence-text.ts, NAV_LIST_MAX). */
  omitted?: { children: number; xrefsOut: number; xrefsIn: number };
}

/** A clause with everything one step away from it, for the evidence navigator. Null if the clause is not in the graph. */
export async function clauseContext(standardId: string, clause: string): Promise<ClauseContext | null> {
  const session = driver().session();
  try {
    const ref = (v: string) => `${v} {.clause, .title, .normative}`;
    const r = await session.run(
      `MATCH (c:Clause {standardId:$standardId, clause:$clause})
       RETURN c {.clause, .title, .text, .normative} AS node,
         [(a:Clause)-[:CHILD*1..12]->(c) | ${ref("a")}] AS ancestors,
         [(c)-[:CHILD]->(k:Clause) | ${ref("k")}] AS children,
         [(c)-[:XREF]->(o:Clause) | ${ref("o")}] AS xrefsOut,
         [(i:Clause)-[:XREF]->(c) | ${ref("i")}] AS xrefsIn
       LIMIT 1`,
      { standardId, clause },
    );
    const rec = r.records[0];
    if (!rec) return null;
    const node = rec.get("node") as ClauseNode;
    const list = (k: string) => navigatorList(node.clause, rec.get(k) as ClauseRef[]);
    const [ancestors, children, xrefsOut, xrefsIn] = ["ancestors", "children", "xrefsOut", "xrefsIn"].map(list);
    return { node, ancestors: ancestors.list, children: children.list, xrefsOut: xrefsOut.list, xrefsIn: xrefsIn.list,
      omitted: { children: children.omitted, xrefsOut: xrefsOut.omitted, xrefsIn: xrefsIn.omitted } };
  } finally { await session.close(); }
}

/** A clause node's properties as stored in the graph. */
export type ClauseNode = { clause: string; title: string; text: string; normative?: string | null };

/** Read a clause's title + body from the graph. */
export async function getClause(standardId: string, clause: string): Promise<ClauseNode | null> {
  const session = driver().session();
  try {
    const r = await session.run(
      `MATCH (c:Clause {standardId:$standardId, clause:$clause}) RETURN c LIMIT 1`,
      { standardId, clause }
    );
    return (r.records[0]?.get("c").properties as ClauseNode | undefined) ?? null;
  } finally { await session.close(); }
}

/** Full-text index over clause titles and bodies: the keyword half of the hybrid seeds (lib/fusion.ts). */
export const CLAUSE_FULLTEXT_INDEX = "clause_fulltext";

let fulltextReady: Promise<void> | null = null;
/** Idempotent; once per process. The index fills in the background on a graph that already has clauses. */
export function ensureClauseFulltextIndex(): Promise<void> {
  return (fulltextReady ??= (async () => {
    const session = driver().session();
    try { await session.run(`CREATE FULLTEXT INDEX ${CLAUSE_FULLTEXT_INDEX} IF NOT EXISTS FOR (c:Clause) ON EACH [c.title, c.text]`); }
    finally { await session.close(); }
  })().catch((e) => { fulltextReady = null; throw e; }));
}

/**
 * Clause ids of one standard ranked by the full-text index. `query` must come from keywordQuery() (lib/fusion.ts), which
 * leaves no Lucene syntax in it; both values are passed as parameters, never spliced into the Cypher.
 */
export async function keywordClauses(standardId: string, query: string, limit = 5): Promise<string[]> {
  await ensureClauseFulltextIndex();
  const session = driver().session();
  try {
    const r = await session.run(
      `CALL db.index.fulltext.queryNodes($index, $query) YIELD node, score
       WHERE node.standardId = $standardId
       RETURN node.clause AS clause ORDER BY score DESC, clause LIMIT $limit`,
      { index: CLAUSE_FULLTEXT_INDEX, query, standardId, limit: neo4j.int(Math.max(1, Math.min(50, Math.floor(limit)))) },
    );
    return r.records.map((rec) => String(rec.get("clause")));
  } finally { await session.close(); }
}
