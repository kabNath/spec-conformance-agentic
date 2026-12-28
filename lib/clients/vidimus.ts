// Vidimus eval sidecar client — calibrated confidence, signed attestation,
// and run manifests.
//
// Authentication: the sidecar signs whatever it is handed, so it is a signing
// oracle to anything that can reach it. Every call therefore carries a bearer
// token. The token is read once at module load and never logged.
import type { Attestation, ClauseCitation } from "../conformance-contract";
import { assertTransport } from "../transport-policy";

const URL = process.env.VIDIMUS_URL ?? "http://localhost:4319";

/** Shared secret for the sidecar. Absent only in the documented insecure
 *  local-development mode, where the sidecar itself runs without auth. */
const TOKEN = process.env.VIDIMUS_AUTH_TOKEN ?? "";
const ALLOW_INSECURE = process.env.VIDIMUS_ALLOW_INSECURE === "1";

/** Production guard: a deployment must never fall into insecure mode by
 *  omission.
 *
 *  Checked on every outbound call rather than at module load. Loading this
 *  module must not throw: it is imported transitively by code paths that
 *  never reach the sidecar (and by tests of those paths), and a module-load
 *  throw turns a credential problem into an unrelated import failure. The
 *  guard still fires before any request leaves, which is where it matters. */
function assertCredentialPolicy(): void {
  if (TOKEN) return;
  if (ALLOW_INSECURE && process.env.NODE_ENV !== "production") return;
  throw new Error(
    "VIDIMUS_AUTH_TOKEN is not set. The signing sidecar must not be called " +
      "without a credential: anything that can reach it can obtain a " +
      "signature from the production key. For local development only, set " +
      "VIDIMUS_ALLOW_INSECURE=1 (refused when NODE_ENV=production).",
  );
}

function headers(): Record<string, string> {
  assertCredentialPolicy();
  assertTransport("VIDIMUS_URL", URL); // the bearer token must not cross a public network in clear (lib/transport-policy.ts)
  const h: Record<string, string> = { "Content-Type": "application/json" };
  if (TOKEN) h["Authorization"] = `Bearer ${TOKEN}`;
  return h;
}

/** One place for every sidecar call, so auth and error handling cannot drift
 *  between endpoints. Never includes the token in a thrown message. */
