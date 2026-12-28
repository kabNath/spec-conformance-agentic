// The "Export .xlsx" action (lib/export-download.ts): 401/403 give the session notice, other errors a short message,
// a 200 gives the file with the name of its Content-Disposition header.
import { describe, expect, it, vi } from "vitest";
import { exportFilename, fallbackExportName, fetchExport } from "../lib/export-download";

const answer = (status: number, body: BodyInit | null, headers: Record<string, string> = {}) =>
  vi.fn(async (_url: string | URL | Request) => new Response(body, { status, headers })) as unknown as typeof fetch & ReturnType<typeof vi.fn>;

describe("fetchExport", () => {
  it("requests the export of the run, its id URL-encoded", async () => {
    const f = answer(200, "x", { "content-disposition": 'attachment; filename="R_conformance.xlsx"' });
    await fetchExport("a/b c", "R", "/runs/x", f);
    expect(f).toHaveBeenCalledWith("/api/runs/a%2Fb%20c/export");
  });

  it("401: the session notice with a sign-in link back to the current page", async () => {
    const out = await fetchExport("r1", "R", "/runs/r1?row=2", answer(401, JSON.stringify({ error: "Unauthenticated" }), { "content-type": "application/json" }));
    expect(out).toEqual({ kind: "session", problem: expect.objectContaining({ status: 401, href: "/sign-in?redirect_url=%2Fruns%2Fr1%3Frow%3D2", linkLabel: "Sign in again" }) });
  });

  it("403: the notice that sends to /onboarding", async () => {
    const out = await fetchExport("r1", "R", "/runs/r1", answer(403, JSON.stringify({ error: "No active organization selected" })));
    expect(out).toEqual({ kind: "session", problem: expect.objectContaining({ status: 403, href: "/onboarding?redirect_url=%2Fruns%2Fr1" }) });
  });

  it("a 403 for another reason: a short message, not the organisation notice", async () => {
    expect(await fetchExport("r1", "R", "/", answer(403, "Forbidden"))).toEqual({ kind: "error", message: "The export could not be downloaded (403)." });
  });

  it("another error status: a short message with the status, whatever the body", async () => {
    expect(await fetchExport("r1", "R", "/", answer(404, "Not found"))).toEqual({ kind: "error", message: "The export could not be downloaded (404)." });
    expect(await fetchExport("r1", "R", "/", answer(500, "<html>oops</html>"))).toEqual({ kind: "error", message: "The export could not be downloaded (500)." });
  });

  it("a network failure is an error outcome, not an exception", async () => {
    const f = vi.fn(async () => { throw new TypeError("Failed to fetch"); }) as unknown as typeof fetch;
    expect(await fetchExport("r1", "R", "/", f)).toEqual({ kind: "error", message: expect.stringMatching(/could not be downloaded/) });
  });

  it("200: the bytes and the file name of the response", async () => {
    const bytes = new Uint8Array([0x50, 0x4b, 3, 4]);
    const out = await fetchExport("r1", "NTN run", "/", answer(200, bytes, { "content-disposition": 'attachment; filename="NTN_run_conformance.xlsx"' }));
    expect(out.kind).toBe("file");
    if (out.kind !== "file") return;
    expect(out.filename).toBe("NTN_run_conformance.xlsx");
    expect(new Uint8Array(await out.blob.arrayBuffer())).toEqual(bytes);
  });

  it("200 without Content-Disposition: the fallback name", async () => {
    const out = await fetchExport("r1", "NTN run/1", "/", answer(200, "x"));
    expect(out.kind === "file" && out.filename).toBe("NTN_run_1_conformance.xlsx");
  });
});

describe("exportFilename", () => {
  it("reads filename*, then filename, quoted or not", () => {
    expect(exportFilename("attachment; filename*=UTF-8''Run%20%C3%A9_conformance.xlsx; filename=\"x.xlsx\"", "R")).toBe("Run é_conformance.xlsx");
    expect(exportFilename('attachment; filename="A_conformance.xlsx"', "R")).toBe("A_conformance.xlsx");
    expect(exportFilename("attachment; filename=B_conformance.xlsx", "R")).toBe("B_conformance.xlsx");
  });

  it("keeps only a bare file name; falls back when there is none", () => {
    expect(exportFilename('attachment; filename="../../etc/x.xlsx"', "R")).toBe("x.xlsx");
    expect(exportFilename('attachment; filename="..\\\\a\\\\y.xlsx"', "R")).toBe("y.xlsx");
    expect(exportFilename('attachment; filename=".."', "R")).toBe("R_conformance.xlsx");
    expect(exportFilename("attachment", "R")).toBe("R_conformance.xlsx");
    expect(exportFilename(null, "My run")).toBe("My_run_conformance.xlsx");
    expect(fallbackExportName("")).toBe("run_conformance.xlsx");
  });
});
