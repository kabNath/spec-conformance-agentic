import { requireOrg } from "@/lib/tenant";
import { prisma } from "@/lib/clients/prisma";
import type { ClauseCitation } from "@/lib/conformance-contract";
import { exportRow, type ExportInput } from "@/lib/export-rows";
import { exportWorkbook } from "@/lib/export-workbook";

export const runtime = "nodejs";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { orgId } = await requireOrg();
  const { id } = await params;
  const run = await prisma.conformanceRun.findFirst({ where: { id, orgId } });
  if (!run) return new Response("Not found", { status: 404 });
  const rows = await prisma.evaluatedRequirement.findMany({ where: { runId: run.id, orgId }, orderBy: { evaluatedAt: "asc" } });

  const buf = exportWorkbook(rows.map((r) => exportRow({ ...(r as unknown as ExportInput), citations: (r.citations as unknown as ClauseCitation[]) ?? [] })));
  const safe = run.name.replace(/[^\w.-]+/g, "_");
  return new Response(new Uint8Array(buf), { headers: {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="${safe}_conformance.xlsx"`,
  }});
}
