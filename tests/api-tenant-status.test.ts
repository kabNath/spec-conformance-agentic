// Every API route handler that calls requireOrg() answers its TenantError with a JSON 401/403, not a 500, and touches
// no data first. requireOrg is mocked to throw; the data clients are mocked to record any use.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TenantError } from "../lib/tenant-error";

const w = vi.hoisted(() => ({ error: null as Error | null, touched: [] as string[] }));
vi.mock("../lib/tenant", () => ({ requireOrg: async () => { if (w.error) throw w.error; return { orgId: "o1", userId: "u" }; } }));
const touch = (name: string) => async () => { w.touched.push(name); return null; };
vi.mock("../lib/clients/prisma", () => ({ prisma: new Proxy({}, { get: (_t, model) => new Proxy({}, { get: (_u, op) => touch(`prisma.${String(model)}.${String(op)}`) }) }) }));
vi.mock("../lib/clients/qdrant", () => ({ hasStandard: touch("qdrant") }));
vi.mock("../lib/clients/neo4j", () => ({ standardInfo: touch("neo4j"), clauseContext: touch("neo4j") }));
vi.mock("../lib/clients/cloudinary", () => ({ uploadDoc: touch("cloudinary") }));
vi.mock("../lib/graph/pipeline", () => ({ runConformance: touch("pipeline") }));
vi.mock("../lib/run-recovery", () => ({ recoverBeforeRead: touch("recovery") }));

const params = <T>(p: T) => ({ params: Promise.resolve(p) });
const handlers: [string, () => Promise<Response>][] = [
  ["POST /api/runs", async () => (await import("../app/api/runs/route")).POST(new Request("http://t/api/runs", { method: "POST", body: new FormData() }))],
  ["GET /api/runs/[id]", async () => (await import("../app/api/runs/[id]/route")).GET(new Request("http://t/api/runs/r1"), params({ id: "r1" }))],
  ["GET /api/runs/[id]/export", async () => (await import("../app/api/runs/[id]/export/route")).GET(new Request("http://t/api/runs/r1/export"), params({ id: "r1" }))],
  ["GET /api/runs/[id]/evidence/[rowId]", async () => (await import("../app/api/runs/[id]/evidence/[rowId]/route")).GET(new Request("http://t/x"), params({ id: "r1", rowId: "x" }))],
];
beforeEach(() => { w.error = null; w.touched = []; });

describe.each(handlers)("%s", (_name, call) => {
  it("signed out: 401 JSON, no data touched", async () => {
    w.error = new TenantError(401, "Unauthenticated");
    const r = await call();
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ error: "Unauthenticated" });
    expect(w.touched).toEqual([]);
  });
  it("no active organisation: 403 JSON, no data touched", async () => {
    w.error = new TenantError(403, "No active organization selected");
    const r = await call();
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: "No active organization selected" });
    expect(w.touched).toEqual([]);
  });
  it("an unexpected error from requireOrg is not disguised as 401/403", async () => {
    w.error = new Error("clerk unavailable");
    await expect(call()).rejects.toThrow("clerk unavailable");
  });
});
