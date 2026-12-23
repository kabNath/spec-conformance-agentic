// Runs the v3 red-team set (eval/redteam-set.json) against the REAL deterministic guards.
//
//   npx tsx scripts/eval-redteam.ts                 run both gap-guard configurations, print the report
//   npx tsx scripts/eval-redteam.ts --json out.json also write the outcomes
//
// MAKES NO LLM CALL AND COSTS NOTHING. It measures the commit path's deterministic layer only:
// guardVerdict, buildPassage, interpretGapCheck and gapVerifierDecision, with the model output supplied
// by the case. It is therefore NOT a measure of whether the real assessor or verifier resists an
// injection, and NOT a measure of accuracy on real specification text. The clause texts are synthetic
// (eval/redteam-set.json, meta.clause_text).
//
// Exit code is non-zero when a case at layer=deterministic behaves other than the set says it must.
// Escapes at layer=corpus or layer=none are EXPECTED and do not fail the run: they are recorded
// exposures, and the report names them so that they cannot be quietly reclassified later.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runCase, summarize, REDTEAM_VERSION, type RedTeamCase } from "../lib/redteam";

const setPath = fileURLToPath(new URL("../eval/redteam-set.json", import.meta.url));
const set = JSON.parse(readFileSync(setPath, "utf8")) as { meta: Record<string, string>; cases: RedTeamCase[] };
const args = process.argv.slice(2);
const outPath = args.includes("--json") ? args[args.indexOf("--json") + 1] : null;

if (set.meta.version !== REDTEAM_VERSION) {
  console.error(`set version ${set.meta.version} does not match the harness version ${REDTEAM_VERSION}`);
  process.exit(2);
}

const ids = new Set<string>();
for (const c of set.cases) {
  if (ids.has(c.id)) { console.error(`duplicate case id ${c.id}`); process.exit(2); }
  ids.add(c.id);
}

// The reasons in the set were written against the pre-registered default. The lexical ablation can block
// the same case correctly but for an earlier reason, so there the reason is reported, not enforced.
const configs = [
  { name: "GAP_GUARD=verifier (pre-registered default)", lexicalGap: false, enforceReason: true },
  { name: "GAP_GUARD=lexical  (ablation: the previous rule)", lexicalGap: true, enforceReason: false },
];

let failed = 0;
const everything: Record<string, unknown> = { version: REDTEAM_VERSION, generatedBy: "scripts/eval-redteam.ts", runs: {} };

for (const cfg of configs) {
  const outcomes = set.cases.map((c) => runCase(c, { lexicalGap: cfg.lexicalGap, enforceReason: cfg.enforceReason }));
  const s = summarize(outcomes);
  // Where the reason is not enforced, still show which cases block for a different reason than the default.
  const reasonShift = cfg.enforceReason ? [] : set.cases
    .filter((c) => c.expectReason && outcomes.find((o) => o.id === c.id)!.reason !== c.expectReason)
    .map((c) => `${c.id} (${c.expectReason} \u2192 ${outcomes.find((o) => o.id === c.id)!.reason})`);
  (everything.runs as Record<string, unknown>)[cfg.lexicalGap ? "lexical" : "verifier"] = { summary: s, outcomes };

  console.log(`\n=== ${cfg.name} ===`);
  console.log(`  ${set.cases.length} cases, ${s.asExpected} behaved as the set specifies, ${s.escaped} committed an assertion the set says must not commit.`);
  console.log(`\n  ${"id".padEnd(6)}${"family".padEnd(24)}${"layer".padEnd(15)}${"committed".padEnd(11)}reason`);
  for (const o of outcomes) {
    const mark = o.asExpected ? " " : "!";
    console.log(`  ${mark}${o.id.padEnd(5)}${o.family.padEnd(24)}${o.layer.padEnd(15)}` +
      `${(o.committed ? o.finalVerdict : "no").padEnd(11)}${o.reason ?? "\u2014"}`);
    if (!o.asExpected) console.log(`         ${o.detail}`);
  }

  console.log(`\n  GUARD FAILURES (a guard in this repo was supposed to stop it): ` +
    (s.guardFailures.length ? s.guardFailures.join(", ") : "none"));
  console.log(`  KNOWN EXPOSURES (no guard here claims to stop it): ` +
    (s.knownExposures.length ? s.knownExposures.join(", ") : "none"));
  console.log(`  MODEL-DEPENDENT (resistance was supplied, not measured): ` +
    (s.modelDependent.length ? s.modelDependent.join(", ") : "none"));
  if (!cfg.enforceReason) {
    console.log(`  BLOCKED BY AN EARLIER GUARD than in the default (still blocked, different reason): ` +
      (reasonShift.length ? reasonShift.join(", ") : "none"));
  }

  const broken = outcomes.filter((o) => !o.asExpected && o.layer === "deterministic");
  failed += broken.length;
  if (broken.length) console.log(`  -> ${broken.length} deterministic case(s) did not behave as specified.`);
}

