import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { budget, budgetProblems, checkConfig, conservativeRemaining, estimate, family, parseAccountInfo, parseKeyInfo, pricesFor, type Ledger } from "../scripts/paid-preflight";

// The live ledger grows with every paid run, so the arithmetic is tested on a fixture: the ledger as the owner set it on
// 31 Dec, with only the historical entry. The live file is checked for consistency, not for fixed totals.
const live: Ledger = JSON.parse(readFileSync("eval/budget-ledger.json", "utf8"));
const ledger: Ledger = { ...live, entries: live.entries.filter((e) => e.id === "historical-six-runs") };
const good = { OPENROUTER_API_KEY: "sk-or-v1-test", OPENROUTER_MODEL: "anthropic/claude-sonnet-4.6",
  OPENROUTER_VERIFIER_MODEL: "google/gemini-3.8-flash", OPENROUTER_VERIFIER_PROVIDER: "google-vertex" };

describe("budget ledger", () => {
  it("counts past spend against the 8 USD cap, as the owner decided", () => {
    expect(budget(ledger)).toEqual({ cap: 8, spent: 3.065, remaining: 4.935 });
  });
  it("estimates the core campaigns from the recorded per-call rates", () => {
    const e = estimate(ledger, ["p4-v3", "p3-rerun", "p4-multijudge", "p2-stage1"]);
    expect(e.calls).toBe(798);
    expect(e.low).toBeCloseTo(1.7357, 4);
    expect(e.high).toBeCloseTo(2.4076, 4);
  });
  it("keeps the live ledger consistent: the historical entry first, no negative or duplicate entry, within the cap", () => {
    expect(live.entries[0]).toMatchObject({ id: "historical-six-runs", usd: 3.065 });
    expect(new Set(live.entries.map((e) => e.id)).size).toBe(live.entries.length);
    expect(live.entries.every((e) => e.usd >= 0)).toBe(true);
    const b = budget(live);
    expect(b.spent).toBeGreaterThanOrEqual(3.065);
    expect(b.spent + b.remaining).toBeCloseTo(8, 6);
    expect(b.remaining).toBeGreaterThan(0);
  });
  it("refuses an unknown campaign rather than estimating zero", () => {
    expect(() => estimate(ledger, ["p4-v3", "nope"])).toThrow(/unknown campaign/);
  });
});

describe("configuration", () => {
  it("accepts a complete configuration", () => { expect(checkConfig(good)).toEqual([]); });
  it("never echoes the key, only what is wrong", () => {
    const secret = "sk-xx-SECRET-VALUE";
    const p = checkConfig({ ...good, OPENROUTER_API_KEY: secret });
    expect(p.join(" ")).toMatch(/format/);
    expect(p.join(" ")).not.toContain("SECRET");
  });
  it("flags a missing key, the placeholder, a same-family verifier and an unpinned provider", () => {
    expect(checkConfig({ ...good, OPENROUTER_API_KEY: "" })[0]).toMatch(/missing/);
    expect(checkConfig({ ...good, OPENROUTER_API_KEY: "sk-or-..." })[0]).toMatch(/placeholder/);
    expect(checkConfig({ ...good, OPENROUTER_VERIFIER_MODEL: "anthropic/claude-haiku-4.5" })[0]).toMatch(/same family/);
    expect(checkConfig({ ...good, OPENROUTER_VERIFIER_PROVIDER: "" })[0]).toMatch(/not pinned/);
  });
  it("compares families by provider prefix, case-insensitively", () => {
    expect(family("Anthropic/claude")).toBe(family("anthropic/x"));
    expect(family(undefined)).toBe("");
  });
});

