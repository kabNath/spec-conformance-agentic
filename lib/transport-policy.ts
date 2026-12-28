// Transport policy for outbound connections: in production, a connection that leaves the private network must use TLS.
//
// Covered: VIDIMUS_URL (signing sidecar), VIDIMUS_OTLP_ENDPOINT (span receiver), QDRANT_URL, NEO4J_URI, DATABASE_URL.
// The model provider (OpenRouter, chat and embeddings) and Cloudinary are not configurable here: their base URLs are fixed
// https in the code (lib/clients/openrouter.ts, lib/graph/nodes/retrieve.ts, scripts/ingest.ts) or in their SDK.
//
// What counts as private, where plaintext is accepted:
//   - loopback: localhost, 127.0.0.0/8, ::1;
//   - private addresses: 10/8, 172.16/12, 192.168/16, fc00::/7 (this includes Fly's 6PN range fdaa::/16);
//   - private names: `<app>.flycast` and `<app>.internal` (Fly private networking, 6PN: the traffic between Fly hosts goes
//     through WireGuard tunnels), and single-label names (`postgres`, `vidimus`: Docker Compose service names on the internal
//     network of docker-compose.yml).
// This is a judgement about the network, not a proof: a single-label name resolves through the host's DNS search list, and a
// private address is only as private as the network it is on. Anything else needs TLS, or an explicit opt-in naming the
// variable: TRANSPORT_PLAINTEXT_ALLOWED=QDRANT_URL,NEO4J_URI (production only; logged by the start-up check).
//
// TLS means a VERIFIED certificate. Neo4j's `+ssc` schemes and Postgres without `sslaccept=strict` encrypt without checking
// who answers, which a machine in the middle defeats; they are refused like plaintext for a public host.
//
// Outside production (NODE_ENV !== "production") nothing is refused: development and the integration tests use plaintext
// on 127.0.0.1.
// No Node built-in here: instrumentation.ts is also compiled for the edge runtime, where `node:net` does not exist.

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const IPV6 = /^[0-9a-f:.]+$/; // after URL parsing (the WHATWG parser has already validated and normalised an IPv6 literal)
const isIP = (h: string) => (IPV4.test(h) ? 4 : h.includes(":") && IPV6.test(h) ? 6 : 0);

export type TransportVar = "VIDIMUS_URL" | "VIDIMUS_OTLP_ENDPOINT" | "QDRANT_URL" | "NEO4J_URI" | "DATABASE_URL";
export const TRANSPORT_VARS: TransportVar[] = ["VIDIMUS_URL", "VIDIMUS_OTLP_ENDPOINT", "QDRANT_URL", "NEO4J_URI", "DATABASE_URL"];

type Env = Record<string, string | undefined>;

export type HostKind = "loopback" | "private" | "public";

function ipv4Kind(a: number[]): HostKind {
  if (a[0] === 127) return "loopback";
  if (a[0] === 10 || (a[0] === 172 && a[1] >= 16 && a[1] <= 31) || (a[0] === 192 && a[1] === 168)) return "private";
  return "public";
}

/** Where a host is, for the purpose of this policy. Unknown or malformed hosts are public. */
export function hostKind(rawHost: string): HostKind {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host) return "public";
  if (host === "localhost" || host.endsWith(".localhost")) return "loopback";
  const v = isIP(host);
  if (v === 4) return ipv4Kind(host.split(".").map(Number));
  if (v === 6) {
    if (host === "::1") return "loopback";
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(host);
    if (mapped) return ipv4Kind(mapped[1].split(".").map(Number));
    const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host); // the same, as the URL parser normalises it
    if (hex) { const a = parseInt(hex[1], 16), b = parseInt(hex[2], 16); return ipv4Kind([a >> 8, a & 255, b >> 8, b & 255]); }
    const first = parseInt(host.split(":")[0] || "0", 16);
    return (first & 0xfe00) === 0xfc00 ? "private" : "public"; // fc00::/7, unique local (Fly 6PN is fdaa::/16)
  }
  if (host.endsWith(".flycast") || host.endsWith(".internal")) return "private";
  if (/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(host)) return "private"; // single label: a service name on a local network
  return "public";
}

