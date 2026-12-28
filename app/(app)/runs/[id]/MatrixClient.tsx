"use client";
import { useState } from "react";
import ConfidencePanel from "@/components/ConfidencePanel";
import EvidenceNavigator from "./EvidenceNavigator";
import ExportButton from "./ExportButton";
import {
  displayVerdict, partialNotice, type ConformanceRun, type EvaluatedRequirement, type DisplayVerdict,
} from "@/lib/conformance-contract";

const VERDICT_PILL: Record<DisplayVerdict, string> = {
  conformant: "pill-ok",
  gap: "pill-err",
  insufficient_evidence: "pill-mut",
  needs_review: "pill-warn",
};
const VERDICT_LABEL: Record<DisplayVerdict, string> = {
  conformant: "conformant", gap: "gap",
  insufficient_evidence: "insufficient", needs_review: "needs review",
};

export default function MatrixClient({ run }: { run: ConformanceRun }) {
  const [sel, setSel] = useState<EvaluatedRequirement | null>(run.requirements[0] ?? null);
  const s = run.summary;

  return (
    <div className="max-w-6xl mx-auto p-6 space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="font-serif text-xl">{run.name}</h1>
          <span className="meta-mono">{run.targetRelease} · {run.status}</span>
        </div>
        <ExportButton runId={run.id} runName={run.name} />
      </div>

      {/* A run that is not complete says so before any count is read: its rows are partial results. */}
      {(() => { const notice = partialNotice(run.status, run.requirements.length, run.interruption);
        return notice && <div role="status" className="rounded-md border border-line bg-amber-soft text-amber px-3 py-2 text-sm">{notice}</div>; })()}

      {/* Summary cards — compact, content-sized, centered */}
      <div className="flex flex-wrap justify-center gap-2">
        <Card label="Requirements" value={s.total} />
        <Card label="Conformant" value={s.conformant} variant="ok" />
        <Card label="Gaps" value={s.gaps} variant="err" />
        <Card label="Needs review" value={s.needsReview} variant="warn" />
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        {/* Matrix table */}
        <div className="lg:col-span-3 card">
          <div className="card-b overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-mut text-left">
                  <th className="font-normal py-2 pr-2">Requirement</th>
                  <th className="font-normal py-2 pr-2">Clause</th>
                  <th className="font-normal py-2 pr-2">Norm</th>
                  <th className="font-normal py-2">Verdict</th>
                </tr>
              </thead>
              <tbody>
                {run.requirements.map((r) => {
                  const dv = displayVerdict(r);
                  return (
                    <tr key={r.id} onClick={() => setSel(r)}
                        className={`border-t border-line cursor-pointer hover:bg-tint ${sel?.id === r.id ? "bg-tint" : ""}`}>
                      <td className="py-2 pr-2">{r.requirement}</td>
                      <td className="py-2 pr-2 font-mono text-[11px]">{r.citations[0]?.clause ?? "—"}</td>
                      <td className="py-2 pr-2">{r.normative}</td>
                      <td className="py-2"><span className={VERDICT_PILL[dv]}>{VERDICT_LABEL[dv]}</span></td>
                    </tr>
                  );
                })}
                {run.requirements.length === 0 && (
                  <tr><td colSpan={4} className="py-6 text-center text-mut">No requirements evaluated.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Drill-down detail */}
        <div className="lg:col-span-2">{sel && <Detail r={sel} />}</div>
      </div>

      {sel && <EvidenceNavigator key={sel.id} runId={run.id} rowId={sel.id} />}
    </div>
  );
}

function Card({ label, value, variant = "neutral" }: { label: string; value: number; variant?: "neutral" | "ok" | "err" | "warn" }) {
  return (
    <div className={`sum sum-${variant}`}>
      <div className="meta-mono">{label}</div>
      <div className="sum-num">{value}</div>
    </div>
  );
}

function Detail({ r }: { r: EvaluatedRequirement }) {
  const c = r.citations[0];
  return (
    <div className="card">
      <div className="card-h"><span className="card-t">Requirement detail</span></div>
      <div className="card-b space-y-3">
        <div className="text-sm font-semibold">{r.requirement}</div>
        <div className="meta-mono">from {r.source.documentName}{r.source.section ? ` · §${r.source.section}` : ""}</div>

        {c ? (
          <div className="rounded border-l-2 border-accent bg-accent-soft p-2">
            <div className="font-mono text-[11px] text-accent-dark mb-1">{c.display}</div>
            <div tabIndex={0} role="region" aria-label="Cited text" className="text-[13px] leading-relaxed whitespace-pre-wrap max-h-60 overflow-y-auto">{c.text}</div>
          </div>
        ) : <div className="meta-mono">no governing clause found</div>}

        <div className="text-xs text-mut">
          verdict <span className="text-ink font-semibold">{r.verdict}</span> · verifier{" "}
          {r.verifier.agrees ? "agrees" : "disagrees"} — {r.verifier.note}
        </div>

        <ConfidencePanel r={r} />

        {r.retrievalPath && r.retrievalPath.length > 0 && (
          <div className="meta-mono">audit path: {r.retrievalPath.join(" → ")}</div>
        )}
      </div>
    </div>
  );
}
