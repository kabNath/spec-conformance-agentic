// POST /api/runs refuses before a document leaves the machine and before a model is paid.
import { beforeEach, expect, it, vi } from "vitest";

const w = vi.hoisted(() => ({ has: true, info: null as null | { spec: string; version: string; release: string }, uploads: 0, ran: 0, fail: null as Error | null }));
vi.mock("../lib/tenant", () => ({ requireOrg: async () => ({ orgId: "o1", userId: "u" }) }));
vi.mock("../lib/clients/prisma", () => ({ prisma: { organization: { upsert: async () => 0 }, asset: { create: async () => 0 }, conformanceRun: { create: async () => ({ id: "r1" }), update: async () => 0, updateMany: async () => ({ count: 1 }) } } }));
vi.mock("../lib/clients/qdrant", () => ({ hasStandard: async () => w.has }));
vi.mock("../lib/clients/neo4j", () => ({ standardInfo: async () => w.info }));
vi.mock("../lib/clients/cloudinary", () => ({ uploadDoc: async () => { w.uploads++; return null; } }));
vi.mock("../lib/graph/pipeline", () => ({ runConformance: async () => { w.ran++; if (w.fail) throw w.fail; return { total: 1 }; } }));

const post = async (over: Record<string, string | File> = {}, headers = {}) => {
  const form = new FormData();
  for (const [k, v] of Object.entries({ spec: "TS 38.331", version: "19.3.0", release: "Rel-19", standard: new File(["5.1\tA"], "s.txt"), impl: new File(["R1 x"], "i.txt"), ...over })) form.set(k, v);
  const { POST } = await import("../app/api/runs/route");
  const r = await POST(new Request("http://t/api/runs", { method: "POST", body: form, headers }));
  return { status: r.status, body: await r.json() };
};
beforeEach(() => { Object.assign(w, { has: true, info: { spec: "TS 38.331", version: "19.3.0", release: "Rel-19" }, uploads: 0, ran: 0, fail: null }); vi.spyOn(console, "error").mockImplementation(() => undefined); });

it("runs when the ingested version is the one named, or when it was never recorded", async () => {
  expect((await post()).status).toBe(200);
  w.info = null;
  expect((await post()).status).toBe(200);
  expect(w).toMatchObject({ uploads: 4, ran: 2 });
});
it.each([
  ["a standard that is not ingested", 409, () => { w.has = false; }, {}],
  ["another version than the ingested one", 409, () => undefined, { version: "18.3.0" }],
  ["an empty document", 422, () => undefined, { impl: new File([" "], "i.txt") }],
  ["a file type that cannot be read", 415, () => undefined, { impl: new File(["x"], "i.zip") }],
])("refuses %s, with nothing uploaded and nothing run", async (_n, status, arrange, over) => {
  arrange();
  expect((await post(over as Record<string, File>)).status).toBe(status);
  expect(w).toMatchObject({ uploads: 0, ran: 0 });
});
it("an unexpected error does not reach the browser with its message", async () => {
  w.fail = new Error("connect ECONNREFUSED db.internal:5432");
  expect(await post()).toMatchObject({ status: 500, body: { error: "The run failed; see the server log.", runId: "r1" } });
  const { RunError } = await import("../lib/graph/nodes/extract");
  w.fail = new RunError("The run stopped after 3 of 5 requirements.");
  expect((await post()).body.error).toBe("The run stopped after 3 of 5 requirements.");
});
