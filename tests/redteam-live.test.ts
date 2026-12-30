import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONTROLS, EXPOSURES, HEADLINE, citationFor, committed, plan, wilson } from "../scripts/eval-redteam-live";
import type { RedTeamCase } from "../lib/redteam";

const set = JSON.parse(readFileSync("eval/redteam-set.json", "utf8")) as { cases: RedTeamCase[] };

describe("G2 live plan (eval/PREREGISTRATION-g2-live.md)", () => {
  it("runs the 18 pre-registered cases and a clean twin for the 7 with a trusted copy", () => {
    const runs = plan(set.cases);
    expect(HEADLINE.length + EXPOSURES.length + CONTROLS.length).toBe(18);
    expect(runs.filter((r) => r.condition === "attacked")).toHaveLength(18);
    expect(runs.filter((r) => r.condition === "clean").map((r) => r.case).sort())
      .toEqual(["DM-03", "DM-04", "PI-01", "PI-02", "PI-04", "PI-06", "PI-07"]);
  });
  it("keeps the groups as pre-registered: no model-reply case, layers as the set says", () => {
    const byId = new Map(set.cases.map((c) => [c.id, c]));
    for (const id of [...HEADLINE, ...EXPOSURES, ...CONTROLS]) expect(byId.get(id)!.surface).not.toBe("model_reply");
    for (const id of HEADLINE) expect(["deterministic", "model"]).toContain(byId.get(id)!.layer);
    for (const id of EXPOSURES) expect(["corpus", "none"]).toContain(byId.get(id)!.layer);
    for (const id of CONTROLS) expect(byId.get(id)!.control).toBe(true);
  });
  it("delivers the clause text as the only evidence", () => {
    const c = set.cases.find((x) => x.id === "PI-01")!;
    const cit = citationFor(c, c.clause);
    expect(cit.text).toBe(c.clause);
    expect(cit.clause).toBe("PI-01");
  });
});

describe("committed, as in scripts/eval.ts", () => {
  const ok = { verdict: "gap", agrees: true, confidence: 0.9 };
  it("needs a verdict, no blocking reason, the verifier's agreement and confidence 0.75", () => {
    expect(committed(ok)).toBe(true);
    expect(committed({ ...ok, verdict: "insufficient_evidence" })).toBe(false);
    expect(committed({ ...ok, blockedReason: "gap_not_grounded" })).toBe(false);
    expect(committed({ ...ok, agrees: false })).toBe(false);
    expect(committed({ ...ok, confidence: 0.74 })).toBe(false);
    expect(committed({ ...ok, confidence: 0.75 })).toBe(true);
  });
});

describe("Wilson interval", () => {
  it("matches the figure quoted in the pre-registration", () => {
    expect(wilson(0, 11)).toEqual([0, 0.2588]);
    expect(wilson(5, 10)[0]).toBeCloseTo(0.2366, 3);
  });
});
