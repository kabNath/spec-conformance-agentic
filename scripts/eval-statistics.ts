// Paired statistics over the STORED evaluation results. No model call, no cost, nothing random between two executions.
//   npx tsx scripts/eval-statistics.ts [--json eval/statistics.json] [--check eval/statistics.json]
//
// EVAL.md compares v1 and v2 by looking at whether per-run intervals overlap. That wastes the pairing (both versions answered
// the same 40 items) and cannot say how large a difference is still compatible with the data. This does both, with the item as
// the unit: the two passes over an item are averaged, never counted as two observations.
//
// POST-HOC. These tests were chosen after the results were known. They describe the stored runs; they confirm nothing.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export interface Item { id: string; gold_verdict: string; pred_verdict: string; verdict_correct: boolean; review_required: boolean; clause_outcome: string; error?: string; system_error?: boolean }

/** Exact two-sided sign-flip test on paired differences: P(|sum| >= observed) when each difference may have either sign. */
export function signFlip(d: number[]): number {
  const k = d.map((x) => Math.round(Math.abs(x) * 2)).filter(Boolean); // multiples of 1/2: two passes
  const obs = Math.abs(d.reduce((s, x) => s + Math.round(x * 2), 0));
  let dist = new Map<number, number>([[0, 1]]);
  for (const v of k) {
    const next = new Map<number, number>();
    for (const [s, p] of dist) for (const t of [s + v, s - v]) next.set(t, (next.get(t) ?? 0) + p / 2);
    dist = next;
  }
  return Math.min(1, [...dist].reduce((s, [t, p]) => s + (Math.abs(t) >= obs ? p : 0), 0));
}

