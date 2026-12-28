// Agreement statistics and item status from two validated human annotation files (and, once done, the adjudication file).
// Offline, deterministic (seeded bootstrap). Thresholds are PROPOSED until the owner confirms them.
//   npx tsx scripts/hv-report.ts <annotations-A.json> <annotations-B.json> [--adjudication <file>] [--set demo/extraction-set]
//                                [--json <report.json>] [--md <report.md>] [--reps 2000]
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { agreementReport, loadExtractionSet, reportMarkdown } from "../lib/human-validation";

const a = process.argv.slice(2);
const arg = (n: string) => (a.includes(n) ? a[a.indexOf(n) + 1] : undefined);
const files = a.filter((x, i) => !x.startsWith("--") && !(i > 0 && a[i - 1].startsWith("--")));
if (files.length !== 2) { console.error("usage: tsx scripts/hv-report.ts <A.json> <B.json> [--adjudication <file>] [--json <out>] [--md <out>]"); process.exit(2); }
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
try {
  const adj = arg("--adjudication");
  const r = agreementReport(loadExtractionSet(arg("--set") ?? "demo/extraction-set"), read(files[0]), read(files[1]), adj ? read(adj) : undefined, { reps: Number(arg("--reps") ?? 2000) });
  // The exact bytes the report was computed from, so a later edit of an input file is detectable.
  const inputs = [...files, ...(adj ? [adj] : [])].map((f) => ({ file: f.split("/").pop()!, sha256: createHash("sha256").update(readFileSync(f)).digest("hex") }));
  const md = reportMarkdown(r) + `\n## Input files\n\n${inputs.map((i) => `- \`${i.sha256}\`  ${i.file}`).join("\n")}\n`;
  const j = arg("--json"), m = arg("--md");
  if (j) writeFileSync(j, JSON.stringify({ ...r, inputs }, null, 2) + "\n");
  if (m) writeFileSync(m, md);
  console.log(md);
} catch (e) { console.error(String((e as Error).message ?? e)); process.exit(1); }
