import { describe, expect, it, vi, beforeEach } from "vitest";
import { evidenceState, readEvidence, type EvidenceDeps } from "../lib/evidence";
import { NAV_LIST_MAX, locateExcerpt, navigatorList, segments } from "../lib/evidence-text";
import { clauseDigest } from "../lib/corpus-integrity";
import type { ClauseContext } from "../lib/clients/neo4j";
import type { ClauseCitation } from "../lib/conformance-contract";

const TEXT = "5.3.5\tSession update\nIntro line.\nThe terminal shall  apply\nthe parameters in order.\nTail.";
const cite = (over: Partial<ClauseCitation> = {}): ClauseCitation => ({ spec: "LCP 100", version: "1", release: "R", clause: "5.3.5",
  text: TEXT, charStart: 0, charEnd: TEXT.length, excerpt: "The terminal shall apply the parameters in order.", normative: "shall", display: "LCP §5.3.5", ...over });
const ctx = (clause: string, text: string): ClauseContext => ({ node: { clause, title: "T", text, normative: "shall" }, ancestors: [], children: [], xrefsOut: [], xrefsIn: [] });

describe("locateExcerpt", () => {
  it("returns the original offsets across collapsed white space", () => {
    const r = locateExcerpt(TEXT, "The terminal shall apply the parameters in order.")!;
    expect(TEXT.slice(...r)).toBe("The terminal shall  apply\nthe parameters in order.");
  });
  it("does not accept a paraphrase, a case change or nothing", () => {
    for (const q of ["The terminal must apply", "the terminal shall apply", "", undefined]) expect(locateExcerpt(TEXT, q)).toBeNull();
  });
  it("prefers the occurrence the assessor read", () => {
    const t = "a b c d. a b c d.";
    expect(locateExcerpt(t, "a b c d.")).toEqual([0, 8]);
    expect(locateExcerpt(t, "a b c d.", [9, 17])).toEqual([9, 17]);
  });
});

describe("segments", () => {
  it("never loses or duplicates a character", () => {
    for (const [w, e] of [[null, null], [[3, 20], [5, 9]], [[0, TEXT.length], null], [[3, 20], [3, 20]], [null, [4, 8]]] as const) {
      expect(segments(TEXT, w as never, e as never).map((s) => s.text).join("")).toBe(TEXT);
    }
    expect(segments("abcdef", [1, 5], [2, 4]).map((s) => [s.text, s.kind])).toEqual(
      [["a", "outside"], ["b", "window"], ["cd", "excerpt"], ["e", "window"], ["f", "outside"]]);
  });
});

describe("evidenceState", () => {
  it("uses the whole-clause digest when the row has one, even if the window still matches", () => {
    const c = cite({ text: "Intro", charStart: 0, charEnd: 5 });
    expect(evidenceState(c, clauseDigest("Intro. Shall not."), "Intro. Shall not.")).toBe("unchanged");
    expect(evidenceState(c, clauseDigest("Intro. Shall not."), "Intro. Shall.")).toBe("changed");
  });
  it("says less for a row without a digest, and reports a missing clause", () => {
    expect(evidenceState(cite(), undefined, TEXT + " more")).toBe("window_unchanged");
    expect(evidenceState(cite(), undefined, "other")).toBe("changed");
    expect(evidenceState(cite({ charStart: undefined }), undefined, TEXT)).toBe("changed");
    expect(evidenceState(cite(), clauseDigest(TEXT), null)).toBe("missing");
  });
});

