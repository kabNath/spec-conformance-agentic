// Populate Neo4j (clause graph) + Qdrant (fallback vectors) from a spec file.
// Usage: tsx scripts/ingest.ts <orgId> <standardId> <spec> <version> <release> <file.txt> [--prune] [--replace-shared]
// This is the step the vectorless navigator + vector fallback both depend on (lib/ingest.ts).
// --prune deletes the clauses of this standard that are not in the file. The clause graph is shared by every organisation
// that ingested the standard: only use it with a file that holds the WHOLE specification.
// --replace-shared allows changing text that another organisation already uses; without it such an ingestion is refused.
import { readFileSync } from "node:fs";
import { OpenAIEmbeddings } from "@langchain/openai";
import { ingestSpec } from "../lib/ingest";

async function main() {
  const [orgId, standardId, spec, version, release, file] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  if (!file) { console.error("usage: ingest.ts <orgId> <standardId> <spec> <version> <release> <file.txt> [--prune] [--replace-shared]"); process.exit(2); }
  const embedder = new OpenAIEmbeddings({
    apiKey: process.env.OPENROUTER_API_KEY,
    model: process.env.EMBEDDINGS_MODEL ?? "openai/text-embedding-3-small",
    configuration: { baseURL: "https://openrouter.ai/api/v1" },
  });
  const r = await ingestSpec({ orgId, standardId, spec, version, release, text: readFileSync(file, "utf8"),
    embed: (texts) => embedder.embedDocuments(texts), prune: process.argv.includes("--prune"),
    replaceShared: process.argv.includes("--replace-shared") });
  console.log(`Ingested ${r.clauses} clauses into Neo4j + Qdrant for ${spec} ${version}.`);
  if (r.stale.length) console.log(`${r.stale.length} clause(s) already stored for ${standardId} are not in this file ` +
    `(${r.stale.slice(0, 8).join(", ")}${r.stale.length > 8 ? ", …" : ""}): ${r.pruned ? "deleted" : "kept; pass --prune if the file is the whole specification"}.`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
