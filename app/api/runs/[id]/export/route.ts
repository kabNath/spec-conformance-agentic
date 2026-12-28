import { requireOrg } from "@/lib/tenant";
import { prisma } from "@/lib/clients/prisma";
import type { ClauseCitation } from "@/lib/conformance-contract";
import { exportRow, type ExportInput } from "@/lib/export-rows";
import { recoverBeforeRead } from "@/lib/run-recovery";
import { runIsPartial } from "@/lib/conformance-contract";

export const runtime = "nodejs";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { orgId } = await requireOrg();
  const { id } = await params;
  await recoverBeforeRead(prisma, orgId);
  const run = await prisma.conformanceRun.findFirst({ where: { id, orgId } });
  if (!run) return new Response("Not found", { status: 404 });
  const rows = await prisma.evaluatedRequirement.findMany({ where: { runId: run.id, orgId }, orderBy: { evaluatedAt: "asc" } });

  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Conformance matrix");
  ws.columns = [
    { header: "Requirement", key: "req", width: 50 }, { header: "Governing clause", key: "clause", width: 26 },
    { header: "Normative", key: "norm", width: 12 }, { header: "Verdict", key: "verdict", width: 18 },
    { header: "Confidence / review reason", key: "conf", width: 60 }, { header: "Clause text (evidence)", key: "text", width: 60 }, { header: "Notes", key: "notes", width: 40 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const r of rows) {
    ws.addRow(exportRow({ ...(r as unknown as ExportInput), citations: (r.citations as unknown as ClauseCitation[]) ?? [] }));
  }
  // A partial run says so in the file, not only on the page: an exported matrix travels without the page around it.
  const info = wb.addWorksheet("Run");
  info.columns = [{ header: "Field", key: "k", width: 22 }, { header: "Value", key: "v", width: 100 }];
  info.getRow(1).font = { bold: true };
  const interruption = (run.summary as { interrupted?: { reason?: string } } | null)?.interrupted;
  info.addRow({ k: "Status", v: run.status });
  info.addRow({ k: "Rows", v: rows.length });
  if (runIsPartial(run.status)) info.addRow({ k: "Partial results", v: `This run is ${run.status}: the rows are the verdicts stored before it ended, not every requirement it set out to assess.` });
  if (interruption?.reason) info.addRow({ k: "Interruption", v: interruption.reason });
  const buf = await wb.xlsx.writeBuffer();
  const safe = run.name.replace(/[^\w.-]+/g, "_");
  return new Response(buf, { headers: {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="${safe}_conformance.xlsx"`,
  }});
}
