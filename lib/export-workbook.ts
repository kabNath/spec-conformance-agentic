// The conformance matrix workbook (GET /api/runs/:id/export): sheet name, columns and widths, kept here so that the
// route and the tests use the same definition. Rows come from lib/export-rows.ts.
import { writeXlsxSheets, type XlsxColumn, type XlsxRow, type XlsxSheet } from "./xlsx";
import type { exportRow } from "./export-rows";

export const EXPORT_SHEET = "Conformance matrix";
export const EXPORT_COLUMNS: XlsxColumn[] = [
  { header: "Requirement", key: "req", width: 50 }, { header: "Governing clause", key: "clause", width: 26 },
  { header: "Normative", key: "norm", width: 12 }, { header: "Verdict", key: "verdict", width: 18 },
  { header: "Confidence / review reason", key: "conf", width: 60 }, { header: "Clause text (evidence)", key: "text", width: 60 }, { header: "Notes", key: "notes", width: 40 },
];

export const RUN_SHEET = "Run";
export const RUN_COLUMNS: XlsxColumn[] = [{ header: "Field", key: "k", width: 22 }, { header: "Value", key: "v", width: 100 }];

/** What the "Run" sheet says about the run: an exported matrix travels without the page around it. */
export type RunInfo = { status: string; partial: boolean; interruptionReason?: string };

export function runSheetRows(run: RunInfo, rowCount: number): XlsxRow[] {
  const out: XlsxRow[] = [{ k: "Status", v: run.status }, { k: "Rows", v: String(rowCount) }];
  if (run.partial) out.push({ k: "Partial results", v: `This run is ${run.status}: the rows are the verdicts stored before it ended, not every requirement it set out to assess.` });
  if (run.interruptionReason) out.push({ k: "Interruption", v: run.interruptionReason });
  return out;
}

export function exportWorkbook(rows: ReturnType<typeof exportRow>[], run?: RunInfo): Uint8Array {
  const sheets: XlsxSheet[] = [{ name: EXPORT_SHEET, columns: EXPORT_COLUMNS, rows }];
  if (run) sheets.push({ name: RUN_SHEET, columns: RUN_COLUMNS, rows: runSheetRows(run, rows.length) });
  return writeXlsxSheets(sheets);
}
