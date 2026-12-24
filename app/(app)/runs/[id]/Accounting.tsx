// The completeness claim, shown beside the verdicts.
//
// A reader who sees "12 conformant, 3 gaps" and nothing else will assume the
// run covered the document. Reconciliation is the only thing that speaks to
// that, and it speaks narrowly: it says every item committed BEFORE assessment
// was accounted for afterwards. It does not say a verdict is right, and it
// does not say the extractor found every requirement -- an extractor that
// missed one commits to a short list and reconciles perfectly against it.
//
// So this component never shows a green state without that limit next to it,
// and it shows the ABSENCE of a manifest as its own state rather than as
// silence. A run with no commitment is not a run that passed; it is a run
// whose completeness is unknown.

export interface ReconciliationCheckView {
  name: string;
  passed: boolean;
  outcome?: "passed" | "failed" | "not_checked";
  detail: string;
  ids: string[];
}

export interface AccountingView {
  expected?: { committed: boolean; manifestSha256?: string; unavailable?: string };
  completion?: { committed: boolean; unavailable?: string };
  reconciliation?: {
    complete: boolean;
    /** Absent from reports made before the two were told apart. */
    evidence_complete?: boolean;
    execution?: { status: string; succeeded: boolean };
    checks: ReconciliationCheckView[];
    note: string;
  };
  extraction?: { charsRead: number; charsTotal: number; truncated: boolean };
  scope: string[];
  integrity?: IntegrityView;
}

export interface IntegrityView {
  claim: "all_clauses_attested" | "partial" | "none";
  rowsWithEvidence: number;
  verified: number;
  altered: number;
  unknown: number;
  noBaseline: number;
  scope: string[];
}

function State({ tone, children }: { tone: "ok" | "warn" | "unknown"; children: React.ReactNode }) {
  const styles = {
    ok: "border-line bg-green-soft text-green",
    warn: "border-line bg-amber-soft text-amber",
    unknown: "border-line bg-tint text-ink",
  }[tone];
  return (
    <div className={`rounded-md border px-3 py-2 text-sm ${styles}`}>{children}</div>
  );
}

