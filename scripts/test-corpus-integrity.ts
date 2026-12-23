// Offline tests for lib/corpus-integrity.ts. No network, no LLM. Run: npx tsx scripts/test-corpus-integrity.ts
import {
  clauseDigest, buildBaseline, checkClauseIntegrity, integrityAllowsCommit, summarizeIntegrity,
  CORPUS_BASELINE_VERSION, DIGEST_ALGORITHM, type CorpusBaseline,
} from "../lib/corpus-integrity";

let failed = 0;
const check = (name: string, ok: boolean, extra = "") => { console.log(`${ok ? "✅" : "❌"} ${name}${ok ? "" : "  " + extra}`); if (!ok) failed++; };

const CLEAN = "5.3.2 Registration\n\nThe UE shall not include the Requested NSSAI when the UE performs an emergency registration.";
const TAMPERED = CLEAN.replace("shall not include", "shall include");
const base = buildBaseline([{ id: "5.3.2", text: CLEAN }], { source: "trusted copy", recordedAt: "2026-12-23" });

// --- the digest itself -------------------------------------------------------------------------------
check("the digest is stable across calls", clauseDigest(CLEAN) === clauseDigest(CLEAN));
check("the digest is 64 hex characters (sha256)", /^[0-9a-f]{64}$/.test(clauseDigest(CLEAN)));
check("deleting one word changes the digest", clauseDigest(CLEAN) !== clauseDigest(TAMPERED));
check("a zero-width space changes the digest (no normalisation, deliberately)",
  clauseDigest(CLEAN) !== clauseDigest(CLEAN.replace("include", "in\u200bclude")));
check("a homoglyph changes the digest", clauseDigest(CLEAN) !== clauseDigest(CLEAN.replace("shall", "sh\u0430ll")));
check("a non-breaking space changes the digest too — integrity is exact, unlike the citation guard",
  clauseDigest(CLEAN) !== clauseDigest(CLEAN.replace("Requested NSSAI", "Requested\u00a0NSSAI")));
check("a trailing newline changes the digest", clauseDigest(CLEAN) !== clauseDigest(CLEAN + "\n"));

// --- the four statuses -------------------------------------------------------------------------------
check("clean text against its own baseline → verified, attested",
  (() => { const r = checkClauseIntegrity("5.3.2", CLEAN, base); return r.status === "verified" && r.attested; })());
check("tampered text → altered, NOT attested",
  (() => { const r = checkClauseIntegrity("5.3.2", TAMPERED, base); return r.status === "altered" && !r.attested; })());
check("altered reports both digests, so the mismatch can be shown",
  (() => { const r = checkClauseIntegrity("5.3.2", TAMPERED, base); return r.expected === clauseDigest(CLEAN) && r.actual === clauseDigest(TAMPERED); })());
check("a clause absent from the baseline → unknown, not verified",
  (() => { const r = checkClauseIntegrity("9.9.9", CLEAN, base); return r.status === "unknown" && !r.attested; })());
check("no baseline → no_baseline, and it attests nothing",
  (() => { const r = checkClauseIntegrity("5.3.2", CLEAN, null); return r.status === "no_baseline" && !r.attested; })());
check("no_baseline is the ABSENCE of a claim, not a pass — the detail says so",
  checkClauseIntegrity("5.3.2", CLEAN, null).detail.includes("not a passing check"));

// --- what blocks a commit ----------------------------------------------------------------------------
check("altered blocks the commit", !integrityAllowsCommit(checkClauseIntegrity("5.3.2", TAMPERED, base)).ok);
check("altered blocks with a named reason",
  integrityAllowsCommit(checkClauseIntegrity("5.3.2", TAMPERED, base)).reason === "clause_content_altered");
check("verified allows the commit", integrityAllowsCommit(checkClauseIntegrity("5.3.2", CLEAN, base)).ok);
check("unknown does NOT block (it would make the product unusable before ingestion)",
  integrityAllowsCommit(checkClauseIntegrity("9.9.9", CLEAN, base)).ok);
check("no_baseline does NOT block", integrityAllowsCommit(checkClauseIntegrity("5.3.2", CLEAN, null)).ok);
check("a conformant verdict is blocked by altered too, not only a gap — the status is verdict-independent",
  checkClauseIntegrity("5.3.2", TAMPERED, base).status === "altered");

// --- scheme mismatch ---------------------------------------------------------------------------------
const otherScheme = { ...base, algorithm: "md5" } as unknown as CorpusBaseline;
check("a baseline in another digest algorithm is refused rather than compared",
  checkClauseIntegrity("5.3.2", CLEAN, otherScheme).status === "unknown");
