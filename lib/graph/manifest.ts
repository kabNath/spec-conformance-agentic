// Dual-manifest wiring for the conformance pipeline (workstream 5).
//
// The client in lib/clients/vidimus.ts has been complete for a while and was
// called from nowhere: the manifests existed as an API and not as a property
// of a run. This module is the wiring, and the ORDER is the whole point.
//
//   document -> extract -> COMMIT EXPECTED -> evaluate -> COMPLETION -> reconcile
//
// The expected manifest must be committed BEFORE the first assessor call. A
// manifest derived after assessment can only say that the verdicts a run
// produced are the verdicts it produced, which is a tautology; committed
// before, it says what the run undertook to assess, and reconciliation can
// then find what went missing.
//
// WHAT RECONCILIATION DOES AND DOES NOT ESTABLISH. `complete: true` means
// every committed item is accounted for and the run declares success. It is not evidence that a verdict is
// correct, and not evidence that the extractor found every requirement in the
// document -- an extractor that missed a requirement commits to a short list
// and reconciles perfectly against it. That limit is surfaced to the UI rather
// than left for a reader to assume.

import { createHash } from "node:crypto";

import * as vidimus from "../clients/vidimus";
import type { ReconciliationReport } from "../clients/vidimus";
import type { EvaluatedRequirement } from "../conformance-contract";

/** The three sidecar calls this module makes, as an injectable surface.
 *
 *  Injected rather than imported directly so a test can supply a double. ESM
 *  exports are read-only bindings, so replacing them at runtime is not
 *  possible -- a test that tried would fail with "has only a getter", and
 *  reaching for a module mocker to get around that would make the production
 *  path differ from the tested one. */
export interface ManifestClient {
  commitExpectedManifest: typeof vidimus.commitExpectedManifest;
  commitCompletionManifest: typeof vidimus.commitCompletionManifest;
  reconcileRun: typeof vidimus.reconcileRun;
}

export const defaultClient: ManifestClient = {
  commitExpectedManifest: vidimus.commitExpectedManifest,
  commitCompletionManifest: vidimus.commitCompletionManifest,
  reconcileRun: vidimus.reconcileRun,
};

/** Version of the extraction prompt+parser pair. Bump when either changes:
 *  the manifest records it so two runs over one document can be told apart
 *  when their extractors differed. */
export const EXTRACTOR_VERSION = "spec-conformance.extract.v1";

export const sha256 = (s: string) =>
  createHash("sha256").update(s, "utf8").digest("hex");

/** A requirement's stable id within a run.
 *
 *  Derived from the TEXT, not from its position: a run that extracts the same
 *  requirement at a different index must produce the same id, or reconciliation
 *  reports a substitution where only the ordering moved. The index is still
 *  committed separately, as the manifest's item order. */
export const requirementId = (text: string) => `r-${sha256(text).slice(0, 16)}`;

export interface ExpectedCommitInput {
  runId: string;
  orgId: string;
  implDocText: string;
  requirements: Array<{ requirement: string; section?: string }>;
  spec: { spec: string; version: string; release: string };
  extractorConfig: Record<string, unknown>;
}

export interface CommitOutcome {
  committed: boolean;
  manifestSha256?: string;
  itemIds: string[];
  /** Taken once the commitment is stored: assessment starts here, not at extraction. */
  assessmentStartedAt?: string;
  /** Set when the commitment could not be made. The run continues -- see the
   *  comment in commitExpected -- and this is recorded on the run. */
  unavailable?: string;
}

/**
 * Commit the expected manifest. Call after extraction, before assessment.
 *
 * A FAILURE HERE DOES NOT STOP THE RUN, and that is a deliberate trade with a
 * cost: a run with no commitment cannot be reconciled afterwards, so its
 * results carry no completeness claim at all. Failing the run instead would
 * mean a sidecar outage takes conformance checking offline. The choice is to
 * degrade the claim, not the service -- and to say so loudly on the run rather
 * than let a reader assume a manifest exists.
 */
