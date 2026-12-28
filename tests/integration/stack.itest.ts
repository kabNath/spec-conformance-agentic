// The whole path on REAL services: ingest -> Neo4j + Qdrant -> LangGraph run -> signing sidecar -> Postgres -> evidence navigator.
// Only the model provider is replaced (a stand-in for chat, a local bag-of-words embedder), so no paid call is made. What this
// shows is that the parts fit together; it says nothing about the quality of the retrieval or of the verdicts.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { CLAUSES, IMPL_DOC, STANDARD_META, synth } from "../helpers/world";
import { extractJSON } from "../../lib/json";

const model = vi.hoisted(() => ({ failOn: "" }));
vi.mock("../../lib/clients/openrouter", async (orig) => {
  const real = await orig<typeof import("../../lib/clients/openrouter")>();
  return { ...real,
    llmText: async (system: string, user: string, o: { role?: string } = {}) => synth(o.role ?? "assessor", system, user),
    llmJSON: async (system: string, user: string, o: { role?: string } = {}) => {
      if (model.failOn && system.startsWith("Assess") && user.includes(model.failOn)) throw new Error("provider unavailable");
      return JSON.parse(extractJSON(synth(o.role ?? "assessor", system, user))); } };
});
const embedLocal = (t: string) => {
  const v = new Array<number>(1536).fill(0);
  for (const w of t.toLowerCase().match(/[a-z0-9]+/g) ?? []) v[createHash("sha1").update(w).digest().readUInt16BE(0) % 1536] += 1;
  return v;
};
vi.mock("@langchain/openai", () => ({ OpenAIEmbeddings: class { async embedQuery(t: string) { return embedLocal(t); } } }));
const tenant = vi.hoisted(() => ({ orgId: "" }));
vi.mock("../../lib/tenant", () => ({ requireOrg: async () => ({ orgId: tenant.orgId, userId: "user_it" }) }));

const tag = Date.now().toString(36);
const ORG = `org_it_a_${tag}`, OTHER = `org_it_b_${tag}`, STD = `lcpit${tag}`;
const spec = (over: Record<string, string> = {}) => [
  "5\tProcedures", "General.",
  "5.3\tSession control", "This clause covers the link session.",
  "5.3.3\tSession set-up", over["5.3.3"] ?? CLAUSES["5.3.3"].text + " The update is described in clause 5.3.5.",
  "5.3.5\tSession update", CLAUSES["5.3.5"].text,
  ...(over.drop54 ? [] : ["5.4\tRelease", "The network may release the session at any time."]),
].join("\n");
const embed = async (ts: string[]) => ts.map(embedLocal);

let prisma: typeof import("../../lib/clients/prisma")["prisma"];
let neo: typeof import("../../lib/clients/neo4j");
let ingest: typeof import("../../lib/ingest")["ingestSpec"];
let runId = "";
const input = (text: string, prune = false) => ({ orgId: ORG, standardId: STD, ...STANDARD_META, text, embed, prune });
const evidence = async (rowId: string, q = "", run = runId) => {
  const { GET } = await import("../../app/api/runs/[id]/evidence/[rowId]/route");
  const res = await GET(new Request(`http://t/x${q}`), { params: Promise.resolve({ id: run, rowId }) });
  return { status: res.status, body: await res.json() };
};
const rows = () => prisma.evaluatedRequirement.findMany({ where: { runId, orgId: ORG } });
const rowLike = async (s: string) => (await rows()).find((r) => r.requirement.includes(s))!;

beforeAll(async () => {
  for (const k of ["DATABASE_URL", "NEO4J_URI", "QDRANT_URL", "VIDIMUS_URL", "VIDIMUS_AUTH_TOKEN"]) if (!process.env[k]) throw new Error(`${k} is not set: run scripts/test-integration.sh`);
  ({ prisma } = await import("../../lib/clients/prisma"));
  neo = await import("../../lib/clients/neo4j");
  ({ ingestSpec: ingest } = await import("../../lib/ingest"));
  tenant.orgId = ORG;
  await prisma.organization.createMany({ data: [{ id: ORG, name: ORG }, { id: OTHER, name: OTHER }] });
});
afterAll(async () => {
  await prisma?.organization.deleteMany({ where: { id: { in: [ORG, OTHER] } } });
  await prisma?.$disconnect();
  await neo?.driver().close();
});

