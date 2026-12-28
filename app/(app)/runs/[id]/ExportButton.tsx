"use client";
import { useState } from "react";
import SessionNotice from "@/components/SessionNotice";
import { fetchExport } from "@/lib/export-download";
import { currentPath, type SessionProblem } from "@/lib/session-problem";

/** "Export .xlsx": downloads the conformance workbook, or says why it could not (expired session, no organisation, error). */
export default function ExportButton({ runId, runName }: { runId: string; runName: string }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<SessionProblem | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onExport() {
    if (busy) return;
    setBusy(true); setProblem(null); setError(null);
    try {
      const out = await fetchExport(runId, runName, currentPath());
      if (out.kind === "session") setProblem(out.problem);
      else if (out.kind === "error") setError(out.message);
      else {
        const url = URL.createObjectURL(out.blob);
        const a = document.createElement("a");
        a.href = url; a.download = out.filename; a.style.display = "none";
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch {
      setError("The export could not be downloaded.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button type="button" className="btn-ghost" onClick={onExport} disabled={busy} aria-busy={busy}>
        {busy ? "Exporting…" : "Export .xlsx"}
      </button>
      {problem && <SessionNotice problem={problem} />}
      {error && <div role="alert" className="text-sm text-redink">{error}</div>}
    </div>
  );
}
