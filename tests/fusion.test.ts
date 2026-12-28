// Seed fusion: rank fusion, the Lucene query built from free text, the switch. Pure: no index, no model.
import { describe, expect, it } from "vitest";
import { MAX_TERMS, RRF_K, keywordQuery, reciprocalRankFusion, seedMode } from "../lib/fusion";

describe("reciprocal rank fusion", () => {
  it("puts an id ranked well by both sources above one ranked first by only one", () => {
    // a: 1/61 + 1/63 = 0.03227, b: 2/62 = 0.03226, d: 1/61, c: 1/63
    expect(reciprocalRankFusion([["a", "b", "c"], ["d", "b", "a"]], 5)).toEqual(["a", "b", "d", "c"]);
  });
  it("computes the scores of the paper (k = 60, ranks from 1)", () => {
    const a = 1 / (RRF_K + 1) + 1 / (RRF_K + 3), b = 2 / (RRF_K + 2);
    expect(a > b).toBe(true);
    expect(reciprocalRankFusion([["a", "b"], ["b", "x", "a"]], 1)).toEqual(["b"]); // b: 1/62+1/61 > a: 1/61+1/63
  });
  it("counts a duplicate inside one list once, at its best rank", () => {
    expect(reciprocalRankFusion([["a", "a", "a", "b"], ["b"]], 2)).toEqual(["b", "a"]);
  });
  it("is deterministic on ties: best rank first, then the order of the lists", () => {
    expect(reciprocalRankFusion([["v1", "v2"], ["k1", "k2"]], 4)).toEqual(["v1", "k1", "v2", "k2"]);
  });
  it("handles empty sources and limits", () => {
    expect(reciprocalRankFusion([[], []], 5)).toEqual([]);
    expect(reciprocalRankFusion([["a", "b"], []], 5)).toEqual(["a", "b"]);
    expect(reciprocalRankFusion([["a", "b"]], 0)).toEqual([]);
    expect(reciprocalRankFusion([["a", "b"]], -3)).toEqual([]);
    expect(() => reciprocalRankFusion([["a"]], 1, Number.NaN)).toThrow(RangeError);
  });
});

describe("keyword query", () => {
  it("keeps letter and digit runs, lower-cased and de-duplicated", () => {
    expect(keywordQuery("The UE shall start timer T300; the UE shall stop T300.")).toBe("the ue shall start timer t300 stop");
  });
  it("leaves no Lucene syntax: operators, wildcards, fields, fuzzy, ranges, groups, quotes, escapes", () => {
    const q = keywordQuery('title:secret* AND NOT (x~2 OR "y) [a TO z] {b} ^3 \\ / && || ! + - ? :')!;
    expect(q).toMatch(/^[\p{L}\p{N} ]+$/u);
    expect(q.split(" ")).not.toContain("AND");
    expect(q).toBe("title secret and not or to");
  });
  it("keeps non-Latin words and folds compatibility forms", () => {
    expect(keywordQuery("Ｔ３００ Zeitgeber über")).toBe("t300 zeitgeber über");
  });
  it("is bounded, and null when nothing is left", () => {
    const long = Array.from({ length: 500 }, (_, i) => `w${i}`).join(" ");
    expect(keywordQuery(long)!.split(" ")).toHaveLength(MAX_TERMS);
    expect(keywordQuery("a ; * ~ ()")).toBeNull();
    expect(keywordQuery("")).toBeNull();
  });
});

describe("RETRIEVAL_SEEDS", () => {
  it("defaults to the vector index, the source of every recorded result, and never guesses", () => {
    expect(seedMode({})).toBe("vector");
    expect(seedMode({ RETRIEVAL_SEEDS: "HYBRID " })).toBe("hybrid");
    expect(seedMode({ RETRIEVAL_SEEDS: "keyword" })).toBe("keyword");
    expect(seedMode({ RETRIEVAL_SEEDS: "bm25" })).toBe("vector");
  });
});