describe("ingestion", () => {
  it("writes the clause graph and one vector per clause", async () => {
    expect(await ingest(input(spec()))).toEqual({ clauses: 5, stale: [], pruned: false, duplicates: [] });
    expect(await neo.standardInfo(STD)).toEqual(STANDARD_META);
    expect(await neo.standardInfo(STD + "zz")).toBeNull();
    const c = (await neo.clauseContext(STD, "5.3.3"))!;
    expect(c.ancestors.map((x) => x.clause)).toEqual(["5", "5.3"]);
    expect(c.xrefsOut.map((x) => x.clause)).toEqual(["5.3.5"]);
    expect((await neo.clauseContext(STD, "5.3.5"))!.xrefsIn.map((x) => x.clause)).toEqual(["5.3.3"]);
    expect((await neo.clauseContext(STD, "5.3"))!.children.map((x) => x.clause)).toEqual(["5.3.3", "5.3.5"]);
    expect(await neo.clauseContext(STD, "9.9")).toBeNull();
    const q = await import("../../lib/clients/qdrant");
    expect(await q.hasStandard(ORG, STD)).toBe(true);
    expect(await q.hasStandard(OTHER, STD)).toBe(false);
    expect((await q.searchClauses(ORG, STD, embedLocal("SessionRequest timer T901")))[0]).toBe("5.3.3");
  });
  it("re-ingesting removes references the new text no longer has, reports stale clauses, prunes only on request", async () => {
    const shorter = spec({ "5.3.3": CLAUSES["5.3.3"].text, drop54: "1" });
    expect(await ingest(input(shorter))).toEqual({ clauses: 4, stale: ["5.4"], pruned: false, duplicates: [] });
    expect((await neo.clauseContext(STD, "5.3.3"))!.xrefsOut).toEqual([]);
    expect(await neo.getClause(STD, "5.4")).not.toBeNull();
    expect(await ingest(input(shorter, true))).toEqual({ clauses: 4, stale: ["5.4"], pruned: true, duplicates: [] });
    expect(await neo.getClause(STD, "5.4")).toBeNull();
    const { searchClauses } = await import("../../lib/clients/qdrant");
    expect(await searchClauses(ORG, STD, embedLocal("release session"), 10)).not.toContain("5.4");
    await ingest(input(spec()));
  });
  it("writes nothing when the embedder fails or the text has no clause", async () => {
    const bad = { ...input(spec()), standardId: STD + "x" };
    await expect(ingest({ ...bad, embed: async () => [[1, 2]] })).rejects.toThrow(/nothing was written/);
    await expect(ingest({ ...bad, text: "no heading" })).rejects.toThrow(/no clause heading/);
    expect(await neo.getClause(STD + "x", "5.3.3")).toBeNull();
  });
});

describe("search over several standards", () => {
  it("returns one ranking across standards, scoped to the organisation", async () => {
    const STD2 = STD + "k";
    await ingest({ ...input(["7\tTimers", "General.", "7.1\tKeep-alive", "The terminal shall send a KeepAlive message every thirty seconds while the link is idle."].join("\n")), standardId: STD2 });
    const { createRealDeps } = await import("../../mcp/real-deps");
    const specs = [{ id: STD, ...STANDARD_META, name: "a" }, { id: STD2, ...STANDARD_META, name: "b" }];
    const hits = await createRealDeps().search(ORG, specs, "KeepAlive message idle link", 3);
    expect(hits[0]).toMatchObject({ specId: STD2, citation: { clause: "7.1" } }); // the second standard's hit is not pushed out by the first's
    expect(hits.map((h) => h.score)).toEqual([...hits.map((h) => h.score)].sort((a, b) => b - a));
    expect(hits.length).toBeLessThanOrEqual(3);
    expect(await createRealDeps().search(OTHER, specs, "KeepAlive message idle link", 3)).toEqual([]);
    expect(await (await import("../../lib/clients/qdrant")).searchClausesAcross(ORG, [], embedLocal("x"))).toEqual([]);
  });
});

