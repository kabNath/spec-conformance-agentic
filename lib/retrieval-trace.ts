// What the retrieval agent did for ONE requirement: which candidates it was given, which clauses it opened, where it stopped.
//
// `retrievalPath` only lists the clauses the model asked to open. When the vector fallback seeds a clause and the model
// accepts it at once the path is EMPTY, so the row cites a clause with no trail to it. This record closes that hole and is
// what the evidence navigator shows. Clause ids only: no clause text, no model prose.

export type HopOutcome =
  | "opened"          // the clause exists and was opened
  | "selected"        // the model declared a clause to be the governing one
  | "unknown_clause"  // the id is not in the graph (invented, or a spec number)
  | "stuck"           // the model gave up on this round
  | "invalid_reply";  // no usable action or clause

export interface RetrievalHop {
  round: number;            // 0 = before any vector candidates, then one per re-seed
  from: string | null;      // the clause that was open
  to: string | null;        // the clause the model named
  /** Was `to` among the candidates or cross-references shown to the model? null when it named none. */
  offered: boolean | null;
  outcome: HopOutcome;
}

export interface RetrievalRecord {
  version: "retrieval-v1";
  /** How the search started: vector candidates, the model's own first pick, or a clause named by the caller. */
  origin: "vector_candidates" | "model_pick" | "caller_hint" | null;
  /** Candidates returned by the vector index, one list per re-seed. */
  seeds: string[][];
  hops: RetrievalHop[];
  selected: string | null;
  stopped: "selected" | "no_candidates" | "exhausted" | "standard_not_ingested";
  /**
   * Present only when the seeds did not come from the vector index alone (RETRIEVAL_SEEDS, lib/fusion.ts): the list each
   * source returned, one per re-seed, so a seed can be traced to the index that proposed it. `seeds` holds the fused lists.
   */
  fusion?: { mode: "keyword" | "hybrid"; vector: string[][]; keyword: string[][] };
}

const MAX_ID = 40; // the id comes from a model: never store an arbitrary string

export class RetrievalRecorder {
  private seeds: string[][] = [];
  private hops: RetrievalHop[] = [];
  private fusion?: NonNullable<RetrievalRecord["fusion"]>;

  seeded(ids: string[], parts?: { mode: "keyword" | "hybrid"; vector: string[]; keyword: string[] }) {
    this.seeds.push([...ids]);
    if (!parts) return;
    this.fusion ??= { mode: parts.mode, vector: [], keyword: [] };
    this.fusion.vector.push([...parts.vector]);
    this.fusion.keyword.push([...parts.keyword]);
  }

  hop(h: { round: number; from: string | null; to?: unknown; offered: string[]; outcome: HopOutcome }) {
    const to = h.to === undefined || h.to === null || h.to === "" ? null : String(h.to);
    this.hops.push({ round: h.round, from: h.from, to: to && to.slice(0, MAX_ID),
      offered: to === null ? null : h.offered.includes(to), outcome: h.outcome });
  }

  finish(stopped: RetrievalRecord["stopped"], selected: string | null = null): RetrievalRecord {
    const round = this.hops.at(-1)?.round ?? 0;
    return { version: "retrieval-v1", origin: selected === null ? null : round > 0 ? "vector_candidates" : "model_pick",
      seeds: this.seeds, hops: this.hops, selected, stopped, ...(this.fusion ? { fusion: this.fusion } : {}) };
  }
}

/** The caller named the clause: nothing was searched. */
export const hintedRetrieval = (clause: string): RetrievalRecord =>
  ({ version: "retrieval-v1", origin: "caller_hint", seeds: [], hops: [], selected: clause, stopped: "selected" });
