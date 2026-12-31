// Qdrant — vector store for the VECTOR FALLBACK only (primary retrieval is the
// vectorless Neo4j graph-walk). One collection per deployment, filtered by orgId.
import { QdrantClient } from "@qdrant/js-client-rest";
import { assertTransport } from "../transport-policy";

// Lazily construct the client on first use (not at import) so `next build` and
// other tooling can load this module without QDRANT_URL set.
let _qdrant: QdrantClient | null = null;
export function qdrant(): QdrantClient {
  if (!_qdrant) assertTransport("QDRANT_URL", process.env.QDRANT_URL); // the API key must not cross a public network in clear
  return (_qdrant ??= new QdrantClient({
    url: process.env.QDRANT_URL!,
    apiKey: process.env.QDRANT_API_KEY || undefined,
  }));
}

export const CLAUSE_COLLECTION = "clause_chunks";
export const VECTOR_DIM = 1536; // text-embedding-3-small

export async function ensureCollection() {
  const exists = await qdrant().collectionExists(CLAUSE_COLLECTION);
  if (!exists.exists) {
    await qdrant().createCollection(CLAUSE_COLLECTION, {
      vectors: { size: VECTOR_DIM, distance: "Cosine" },
    });
  }
}

/**
 * Has this organisation ingested this standard? The clause graph in Neo4j is keyed by standard only, NOT by organisation; the
 * vector points carry the orgId. Every read of the graph on behalf of an organisation must pass this first, otherwise naming a
 * specification is enough to read the text another organisation ingested.
 */
export async function hasStandard(orgId: string, standardId: string): Promise<boolean> {
  const r = await qdrant().count(CLAUSE_COLLECTION, {
    exact: true,
    filter: { must: [{ key: "orgId", match: { value: orgId } }, { key: "standardId", match: { value: standardId } }] },
  });
  return r.count > 0;
}

/** Fallback search: nearest clauses for a query vector, scoped to org + standard. */
export async function searchClauses(orgId: string, standardId: string, vector: number[], limit = 5) {
  const { points } = await qdrant().query(CLAUSE_COLLECTION, {
    query: vector, limit, with_payload: true,
    filter: { must: [{ key: "orgId", match: { value: orgId } }, { key: "standardId", match: { value: standardId } }] },
  });
  return points.map((p) => (p.payload as { clause: string }).clause);
}

export interface ScoredClause { standardId: string; clause: string; score: number }

/**
 * Nearest clauses across SEVERAL standards of one organisation, in ONE ranked list. Searching each standard on its own and
 * concatenating the lists (what the search tool did) returned the first standard's hits whatever their score, and paid one
 * query embedding per standard. One collection and one embedder, so the cosine scores are comparable across standards.
 */
export async function searchClausesAcross(orgId: string, standardIds: string[], vector: number[], limit = 5): Promise<ScoredClause[]> {
  if (!standardIds.length) return [];
  const { points } = await qdrant().query(CLAUSE_COLLECTION, {
    query: vector, limit, with_payload: true,
    filter: { must: [{ key: "orgId", match: { value: orgId } }, { key: "standardId", match: { any: standardIds } }] },
  });
  return points.map((p) => { const x = p.payload as { standardId: string; clause: string }; return { standardId: x.standardId, clause: x.clause, score: p.score }; });
}
