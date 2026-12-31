/**
 * Conformance matrix — shared contract (v1)
 * ------------------------------------------------------------------
 * Single source of truth for the front end and the back end. The API
 * serializes to exactly these shapes; the UI consumes exactly these
 * shapes. Freeze this before touching either side.
 *
 * Design rules baked in:
 *  - Verdict (the assessment) is SEPARATE from review status (a flag).
 *  - Every claim is addressable to an exact clause (liability firewall).
 *  - Confidence is 0..1; the review threshold lives in config, not here.
 *  - Provenance on both sides (impl-doc span + cited clauses) = auditable.
 */

/* ── Enums ──────────────────────────────────────────────────────── */

/** The assessment itself. Never includes "needs review" — that's a flag. */
export type Verdict = "conformant" | "gap" | "insufficient_evidence";

/** 3GPP normative force of the governing clause text. */
export type NormativeKeyword =
  | "shall" | "shall_not" | "should" | "should_not" | "may" | "none";

/** Why an item was routed to human review (when review.required === true). */
export type ReviewReason =
  | "low_confidence"
  | "verifier_disagreement"
  | "no_clause_found"
  | "conflicting_clauses"
  | "citation_not_verbatim"   // the cited excerpt is missing or not verbatim in the ingested clause → verdict forced to insufficient_evidence
  | "citation_too_short"      // the cited excerpt IS exact but under the minimum length (4 words) → verdict forced to insufficient_evidence
  | "citation_cuts_negation"  // the cited excerpt IS exact but leaves out the "not" just before it → verdict forced to insufficient_evidence
  | "citation_drops_exception" // red-team v6: the excerpt IS exact but stops right before "unless"/"except" in the same sentence → forced to insufficient_evidence. Additive
  | "gap_not_grounded"        // a gap needs a shall/must sentence about the requirement's subject → forced to insufficient_evidence
  | "verifier_same_family"
  | "gap_off_subject"          // GAP_GUARD=verifier: the cited passage is not about the requirement's subject
  | "gap_no_contradiction"     // …or it does not contradict the requirement (silence / permitted / excepted by a NOTE)
  | "gap_verifier_unusable"   // …or the verifier's answer was malformed or cited words that are not in the texts   // a gap may only commit after an independent model family agrees
  // Added after the v3 red-team set: the clause text used as evidence does not match the digest recorded at
  // ingestion, so every verdict citing it is withheld, `conformant` included (lib/corpus-integrity.ts).
  // Additive: this value is new, no stored value changes meaning, and rows written before it keep theirs.
  | "clause_content_altered";

/** `interrupted`: the process executing the run stopped sending heartbeats (killed, restarted, timed out) and a sweep
 *  recorded it (lib/run-recovery.ts). Not `failed`: nothing reported an error. Additive: no stored value changes meaning. */
export type RunStatus = "queued" | "running" | "complete" | "failed" | "interrupted";

/** Only a `complete` run holds every verdict it set out to make; the rows of any other run are partial results. */
export const runIsPartial = (status: string) => status !== "complete";

/** What the run page says above the matrix of a run that is not complete, or null for a complete run. */
export function partialNotice(status: string, rows: number, interruption?: RunInterruption): string | null {
  if (!runIsPartial(status)) return null;
  const shown = `${rows} verdict${rows === 1 ? "" : "s"}`;
  if (status === "interrupted")
    return `Interrupted: partial results. The ${shown} below ${rows === 1 ? "was" : "were"} stored before the run stopped` +
      `${interruption?.itemsExtracted != null ? `, out of ${interruption.itemsExtracted} extracted requirements` : ""}; the rest were never assessed.` +
      `${interruption ? ` ${interruption.reason}` : ""} Start a new run to assess the whole document.`;
  if (status === "failed") return `Failed: partial results. The ${shown} below ${rows === 1 ? "was" : "were"} made before the run stopped on an error.`;
  return `In progress (${status}): the ${shown} below ${rows === 1 ? "is" : "are"} stored so far. If the process executing it stops, the run will be marked interrupted.`;
}

/** Why and when a run was recorded as interrupted (kept in its summary). */
export interface RunInterruption { at: string; lastHeartbeatAt: string; staleAfterSeconds: number; reason: string; rowsStored: number; itemsExtracted: number | null }

/* ── Citation: the addressable unit of evidence ─────────────────── */

