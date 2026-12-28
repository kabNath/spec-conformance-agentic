// lib/transport-policy.ts: in production, no plaintext (or unverified TLS) to a public host. Pure: no network, no DNS.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertTransport, assertTransportAll, hostKind, TransportPolicyError, transportProblem, transportProblems,
} from "../lib/transport-policy";

const prod = (extra: Record<string, string> = {}) => ({ NODE_ENV: "production", ...extra });

describe("hostKind", () => {
  it.each([
    ["localhost", "loopback"], ["127.0.0.1", "loopback"], ["127.8.9.10", "loopback"], ["[::1]", "loopback"], ["api.localhost", "loopback"],
    ["10.1.2.3", "private"], ["172.16.0.1", "private"], ["172.31.255.255", "private"], ["192.168.1.10", "private"],
    ["[fdaa:0:1::3]", "private"], ["[fc00::1]", "private"], ["[::ffff:10.0.0.1]", "private"],
    ["sca-nk-sidecar.flycast", "private"], ["sca-nk-db.internal", "private"], ["postgres", "private"], ["vidimus", "private"],
    ["172.32.0.1", "public"], ["172.15.0.1", "public"], ["11.0.0.1", "public"], ["8.8.8.8", "public"], ["[2001:db8::1]", "public"],
    ["[::ffff:8.8.8.8]", "public"], ["db.example.com", "public"], ["x.awsapprunner.com", "public"], ["evil.flycast.example.com", "public"],
    ["internal.example.com", "public"], ["", "public"],
  ])("%s is %s", (host, kind) => expect(hostKind(host)).toBe(kind));
});

describe("transportProblem (production)", () => {
  const env = prod();
  it.each([
    ["VIDIMUS_URL", "http://sca-nk-sidecar.flycast"],
    ["VIDIMUS_URL", "http://vidimus:4319"],
    ["VIDIMUS_URL", "http://127.0.0.1:4319"],
    ["VIDIMUS_URL", "https://sidecar.example.com"],
    ["VIDIMUS_OTLP_ENDPOINT", "https://otlp.example.com"],
    ["QDRANT_URL", "http://sca-nk-qdrant.flycast:6333"],
    ["QDRANT_URL", "https://xyz.cloud.qdrant.io:6333"],
    ["QDRANT_URL", "http://[::ffff:10.0.0.1]:6333"], // the URL parser rewrites it as ::ffff:a00:1
    ["QDRANT_URL", "http://[fdaa:0:1:a7b::2]:6333"],
    ["NEO4J_URI", "bolt://sca-nk-neo4j.flycast:7687"],
    ["NEO4J_URI", "neo4j+s://abcd.databases.neo4j.io"],
    ["NEO4J_URI", "bolt+s://graph.example.com:7687"],
    ["DATABASE_URL", "postgresql://u:p@sca-nk-db.flycast:5432/conformance?connection_limit=5"],
    ["DATABASE_URL", "postgresql://u:p@postgres:5432/conformance"],
    ["DATABASE_URL", "postgresql://u:p@db.example.com:5432/c?sslmode=require&sslaccept=strict"],
  ] as const)("accepts %s=%s", (name, value) => expect(transportProblem(name, value, env)).toBeNull());

  it.each([
    ["VIDIMUS_URL", "http://sidecar.example.com", "plaintext http:"],
    ["VIDIMUS_URL", "x.awsapprunner.com", "not a URL with a scheme"], // what an App Runner service_url looks like
    ["VIDIMUS_URL", "ftp://sidecar.example.com", "expected one of"],
    ["VIDIMUS_OTLP_ENDPOINT", "http://otlp.example.com", "plaintext http:"],
    ["QDRANT_URL", "http://xyz.cloud.qdrant.io:6333", "plaintext http:"],
    ["QDRANT_URL", "http://[::ffff:8.8.8.8]:6333", "plaintext http:"],
    ["QDRANT_URL", "http://8.8.8.8:6333", "plaintext http:"],
    ["NEO4J_URI", "bolt://graph.example.com:7687", "plaintext bolt:"],
    ["NEO4J_URI", "neo4j://graph.example.com", "plaintext neo4j:"],
    ["NEO4J_URI", "neo4j+ssc://graph.example.com", "certificate is not verified"],
    ["DATABASE_URL", "postgresql://u:p@db.example.com:5432/c", "without sslmode=require"],
    ["DATABASE_URL", "postgresql://u:p@db.example.com:5432/c?sslmode=prefer", "without sslmode=require"],
    ["DATABASE_URL", "postgresql://u:p@db.example.com:5432/c?sslmode=require", "without sslaccept=strict"],
    ["DATABASE_URL", "mysql://u:p@db.example.com/c", "not postgresql:"],
  ] as const)("refuses %s=%s", (name, value, why) => expect(transportProblem(name, value, env)).toContain(why));

  it("never repeats a password or token carried by the URL", () => {
    const p = transportProblem("DATABASE_URL", "postgresql://user:hunter2-secret@db.example.com/c", env)!;
    expect(p).not.toContain("hunter2");
    expect(p).not.toContain("user:");
  });
  it("accepts plaintext to a public host only for a variable named in TRANSPORT_PLAINTEXT_ALLOWED", () => {
    const e = prod({ TRANSPORT_PLAINTEXT_ALLOWED: " QDRANT_URL ,NEO4J_URI" });
    expect(transportProblem("QDRANT_URL", "http://q.example.com", e)).toBeNull();
    expect(transportProblem("NEO4J_URI", "bolt://g.example.com", e)).toBeNull();
    expect(transportProblem("VIDIMUS_URL", "http://s.example.com", e)).not.toBeNull();
  });
  it("an unset variable is not this policy's problem", () => expect(transportProblem("QDRANT_URL", undefined, env)).toBeNull());
});

