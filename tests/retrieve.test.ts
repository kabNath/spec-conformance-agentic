// The retrieval agent with a scripted model and an in-memory graph: what is recorded, and the organisation gate.
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ replies: [] as unknown[], seeds: [] as string[][], keyword: [] as string[][], kwQueries: [] as string[], ingested: true, reads: 0, calls: 0, embeds: 0 }));
vi.mock("../lib/clients/openrouter", () => ({ llmJSON: async () => { h.calls++; if (!h.replies.length) throw new Error("no scripted reply left"); return h.replies.shift(); } }));
vi.mock("../lib/clients/neo4j", () => ({
  getClause: async (_s: string, c: string) => { h.reads++; return ["5.3.3", "5.3.5", "5.4"].includes(c) ? { clause: c, title: "T", text: `text of ${c}`, normative: "shall" } : null; },
  neighbours: async (_s: string, c: string) => (c === "5.3.3" ? ["5.3.5"] : []),
  keywordClauses: async (_s: string, q: string) => { h.kwQueries.push(q); return h.keyword.shift() ?? []; },
}));
vi.mock("../lib/clients/qdrant", () => ({ hasStandard: async () => h.ingested, searchClauses: async () => h.seeds.shift() ?? [] }));
vi.mock("@langchain/openai", () => ({ OpenAIEmbeddings: class { async embedQuery() { h.embeds++; return [0]; } } }));

const run = async (requirement = "r") => (await import("../lib/graph/nodes/retrieve")).retrieveForRequirement({
  requirement, orgId: "o", standardId: "lcp100", standardMeta: { spec: "LCP 100", version: "1", release: "R" } });
beforeEach(() => { Object.assign(h, { replies: [], seeds: [], keyword: [], kwQueries: [], ingested: true, reads: 0, calls: 0, embeds: 0 }); delete process.env.RETRIEVAL_SEEDS; });

describe("retrieval record", () => {
  it("names the clause even when the model accepts the first candidate and the path is empty", async () => {
    h.replies = [{ action: "stuck" }, { action: "done" }]; h.seeds = [["5.3.3", "5.4"]];
    const r = await run();
    expect(r.path).toEqual([]);
    expect(r.citations[0].clause).toBe("5.3.3");
    expect(r.retrieval).toMatchObject({ origin: "vector_candidates", selected: "5.3.3", stopped: "selected", seeds: [["5.3.3", "5.4"]] });
    expect(r.retrieval!.hops.map((x) => x.outcome)).toEqual(["stuck", "selected"]);
  });
  it("follows a cross-reference and says it was offered", async () => {
    h.replies = [{ action: "stuck" }, { action: "follow", clause: "5.3.5" }, { action: "done" }]; h.seeds = [["5.3.3"]];
    const r = await run();
    expect(r.path).toEqual(["5.3.5"]);
    expect(r.retrieval!.hops[1]).toEqual({ round: 1, from: "5.3.3", to: "5.3.5", offered: true, outcome: "opened" });
  });
  it("flags a real clause the model was never offered, and keeps today's behaviour of accepting it", async () => {
    h.replies = [{ action: "read", clause: "5.4", done: true }];
    const r = await run();
    expect(r.citations[0].clause).toBe("5.4");
    expect(r.retrieval).toMatchObject({ origin: "model_pick", hops: [{ to: "5.4", offered: false, outcome: "selected" }] });
  });
  it("records an invented id, truncated, and stops when nothing is proposed", async () => {
    h.replies = [{ action: "read", clause: "x".repeat(500) }];
    const r = await run();
    expect(r).toMatchObject({ citations: [], retrieval: { stopped: "no_candidates", selected: null, hops: [{ outcome: "unknown_clause", offered: false }] } });
    expect(r.retrieval!.hops[0].to).toHaveLength(40);
  });
  it("treats a reply that is not an action object as invalid instead of stopping the run", async () => {
    for (const reply of [null, ["read", "5.3.3"], "done", 42]) {
      h.replies = [reply]; h.seeds = [];
      const r = await run();
      expect(r.retrieval, JSON.stringify(reply)).toMatchObject({ stopped: "no_candidates", hops: [{ outcome: "invalid_reply", to: null }] });
    }
  });
  it("never sends a clause that is not a string, or not shaped like an id, to the graph", async () => {
    for (const clause of [{ $ne: "" }, 5.3, ["5.3.3"], "5.3.3' OR 1=1 //", "../5.3.3"]) {
      h.replies = [{ action: "read", clause }]; h.seeds = []; h.reads = 0;
      const r = await run();
      expect(h.reads, JSON.stringify(clause)).toBe(0);
      expect(r.citations).toEqual([]);
      expect(r.retrieval!.hops[0].outcome).toMatch(/^(invalid_reply|unknown_clause)$/);
    }
  });
  it("accepts an id with surrounding blanks, as the model sometimes writes it", async () => {
    h.replies = [{ action: "read", clause: " 5.4 ", done: true }];
    expect((await run()).citations[0].clause).toBe("5.4");
  });
  it("reports an exhausted search", async () => {
    h.replies = [{ action: "stuck" }, { action: "stuck" }, { action: "nonsense" }]; h.seeds = [["5.3.3"], ["5.4"]];
    expect((await run()).retrieval).toMatchObject({ stopped: "exhausted", origin: null });
  });
  it("does not read the shared graph, nor call the model, for an organisation that did not ingest the standard", async () => {
    h.ingested = false;
    expect(await run()).toMatchObject({ citations: [], retrieval: { stopped: "standard_not_ingested" } });
    expect([h.reads, h.calls]).toEqual([0, 0]);
  });
});

