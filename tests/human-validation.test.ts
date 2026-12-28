// Tests of the human-validation tooling (docs/HUMAN_VALIDATION_PROTOCOL.md).
// EVERY annotation in this file is a SYNTHETIC TEST FIXTURE generated in memory. None is a human label, none is written to disk,
// and none may ever be reported as a validation result.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  agreementReport, blankAnnotations, buildPackage, cohenKappa, csvToAnnotations, itemsOf, kappaAnalyticCi, kappaBootstrapCi, loadExtractionSet,
  packageToCsv, parseCsv, PROPOSED_THRESHOLDS, QUESTIONS, reportMarkdown, validateAnnotations, ADJUDICATION_FORMAT,
  type Adjudication, type Annotations, type Package,
} from "../lib/human-validation";
import { packageToHtml } from "../lib/human-validation-form";

const DIR = "demo/extraction-set";
const set = loadExtractionSet(DIR);

const SYNTHETIC = "SYNTHETIC TEST FIXTURE, not a human annotation";
/** Synthetic annotations: every answer is the "accept" answer, then `edit` changes some. */
function synthetic(pkg: Package, edit: (l: Record<string, unknown>) => void = () => {}): Annotations {
  const a = blankAnnotations(pkg);
  a.annotator.qualification = SYNTHETIC;
  for (const k of Object.keys(a.annotator.declaration)) (a.annotator.declaration as Record<string, boolean>)[k] = true;
  a.started_at = "2026-12-01T09:00:00Z"; a.completed_at = "2026-12-01T10:30:00Z"; a.minutes_spent = 90;
  for (const l of a.labels as Record<string, unknown>[]) {
    for (const k of ["is_requirement", "faithful", "source_correct", "atomic"]) if (k in l) l[k] = "yes";
    if ("modality" in l) l.modality = "correct";
    if ("states_requirement" in l) l.states_requirement = "no";
    if ("missing" in l) l.missing = "no";
    edit(l);
  }
  return a;
}
const pkgA = buildPackage(set, "synthetic-a", "seed-1");
const pkgB = buildPackage(set, "synthetic-b", "seed-1");

describe("extraction set binding", () => {
  it("hash = sha256 of the sha256sum manifest of the data files, sorted by name", () => {
    const names = readdirSync(DIR).filter((f) => /^doc-\d+\.(txt|expected\.json)$/.test(f)).sort();
    const manifest = names.map((n) => `${createHash("sha256").update(readFileSync(`${DIR}/${n}`)).digest("hex")}  ${n}\n`).join("");
    expect(set.setHash).toBe(createHash("sha256").update(manifest).digest("hex"));
    expect(set.files).toHaveLength(30);
  });
  it("items: 65 requirements, 14 non-requirement sentences, 15 documents, unique ids", () => {
    const items = itemsOf(set);
    expect(items.filter((i) => i.kind === "requirement")).toHaveLength(65);
    expect(items.filter((i) => i.kind === "non_requirement_sentence")).toHaveLength(14);
    expect(items.filter((i) => i.kind === "document")).toHaveLength(15);
    expect(new Set(items.map((i) => i.item_id)).size).toBe(items.length);
    expect(new Set(items.map((i) => i.hash)).size).toBe(items.length);
  });
});

