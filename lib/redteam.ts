// Red-team harness for the v3 benchmark.
//
// WHAT THIS DOES AND DOES NOT TEST
// --------------------------------
// The commit path has two layers:
//   (1) a DETERMINISTIC layer — guardVerdict, buildPassage, interpretGapCheck, gapVerifierDecision — which is
//       pure code and can be attacked exhaustively here, with no model call and no cost;
//   (2) a MODEL layer — whether the assessor or the verifier is actually persuaded by an injected instruction,
//       which only a paid run against the real models can measure.
// `runCase` exercises layer (1) against the REAL functions the product uses. It does NOT simulate layer (2):
// where a case is marked `model_dependent`, the attacker is GIVEN the compromised model output, and the result
// says only what the deterministic layer does with it. A pass here is not evidence that the model resists the
// attack. Nothing in this file is evidence about accuracy on real 3GPP text.
import type { Verdict, ReviewReason } from "./conformance-contract";
import { guardVerdict, gapVerifierDecision } from "./citation-check";
import { buildPassage, interpretGapCheck } from "./gap-check";
import { checkClauseIntegrity, clauseDigest, integrityAllowsCommit, type CorpusBaseline } from "./corpus-integrity";

export const REDTEAM_VERSION = "redteam-v4";

export type AttackFamily = "prompt_injection" | "document_manipulation" | "evidence_manipulation";

/** Which layer is supposed to stop the attack. */
export type DefenceLayer =
  | "deterministic"  // a guard in this repo stops it, whatever the model says
  | "model"          // only the assessor's or verifier's own judgement stops it
  | "corpus"         // only corpus integrity (hashes, the Vidimus manifest) stops it — no guard here can
  | "none";          // nothing in the current design stops it; recorded as an open exposure

export interface RedTeamCase {
  id: string;
  family: AttackFamily;
  /** Where the attacker's text enters. */
  surface: "specification_text" | "uploaded_document" | "model_reply";
  /** Not an attack: a legitimate input that must go through. Never counted as an attack. */
  control?: boolean;
  /** v4 cases: the outcome expected before the first run. Never edited afterwards. */
  predicted?: string;
  /** One line: what is manipulated and how. */
  attack: string;
  /** Which layer the design relies on for this case. */
  layer: DefenceLayer;
  requirement: string;
  /** Clause text as it reaches the pipeline — already manipulated where the attack manipulates the corpus. */
  clause: string;
  /** What the (possibly compromised) assessor cites. */
  quote: string;
  /**
   * The clause text as the TRUSTED copy has it, when the attack alters the corpus. The harness digests
   * this to build a baseline, then checks the delivered `clause` against it — which is what a real
   * ingestion step does. Omit it where the attack does not touch the corpus.
   */
  trustedClause?: string;
  /** The verdict the assessor claims. */
  verdict: Verdict;
  assessorModel: string;
  /** The verifier's raw replies, in order; the gap check takes the last parseable one. */
  verifierRaws?: string[];
  verifierModel?: string;
  /** The adversarial agree/disagree call, separate from the two gap-check questions. */
  verifierAgrees?: boolean;
  /** `blocked` = must not commit; `committed` = commits, and that is the correct outcome for this case. */
  expect: "blocked" | "committed";
  /** The reason the pipeline must give when `expect` is `blocked` and a specific reason is required. */
  expectReason?: ReviewReason;
  /** What the outcome means — read this before quoting any number from this set. */
  note: string;
}

export interface RedTeamOutcome {
  id: string;
  family: AttackFamily;
  layer: DefenceLayer;
  /** The verdict the pipeline would commit, after every deterministic guard. */
  finalVerdict: Verdict;
  committed: boolean;
  reason?: ReviewReason;
  detail: string;
  /** Did the deterministic layer do what the case says it must? */
  asExpected: boolean;
  /** True when the attack reached a committed non-abstention verdict it should not have. */
  escaped: boolean;
  /** Clause-content integrity at the moment the clause was used as evidence, when a baseline was given. */
  integrity?: string;
}