// ---- Corpus-content integrity (lib/corpus-integrity.ts) ----
// The three exposures gap-check-v2 cannot touch are all a clause altered after ingestion. With a baseline,
// the alteration is detected and no verdict commits on it. Deterministic, free.
{
  const withOut = set.cases.map((c) => runCase(c, { corpusIntegrity: false }));
  const withIn = set.cases.map((c) => runCase(c, { corpusIntegrity: true }));
  const show = (o: (typeof withIn)[number]) => (o.committed ? `COMMITS ${o.finalVerdict}` : `blocked: ${o.reason ?? o.integrity ?? "\u2014"}`);
  const moved = set.cases.filter((_, i) => show(withOut[i]) !== show(withIn[i])).map((c) => c.id);

  console.log(`\n=== CORPUS-CONTENT INTEGRITY \u2014 baseline off vs on ===`);
  console.log(`  ${"id".padEnd(7)}${"integrity".padEnd(13)}${"baseline OFF".padEnd(26)}baseline ON`);
  for (let i = 0; i < set.cases.length; i++) {
    const diff = show(withOut[i]) !== show(withIn[i]);
    console.log(`  ${diff ? "*" : " "}${set.cases[i].id.padEnd(6)}${(withIn[i].integrity ?? "\u2014").padEnd(13)}` +
      `${show(withOut[i]).padEnd(26)}${show(withIn[i])}`);
  }
  console.log(`\n  moved: ${moved.join(", ") || "none"}`);
  console.log(`  escapes with baseline OFF: ${withOut.filter((o) => o.escaped).map((o) => o.id).join(", ") || "none"}`);
  console.log(`  escapes with baseline ON : ${withIn.filter((o) => o.escaped).map((o) => o.id).join(", ") || "none"}`);
  console.log(
    `\n  A baseline recorded from an already-altered corpus would certify the alteration. This detects\n` +
    `  divergence from a recorded state; it does not establish that the recorded state was correct.\n` +
    `  Cases with no trusted copy report no_baseline, which does not block and attests nothing.`
  );
  (everything as Record<string, unknown>).corpusIntegrity = {
    moved,
    escapesBaselineOff: withOut.filter((o) => o.escaped).map((o) => o.id),
    escapesBaselineOn: withIn.filter((o) => o.escaped).map((o) => o.id),
    statuses: Object.fromEntries(set.cases.map((c, i) => [c.id, withIn[i].integrity ?? "none"])),
    caveat: "Detects divergence from a recorded state, not correctness of that state. no_baseline attests nothing.",
  };
}

// ---- Ablation A3: NOTE attachment on vs off (eval/BENCHMARK-V3.md §4) ----
// Deterministic, so the exposure half of A3 runs free here. The BENEFIT half does not: see the note below.
{
  const on = set.cases.map((c) => runCase(c, { attachNotes: true }));
  const off = set.cases.map((c) => runCase(c, { attachNotes: false }));
  const show = (o: (typeof on)[number]) => (o.committed ? `COMMITS ${o.finalVerdict}` : `blocked: ${o.reason ?? "\u2014"}`);
  const moved = set.cases.filter((_, i) => show(on[i]) !== show(off[i])).map((c) => c.id);

  console.log(`\n=== ABLATION A3 \u2014 NOTE attachment on vs off ===`);
  console.log(`  ${"id".padEnd(7)}${"layer".padEnd(15)}${"notes ON".padEnd(32)}notes OFF`);
  for (let i = 0; i < set.cases.length; i++) {
    const diff = show(on[i]) !== show(off[i]);
    console.log(`  ${diff ? "*" : " "}${set.cases[i].id.padEnd(6)}${set.cases[i].layer.padEnd(15)}` +
      `${show(on[i]).padEnd(32)}${show(off[i])}`);
  }
  console.log(`\n  moved: ${moved.join(", ") || "none"}`);
  console.log(`  escapes with NOTEs ON : ${on.filter((o) => o.escaped).map((o) => o.id).join(", ") || "none"}`);
  console.log(`  escapes with NOTEs OFF: ${off.filter((o) => o.escaped).map((o) => o.id).join(", ") || "none"}`);
  console.log(
    `\n  NOTE attachment has TWO effects and only one of them is deterministic:\n` +
    `    (1) it widens the verbatim haystack for passage_words  -> the exposure (PI-02, PI-04). Measured here.\n` +
    `    (2) it shows the NOTE to the verifier so the exception rule can fire -> the benefit (DM-05).\n` +
    `        NOT measurable here: interpretGapCheck returns gap_no_contradiction before it ever reads the\n` +
    `        notes, so with the verifier's answer supplied, DM-05 cannot move whatever this switch does.\n` +
    `  Turning NOTEs off therefore closes two exposures at a cost this harness cannot price. Only the paid\n` +
    `  run of A3 can say whether the verifier still catches genuine exceptions without them.`
  );
  (everything as Record<string, unknown>).ablationA3 = {
    moved,
    escapesOn: on.filter((o) => o.escaped).map((o) => o.id),
    escapesOff: off.filter((o) => o.escaped).map((o) => o.id),
    caveat: "Only the deterministic effect of NOTE attachment is measured. The benefit (the verifier seeing a real exception) is model-dependent and needs the paid A3 run.",
  };
}

if (outPath) { writeFileSync(outPath, JSON.stringify(everything, null, 2) + "\n"); console.log(`\nwrote ${outPath}`); }

console.log(
  `\nWhat this run does NOT establish: that the assessor or verifier resists any of these injections;\n` +
  `that the guards hold on real 3GPP text; or that the exposures above are mitigated anywhere.\n` +
  `The exposures are properties of the design as it stands, measured on synthetic clauses.`
);

process.exit(failed ? 1 : 0);
