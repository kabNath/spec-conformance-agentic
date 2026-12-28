// GET /api/runs/:id/evidence/:rowId[?clause=5.3.3]: the clause a verdict cites (or a neighbour of it), as it is in the graph now.
import { NextResponse } from "next/server";
import { requireOrg } from "@/lib/tenant";
import { tenantOrResponse } from "@/lib/tenant-error";
import { prisma } from "@/lib/clients/prisma";
import { clauseContext } from "@/lib/clients/neo4j";
import { hasStandard } from "@/lib/clients/qdrant";
import { readEvidence } from "@/lib/evidence";

export const runtime = "nodejs";

export async function GET(req: Request, { params }: { params: Promise<{ id: string; rowId: string }> }) {
  const tenant = await tenantOrResponse(requireOrg); // 401/403 JSON, not a 500
  if (tenant instanceof Response) return tenant;
  const { orgId } = tenant;
  const { id, rowId } = await params;
  try {
    const r = await readEvidence({
      row: (org, runId, row) => prisma.evaluatedRequirement.findFirst({
        where: { id: row, runId, orgId: org }, select: { source: true, citations: true, trace: true, retrievalPath: true } }),
      hasStandard, clause: clauseContext,
    }, { orgId, runId: id, rowId, clause: new URL(req.url).searchParams.get("clause") });
    return r.status === 200 ? NextResponse.json(r.body) : NextResponse.json({ error: r.error }, { status: r.status });
  } catch (e) {
    console.error(`[evidence] run ${id} row ${rowId}:`, e);
    return NextResponse.json({ error: "The clause graph is unavailable" }, { status: 503 });
  }
}