async function call<T>(path: string, body: unknown, timeoutMs = 10_000): Promise<T> {
  const res = await fetch(`${URL}${path}`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw await sidecarError(path, res);
  return (await res.json()) as T;
}

async function get<T>(path: string, timeoutMs = 10_000): Promise<T> {
  const res = await fetch(`${URL}${path}`, {
    method: "GET",
    headers: headers(),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw await sidecarError(path, res);
  return (await res.json()) as T;
}

export class SidecarError extends Error {
  constructor(
    readonly path: string,
    readonly status: number,
    readonly detail: string,
  ) {
    super(`vidimus ${path} ${status}${detail ? `: ${detail}` : ""}`);
    this.name = "SidecarError";
  }
  /** 401/403: the service is reachable but we are not authorised. Distinct
   *  from 5xx, because the operator action is different. */
  get isAuthFailure(): boolean {
    return this.status === 401 || this.status === 403;
  }
  /** 409: an expected manifest already exists and differs, or a completion
   *  arrived with no expectation. Never retry blindly. */
  get isConflict(): boolean {
    return this.status === 409;
  }
}

async function sidecarError(path: string, res: Response): Promise<SidecarError> {
  let detail = "";
  try {
    const body = (await res.json()) as { detail?: unknown };
    detail = typeof body?.detail === "string" ? body.detail : "";
  } catch {
    /* non-JSON body: status alone is the signal */
  }
  return new SidecarError(path, res.status, detail);
}

// --- attestation ----------------------------------------------------------
export async function attest(input: {
  requirement: string;
  verdict: string;
  assessorConfidence: number;
  verifierConfidence: number;
  verifierAgrees: boolean;
  citations: ClauseCitation[];
}): Promise<Attestation> {
  const d = await call<Record<string, unknown>>("/attest", {
    requirement: input.requirement,
    verdict: input.verdict,
    assessor_confidence: input.assessorConfidence,
    verifier_confidence: input.verifierConfidence,
    verifier_agrees: input.verifierAgrees,
    citations: input.citations,
  });
  return {
    calibrated: d.calibrated as boolean,
    calibratedConfidence: d.calibrated_confidence as number | null,
    ciLow: d.ci_low as number | null,
    ciHigh: d.ci_high as number | null,
    rawConfidence: d.raw_confidence as number,
    calibrationVersion: d.calibration_version as string,
    nReference: d.n_reference as number,
    trancheN: d.tranche_n as number,
    keyId: d.key_id as string,
    issuedAt: d.issued_at as string,
    contentHash: d.content_hash as string,
    signature: d.signature as string,
    publicKey: d.public_key as string,
  };
}

/** Integrity and signer trust of a stored verdict attestation. */
export const verifyAttestation = <T>(body: unknown) => call<T>("/verify", body);

/** Signed tool-call record. */
export const signCall = <T>(body: unknown) => call<T>("/sign-call", body);

// --- run manifests --------------------------------------------------------
// Two manifests, signed at two different times. The expected manifest is
// committed BEFORE assessment and cannot be revised; the completion manifest
// references it by hash and is reconciled against it. A Merkle root proves a
// given set hashes to a value, not that the set is the right one or complete.

export interface ExpectedManifestInput {
  runId: string;
  orgIdSha256: string;
  sourceDocumentSha256: string;
  extractorVersion: string;
  extractorConfigSha256: string;
  specId: string;
  specVersion: string;
  specRelease: string;
  /** Ordered [requirementId, sha256(requirementText)] pairs. The order is
   *  part of the commitment. */
  items: Array<[string, string]>;
}

export interface ExpectedManifestResult {
  manifest: Record<string, unknown>;
  manifest_sha256: string;
  /** false when an identical manifest was already committed (safe retry). */
  created: boolean;
}

/**
 * Commit the expected-requirement manifest. MUST be called after extraction
 * and before the first assessor call: a manifest derived from the verdicts a
 * run produced can only say that the verdicts it has are the verdicts it has.
 *
 * Concurrency: the sidecar decides the winner with an exclusive create, so a
 * second commit for the same run either returns `created: false` (identical)
 * or throws a 409 conflict (different). Never retry a 409 by rewriting.
 */
export const commitExpectedManifest = (i: ExpectedManifestInput) =>
  call<ExpectedManifestResult>("/manifest/expected", {
    run_id: i.runId,
    org_id_sha256: i.orgIdSha256,
    source_document_sha256: i.sourceDocumentSha256,
    extractor_version: i.extractorVersion,
    extractor_config_sha256: i.extractorConfigSha256,
    spec_id: i.specId,
    spec_version: i.specVersion,
    spec_release: i.specRelease,
    items: i.items,
  });

export const readExpectedManifest = (runId: string) =>
  get<Record<string, unknown>>(`/manifest/expected/${encodeURIComponent(runId)}`);

export interface CompletionManifestInput {
  runId: string;
  verdictIds: string[];
  /** Items of the expected manifest, not verdicts produced. */
  committedCount: number;
  /** Verdicts that are abstentions; they are listed in verdictIds too. */
  abstentionCount: number;
  merkleRoot: string;
  merkleScheme?: string;
  calibrationVersion: string;
  modelIds?: Record<string, string>;
  guardConfig?: Record<string, string>;
  /** When assessment began: after the expected manifest was committed. */
  startedAt: string;
  completedAt: string;
  status: "complete" | "partial" | "failed";
}

export const commitCompletionManifest = (i: CompletionManifestInput) =>
  call<{ manifest: Record<string, unknown>; created: boolean }>(
    "/manifest/complete",
    {
      run_id: i.runId,
      verdict_ids: i.verdictIds,
      committed_count: i.committedCount,
      abstention_count: i.abstentionCount,
      merkle_root: i.merkleRoot,
      merkle_scheme: i.merkleScheme ?? "rfc6962-v1",
      calibration_version: i.calibrationVersion,
      model_ids: i.modelIds ?? {},
      guard_config: i.guardConfig ?? {},
      started_at: i.startedAt,
      completed_at: i.completedAt,
      status: i.status,
    },
  );

export interface ReconciliationCheck {
  name: string;
  passed: boolean;
  /** "not_checked": an input was missing. It never counts as passed. */
  outcome?: "passed" | "failed" | "not_checked";
  detail: string;
  ids: string[];
}

export interface ReconciliationReport {
  /** evidence_complete AND execution.succeeded. */
  complete: boolean;
  /** Every check passed. Says nothing about how the run ended. */
  evidence_complete?: boolean;
  /** How the run says it ended: declared, not verified. */
  execution?: { status: string; succeeded: boolean; detail: string };
  /** Whether the date of the commitment is only declared, or proven. */
  commitment_time?: { basis: "declared" | "verified" | "rejected"; issued_at: string | null; proven_at: string | null; source: string | null };
  checks: ReconciliationCheck[];
  note: string;
}

/**
 * Run the reconciliation checks over the stored manifests.
 *
 * `complete: true` means the run declares success and accounted for every item
 * the extractor committed to. It is NOT evidence that any verdict is
 * factually correct, and not evidence that the extractor found every
 * requirement in the source document.
 */
export const reconcileRun = (i: {
  runId: string;
  verdictTextHashes?: Record<string, string>;
  recomputedMerkleRoot?: string;
  abstainedIds?: string[];
}) =>
  call<ReconciliationReport>("/manifest/reconcile", {
    run_id: i.runId,
    verdict_text_hashes: i.verdictTextHashes ?? null,
    recomputed_merkle_root: i.recomputedMerkleRoot ?? null,
    abstained_ids: i.abstainedIds ?? null,
  });

/** Exported for tests only. */
export const __testing = { headers, assertCredentialPolicy, URL };