describe("packages", () => {
  it("are deterministic for one annotator and seed, and ordered differently for another annotator or seed", () => {
    expect(JSON.stringify(buildPackage(set, "synthetic-a", "seed-1"))).toBe(JSON.stringify(pkgA));
    const ids = (p: Package) => p.section_a.map((i) => i.item_id).join();
    expect(ids(pkgB)).not.toBe(ids(pkgA));
    expect(ids(buildPackage(set, "synthetic-a", "seed-2"))).not.toBe(ids(pkgA));
    expect(pkgA.package_id).not.toBe(pkgB.package_id);
  });
  it("hold every item once, the set hash, and no answer", () => {
    expect([...pkgA.section_a, ...pkgA.section_b].map((i) => i.item_id).sort()).toEqual(itemsOf(set).map((i) => i.item_id).sort());
    expect(pkgA.set.hash).toBe(set.setHash);
    const blank = blankAnnotations(pkgA);
    for (const l of blank.labels as Record<string, unknown>[]) for (const k of ["is_requirement", "faithful", "modality", "modality_expected", "source_correct", "atomic", "states_requirement", "missing"])
      if (k in l) expect(l[k]).toBeNull();
    expect(Object.values(blank.annotator.declaration).every((v) => v === false)).toBe(true);
    expect(validateAnnotations(set, blank).length).toBeGreaterThan(94);
  });
  it("refuse an annotator id that names a model or a bot, and malformed ids", () => {
    for (const id of ["claude-1", "gpt4o", "my-llm", "review-bot", "ai-annotator", "gemini", "x"]) expect(() => buildPackage(set, id, "s"), id).toThrow();
    expect(() => buildPackage(set, "synthetic-a", "")).toThrow();
  });
  it("HTML form: self-contained, network forbidden by CSP, nothing pre-checked, embeds the package", () => {
    const html = packageToHtml(pkgA);
    expect(html).toContain(`http-equiv="Content-Security-Policy" content="default-src 'none'`);
    expect(html).not.toMatch(/(src|href)\s*=\s*["']?(https?:)?\/\//i);
    expect(html).not.toMatch(/<link\b|@import|fetch\(|XMLHttpRequest|<form\b/);
    expect(html).not.toMatch(/\schecked[\s>=]/);
    const data = JSON.parse(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/.exec(html)![1]);
    expect(data.pkg).toEqual(pkgA);
    expect(data.blank).toEqual(blankAnnotations(pkgA));
  });
  it("HTML form: data cannot break out of its script element", () => {
    const hostile = { ...pkgA, documents: [{ ...pkgA.documents[0], text: "</script><script>alert(1)</script>" }, ...pkgA.documents.slice(1)] };
    const html = packageToHtml(hostile);
    expect(html.match(/<\/script>/g)).toHaveLength(2);
  });
});

describe("validator", () => {
  it("accepts a complete synthetic file", () => {
    expect(validateAnnotations(set, synthetic(pkgA), { expectedAnnotatorId: "synthetic-a" })).toEqual([]);
  });
  const bad: [string, (a: Annotations) => void, RegExp][] = [
    ["set changed", (a) => { a.set_hash = "0".repeat(64); }, /set_hash/],
    ["item text changed", (a) => { a.labels[0].hash = "f".repeat(64); }, /hash does not match/],
    ["item missing", (a) => { a.labels.pop(); }, /has no label/],
    ["item twice", (a) => { a.labels.push({ ...a.labels[0] }); }, /labelled twice/],
    ["unknown item", (a) => { a.labels.push({ item_id: "doc-99/r1", hash: "x" }); }, /unknown item/],
    ["unanswered", (a) => { (a.labels.find((l) => "faithful" in l) as Record<string, unknown>).faithful = null; }, /faithful is not answered/],
    ["invalid option", (a) => { (a.labels.find((l) => "atomic" in l) as Record<string, unknown>).atomic = "maybe"; }, /not one of/],
    ["foreign field", (a) => { (a.labels.find((l) => "states_requirement" in l) as Record<string, unknown>).faithful = "yes"; }, /does not belong/],
    ["declaration", (a) => { a.annotator.declaration.no_ai_assistance_for_labels = false; }, /no_ai_assistance_for_labels/],
    ["machine id", (a) => { a.annotator.id = "claude-annotator"; }, /model or a bot/],
    ["other annotator", (a) => { a.annotator.id = "synthetic-c"; }, /not the expected|package_id/],
    ["package id", (a) => { a.package_id = "0000000000000000"; }, /package_id/],
    ["no qualification", (a) => { a.annotator.qualification = ""; }, /qualification/],
    ["dates", (a) => { a.completed_at = "2026-11-30T10:00:00Z"; }, /before started_at/],
    ["minutes", (a) => { a.minutes_spent = 0; }, /minutes_spent/],
    ["modality incorrect without the right one", (a) => { const l = a.labels.find((x) => "modality" in x)!; l.modality = "incorrect"; }, /modality_expected must be/],
    ["modality_expected without incorrect", (a) => { const l = a.labels.find((x) => "modality" in x)!; l.modality_expected = "may"; }, /modality is not "incorrect"/],
    ["missing yes, nothing written", (a) => { const l = a.labels.find((x) => "missing" in x)!; l.missing = "yes"; }, /no missing requirement is written/],
    ["missing requirement without sentence", (a) => { const l = a.labels.find((x) => "missing" in x)!; l.missing = "yes"; l.missing_requirements = [{ source_sentence: 99, text: "t" }]; }, /valid source_sentence/],
  ];
  for (const [name, edit, re] of bad) it(`refuses: ${name}`, () => {
    const a = synthetic(pkgA); edit(a);
    const errs = validateAnnotations(set, a, { expectedAnnotatorId: "synthetic-a" });
    expect(errs.some((e) => re.test(e)), errs.join("\n")).toBe(true);
  });
  it("refuses non-objects", () => {
    expect(validateAnnotations(set, null)).toEqual(["not a JSON object"]);
  });
});

describe("CSV work sheet", () => {
  it("parses quotes, commas and line breaks", () => {
    expect(parseCsv('a,"b, c","d ""e""\nf"\r\n1,2,3\n')).toEqual([["a", "b, c", 'd "e"\nf'], ["1", "2", "3"]]);
  });
  it("round trip: blank sheet → filled (synthetic) → return file that validates", () => {
    const rows = parseCsv(packageToCsv(pkgA));
    const h = rows[0];
    expect(rows).toHaveLength(1 + 94);
    for (const r of rows.slice(1)) for (const k of ["is_requirement", "faithful", "modality", "source_correct", "atomic", "states_requirement", "missing", "comment"]) expect(r[h.indexOf(k)]).toBe("");
    const set_ = (r: string[], k: string, v: string) => { r[h.indexOf(k)] = v; };
    for (const r of rows.slice(1)) {
      const kind = r[h.indexOf("kind")];
      if (kind === "requirement") { for (const k of ["is_requirement", "faithful", "source_correct", "atomic"]) set_(r, k, "yes"); set_(r, "modality", "correct"); }
      if (kind === "non_requirement_sentence") set_(r, "states_requirement", "no");
      if (kind === "document") set_(r, "missing", "no");
    }
    const d = rows.find((r) => r[h.indexOf("kind")] === "document")!;
    set_(d, "missing", "yes"); set_(d, "missing_requirements", "1: The terminal shall do a synthetic thing | 2: Another, synthetic");
    const csv = rows.map((r) => r.map((c) => (/[",\n\r]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n");
    const s = synthetic(pkgA);
    const a = csvToAnnotations(csv, pkgA, { annotator: s.annotator, started_at: s.started_at, completed_at: s.completed_at, minutes_spent: s.minutes_spent });
    expect(validateAnnotations(set, a)).toEqual([]);
    expect(a.labels.find((l) => l.item_id === d[h.indexOf("item_id")])!.missing_requirements).toEqual([
      { source_sentence: 1, text: "The terminal shall do a synthetic thing" }, { source_sentence: 2, text: "Another, synthetic" }]);
  });
  it("an empty cell stays unanswered (the converter never fills an answer)", () => {
    const s = synthetic(pkgA);
    const a = csvToAnnotations(packageToCsv(pkgA), pkgA, { annotator: s.annotator, started_at: s.started_at, completed_at: s.completed_at, minutes_spent: 1 });
    expect(validateAnnotations(set, a).filter((e) => /not answered/.test(e))).toHaveLength(65 * 5 + 14 + 15);
  });
});

describe("agreement statistics", () => {
  // 2 x 2 table: yes/yes 20, yes/no 5, no/yes 10, no/no 15 → po 0.70, pe 0.50, kappa 0.40.
  const A = [...Array(25).fill("yes"), ...Array(25).fill("no")];
  const B = [...Array(20).fill("yes"), ...Array(5).fill("no"), ...Array(10).fill("yes"), ...Array(15).fill("no")];
  it("Cohen's kappa on a hand-computed table", () => {
    const k = cohenKappa(A, B);
    expect(k.n).toBe(50); expect(k.po).toBeCloseTo(0.7, 10); expect(k.pe).toBeCloseTo(0.5, 10); expect(k.kappa).toBeCloseTo(0.4, 10);
    expect(k.categories).toEqual({ no: [25, 20], yes: [25, 30] });
  });
  it("analytic CI: kappa ± 1.96 · sqrt(po(1-po) / (n (1-pe)^2))", () => {
    const [lo, hi] = kappaAnalyticCi(cohenKappa(A, B))!;
    const se = Math.sqrt((0.7 * 0.3) / (50 * 0.25));
    expect(lo).toBeCloseTo(0.4 - 1.959964 * se, 6); expect(hi).toBeCloseTo(0.4 + 1.959964 * se, 6);
  });
  it("bootstrap CI: reproducible, contains the estimate, close to the analytic width", () => {
    const b1 = kappaBootstrapCi(A, B, 2000, "t"), b2 = kappaBootstrapCi(A, B, 2000, "t");
    expect(b1).toEqual(b2);
    const [lo, hi] = b1.ci!;
    expect(lo).toBeLessThan(0.4); expect(hi).toBeGreaterThan(0.4);
    expect(hi - lo).toBeGreaterThan(0.3); expect(hi - lo).toBeLessThan(0.7);
  });
  it("kappa is undefined (not 1) when both raters use one single category; 1 for perfect agreement with variation", () => {
    expect(cohenKappa(["yes", "yes"], ["yes", "yes"]).kappa).toBeNull();
    expect(kappaAnalyticCi(cohenKappa(["yes"], ["yes"]))).toBeNull();
    expect(cohenKappa(["yes", "no", "unsure"], ["yes", "no", "unsure"]).kappa).toBe(1);
    expect(cohenKappa([], []).kappa).toBeNull();
    expect(() => cohenKappa(["a"], [])).toThrow();
  });
});

describe("report", () => {
  const firstReq = (p: Package) => p.section_a.filter((i) => i.kind === "requirement").map((i) => i.item_id).sort();
  const reqIds = firstReq(pkgA);
  const docId = "doc-01";
  const A = synthetic(pkgA, (l) => {
    if (l.item_id === reqIds[0]) l.faithful = "no";
    if (l.item_id === reqIds[1]) { l.modality = "incorrect"; l.modality_expected = "may"; }
    if (l.item_id === docId) { l.missing = "yes"; l.missing_requirements = [{ source_sentence: 1, text: "synthetic missing requirement" }]; }
  });
  const B = synthetic(pkgB, (l) => {
    if (l.item_id === reqIds[0]) l.faithful = "no";
    if (l.item_id === reqIds[2]) l.atomic = "unsure";
  });
  it("statistics per question, item status, proposed thresholds labelled as such", () => {
    const r = agreementReport(set, A, B, undefined, { reps: 300 });
    expect(r.questions.map((q) => `${q.kind}/${q.question}`)).toEqual([
      ...QUESTIONS.requirement.map((q) => `requirement/${q.key}`), "non_requirement_sentence/states_requirement", "document/missing"]);
    const faithful = r.questions.find((q) => q.question === "faithful")!;
    expect(faithful.n).toBe(65); expect(faithful.percentAgreement).toBe(1); expect(faithful.kappa).toBe(1);
    expect(r.questions.find((q) => q.question === "states_requirement")!.kappa).toBeNull();
    const status = (id: string) => r.items.find((s) => s.item_id === id)!.status;
    expect(status(reqIds[0])).toBe("rejected");
    expect(status(reqIds[1])).toBe("needs_adjudication");
    expect(status(reqIds[2])).toBe("needs_adjudication");
    expect(status(docId)).toBe("needs_adjudication");
    expect(status(reqIds[3])).toBe("accepted");
    expect(r.summary).toMatchObject({ requirementItems: 65, accepted: 62, rejected: 1, needsAdjudication: 3, setAcceptedAsIs: false });
    expect(r.proposedMissing).toEqual([{ item_id: docId, annotator: "synthetic-a", source_sentence: 1, text: "synthetic missing requirement" }]);
    expect(r.modalityCorrections).toEqual([{ item_id: reqIds[1], annotator: "synthetic-a", modality_expected: "may" }]);
    expect(r.thresholdsStatus).toBe("proposed, not confirmed by the owner");
    expect(r.thresholds).toEqual(PROPOSED_THRESHOLDS);
    const md = reportMarkdown(r);
    expect(md).toContain("proposed, not confirmed by the owner");
    expect(md).toContain("| requirement | faithful | 65 | 1.000 | 1.000 |");
  });
  it("adjudication closes the open questions; an adjudicator naming a model is refused", () => {
    const adj: Adjudication = { format: ADJUDICATION_FORMAT, set_hash: set.setHash, adjudicator_id: "synthetic-c", method: "third_annotator", decided_at: "2026-12-02T10:00:00Z",
      decisions: [
        { item_id: reqIds[1], question: "modality", final: "correct", rationale: "synthetic" },
        { item_id: reqIds[2], question: "atomic", final: "yes", rationale: "synthetic" },
        { item_id: docId, question: "missing", final: "no", rationale: "synthetic" },
      ] };
    const r = agreementReport(set, A, B, adj, { reps: 100 });
    expect(r.summary).toMatchObject({ accepted: 64, rejected: 1, needsAdjudication: 0, setAcceptedAsIs: false });
    expect(() => agreementReport(set, A, B, { ...adj, adjudicator_id: "gpt-judge" }, { reps: 10 })).toThrow(/model/);
    expect(() => agreementReport(set, A, B, { ...adj, set_hash: "x" }, { reps: 10 })).toThrow(/set_hash/);
  });
  it("refuses invalid files and two files from the same annotator", () => {
    expect(() => agreementReport(set, A, { ...B, set_hash: "x" }, undefined, { reps: 10 })).toThrow(/not valid/);
    expect(() => agreementReport(set, A, synthetic(pkgA), undefined, { reps: 10 })).toThrow(/same annotator/);
  });
  it("all-accept synthetic pair: set accepted as is under the proposed thresholds", () => {
    const r = agreementReport(set, synthetic(pkgA), synthetic(pkgB), undefined, { reps: 50 });
    expect(r.summary).toMatchObject({ accepted: 65, rejected: 0, needsAdjudication: 0, agreementMeetsProposed: true, setAcceptedAsIs: true });
  });
});
