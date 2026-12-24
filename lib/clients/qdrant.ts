// Qdrant — vector store for the VECTOR FALLBACK only (primary retrieval is the
// vectorless Neo4j graph-walk). One collection per deployment, filtered by orgId.
import { QdrantClient } from "@qdrant/js-client-rest";

// Lazily construct the client on first use (not at import) so `next build` and
// other tooling can load this module without QDRANT_URL set.
let _qdrant: QdrantClient | null = null;
export function qdrant(): QdrantClient {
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
  const res = await qdrant().search(CLAUSE_COLLECTION, {
    vector, limit,
    filter: { must: [{ key: "orgId", match: { value: orgId } }, { key: "standardId", match: { value: standardId } }] },
  });
  return res.map((p) => (p.payload as { clause: string }).clause);
}
