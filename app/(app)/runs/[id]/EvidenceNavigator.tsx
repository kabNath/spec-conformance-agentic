"use client";
import { useEffect, useState } from "react";
import EvidenceView from "@/components/EvidenceView";
import SessionNotice from "@/components/SessionNotice";
import type { EvidenceBody } from "@/lib/evidence-text";
import { currentPath, sessionProblem, type SessionProblem } from "@/lib/session-problem";

/** Browse the clause a verdict cites and its neighbours. Mount it with key={rowId}: the history belongs to one row. */
export default function EvidenceNavigator({ runId, rowId }: { runId: string; rowId: string }) {
  const [trail, setTrail] = useState<string[]>([]);     // clauses opened after the cited one
  const [body, setBody] = useState<EvidenceBody | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<SessionProblem | null>(null);   // 401/403: sign in again or choose an organisation
  const [attempt, setAttempt] = useState(0);
  const clause = trail.at(-1);

  useEffect(() => {
    const ctl = new AbortController();
    setError(null); setProblem(null);
    (async () => {
      try {
        const q = clause ? `?clause=${encodeURIComponent(clause)}` : "";
        const res = await fetch(`/api/runs/${encodeURIComponent(runId)}/evidence/${encodeURIComponent(rowId)}${q}`, { signal: ctl.signal });
        const data = await res.json().catch(() => null);
        if (ctl.signal.aborted) return;
        const p = sessionProblem(res.status, currentPath(), data);
        if (p) setProblem(p);
        else if (!res.ok || !data) setError(data?.error ?? `The evidence could not be loaded (${res.status})`);
        else setBody(data as EvidenceBody);
      } catch { if (!ctl.signal.aborted) setError("The evidence could not be loaded"); }
    })();
    return () => ctl.abort();
  }, [runId, rowId, clause, attempt]);

  return (
    <section className="card" aria-label="Evidence navigator">
      <div className="card-h">
        <h2 className="card-t">Evidence navigator</h2>
        {trail.length > 0 && <button type="button" className="btn-tone" onClick={() => setTrail((t) => t.slice(0, -1))}>← Back</button>}
        {trail.length > 1 && <button type="button" className="btn-tone" onClick={() => setTrail([])}>Start</button>}
      </div>
      <div className="card-b">
        {problem && <SessionNotice problem={problem} className="mb-3" />}
        {!problem && error && (
          <div role="alert" className="text-sm text-redink mb-3">
            {error}. <button type="button" className="underline" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
          </div>
        )}
        {body ? <EvidenceView body={body} onOpen={(c) => setTrail((t) => (t.at(-1) === c ? t : [...t, c]))} />
          : !error && !problem && <div className="text-xs text-mut" role="status">Loading the clause…</div>}
      </div>
    </section>
  );
}
