import { segments, type EvidenceBody, type EvidenceState } from "@/lib/evidence-text";
import type { ClauseRef } from "@/lib/clients/neo4j";
import type { RetrievalRecord } from "@/lib/retrieval-trace";

const STATE: Record<EvidenceState, { pill: string; label: string; text: string }> = {
  unchanged: { pill: "pill-ok", label: "text unchanged", text: "The clause is identical to the text this verdict was made on." },
  window_unchanged: { pill: "pill-mut", label: "read part unchanged", text: "The part the assessor read is identical. This row predates clause digests, so the rest of the clause cannot be compared." },
  changed: { pill: "pill-err", label: "text changed", text: "The clause in the graph is not the text this verdict was made on. Nothing is highlighted; the text that was judged is shown below." },
  missing: { pill: "pill-err", label: "clause missing", text: "This clause is no longer in the graph. The text that was judged is shown below." },
};

/** Evidence navigator body. Pure render (no hooks, no fetch), so it can be tested as static HTML. */
export default function EvidenceView({ body, onOpen }: { body: EvidenceBody; onOpen: (clause: string) => void }) {
  const { cited, view } = body;
  const state = cited && STATE[cited.state];
  return (
    <div className="space-y-4">
      {cited && state ? (
        <div className="flex items-start gap-2 flex-wrap text-xs text-mut">
          <span className={state.pill}>{state.label}</span>
          <span className="flex-1 min-w-[14rem]"><span className="text-ink font-semibold">{cited.display}</span> — {state.text}</span>
        </div>
      ) : (
        <div className="text-xs text-mut">No governing clause was found for this requirement, so there is no evidence to show. The search below is what was tried.</div>
      )}

      {cited && (cited.state === "changed" || cited.state === "missing") && (
        <div>
          <h3 className="label-mono-sm mb-1">Text that was judged</h3>
          <div className="rounded border-l-2 border-accent bg-accent-soft p-2 text-[13px] leading-relaxed whitespace-pre-wrap">{cited.text}</div>
        </div>
      )}

      {view && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2 min-w-0">
            <nav aria-label="Parent clauses" className="flex flex-wrap items-center gap-1 text-xs mb-1">
              {view.ancestors.map((a) => <span key={a.clause}><ClauseButton c={a} onOpen={onOpen} short /> <span className="text-mut">/</span></span>)}
            </nav>
            <h3 className="font-serif text-base">§{view.clause} {view.title}</h3>
            <div className="meta-mono mb-2">
              {view.isCited ? "cited by this verdict" : "not cited by this verdict: shown for context only"}
              {view.normative && view.normative !== "none" ? ` · strongest force: ${view.normative.replace("_", " ")}` : ""}
            </div>
            {view.window && (view.window[0] > 0 || view.window[1] < view.text.length) && (
              <p className="text-[11px] text-mut mb-1">The dimmed part was not shown to the assessor.</p>
            )}
            <div tabIndex={0} role="region" aria-label={`Text of clause ${view.clause}`}
                 className="max-h-[28rem] overflow-y-auto rounded border border-line p-3 text-[13px] leading-relaxed whitespace-pre-wrap break-words">
              {segments(view.text, view.window, view.excerpt).map((s, i) =>
                s.kind === "excerpt" ? <mark key={i} className="rounded px-0.5 bg-accent text-[#0f160e]">{s.text}</mark>
                  : <span key={i} className={view.window && s.kind === "outside" ? "opacity-50" : undefined}>{s.text}</span>)}
            </div>
            {view.isCited && view.window && !view.excerpt && (
              <p className="text-[11px] text-mut mt-1">No sentence is highlighted: no quotation passed the verbatim check for this row.</p>
            )}
          </div>
          <div className="space-y-3 min-w-0">
            <Links title="Refers to" empty="no reference to another clause" list={view.xrefsOut} omitted={view.omitted?.xrefsOut} onOpen={onOpen} />
            <Links title="Referred to by" empty="no clause refers to it" list={view.xrefsIn} omitted={view.omitted?.xrefsIn} onOpen={onOpen} />
            <Links title="Sub-clauses" empty="none" list={view.children} omitted={view.omitted?.children} onOpen={onOpen} />
          </div>
        </div>
      )}

      <Search r={body.retrieval} path={body.path} onOpen={onOpen} />
    </div>
  );
}

