// Tests for the authenticated Vidimus sidecar client.
//
// The module reads its credential at load time and refuses to load without
// one, so every case resets the module registry and re-imports under a fresh
// environment. fetch is replaced with a recorder, so these are unit tests of
// the client's contract: headers, payload shape, error classification. The
// sidecar's own behaviour is covered by its Python suites.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TOKEN = "t".repeat(48);
const ORIGINAL = { ...process.env };

type Recorded = { url: string; init: RequestInit };

function recorder(response: unknown, status = 200): { calls: Recorded[] } {
  const calls: Recorded[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => response,
    } as Response;
  });
  return { calls };
}

async function load(env: Record<string, string | undefined>) {
  vi.resetModules();
  for (const k of ["VIDIMUS_AUTH_TOKEN", "VIDIMUS_ALLOW_INSECURE", "NODE_ENV", "VIDIMUS_URL"]) {
    delete process.env[k];
  }
  Object.assign(process.env, env);
  return import("../lib/clients/vidimus");
}

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => {
  process.env = { ...ORIGINAL };
  vi.unstubAllGlobals();
});

describe("credential policy", () => {
  // The guard fires on the outbound call, not at import: this module is
  // imported transitively by code paths that never reach the sidecar, and a
  // module-load throw would turn a credential problem into an unrelated
  // import failure somewhere else.
  const anyCall = (m: Awaited<ReturnType<typeof load>>) =>
    m.verifyAttestation({});

  it("importing never throws, so unrelated code paths still load", async () => {
    await expect(load({})).resolves.toBeDefined();
  });

  it("refuses to CALL with no token and no escape hatch", async () => {
    const m = await load({});
    recorder({});
    await expect(anyCall(m)).rejects.toThrow(/VIDIMUS_AUTH_TOKEN is not set/);
  });

  it("no request leaves when the credential policy fails", async () => {
    const m = await load({});
    const r = recorder({});
    await anyCall(m).catch(() => undefined);
    expect(r.calls).toHaveLength(0);
  });

  it("refuses insecure mode in production", async () => {
    const m = await load({ VIDIMUS_ALLOW_INSECURE: "1", NODE_ENV: "production" });
    recorder({});
    await expect(anyCall(m)).rejects.toThrow(/refused when NODE_ENV=production/);
  });

  it("allows insecure mode outside production", async () => {
    const m = await load({ VIDIMUS_ALLOW_INSECURE: "1", NODE_ENV: "test" });
    recorder({ ok: true });
    await expect(anyCall(m)).resolves.toBeDefined();
  });

  it("works with a token", async () => {
    const m = await load({ VIDIMUS_AUTH_TOKEN: TOKEN });
    recorder({ ok: true });
    await expect(anyCall(m)).resolves.toBeDefined();
  });

  it("the error message never contains the token", async () => {
    const m = await load({ VIDIMUS_AUTH_TOKEN: "" });
    recorder({});
    await anyCall(m).catch((e) => expect(String(e)).not.toContain(TOKEN));
  });
});

