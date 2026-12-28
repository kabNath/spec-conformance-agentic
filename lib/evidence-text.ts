// Evidence navigator: types and text functions shared by the server (lib/evidence.ts) and the browser (components/EvidenceView.tsx).
// Keep this file free of node: imports, it is bundled for the client.
import type { ClauseRef } from "./clients/neo4j";
import type { RetrievalRecord } from "./retrieval-trace";

export type Range = [start: number, end: number];

/** Longest list of neighbouring clauses one view carries. A definitions clause can be referred to by most of a specification. */
export const NAV_LIST_MAX = 200;

/**
 * A list of neighbours as the navigator shows it: one entry per clause (the graph returns one per PATH, so a clause reachable
 * twice came twice, and two list items had the same React key), never the viewed clause itself (a cycle in the graph made a
 * clause its own ancestor), in section order, at most `max`. `omitted` is how many were left out.
 */
export function navigatorList(self: string, refs: ClauseRef[], max = NAV_LIST_MAX): { list: ClauseRef[]; omitted: number } {
  const seen = new Map<string, ClauseRef>();
  for (const r of refs) if (r && typeof r.clause === "string" && r.clause !== self && !seen.has(r.clause)) seen.set(r.clause, r);
  const all = [...seen.values()].sort((a, b) => a.clause.localeCompare(b.clause, "en", { numeric: true }));
  return { list: all.slice(0, Math.max(0, max)), omitted: Math.max(0, all.length - Math.max(0, max)) };
}

/** Offsets in `text` of `excerpt`, ignoring differences of white space only (the rule of the verbatim guard). */
export function locateExcerpt(text: string, excerpt: string | undefined, within?: Range): Range | null {
  const want = (excerpt ?? "").replace(/\s+/g, " ").trim();
  if (!want) return null;
  let flat = ""; const at: number[] = [];   // at[i] = offset in `text` of flat[i]
  for (let i = 0; i < text.length; i++) {
    const c = /\s/.test(text[i]) ? " " : text[i];
    if (c === " " && flat.endsWith(" ")) continue;
    flat += c; at.push(i);
  }
  const range = (i: number): Range => [at[i], at[i + want.length - 1] + 1];
  const first = flat.indexOf(want);
  if (first < 0) return null;
  // the same sentence may occur twice in a clause: prefer the one inside the window the assessor read
  if (within) for (let i = first; i >= 0; i = flat.indexOf(want, i + 1)) {
    const r = range(i);
    if (r[0] >= within[0] && r[1] <= within[1]) return r;
  }
  return range(first);
}

export interface Segment { text: string; kind: "outside" | "window" | "excerpt" }

/** Cut the clause into runs to display: the quoted sentence, the rest of what the assessor read, and what it did not read. */
export function segments(text: string, window: Range | null, excerpt: Range | null): Segment[] {
  const cuts = [...new Set([0, text.length, ...(window ?? []), ...(excerpt ?? [])])].filter((x) => x >= 0 && x <= text.length).sort((a, b) => a - b);
  const inside = (r: Range | null, a: number, b: number) => !!r && a >= r[0] && b <= r[1];
  return cuts.slice(1).map((end, i) => ({ text: text.slice(cuts[i], end),
    kind: inside(excerpt, cuts[i], end) ? "excerpt" as const : inside(window, cuts[i], end) ? "window" as const : "outside" as const }));
}

/**
 * unchanged         the whole clause has the digest recorded when the verdict was made
 * window_unchanged  older row without a digest: the part the assessor read is identical, the rest of the clause is unknown
 * changed           the clause is not the text that was judged
 * missing           the clause is no longer in the graph
 */
export type EvidenceState = "unchanged" | "window_unchanged" | "changed" | "missing";

export interface EvidenceBody {
  /** What the verdict cites, as stored with it. Null when no clause was found. */
  cited: { clause: string; display: string; text: string; excerpt: string | null; state: EvidenceState } | null;
  /** The clause being viewed, as it is in the graph now. Null when nothing is cited or the clause is gone. */
  view: {
    clause: string; title: string; text: string; normative: string | null; isCited: boolean;
    window: Range | null; excerpt: Range | null;
    ancestors: ClauseRef[]; children: ClauseRef[]; xrefsOut: ClauseRef[]; xrefsIn: ClauseRef[];
    /** Neighbours left out of a list longer than NAV_LIST_MAX. Absent on older responses. */
    omitted?: { children: number; xrefsOut: number; xrefsIn: number };
  } | null;
  retrieval: RetrievalRecord | null;
  /** Rows older than the retrieval record only have this. */
  path: string[];
}
