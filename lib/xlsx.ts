// Minimal .xlsx writer for the conformance export: one or more worksheets, text cells only, a bold header row, column widths.
// It replaces exceljs, which pulled unzipper 0.10 and uuid 8 (npm advisories, docs/NPM_ADVISORIES.md) for a feature
// this application never used (reading workbooks). The only dependency is fflate (zip), which has none.
//
// Safety properties, each covered by tests/xlsx.test.ts:
//   - every cell is an inline string (t="inlineStr"): a value such as "=HYPERLINK(...)" or "+1" is text, never a
//     formula or a number, whatever its first character;
//   - XML special characters are escaped. CR and CRLF become LF (XML parsers would fold them anyway); characters
//     XML 1.0 cannot carry (C0 controls other than tab and newline, U+FFFE, U+FFFF) are removed, as exceljs did, and
//     lone surrogates are replaced by U+FFFD, so the file always parses and reads the same in every reader;
//   - a literal "_xHHHH_" in the text is protected (_x005F_xHHHH_) so that Excel does not decode it as a character.
// Excel's 32,767-character cell limit is the caller's job (lib/export-rows.ts), as it was with exceljs.
import { strToU8, zipSync } from "fflate";

export type XlsxColumn = { header: string; key: string; width?: number };
export type XlsxRow = Record<string, string | null | undefined>;

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS_PKG_REL = "http://schemas.openxmlformats.org/package/2006/relationships";

/** Column letters for a 0-based index: 0 → A, 25 → Z, 26 → AA. */
export function columnName(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** Text for a <t> element: OOXML clean-up and escape, then XML escapes. */
export function cellText(v: string): string {
  const ooxml = v
    .replace(/_(x[0-9A-Fa-f]{4})_/g, "_x005F_$1_")
    .replace(/\r\n?/g, "\n")
    // lone surrogates cannot be encoded in UTF-8 XML
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "\uFFFD")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B-\u001F\uFFFE\uFFFF]/g, "");
  return ooxml.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const attr = (v: string) => cellText(v).replace(/"/g, "&quot;");

/** Excel's rules for a worksheet name. */
export function checkSheetName(name: string): string {
  if (!name || name.length > 31 || /[\\/?*[\]:]/.test(name) || /^'|'$/.test(name)) throw new Error(`invalid worksheet name: ${JSON.stringify(name)}`);
  return name;
}

function sheetXml(columns: XlsxColumn[], rows: XlsxRow[]): string {
  const cols = columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? 10}" customWidth="1"/>`).join("");
  const cell = (ref: string, v: string, style: number) =>
    v === "" ? "" : `<c r="${ref}"${style ? ` s="${style}"` : ""} t="inlineStr"><is><t xml:space="preserve">${cellText(v)}</t></is></c>`;
  const line = (r: number, values: string[], style: number) =>
    `<row r="${r}">${values.map((v, i) => cell(`${columnName(i)}${r}`, v, style)).join("")}</row>`;
  const body = [line(1, columns.map((c) => c.header), 1), ...rows.map((row, j) => line(j + 2, columns.map((c) => String(row[c.key] ?? "")), 0))].join("");
  return `${XML_HEAD}<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_REL}"><cols>${cols}</cols><sheetData>${body}</sheetData></worksheet>`;
}

const STYLES = `${XML_HEAD}<styleSheet xmlns="${NS_MAIN}">`
  + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>'
  + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>'
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
  + "</styleSheet>";

export type XlsxSheet = { name: string; columns: XlsxColumn[]; rows: XlsxRow[] };

/** One worksheet, header row in bold, every cell a text cell. Returns the bytes of the .xlsx file. */
export function writeXlsx(sheetName: string, columns: XlsxColumn[], rows: XlsxRow[]): Uint8Array {
  return writeXlsxSheets([{ name: sheetName, columns, rows }]);
}

/** Several worksheets, in order; each has its header row in bold and only text cells. */
export function writeXlsxSheets(sheets: XlsxSheet[]): Uint8Array {
  if (sheets.length === 0) throw new Error("a workbook needs at least one worksheet");
  const names = sheets.map((sh) => checkSheetName(sh.name));
  if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) throw new Error("worksheet names must be unique (case-insensitive)");
  const n = sheets.length;
  const sheetOverrides = sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("");
  const sheetEntries = sheets.map((sh, i) => `<sheet name="${attr(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("");
  const sheetRels = sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("");
  const files: Record<string, string> = {
    "[Content_Types].xml": `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + sheetOverrides
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
      + "</Types>",
    "_rels/.rels": `${XML_HEAD}<Relationships xmlns="${NS_PKG_REL}">`
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
      + "</Relationships>",
    "xl/workbook.xml": `${XML_HEAD}<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}"><sheets>${sheetEntries}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${XML_HEAD}<Relationships xmlns="${NS_PKG_REL}">`
      + sheetRels
      + `<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
      + "</Relationships>",
    "xl/styles.xml": STYLES,
  };
  sheets.forEach((sh, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(sh.columns, sh.rows); });
  // A fixed timestamp keeps the output byte-identical for the same input (fflate's default is "now").
  const mtime = new Date(Date.UTC(1980, 0, 1, 12));
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, xml]) => [name, [strToU8(xml), { level: 6, mtime }]])));
}