interface Scheme { tls: boolean; verified: boolean }
const SCHEMES: Record<"http" | "neo4j", Record<string, Scheme>> = {
  http: { "http:": { tls: false, verified: false }, "https:": { tls: true, verified: true } },
  neo4j: {
    "bolt:": { tls: false, verified: false }, "neo4j:": { tls: false, verified: false },
    "bolt+s:": { tls: true, verified: true }, "neo4j+s:": { tls: true, verified: true },
    "bolt+ssc:": { tls: true, verified: false }, "neo4j+ssc:": { tls: true, verified: false },
  },
};
const FAMILY: Record<TransportVar, "http" | "neo4j" | "postgres"> = {
  VIDIMUS_URL: "http", VIDIMUS_OTLP_ENDPOINT: "http", QDRANT_URL: "http", NEO4J_URI: "neo4j", DATABASE_URL: "postgres",
};

export const isProduction = (env: Env = process.env) => env.NODE_ENV === "production";

/** Variables for which the operator accepted plaintext to a public host (TRANSPORT_PLAINTEXT_ALLOWED, comma-separated). */
export function plaintextAllowed(env: Env = process.env): Set<string> {
  return new Set((env.TRANSPORT_PLAINTEXT_ALLOWED ?? "").split(",").map((s) => s.trim()).filter(Boolean));
}

/**
 * Why this value of `name` is refused in production, or null if it is acceptable. Pure: no network, no DNS. The message
 * names the variable, the scheme and the host, never the password or token a URL may carry.
 */
export function transportProblem(name: TransportVar, value: string | undefined, env: Env = process.env): string | null {
  if (!value) return null; // unset: the client that needs it fails on its own, with its own message
  let u: URL;
  try { u = new URL(value); } catch { return `${name} is not a URL with a scheme (for example https://host)`; }
  const family = FAMILY[name];
  const where = hostKind(u.hostname);
  const optIn = plaintextAllowed(env).has(name);

  if (family === "postgres") {
    if (u.protocol !== "postgresql:" && u.protocol !== "postgres:") return `${name} has the scheme ${u.protocol}, not postgresql:`;
    if (where !== "public" || optIn) return null;
    const mode = u.searchParams.get("sslmode"), accept = u.searchParams.get("sslaccept");
    if (mode !== "require") return `${name} points to the public host ${u.hostname} without sslmode=require: the connection may be plaintext`;
    if (accept !== "strict") return `${name} points to the public host ${u.hostname} with sslmode=require but without sslaccept=strict: Prisma then accepts any certificate`;
    return null;
  }

  const scheme = SCHEMES[family][u.protocol];
  if (!scheme) return `${name} has the scheme ${u.protocol}, expected one of ${Object.keys(SCHEMES[family]).join(" ")}`;
  if (where !== "public" || optIn || (scheme.tls && scheme.verified)) return null;
  return scheme.tls
    ? `${name} uses ${u.protocol} to the public host ${u.hostname}: encrypted, but the certificate is not verified`
    : `${name} uses plaintext ${u.protocol} to the public host ${u.hostname}`;
}

/** Every refused value in this environment; empty outside production. */
export function transportProblems(env: Env = process.env): string[] {
  if (!isProduction(env)) return [];
  return TRANSPORT_VARS.map((n) => transportProblem(n, env[n], env)).filter((p): p is string => !!p);
}

export class TransportPolicyError extends Error {
  constructor(message: string) { super(message); this.name = "TransportPolicyError"; }
}

const HINT = "Use TLS, a private address (Fly .flycast/.internal, a Docker service name, a private IP), or name the variable " +
  "in TRANSPORT_PLAINTEXT_ALLOWED to accept the risk explicitly (docs/SELF_HOSTING.md, \"Transport security\").";

/** Throw before a connection is opened if `name`'s value is refused. Called lazily by each client, never at module load. */
export function assertTransport(name: TransportVar, value: string | undefined, env: Env = process.env): void {
  if (!isProduction(env)) return;
  const p = transportProblem(name, value, env);
  if (p) throw new TransportPolicyError(`${p}. ${HINT}`);
}

/** The start-up check (instrumentation.ts, mcp/main.ts): every variable at once, so a deployment learns all its problems. */
export function assertTransportAll(env: Env = process.env): void {
  const problems = transportProblems(env);
  if (problems.length) throw new TransportPolicyError(`Refused outbound configuration (production):\n- ${problems.join("\n- ")}\n${HINT}`);
  const allowed = [...plaintextAllowed(env)];
  if (isProduction(env) && allowed.length) console.warn(`[transport] plaintext to a public host accepted for: ${allowed.join(", ")} (TRANSPORT_PLAINTEXT_ALLOWED)`);
}