describe("keyword seeds on the real full-text index", () => {
  it("ranks clauses of one standard, survives hostile text, and feeds a hybrid retrieval", async () => {
    const { keywordQuery } = await import("../../lib/fusion");
    await neo.ensureClauseFulltextIndex();
    const s = neo.driver().session();
    try { await s.run("CALL db.awaitIndexes(60)"); } finally { await s.close(); }
    expect((await neo.keywordClauses(STD, keywordQuery("SessionUpdateComplete message order")!))[0]).toBe("5.3.5");
    expect(await neo.keywordClauses(STD, keywordQuery("KeepAlive idle")!)).toEqual([]); // that clause belongs to another standard
    for (const hostile of ['title:x* AND NOT (y~2 OR "z', "} RETURN 1 //", "\\ / [a TO z] ^9 ?"]) {
      const q = keywordQuery(hostile);
      if (q) await expect(neo.keywordClauses(STD, q)).resolves.toBeInstanceOf(Array);
    }
    const { retrieveForRequirement } = await import("../../lib/graph/nodes/retrieve");
    process.env.RETRIEVAL_SEEDS = "hybrid";
    try {
      const r = await retrieveForRequirement({ requirement: "The terminal answers a SessionUpdate with a SessionUpdateComplete message.", orgId: ORG, standardId: STD, standardMeta: STANDARD_META });
      expect(r.retrieval?.fusion?.mode).toBe("hybrid");
      expect(r.retrieval?.fusion?.keyword[0]).toContain("5.3.5");
      expect(r.citations).toHaveLength(1);
      const other = await retrieveForRequirement({ requirement: "SessionUpdateComplete", orgId: OTHER, standardId: STD, standardMeta: STANDARD_META });
      expect(other.retrieval).toMatchObject({ stopped: "standard_not_ingested" }); // the shared graph is not searched for an organisation that did not ingest it
    } finally { delete process.env.RETRIEVAL_SEEDS; }
  });
});

