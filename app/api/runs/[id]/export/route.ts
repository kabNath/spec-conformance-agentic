import { requireOrg } from "@/lib/tenant";
import { tenantOrResponse } from "@/lib/tenant-error";
import { prisma } from "@/lib/clients/prisma";
import type { ClauseCitation } from "@/lib/conformance-contract";
import { exportRow, type ExportInput } from "@/lib/export-rows";
import { exportWorkbook } from "@/lib/export-workbook";
import { recoverBeforeRead } from "@/lib/run-recovery";
import { runIsPartial } from "@/lib/conformance-contract";

export const runtime = "nodejs";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const tenant = await tenantOrResponse(requireOrg); // 401/403 JSON, not a 500
  if (tenant instanceof Response) return tenant;
  const { orgId } = tenant;
  const { id } = await params;
  await recoverBeforeRead(prisma, orgId);
  const run = await prisma.conformanceRun.findFirst({ where: { id, orgId } });
  if (!run) return new Response("Not found", { status: 404 });
  const rows = await prisma.evaluatedRequirement.findMany({ where: { runId: run.id, orgId }, orderBy: { evaluatedAt: "asc" } });

  const interruption = (run.summary as { interrupted?: { reason?: string } } | null)?.interrupted;
  // A partial run says so in the file, not only on the page ("Run" sheet).
  const buf = exportWorkbook(
    rows.map((r) => exportRow({ ...(r as unknown as ExportInput), citations: (r.citations as unknown as ClauseCitation[]) ?? [] })),
    { status: run.status, partial: runIsPartial(run.status), interruptionReason: interruption?.reason },
  );
  const safe = run.name.replace(/[^\w.-]+/g, "_");
  return new Response(new Uint8Array(buf), { headers: {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="${safe}_conformance.xlsx"`,
  }});
}
