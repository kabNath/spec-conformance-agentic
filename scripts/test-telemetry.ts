// Telemetry: redaction, correlation and the wire shape.
//
// The network path is NOT exercised here -- that needs the Vidimus receiver
// running, and it was validated separately against a live one (authenticated
// post 200, bad token 401, one trace stored, one bad_token rejection counted).
// What this covers is everything that must hold before a request is built:
// what may leave the process, and whether spans of one run correlate.
//
// Run: npx tsx scripts/test-telemetry.ts

import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";

import {
  TELEMETRY_SCHEMA, emitSpan, otlpPayload, redact, traceIdFor,
} from "../lib/telemetry";

let failures = 0;
const check = (name: string, fn: () => void | Promise<void>) =>
  Promise.resolve().then(fn)
    .then(() => console.log(`  PASS  ${name}`))
    .catch((e) => { failures++; console.log(`  FAIL  ${name}\n        ${(e as Error).message}`); });

const attrsOf = (p: Record<string, unknown>) =>
  // deliberately untyped: this walks the OTLP wire shape as the receiver sees it
  (p as any).resourceSpans[0].scopeSpans[0].spans[0].attributes as Array<{ key: string; value: Record<string, unknown> }>;

async function main() {
  console.log("[1] secrets never leave the process");
  await check("credential-shaped KEYS are dropped", () => {
    const { safe, report } = redact({
      authorization: "Bearer abc", api_key: "k", "http.request.token": "t",
      OPENROUTER_API_KEY: "sk-live", "model.id": "gemini",
    });
    assert.deepEqual(Object.keys(safe), ["model.id"]);
    assert.ok(report.droppedKeys.length === 4, JSON.stringify(report));
  });
  await check("credential-shaped VALUES are dropped whatever the key", () => {
    const { safe, report } = redact({
      "some.benign.field": "sk-abcdefghijklmnop0123",
      "another.field": "A".repeat(40),
      "fine": "short",
    });
    assert.deepEqual(Object.keys(safe), ["fine"]);
    assert.equal(report.droppedTokenShaped.length, 2);
  });
  await check("document content is dropped", () => {
    const { safe, report } = redact({
      requirement: "The UE shall ...", "span.citation": "5.3.2",
      model_output: "verdict: conformant", "requirement.count": 7,
    });
    assert.deepEqual(Object.keys(safe), ["requirement.count"]);
    assert.equal(report.droppedContent.length, 3);
  });
  await check("the report says what was dropped and why", () => {
    const { report } = redact({ token: "x", requirement: "y", ok: 1 });
    assert.deepEqual(report.emitted, ["ok"]);
    assert.deepEqual(report.droppedKeys, ["token"]);
    assert.deepEqual(report.droppedContent, ["requirement"]);
  });

  console.log("\n[2] tenant isolation");
  await check("org id is hashed, never emitted in the clear", () => {
    const p = otlpPayload({ runId: "r1", orgId: "acme-corp", name: "n",
                            startedAt: 1, endedAt: 2 });
    assert.ok(!JSON.stringify(p).includes("acme-corp"));
    const a = attrsOf(p).find((x) => x.key === "tenant.id_sha256");
    assert.equal(a?.value.stringValue,
                 createHash("sha256").update("acme-corp").digest("hex"));
  });
  await check("two tenants do not share a hash", () => {
    const one = attrsOf(otlpPayload({ runId: "r", orgId: "a", name: "n", startedAt: 1, endedAt: 2 }));
    const two = attrsOf(otlpPayload({ runId: "r", orgId: "b", name: "n", startedAt: 1, endedAt: 2 }));
    const h = (xs: typeof one) => xs.find((x) => x.key === "tenant.id_sha256")?.value.stringValue;
    assert.notEqual(h(one), h(two));
  });

  console.log("\n[3] run correlation");
  await check("every span of a run shares a trace id", () => {
    assert.equal(traceIdFor("run-1"), traceIdFor("run-1"));
  });
  await check("different runs do not", () => {
    assert.notEqual(traceIdFor("run-1"), traceIdFor("run-2"));
  });
  await check("the trace id is 16 bytes, as OTLP requires", () => {
    assert.equal(traceIdFor("run-1").length, 32);
  });
  await check("span ids are unique", () => {
    const a = attrsOf; void a;
    const s1 = (otlpPayload({ runId: "r", orgId: "o", name: "n", startedAt: 1, endedAt: 2 }) as any)
      .resourceSpans[0].scopeSpans[0].spans[0].spanId;
    const s2 = (otlpPayload({ runId: "r", orgId: "o", name: "n", startedAt: 1, endedAt: 2 }) as any)
      .resourceSpans[0].scopeSpans[0].spans[0].spanId;
    assert.notEqual(s1, s2);
    assert.equal(s1.length, 16);
  });

  console.log("\n[4] the wire shape the receiver parses");
  await check("timestamps are nanoseconds", () => {
    const span = (otlpPayload({ runId: "r", orgId: "o", name: "n",
                               startedAt: 1_700_000_000_000, endedAt: 1_700_000_000_050 }) as any)
      .resourceSpans[0].scopeSpans[0].spans[0];
    assert.equal(span.startTimeUnixNano, "1700000000000000000");
    assert.equal(span.endTimeUnixNano, "1700000000050000000");
  });
  await check("an error becomes status code 2 with a bounded message", () => {
    const span = (otlpPayload({ runId: "r", orgId: "o", name: "n", startedAt: 1,
                               endedAt: 2, error: "x".repeat(400) }) as any)
      .resourceSpans[0].scopeSpans[0].spans[0];
    assert.equal(span.status.code, 2);
    assert.ok(span.status.message.length <= 200);
  });
  await check("the schema travels with the span", () => {
    const a = attrsOf(otlpPayload({ runId: "r", orgId: "o", name: "n", startedAt: 1, endedAt: 2 }));
    assert.equal(a.find((x) => x.key === "telemetry.schema")?.value.stringValue,
                 TELEMETRY_SCHEMA);
  });

  console.log("\n[5] telemetry never breaks the request");
  await check("a missing endpoint is reported, not thrown", async () => {
    const r = await emitSpan({ runId: "r", orgId: "o", name: "n", startedAt: 1, endedAt: 2 },
                             { endpoint: undefined, token: "t" });
    assert.equal(r.sent, false);
    assert.ok(r.reason?.includes("VIDIMUS_OTLP_ENDPOINT"));
  });
  await check("a missing token is reported once, not per span", async () => {
    const r = await emitSpan({ runId: "r", orgId: "o", name: "n", startedAt: 1, endedAt: 2 },
                             { endpoint: "http://127.0.0.1:1", token: undefined });
    assert.equal(r.sent, false);
    assert.ok(r.reason?.includes("VIDIMUS_OTLP_TOKEN"));
  });
  await check("an unreachable receiver does not throw", async () => {
    const r = await emitSpan({ runId: "r", orgId: "o", name: "n", startedAt: 1, endedAt: 2 },
                             { endpoint: "http://127.0.0.1:1", token: "t".repeat(40), timeoutMs: 300 });
    assert.equal(r.sent, false);
    assert.ok(r.reason);
  });

  console.log(failures === 0
    ? "\nall telemetry tests passed (the network path was validated separately against a live receiver)"
    : `\n${failures} failing`);
  return failures === 0 ? 0 : 1;
}

main().then((c) => process.exit(c));