describe("a conformance run", () => {
  it("completes, is reconciled by the sidecar, and stores every row", async () => {
    runId = (await prisma.conformanceRun.create({ data: { orgId: ORG, name: "it run", status: "running" } })).id;
    const { runConformance } = await import("../../lib/graph/pipeline");
    const summary = await runConformance({ runId, orgId: ORG, standardId: STD, standardMeta: STANDARD_META, implDocText: IMPL_DOC, implDocName: "impl.txt" });
    expect(summary.total).toBe(4);
    const run = await prisma.conformanceRun.findUniqueOrThrow({ where: { id: runId } });
    expect(run.status).toBe("complete");
    const acc = (run.summary as { accounting: { expected: { committed: boolean }; completion: { committed: boolean }; reconciliation: { complete: boolean; evidence_complete: boolean; execution: { status: string; succeeded: boolean }; commitment_time: { basis: string }; checks: { name: string; passed: boolean }[] } } }).accounting;
    expect(acc.expected.committed && acc.completion.committed).toBe(true);
    expect(acc.reconciliation.checks.filter((c) => !c.passed)).toEqual([]);
    expect(acc.reconciliation).toMatchObject({ complete: true, evidence_complete: true, execution: { status: "complete", succeeded: true }, commitment_time: { basis: "declared" } });
    expect(acc.reconciliation.checks.map((c) => c.name)).toEqual(expect.arrayContaining(["signatures", "signer_trust", "chronology", "counters"]));
    expect(await rows()).toHaveLength(4);
  });
  it("the stored attestation still verifies after the round trip through Postgres", async () => {
    const { createRealDeps } = await import("../../mcp/real-deps");
    const { makeOps } = await import("../../mcp/operations");
    const row = await rowLike("starts timer T901");
    const ops = makeOps(createRealDeps(), { orgId: ORG, apiKeyId: "k" } as never);
    expect((await ops.verifyVerdict({ verdict_id: row.id })).out).toMatchObject({ integrity_valid: true, signer_trusted: true });
  });
  it("that breaks half-way keeps its verdicts and signs a manifest that says failed", async () => {
    const id = (await prisma.conformanceRun.create({ data: { orgId: ORG, name: "broken", status: "running" } })).id;
    const { runConformance } = await import("../../lib/graph/pipeline");
    model.failOn = "ignores the parameter order";
    try {
      await expect(runConformance({ runId: id, orgId: ORG, standardId: STD, standardMeta: STANDARD_META, implDocText: IMPL_DOC, implDocName: "impl.txt" }))
        .rejects.toThrow("The run stopped after 2 of 4 requirements");
    } finally { model.failOn = ""; }
    const run = await prisma.conformanceRun.findUniqueOrThrow({ where: { id }, include: { requirements: true } });
    expect(run.status).toBe("failed");
    expect(run.requirements).toHaveLength(2);
    const rec = (run.summary as { accounting: { reconciliation: { complete: boolean; evidence_complete: boolean; execution: { status: string }; checks: { name: string; passed: boolean; ids: string[] }[] } } }).accounting.reconciliation;
    expect(rec).toMatchObject({ complete: false, evidence_complete: false, execution: { status: "failed" } });
    expect(rec.checks.find((c) => c.name === "no_omissions")).toMatchObject({ passed: false, ids: [expect.any(String), expect.any(String)] });
    expect(rec.checks.filter((c) => ["signatures", "signer_trust", "chronology"].includes(c.name)).every((c) => c.passed)).toBe(true);
  });
  it("exports the matrix", async () => {
    const { GET } = await import("../../app/api/runs/[id]/export/route");
    const res = await GET(new Request("http://t/x"), { params: Promise.resolve({ id: runId }) });
    expect(res.status).toBe(200);
    expect(Buffer.from(await res.arrayBuffer()).subarray(0, 2).toString()).toBe("PK");
  });
});

describe("evidence navigator", () => {
  it("shows the cited clause, the quoted sentence and how it was found", async () => {
    const { status, body } = await evidence((await rowLike("starts timer T901")).id);
    expect(status).toBe(200);
    expect(body.cited).toMatchObject({ clause: "5.3.3", state: "unchanged" });
    expect(body.view.text.slice(...body.view.excerpt)).toBe(body.cited.excerpt);
    expect(body.retrieval).toMatchObject({ selected: "5.3.3", origin: "vector_candidates", stopped: "selected" });
  });
  it("opens a neighbour without presenting it as cited", async () => {
    const { body } = await evidence((await rowLike("starts timer T901")).id, "?clause=5.3.5");
    expect(body.view).toMatchObject({ clause: "5.3.5", isCited: false, excerpt: null });
    expect(body.view.xrefsIn.map((x: { clause: string }) => x.clause)).toEqual(["5.3.3"]);
  });
  it("reports a clause that changed after the verdict", async () => {
    const row = await rowLike("starts timer T901");
    await ingest(input(spec({ "5.3.3": CLAUSES["5.3.3"].text.replace("shall apply", "may apply") })));
    const { body } = await evidence(row.id);
    expect(body.cited.state).toBe("changed");
    expect(body.cited.text).toContain("shall apply");
    expect(body.view).toMatchObject({ window: null, excerpt: null });
    await ingest(input(spec()));
    expect((await evidence(row.id)).body.cited.state).toBe("unchanged");
  });
});

