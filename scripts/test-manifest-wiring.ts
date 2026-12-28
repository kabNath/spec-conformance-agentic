// Dual-manifest wiring: ordering, accounting and the failure modes.
//
// THESE ARE FIXTURES, NOT A RUN. The sidecar is replaced by an in-memory
// double and no model is called. What the test establishes is that the wiring
// commits before assessment, computes the root the sidecar will recompute, and
// reports a missing commitment as missing rather than as success. It
// establishes nothing about the application's behaviour against a live
// sidecar, a live model or a real document.
//
// Run: npx tsx scripts/test-manifest-wiring.ts

import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";

import {
  EXTRACTOR_VERSION, commitExpected, completeAndReconcile, merkleRoot,
  requirementId, sha256, type ManifestClient,
} from "../lib/graph/manifest";
import type { EvaluatedRequirement } from "../lib/conformance-contract";

let failures = 0;
function check(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => console.log(`  PASS  ${name}`))
    .catch((e) => {
      failures++;
      console.log(`  FAIL  ${name}\n        ${(e as Error).message}`);
    });
}

// --- the sidecar double ---------------------------------------------------
const store: {
  expected: Record<string, unknown>;
  completion: Record<string, unknown>;
  calls: string[];
  reconcile?: Record<string, unknown>;
} = { expected: {}, completion: {}, calls: [] };

function installDouble(
  opts: { failExpected?: boolean; failCompletion?: boolean } = {},
): ManifestClient {
  store.expected = {};
  store.completion = {};
  store.calls = [];
  const mod = {} as Record<string, unknown>;
  // NOTE: the double replaces the CLIENT, so it receives camelCase. The
  // snake_case conversion is the real client's job and is not under test here
  // -- an earlier version of this double read snake_case and reported three
  // false failures.
  mod.commitExpectedManifest = async (i: Record<string, unknown>) => {
    store.calls.push("expected");
    if (opts.failExpected) throw new Error("sidecar unreachable");
    const runId = i.runId as string;
    if (store.expected[runId]) {
      const same = JSON.stringify(store.expected[runId]) === JSON.stringify(i);
      if (!same) { const e = new Error("409 conflict"); throw e; }
      return { manifest: i, manifest_sha256: sha256(JSON.stringify(i)), created: false };
    }
    store.expected[runId] = i;
    return { manifest: i, manifest_sha256: sha256(JSON.stringify(i)), created: true };
  };
  mod.commitCompletionManifest = async (i: Record<string, unknown>) => {
    store.calls.push("completion");
    if (opts.failCompletion) throw new Error("sidecar unreachable");
    store.completion[i.runId as string] = i;
    return { manifest: i, created: true };
  };
  mod.reconcileRun = async (i: Record<string, unknown>) => {
    store.calls.push("reconcile");
    store.reconcile = i;
    const runId = i.runId as string;
    const exp = store.expected[runId] as { items: Array<[string, string]> } | undefined;
    const comp = store.completion[runId] as { verdictIds: string[]; merkleRoot: string } | undefined;
    if (!exp || !comp) return { complete: false, checks: [], note: "manifests missing" };
    const committed = exp.items.map(([id]) => id);
    const answered = new Set(comp.verdictIds);
    const missing = committed.filter((id) => !answered.has(id));
    const extra = comp.verdictIds.filter((id) => !committed.includes(id));
    const hashes = (i.verdictTextHashes ?? {}) as Record<string, string>;
    const substituted = exp.items
      .filter(([id, h]) => hashes[id] !== undefined && hashes[id] !== h)
      .map(([id]) => id);
    const checks = [
      { name: "every committed item answered", passed: missing.length === 0, detail: `${missing.length} missing`, ids: missing },
      { name: "no extra verdicts", passed: extra.length === 0, detail: `${extra.length} extra`, ids: extra },
      { name: "no text substitution", passed: substituted.length === 0, detail: `${substituted.length} substituted`, ids: substituted },
      { name: "merkle root matches", passed: comp.merkleRoot === i.recomputedMerkleRoot, detail: "", ids: [] },
    ];
    return { complete: checks.every((c) => c.passed), checks, note: "double" };
  };
  return mod as unknown as ManifestClient;
}

const REQS = [
  { requirement: "The UE shall support carrier aggregation.", section: "5.1" },
  { requirement: "The UE shall not exceed 23 dBm.", section: "5.2" },
  { requirement: "The gNB should provide fallback signalling.", section: "5.3" },
];

