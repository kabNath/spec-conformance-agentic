// Populate Neo4j (clause graph) + Qdrant (fallback vectors) from a spec file.
// Usage: tsx scripts/ingest.ts <orgId> <standardId> <spec> <version> <release> <file.txt> [--prune] [--replace-shared]
// This is the step the vectorless navigator + vector fallback both depend on (lib/ingest.ts).
// --prune deletes the clauses of this standard that are not in the file. The clause graph is shared by every organisation
// that ingested the standard: only use it with a file that holds the WHOLE specification.
// --corpus <corpus.json> refuses the ingestion unless that manifest authorises this very file (docs/CORPUS.md): ingesting sends the
// clause text to the embedding provider.
// --replace-shared allows changing text that another organisation already uses; without it such an ingestion is refused.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { manifestProblems, useProblems, type CorpusManifest } from "../lib/corpus-manifest";

/** Refuse, before anything is read by a provider, a file that the manifest does not authorise under this name and version. */
function requireAuthorised(manifestPath: string, file: string, id: { standardId: string; spec: string; version: string; release: string }) {
  const m = JSON.parse(readFileSync(manifestPath, "utf8")) as CorpusManifest;
  const d = manifestProblems(m).length ? undefined : m.documents.find((x) => resolve(dirname(manifestPath), x.file) === resolve(file));
  const why = manifestProblems(m).concat(!d ? [`${file} is not listed`] : [
    ...useProblems(d, readFileSync(file), ["local_storage", "external_processing"], new Date().toISOString().slice(0, 10)),
    ...(["standardId", "spec", "version", "release"] as const).filter((k) => d[k] !== id[k]).map((k) => `${k} is "${d[k]}" in the manifest, "${id[k]}" here`)]);
  if (why.length) { console.error(`refused by ${manifestPath}: nothing was sent or written\n  ${why.join("\n  ")}`); process.exit(1); }
}

async function main() {
  const argv = process.argv.slice(2), corpus = argv.includes("--corpus") ? argv[argv.indexOf("--corpus") + 1] : undefined;
  if (argv.includes("--corpus") && (!corpus || corpus.startsWith("--"))) { console.error("--corpus needs a file"); process.exit(2); }
  const [orgId, standardId, spec, version, release, file] = argv.filter((a, i) => !a.startsWith("--") && argv[i - 1] !== "--corpus");
  if (!file) { console.error("usage: ingest.ts <orgId> <standardId> <spec> <version> <release> <file.txt> [--corpus <corpus.json>] [--prune] [--replace-shared]"); process.exit(2); }
  if (corpus) requireAuthorised(corpus, file, { standardId, spec, version, release });
  else console.warn("no --corpus: nothing checked that this text may be stored, or sent to the embedding provider (docs/CORPUS.md)");
  const [{ OpenAIEmbeddings }, { ingestSpec }] = await Promise.all([import("@langchain/openai"), import("../lib/ingest")]);
  const embedder = new OpenAIEmbeddings({
    apiKey: process.env.OPENROUTER_API_KEY,
    model: process.env.EMBEDDINGS_MODEL ?? "openai/text-embedding-3-small",
    configuration: { baseURL: "https://openrouter.ai/api/v1" },
  });
  const r = await ingestSpec({ orgId, standardId, spec, version, release, text: readFileSync(file, "utf8"),
    embed: (texts) => embedder.embedDocuments(texts), prune: process.argv.includes("--prune"),
    replaceShared: process.argv.includes("--replace-shared") });
  console.log(`Ingested ${r.clauses} clauses into Neo4j + Qdrant for ${spec} ${version}.`);
  if (r.duplicates.length) console.warn(`WARNING: ${r.duplicates.length} clause number(s) appear on several heading lines (${r.duplicates.slice(0, 8).join(", ")}` +
    `${r.duplicates.length > 8 ? ", …" : ""}). The longest text was kept; check that the file has no table of contents and that nothing is missing.`);
  if (r.stale.length) console.log(`${r.stale.length} clause(s) already stored for ${standardId} are not in this file ` +
    `(${r.stale.slice(0, 8).join(", ")}${r.stale.length > 8 ? ", …" : ""}): ${r.pruned ? "deleted" : "kept; pass --prune if the file is the whole specification"}.`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
