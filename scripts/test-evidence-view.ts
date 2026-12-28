// Component test (no browser): the evidence navigator rendered to static HTML, checked as a reader would see it.
// Run: npx tsx --tsconfig tsconfig.test.json scripts/test-evidence-view.ts
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import EvidenceView from "../components/EvidenceView";
import type { EvidenceBody } from "../lib/evidence-text";
import { hintedRetrieval, type RetrievalRecord } from "../lib/retrieval-trace";

let failed = 0;
const check = (name: string, ok: boolean, extra = "") => { console.log(`${ok ? "✅" : "❌"} ${name}${ok ? "" : "  " + extra}`); if (!ok) failed++; };
const html = (body: EvidenceBody) => renderToStaticMarkup(createElement(EvidenceView, { body, onOpen: () => {} }));
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/g, "'").replace(/\s+/g, " ").trim();

const T = "Intro. The terminal shall answer. <script>x</script> Tail.";
const retrieval: RetrievalRecord = { version: "retrieval-v1", origin: "vector_candidates", seeds: [["5.3.3", "5.4"]], selected: "5.3.3", stopped: "selected",
  hops: [{ round: 0, from: null, to: "38.331", offered: false, outcome: "unknown_clause" }, { round: 1, from: "5.3.3", to: "5.9", offered: false, outcome: "opened" }, { round: 1, from: "5.9", to: "5.3.3", offered: true, outcome: "selected" }] };
const body = (over: Partial<EvidenceBody> = {}): EvidenceBody => ({
  cited: { clause: "5.3.3", display: "3GPP LCP 100 v1 §5.3.3", text: "judged text", excerpt: "The terminal shall answer.", state: "unchanged" },
  view: { clause: "5.3.3", title: "Session set-up", text: T, normative: "shall_not", isCited: true, window: [0, 33], excerpt: [7, 33],
    ancestors: [{ clause: "5.3", title: "Session", normative: null }], children: [], xrefsOut: [{ clause: "5.3.5", title: "Update", normative: "shall" }], xrefsIn: [] },
  retrieval, path: [], ...over });

const h = html(body()), t = text(h);
check("the quoted sentence, and only it, is marked", (h.match(/<mark/g) ?? []).length === 1 && /<mark[^>]*>The terminal shall answer\.<\/mark>/.test(h), h);
check("clause text is escaped", !h.includes("<script>x") && h.includes("&lt;script&gt;"));
check("says that part of the clause was not shown to the assessor", t.includes("not shown to the assessor"));
check("an unchanged clause says so", t.includes("identical to the text this verdict was made on"));
check("references and parents are buttons", (h.match(/<button/g) ?? []).length >= 3 && t.includes("§5.3.5 Update"));
const order = ["Asked for", "Vector index proposed", "Opened", "Selected"].map((s) => t.indexOf(s));
check("the search is told in the order it happened", order.every((x, i) => x >= 0 && (i === 0 || x > order[i - 1])), t);
check("a clause that was not offered to the model is flagged", (t.match(/not among the clauses it was offered/g) ?? []).length === 1, t);

const v = body().view!;
const changed = text(html(body({ cited: { ...body().cited!, state: "changed" }, view: { ...v, window: null, excerpt: null } })));
check("a changed clause: warned, and the judged text is shown", changed.includes("text changed") && changed.includes("judged text") && !changed.includes("identical"), changed);
check("a missing clause: the judged text is still shown", text(html(body({ cited: { ...body().cited!, state: "missing" }, view: null }))).includes("judged text"));
check("a neighbour is labelled as not cited", text(html(body({ view: { ...v, clause: "5.3.5", isCited: false, window: null, excerpt: null } }))).includes("not cited by this verdict"));
check("no citation: says that there is no evidence", text(html(body({ cited: null, view: null }))).includes("no evidence to show"));
check("an older row: falls back to the stored path", text(html(body({ retrieval: null, path: ["5.3", "5.3.3"] }))).includes("Clauses opened: 5.3 → 5.3.3"));
const many = text(html(body({ view: { ...v, xrefsIn: [{ clause: "4.1", title: "Defs", normative: null }], omitted: { children: 0, xrefsOut: 0, xrefsIn: 250 } } })));
check("a cut list gives the full count and says how many are not listed", many.includes("Referred to by (251)") && many.includes("250 more not listed"), many);
check("an uncut list says nothing about omissions", !t.includes("more not listed"));
check("a caller hint is not presented as a search", text(html(body({ retrieval: hintedRetrieval("5.3.3") }))).includes("nothing was searched"));

if (failed) { console.error(`\n${failed} check(s) failed`); process.exit(1); }
console.log("\nall evidence-view tests passed");