describe("seed sources (RETRIEVAL_SEEDS)", () => {
  it("by default asks the vector index only and records exactly what it did before", async () => {
    h.replies = [{ action: "stuck" }, { action: "done" }]; h.seeds = [["5.3.3"]];
    const r = await run();
    expect(h.kwQueries).toEqual([]);
    expect(r.retrieval).not.toHaveProperty("fusion");
  });
  it("hybrid: fuses both rankings and records each source's list", async () => {
    process.env.RETRIEVAL_SEEDS = "hybrid";
    h.replies = [{ action: "stuck" }, { action: "done" }];
    h.seeds = [["5.4", "5.3.3"]]; h.keyword = [["5.3.3", "5.3.5"]];
    const r = await run("session set-up");
    expect(r.retrieval!.seeds).toEqual([["5.3.3", "5.4", "5.3.5"]]); // 5.3.3 is ranked by both
    expect(r.retrieval!.fusion).toEqual({ mode: "hybrid", vector: [["5.4", "5.3.3"]], keyword: [["5.3.3", "5.3.5"]] });
    expect(r.citations[0].clause).toBe("5.3.3");
    expect(h.kwQueries).toEqual(["session set up"]);
  });
  it("hybrid: a requirement with no searchable word does not query the keyword index", async () => {
    process.env.RETRIEVAL_SEEDS = "hybrid";
    h.replies = [{ action: "stuck" }, { action: "done" }]; h.seeds = [["5.4"]];
    expect((await run("r")).retrieval!.fusion).toEqual({ mode: "hybrid", vector: [["5.4"]], keyword: [[]] });
    expect(h.kwQueries).toEqual([]);
  });
  it("keyword: pays no embedding, and sends the index a query with no Lucene syntax", async () => {
    process.env.RETRIEVAL_SEEDS = "keyword";
    h.replies = [{ action: "stuck" }, { action: "done" }]; h.keyword = [["5.3.5"]];
    const r = (await import("../lib/graph/nodes/retrieve")).retrieveForRequirement({
      requirement: 'The UE shall* start "T300 OR title:x', orgId: "o", standardId: "lcp100", standardMeta: { spec: "LCP 100", version: "1", release: "R" } });
    expect((await r).citations[0].clause).toBe("5.3.5");
    expect(h.embeds).toBe(0);
    expect(h.kwQueries).toEqual(["the ue shall start t300 or title"]);
  });
  it("stops with no_candidates when neither source proposes anything", async () => {
    process.env.RETRIEVAL_SEEDS = "hybrid";
    h.replies = [{ action: "stuck" }];
    expect((await run("session set-up")).retrieval).toMatchObject({ stopped: "no_candidates", fusion: { vector: [[]], keyword: [[]] } });
  });
});