describe("navigator on a damaged graph", () => {
  it("lists each neighbour once and never the clause itself, even with a cycle and duplicate edges", async () => {
    const sid = STD + "cyc", s = neo.driver().session();
    try {
      await s.run(`CREATE (a:Clause {standardId:$sid, clause:"1", title:"A", text:"a"}), (b:Clause {standardId:$sid, clause:"1.1", title:"B", text:"b"}),
        (c:Clause {standardId:$sid, clause:"1.1.1", title:"C", text:"c"}),
        (a)-[:CHILD]->(b), (b)-[:CHILD]->(c), (c)-[:CHILD]->(a), (a)-[:CHILD]->(c), (c)-[:XREF]->(b), (c)-[:XREF]->(b), (a)-[:XREF]->(c)`, { sid });
      const ctx = (await neo.clauseContext(sid, "1.1.1"))!;
      expect(ctx.ancestors.map((x) => x.clause)).toEqual(["1", "1.1"]); // the cycle used to list 1.1.1 as its own ancestor, and 1 twice
      expect(ctx.xrefsOut.map((x) => x.clause)).toEqual(["1.1"]);
      expect(ctx.children.map((x) => x.clause)).toEqual(["1"]);
      expect(ctx.omitted).toEqual({ children: 0, xrefsOut: 0, xrefsIn: 0 });
    } finally { await s.run("MATCH (c:Clause {standardId:$sid}) DETACH DELETE c", { sid }); await s.close(); }
  });
});

describe("another organisation", () => {
  it("cannot open the row, nor read the clauses by naming the standard in its own row", async () => {
    const row = await rowLike("starts timer T901");
    const theirs = await prisma.conformanceRun.create({ data: { orgId: OTHER, name: "b", status: "complete", requirements: { create: {
      orgId: OTHER, requirement: "x", source: { documentId: STD }, citations: [], verdict: "insufficient_evidence", confidence: 0, verifier: {}, review: { required: true } } } }, include: { requirements: true } });
    tenant.orgId = OTHER;
    try {
      expect((await evidence(row.id)).status).toBe(404);
      expect((await evidence(theirs.requirements[0].id, "?clause=5.3.3", theirs.id)).status).toBe(403);
    } finally { tenant.orgId = ORG; }
  });
  it("cannot read a clause through the MCP `clause` hint, nor through a run", async () => {
    const { createRealDeps } = await import("../../mcp/real-deps");
    const s = { id: STD, ...STANDARD_META, name: "n" };
    await expect(createRealDeps().citations(OTHER, s, "r", "5.3.3")).rejects.toMatchObject({ code: "clause_not_found" });
    expect((await createRealDeps().citations(ORG, s, "r", "5.3.3")).citations).toHaveLength(1);
    expect(await createRealDeps().citations(OTHER, s, "The terminal starts timer T901 and sends a SessionRequest")).toMatchObject({ citations: [], retrieval: { stopped: "standard_not_ingested" } });
  });
  it("can ingest the same text, but cannot silently replace or prune what the first one's verdicts rest on", async () => {
    const theirs = { ...input(spec()), orgId: OTHER };
    const before = (await neo.getClause(STD, "5.3.3"))!.text;
    const changed = { ...theirs, text: spec({ "5.3.3": "The terminal may do nothing." }) };
    let embedded = false;
    await expect(ingest({ ...changed, embed: async (t) => { embedded = true; return embed(t); } })).rejects.toThrow(/another organisation uses .* 1 clause\(s\).*5\.3\.3/);
    await expect(ingest({ ...theirs, text: spec({ drop54: "1" }), prune: true })).rejects.toThrow(/5\.4/);
    expect(embedded).toBe(false); // refused before the paid call
    expect((await neo.getClause(STD, "5.3.3"))!.text).toBe(before);
    expect(await (await import("../../lib/clients/qdrant")).hasStandard(OTHER, STD)).toBe(false);

    await expect(ingest({ ...theirs, version: "2.0.0" })).rejects.toThrow(/uses .* 1\.0\.0/); // same text, but it would relabel theirs
    expect((await ingest(theirs)).clauses).toBe(5); // the same text is not a conflict
    await expect(ingest(input(spec({ "5.3.3": "The terminal may do nothing." })))).rejects.toThrow(/another organisation/); // nor may the first one
    await ingest({ ...changed, replaceShared: true });
    expect((await neo.getClause(STD, "5.3.3"))!.text).toContain("may do nothing");
  });
});