describe("readEvidence", () => {
  let graph: Record<string, string>;
  let deps: EvidenceDeps & { clause: ReturnType<typeof vi.fn>; hasStandard: ReturnType<typeof vi.fn> };
  const at = { orgId: "org_a", runId: "run", rowId: "row" };
  beforeEach(() => {
    graph = { "5.3.5": TEXT, "5.3.3": "neighbour" };
    deps = {
      row: vi.fn(async (org, run, row) => org === "org_a" && run === "run" && row === "row"
        ? { source: { documentId: "lcp100" }, citations: [cite()], trace: { integrity: { actual: clauseDigest(TEXT) } }, retrievalPath: [] } : null),
      hasStandard: vi.fn(async (org: string) => org === "org_a"),
      clause: vi.fn(async (_s: string, c: string) => (graph[c] === undefined ? null : ctx(c, graph[c]))),
    } as never;
  });

  it("shows the cited clause with its highlight", async () => {
    const r = await readEvidence(deps, at);
    if (r.status !== 200) throw new Error("status " + r.status);
    expect(r.body.cited?.state).toBe("unchanged");
    expect(TEXT.slice(...r.body.view!.excerpt!)).toContain("shall  apply");
  });
  it("highlights nothing on a clause that changed, and keeps the judged text", async () => {
    graph["5.3.5"] = TEXT.replace("shall", "may");
    const r = await readEvidence(deps, at);
    if (r.status !== 200) throw new Error("status " + r.status);
    expect(r.body.cited).toMatchObject({ state: "changed", text: TEXT });
    expect(r.body.view).toMatchObject({ window: null, excerpt: null });
  });
  it("still answers when the cited clause is gone", async () => {
    delete graph["5.3.5"];
    const r = await readEvidence(deps, at);
    expect(r).toMatchObject({ status: 200, body: { cited: { state: "missing" }, view: null } });
  });
  it("marks a neighbour as not cited and keeps the state of the cited clause in view", async () => {
    graph["5.3.5"] = "rewritten";
    const r = await readEvidence(deps, { ...at, clause: "5.3.3" });
    expect(r).toMatchObject({ status: 200, body: { cited: { state: "changed" }, view: { clause: "5.3.3", isCited: false, window: null, excerpt: null } } });
  });
  it("refuses another organisation's row without reading the graph", async () => {
    expect(await readEvidence(deps, { ...at, orgId: "org_b" })).toMatchObject({ status: 404 });
    expect(deps.clause).not.toHaveBeenCalled();
  });
  it("refuses to read a standard this organisation has not ingested, whatever its own row says", async () => {
    deps.hasStandard.mockResolvedValue(false);
    expect(await readEvidence(deps, { ...at, clause: "5.3.3" })).toMatchObject({ status: 403 });
    expect(deps.clause).not.toHaveBeenCalled();
  });
  it("rejects a malformed clause id and reports an unknown one", async () => {
    expect(await readEvidence(deps, { ...at, clause: "5' OR 1" })).toMatchObject({ status: 400 });
    expect(await readEvidence(deps, { ...at, clause: "9.9" })).toMatchObject({ status: 404 });
  });
  it("a row without citation shows the search only", async () => {
    deps.row = async () => ({ source: { documentId: "lcp100" }, citations: [], trace: null, retrievalPath: null });
    expect(await readEvidence(deps, at)).toEqual({ status: 200, body: { cited: null, view: null, retrieval: null, path: [] } });
  });
});

describe("navigatorList", () => {
  const ref = (clause: string) => ({ clause, title: `t${clause}`, normative: null });
  it("keeps one entry per clause, never the viewed clause, in section order", () => {
    const r = navigatorList("5.3", [ref("5.10"), ref("5.2"), ref("5.3"), ref("5.2"), ref("A.1"), ref("5.9")]);
    expect(r.list.map((x) => x.clause)).toEqual(["5.2", "5.9", "5.10", "A.1"]);
    expect(r.omitted).toBe(0);
  });
  it("is bounded and says how many were left out", () => {
    const many = Array.from({ length: NAV_LIST_MAX + 37 }, (_, i) => ref(`7.${i + 1}`));
    const r = navigatorList("1", many);
    expect(r.list).toHaveLength(NAV_LIST_MAX);
    expect(r.omitted).toBe(37);
    expect(r.list[0].clause).toBe("7.1");
    expect(navigatorList("1", many, 0)).toMatchObject({ list: [], omitted: NAV_LIST_MAX + 37 });
  });
  it("drops malformed entries instead of failing the view", () => {
    expect(navigatorList("1", [null as never, { title: "x" } as never, ref("2")]).list.map((x) => x.clause)).toEqual(["2"]);
  });
});

describe("readEvidence passes the omitted counts through", () => {
  it("only when the graph reported them", async () => {
    const deps = (c: ClauseContext): EvidenceDeps => ({
      row: async () => ({ source: { documentId: "s" }, citations: [cite()], trace: {}, retrievalPath: [] }),
      hasStandard: async () => true, clause: async () => c,
    });
    const r = await readEvidence(deps({ ...ctx("5.3.5", TEXT), omitted: { children: 0, xrefsOut: 0, xrefsIn: 12 } }), { orgId: "o", runId: "r", rowId: "w" });
    expect(r.status === 200 && r.body.view?.omitted).toEqual({ children: 0, xrefsOut: 0, xrefsIn: 12 });
    const old = await readEvidence(deps(ctx("5.3.5", TEXT)), { orgId: "o", runId: "r", rowId: "w" });
    expect(old.status === 200 && old.body.view).not.toHaveProperty("omitted");
  });
});