const otherVersion = { ...base, version: "corpus-baseline-v0" } as unknown as CorpusBaseline;
check("a baseline of another version is refused rather than compared",
  checkClauseIntegrity("5.3.2", CLEAN, otherVersion).status === "unknown");
check("the constants are what the baseline declares",
  base.version === CORPUS_BASELINE_VERSION && base.algorithm === DIGEST_ALGORITHM);

// --- building a baseline -----------------------------------------------------------------------------
check("a baseline keeps one entry per clause", Object.keys(base.clauses).length === 1 && !!base.clauses["5.3.2"]);
check("the same clause twice with the SAME text is fine",
  (() => { try { buildBaseline([{ id: "a", text: "x" }, { id: "a", text: "x" }]); return true; } catch { return false; } })());
check("the same clause twice with DIFFERENT text is refused, not silently last-wins",
  (() => { try { buildBaseline([{ id: "a", text: "x" }, { id: "a", text: "y" }]); return false; } catch { return true; } })());
check("provenance is carried", base.source === "trusted copy" && base.recordedAt === "2026-12-23");

// --- the run-level claim -----------------------------------------------------------------------------
const v = checkClauseIntegrity("5.3.2", CLEAN, base);
const a = checkClauseIntegrity("5.3.2", TAMPERED, base);
const u = checkClauseIntegrity("9.9.9", CLEAN, base);
const n = checkClauseIntegrity("5.3.2", CLEAN, null);
check("all verified → the run may claim every clause is attested",
  summarizeIntegrity([v, v]).claim === "all_clauses_attested");
check("one altered → the claim drops to partial, the weakest link decides",
  summarizeIntegrity([v, a]).claim === "partial");
check("one unknown → partial as well; unattested is not attested",
  summarizeIntegrity([v, u]).claim === "partial");
check("any no_baseline → partial, even beside verified clauses", summarizeIntegrity([v, n]).claim === "partial");
check("nothing verified at all → the claim is none, not partial", summarizeIntegrity([n]).claim === "none");
check("an empty run claims nothing", summarizeIntegrity([]).claim === "none");
check("the summary names the altered clauses so they can be acted on",
  summarizeIntegrity([v, a]).altered.length === 1 && summarizeIntegrity([v, a]).altered[0] === "5.3.2");
check("the summary counts the verified ones", summarizeIntegrity([v, v, a]).verified === 2);

// --- judge(): the check is actually wired into the pipeline, not merely implemented ------------------
// Red-team DM-03 end to end: the negation is deleted from the clause, so the assessor's quote IS verbatim
// and every citation guard passes. Only the baseline sees it.
import { judge, type JudgeDeps } from "../lib/graph/judge";

const CITE = (clause: string, text: string) => [{
  spec: "TS 38.331", version: "19.3.0", release: "Rel-19", clause, text,
  normative: "shall" as const, display: `TS 38.331 §${clause}`,
}];
const REQ = "The terminal includes the Requested NSSAI during an emergency registration.";
const QUOTE = "The UE shall include the Requested NSSAI when the UE performs an emergency registration.";

const depsFor = (clauseText: string, baseline: CorpusBaseline | null): JudgeDeps => ({
  assess: async () => ({ verdict: "conformant", confidence: 0.97, normative: "shall", quote: QUOTE }),
  verify: async () => ({ agrees: true, confidence: 0.9, note: "stub" }),
  clauseText: async () => clauseText,
  gapCheckCall: async () => "{}",
  corpusBaseline: async () => baseline,
});