export interface ClauseCitation {
  spec: string;              // e.g. "TS 38.331"
  version: string;           // e.g. "18.3.0"
  release: string;           // e.g. "Rel-18"
  clause: string;            // clause path, e.g. "5.5.3"
  clauseTitle?: string;      // e.g. "Ephemeris and timing validity"
  text: string;              // EXACT span that grounds the claim, verbatim
  /** The assessor's supporting quote; set only once verified verbatim against the full clause text. */
  excerpt?: string;
  normative: NormativeKeyword;
  page?: number;
  charStart?: number;
  charEnd?: number;
  /** Canonical display string, derived. e.g. "3GPP TS 38.331 v18.3.0 §5.5.3" */
  display: string;
}

/* ── The verifier's independent result ──────────────────────────── */

export interface VerifierResult {
  agrees: boolean;
  note: string;
  confidence: number;        // 0..1
}

/* ── Vidimus attestation — calibrated confidence + tamper-evident signature ── */
export interface Attestation {
  /** Empirical accuracy of the raw-confidence tranche (eval/calibration.json). */
  calibrated: boolean;          // false => tranche has < 10 reference items: no calibrated value, no interval
  calibratedConfidence: number | null;
  ciLow: number | null;         // Wilson 95% interval of the tranche
  ciHigh: number | null;
  rawConfidence: number;        // uncalibrated LLM signal (mean of assessor + verifier)
  calibrationVersion: string;   // "none" when no calibration file was loaded
  nReference: number;           // reference predictions behind the calibration
  trancheN: number;             // reference predictions in this tranche
  keyId: string;                // fingerprint of the signing key (signed); check it against trusted-keys.json
  issuedAt: string;             // UTC time asserted by the signer (signed)
  contentHash: string;          // SHA-256 of canonical payload
  signature: string;            // Ed25519 signature of the content hash
  publicKey: string;            // verifier's public key (hex)
}

/* ── Review flag (orthogonal to verdict) ────────────────────────── */

export interface ReviewState {
  required: boolean;
  reason?: ReviewReason;
  resolvedBy?: string;
  resolvedAt?: string;
  overrideVerdict?: Verdict;
}

/* ── Where the requirement came from (impl-doc side provenance) ──── */

export interface RequirementSource {
  documentId: string;
  documentName: string;      // e.g. "ntn_feature_spec.docx"
  section?: string;          // e.g. "3.4"
  charStart?: number;
  charEnd?: number;
}

/* ── The core object: one row of the conformance matrix ─────────── */

export interface EvaluatedRequirement {
  id: string;
  runId: string;

  requirement: string;       // atomic, testable requirement text
  source: RequirementSource;

  citations: ClauseCitation[]; // empty ⇒ verdict must be insufficient_evidence
  verdict: Verdict;
  normative: NormativeKeyword; // force of the cited sentence that governs THIS requirement (lib/normative.ts); clause-level strongest keyword only when no sentence overlaps
  confidence: number;          // 0..1 (trust layer)

  verifier: VerifierResult;
  review: ReviewState;

  gapNote?: string;
  retrievalPath?: string[];    // ToC → section → clause trail (audit trail)
  attestation?: Attestation;   // vidimus: calibrated confidence + signed proof
  trace?: import("./trace").RequirementTrace; // audit trace: raw verdict before the guards, guard reason, quote status (lib/trace.ts)

  model: string;
  evaluatedAt: string;
}

/* ── The parent run ─────────────────────────────────────────────── */

export interface AssetRef {
  documentId: string;
  documentName: string;
  kind: "standard" | "implementation";
}

export interface RunSummary {
  total: number;
  conformant: number;
  gaps: number;
  insufficientEvidence: number;
  needsReview: number;
}

export interface ConformanceRun {
  id: string;
  tenantId: string;          // multi-tenant isolation (Postgres RLS)
  name: string;
  targetRelease: string;     // e.g. "Rel-18"
  status: RunStatus;

  assets: AssetRef[];

  summary: RunSummary;
  requirements: EvaluatedRequirement[];

  reviewThreshold: number;   // below ⇒ review.required
  /** Present when status is `interrupted`. */
  interruption?: RunInterruption;
  createdBy: string;
  createdAt: string;
  completedAt?: string;
}

/* ── Derived display verdict (UI helper, not stored) ────────────── */

export type DisplayVerdict = Verdict | "needs_review";

/** Review override wins over the raw verdict. The ONLY place the two collapse. */
export function displayVerdict(r: EvaluatedRequirement): DisplayVerdict {
  return r.review.required ? "needs_review" : r.verdict;
}

/** Build the canonical citation display string. */
export function citationDisplay(c: Omit<ClauseCitation, "display">): string {
  return `3GPP ${c.spec} v${c.version} §${c.clause}`;
}