export async function commitExpected(
  i: ExpectedCommitInput,
  client: ManifestClient = defaultClient,
): Promise<CommitOutcome> {
  const items: Array<[string, string]> = i.requirements.map((r) => [
    requirementId(r.requirement),
    sha256(r.requirement),
  ]);

  const duplicates = items.length - new Set(items.map(([id]) => id)).size;
  if (duplicates > 0) {
    // Two identical requirement texts collapse to one id. Committing both
    // would make the completion manifest unaccountable: one verdict cannot
    // answer two committed items with the same id.
    const seen = new Set<string>();
    for (let n = items.length - 1; n >= 0; n--) {
      if (seen.has(items[n][0])) items.splice(n, 1);
      else seen.add(items[n][0]);
    }
  }

  try {
    const res = await client.commitExpectedManifest({
      runId: i.runId,
      orgIdSha256: sha256(i.orgId),
      sourceDocumentSha256: sha256(i.implDocText),
      extractorVersion: EXTRACTOR_VERSION,
      extractorConfigSha256: sha256(JSON.stringify(i.extractorConfig)),
      specId: i.spec.spec,
      specVersion: i.spec.version,
      specRelease: i.spec.release,
      items,
    });
    return {
      committed: true,
      manifestSha256: res.manifest_sha256,
      itemIds: items.map(([id]) => id),
      assessmentStartedAt: new Date().toISOString(),
    };
  } catch (e) {
    return {
      committed: false,
      itemIds: items.map(([id]) => id),
      unavailable:
        `the expected manifest could not be committed (${(e as Error).message}). ` +
        `This run produces verdicts but NO completeness claim: without a ` +
        `commitment made before assessment there is nothing to reconcile ` +
        `against, so omissions and substitutions cannot be detected.`,
    };
  }
}

/** RFC 6962 Merkle root over the verdict leaves, in committed order.
 *
 *  Domain separation matters: a leaf is hashed with a 0x00 prefix and an
 *  interior node with 0x01. Without it, a tree can be forged by presenting an
 *  interior node as a leaf -- the second-preimage attack RFC 6962 exists to
 *  prevent. */
export function merkleRoot(leaves: string[]): string {
  if (leaves.length === 0) return sha256("");
  let level: Uint8Array[] = leaves.map((l) =>
    createHash("sha256")
      .update(Buffer.concat([Buffer.from([0x00]), Buffer.from(l, "utf8")]))
      .digest(),
  );
  while (level.length > 1) {
    const next: Uint8Array[] = [];
    for (let n = 0; n < level.length; n += 2) {
      if (n + 1 === level.length) {
        next.push(level[n]); // odd node promoted, as RFC 6962 specifies
      } else {
        next.push(
          createHash("sha256")
            .update(
              Buffer.concat([
                Buffer.from([0x01]),
                Buffer.from(level[n]),
                Buffer.from(level[n + 1]),
              ]),
            )
            .digest(),
        );
      }
    }
    level = next;
  }
  return Buffer.from(level[0]).toString("hex");
}

export interface CompletionInput {
  runId: string;
  rows: EvaluatedRequirement[];
  startedAt: string;
  completedAt: string;
  calibrationVersion: string;
  modelIds?: Record<string, string>;
  guardConfig?: Record<string, string>;
  /** The run stopped on an error; `rows` holds what was assessed before it. */
  failed?: boolean;
}

export interface RunAccounting {
  /** How much of the document was read. Completeness is about the extracted items, never about the unread part. */
  extraction?: import("./nodes/extract").ExtractionCoverage;
  expected?: CommitOutcome;
  completion?: { committed: boolean; unavailable?: string };
  reconciliation?: ReconciliationReport;
  /** What the reconciliation result may and may not be read as. Attached here
   *  so the UI cannot show `complete: true` without it. */
  scope: string[];
  /**
   * Clause-content integrity across the run (lib/corpus-integrity.ts), aggregated from the per-row traces.
   * Travels with the accounting for the same reason the reconciliation does: a reader must not get the
   * verdict counts without being told whether the evidence they rest on was attested at all.
   */
  integrity?: RunIntegrity;
}

export interface RunIntegrity {
  /** The claim this run may make. `none` whenever anything is unattested — the weakest link decides. */
  claim: "all_clauses_attested" | "partial" | "none";
  rowsWithEvidence: number;
  verified: number;
  altered: number;
  unknown: number;
  noBaseline: number;
  scope: string[];
}

/**
 * Aggregate the per-row integrity statuses into the run-level claim.
 *
 * Rows with no integrity field at all are rows written before this check existed, or rows that cited no
 * clause; they are counted out of `rowsWithEvidence` rather than silently treated as attested.
 */