describe("authorization header", () => {
  it("is sent on every call", async () => {
    const m = await load({ VIDIMUS_AUTH_TOKEN: TOKEN });
    const r = recorder({ calibrated: true });
    await m.attest({
      requirement: "x", verdict: "conformant",
      assessorConfidence: 0.9, verifierConfidence: 0.9,
      verifierAgrees: true, citations: [],
    });
    const h = r.calls[0].init.headers as Record<string, string>;
    expect(h["Authorization"]).toBe(`Bearer ${TOKEN}`);
    expect(h["Content-Type"]).toBe("application/json");
  });

  it("is sent on manifest calls too", async () => {
    const m = await load({ VIDIMUS_AUTH_TOKEN: TOKEN });
    const r = recorder({ manifest: {}, manifest_sha256: "a", created: true });
    await m.commitExpectedManifest({
      runId: "r1", orgIdSha256: "o", sourceDocumentSha256: "d",
      extractorVersion: "1", extractorConfigSha256: "c",
      specId: "s", specVersion: "v", specRelease: "rel",
      items: [["R01", "h1"]],
    });
    const h = r.calls[0].init.headers as Record<string, string>;
    expect(h["Authorization"]).toBe(`Bearer ${TOKEN}`);
  });

  it("is omitted in insecure mode, where the sidecar expects none", async () => {
    const m = await load({ VIDIMUS_ALLOW_INSECURE: "1", NODE_ENV: "test" });
    const r = recorder({ calibrated: true });
    await m.attest({
      requirement: "x", verdict: "c", assessorConfidence: 1,
      verifierConfidence: 1, verifierAgrees: true, citations: [],
    });
    const h = r.calls[0].init.headers as Record<string, string>;
    expect(h["Authorization"]).toBeUndefined();
  });

  it("is sent on GET as well as POST", async () => {
    const m = await load({ VIDIMUS_AUTH_TOKEN: TOKEN });
    const r = recorder({ run_id: "r1" });
    await m.readExpectedManifest("r1");
    expect((r.calls[0].init.headers as Record<string, string>)["Authorization"])
      .toBe(`Bearer ${TOKEN}`);
    expect(r.calls[0].init.method).toBe("GET");
  });
});

describe("error classification", () => {
  it("401 is an auth failure, not a conflict", async () => {
    const m = await load({ VIDIMUS_AUTH_TOKEN: TOKEN });
    recorder({ detail: "missing Authorization header" }, 401);
    await expect(m.verifyAttestation({})).rejects.toMatchObject({
      status: 401, isAuthFailure: true, isConflict: false,
    });
  });

  it("403 is an auth failure", async () => {
    const m = await load({ VIDIMUS_AUTH_TOKEN: TOKEN });
    recorder({ detail: "invalid token" }, 403);
    await expect(m.signCall({})).rejects.toMatchObject({ isAuthFailure: true });
  });

  it("409 on a differing expected manifest is a conflict, not auth", async () => {
    const m = await load({ VIDIMUS_AUTH_TOKEN: TOKEN });
    recorder({ detail: "cannot be revised" }, 409);
    await expect(
      m.commitExpectedManifest({
        runId: "r1", orgIdSha256: "o", sourceDocumentSha256: "d",
        extractorVersion: "1", extractorConfigSha256: "c",
        specId: "s", specVersion: "v", specRelease: "rel", items: [],
      }),
    ).rejects.toMatchObject({ status: 409, isConflict: true, isAuthFailure: false });
  });

  it("surfaces the sidecar's explanation", async () => {
    const m = await load({ VIDIMUS_AUTH_TOKEN: TOKEN });
    recorder({ detail: "the expectation is fixed before assessment" }, 409);
    await expect(m.reconcileRun({ runId: "r" })).rejects.toThrow(
      /fixed before assessment/,
    );
  });

  it("survives a non-JSON error body", async () => {
    const m = await load({ VIDIMUS_AUTH_TOKEN: TOKEN });
    vi.stubGlobal("fetch", async () => ({
      ok: false, status: 502,
      json: async () => { throw new Error("not json"); },
    }) as unknown as Response);
    await expect(m.reconcileRun({ runId: "r" })).rejects.toMatchObject({ status: 502 });
  });

  it("never puts the token in a thrown message", async () => {
    const m = await load({ VIDIMUS_AUTH_TOKEN: TOKEN });
    recorder({ detail: "invalid token" }, 403);
    await m.signCall({}).catch((e) => {
      expect(String(e)).not.toContain(TOKEN);
      expect(JSON.stringify(e)).not.toContain(TOKEN);
    });
  });
});

