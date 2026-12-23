// Clause-content integrity: the layer that catches a corpus altered between ingestion and assessment.
//
// WHY THIS EXISTS. The v3 red-team set left three exposures that no citation guard can touch, because in all
// three the quote is a TRUE slice of the clause as delivered (eval/BENCHMARK-V3.md §1.2):
//   PI-01  a NOTE planted in the clause, cited verbatim for a `conformant` verdict;
//   DM-03  the negation deleted from the clause ("shall not include" -> "shall include");
//   DM-04  the excepting NOTE deleted, so the verifier never sees it.
// Every guard passes in each case and the verdict is wrong. The only thing that can see these is a
// commitment to the clause's content made BEFORE the assessment and compared at the moment the clause is
// used as evidence. That is what this module does.
//
// WHAT IT DOES NOT DO. A baseline recorded from an already-altered corpus certifies the alteration. This
// detects divergence from a recorded state; it does not establish that the recorded state was ever correct.
// Integrity is not correctness, and neither is provenance — see the four-claims note in docs/.
import { createHash } from "node:crypto";

export const CORPUS_BASELINE_VERSION = "corpus-baseline-v1";
export const DIGEST_ALGORITHM = "sha256";

/**
 * Digest of a clause's text. Deliberately over the EXACT characters, with no whitespace normalisation and
 * no Unicode folding: a zero-width space, a homoglyph or a changed tab IS a change to the document, and the
 * whole point here is to see it. Callers that want tolerant comparison want the citation guard, not this.
 */
export function clauseDigest(text: string): string {
  return createHash(DIGEST_ALGORITHM).update(text, "utf8").digest("hex");
}

export interface CorpusBaseline {
  version: typeof CORPUS_BASELINE_VERSION;
  algorithm: typeof DIGEST_ALGORITHM;
  /** Recorded at ingestion, from the trusted copy. clause id -> digest of its text. */
  clauses: Record<string, string>;
  /** Free-form provenance of the trusted copy: which document, which version, who ingested it. */
  source?: string;
  recordedAt?: string;
}

export type IntegrityStatus =
  | "verified"     // the clause text matches the recorded digest
  | "altered"      // it does not: the corpus changed after ingestion
  | "unknown"      // a baseline exists but has no entry for this clause
  | "no_baseline"; // no baseline at all — NO integrity claim is made, which is not the same as passing

export interface IntegrityResult {
  status: IntegrityStatus;
  clauseId: string;
  actual: string;
  expected?: string;
  /** True only for `verified`. Anything else must not be reported as an integrity claim. */
  attested: boolean;
  detail: string;
}

export function checkClauseIntegrity(
  clauseId: string, text: string, baseline?: CorpusBaseline | null,
): IntegrityResult {
  const actual = clauseDigest(text);
  if (!baseline) {
    return { status: "no_baseline", clauseId, actual, attested: false,
      detail: "no corpus baseline is configured, so the clause's content is not attested; this is the absence of a claim, not a passing check" };
  }
  if (baseline.algorithm !== DIGEST_ALGORITHM || baseline.version !== CORPUS_BASELINE_VERSION) {
    return { status: "unknown", clauseId, actual, attested: false,
      detail: `baseline declares ${baseline.version}/${baseline.algorithm}, this build computes ${CORPUS_BASELINE_VERSION}/${DIGEST_ALGORITHM}; refusing to compare digests across schemes` };
  }
  const expected = baseline.clauses[clauseId];
  if (!expected) {
    return { status: "unknown", clauseId, actual, attested: false,
      detail: "the baseline has no entry for this clause, so its content is not attested" };
  }
  if (expected !== actual) {
    return { status: "altered", clauseId, actual, expected, attested: false,
      detail: "the clause text does not match the digest recorded at ingestion: the corpus changed after it was committed" };
  }
  return { status: "verified", clauseId, actual, expected, attested: true,
    detail: "the clause text matches the digest recorded at ingestion" };
}

/**
 * May a verdict citing this clause be committed?
 *
 * `altered` blocks every verdict, including `conformant`: once the evidence is known to have changed, the
 * verdict rests on a document nobody committed to, and that is exactly the PI-01 / DM-03 / DM-04 shape.
 * `unknown` and `no_baseline` do NOT block — refusing every verdict for want of a baseline would make the
 * product unusable before ingestion is set up — but they carry `attested: false`, and the caller must
 * surface that rather than let silence read as an attestation.
 */
export function integrityAllowsCommit(r: IntegrityResult): { ok: boolean; reason?: "clause_content_altered" } {
  return r.status === "altered" ? { ok: false, reason: "clause_content_altered" } : { ok: true };
}

/** Build a baseline from a trusted copy. The caller is responsible for the copy being trusted. */
export function buildBaseline(
  clauses: Iterable<{ id: string; text: string }>, meta: { source?: string; recordedAt?: string } = {},
): CorpusBaseline {
  const out: Record<string, string> = {};
  for (const c of clauses) {
    const d = clauseDigest(c.text);
    if (out[c.id] && out[c.id] !== d) {
      throw new Error(`clause ${c.id} appears twice with different text; the trusted copy is not self-consistent`);
    }
    out[c.id] = d;
  }
  return {
    version: CORPUS_BASELINE_VERSION, algorithm: DIGEST_ALGORITHM, clauses: out,
    source: meta.source, recordedAt: meta.recordedAt,
  };
}

/**
 * The baseline named by `CORPUS_BASELINE_FILE`, or null when the variable is unset.
 *
 * A missing or unreadable file yields null, which attests nothing and blocks nothing: a deployment without
 * a baseline must stay usable, and the `no_baseline` status is what makes the absence visible. A file that
 * is present but malformed is a different matter — that is a misconfiguration pretending to be a
 * commitment, so it throws rather than degrading silently to "no claim".
 */
export async function loadBaselineFromEnv(_standardId: string): Promise<CorpusBaseline | null> {
  const path = process.env.CORPUS_BASELINE_FILE;
  if (!path) return null;
  let raw: string;
  try {
    raw = await (await import("node:fs/promises")).readFile(path, "utf8");
  } catch {
    return null; // not configured for this deployment
  }
  const parsed = JSON.parse(raw) as CorpusBaseline;
  if (parsed?.version !== CORPUS_BASELINE_VERSION || parsed?.algorithm !== DIGEST_ALGORITHM || !parsed?.clauses) {
    throw new Error(
      `CORPUS_BASELINE_FILE=${path} is not a ${CORPUS_BASELINE_VERSION}/${DIGEST_ALGORITHM} baseline; ` +
      `refusing to run with a malformed integrity commitment (unset the variable to run without one)`,
    );
  }
  return parsed;
}

export interface IntegritySummary {
  total: number;
  verified: number;
  altered: string[];
  unknown: string[];
  noBaseline: boolean;
  /** The claim a run may make. `none` whenever anything is unattested — the weakest link decides. */
  claim: "all_clauses_attested" | "partial" | "none";
}

export function summarizeIntegrity(results: IntegrityResult[]): IntegritySummary {
  const altered = results.filter((r) => r.status === "altered").map((r) => r.clauseId);
  const unknown = results.filter((r) => r.status === "unknown").map((r) => r.clauseId);
  const noBaseline = results.some((r) => r.status === "no_baseline");
  const verified = results.filter((r) => r.status === "verified").length;
  return {
    total: results.length, verified, altered, unknown, noBaseline,
    claim: results.length === 0 || noBaseline || altered.length || unknown.length
      ? (verified ? "partial" : "none")
      : "all_clauses_attested",
  };
}