describe("enforcement", () => {
  afterEach(() => vi.restoreAllMocks());
  it("refuses nothing outside production (development and the integration tests use plaintext on 127.0.0.1)", () => {
    const env = { NODE_ENV: "development", VIDIMUS_URL: "http://sidecar.example.com", DATABASE_URL: "postgresql://u:p@db.example.com/c" };
    expect(transportProblems(env)).toEqual([]);
    expect(() => assertTransport("VIDIMUS_URL", env.VIDIMUS_URL, env)).not.toThrow();
  });
  it("assertTransport throws a TransportPolicyError naming the variable and the way out", () => {
    expect(() => assertTransport("VIDIMUS_URL", "http://sidecar.example.com", prod())).toThrow(TransportPolicyError);
    expect(() => assertTransport("VIDIMUS_URL", "http://sidecar.example.com", prod())).toThrow(/VIDIMUS_URL.*TRANSPORT_PLAINTEXT_ALLOWED/s);
  });
  it("the start-up check lists every problem at once", () => {
    const env = prod({ VIDIMUS_URL: "http://s.example.com", NEO4J_URI: "bolt://g.example.com", QDRANT_URL: "http://qdrant:6333" });
    expect(transportProblems(env)).toHaveLength(2);
    expect(() => assertTransportAll(env)).toThrow(/VIDIMUS_URL[\s\S]*NEO4J_URI/);
  });
  it("the Fly pilot configuration (ops/fly/app.fly.toml, deploy.sh) passes", () => {
    const env = prod({ VIDIMUS_URL: "http://sca-nk-sidecar.flycast", QDRANT_URL: "http://sca-nk-qdrant.flycast:6333", NEO4J_URI: "bolt://sca-nk-neo4j.flycast:7687",
      DATABASE_URL: "postgresql://postgres:pw@sca-nk-db.flycast:5432/conformance?connection_limit=5&connect_timeout=60" });
    expect(transportProblems(env)).toEqual([]);
  });
  it("the Docker Compose configuration (docker-compose.yml) passes", () => {
    const env = prod({ VIDIMUS_URL: "http://vidimus:4319", QDRANT_URL: "http://qdrant:6333", NEO4J_URI: "bolt://neo4j:7687",
      DATABASE_URL: "postgresql://postgres:pw@postgres:5432/conformance" });
    expect(transportProblems(env)).toEqual([]);
  });
  it("an accepted plaintext exception is logged at start-up", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    assertTransportAll(prod({ TRANSPORT_PLAINTEXT_ALLOWED: "QDRANT_URL", QDRANT_URL: "http://q.example.com" }));
    expect(warn.mock.calls.join()).toContain("QDRANT_URL");
  });
});

describe("the clients apply it before connecting", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });
  it("the sidecar client refuses a public plaintext VIDIMUS_URL in production, and sends nothing", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VIDIMUS_URL", "http://sidecar.example.com");
    vi.stubEnv("VIDIMUS_AUTH_TOKEN", "fixture-token-not-a-secret-0123456789");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const v = await import("../lib/clients/vidimus");
    await expect(v.verifyAttestation({})).rejects.toThrow(/VIDIMUS_URL uses plaintext http: to the public host sidecar\.example\.com/);
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
  it("the span emitter refuses a public plaintext endpoint in production without throwing", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { emitSpan } = await import("../lib/telemetry");
    const r = await emitSpan([], { endpoint: "http://otlp.example.com", token: "t" });
    expect(r).toMatchObject({ sent: false });
    expect(r.reason).toContain("plaintext");
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
  it("Neo4j and Qdrant refuse to build a client for a public plaintext address in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEO4J_URI", "bolt://graph.example.com:7687");
    vi.stubEnv("QDRANT_URL", "http://q.example.com:6333");
    const g = globalThis as { neo4j?: unknown };
    const saved = g.neo4j; delete g.neo4j;
    try {
      // matched by message: vi.resetModules gives these imports their own copy of the error class
      await expect(import("../lib/clients/neo4j").then((m) => m.driver())).rejects.toThrow(/NEO4J_URI uses plaintext bolt:/);
      await expect(import("../lib/clients/qdrant").then((m) => m.qdrant())).rejects.toThrow(/QDRANT_URL uses plaintext http:/);
    } finally { g.neo4j = saved; }
  });
});
