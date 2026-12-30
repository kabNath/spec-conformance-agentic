// POST /api/runs — create + execute a conformance run on the agentic stack.
// Clerk org = tenant. Cloudinary stores raw uploads. LangGraph runs the pipeline.
// TODO(prod): move runConformance() to a queue/worker — a full run exceeds serverless limits. Until then a killed run is
// marked `interrupted` by lib/run-recovery.ts, with the verdicts it stored before it stopped.
import { NextResponse } from "next/server";
import { requireOrg } from "@/lib/tenant";
import { tenantOrResponse } from "@/lib/tenant-error";
import { prisma } from "@/lib/clients/prisma";
import { uploadDoc } from "@/lib/clients/cloudinary";
import { runConformance } from "@/lib/graph/pipeline";
import { RunError } from "@/lib/graph/nodes/extract";
import { DocumentError, documentText, maxUploadBytes } from "@/lib/document";
import { hasStandard } from "@/lib/clients/qdrant";
import { standardInfo } from "@/lib/clients/neo4j";

export const runtime = "nodejs";
// A full agentic run (extract + per-requirement graph-walk + assess/verify/attest)
// runs synchronously and takes ~100s on this sample — well past 60s. Give the
// request room. TODO(prod): move runConformance() to a queue/worker instead.
export const maxDuration = 300;

const field = (form: FormData, name: string, fallback: string) => (String(form.get(name) ?? "").trim() || fallback).slice(0, 200);
const refuse = (status: number, error: string) => NextResponse.json({ error }, { status });

export async function POST(req: Request) {
  const tenant = await tenantOrResponse(requireOrg); // 401/403 JSON, not a 500
  if (tenant instanceof Response) return tenant;
  const { orgId, userId } = tenant;
  if (Number(req.headers.get("content-length") ?? 0) > 2 * maxUploadBytes() + 1024 * 1024) return refuse(413, "The upload is too large"); // before reading it
  const form = await req.formData();
  const std = form.get("standard"), impl = form.get("impl");
  if (!(std instanceof File) || !(impl instanceof File))
    return NextResponse.json({ error: "Upload one standard and one implementation file" }, { status: 400 });

  const spec = field(form, "spec", "TS 38.331");
  const version = field(form, "version", "18.3.0");
  const release = field(form, "release", "Rel-18");

  // standardId must match the value scripts/ingest.ts keyed on, or the graph-walk
  // queries Neo4j/Qdrant for a standard that isn't there. Derive a stable slug from
  // the spec ("TS 38.331" → "ts38331") — NOT the random asset id used before, which
  // no ingestion ever keyed on.
  const standardId = spec.toLowerCase().replace(/[^a-z0-9]+/g, "");

  // Everything that can be refused is refused here: before a document leaves the machine, and before a model is paid.
  const [stdBuf, implBuf] = await Promise.all([std, impl].map(async (f) => Buffer.from(await f.arrayBuffer())));
  let implText: string;
  try { [, implText] = await Promise.all([documentText(std.name, stdBuf), documentText(impl.name, implBuf)]); } // the standard is only checked: scripts/ingest.ts ingests it
  catch (e) { if (e instanceof DocumentError) return refuse(e.status, e.message); throw e; }
  if (!(await hasStandard(orgId, standardId))) return refuse(409, `${spec} is not ingested for this organisation: every requirement would end without a clause`);
  const ingested = await standardInfo(standardId);
  if (ingested && (ingested.version !== version || ingested.release !== release))
    return refuse(409, `The ingested ${spec} is version ${ingested.version} (${ingested.release}), not ${version} (${release}): verdicts would cite a version that was not read`);

  const [stdUrl, implUrl] = await Promise.all([[stdBuf, std], [implBuf, impl]].map(([b, f]) => uploadDoc(b as Buffer, (f as File).name, orgId).catch(() => null)));

  await prisma.organization.upsert({ where: { id: orgId }, update: {}, create: { id: orgId, name: orgId } });
  await prisma.asset.create({ data: { orgId, kind: "standard", name: std.name, spec, version, release, cloudinaryUrl: stdUrl } });
  await prisma.asset.create({ data: { orgId, kind: "implementation", name: impl.name, cloudinaryUrl: implUrl } });
  const run = await prisma.conformanceRun.create({
    // `running` with a heartbeat from the first moment: if this process dies, lib/run-recovery.ts marks it `interrupted`.
    data: { orgId, name: field(form, "name", "Untitled run"), targetRelease: release, status: "running", createdBy: userId,
      heartbeatAt: new Date(), progress: { stage: "started", rowsStored: 0 } },
  });

  try {
    const summary = await runConformance({
      runId: run.id, orgId, standardId,
      standardMeta: { spec, version, release }, implDocText: implText, implDocName: impl.name,
    });
    return NextResponse.json({ ok: true, runId: run.id, summary });
  } catch (e) {
    console.error(`[/api/runs] run ${run.id} failed:`, e); // surface the real stack in dev logs
    // Conditional: a run already recorded as failed by the pipeline, or as interrupted by a sweep, keeps that record.
    await prisma.conformanceRun.updateMany({ where: { id: run.id, status: "running" }, data: { status: "failed", completedAt: new Date() } });
    // The message of an unexpected error may name hosts or quote a model reply: it stays in the log.
    return NextResponse.json({ error: e instanceof RunError ? e.message : "The run failed; see the server log.", runId: run.id }, { status: 500 });
  }
}