describe("manifest payloads", () => {
  it("expected manifest sends snake_case and preserves item order", async () => {
    const m = await load({ VIDIMUS_AUTH_TOKEN: TOKEN });
    const r = recorder({ manifest: {}, manifest_sha256: "h", created: true });
    const items: Array<[string, string]> = [["R03", "c"], ["R01", "a"], ["R02", "b"]];
    await m.commitExpectedManifest({
      runId: "run-1", orgIdSha256: "o", sourceDocumentSha256: "d",
      extractorVersion: "1.4.0", extractorConfigSha256: "cfg",
      specId: "ts38331", specVersion: "19.3.0", specRelease: "Rel-19", items,
    });
    const body = JSON.parse(r.calls[0].init.body as string);
    expect(body.run_id).toBe("run-1");
    expect(body.extractor_config_sha256).toBe("cfg");
    expect(body.items).toEqual(items); // order is part of the commitment
  });

  it("completion defaults the merkle scheme without hiding it", async () => {
    const m = await load({ VIDIMUS_AUTH_TOKEN: TOKEN });
    const r = recorder({ manifest: {}, created: true });
    await m.commitCompletionManifest({
      runId: "run-1", verdictIds: ["R01"], committedCount: 1,
      abstentionCount: 0, merkleRoot: "ab", calibrationVersion: "cal-1",
      startedAt: "s", completedAt: "e", status: "complete",
    });
    const body = JSON.parse(r.calls[0].init.body as string);
    expect(body.merkle_scheme).toBe("rfc6962-v1");
    expect(body.model_ids).toEqual({});
  });

  it("reconcile sends null rather than omitting unchecked inputs", async () => {
    const m = await load({ VIDIMUS_AUTH_TOKEN: TOKEN });
    const r = recorder({ complete: false, checks: [], note: "" });
    await m.reconcileRun({ runId: "run-1" });
    const body = JSON.parse(r.calls[0].init.body as string);
    expect(body.verdict_text_hashes).toBeNull();
    expect(body.recomputed_merkle_root).toBeNull();
  });

  it("a run id is URL-encoded on the read path", async () => {
    const m = await load({ VIDIMUS_AUTH_TOKEN: TOKEN });
    const r = recorder({});
    await m.readExpectedManifest("run/../etc");
    expect(r.calls[0].url).toContain("run%2F..%2Fetc");
  });
});

describe("attestation mapping", () => {
  it("maps every signed field from snake_case", async () => {
    const m = await load({ VIDIMUS_AUTH_TOKEN: TOKEN });
    recorder({
      calibrated: true, calibrated_confidence: 0.942, ci_low: 0.784,
      ci_high: 0.987, raw_confidence: 0.95,
      calibration_version: "cal-102be0bdb9d1", n_reference: 40, tranche_n: 26,
      key_id: "k", issued_at: "2026-12-21T10:00:00Z",
      content_hash: "ch", signature: "sig", public_key: "pk",
    });
    const a = await m.attest({
      requirement: "x", verdict: "conformant", assessorConfidence: 0.95,
      verifierConfidence: 0.95, verifierAgrees: true, citations: [],
    });
    expect(a).toEqual({
      calibrated: true, calibratedConfidence: 0.942, ciLow: 0.784,
      ciHigh: 0.987, rawConfidence: 0.95,
      calibrationVersion: "cal-102be0bdb9d1", nReference: 40, trancheN: 26,
      keyId: "k", issuedAt: "2026-12-21T10:00:00Z",
      contentHash: "ch", signature: "sig", publicKey: "pk",
    });
  });

  it("preserves a null calibration rather than coercing it to a number", async () => {
    const m = await load({ VIDIMUS_AUTH_TOKEN: TOKEN });
    recorder({
      calibrated: false, calibrated_confidence: null, ci_low: null,
      ci_high: null, raw_confidence: 0.35, calibration_version: "cal-1",
      n_reference: 40, tranche_n: 8, key_id: "k", issued_at: "t",
      content_hash: "c", signature: "s", public_key: "p",
    });
    const a = await m.attest({
      requirement: "x", verdict: "insufficient_evidence",
      assessorConfidence: 0.35, verifierConfidence: 0.35,
      verifierAgrees: true, citations: [],
    });
    expect(a.calibrated).toBe(false);
    expect(a.calibratedConfidence).toBeNull();
    expect(a.ciLow).toBeNull();
  });
});