function ClauseButton({ c, onOpen, short = false }: { c: ClauseRef; onOpen: (clause: string) => void; short?: boolean }) {
  return (
    <button type="button" onClick={() => onOpen(c.clause)} title={`${c.clause} ${c.title}`}
            className="text-left text-accent-dark hover:underline focus-visible:underline">
      <span className="font-mono text-[11px]">§{c.clause}</span>{short ? "" : ` ${c.title}`}
    </button>
  );
}

function Links({ title, empty, list, omitted = 0, onOpen }: { title: string; empty: string; list: ClauseRef[]; omitted?: number; onOpen: (clause: string) => void }) {
  return (
    <div>
      <h4 className="label-mono-sm mb-1">{title} ({list.length + omitted})</h4>
      {list.length === 0 ? <div className="text-xs text-mut">{empty}</div> : (
        <ul className="max-h-40 overflow-y-auto space-y-1 text-xs">{list.map((c) => <li key={c.clause}><ClauseButton c={c} onOpen={onOpen} /></li>)}</ul>
      )}
      {omitted > 0 && <div className="text-xs text-mut mt-1">{omitted} more not listed: only the first {list.length}, in section order, are shown.</div>}
    </div>
  );
}

const STOPPED: Record<RetrievalRecord["stopped"], string> = {
  selected: "A governing clause was selected.",
  no_candidates: "The vector index returned no candidate.",
  exhausted: "The search budget ran out before a clause was selected.",
  standard_not_ingested: "This organisation has not ingested the standard, so nothing was searched.",
};

function Search({ r, path, onOpen }: { r: RetrievalRecord | null; path: string[]; onOpen: (clause: string) => void }) {
  const open = (id: string) => <ClauseButton c={{ clause: id, title: "", normative: null }} onOpen={onOpen} short />;
  return (
    <div>
      <h3 className="label-mono-sm mb-1">How the clause was found</h3>
      {!r ? (
        <div className="text-xs text-mut">{path.length ? `Clauses opened: ${path.join(" → ")}. ` : ""}This row predates the detailed search record.</div>
      ) : r.origin === "caller_hint" ? (
        <div className="text-xs text-mut">The caller named clause {r.selected}; nothing was searched.</div>
      ) : (
        <>
          <ol className="space-y-1 text-xs text-mut list-decimal pl-5">
            {steps(r).map((s, i) => s.kind === "seed" ? (
              <li key={i}>Vector index proposed {s.ids.length ? s.ids.map((id, k) => <span key={k}>{k ? ", " : ""}{open(id)}</span>) : "nothing"}.</li>
            ) : (
              <li key={i}>
                {s.hop.outcome === "opened" && <>Opened {open(s.hop.to!)}</>}
                {s.hop.outcome === "selected" && <>Selected {open(s.hop.to!)}</>}
                {s.hop.outcome === "unknown_clause" && <>Asked for “{s.hop.to}”, which is not a clause of this standard</>}
                {s.hop.outcome === "stuck" && <>Gave up on this round</>}
                {s.hop.outcome === "invalid_reply" && <>Gave an unusable answer</>}
                {s.hop.offered === false && s.hop.outcome !== "unknown_clause" && <span className="text-amber"> (not among the clauses it was offered)</span>}.
              </li>
            ))}
          </ol>
          <div className="text-xs text-mut mt-1">{STOPPED[r.stopped]}</div>
        </>
      )}
    </div>
  );
}

type Step = { kind: "seed"; ids: string[] } | { kind: "hop"; hop: RetrievalRecord["hops"][number] };
/** Seeds and hops in the order they happened: list n of candidates came just before round n + 1. */
function steps(r: RetrievalRecord): Step[] {
  const out: Step[] = [];
  for (let round = 0; round <= r.seeds.length; round++) {
    if (round > 0) out.push({ kind: "seed", ids: r.seeds[round - 1] });
    for (const hop of r.hops) if (hop.round === round) out.push({ kind: "hop", hop });
  }
  return out;
}
