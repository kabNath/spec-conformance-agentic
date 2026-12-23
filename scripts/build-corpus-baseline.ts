// Record the clause-content baseline from the ingested corpus (lib/corpus-integrity.ts).
//
//   npx tsx --env-file=.env.local scripts/build-corpus-baseline.ts --standard ts38331 --out eval/baseline-ts38331.json
//   npx tsx scripts/build-corpus-baseline.ts --from clauses.json --out baseline.json   # from an export, no DB
//   npx tsx scripts/build-corpus-baseline.ts --verify baseline.json --standard ts38331 # compare, change nothing
//
// Then point the service at it:  CORPUS_BASELINE_FILE=/path/to/baseline.json
//
// WHAT A BASELINE IS. A digest per clause, taken from the corpus AS INGESTED, so that a later change to the
// text is detectable at the moment the clause is used as evidence. It is not a claim that the ingested text
// is correct: run this against a corpus you trust, right after ingesting it, or it certifies whatever is
// already there. The red-team cases PI-01, DM-03 and DM-04 are exactly the attacks this detects and the
// citation guards cannot (eval/BENCHMARK-V3.md §1.2).
//
// Reads only. It never writes to the database and never modifies an existing baseline file: --out refuses
// to overwrite, because silently replacing a commitment is the one thing a commitment must not allow.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { buildBaseline, clauseDigest, checkClauseIntegrity, summarizeIntegrity, type CorpusBaseline } from "../lib/corpus-integrity";

const a = process.argv.slice(2);
const arg = (n: string, d?: string) => (a.includes(n) ? a[a.indexOf(n) + 1] : d);
const standard = arg("--standard", "ts38331")!;
const fromFile = arg("--from");
const outPath = arg("--out");
const verifyPath = arg("--verify");

/** Every clause of a standard, as ingested. Kept in one place so --from and the DB path agree. */
async function readClauses(): Promise<{ id: string; text: string }[]> {
  if (fromFile) {
    const raw = JSON.parse(readFileSync(fromFile, "utf8")) as unknown;
    const rows = Array.isArray(raw) ? raw : (raw as { clauses?: unknown[] }).clauses;
    if (!Array.isArray(rows)) throw new Error(`${fromFile}: expected an array of {id,text} or {clauses:[...]}`);
    return rows.map((r) => {
      const o = r as { id?: string; clause?: string; text?: string };
      const id = o.id ?? o.clause;
      if (!id || typeof o.text !== "string") throw new Error(`${fromFile}: every row needs an id (or clause) and a text`);
      return { id, text: o.text };
    });
  }
  const { driver } = await import("../lib/clients/neo4j");
  const session = driver().session();
  try {
    const res = await session.run(
      "MATCH (c:Clause) WHERE c.standardId = $standard RETURN c.clause AS id, c.text AS text ORDER BY id",
      { standard },
    );
    return res.records.map((r) => ({ id: String(r.get("id")), text: String(r.get("text") ?? "") }));
  } finally {
    await session.close();
  }
}

(async () => {
  const clauses = await readClauses();
  if (!clauses.length) {
    console.error(`no clauses found for standard "${standard}". Nothing was written.`);
    process.exit(1);
  }
  const empty = clauses.filter((c) => !c.text.trim());
  if (empty.length) {
    console.error(
      `${empty.length} clause(s) have empty text (${empty.slice(0, 5).map((c) => c.id).join(", ")}${empty.length > 5 ? ", …" : ""}).\n` +
      `A digest of an empty clause commits to nothing. Fix the ingestion before recording a baseline.`,
    );
    process.exit(1);
  }

  if (verifyPath) {
    const baseline = JSON.parse(readFileSync(verifyPath, "utf8")) as CorpusBaseline;
    const results = clauses.map((c) => checkClauseIntegrity(c.id, c.text, baseline));
    const s = summarizeIntegrity(results);
    console.log(`${verifyPath} vs the corpus as ingested (${standard})`);
    console.log(`  clauses checked : ${s.total}`);
    console.log(`  verified        : ${s.verified}`);
    console.log(`  ALTERED         : ${s.altered.length}${s.altered.length ? "  " + s.altered.slice(0, 20).join(", ") : ""}`);
    console.log(`  not in baseline : ${s.unknown.length}${s.unknown.length ? "  " + s.unknown.slice(0, 20).join(", ") : ""}`);
    const missing = Object.keys(baseline.clauses).filter((id) => !clauses.some((c) => c.id === id));
    console.log(`  in baseline but GONE from the corpus: ${missing.length}${missing.length ? "  " + missing.slice(0, 20).join(", ") : ""}`);
    console.log(`  run claim       : ${s.claim}`);
    if (s.altered.length || missing.length) {
      console.log(`\nThe corpus no longer matches its baseline. Verdicts citing an altered clause are withheld\n` +
        `with reason clause_content_altered. Re-ingest from a trusted copy, or record a new baseline\n` +
        `deliberately after confirming the change is legitimate.`);
    }
    process.exit(s.altered.length || missing.length ? 1 : 0);
  }

  const baseline = buildBaseline(clauses, {
    source: fromFile ? `${fromFile} (standard ${standard})` : `neo4j Clause nodes, standard ${standard}`,
    recordedAt: new Date().toISOString(),
  });
  const summary = `${clauses.length} clauses, ${Object.keys(baseline.clauses).length} digests, ` +
    `shortest clause ${Math.min(...clauses.map((c) => c.text.length))} chars, longest ${Math.max(...clauses.map((c) => c.text.length))}`;

  if (!outPath) {
    console.log(`${summary}\n(no --out given, nothing written)`);
    for (const c of clauses.slice(0, 5)) console.log(`  ${c.id}  ${clauseDigest(c.text)}`);
    process.exit(0);
  }
  if (existsSync(outPath)) {
    console.error(
      `${outPath} already exists. This script will not overwrite a baseline: replacing a commitment in\n` +
      `place would make it unauditable. Write a new file, compare them, and retire the old one deliberately\n` +
      `(\`--verify ${outPath}\` says whether the corpus still matches it).`,
    );
    process.exit(1);
  }
  writeFileSync(outPath, JSON.stringify(baseline, null, 2) + "\n");
  console.log(`${summary}\nwrote ${outPath}\n\nSet CORPUS_BASELINE_FILE=${outPath} for the service to enforce it.`);
})().catch((e) => { console.error(String(e?.message ?? e)); process.exit(1); });
