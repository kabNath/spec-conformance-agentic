// runConformance as a whole: long documents, failures half-way, what is stored and what is signed. Model, stores and sidecar are doubles.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLAUSES, fakeAttestResponse, STANDARD_META } from "./helpers/world";

interface Accounting { extraction: Record<string, unknown>; scope: string[] }
interface World { n: number; failAt: number; assessed: number; extractCalls: string[]; rows: unknown[]; replies: unknown;
  updates: { status: string; summary: { total: number; accounting: Accounting } }[]; completion: { verdict_ids: string[] } | null;
  spans: { name: string; traceId: string; spanId: string; parentSpanId?: string; status: { code: number } }[]; posts: number;
  inserts: number; beats: { progress?: { stage: string; rowsStored: number; itemsExtracted?: number; expected?: { committed: boolean; itemCount: number } } }[];
  aliveFor: number }
const w = vi.hoisted((): World => ({ n: 3, failAt: -1, assessed: 0, extractCalls: [], rows: [], updates: [], completion: null, spans: [], posts: 0, replies: null, inserts: 0, beats: [], aliveFor: Infinity }));

vi.mock("../lib/clients/prisma", () => ({ prisma: {
  evaluatedRequirement: { createMany: async ({ data }: { data: Record<string, unknown>[] }) => { w.inserts++; w.rows.push(...data); } },
  rejectedQuote: { createMany: async () => undefined },
  // Every write that touches a run is conditional on it being `running`: `aliveFor` heartbeats later, a sweep "marks it interrupted".
  conformanceRun: { updateMany: async (u: { where: { status?: string }; data: Record<string, unknown> }) => {
    expect(u.where.status).toBe("running");
    if (!("status" in u.data)) { w.beats.push(u.data as World["beats"][0]); return { count: w.beats.length <= w.aliveFor ? 1 : 0 }; }
    if (w.beats.length > w.aliveFor) return { count: 0 };
    w.updates.push(u.data as World["updates"][0]); return { count: 1 };
  } },
} }));
vi.mock("../lib/clients/neo4j", () => ({ getClause: async (_s: string, c: string) => CLAUSES[c] ?? null, neighbours: async () => [] }));
vi.mock("../lib/clients/qdrant", () => ({ hasStandard: async () => true, searchClauses: async () => ["5.3.3"] }));
vi.mock("@langchain/openai", () => ({ OpenAIEmbeddings: class { async embedQuery() { return [0]; } } }));
vi.mock("../lib/clients/openrouter", async (orig) => ({ ...(await orig<object>()),
  llmText: async () => "{}",
  llmJSON: async (system: string, user: string) => {
    if (system.startsWith("Extract")) { w.extractCalls.push(user); return w.replies ?? { requirements: Array.from({ length: w.n }, (_, i) => ({ requirement: `The terminal starts timer T901, case ${i}` })) }; }
    if (system.startsWith("You navigate")) return /CURRENT/.test(user) ? { action: "done" } : /CANDIDATE/.test(user) ? { action: "read", clause: "5.3.3" } : { action: "stuck" };
    if (system.startsWith("Assess")) { if (w.assessed++ === w.failAt) throw new Error("secret-host.internal refused: The terminal"); return { verdict: "conformant", confidence: 0.95, quote: "the terminal shall apply the default channel parameters" }; }
    return { agrees: true, confidence: 0.9, note: "" };
  } }));

const run = async (text = "doc") => (await import("../lib/graph/pipeline")).runConformance({ runId: "r1", orgId: "o1", standardId: "s", standardMeta: STANDARD_META, implDocText: text, implDocName: "i.txt" });

