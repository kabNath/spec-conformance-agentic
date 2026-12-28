import { redirect } from "next/navigation";
import { requireOrg } from "@/lib/tenant";
import { prisma } from "@/lib/clients/prisma";
import MatrixClient from "./MatrixClient";
import Accounting, { type AccountingView } from "./Accounting";
import type { ConformanceRun, EvaluatedRequirement, RunInterruption } from "@/lib/conformance-contract";
import { recoverBeforeRead } from "@/lib/run-recovery";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { orgId } = await requireOrg();
  const { id } = await params;
  await recoverBeforeRead(prisma, orgId); // a run left `running` by a process that stopped is shown as `interrupted`
  const run = await prisma.conformanceRun.findFirst({ where: { id, orgId } });
  if (!run) redirect("/dashboard");
  const rows = await prisma.evaluatedRequirement.findMany({ where: { runId: run.id, orgId }, orderBy: { evaluatedAt: "asc" } });

  // Annotated structurally, not with Prisma's generated row type: that type exists only after
  // `prisma generate`, and this page must typecheck on a fresh checkout. The cast below is unchanged.
  const requirements = rows.map((r: {
    id: string; runId: string; requirement: string; source: unknown; citations: unknown;
    verdict: string; normative: string; confidence: number; verifier: unknown; review: unknown;
    attestation: unknown; gapNote: string | null; retrievalPath: unknown; model: string | null;
    evaluatedAt: Date;
  }) => ({
    id: r.id, runId: r.runId, requirement: r.requirement, source: r.source,
    citations: r.citations, verdict: r.verdict, normative: r.normative, confidence: r.confidence,
    verifier: r.verifier, review: r.review, attestation: r.attestation, gapNote: r.gapNote ?? undefined,
    retrievalPath: (r.retrievalPath as string[]) ?? undefined, model: r.model ?? "", evaluatedAt: r.evaluatedAt.toISOString(),
  })) as unknown as EvaluatedRequirement[];

  const data: ConformanceRun = {
    id: run.id, tenantId: run.orgId, name: run.name, targetRelease: run.targetRelease ?? "", status: run.status as ConformanceRun["status"],
    assets: [], summary: (run.summary as unknown as ConformanceRun["summary"]) ?? { total: 0, conformant: 0, gaps: 0, insufficientEvidence: 0, needsReview: 0 },
    requirements, reviewThreshold: run.reviewThreshold,
    interruption: (run.summary as { interrupted?: RunInterruption } | null)?.interrupted, createdBy: run.createdBy ?? "", createdAt: run.createdAt.toISOString(), completedAt: run.completedAt?.toISOString(),
  };
  // The accounting is stored inside the run summary by runConformance, so a
  // reader of this page gets the completeness claim with the verdict counts
  // rather than having to look for it.
  const accounting = (run.summary as { accounting?: AccountingView } | null)
    ?.accounting;

  return (
    <div className="space-y-6">
      <MatrixClient run={data} />
      <Accounting accounting={accounting} />
    </div>
  );
}
