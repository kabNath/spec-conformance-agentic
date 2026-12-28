// The conformance matrix workbook (GET /api/runs/:id/export): sheet name, columns and widths, kept here so that the
// route and the tests use the same definition. Rows come from lib/export-rows.ts.
import { writeXlsx, type XlsxColumn } from "./xlsx";
import type { exportRow } from "./export-rows";

export const EXPORT_SHEET = "Conformance matrix";
export const EXPORT_COLUMNS: XlsxColumn[] = [
  { header: "Requirement", key: "req", width: 50 }, { header: "Governing clause", key: "clause", width: 26 },
  { header: "Normative", key: "norm", width: 12 }, { header: "Verdict", key: "verdict", width: 18 },
  { header: "Confidence / review reason", key: "conf", width: 60 }, { header: "Clause text (evidence)", key: "text", width: 60 }, { header: "Notes", key: "notes", width: 40 },
];

export function exportWorkbook(rows: ReturnType<typeof exportRow>[]): Uint8Array {
  return writeXlsx(EXPORT_SHEET, EXPORT_COLUMNS, rows);
}
