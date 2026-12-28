// One Excel row per evaluated requirement, built here (pure, no DB, no exceljs) so the export can be tested.
// The "Confidence" cell follows the same rule and the same texts as the interface (lib/confidence-display.ts):
//   - a row in review: NO percentage, the review reason as a full sentence;
//   - a committed verdict: calibrated confidence, 95% interval and the tranche mention;
//   - a row saved before calibration: the raw LLM figure, labelled "not calibrated".
import { displayVerdict, type EvaluatedRequirement, type ClauseCitation } from "./conformance-contract";
import { confidenceDisplay } from "./confidence-display";

export type ExportInput = Pick<EvaluatedRequirement, "requirement" | "normative" | "confidence" | "review" | "attestation"> & {
  citations: ClauseCitation[]; gapNote?: string | null; verdict: EvaluatedRequirement["verdict"];
};

/** Excel's limit for the text of one cell. A longer cell makes Excel declare the workbook damaged and "repair" it. */
export const EXCEL_CELL_MAX = 32_767;

/** Cut a cell to Excel's limit, saying so in the cell: a silent cut would make the export look complete. */
export function fitCell(v: string): string {
  if (v.length <= EXCEL_CELL_MAX) return v;
  const note = ` […cut: ${v.length} characters in total; the full text is in the application]`;
  let head = v.slice(0, EXCEL_CELL_MAX - note.length);
  if (/[\uD800-\uDBFF]$/.test(head)) head = head.slice(0, -1); // never split a surrogate pair
  return head + note;
}

export function exportRow(r: ExportInput) {
  const cites = r.citations ?? [];
  const conf = confidenceDisplay(r);
  return {
    req: fitCell(r.requirement), clause: fitCell(cites.map((c) => c.display).join("; ")), norm: r.normative,
    verdict: displayVerdict(r as unknown as EvaluatedRequirement),
    conf: conf.kind === "review" ? conf.reasonText : conf.text,
    text: fitCell(cites.map((c) => c.text).join("\n---\n")), notes: fitCell(r.gapNote ?? ""),
  };
}
