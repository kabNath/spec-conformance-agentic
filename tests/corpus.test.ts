import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";
import { corpusQuality, manifestProblems, useProblems, type CorpusDocument } from "../lib/corpus-manifest";

const file = Buffer.from("5.1\tSet-up\nThe terminal shall start, see clause 5.2 and clause 5.9.\n5.2\tEnd\nIt may stop.\n");
const doc: CorpusDocument = { file: "a.txt", sha256: createHash("sha256").update(file).digest("hex"), standardId: "x1", spec: "X 1", version: "1.0.0", release: "Rel-0",
  rightsHolder: "Example Corp", basis: "written_permission", evidence: "letter ref. 1", allowedUses: ["local_storage", "evaluation"], authorisedBy: "N. N.", authorisedOn: "2026-01-02", expiresOn: "2026-06-30" };
const m = (...documents: unknown[]) => ({ version: "corpus-manifest-v1", documents });

it("accepts a full declaration and refuses every incomplete one", () => {
  expect(manifestProblems(m(doc))).toEqual([]);
  for (const k of Object.keys(doc).filter((k) => k !== "expiresOn")) expect(manifestProblems(m({ ...doc, [k]: undefined })), k).toHaveLength(1);
  for (const bad of [{ rightsHolder: "TODO" }, { evidence: "<reference>" }, { allowedUses: [] }, { allowedUses: ["anything"] }, { authorisedOn: "2026-02-30" }, { expiresOn: "soon" }, { note: "x" }, { basis: "found online" }])
    expect(manifestProblems(m({ ...doc, ...bad })), JSON.stringify(bad)).toHaveLength(1);
  expect(manifestProblems(m(doc, doc))).toEqual(["documents[1].file is listed twice"]);
  expect(manifestProblems(null)).toHaveLength(1);
  expect(manifestProblems(m(null)).length).toBeGreaterThan(5);
});
it("an authorisation covers one file, some uses and a period", () => {
  expect(useProblems(doc, file, ["local_storage"], "2026-06-30")).toEqual([]);
  expect(useProblems(doc, Buffer.from("other"), ["local_storage"], "2026-03-01")[0]).toMatch(/SHA-256/);
  expect(useProblems(doc, file, ["external_processing"], "2026-03-01")[0]).toMatch(/not authorised/);
  expect(useProblems(doc, file, [], "2026-07-01")[0]).toMatch(/ended/);
  expect(useProblems(doc, file, [], "2026-01-01")[0]).toMatch(/starts/);
});
it("the quality report counts and never quotes", () => {
  const q = corpusQuality(doc, file.toString());
  expect(q).toMatchObject({ clauses: 2, normative: { shall: 1, may: 1 }, references: { resolved: 1, unresolved: 1 }, warnings: [] });
  expect(JSON.stringify(q)).not.toMatch(/terminal|Set-up/);
  expect(corpusQuality(doc, "only prose").warnings).toContain("no clause heading was recognised");
});
it("ingestion with a manifest refuses another version, or a file that is not listed, before any provider is called", () => {
  const ingest = (version: string, f: string) => spawnSync("node_modules/.bin/tsx", ["scripts/ingest.ts", "o", "lcpdemo", "LCP demo", version, "Rel-0", f, "--corpus", "corpus/corpus.example.json"], { encoding: "utf8", env: { ...process.env, OPENROUTER_API_KEY: "", QDRANT_URL: "http://127.0.0.1:1", NEO4J_URI: "bolt://127.0.0.1:1" } });
  const a = ingest("2.0.0", "examples/ts38331-extrait.txt"), b = ingest("1.0.0", "examples/impl-test.txt");
  expect([a.status, b.status]).toEqual([1, 1]);
  expect(a.stderr).toMatch(/version is "1\.0\.0" in the manifest/);
  expect(b.stderr).toMatch(/is not listed/);
});