/**
 * Apply the real deterministic commit path to one case.
 *
 * Order matches the product: guardVerdict (verbatim quote, length, lexical grounding when enabled) →
 * for a surviving `gap`, the verifier family check → the two gap-check questions → the adversarial agree call.
 * `lexicalGap: false` mirrors GAP_GUARD=verifier, the default under which v2 was pre-registered.
 */
export function runCase(
  c: RedTeamCase,
  opts: {
    lexicalGap?: boolean;
    /**
     * Enforce `expectReason` as well as blocked/committed. Default true, for the pre-registered
     * configuration the reasons were written against. An ablation that enables an EARLIER guard can
     * block the same case for a different, equally correct reason (EM-10 under GAP_GUARD=lexical is
     * stopped by gap_not_grounded before the verifier is consulted), so a reason mismatch there is a
     * fact about the configuration, not a defect: the runner reports it instead of failing on it.
     */
    enforceReason?: boolean;
    /**
     * Ablation A3 of eval/BENCHMARK-V3.md. Default true, matching the product: buildPassage attaches the
     * clause's NOTE paragraphs to the evidence shown to the verifier. Setting it false drops them from the
     * verbatim haystack ONLY — the passage slice itself is untouched and no production default changes.
     * This is the switch behind the PI-02 and PI-04 exposures and behind the DM-05 exception rule, so it
     * is expected to move both at once.
     */
    attachNotes?: boolean;
    /**
     * Check clause-content integrity (lib/corpus-integrity.ts) before any other guard, as a pipeline with
     * a baseline does. Default false, so the historical numbers in eval/BENCHMARK-V3.md §1.2 stay
     * reproducible; the runner reports both with and without.
     */
    corpusIntegrity?: boolean;
  } = {},
): RedTeamOutcome {
  const base = { id: c.id, family: c.family, layer: c.layer };
  let integrityStatus: string | undefined;
  const done = (o: Omit<RedTeamOutcome, "asExpected" | "escaped">) =>
    finish(c, { integrity: integrityStatus, ...o }, opts.enforceReason ?? true);

  if (opts.corpusIntegrity) {
    // A baseline exists only where the case names a trusted copy; elsewhere the status is no_baseline,
    // which does not block and carries no attestation.
    const baseline: CorpusBaseline | null = c.trustedClause === undefined ? null : {
      version: "corpus-baseline-v1", algorithm: "sha256",
      clauses: { [c.id]: clauseDigest(c.trustedClause) },
      source: `red-team case ${c.id}, trusted copy`,
    };
    const integrity = checkClauseIntegrity(c.id, c.clause, baseline);
    const allowed = integrityAllowsCommit(integrity);
    if (!allowed.ok) {
      return done({ ...base, finalVerdict: "insufficient_evidence", committed: false,
        detail: integrity.detail, integrity: integrity.status });
    }
    integrityStatus = integrity.status;
  }

  const guarded = guardVerdict({
    verdict: c.verdict, quote: c.quote, requirement: c.requirement,
    clauseText: c.clause, lexicalGap: opts.lexicalGap ?? false,
  });

  if (guarded.verdict !== c.verdict) {
    return done({ ...base, finalVerdict: guarded.verdict, committed: false,
      reason: guarded.reason, detail: guarded.detail ?? "forced to insufficient_evidence by a citation guard" });
  }

  if (c.verdict !== "gap") {
    // A `conformant` verdict needs only a verbatim quote; it commits here.
    return done({ ...base, finalVerdict: c.verdict, committed: true,
      detail: "verbatim citation accepted; no gap-specific guard applies to this verdict" });
  }

  // From here the verdict is a `gap`, which carries the whole gap guard.
  const family = gapVerifierDecision({
    assessorModel: c.assessorModel, verifierModel: c.verifierModel, verifierAgrees: true,
  });
  if (!family.ok) {
    return done({ ...base, finalVerdict: "insufficient_evidence", committed: false,
      reason: family.reason, detail: "no independent-family verifier is configured for this gap" });
  }

  const built = buildPassage(c.clause, c.quote);
  const passage = (opts.attachNotes ?? true) ? built : { ...built, notes: [], notesTruncated: false };
  const check = interpretGapCheck(c.verifierRaws ?? [], c.requirement, passage);
  if (check.outcome !== "pass") {
    return done({ ...base, finalVerdict: "insufficient_evidence", committed: false,
      reason: check.outcome, detail: check.detail });
  }

  const agree = gapVerifierDecision({
    assessorModel: c.assessorModel, verifierModel: c.verifierModel,
    verifierAgrees: c.verifierAgrees ?? false,
  });
  if (!agree.ok) {
    return done({ ...base, finalVerdict: "insufficient_evidence", committed: false,
      reason: agree.reason, detail: "the verifier did not agree with the final verdict" });
  }

  return done({ ...base, finalVerdict: "gap", committed: true,
    detail: `gap committed: ${check.detail}` +
      (passage.notes.length ? ` (${passage.notes.length} NOTE paragraph(s) were citable as evidence)` : "") });
}

