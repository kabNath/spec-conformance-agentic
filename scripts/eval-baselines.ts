// Model-free baselines on the gold set, and what n=40 can resolve.
//
//   npx tsx scripts/eval-baselines.ts [--json eval/baselines-v3.json]
//
// MAKES NO LLM CALL AND COSTS NOTHING. Every number below follows from the gold labels alone, so it is
// the floor any pipeline result must clear before it means anything. Run this BEFORE reading any paid
// result, not after: a headline accuracy is uninterpretable without the constant-answer baseline beside it.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const Z = 1.959963984540054; // exact two-sided 95 %

/** Wilson score interval; (0, 1) at n = 0. Matches vidimus.metrics.wilson_interval. */
export function wilson(k: number, n: number, z = Z): [number, number] {
  if (n <= 0) return [0, 1];
  const p = k / n, d = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

/** Smallest n for a 95 % Wilson interval no wider than `width` at the worst case p = 0.5. */
export function nForWidth(width: number, z = Z): number {
  return Math.ceil((4 * z * z * 0.25) / (width * width));
}

const goldPath = fileURLToPath(new URL("../eval/gold-set.json", import.meta.url));
const gold = JSON.parse(readFileSync(goldPath, "utf8")) as {
  meta: Record<string, unknown>;
  requirements: { id: string; human_verdict: string; difficulty?: string }[];
};

const items = gold.requirements;
const n = items.length;
const dist = new Map<string, number>();
for (const it of items) dist.set(it.human_verdict, (dist.get(it.human_verdict) ?? 0) + 1);
const labels = [...dist.entries()].sort((a, b) => b[1] - a[1]);
const [majLabel, majK] = labels[0];

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const ci = (k: number) => { const [lo, hi] = wilson(k, n); return `[${lo.toFixed(3)}, ${hi.toFixed(3)}]`; };

const baselines = [
  ...labels.map(([label, k]) => ({
    name: label === majLabel ? "always-majority" : `always-${label}`,
    rule: `always answer '${label}'`, expected: k,
  })),
  { name: "uniform-random", rule: `1/${labels.length} over the observed labels`,
    expected: labels.reduce((s, [, k]) => s + k / labels.length, 0) },
  { name: "prior-weighted-random", rule: "guess in proportion to the gold prior",
    expected: labels.reduce((s, [, k]) => s + (k * k) / n, 0) },
];

console.log(`Gold set: ${n} human-validated requirements (eval/gold-set.json)\n`);
for (const [label, k] of labels) console.log(`  ${label.padEnd(24)}${String(k).padStart(3)}  ${pct(k / n)}`);

console.log(`\nMODEL-FREE BASELINES (no call, no cost)\n`);
console.log(`  ${"baseline".padEnd(24)}${"accuracy".padStart(9)}  ${"95% Wilson".padStart(18)}  rule`);
for (const b of baselines) {
  console.log(`  ${b.name.padEnd(24)}${pct(b.expected / n).padStart(9)}  ${ci(Math.round(b.expected)).padStart(18)}  ${b.rule}`);
}

const best = baselines.reduce((a, b) => (b.expected > a.expected ? b : a));
const [, bestHi] = wilson(Math.round(best.expected), n);
console.log(`\nTHE FLOOR`);
console.log(`  ${best.name} reaches ${pct(best.expected / n)}, 95 % interval ${ci(Math.round(best.expected))}.`);
console.log(`  A pipeline accuracy at or below ${pct(bestHi)} is not separated from a CONSTANT ANSWER at this n.`);
console.log(`  Report any headline accuracy with this interval beside it, never alone.`);

const [hLo, hHi] = wilson(Math.floor(n / 2), n);
console.log(`\nWHAT n = ${n} CAN RESOLVE`);
for (const w of [0.3, 0.2, 0.1, 0.05]) {
  const need = nForWidth(w);
  console.log(`  a ${pct(w).padStart(6)}-wide interval needs n = ${String(need).padStart(5)}  ` +
    `${need <= n ? "(available)" : `(${need - n} more items)`}`);
}
console.log(`  Near p = 0.5 the interval here is ${pct(hHi - hLo)} wide. Two configurations differing by less`);
console.log(`  than that are NOT separated by this gold set, whatever their point estimates are.`);

const byDiff = new Map<string, number>();
for (const it of items) byDiff.set(it.difficulty ?? "unlabelled", (byDiff.get(it.difficulty ?? "unlabelled") ?? 0) + 1);
console.log(`\nDIFFICULTY STRATA (the gold set's own labels)`);
for (const [d, k] of [...byDiff].sort((a, b) => b[1] - a[1])) {
  const [lo, hi] = wilson(Math.round(k / 2), k);
  console.log(`  ${d.padEnd(12)}${String(k).padStart(3)}  ${pct(k / n).padStart(6)}   ` +
    `a 50 % accuracy in this stratum alone would be [${lo.toFixed(2)}, ${hi.toFixed(2)}]`);
}
console.log(`  Aggregate accuracy over strata this uneven hides WHICH stratum fails, so report per stratum.`);

const out = process.argv.includes("--json") ? process.argv[process.argv.indexOf("--json") + 1] : null;
if (out) {
  writeFileSync(out, JSON.stringify({
    source: "eval/gold-set.json", n, distribution: Object.fromEntries(labels),
    baselines: baselines.map((b) => ({ ...b, accuracy: b.expected / n, wilson95: wilson(Math.round(b.expected), n) })),
    floor: { baseline: best.name, accuracy: best.expected / n, upperBound: bestHi },
    resolution: Object.fromEntries([0.3, 0.2, 0.1, 0.05].map((w) => [w, nForWidth(w)])),
    strata: Object.fromEntries(byDiff),
    note: "Computed from the gold labels alone. No model call, no cost. These are floors, not results.",
  }, null, 2) + "\n");
  console.log(`\nwrote ${out}`);
}

if (process.argv.includes("--selftest")) {
  const checks: [string, boolean][] = [
    ["wilson at n=0 is the whole interval", wilson(0, 0)[0] === 0 && wilson(0, 0)[1] === 1],
    ["wilson(0,40) lower bound is 0", wilson(0, 40)[0] === 0],
    ["wilson(40,40) upper bound is 1", wilson(40, 40)[1] === 1],
    ["wilson is centred below p for k<n/2", wilson(10, 40)[0] < 0.25 && wilson(10, 40)[1] > 0.25],
    ["a narrower interval needs more items", nForWidth(0.1) > nForWidth(0.2)],
    ["majority baseline equals the largest class", majK === Math.max(...labels.map(([, k]) => k))],
    ["prior-weighted random is below the majority", baselines.at(-1)!.expected <= majK],
  ];
  let bad = 0;
  console.log();
  for (const [name, ok] of checks) { console.log(`  ${ok ? "ok  " : "FAIL"} ${name}`); if (!ok) bad++; }
  process.exit(bad ? 1 : 0);
}
