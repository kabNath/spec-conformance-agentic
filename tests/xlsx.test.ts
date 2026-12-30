// lib/xlsx.ts writes the workbook; read-excel-file (a separate implementation, dev dependency only) reads it back.
// Both the structure (zip parts, styles, widths) and what a user opening the file sees are checked.
import { describe, expect, it } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import readXlsxFile from "read-excel-file/node";
import { cellText, checkSheetName, columnName, writeXlsx, writeXlsxSheets, type XlsxColumn } from "../lib/xlsx";
import { exportRow, type ExportInput } from "../lib/export-rows";
import { EXPORT_COLUMNS, EXPORT_SHEET, exportWorkbook } from "../lib/export-workbook";

const cols: XlsxColumn[] = [{ header: "A", key: "a", width: 50 }, { header: "B", key: "b", width: 12 }];
const read = async (bytes: Uint8Array) => readXlsxFile(Buffer.from(bytes), { trim: false });
const parts = (bytes: Uint8Array) => Object.fromEntries(Object.entries(unzipSync(bytes)).map(([k, v]) => [k, strFromU8(v)]));

describe("round trip through another reader", () => {
  it("header and rows read back as written, in order, as text", async () => {
    const [sheet] = await read(writeXlsx("Data", cols, [{ a: "one", b: "two" }, { a: "three", b: "" }, { a: null, b: "five" }]));
    expect(sheet.sheet).toBe("Data");
    expect(sheet.data).toEqual([["A", "B"], ["one", "two"], ["three", null], [null, "five"]]);
  });
  it("values that look like formulas or numbers stay text (formula injection)", async () => {
    const hostile = ["=HYPERLINK(\"http://x.test\",\"y\")", "+1+1", "-2", "@SUM(A1)", "\t=1", "0042", "1e5", "TRUE", "2026-12-28"];
    const bytes = writeXlsx("T", [{ header: "v", key: "v" }], hostile.map((v) => ({ v })));
    const detailed = await readXlsxFile(Buffer.from(bytes), { detailed: true, trim: false });
    const cells = detailed[0].cells.slice(1).map((r) => r[0]);
    expect(cells.map((c) => c.value)).toEqual(hostile);
    expect(cells.every((c) => c.formula === undefined)).toBe(true);
    expect(parts(bytes)["xl/worksheets/sheet1.xml"]).not.toMatch(/<f[ >]/);
  });
  it("XML special characters, newlines, leading/trailing spaces, non-Latin text and emoji survive", async () => {
    const v = "  <a href=\"x\">&amp; 'q' </a>\nline 2\r\n_x0041_ — 3GPP §5.3.5 中文 😀  ";
    const [sheet] = await read(writeXlsx("T", [{ header: "v", key: "v" }], [{ v }]));
    expect(sheet.data[1][0]).toBe(v.replace("\r\n", "\n")); // CRLF is stored as LF
  });
  it("control characters and lone surrogates never make the file unreadable", async () => {
    const v = "a\u0000b\u0008c\u001Fd\uFFFEe\uD800f\uDC00g";
    const bytes = writeXlsx("T", [{ header: "v", key: "v" }], [{ v }]);
    const [sheet] = await read(bytes);
    expect(sheet.data[1][0]).toBe("abcde\uFFFDf\uFFFDg"); // XML-invalid controls removed, lone surrogates replaced
    // eslint-disable-next-line no-control-regex -- the point of the check
    expect(parts(bytes)["xl/worksheets/sheet1.xml"]).not.toMatch(/[\u0000-\u0008\uD800-\uDFFF]/);
  });
  it("a cell at Excel's 32,767-character limit is written whole", async () => {
    const v = "x".repeat(32_767);
    const [sheet] = await read(writeXlsx("T", [{ header: "v", key: "v" }], [{ v }]));
    expect(sheet.data[1][0]).toBe(v);
  });
});

