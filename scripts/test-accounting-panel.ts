// Component test (no browser): what a reader sees of a reconciliation report. The point is that complete evidence, a
// successful run and a check that was not made never look alike. Run: npx tsx --tsconfig tsconfig.test.json scripts/test-accounting-panel.ts
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Accounting, { type AccountingView } from "../app/(app)/runs/[id]/Accounting";

let failed = 0;
const check = (name: string, ok: boolean, extra = "") => { console.log(`${ok ? "✅" : "❌"} ${name}${ok ? "" : "  " + extra}`); if (!ok) failed++; };

type Rec = NonNullable<AccountingView["reconciliation"]>;
const ok = { name: "signatures", passed: true, outcome: "passed" as const, detail: "", ids: [] };
const html = (r: Partial<Rec>) => renderToStaticMarkup(createElement(Accounting, { accounting: {
  expected: { committed: true }, completion: { committed: true }, scope: ["limit"],
  reconciliation: { complete: true, evidence_complete: true, execution: { status: "complete", succeeded: true }, checks: [ok], note: "", ...r } } }));
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();
const greens = (h: string) => (h.match(/bg-green-soft/g) ?? []).length;

const clean = html({});
check("a clean run: evidence and execution are both stated", /Evidence: every committed requirement/.test(text(clean)) && /Execution: the run declares that it completed/.test(text(clean)), text(clean));
check("a clean run: both are green", greens(clean) === 2);

const broken = html({ complete: false, execution: { status: "failed", succeeded: false } });
check("a failed run with complete evidence is shown as failed", text(broken).includes("did not complete (failed)"), text(broken));
check("a failed run is not all green", greens(broken) === 1);

const unchecked = html({ complete: false, evidence_complete: false, checks: [ok, { ...ok, name: "signer_trust", passed: false, outcome: "not_checked" }] });
check("a check that was not made is not called a discrepancy", text(unchecked).includes("completeness is not established") && !text(unchecked).includes("discrepancies"), text(unchecked));
check("a check that was not made is labelled", text(unchecked).includes("signer_trust (not checked)"), text(unchecked));

const bad = html({ complete: false, evidence_complete: false, checks: [{ ...ok, name: "chronology", passed: false, outcome: "failed" }] });
check("a failed check is a discrepancy", text(bad).includes("discrepancies were found"));

const half = renderToStaticMarkup(createElement(Accounting, { accounting: { expected: { committed: true }, scope: [], extraction: { charsRead: 12000, charsTotal: 48000, truncated: true },
  reconciliation: { complete: true, evidence_complete: true, execution: { status: "complete", succeeded: true }, checks: [ok], note: "" } } }));
check("a document read in part is said to be, even when the run is complete", text(half).includes("Only 25 % of the document was read"), text(half));

const old = html({ evidence_complete: undefined, execution: undefined });
check("an older report does not get a green execution", greens(old) === 1 && text(old).includes("older report"), text(old));

console.log(failed ? `\n${failed} failing` : "\nall accounting panel tests passed");
process.exit(failed ? 1 : 0);