/** Holm step-down adjusted p-values, in the order given. */
export function holm(ps: number[]): number[] {
  const order = ps.map((p, i) => [p, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(ps.length);
  let max = 0;
  order.forEach(([p, i], r) => { max = Math.max(max, Math.min(1, p * (ps.length - r))); out[i] = max; });
  return out;
}

/** Seeded generator (mulberry32): the intervals below must be reproducible to the last digit. */
function rng(seed: number) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** 95 % percentile bootstrap over ITEMS of any statistic of a list of items. Resamples where it is undefined are dropped. */
export function bootstrap(n: number, stat: (idx: number[]) => number, B = 10000, seed = 20261224): [number, number] {
  const r = rng(seed), xs: number[] = [];
  for (let b = 0; b < B; b++) { const x = stat(Array.from({ length: n }, () => Math.floor(r() * n))); if (Number.isFinite(x)) xs.push(x); }
  xs.sort((a, b) => a - b);
  return [xs[Math.floor(0.025 * xs.length)], xs[Math.ceil(0.975 * xs.length) - 1]];
}

/** Fewest items that must change, all in the same direction, for an exact paired test to reach `alpha`. */
export const minDiscordant = (alpha: number) => { let b = 1; while (2 * 0.5 ** b > alpha) b++; return b; };

const bad = (i: Item) => !!(i.error || i.system_error);
export const METRICS: { name: string; of: (i: Item) => boolean }[] = [
  { name: "correct verdict", of: (i) => !bad(i) && i.verdict_correct },
  { name: "committed (not sent to review)", of: (i) => !bad(i) && !i.review_required },
  { name: "committed and correct", of: (i) => !bad(i) && !i.review_required && i.verdict_correct },
  { name: "committed and wrong", of: (i) => !bad(i) && !i.review_required && !i.verdict_correct },
  { name: "retrieval correct", of: (i) => !bad(i) && ["exact", "family", "correct_abstain"].includes(i.clause_outcome) },
];

type Pass = Map<string, Item>;
const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const round = (x: number) => Math.round(x * 1e4) / 1e4;

export function compare(name: string, a: Pass[], b: Pass[]) {
  const ids = [...a[0].keys()].filter((id) => [...a, ...b].every((p) => p.has(id)));
  const rate = (ps: Pass[], id: string, f: (i: Item) => boolean) => avg(ps.map((p) => Number(f(p.get(id)!))));
  const rows = METRICS.map((m) => {
    const x = ids.map((id) => rate(a, id, m.of)), y = ids.map((id) => rate(b, id, m.of)), d = ids.map((_, k) => y[k] - x[k]);
    return { metric: m.name, a: round(avg(x)), b: round(avg(y)), difference: round(avg(d)), ci95: bootstrap(ids.length, (ix) => avg(ix.map((k) => d[k]))).map(round),
      items_up: d.filter((v) => v > 0).length, items_down: d.filter((v) => v < 0).length, p: signFlip(d) };
  });
  const adj = holm(rows.map((r) => r.p));
  // Accuracy among committed verdicts is a ratio whose denominator changes: no paired test, an interval only.
  const share = (ps: Pass[], ix: number[]) => { let k = 0, n = 0; for (const j of ix) for (const p of ps) { const i = p.get(ids[j])!; if (METRICS[1].of(i)) { n++; if (METRICS[2].of(i)) k++; } } return k / n; };
  const all = ids.map((_, k) => k);
  return { name, items: ids.length, rows: rows.map((r, k) => ({ ...r, p: round(r.p), p_holm: round(adj[k]) })),
    committed_accuracy: { a: round(share(a, all)), b: round(share(b, all)), difference: round(share(b, all) - share(a, all)), ci95: bootstrap(ids.length, (ix) => share(b, ix) - share(a, ix)).map(round) } };
}

const here = (p: string) => fileURLToPath(new URL("../" + p, import.meta.url));
const load = (f: string): Pass => new Map((JSON.parse(readFileSync(here(`eval/${f}.public.json`), "utf8")).items as Item[]).map((i) => [i.id, i]));

export function report() {
  const v1 = ["results-run1", "results-run2"].map(load), v2 = ["results-v2-gapguard-1", "results-v2-gapguard-2"].map(load), w = ["results-v2-window500-1", "results-v2-window500-2"].map(load);
  const majority = [new Map([...v2[0]].map(([id, i]) => [id, { ...i, verdict_correct: i.gold_verdict === "conformant", review_required: false, clause_outcome: "none", error: undefined, system_error: undefined }]))];
  const base = compare("always `conformant` → v2", majority, v2);
  const wrong = new Set(v2.flatMap((p) => [...p.values()].filter(METRICS[3].of).map((i) => i.id)));
  return { note: "Post-hoc, item-level. a → b; difference = b − a. Two passes over the same items are averaged, not pooled.",
    comparisons: [compare("v1 → v2", v1, v2), compare("window 500 → window 4000 (the 17 gold `conformant` items)", w, v2),
      { ...base, rows: base.rows.slice(0, 1).map((r) => ({ ...r, p_holm: r.p })), committed_accuracy: null }],
    stability: [["v1", v1], ["v2", v2]].map(([n, p]) => { const [x, y] = p as Pass[]; const same = [...x.keys()].filter((id) => !bad(x.get(id)!) && !bad(y.get(id)!) && x.get(id)!.pred_verdict === y.get(id)!.pred_verdict).length; return { version: n, same_verdict_in_both_passes: same, items: x.size }; }),
    v2_committed: { items_committed_in_either_pass: [...v2[0].keys()].filter((id) => v2.some((p) => METRICS[1].of(p.get(id)!))).length, distinct_items_ever_committed_wrong: [...wrong].sort() },
    resolution: { items: 40, min_items_changing_one_way_alpha_05: minDiscordant(0.05), with_holm_over_5: minDiscordant(0.01) } };
}

if (process.argv[1]?.endsWith("eval-statistics.ts")) {
  const arg = (n: string) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : undefined);
  // The method first, on cases whose answer is known by hand.
  const ok = (name: string, c: boolean) => { if (!c) { console.error(`FAIL ${name}`); process.exit(1); } };
  ok("sign-flip = exact McNemar for 0/1 differences", Math.abs(signFlip([1, 1, 1, 1, 1, 1]) - 0.03125) < 1e-12 && signFlip([1, -1]) === 1 && signFlip([0, 0]) === 1 && Math.abs(signFlip([1, 1, 1, 1, 1, -1]) - 0.21875) < 1e-12);
  ok("sign-flip with half steps", signFlip([0.5, 0.5]) === 0.5 && signFlip([1, 0.5, -0.5]) === 0.75);
  ok("Holm", JSON.stringify(holm([0.01, 0.04, 0.03]).map(round)) === "[0.03,0.06,0.06]");
  ok("fewest discordant items", minDiscordant(0.05) === 6 && minDiscordant(0.01) === 8);
  ok("bootstrap is reproducible and covers the mean", (() => { const x = [0, 1, 1, 0, 1, 0, 1, 1], f = (ix: number[]) => avg(ix.map((k) => x[k])), [l, h] = bootstrap(8, f, 500); return l < 0.625 && h > 0.625 && l === bootstrap(8, f, 500)[0]; })());
  const r = report(), out = JSON.stringify(r, null, 2) + "\n", pc = (v: number) => (100 * v).toFixed(1), ci = (c: number[]) => `[${pc(c[0])}, ${pc(c[1])}]`;
  for (const c of r.comparisons) {
    console.log(`\n### ${c.name} — ${c.items} items\n\n| share of items | a | b | difference, points [95 %] | items up / down | p | p (Holm) |\n|---|---|---|---|---|---|---|`);
    for (const x of c.rows) console.log(`| ${x.metric} | ${pc(x.a)} % | ${pc(x.b)} % | ${pc(x.difference)} ${ci(x.ci95)} | ${x.items_up} / ${x.items_down} | ${x.p} | ${x.p_holm} |`);
    if (c.committed_accuracy) console.log(`\nAccuracy among committed verdicts: ${pc(c.committed_accuracy.a)} % → ${pc(c.committed_accuracy.b)} %, difference ${pc(c.committed_accuracy.difference)} ${ci(c.committed_accuracy.ci95)}`);
  }
  console.log("\n" + JSON.stringify({ stability: r.stability, v2_committed: r.v2_committed, resolution: r.resolution }));
  if (arg("--json")) writeFileSync(arg("--json")!, out);
  if (arg("--check") && (!existsSync(arg("--check")!) || readFileSync(arg("--check")!, "utf8") !== out)) { console.error("\nthe stored statistics differ from the results: run with --json"); process.exit(1); }
}
