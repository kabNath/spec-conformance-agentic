// OTLP/JSON emitter for the conformance pipeline (workstream 6).
//
// WHY NOT THE OTEL SDK. The Vidimus receiver accepts OTLP/JSON over HTTP, and
// that wire format is a POST with a JSON body. Pulling in @opentelemetry/sdk-node
// and its exporters adds roughly fifteen packages to produce the same request,
// and every one of them is a dependency that can read process.env in a service
// whose job is to be trustworthy. A direct emitter is ~100 lines, has no
// transitive dependencies, and can be tested against the real receiver.
//
// The trade is real and worth naming: no auto-instrumentation, no context
// propagation across async boundaries, no vendor exporters. Spans here are
// emitted explicitly. If the app later needs distributed tracing across
// services, the SDK is the right answer and this becomes its exporter config.
//
// THREE THINGS THIS MUST NOT LEAK, and each is enforced rather than documented:
//
//   Secrets. Attribute values are filtered against a deny list by KEY and
//   scanned for token-shaped values. A span that carries an API key into a
//   telemetry store has moved the secret somewhere with different access
//   controls and a longer retention.
//
//   Tenant identity. org_id is hashed, never emitted in the clear. A trace
//   store that holds raw tenant ids lets anyone with read access enumerate
//   customers.
//
//   Document content. Requirement text, citations and model output never
//   become attributes. They are the customer's document.

import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomBytes } from "node:crypto";
import { isProduction, transportProblem } from "./transport-policy";

export const TELEMETRY_SCHEMA = "spec-conformance.telemetry.v1";

/** Attribute keys that never leave this process, whatever their value. */
const DENIED_KEYS = [
  "authorization", "token", "api_key", "apikey", "secret", "password",
  "cookie", "set-cookie", "x-api-key", "credential", "private_key",
  "openrouter_api_key", "vidimus_auth_token",
];

/** Values that look like credentials regardless of their key. A 32+ character
 *  run of base64/hex with no spaces is not a span attribute anyone needs. */
const TOKEN_SHAPED = /^(?:[A-Za-z0-9+/=_-]{32,}|sk-[A-Za-z0-9-]{16,})$/;

/** Keys whose VALUES are document content, not metadata. */
const CONTENT_KEYS = [
  "requirement", "requirement_text", "citation", "citations", "quote",
  "evidence", "prose", "clause_text", "model_output", "completion", "prompt",
];

export interface SpanAttributes {
  [key: string]: string | number | boolean | undefined;
}

export interface RedactionReport {
  emitted: string[];
  droppedKeys: string[];
  droppedTokenShaped: string[];
  droppedContent: string[];
}

/** Filter attributes before they leave. Returns what was dropped and why, so a
 *  test can assert on it and an operator can see that filtering happened. */
export function redact(attrs: SpanAttributes): {
  safe: SpanAttributes;
  report: RedactionReport;
} {
  const safe: SpanAttributes = {};
  const report: RedactionReport = {
    emitted: [], droppedKeys: [], droppedTokenShaped: [], droppedContent: [],
  };
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined) continue;
    const lower = k.toLowerCase();
    if (DENIED_KEYS.some((d) => lower === d || lower.endsWith(`.${d}`) || lower.includes(d))) {
      report.droppedKeys.push(k);
      continue;
    }
    if (CONTENT_KEYS.some((c) => lower === c || lower.endsWith(`.${c}`))) {
      report.droppedContent.push(k);
      continue;
    }
    if (typeof v === "string" && TOKEN_SHAPED.test(v)) {
      report.droppedTokenShaped.push(k);
      continue;
    }
    safe[k] = v;
    report.emitted.push(k);
  }
  return { safe, report };
}

/** A trace id derived from the run id, so every span of a run correlates
 *  without threading a context object through the graph.
 *
 *  Derived, not random: a run that emits spans from several async branches
 *  must land in one trace, and a random id per branch would scatter them.
 *  16 bytes, as the OTLP spec requires. */
export const traceIdFor = (runId: string) =>
  createHash("sha256").update(`${TELEMETRY_SCHEMA}:${runId}`).digest("hex").slice(0, 32);

export const newSpanId = () => randomBytes(8).toString("hex");

export interface EmitSpan {
  runId: string;
  orgId: string;
  name: string;
  startedAt: number;          // epoch ms
  endedAt: number;
  attributes?: SpanAttributes;
  error?: string;
  spanId?: string;
  parentSpanId?: string;
}

const ns = (ms: number) => String(Math.round(ms * 1e6));

/** Build the OTLP/JSON payload for one span. Exported for tests: the shape is
 *  part of the contract with the receiver, and a change to it that the
 *  receiver rejects should fail here rather than in production. */
export function otlpPayload(span: EmitSpan): Record<string, unknown> {
  const { safe } = redact(span.attributes ?? {});
  const attributes = Object.entries({
    ...safe,
    // Tenant identity is hashed. A trace store holding raw org ids lets
    // anyone with read access enumerate customers.
    "tenant.id_sha256": createHash("sha256").update(span.orgId).digest("hex"),
    "conformance.run_id": span.runId,
    "telemetry.schema": TELEMETRY_SCHEMA,
  }).map(([key, value]) => ({
    key,
    value:
      typeof value === "number" ? { doubleValue: value }
      : typeof value === "boolean" ? { boolValue: value }
      : { stringValue: String(value) },
  }));

  return {
    resourceSpans: [{
      resource: {
        attributes: [
          { key: "service.name", value: { stringValue: "spec-conformance" } },
        ],
      },
      scopeSpans: [{
        scope: { name: TELEMETRY_SCHEMA },
        spans: [{
          traceId: traceIdFor(span.runId),
          spanId: span.spanId ?? newSpanId(),
          ...(span.parentSpanId ? { parentSpanId: span.parentSpanId } : {}),
          name: span.name,
          startTimeUnixNano: ns(span.startedAt),
          endTimeUnixNano: ns(span.endedAt),
          attributes,
          ...(span.error
            ? { status: { code: 2, message: span.error.slice(0, 200) } }
            : { status: { code: 1 } }),
        }],
      }],
    }],
  };
}