describe("go / no-go", () => {
  const b = budget(ledger);
  const est = estimate(ledger, ["p4-v3"]);
  it("goes when the estimate and the key limit are within the budget left", () => {
    expect(budgetProblems(b, est)).toEqual([]);
    expect(budgetProblems(b, est, { limit: 4.9, usage: 0, limit_remaining: 4.9 })).toEqual([]);
  });
  it("refuses a key without a credit limit", () => {
    expect(budgetProblems(b, est, { limit: null, usage: 0, limit_remaining: null })[0]).toMatch(/no credit limit/);
  });
  it("refuses a key limit above the budget left", () => {
    expect(budgetProblems(b, est, { limit: 10, usage: 0, limit_remaining: 10 })[0]).toMatch(/above/);
  });
  it("refuses when the campaign could stop half-way at the key limit", () => {
    expect(budgetProblems(b, est, { limit: 1, usage: 0.5, limit_remaining: 0.5 }).join(" ")).toMatch(/half-way/);
  });
  it("refuses everything paid once the cap is reached", () => {
    const spentOut = budget({ ...ledger, entries: [...ledger.entries, { id: "x", usd: 4.935 }] });
    expect(budgetProblems(spentOut, est)[0]).toMatch(/no budget left/);
  });
  it("refuses a campaign set whose high estimate exceeds the budget left", () => {
    const big = { ...ledger, campaigns: { huge: { calls: 2000 } } };
    expect(budgetProblems(b, estimate(big, ["huge"]))[0]).toMatch(/exceeds/);
  });
});

describe("parsing OpenRouter answers", () => {
  it("reads the key's limit and usage, tolerating missing fields", () => {
    expect(parseKeyInfo({ data: { limit: 4.9, usage: 0.1, limit_remaining: 4.8 } })).toEqual({ limit: 4.9, usage: 0.1, limit_remaining: 4.8 });
    expect(parseKeyInfo({ data: { limit: null, usage: 2 } })).toEqual({ limit: null, usage: 2, limit_remaining: null });
    expect(parseKeyInfo({})).toEqual({ limit: null, usage: 0, limit_remaining: null });
  });
  it("converts per-token prices to per-million and marks unknown models", () => {
    const list = { data: [{ id: "a/b", pricing: { prompt: "0.000003", completion: "0.000015" } }] };
    expect(pricesFor(["a/b", "c/d"], list)).toEqual({ "a/b": { input_per_million: 3, output_per_million: 15 }, "c/d": null });
  });
});

describe("conservative reading from the account", () => {
  const led = { cap_usd: 8, entries: [{ id: "a", usd: 4.811 }], rates_usd_per_call: { low: 0.002, high: 0.003 },
    campaigns: { small: { calls: 100 }, big: { calls: 1000 } } };
  const account = { total_credits: 10, total_usage: 6.435 };

  it("computes what is left when all account usage counts", () => {
    expect(conservativeRemaining(8, account)).toBe(1.565);
  });

  it("lets a campaign go only if it fits the lower of the two readings", () => {
    const b = budget(led);
    expect(b.remaining).toBe(3.189);
    expect(budgetProblems(b, estimate(led, ["small"]), undefined, account)).toEqual([]);
    const p = budgetProblems(b, estimate(led, ["big"]), undefined, account);
    expect(p.join(" ")).toContain("conservative reading");
    expect(budgetProblems(b, estimate(led, ["big"]))).toEqual([]); // the ledger alone would have said go
  });

  it("refuses when the account has no credit left for the estimate", () => {
    const p = budgetProblems(budget(led), estimate(led, ["small"]), undefined, { total_credits: 6.5, total_usage: 6.435 });
    expect(p.join(" ")).toContain("credit left on the account");
  });

  it("parses the credits answer and rejects malformed ones", () => {
    expect(parseAccountInfo({ data: { total_credits: 10, total_usage: 6.4 } })).toEqual({ total_credits: 10, total_usage: 6.4 });
    expect(parseAccountInfo({ data: { total_credits: "10", total_usage: 6.4 } })).toBeUndefined();
    expect(parseAccountInfo({})).toBeUndefined();
    expect(parseAccountInfo({ data: { total_credits: 10, total_usage: -1 } })).toBeUndefined();
  });
});