export default function Accounting({ accounting }: { accounting?: AccountingView }) {
  // No accounting at all: an older run, or one that predates the wiring. Say
  // so rather than rendering nothing, which reads as "fine".
  if (!accounting) {
    return (
      <section className="card card-b max-w-6xl mx-auto space-y-2">
        <h2 className="text-sm font-medium text-ink">Completeness</h2>
        <State tone="unknown">
          This run carries no manifest accounting. Its verdicts stand on their
          own; whether every extracted requirement was assessed is unknown, not
          confirmed.
        </State>
      </section>
    );
  }

  const { expected, completion, reconciliation, scope, integrity, extraction } = accounting;

  return (
    <section className="card card-b max-w-6xl mx-auto space-y-3">
      <h2 className="text-sm font-medium text-ink">Completeness</h2>

      {expected && !expected.committed && (
        <State tone="warn">
          <strong className="font-medium">No commitment was made.</strong>{" "}
          {expected.unavailable}
        </State>
      )}

      {completion && !completion.committed && (
        <State tone="warn">
          <strong className="font-medium">
            The completion manifest is missing.
          </strong>{" "}
          {completion.unavailable}
        </State>
      )}

      {reconciliation && (
        <>
          <State tone={(reconciliation.evidence_complete ?? reconciliation.complete) ? "ok" : "warn"}>
            <strong className="font-medium">Evidence:</strong>{" "}
            {(reconciliation.evidence_complete ?? reconciliation.complete)
              ? "every committed requirement is accounted for."
              : reconciliation.checks.some((c) => !c.passed && c.outcome !== "not_checked")
                ? "discrepancies were found between what was committed and what was assessed."
                : "some checks could not be made, so completeness is not established."}
          </State>
          {/* A run can fail and leave complete evidence of it. The two never share one mark. */}
          <State tone={!reconciliation.execution ? "unknown" : reconciliation.execution.succeeded ? "ok" : "warn"}>
            <strong className="font-medium">Execution:</strong>{" "}
            {!reconciliation.execution
              ? "not recorded in this older report, which did not check it either."
              : reconciliation.execution.succeeded
                ? "the run declares that it completed."
                : `the run declares that it did not complete (${reconciliation.execution.status}).`}
          </State>
          <ul className="space-y-1">
            {reconciliation.checks.map((c) => (
              <li
                key={c.name}
                className="flex items-start gap-2 text-sm text-ink"
              >
                <span
                  aria-hidden
                  className={c.passed ? "text-green" : "text-amber"}
                >
                  {c.passed ? "✓" : c.outcome === "not_checked" ? "–" : "!"}
                </span>
                <span>
                  <span className="text-ink">{c.name}</span>
                  {c.outcome === "not_checked" && <span className="text-mut"> (not checked)</span>}
                  {c.detail && <span className="text-mut"> — {c.detail}</span>}
                  {c.ids.length > 0 && (
                    <span className="block font-mono text-xs text-mut">
                      {c.ids.slice(0, 8).join(", ")}
                      {c.ids.length > 8 && ` and ${c.ids.length - 8} more`}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {!reconciliation && expected?.committed && (
        <State tone="unknown">
          Both manifests exist but reconciliation has not run. It can be run
          again without repeating the assessment.
        </State>
      )}

      {/* Shown even when everything else is green: the manifests only know the requirements that were extracted. */}
      {extraction?.truncated && (
        <State tone="warn">
          <strong className="font-medium">Only {Math.floor((100 * extraction.charsRead) / extraction.charsTotal)} % of the document was read</strong>{" "}
          ({extraction.charsRead.toLocaleString("en")} of {extraction.charsTotal.toLocaleString("en")} characters). Requirements in the rest were
          neither extracted nor assessed.
        </State>
      )}

      {/* Clause-content integrity. Completeness asks whether every committed item was assessed;
          this asks whether the text those assessments rest on is still the text that was ingested.
          A deleted negation leaves every citation verbatim and every count intact, so the verdict
          counts above say nothing about it. `none` and `partial` are shown as their own states:
          an unconfigured baseline is the absence of a claim, never a passing check. */}
      {integrity && (
        <>
          <h2 className="pt-2 text-sm font-medium text-ink">Evidence integrity</h2>
          <State
            tone={
              integrity.altered > 0
                ? "warn"
                : integrity.claim === "all_clauses_attested"
                  ? "ok"
                  : "unknown"
            }
          >
            {integrity.altered > 0 ? (
              <>
                <strong className="font-medium">
                  {integrity.altered} clause{integrity.altered === 1 ? "" : "s"} changed after ingestion.
                </strong>{" "}
                Every verdict citing one was withheld. Re-ingest from a trusted copy, or record a new
                baseline deliberately once the change is confirmed legitimate.
              </>
            ) : integrity.claim === "all_clauses_attested" ? (
              <>
                Every clause used as evidence still matches the digest recorded at ingestion
                ({integrity.verified} of {integrity.rowsWithEvidence}).
              </>
            ) : integrity.noBaseline > 0 ? (
              <>
                <strong className="font-medium">No baseline is configured</strong> for{" "}
                {integrity.noBaseline} of {integrity.rowsWithEvidence} clauses, so their content is
                unattested. This is the absence of a check, not a passing one. Set
                CORPUS_BASELINE_FILE to enforce it.
              </>
            ) : (
              <>
                {integrity.unknown} of {integrity.rowsWithEvidence} clauses are not covered by the
                baseline, so their content is unattested.
              </>
            )}
          </State>
          <div className="rounded-md border border-line bg-tint px-3 py-2">
            <p className="text-xs font-medium text-mut">
              What integrity does and does not establish
            </p>
            <ul className="mt-1 space-y-0.5 text-xs text-mut">
              {integrity.scope.map((s) => (
                <li key={s}>— {s}</li>
              ))}
            </ul>
          </div>
        </>
      )}

      {/* The limits are not a footnote. A green reconciliation without them
          invites exactly the reading it does not support. */}
      <div className="rounded-md border border-line bg-tint px-3 py-2">
        <p className="text-xs font-medium text-mut">
          What this does and does not establish
        </p>
        <ul className="mt-1 space-y-0.5 text-xs text-mut">
          {scope.map((s) => (
            <li key={s}>— {s}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
