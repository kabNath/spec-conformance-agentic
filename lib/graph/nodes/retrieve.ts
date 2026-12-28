import { neighbours, getClause, keywordClauses, type ClauseNode } from "../../clients/neo4j";
import { keywordQuery, reciprocalRankFusion, seedMode, type SeedMode } from "../../fusion";
import { hasStandard, searchClauses } from "../../clients/qdrant";
import { llmJSON } from "../../clients/openrouter";
import { citationDisplay, type ClauseCitation, type NormativeKeyword } from "../../conformance-contract";
import { selectWindow } from "../../citation-window";
import { RetrievalRecorder, type RetrievalRecord } from "../../retrieval-trace";
import type { ConformanceStateT } from "../state";

const MAX_HOPS = 4, MAX_RESEEDS = 2, SEEDS = 5;

export async function embed(text: string): Promise<number[]> {
  // OpenRouter/OpenAI embeddings via the LangChain OpenAI embeddings endpoint.
  const { OpenAIEmbeddings } = await import("@langchain/openai");
  const e = new OpenAIEmbeddings({
    apiKey: process.env.OPENROUTER_API_KEY,
    model: process.env.EMBEDDINGS_MODEL ?? "openai/text-embedding-3-small",
    configuration: { baseURL: "https://openrouter.ai/api/v1" },
  });
  return e.embedQuery(text);
}

/**
 * Candidate clauses for a re-seed. "vector" (the default) is what every recorded result used. "keyword" asks the full-text
 * index only, so the re-seed costs no embedding; "hybrid" fuses both rankings (lib/fusion.ts). Their effect on retrieval
 * quality has not been measured.
 */
export async function seedCandidates(orgId: string, standardId: string, requirement: string, mode: SeedMode = seedMode()):
  Promise<{ seeds: string[]; parts?: { mode: "keyword" | "hybrid"; vector: string[]; keyword: string[] } }> {
  const vector = mode === "keyword" ? [] : await searchClauses(orgId, standardId, await embed(requirement), SEEDS);
  if (mode === "vector") return { seeds: vector };
  const q = keywordQuery(requirement);
  const keyword = q ? await keywordClauses(standardId, q, SEEDS) : [];
  return { seeds: reciprocalRankFusion([vector, keyword], SEEDS), parts: { mode, vector, keyword } };
}

/** The citation for a clause that was read in the graph: relevance-selected window of its text, normative force, display string. */
export async function citationFromClause(
  meta: { spec: string; version: string; release: string }, standardId: string, clause: string, requirement: string,
): Promise<ClauseCitation> {
  const c = await getClause(standardId, clause);
  // Relevance-selected window (was: first 500 chars, which clipped the governing sentence — R06/R08).
  const win = selectWindow(String(c?.text ?? ""), requirement);
  const base = {
    spec: meta.spec, version: meta.version, release: meta.release,
    clause, clauseTitle: c?.title, text: win.text, charStart: win.start, charEnd: win.end,
    normative: (c?.normative ?? "none") as NormativeKeyword,
  };
  return { ...base, display: citationDisplay(base) };
}

/** Retrieval for ONE requirement outside a LangGraph run (MCP check_conformance): the same navigator, same fallback. */
export async function retrieveForRequirement(input: {
  requirement: string; orgId: string; standardId: string; standardMeta: { spec: string; version: string; release: string };
}): Promise<{ citations: ClauseCitation[]; path: string[]; retrieval?: RetrievalRecord }> {
  const r = await retrieveNode({
    orgId: input.orgId, standardId: input.standardId, standardMeta: input.standardMeta,
    requirements: [{ requirement: input.requirement }], cursor: 0,
  } as ConformanceStateT);
  return { citations: r.citations ?? [], path: r.path ?? [], retrieval: r.retrieval };
}

interface NavStep { action: "read" | "follow" | "done" | "stuck"; clause?: string; done?: boolean }

/** Clause ids as the parser writes them ("5.3.3", "A.2", "5.3.3a"); the same rule as the evidence navigator's. */
const CLAUSE_ID = /^[A-Za-z0-9][A-Za-z0-9.-]{0,39}$/;

/**
 * The model's reply, checked before anything acts on it. A reply that is not an object (`null`, a list, a string) used to throw
 * a TypeError that stopped the whole run; a clause that is not a string reached the graph query as a map or a number.
 * Returns null for an unusable reply, and keeps the raw `clause` so the record can say what was named.
 */
