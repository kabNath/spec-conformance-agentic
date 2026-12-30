// Excel export: the "Confidence" cell must follow the interface (committed / in review / saved before calibration).
// Run: npx tsx scripts/test-export.ts
import { EXCEL_CELL_MAX, exportRow, fitCell, type ExportInput } from "../lib/export-rows";
import { reviewReasonText } from "../lib/review-reasons";

let failed = 0;
const check = (name: string, ok: boolean, extra = "") => { console.log(`${ok ? "✅" : "❌"} ${name}${ok ? "" : "  " + extra}`); if (!ok) failed++; };

const att = { calibrated: true, calibratedConfidence: 0.9423, ciLow: 0.7842, ciHigh: 0.9866, rawConfidence: 0.9, calibrationVersion: "cal-x",
  nReference: 40, trancheN: 26, keyId: "k", issuedAt: "t", contentHash: "h", signature: "s", publicKey: "p" };
const cite = { display: "5.3.5", text: "Invented clause text.", clause: "5.3.5" } as unknown as ExportInput["citations"][number];
const row = (over: Partial<ExportInput>): ExportInput => ({ requirement: "The terminal shall do X.", normative: "shall", confidence: 0.9423,
  review: { required: false }, attestation: att, citations: [cite], verdict: "conformant", gapNote: null, ...over } as ExportInput);

const committed = exportRow(row({}));
check("committed: calibrated confidence, interval and tranche mention", committed.conf ===
  "Calibrated confidence 94% (95% interval 78–99%) — observed accuracy on 26 items of this tranche", committed.conf);

const reasons = ["gap_off_subject", "citation_not_verbatim", "verifier_disagreement", "no_clause_found"] as const;
for (const reason of reasons) {
  const r = exportRow(row({ verdict: "insufficient_evidence", review: { required: true, reason } }));
  check(`in review (${reason}): full sentence, same text as the interface, no percentage`, r.conf === reviewReasonText(reason) && !/\d\s*%/.test(r.conf), r.conf);
}

const legacy = exportRow(row({ attestation: undefined, confidence: 0.87 }));
check("saved before calibration: raw figure labelled 'not calibrated'", legacy.conf === "LLM confidence 87% — not calibrated (no observed accuracy behind this number)", legacy.conf);
const legacyNull = exportRow(row({ attestation: null as unknown as undefined, confidence: 0.87 }));
check("attestation null (older rows) behaves the same", legacyNull.conf === legacy.conf);
check("not-calibrated attestation behaves the same", exportRow(row({ attestation: { ...att, calibrated: false } as ExportInput["attestation"], confidence: 0.87 })).conf === legacy.conf);

check("the other columns are unchanged", committed.req === "The terminal shall do X." && committed.clause === "5.3.5" && committed.norm === "shall" && committed.text === "Invented clause text.");

// real workbook round trip: what a user opening the file reads
(async () => {
  // written by lib/xlsx.ts, read back by read-excel-file (another implementation, dev dependency)
  const { writeXlsx } = await import("../lib/xlsx");
  const readXlsxFile = (await import("read-excel-file/node")).default;
  const bytes = writeXlsx("t", [{ header: "Confidence / review reason", key: "conf" }],
    [row({}), row({ verdict: "insufficient_evidence", review: { required: true, reason: "gap_off_subject" } }), row({ attestation: undefined })].map(exportRow));
  const [sheet] = await readXlsxFile(Buffer.from(bytes));
  const cells = [1, 2, 3].map((i) => String(sheet.data[i][0]));
  check("xlsx round trip: the three cells read back as expected", cells[0].includes("94%") && cells[1] === reviewReasonText("gap_off_subject") && cells[2].includes("not calibrated"), cells.join(" | "));
  const huge = exportRow(row({ gapNote: "n".repeat(100_000), requirement: "r".repeat(40_000) }));
  check("cells longer than Excel's limit are cut to it and say so", huge.notes.length <= EXCEL_CELL_MAX && huge.req.length <= EXCEL_CELL_MAX
    && huge.notes.includes("100000 characters in total") && huge.req.includes("40000 characters in total"), `${huge.notes.length} ${huge.req.length}`);
  check("a cell within the limit is left exactly as it is", fitCell("x".repeat(EXCEL_CELL_MAX)) === "x".repeat(EXCEL_CELL_MAX) && exportRow(row({})).req === "The terminal shall do X.");
  const emoji = fitCell("😀".repeat(EXCEL_CELL_MAX));
  check("a cut never leaves half of a surrogate pair", !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(emoji) && emoji.length <= EXCEL_CELL_MAX);
  const [cut] = await readXlsxFile(Buffer.from(writeXlsx("t", [{ header: "Notes", key: "notes" }], [huge])));
  check("xlsx round trip: the cut cell reads back whole", String(cut.data[1][0]) === huge.notes);
  // the "Run" sheet of a partial run travels with the matrix
  const { exportWorkbook } = await import("../lib/export-workbook");
  const sheets = await readXlsxFile(Buffer.from(exportWorkbook([exportRow(row({}))], { status: "interrupted", partial: true, interruptionReason: "heartbeat stale" })));
  const runSheet = sheets.find((x: { sheet: string }) => x.sheet === "Run");
  const runText = runSheet ? runSheet.data.map((r: unknown[]) => r.join("=")).join(" | ") : "";
  check("a partial run's export has a Run sheet saying so", sheets.length === 2 && runText.includes("Status=interrupted") && runText.includes("Partial results=") && runText.includes("Interruption=heartbeat stale"), runText);
  const complete = await readXlsxFile(Buffer.from(exportWorkbook([exportRow(row({}))], { status: "complete", partial: false })));
  check("a complete run's Run sheet has no partial notice", !complete[1].data.some((r: unknown[]) => r[0] === "Partial results"));
  if (failed) { console.error(`${failed} export test(s) failed`); process.exit(1); }
  console.log("all export tests passed");
})();