export function summarizeRunIntegrity(
  rows: { trace?: { integrity?: { status: string } } }[],
): RunIntegrity {
  const statuses = rows.map((r) => r.trace?.integrity?.status).filter((s): s is string => !!s);
  const count = (want: string) => statuses.filter((s) => s === want).length;
  const verified = count("verified"), altered = count("altered");
  const unknown = count("unknown"), noBaseline = count("no_baseline");
  const claim: RunIntegrity["claim"] =
    statuses.length === 0 || altered || unknown || noBaseline
      ? (verified ? "partial" : "none")
      : "all_clauses_attested";
  return {
    claim, rowsWithEvidence: statuses.length, verified, altered, unknown, noBaseline,
    scope: [
      "integrity answers whether the clause text used as evidence still matches the digest recorded at ingestion",
      "it is NOT evidence that the ingested text was ever correct: a baseline taken from an altered corpus certifies the alteration",
      "it is NOT evidence that any verdict is factually correct",
      ...(noBaseline ? ["NO BASELINE IS CONFIGURED for at least one clause: its content is unattested, which is the absence of a claim and not a passing check"] : []),
      ...(altered ? ["AT LEAST ONE CLAUSE WAS ALTERED after ingestion; every verdict citing it was withheld"] : []),
    ],
  };
}

/**
 * Commit the completion manifest and reconcile against the expected one.
 *
 * Reconciliation is skipped, not faked, when there was no commitment: a report
 * generated against nothing would say `complete` for a run that could not be
 * checked.
 */
export async function completeAndReconcile(
  i: CompletionInput,
  expected: CommitOutcome,
  client: ManifestClient = defaultClient,
): Promise<RunAccounting> {
  const scope = [
    "reconciliation answers whether every committed item was accounted for, and separately whether the run says it succeeded",
    "that the commitment came before the assessment rests on dates declared by the application and the signing service, not on an independent proof of time",
    "it is NOT evidence that any verdict is factually correct",
    "it is NOT evidence that the extractor found every requirement in the document: an extractor that missed one commits to a short list and reconciles perfectly against it",
  ];

  if (!expected.committed) {
    return {
      expected,
      scope: [
        ...scope,
        "NO RECONCILIATION WAS PERFORMED: this run has no expected manifest, so completeness is unknown rather than confirmed",
      ],
    };
  }

  // Leaves in the committed order, so the root is comparable with the one the
  // sidecar recomputes. Sorting them here would produce a different root for
  // the same set and report a mismatch that is ours.
  // A document can state the same requirement twice: one item, several rows.
  // Each distinct verdict goes into the leaf, so none is left out of the root.
  const byId = new Map<string, EvaluatedRequirement[]>();
  for (const r of i.rows) {
    const id = requirementId(r.requirement);
    byId.set(id, [...(byId.get(id) ?? []), r]);
  }
  const answered = expected.itemIds.filter((id) => byId.has(id));
  const leaves = answered.map(
    (id) => `${id}:${[...new Set(byId.get(id)!.map((r) => r.verdict))].sort().join("+")}`,
  );

  const verdictTextHashes: Record<string, string> = {};
  for (const r of i.rows) {
    verdictTextHashes[requirementId(r.requirement)] = sha256(r.requirement);
  }

  // Counted by item, like the verdict ids. Counting rows gave more abstentions
  // than verdicts as soon as a requirement appeared twice.
  const abstainedIds = answered.filter((id) =>
    byId.get(id)!.some((r) => r.verdict === "insufficient_evidence" || r.review.required),
  );

  const root = merkleRoot(leaves);
  let completion: { committed: boolean; unavailable?: string };
  try {
    await client.commitCompletionManifest({
      runId: i.runId,
      verdictIds: answered,
      committedCount: expected.itemIds.length,
      abstentionCount: abstainedIds.length,
      merkleRoot: root,
      calibrationVersion: i.calibrationVersion,
      modelIds: i.modelIds,
      guardConfig: i.guardConfig,
      startedAt: expected.assessmentStartedAt ?? i.startedAt,
      completedAt: i.completedAt,
      status: i.failed ? "failed" : answered.length === expected.itemIds.length ? "complete" : "partial",
    });
    completion = { committed: true };
  } catch (e) {
    return {
      expected,
      completion: {
        committed: false,
        unavailable:
          `the completion manifest could not be committed (${(e as Error).message}). ` +
          `The expected manifest stands, so this run is RECONCILABLE LATER, ` +
          `but it is not reconciled now.`,
      },
      scope,
    };
  }

  try {
    const reconciliation = await client.reconcileRun({
      runId: i.runId,
      verdictTextHashes,
      recomputedMerkleRoot: root,
      abstainedIds,
    });
    return { expected, completion, reconciliation, scope };
  } catch (e) {
    return {
      expected,
      completion,
      scope: [
        ...scope,
        `reconciliation could not be run (${(e as Error).message}); both ` +
          `manifests are committed, so it can be run again without repeating ` +
          `the assessment`,
      ],
    };
  }
}
