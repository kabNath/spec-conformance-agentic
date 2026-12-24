// The clause parser on INVENTED text laid out like a 3GPP specification. No 3GPP text.
import { describe, expect, it } from "vitest";
import { parseSpec } from "../lib/parser-3gpp";

const parse = (...lines: string[]) => parseSpec(lines.join("\n"), { spec: "X 1", version: "1.0.0", release: "Rel-0" });
const refs = (body: string) => {
  const t = parse("5.1\tHere", body, "5.2\tB", "b", "5.2.1a\tC", "c", "5.3\tD", "d", "Annex B (informative):", "Extra", "B.1\tE", "e");
  return t.nodes["5.1"].xrefClauses.filter((c) => t.nodes[c]);
};

describe("headings", () => {
  it("a clause with a letter is a clause of its own, not the end of the one before", () => {
    const t = parse("5.3\tResume", "x", "5.3.1\tGeneral", "The terminal shall start.", "5.3.1a\tSide link", "The terminal shall not send.", "5.3.1a.2\tDeeper", "y");
    expect(t.order).toEqual(["5.3", "5.3.1", "5.3.1a", "5.3.1a.2"]);
    expect(t.nodes["5.3.1"].text).not.toContain("shall not send");
    expect(t.nodes["5.3.1"].normative).toBe("shall");
    expect(t.nodes["5.3"].children).toEqual(["5.3.1", "5.3.1a"]);
    expect(t.nodes["5.3.1a"].children).toEqual(["5.3.1a.2"]);
  });
  it("annexes are clauses, with their sub-clauses", () => {
    const t = parse("9\tLast", "body", "Annex A (normative):", "Test cases", "A.1\tGeneral", "g", "A.1.2\tMore", "m", "Annex B describes nothing here.");
    expect(t.order).toEqual(["9", "A", "A.1", "A.1.2"]);
    expect(t.nodes["9"].text).not.toContain("Test cases");
    expect(t.nodes["A"].children).toEqual(["A.1"]);
    expect(t.roots).toEqual(["9", "A"]);
  });
  it("still refuses front matter, contents lines and sentences", () => {
    const t = parse("1  presented to the group;", "5.1\tContents entry\t12", "Annex A (normative):\tCases\t99", "2a  not a heading", "In 5.1 nothing.", "5.1\tReal", "body");
    expect(t.order).toEqual(["5.1"]);
  });
  it("two headings with one number: keeps the real clause, whichever comes last, and says so", () => {
    const real = ["5.1\tSet-up", "The terminal shall start the timer."];
    for (const lines of [[...real, "5.1  Set-up"], ["5.1  Set-up", ...real]]) {
      const t = parse(...lines);
      expect(t.nodes["5.1"].text).toContain("shall start the timer");
      expect(t.order).toEqual(["5.1"]);
      expect(t.duplicates).toEqual(["5.1"]);
    }
    expect(parse(...real).duplicates).toEqual([]);
  });
});

describe("references", () => {
  it.each([
    ["as in clause 5.2.", ["5.2"]],
    ["see 5.2.1a, then stop", ["5.2.1a"]],
    ["clauses 5.2, 5.2.1a and 5.3 apply", ["5.2", "5.2.1a", "5.3"]],
    ["subclause 5.2 or 5.3", ["5.2", "5.3"]],
    ["see Annex B and clause B.1", ["B.1", "B"]],
  ])("%s", (body, want) => { expect(refs(body)).toEqual(want); });
  it.each(["as specified in TS 38.321 [3], clause 5.2", "clause 5.2 of TS 38.321 [3]", "see 5.2 in 3GPP TS 38.213-1", "TR 38.901 clause 5.2", "clause 5.2.9"])(
    "no edge for a clause of another document, or one that does not exist: %s", (body) => { expect(refs(body)).toEqual([]); });
});
