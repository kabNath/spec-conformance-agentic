// Is this corpus authorised, intact and readable? Reads local files only: no database, no provider, and never prints the text.
//   npx tsx scripts/corpus-check.ts corpus/corpus.json [--use evaluation]...     exit 1 if anything is refused
//   npx tsx scripts/corpus-check.ts --hash <file>                                the SHA-256 to put in the manifest
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { corpusQuality, manifestProblems, USES, useProblems, type CorpusManifest, type Use } from "../lib/corpus-manifest";

const a = process.argv.slice(2);
if (a[0] === "--hash" && a[1]) { console.log(createHash("sha256").update(readFileSync(a[1])).digest("hex")); process.exit(0); }
const uses = a.flatMap((x, i) => (a[i - 1] === "--use" ? [x as Use] : []));
const path = a.find((x, i) => !x.startsWith("--") && a[i - 1] !== "--use");
if (!path || uses.some((u) => !USES.includes(u))) { console.error(`usage: corpus-check.ts <corpus.json> [--use ${USES.join("|")}]...`); process.exit(2); }

const manifest = JSON.parse(readFileSync(path, "utf8")) as CorpusManifest;
const problems = manifestProblems(manifest);
if (problems.length) { console.error(problems.map((p) => `✗ ${p}`).join("\n")); process.exit(1); }
let refused = 0;
for (const d of manifest.documents) {
  const file = resolve(dirname(path), d.file);
  const why = existsSync(file) ? useProblems(d, readFileSync(file), uses.length ? uses : ["local_storage"], new Date().toISOString().slice(0, 10)) : ["the file is missing"];
  console.log(`${why.length ? "✗" : "✓"} ${d.spec} ${d.version} (${d.file})${why.map((w) => `\n    ${w}`).join("")}`);
  if (why.length) { refused++; continue; }
  if (/\.(txt|md)$/i.test(file)) console.log(JSON.stringify(corpusQuality(d, readFileSync(file, "utf8")), null, 2).replace(/^/gm, "    "));
}
if (!manifest.documents.length) { console.error("✗ the manifest lists no document"); refused++; }
process.exit(refused ? 1 : 0);
