import { NextResponse } from "next/server";
import { requireOrg } from "@/lib/tenant";
import { prisma } from "@/lib/clients/prisma";
import { recoverBeforeRead } from "@/lib/run-recovery";
import { runIsPartial } from "@/lib/conformance-contract";

export const runtime = "nodejs";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { orgId } = await requireOrg();
  const { id } = await params;
  await recoverBeforeRead(prisma, orgId); // a run left `running` by a process that stopped is shown as `interrupted`
  const run = await prisma.conformanceRun.findFirst({ where: { id, orgId } });
  if (!run) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const requirements = await prisma.evaluatedRequirement.findMany({ where: { runId: run.id, orgId }, orderBy: { evaluatedAt: "asc" } });
  // `partial`: the rows are what was stored, not every verdict the run set out to make (running, failed or interrupted).
  return NextResponse.json({ run, requirements, partial: runIsPartial(run.status) });
}