beforeEach(() => {
  Object.assign(w, { n: 3, failAt: -1, assessed: 0, extractCalls: [], rows: [], updates: [], completion: null, spans: [], posts: 0, replies: null, inserts: 0, beats: [], aliveFor: Infinity });
  for (const [k, v] of Object.entries({ VIDIMUS_AUTH_TOKEN: "fixture-token-not-a-secret-0123456789", VIDIMUS_URL: "http://svc.invalid", VIDIMUS_OTLP_ENDPOINT: "http://otlp.invalid", VIDIMUS_OTLP_TOKEN: "t", CORPUS_BASELINE_FILE: "" })) vi.stubEnv(k, v);
  for (const k of ["GAP_GUARD", "OPENROUTER_MODEL", "OPENROUTER_VERIFIER_MODEL", "EXTRACT_MAX_WINDOWS"]) vi.stubEnv(k, undefined);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)), path = new URL(url).pathname;
    if (path === "/v1/traces") { w.posts++; w.spans.push(...body.resourceSpans[0].scopeSpans[0].spans); return new Response("{}"); }
    if (path === "/manifest/complete") w.completion = body;
    return new Response(JSON.stringify(path === "/attest" ? fakeAttestResponse(body) : path === "/manifest/reconcile" ? { complete: true, checks: [], note: "" } : { manifest: body, manifest_sha256: "a".repeat(64), created: true }), { status: 200 });
  });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("a run", () => {
  it("can hold more requirements than LangGraph's default step limit allows (11)", async () => {
    w.n = 60;
    expect((await run()).total).toBe(60);
    expect(w.rows).toHaveLength(60);
  });
  it("that stops half-way keeps its verdicts, and says so in the store and in the signed manifest", async () => {
    w.n = 5; w.failAt = 3;
    await expect(run()).rejects.toThrow("The run stopped after 3 of 5 requirements. The verdicts already made are kept.");
    expect(w.rows).toHaveLength(3);
    expect(w.updates).toMatchObject([{ status: "failed", summary: { total: 3 } }]);
    expect(w.completion).toMatchObject({ status: "failed", committed_count: 5 });
    expect(w.completion!.verdict_ids).toHaveLength(3);
  });
  it("without any requirement is a failure, not a clean result", async () => {
    w.replies = { requirements: [{ requirement: " " }, { requirement: null }, null] };
    await expect(run()).rejects.toThrow("No requirement was found");
    expect(w.updates).toMatchObject([{ status: "failed" }]);
    expect(w.completion).toBeNull();
  });
  it("records what was used, not which variables are set", async () => {
    await run();
    expect(w.completion).toMatchObject({ status: "complete", calibration_version: "cal-test", guard_config: { gapGuard: "verifier" }, model_ids: { assessor: "anthropic/claude-sonnet-4.6", verifier: "unset" } });
  });
});

describe("a run that can be killed", () => {
  it("stores each verdict as soon as it is made, and says in its heartbeat how far it got", async () => {
    w.n = 3;
    await run();
    expect(w.inserts).toBe(3); // one row per step, not one batch at the end
    expect(w.rows).toHaveLength(3);
    const committed = w.beats.find((b) => b.progress?.expected);
    expect(committed?.progress).toMatchObject({ stage: "committed", rowsStored: 0, itemsExtracted: 3, expected: { committed: true, itemCount: 3 } });
    expect(w.beats.map((b) => b.progress?.rowsStored).filter((n) => n !== undefined)).toEqual(expect.arrayContaining([1, 2, 3]));
    expect(w.beats.at(-1)?.progress?.stage).toBe("storing");
  });
  it("records whether the expected manifest was committed before any assessment, even when the sidecar was down", async () => {
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (new URL(url).pathname === "/manifest/expected") throw new Error("connect ECONNREFUSED");
      return real(url, init);
    });
    await run();
    expect(w.beats.find((b) => b.progress?.expected)?.progress?.expected).toMatchObject({ committed: false, itemCount: 3 });
  });
  it("declared interrupted while it runs: it stops paying, keeps its verdicts, sends no completion and keeps the interrupted record", async () => {
    w.n = 5; w.aliveFor = 4; // start, extract, commit, first verdict; the 5th heartbeat finds the row no longer running
    await expect(run()).rejects.toThrow("recorded as interrupted while it was still executing");
    expect(w.assessed).toBeLessThan(5);
    expect(w.rows.length).toBeGreaterThanOrEqual(1);
    expect(w.completion).toBeNull(); // the interrupted record says no completion was sent: it stays true
    expect(w.updates).toEqual([]); // neither `failed` nor `complete` overwrites `interrupted`
    // The step that was in flight when the run stopped is not cancelled (a model call cannot be taken back); it finishes in
    // the background and its result is dropped. Let it end here so it does not run inside the next test.
    await new Promise((r) => setTimeout(r, 100));
  });
});

