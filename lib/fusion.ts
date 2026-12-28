// Candidate seeds for the retrieval agent from two sources, a vector index and a keyword (full-text) index, merged by
// reciprocal rank fusion (Cormack, Clarke and Büttcher, SIGIR 2009). Pure functions: the I/O lives in lib/clients.
//
// Why rank fusion and not a weighted sum of scores: cosine similarities and Lucene BM25 scores are on unrelated scales, and
// a weight tuned on one corpus means nothing on another. RRF only uses the ranks. Nothing here has been measured on a real
// specification (none is licensed yet): RETRIEVAL_SEEDS stays "vector" by default, see docs/MODULE_REVIEW_2026-12.md.

export type SeedMode = "vector" | "keyword" | "hybrid";

/** RETRIEVAL_SEEDS = vector (default) | keyword | hybrid. Anything else is the default, never a guess. */
export const seedMode = (env: Record<string, string | undefined> = process.env): SeedMode => {
  const v = (env.RETRIEVAL_SEEDS ?? "").trim().toLowerCase();
  return v === "keyword" || v === "hybrid" ? v : "vector";
};

/** The constant of the original paper: it damps the weight of the very first ranks. */
export const RRF_K = 60;

/**
 * Reciprocal rank fusion of ranked id lists: score(id) = Σ 1 / (k + rank), rank from 1. A duplicate inside one list counts
 * once, at its best rank. Ties are broken by the best rank reached in any list, then by the order of the lists, so the
 * result is deterministic.
 */
export function reciprocalRankFusion(lists: string[][], limit: number, k = RRF_K): string[] {
  if (!(k >= 0) || !Number.isFinite(k)) throw new RangeError("k must be a finite number >= 0");
  const acc = new Map<string, { score: number; best: number; first: number }>();
  lists.forEach((list, li) => {
    const seen = new Set<string>();
    list.forEach((id, i) => {
      if (seen.has(id)) return;
      seen.add(id);
      const a = acc.get(id) ?? { score: 0, best: Infinity, first: li };
      a.score += 1 / (k + i + 1);
      a.best = Math.min(a.best, i);
      acc.set(id, a);
    });
  });
  return [...acc.entries()]
    .sort(([, a], [, b]) => b.score - a.score || a.best - b.best || a.first - b.first)
    .slice(0, Math.max(0, limit))
    .map(([id]) => id);
}

/** Longest query sent to the full-text index, in terms. Lucene refuses a query of more than 1,024 clauses. */
export const MAX_TERMS = 32;

/**
 * A Lucene query built from free text WITHOUT letting it be read as Lucene syntax. The requirement comes from a customer's
 * document, or through the API from anyone with a key: passed as is, `*`, `~`, `field:`, unbalanced quotes or brackets either
 * fail the query or change what it means. Only letter and digit runs are kept, lower-cased (so AND, OR and NOT are words,
 * not operators), de-duplicated, at most MAX_TERMS. Null when nothing is left to search for.
 */
export function keywordQuery(text: string): string | null {
  const terms: string[] = [];
  for (const m of text.normalize("NFKC").toLowerCase().matchAll(/[\p{L}\p{N}]+/gu)) {
    const t = m[0];
    if (t.length < 2 || terms.includes(t)) continue;
    terms.push(t);
    if (terms.length === MAX_TERMS) break;
  }
  return terms.length ? terms.join(" ") : null;
}
