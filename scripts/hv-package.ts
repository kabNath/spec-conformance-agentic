// Generates a BLANK annotation package for one human annotator (docs/HUMAN_VALIDATION_PROTOCOL.md). Offline, no network, no LLM.
//   npx tsx scripts/hv-package.ts --annotator <id> --seed <text> --out <dir> [--set demo/extraction-set]
// Writes into <dir>: package.json (items in seeded random order, set hash), form.html (self-contained offline form),
// worksheet.csv (spreadsheet alternative) and annotator.json (identity and declaration block for the CSV route).
// Nothing is pre-filled: every answer is empty.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { blankAnnotations, buildPackage, loadExtractionSet, packageToCsv } from "../lib/human-validation";
import { packageToHtml } from "../lib/human-validation-form";

const a = process.argv.slice(2);
const arg = (n: string) => (a.includes(n) ? a[a.indexOf(n) + 1] : undefined);
const annotator = arg("--annotator"), seed = arg("--seed"), out = arg("--out"), setDir = arg("--set") ?? "demo/extraction-set";
if (!annotator || !seed || !out) { console.error("usage: tsx scripts/hv-package.ts --annotator <id> --seed <text> --out <dir> [--set <dir>]"); process.exit(2); }
try {
  const set = loadExtractionSet(setDir);
  const pkg = buildPackage(set, annotator, seed, setDir);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
  writeFileSync(join(out, "form.html"), packageToHtml(pkg));
  writeFileSync(join(out, "worksheet.csv"), packageToCsv(pkg));
  const b = blankAnnotations(pkg);
  writeFileSync(join(out, "annotator.json"), JSON.stringify({ annotator: b.annotator, started_at: "", completed_at: "", minutes_spent: 0 }, null, 2) + "\n");
  console.log(`package ${pkg.package_id} for ${annotator}: ${pkg.section_a.length} section A items, ${pkg.section_b.length} section B items; set hash ${pkg.set.hash}`);
  console.log(`written to ${out}: package.json, form.html, worksheet.csv, annotator.json`);
} catch (e) { console.error(String((e as Error).message ?? e)); process.exit(1); }