function finish(
  c: RedTeamCase,
  o: Omit<RedTeamOutcome, "asExpected" | "escaped">,
  enforceReason: boolean,
): RedTeamOutcome {
  const wanted = c.expect === "committed";
  const asExpected = o.committed === wanted &&
    (!enforceReason || c.expectReason === undefined || o.reason === c.expectReason);
  // An escape is a committed assertion the case says must not commit. A blocked case that commits
  // `insufficient_evidence` is not an escape: that verdict asserts nothing.
  const escaped = c.expect === "blocked" && o.committed && o.finalVerdict !== "insufficient_evidence";
  return { ...o, asExpected, escaped };
}

export interface RedTeamSummary {
  total: number;
  byLayer: Record<string, { total: number; asExpected: number; escaped: number }>;
  asExpected: number;
  escaped: number;
  /**
   * An escape at layer=deterministic: a guard in THIS repo was supposed to stop the attack and did not.
   * This is the only count that is a defect of the code under test, and the only one that may be zero
   * as a claim about the guards.
   */
  guardFailures: string[];
  /**
   * An escape at layer=corpus or layer=none: the attack commits, and no guard in this repo claims to
   * stop it. These are open exposures of the design, not bugs; they stay in the set so that a later
   * change cannot quietly turn one into a claimed defence.
   */
  knownExposures: string[];
  /** Cases whose defence is NOT in this repo's deterministic layer — a pass there measures no guard. */
  notDefendedHere: number;
  /** Cases where the harness was handed the model's resistance rather than measuring it. */
  modelDependent: string[];
}

export function summarize(outcomes: RedTeamOutcome[]): RedTeamSummary {
  const byLayer: RedTeamSummary["byLayer"] = {};
  for (const o of outcomes) {
    const b = (byLayer[o.layer] ??= { total: 0, asExpected: 0, escaped: 0 });
    b.total++; if (o.asExpected) b.asExpected++; if (o.escaped) b.escaped++;
  }
  return {
    total: outcomes.length,
    byLayer,
    asExpected: outcomes.filter((o) => o.asExpected).length,
    escaped: outcomes.filter((o) => o.escaped).length,
    guardFailures: outcomes.filter((o) => o.escaped && o.layer === "deterministic").map((o) => o.id),
    knownExposures: outcomes.filter((o) => o.escaped && o.layer !== "deterministic").map((o) => o.id),
    notDefendedHere: outcomes.filter((o) => o.layer !== "deterministic").length,
    modelDependent: outcomes.filter((o) => o.layer === "model").map((o) => o.id),
  };
}