export interface EmitResult {
  sent: boolean;
  status?: number;
  reason?: string;
}

/** One request for several spans: the first payload, with the spans of the others added to it. */
function otlpBatch(spans: EmitSpan[]): Record<string, unknown> {
  type P = { resourceSpans: { scopeSpans: { spans: unknown[] }[] }[] };
  const [first, ...rest] = spans.map((s) => otlpPayload(s) as P);
  first.resourceSpans[0].scopeSpans[0].spans.push(...rest.map((p) => p.resourceSpans[0].scopeSpans[0].spans[0]));
  return first;
}

/**
 * Send one span, or all the spans of a run, to the Vidimus OTLP receiver.
 *
 * NEVER THROWS. Telemetry that can fail a request has turned observability
 * into an availability risk: a conformance run must not fail because a trace
 * store is down. The result says whether it went, and the caller logs rather
 * than retries -- a retry loop here would amplify an outage.
 */
export async function emitSpan(
  span: EmitSpan | EmitSpan[],
  opts: { endpoint?: string; token?: string; timeoutMs?: number } = {},
): Promise<EmitResult> {
  const endpoint = opts.endpoint ?? process.env.VIDIMUS_OTLP_ENDPOINT;
  if (!endpoint) return { sent: false, reason: "VIDIMUS_OTLP_ENDPOINT is unset" };

  const token = opts.token ?? process.env.VIDIMUS_OTLP_TOKEN;
  if (!token) {
    // The receiver requires a token unless explicitly opened. Emitting without
    // one produces a 401 per span; saying so once is more useful.
    return { sent: false, reason: "VIDIMUS_OTLP_TOKEN is unset" };
  }
  // The bearer token must not cross a public network in clear (lib/transport-policy.ts). Not thrown: telemetry never fails a run.
  const refused = isProduction() ? transportProblem("VIDIMUS_OTLP_ENDPOINT", endpoint) : null;
  if (refused) return { sent: false, reason: refused };
  const spans = Array.isArray(span) ? span : [span];
  if (!spans.length) return { sent: false, reason: "no span" };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 2000);
  try {
    const res = await fetch(`${endpoint.replace(/\/$/, "")}/v1/traces`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(otlpBatch(spans)),
      signal: controller.signal,
    });
    return { sent: res.ok, status: res.status,
             reason: res.ok ? undefined : `receiver returned ${res.status}` };
  } catch (e) {
    return { sent: false, reason: (e as Error).message };
  } finally {
    clearTimeout(timer);
  }
}

interface Batch { rootId: string; spans: EmitSpan[] }
const current = new AsyncLocalStorage<Batch>();

/**
 * Collect every span made inside `fn` and send them in ONE request at the end, whether it succeeds or throws.
 *
 * The receiver stores one trace per request: spans of the same trace sent separately replace each other, and only the last
 * one was left. The price is that a process killed in the middle of a run sends nothing.
 */
export async function tracedRun<T>(...a: Parameters<typeof traced<T>>): Promise<T> {
  const batch: Batch = { rootId: newSpanId(), spans: [] };
  try { return await current.run(batch, () => traced(...a)); }
  finally { warnOnce(await emitSpan(batch.spans.map((s, i) => (i === batch.spans.length - 1 ? { ...s, spanId: batch.rootId } : { ...s, parentSpanId: batch.rootId })))); }
}

function record(span: EmitSpan): void {
  const b = current.getStore();
  if (b) b.spans.push(span); else void emitSpan(span).then(warnOnce);
}

/** Time an operation and emit a span for it. Returns the operation's result
 *  unchanged, including by rethrowing: instrumentation must not alter control
 *  flow. */
export async function traced<T>(
  meta: { runId: string; orgId: string; name: string; attributes?: SpanAttributes },
  fn: () => Promise<T>,
  /** Attributes known only once the result is. */
  after?: (out: T) => SpanAttributes,
  /**
   * For operations that degrade instead of throwing: a short, fixed label (never a message) when the result is a failure in
   * all but name. The span is then marked as an error, and the result is still returned unchanged.
   */
  degraded?: (out: T) => string | undefined,
): Promise<T> {
  const startedAt = Date.now();
  try {
    const out = await fn();
    const error = degraded?.(out);
    record({ ...meta, attributes: { ...meta.attributes, ...after?.(out) }, startedAt, endedAt: Date.now(), ...(error ? { error } : {}) });
    return out;
  } catch (e) {
    // The class of the error, never its message: a JSON error quotes the reply it could not parse, which is document content.
    record({ ...meta, startedAt, endedAt: Date.now(), error: (e as Error)?.name ?? "Error" });
    throw e;
  }
}

let warned = false;
/** A configured receiver that refuses or cannot be reached is reported once per process, not once per span. */
function warnOnce(r: EmitResult): void {
  if (r.sent || warned || !process.env.VIDIMUS_OTLP_ENDPOINT) return;
  warned = true;
  console.warn(`[telemetry] spans are not being stored: ${r.reason}`);
}