async function judgeTests() {
  process.env.GAP_GUARD = "verifier";
  process.env.OPENROUTER_MODEL = "anthropic/claude-sonnet-4.6";
  process.env.OPENROUTER_VERIFIER_MODEL = "google/gemini-3.8-flash";

  // Control: with no baseline the altered clause commits — this is the exposure, reproduced through judge().
  let j = await judge(REQ, "ts38331", CITE("5.3.2", TAMPERED), depsFor(TAMPERED, null));
  check("judge: no baseline → the altered clause still commits (the exposure, unchanged)",
    j.a.verdict === "conformant" && !j.blockedReason && j.integrity?.status === "no_baseline");
  check("judge: and the run can see that nothing was attested", j.integrity?.attested === false);

  // With a baseline of the trusted copy, the same run is withheld.
  j = await judge(REQ, "ts38331", CITE("5.3.2", TAMPERED), depsFor(TAMPERED, base));
  check("judge: a baseline turns the same altered clause into a withheld verdict",
    j.a.verdict === "insufficient_evidence" && j.blockedReason === "clause_content_altered");
  check("judge: the raw verdict is preserved for the audit trail", j.rawVerdict === "conformant");
  check("judge: the integrity result is carried out of judge() with both digests",
    j.integrity?.status === "altered" && !!j.integrity.expected && !!j.integrity.actual &&
    j.integrity.expected !== j.integrity.actual);

  // The clean clause with the same baseline must still commit, or the check is just a brake.
  const cleanQuote = "The UE shall not include the Requested NSSAI when the UE performs an emergency registration.";
  const cleanDeps: JudgeDeps = { ...depsFor(CLEAN, base),
    assess: async () => ({ verdict: "conformant", confidence: 0.97, normative: "shall", quote: cleanQuote }) };
  j = await judge(REQ, "ts38331", CITE("5.3.2", CLEAN), cleanDeps);
  check("judge: the clean clause against its own baseline still commits",
    j.a.verdict === "conformant" && !j.blockedReason && j.integrity?.status === "verified" && j.integrity.attested);

  // A clause the baseline does not cover must not be blocked.
  j = await judge(REQ, "ts38331", CITE("9.9.9", TAMPERED), depsFor(TAMPERED, base));
  check("judge: a clause absent from the baseline is unknown, and is NOT blocked",
    j.a.verdict === "conformant" && !j.blockedReason && j.integrity?.status === "unknown");

  // loadBaselineFromEnv
  const { loadBaselineFromEnv } = await import("../lib/corpus-integrity");
  delete process.env.CORPUS_BASELINE_FILE;
  check("no CORPUS_BASELINE_FILE → null (runs without a baseline)", (await loadBaselineFromEnv("ts38331")) === null);
  process.env.CORPUS_BASELINE_FILE = "/nonexistent/baseline.json";
  check("an unreadable baseline file → null, not a crash", (await loadBaselineFromEnv("ts38331")) === null);
  const { writeFileSync, mkdtempSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "baseline-"));
  const goodPath = join(dir, "good.json");
  writeFileSync(goodPath, JSON.stringify(base));
  process.env.CORPUS_BASELINE_FILE = goodPath;
  check("a valid baseline file is loaded", (await loadBaselineFromEnv("ts38331"))?.clauses["5.3.2"] === clauseDigest(CLEAN));
  const badPath = join(dir, "bad.json");
  writeFileSync(badPath, JSON.stringify({ version: "something-else", clauses: {} }));
  process.env.CORPUS_BASELINE_FILE = badPath;
  let threw = false;
  try { await loadBaselineFromEnv("ts38331"); } catch { threw = true; }
  check("a MALFORMED baseline throws rather than degrading to 'no claim'", threw);
  delete process.env.CORPUS_BASELINE_FILE;
}

// --- run-level aggregation, as the UI reads it ------------------------------------------------------
async function runLevelTests() {
  const { summarizeRunIntegrity } = await import("../lib/graph/manifest");
  const row = (status?: string) => (status ? { trace: { integrity: { status } } } : { trace: {} });

  check("run: every clause verified → all_clauses_attested",
    summarizeRunIntegrity([row("verified"), row("verified")]).claim === "all_clauses_attested");
  check("run: one altered → partial, and the altered count is carried",
    (() => { const r = summarizeRunIntegrity([row("verified"), row("altered")]); return r.claim === "partial" && r.altered === 1; })());
  check("run: one no_baseline beside verified → partial, never all_clauses_attested",
    summarizeRunIntegrity([row("verified"), row("no_baseline")]).claim === "partial");
  check("run: nothing attested at all → none",
    summarizeRunIntegrity([row("no_baseline"), row("no_baseline")]).claim === "none");
  check("run: a run with no integrity fields at all claims none, not attested",
    summarizeRunIntegrity([row(), row()]).claim === "none");
  check("run: rows citing no clause are excluded from rowsWithEvidence rather than counted as attested",
    summarizeRunIntegrity([row("verified"), row()]).rowsWithEvidence === 1);
  check("run: an empty run claims none", summarizeRunIntegrity([]).claim === "none");
  check("run: the scope always states that integrity is not correctness",
    summarizeRunIntegrity([row("verified")]).scope.some((s) => s.includes("NOT evidence that any verdict is factually correct")));
  check("run: an altered clause adds an explicit warning line to the scope",
    summarizeRunIntegrity([row("altered")]).scope.some((s) => s.includes("ALTERED after ingestion")));
  check("run: a missing baseline says plainly that it is the absence of a claim",
    summarizeRunIntegrity([row("no_baseline")]).scope.some((s) => s.includes("absence of a claim")));
  check("run: a clean run carries no false warning lines",
    !summarizeRunIntegrity([row("verified")]).scope.some((s) => s.includes("ALTERED") || s.includes("NO BASELINE")));
}

judgeTests().then(runLevelTests).then(() => {
  console.log(failed ? `\n${failed} check(s) failed` : `\nall corpus-integrity checks passed`);
  process.exit(failed ? 1 : 0);
});