describe("file structure", () => {
  it("has the parts Excel requires, a bold header style, the column widths and inline strings only", () => {
    const p = parts(writeXlsx("Data", cols, [{ a: "x", b: "y" }]));
    expect(Object.keys(p).sort()).toEqual(["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml"]);
    expect(p["xl/styles.xml"]).toContain("<font><b/>");
    const sheet = p["xl/worksheets/sheet1.xml"];
    expect(sheet).toContain('<col min="1" max="1" width="50" customWidth="1"/><col min="2" max="2" width="12" customWidth="1"/>');
    expect(sheet).toContain('<c r="A1" s="1" t="inlineStr">');
    expect(sheet).toContain('<c r="A2" t="inlineStr">');
    expect(sheet.match(/<c /g)).toHaveLength(4);
    expect(sheet.match(/t="inlineStr"/g)).toHaveLength(4);
  });
  it("is byte-identical for the same input (fixed zip timestamps)", () => {
    expect(Buffer.from(writeXlsx("D", cols, [{ a: "1" }])).equals(Buffer.from(writeXlsx("D", cols, [{ a: "1" }])))).toBe(true);
  });
  it("column letters", () => expect([0, 25, 26, 51, 52, 701, 702].map(columnName)).toEqual(["A", "Z", "AA", "AZ", "BA", "ZZ", "AAA"]));
  it("protects a literal _xHHHH_ sequence so Excel does not decode it", () => {
    expect(cellText("_x0041_")).toBe("_x005F_x0041_");
    expect(cellText("a&b<c>")).toBe("a&amp;b&lt;c&gt;");
  });
  it.each(["", "a".repeat(32), "a/b", "a[b]", "x:y", "q?", "s*", "'quoted'"])("refuses the worksheet name %j", (n) => expect(() => checkSheetName(n)).toThrow());
});

describe("the conformance export", () => {
  const att = { calibrated: true, calibratedConfidence: 0.9423, ciLow: 0.7842, ciHigh: 0.9866, rawConfidence: 0.9, calibrationVersion: "cal-x",
    nReference: 40, trancheN: 26, keyId: "k", issuedAt: "t", contentHash: "h", signature: "s", publicKey: "p" };
  const input = { requirement: "=cmd|' /C calc'!A0", normative: "shall", confidence: 0.94, review: { required: false }, attestation: att,
    citations: [{ display: "5.3.5", text: "Invented clause text.", clause: "5.3.5" }], verdict: "conformant", gapNote: null } as unknown as ExportInput;
  it("writes the seven columns of the route, with the header the route used with exceljs", async () => {
    expect(EXPORT_SHEET).toBe("Conformance matrix");
    expect(EXPORT_COLUMNS.map((c) => c.header)).toEqual(["Requirement", "Governing clause", "Normative", "Verdict", "Confidence / review reason", "Clause text (evidence)", "Notes"]);
    const [sheet] = await read(exportWorkbook([exportRow(input)]));
    expect(sheet.sheet).toBe("Conformance matrix");
    const row = exportRow(input);
    expect(sheet.data[1]).toEqual(EXPORT_COLUMNS.map((c) => (row as Record<string, string>)[c.key] || null));
    expect(sheet.data[1][0]).toBe("=cmd|' /C calc'!A0"); // text, not a formula
  });
});

describe("several worksheets", () => {
  it("each sheet reads back under its name, in order, with its own rows", async () => {
    const sheets = await read(writeXlsxSheets([
      { name: "First", columns: cols, rows: [{ a: "1", b: "2" }] },
      { name: "Second", columns: [{ header: "K", key: "k" }], rows: [{ k: "=SUM(A1)" }] },
    ]));
    expect(sheets.map((x) => x.sheet)).toEqual(["First", "Second"]);
    expect(sheets[0].data).toEqual([["A", "B"], ["1", "2"]]);
    expect(sheets[1].data).toEqual([["K"], ["=SUM(A1)"]]);
  });
  it("one sheet through writeXlsxSheets is byte-identical to writeXlsx", () => {
    const one = writeXlsx("D", cols, [{ a: "x" }]);
    const many = writeXlsxSheets([{ name: "D", columns: cols, rows: [{ a: "x" }] }]);
    expect(Buffer.from(one).equals(Buffer.from(many))).toBe(true);
  });
  it("refuses no sheet, duplicate names (case-insensitive) and invalid names", () => {
    expect(() => writeXlsxSheets([])).toThrow();
    expect(() => writeXlsxSheets([{ name: "Run", columns: cols, rows: [] }, { name: "run", columns: cols, rows: [] }])).toThrow(/unique/);
    expect(() => writeXlsxSheets([{ name: "a/b", columns: cols, rows: [] }])).toThrow(/invalid/);
  });
  it("the export adds a Run sheet only when the run is given", async () => {
    expect((await read(exportWorkbook([]))).map((x) => x.sheet)).toEqual([EXPORT_SHEET]);
    const withRun = await read(exportWorkbook([], { status: "interrupted", partial: true, interruptionReason: "stale" }));
    expect(withRun.map((x) => x.sheet)).toEqual([EXPORT_SHEET, "Run"]);
    expect(withRun[1].data).toContainEqual(["Interruption", "stale"]);
  });
});
