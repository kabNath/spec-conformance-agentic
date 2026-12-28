// Validates a returned annotation file against the CURRENT extraction set (schema, completeness, annotator id, item ids and
// hashes, set hash, declaration). Offline. Exit 0 = valid, 1 = invalid, 2 = usage.
//   npx tsx scripts/hv-validate.ts <annotations.json> [--annotator <expected id>] [--set demo/extraction-set]
//   npx tsx scripts/hv-validate.ts --csv <worksheet.csv> --package <package.json> --annotator-file <annotator.json> [--write <annotations.json>]
import { readFileSync, writeFileSync } from "node:fs";
import { csvToAnnotations, loadExtractionSet, validateAnnotations, type Package } from "../lib/human-validation";

const a = process.argv.slice(2);
const arg = (n: string) => (a.includes(n) ? a[a.indexOf(n) + 1] : undefined);
const setDir = arg("--set") ?? "demo/extraction-set";
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
let input: unknown, label: string;
const csv = arg("--csv");
if (csv) {
  const pkgPath = arg("--package"), annPath = arg("--annotator-file");
  if (!pkgPath || !annPath) { console.error("--csv needs --package and --annotator-file"); process.exit(2); }
  input = csvToAnnotations(readFileSync(csv, "utf8"), read(pkgPath) as Package, read(annPath));
  label = csv;
  const w = arg("--write");
  if (w) { writeFileSync(w, JSON.stringify(input, null, 2) + "\n"); console.log(`converted ${csv} to ${w}`); }
} else {
  const file = a.find((x, i) => !x.startsWith("--") && !(i > 0 && a[i - 1].startsWith("--")));
  if (!file) { console.error("usage: tsx scripts/hv-validate.ts <annotations.json> [--annotator <id>] [--set <dir>]"); process.exit(2); }
  input = read(file); label = file;
}
const errors = validateAnnotations(loadExtractionSet(setDir), input, { expectedAnnotatorId: arg("--annotator") });
if (errors.length) { console.error(`${label}: INVALID (${errors.length} problem(s))`); for (const e of errors) console.error(`  - ${e}`); process.exit(1); }
console.log(`${label}: valid, complete, bound to the current extraction set`);