describe("a long document", () => {
  const long = Array.from({ length: 700 }, (_, i) => `Line ${i} of the implementation document.`).join("\n");
  it("is read up to 12,000 characters by default, and the run says how much was left", async () => {
    await run(long);
    expect(w.extractCalls).toHaveLength(1);
    const { accounting } = w.updates[0].summary;
    expect(accounting.extraction).toMatchObject({ charsRead: 12000, charsTotal: long.length, truncated: true });
    expect(accounting.scope.join()).toContain("ONLY THE FIRST 12000 OF");
  });
  it("is read whole when more windows are allowed, without cutting a line or counting a requirement twice", async () => {
    vi.stubEnv("EXTRACT_MAX_WINDOWS", "10");
    expect((await run(long)).total).toBe(3); // the same three from every window
    const { extractionWindows } = await import("../lib/graph/nodes/extract");
    const parts = extractionWindows(long, 10);
    expect(parts.join("")).toBe(long);
    expect(parts.slice(0, -1).every((p) => p.endsWith("\n") && p.length <= 12000)).toBe(true);
    expect(w.extractCalls).toHaveLength(parts.length);
    expect(w.updates[0].summary.accounting.extraction.truncated).toBe(false);
  });
});

it("telemetry covers each step of the run and carries no document content, not even through an error", async () => {
  w.n = 2; w.failAt = 1;
  await run().catch(() => undefined);
  expect(w.posts).toBe(1); // the receiver keeps one request per trace: sent one by one, only the last span survived
  const root = w.spans.find((s) => s.name === "conformance.run")!;
  expect(w.spans.filter((s) => s !== root).every((s) => s.parentSpanId === root.spanId)).toBe(true);
  expect(w.spans.map((s) => s.name).sort()).toEqual(["conformance.commit", "conformance.evaluate", "conformance.evaluate", "conformance.extract", "conformance.retrieve", "conformance.retrieve", "conformance.run", "conformance.store"]);
  expect(new Set(w.spans.map((s) => s.traceId)).size).toBe(1);
  expect(w.spans.filter((s) => s.status.code === 2).map((s) => s.name).sort()).toEqual(["conformance.evaluate", "conformance.run"]);
  expect(JSON.stringify(w.spans)).not.toMatch(/terminal|secret-host|T901/);
});

describe("telemetry of a sidecar the run swallowed", () => {
  type Attr = { key: string; value: { boolValue?: boolean; stringValue?: string } };
  const span = (name: string) => w.spans.find((s) => s.name === name) as unknown as { status: { code: number; message?: string }; attributes: Attr[] };
  const attr = (name: string, key: string) => span(name).attributes.find((a) => a.key === key)?.value.boolValue;
  const down = (paths: string[]) => {
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (paths.includes(new URL(url).pathname)) throw new Error("connect ECONNREFUSED secret-host.internal:4319");
      return real(url, init);
    });
  };
  it("a healthy run: commit and store spans are ok and say the manifests were reconciled", async () => {
    await run();
    expect(span("conformance.commit").status.code).toBe(1);
    expect(span("conformance.store").status.code).toBe(1);
    expect([attr("conformance.commit", "manifest.committed"), attr("conformance.store", "manifest.reconciled")]).toEqual([true, true]);
  });
  it("no commitment: the run completes, the commit span is an error with a fixed label", async () => {
    down(["/manifest/expected"]);
    expect((await run()).total).toBe(3);
    expect(span("conformance.commit").status).toEqual({ code: 2, message: "ManifestNotCommitted" });
    expect(attr("conformance.commit", "manifest.committed")).toBe(false);
    expect(span("conformance.store").status.code).toBe(1); // already reported once, by the commit span
  });
  it("reconciliation unavailable: the store span is an error, and no message leaks a host", async () => {
    down(["/manifest/reconcile"]);
    expect((await run()).total).toBe(3);
    expect(span("conformance.store").status).toEqual({ code: 2, message: "ReconciliationUnavailable" });
    expect([attr("conformance.store", "manifest.completion_committed"), attr("conformance.store", "manifest.reconciled")]).toEqual([true, false]);
    expect(JSON.stringify(w.spans)).not.toMatch(/secret-host|ECONNREFUSED/);
  });
  it("completion not committed: labelled as such", async () => {
    down(["/manifest/complete"]);
    await run();
    expect(span("conformance.store").status).toEqual({ code: 2, message: "CompletionNotCommitted" });
  });
});