const row = (text: string, verdict: EvaluatedRequirement["verdict"]) =>
  ({ requirement: text, verdict, review: { required: false } } as unknown as EvaluatedRequirement);

const base = {
  runId: "run-1", orgId: "org-1", implDocText: "doc text",
  requirements: REQS,
  spec: { spec: "TS 38.331", version: "18.3.0", release: "Rel-18" },
  extractorConfig: { v: EXTRACTOR_VERSION },
};

async function main() {
  console.log("[1] identity and hashing");
  await check("a requirement id is derived from its text, not its position", () => {
    assert.equal(requirementId(REQS[0].requirement), requirementId(REQS[0].requirement));
    assert.notEqual(requirementId(REQS[0].requirement), requirementId(REQS[1].requirement));
  });
  await check("the merkle root uses RFC 6962 domain separation", () => {
    // A leaf is 0x00-prefixed. Without that prefix an interior node could be
    // presented as a leaf -- the second-preimage attack the prefix prevents.
    const one = merkleRoot(["a"]);
    const manual = createHash("sha256")
      .update(Buffer.concat([Buffer.from([0x00]), Buffer.from("a", "utf8")]))
      .digest("hex");
    assert.equal(one, manual);
  });
  await check("the root changes when the order changes", () => {
    assert.notEqual(merkleRoot(["a", "b"]), merkleRoot(["b", "a"]));
  });
  await check("an empty leaf set has a defined root", () => {
    assert.equal(merkleRoot([]), sha256(""));
  });

  console.log("\n[2] the commitment comes before assessment");
  const c1 = installDouble();
  const expected = await commitExpected(base, c1);
  await check("the expected manifest is committed", () => {
    assert.equal(expected.committed, true);
    assert.equal(expected.itemIds.length, 3);
    assert.deepEqual(store.calls, ["expected"]);
  });
  await check("an identical re-commit is a safe retry, not a conflict", async () => {
    const again = await commitExpected(base, c1);
    assert.equal(again.committed, true);
  });

  console.log("\n[3] a clean run reconciles");
  const c2 = installDouble();
  const exp2 = await commitExpected(base, c2);
  const clean = await completeAndReconcile(
    { runId: "run-1", rows: REQS.map((r) => row(r.requirement, "conformant")),
      startedAt: "2026-01-01T00:00:00Z", completedAt: "2026-01-01T00:05:00Z",
      calibrationVersion: "v1" },
    exp2, c2,
  );
  await check("reconciliation reports complete", () => {
    assert.equal(clean.reconciliation?.complete, true);
  });
  await check("the scope travels with the result", () => {
    const j = clean.scope.join(" ");
    assert.ok(j.includes("NOT evidence that any verdict is factually correct"));
    assert.ok(j.includes("found every requirement in the document"));
  });

  console.log("\n[4] the failure modes");
  const c3 = installDouble();
  const exp3 = await commitExpected(base, c3);
  const omitted = await completeAndReconcile(
    { runId: "run-1", rows: [row(REQS[0].requirement, "conformant"),
                             row(REQS[1].requirement, "gap")],
      startedAt: "a", completedAt: "b", calibrationVersion: "v1" },
    exp3, c3,
  );
  await check("an omitted requirement is caught", () => {
    const c = omitted.reconciliation?.checks.find((x) => x.name === "every committed item answered");
    assert.equal(c?.passed, false);
    assert.equal(omitted.reconciliation?.complete, false);
  });

  const c4 = installDouble();
  const exp4 = await commitExpected(base, c4);
  const substituted = await completeAndReconcile(
    { runId: "run-1",
      rows: [row(REQS[0].requirement, "conformant"), row(REQS[1].requirement, "gap"),
             row(REQS[2].requirement, "conformant")],
      startedAt: "a", completedAt: "b", calibrationVersion: "v1" },
    { ...exp4, itemIds: exp4.itemIds }, c4,
  );
  await check("a matching run passes the substitution check", () => {
    const c = substituted.reconciliation?.checks.find((x) => x.name === "no text substitution");
    assert.equal(c?.passed, true);
  });

  await check("a run that did not answer every item does not call itself complete", () => {
    // c4 replaced the store: run the omission again to read what was declared.
    return (async () => {
      const c = installDouble();
      const e = await commitExpected(base, c);
      await completeAndReconcile({ runId: "run-1", rows: [row(REQS[0].requirement, "gap")],
        startedAt: "a", completedAt: "b", calibrationVersion: "v1" }, e, c);
      const sent = store.completion["run-1"] as Record<string, unknown>;
      assert.equal(sent.status, "partial");
      assert.equal(sent.committedCount, 3);
      assert.deepEqual(sent.verdictIds, [e.itemIds[0]]);
    })();
  });
  await check("assessment is dated from the commitment, not from the start of extraction", async () => {
    const c = installDouble();
    const before = Date.now();
    const e = await commitExpected(base, c);
    await completeAndReconcile({ runId: "run-1", rows: REQS.map((r) => row(r.requirement, "gap")),
      startedAt: "2020-01-01T00:00:00Z", completedAt: new Date().toISOString(), calibrationVersion: "v1" }, e, c);
    const started = Date.parse((store.completion["run-1"] as { startedAt: string }).startedAt);
    assert.ok(started >= before, "startedAt precedes the commitment");
  });
  await check("abstentions are counted by item, even when a requirement appears twice", async () => {
    const c = installDouble();
    const e = await commitExpected({ ...base, requirements: [REQS[0], REQS[0], REQS[1]] }, c);
    const run = (second: EvaluatedRequirement["verdict"]) => completeAndReconcile({ runId: "run-1",
      rows: [row(REQS[0].requirement, "insufficient_evidence"), row(REQS[0].requirement, second), row(REQS[1].requirement, "gap")],
      startedAt: "a", completedAt: "b", calibrationVersion: "v1" }, e, c);
    await run("insufficient_evidence");
    const first = store.completion["run-1"] as { abstentionCount: number; merkleRoot: string };
    assert.equal(first.abstentionCount, 1);
    assert.deepEqual(store.reconcile?.abstainedIds, [e.itemIds[0]]);
    await run("conformant");
    const second = store.completion["run-1"] as { merkleRoot: string };
    assert.notEqual(first.merkleRoot, second.merkleRoot, "a differing verdict on the duplicate is not in the root");
  });

  console.log("\n[5] degradation is reported, not hidden");
  const c5 = installDouble({ failExpected: true });
  const noCommit = await commitExpected(base, c5);
  await check("a failed commitment does not stop the run", () => {
    assert.equal(noCommit.committed, false);
    assert.ok(noCommit.unavailable?.includes("NO completeness claim"));
  });
  const unreconciled = await completeAndReconcile(
    { runId: "run-1", rows: [], startedAt: "a", completedAt: "b", calibrationVersion: "v1" },
    noCommit, c5,
  );
  await check("no reconciliation is faked when there was no commitment", () => {
    assert.equal(unreconciled.reconciliation, undefined);
    assert.ok(unreconciled.scope.some((s) => s.includes("NO RECONCILIATION WAS PERFORMED")));
    assert.ok(unreconciled.scope.some((s) => s.includes("unknown rather than confirmed")));
  });

  const c6 = installDouble({ failCompletion: true });
  const exp5 = await commitExpected(base, c6);
  const noCompletion = await completeAndReconcile(
    { runId: "run-1", rows: REQS.map((r) => row(r.requirement, "conformant")),
      startedAt: "a", completedAt: "b", calibrationVersion: "v1" },
    exp5, c6,
  );
  await check("a failed completion says the run is reconcilable later", () => {
    assert.equal(noCompletion.completion?.committed, false);
    assert.ok(noCompletion.completion?.unavailable?.includes("RECONCILABLE LATER"));
  });

  console.log("\n[6] duplicate requirement texts");
  const c7 = installDouble();
  const dup = await commitExpected({
    ...base,
    requirements: [REQS[0], REQS[0], REQS[1]],
  }, c7);
  await check("identical texts collapse to one committed item", () => {
    // Two identical texts share an id; committing both would make one verdict
    // answer two committed items.
    assert.equal(dup.itemIds.length, 2);
    assert.equal(new Set(dup.itemIds).size, 2);
  });

  console.log(
    failures === 0
      ? "\nall manifest wiring tests passed (fixtures: no sidecar, no model, no document)"
      : `\n${failures} failing`,
  );
  return failures === 0 ? 0 : 1;
}

main().then((c) => process.exit(c));