export function parseStep(raw: unknown): { step: NavStep | null; named: unknown } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { step: null, named: undefined };
  const r = raw as Record<string, unknown>;
  const action = r.action;
  if (action !== "read" && action !== "follow" && action !== "done" && action !== "stuck") return { step: null, named: r.clause };
  const clause = typeof r.clause === "string" ? r.clause.trim() : undefined;
  return { step: { action, clause: clause || undefined, done: r.done === true }, named: r.clause };
}

export async function retrieveNode(s: ConformanceStateT): Promise<Partial<ConformanceStateT>> {
  const req = s.requirements[s.cursor];
  const path: string[] = [];
  let seed: string[] = [];
  const rec = new RetrievalRecorder();

  // The graph is shared between organisations: no walk unless this one ingested the standard (lib/clients/qdrant.ts).
  if (!(await hasStandard(s.orgId, s.standardId))) return { citations: [], path, retrieval: rec.finish("standard_not_ingested") };

  for (let reseed = 0; reseed <= MAX_RESEEDS; reseed++) {
    let current: string | null = seed[0] ?? null;
    let found: string | null = null;

    for (let hop = 0; hop < MAX_HOPS; hop++) {
      const node: ClauseNode | null = current ? await getClause(s.standardId, current) : null;
      const nbrs = current ? await neighbours(s.standardId, current) : [];
      const sys =
        "You navigate a 3GPP spec graph like an expert. Decide the next action. " +
        "Only ever choose a clause id listed in CANDIDATE CLAUSES or XREFS — never invent " +
        'an id, and never use a spec number such as "38.331" (that is a document, not a clause). ' +
        'Reply ONLY JSON {"action":"read|follow|done|stuck","clause":"<id>","done":<bool>}.';
      const user: string =
        `REQUIREMENT:\n${req.requirement}\n\n` +
        (seed.length ? `CANDIDATE CLAUSES: ${seed.join(", ")}\n` : "") +
        (node ? `CURRENT ${node.clause} "${node.title}":\n${String(node.text).slice(0, 1200)}\nXREFS: ${nbrs.join(", ") || "none"}\n`
              : "No clause read yet. Pick a candidate or say stuck.\n");
      const { step, named } = parseStep(await llmJSON<unknown>(sys, user));
      const offered = [...seed, ...nbrs, ...(current ? [current] : [])];
      const hop = (outcome: Parameters<RetrievalRecorder["hop"]>[0]["outcome"], to?: unknown) =>
        rec.hop({ round: reseed, from: current, to, offered, outcome });
      if (!step) { hop("invalid_reply", typeof named === "string" ? named : undefined); break; }
      if (step.action === "stuck") { hop("stuck"); break; }
      if (step.action === "done" && current) { hop("selected", current); found = current; break; }
      if ((step.action === "read" || step.action === "follow") && step.clause) {
        // Only follow clauses that actually exist in the graph. This drops
        // hallucinated ids and spec numbers like "38.331" that are not clause
        // nodes — following those otherwise burned the entire hop budget going
        // nowhere. If the pick is invalid, stop walking and fall through to the
        // Qdrant re-seed, which supplies real clause ids to start from.
        // An id that cannot be a clause is not looked up: it is unknown by construction.
        const target = CLAUSE_ID.test(step.clause) ? await getClause(s.standardId, step.clause) : null;
        if (!target) { hop("unknown_clause", step.clause); break; }
        hop(step.done ? "selected" : "opened", step.clause);
        current = step.clause; path.push(step.clause);
        if (step.done) { found = current; break; }
      } else { hop("invalid_reply", step.clause ?? (typeof named === "string" ? named : undefined)); break; }
    }

    if (found) {
      return { citations: [await citationFromClause(s.standardMeta, s.standardId, found, req.requirement)], path, retrieval: rec.finish("selected", found) };
    }

    // stalled → Qdrant fallback re-seed
    if (reseed < MAX_RESEEDS) {
      const next = await seedCandidates(s.orgId, s.standardId, req.requirement);
      seed = next.seeds;
      rec.seeded(seed, next.parts);
      if (seed.length === 0) return { citations: [], path, retrieval: rec.finish("no_candidates") };
    }
  }
  return { citations: [], path, retrieval: rec.finish("exhausted") };
}
