// Human validation of demo/extraction-set/ (docs/HUMAN_VALIDATION_PROTOCOL.md).
// Pure functions, offline: build blank annotation packages, validate returned annotations, compute agreement.
// Nothing here produces a label. Labels come only from the human annotators named in the returned files.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export const PROTOCOL_VERSION = "hv-protocol-v1";
export const PACKAGE_FORMAT = "hv-package-v1";
export const RETURN_FORMAT = "hv-annotations-v1";
export const ADJUDICATION_FORMAT = "hv-adjudication-v1";

// ---------- the extraction set ----------

export type ExpectedRequirement = { id: string; source_sentence: number; text: string };
export type ExpectedDoc = {
  id: string; document: string; sentences: string[]; requirements: ExpectedRequirement[]; non_requirement_sentences: number[];
};
export type SetFile = { name: string; sha256: string };
export type ExtractionSet = { files: SetFile[]; setHash: string; docs: (ExpectedDoc & { documentText: string })[] };

const sha256 = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");

/** Hash of the set: sha256 of the `sha256sum`-style manifest of the data files (doc-*.txt, doc-*.expected.json), sorted by name
 *  in byte order. Reproducible by hand:
 *  cd demo/extraction-set && sha256sum doc-*.txt doc-*.expected.json | LC_ALL=C sort -k2 | sha256sum */
export function setHashOf(files: SetFile[]): string {
  return sha256([...files].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)).map((f) => `${f.sha256}  ${f.name}\n`).join(""));
}

export function loadExtractionSet(dir: string): ExtractionSet {
  const names = readdirSync(dir).filter((f) => /^doc-\d+\.(txt|expected\.json)$/.test(f)).sort();
  const files = names.map((name) => ({ name, sha256: sha256(readFileSync(join(dir, name))) }));
  const docs = names.filter((n) => n.endsWith(".expected.json")).map((n) => {
    const d = JSON.parse(readFileSync(join(dir, n), "utf8")) as ExpectedDoc;
    return { ...d, documentText: readFileSync(join(dir, d.document), "utf8") };
  });
  return { files, setHash: setHashOf(files), docs };
}

// ---------- items and questions ----------

export type ItemKind = "requirement" | "non_requirement_sentence" | "document";
export type Item = {
  item_id: string; kind: ItemKind; hash: string; doc_id: string;
  requirement_text?: string; source_sentence?: number; sentence_text?: string;
};

export const YES_NO = ["yes", "no", "unsure"] as const;
export const MODALITY_JUDGEMENT = ["correct", "incorrect", "unsure"] as const;
export const MODALITIES = ["shall", "shall not", "should", "should not", "may", "not normative"] as const;

/** Questions per item kind. Each answer is categorical; "unsure" is an explicit answer, never a default. */
export const QUESTIONS: Record<ItemKind, { key: string; options: readonly string[]; prompt: string }[]> = {
  requirement: [
    { key: "is_requirement", options: YES_NO, prompt: "Does the source sentence state this as a requirement on the implementation (behaviour a conformance check could verify), rather than background, history or marketing?" },
    { key: "faithful", options: YES_NO, prompt: "Is the requirement text faithful to the source sentence: nothing added, dropped or changed in meaning (condition, trigger, object, timing)?" },
    { key: "modality", options: MODALITY_JUDGEMENT, prompt: "Is the modality of the requirement text (shall / shall not / should / may) the one the source sentence supports?" },
    { key: "source_correct", options: YES_NO, prompt: "Is the cited source sentence the sentence this requirement comes from?" },
    { key: "atomic", options: YES_NO, prompt: "Is the requirement atomic: exactly one verifiable action or prohibition (its condition may be repeated from a compound sentence)?" },
  ],
  non_requirement_sentence: [
    { key: "states_requirement", options: YES_NO, prompt: "Does this sentence state any requirement on the implementation?" },
  ],
  document: [
    { key: "missing", options: YES_NO, prompt: "Is any requirement stated in this document missing from the list shown?" },
  ],
};

const itemHash = (parts: unknown[]) => sha256(JSON.stringify(parts));

export function itemsOf(set: ExtractionSet): Item[] {
  const out: Item[] = [];
  for (const d of set.docs) {
    for (const r of d.requirements) {
      const sentence = d.sentences[r.source_sentence - 1];
      out.push({ item_id: `${d.id}/${r.id}`, kind: "requirement", doc_id: d.id, requirement_text: r.text, source_sentence: r.source_sentence,
        sentence_text: sentence, hash: itemHash(["requirement", d.id, r.id, r.text, r.source_sentence, sentence]) });
    }
    for (const n of d.non_requirement_sentences) {
      const sentence = d.sentences[n - 1];
      out.push({ item_id: `${d.id}/s${n}`, kind: "non_requirement_sentence", doc_id: d.id, source_sentence: n, sentence_text: sentence,
        hash: itemHash(["non_requirement_sentence", d.id, n, sentence]) });
    }
    out.push({ item_id: d.id, kind: "document", doc_id: d.id,
      hash: itemHash(["document", d.id, d.documentText, d.requirements.map((r) => [r.id, r.source_sentence, r.text])]) });
  }
  return out;
}

// ---------- seeded randomness ----------

/** Deterministic PRNG (mulberry32) seeded from a string through sha256. */
export function prng(seed: string): () => number {
  let a = parseInt(sha256(seed).slice(0, 8), 16) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(xs: readonly T[], rand: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// ---------- packages ----------

export const ANNOTATOR_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{1,63}$/;
/** Guardrail only (it proves nothing): an identifier that names a model or a bot is refused. */
export const MACHINE_ID = /(claude|gpt|gemini|llama|mistral|llm|openai|anthropic|copilot|chatbot|\bbot\b|[-_.]bot\b|^ai[-_.]|[-_.]ai$|model)/i;

export type Package = {
  format: typeof PACKAGE_FORMAT; protocol_version: string; package_id: string;
  set: { path: string; hash: string; files: SetFile[] };
  annotator_id: string; seed: string;
  documents: { id: string; text: string; sentences: string[] }[];
  /** Section A: requirement and non-requirement-sentence items, shuffled together. */
  section_a: Item[];
  /** Section B: one completeness item per document, shuffled; shown with that document's full expected list. */
  section_b: (Item & { listed_requirements: { source_sentence: number; text: string }[] })[];
};

export const packageIdOf = (setHash: string, annotatorId: string, seed: string) => sha256(`${setHash}\n${annotatorId}\n${seed}`).slice(0, 16);

export function buildPackage(set: ExtractionSet, annotatorId: string, seed: string, setPath = "demo/extraction-set"): Package {
  if (!ANNOTATOR_ID.test(annotatorId)) throw new Error(`annotator id must match ${ANNOTATOR_ID}`);
  if (MACHINE_ID.test(annotatorId)) throw new Error("annotator id names a model or a bot; AI labels never count as human validation");
  if (!seed) throw new Error("seed is required");
  const rand = prng(`${seed}\n${annotatorId}`);
  const items = itemsOf(set);
  const byDoc = new Map(set.docs.map((d) => [d.id, d]));
  return {
    format: PACKAGE_FORMAT, protocol_version: PROTOCOL_VERSION, package_id: packageIdOf(set.setHash, annotatorId, seed),
    set: { path: setPath, hash: set.setHash, files: set.files }, annotator_id: annotatorId, seed,
    documents: shuffle(set.docs, rand).map((d) => ({ id: d.id, text: d.documentText, sentences: d.sentences })),
    section_a: shuffle(items.filter((i) => i.kind !== "document"), rand),
    section_b: shuffle(items.filter((i) => i.kind === "document"), rand).map((i) => ({
      ...i, listed_requirements: byDoc.get(i.doc_id)!.requirements.map((r) => ({ source_sentence: r.source_sentence, text: r.text })),
    })),
  };
}

// ---------- returned annotations ----------

export type Label = {
  item_id: string; hash: string;
  is_requirement?: string | null; faithful?: string | null; modality?: string | null; modality_expected?: string | null;
  source_correct?: string | null; atomic?: string | null; states_requirement?: string | null;
  missing?: string | null; missing_requirements?: { source_sentence: number; text: string }[];
  comment?: string;
};
export const DECLARATION_KEYS = ["not_author_of_set", "worked_independently", "no_ai_assistance_for_labels", "no_model_output_seen", "read_protocol"] as const;
export type Annotations = {
  format: typeof RETURN_FORMAT; protocol_version: string; package_id: string; set_hash: string; seed: string;
  annotator: { id: string; qualification: string; declaration: Record<(typeof DECLARATION_KEYS)[number], boolean> };
  started_at: string; completed_at: string; minutes_spent: number;
  labels: Label[];
};

/** A blank return file for a package: every answer null. The form and the CSV converter fill it; nothing else does. */
export function blankAnnotations(pkg: Package): Annotations {
  const blank = (i: Item): Label => {
    const l: Label = { item_id: i.item_id, hash: i.hash, comment: "" };
    for (const q of QUESTIONS[i.kind]) (l as Record<string, unknown>)[q.key] = null;
    if (i.kind === "requirement") l.modality_expected = null;
    if (i.kind === "document") l.missing_requirements = [];
    return l;
  };
  return {
    format: RETURN_FORMAT, protocol_version: pkg.protocol_version, package_id: pkg.package_id, set_hash: pkg.set.hash, seed: pkg.seed,
    annotator: { id: pkg.annotator_id, qualification: "", declaration: Object.fromEntries(DECLARATION_KEYS.map((k) => [k, false])) as Annotations["annotator"]["declaration"] },
    started_at: "", completed_at: "", minutes_spent: 0,
    labels: [...pkg.section_a, ...pkg.section_b].map(blank),
  };
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/** Validates a returned file against the CURRENT set. Errors make the file unusable; the list is exhaustive, not first-error. */
export function validateAnnotations(set: ExtractionSet, input: unknown, opts: { expectedAnnotatorId?: string } = {}): string[] {
  const e: string[] = [];
  if (!input || typeof input !== "object") return ["not a JSON object"];
  const a = input as Partial<Annotations>;
  if (a.format !== RETURN_FORMAT) e.push(`format must be ${RETURN_FORMAT}`);
  if (a.protocol_version !== PROTOCOL_VERSION) e.push(`protocol_version must be ${PROTOCOL_VERSION}`);
  if (a.set_hash !== set.setHash) e.push(`set_hash ${String(a.set_hash)} does not match the current extraction set ${set.setHash}: the set changed after the package was made`);
  const id = a.annotator?.id;
  if (typeof id !== "string" || !ANNOTATOR_ID.test(id)) e.push("annotator.id is missing or malformed");
  else {
    if (MACHINE_ID.test(id)) e.push("annotator.id names a model or a bot: AI labels never count as human validation");
    if (opts.expectedAnnotatorId && id !== opts.expectedAnnotatorId) e.push(`annotator.id ${id} is not the expected ${opts.expectedAnnotatorId}`);
    if (typeof a.seed !== "string" || !a.seed) e.push("seed is missing");
    else if (a.package_id !== packageIdOf(set.setHash, id, a.seed)) e.push("package_id does not match set hash, annotator id and seed");
  }
  if (typeof a.annotator?.qualification !== "string" || a.annotator.qualification.trim().length < 3) e.push("annotator.qualification is empty");
  for (const k of DECLARATION_KEYS) if (a.annotator?.declaration?.[k] !== true) e.push(`declaration ${k} is not confirmed`);
  if (typeof a.started_at !== "string" || !ISO.test(a.started_at)) e.push("started_at is not an ISO 8601 date-time");
  if (typeof a.completed_at !== "string" || !ISO.test(a.completed_at)) e.push("completed_at is not an ISO 8601 date-time");
  else if (typeof a.started_at === "string" && ISO.test(a.started_at) && Date.parse(a.completed_at) < Date.parse(a.started_at)) e.push("completed_at is before started_at");
  if (typeof a.minutes_spent !== "number" || !(a.minutes_spent > 0)) e.push("minutes_spent must be a positive number");
  if (!Array.isArray(a.labels)) return [...e, "labels is not an array"];

  const items = new Map(itemsOf(set).map((i) => [i.item_id, i]));
  const seen = new Set<string>();
  for (const [n, l] of a.labels.entries()) {
    const where = `labels[${n}]`;
    if (!l || typeof l !== "object" || typeof l.item_id !== "string") { e.push(`${where} has no item_id`); continue; }
    const item = items.get(l.item_id);
    if (!item) { e.push(`${where}: unknown item ${l.item_id}`); continue; }
    if (seen.has(l.item_id)) { e.push(`${where}: item ${l.item_id} is labelled twice`); continue; }
    seen.add(l.item_id);
    if (l.hash !== item.hash) e.push(`${l.item_id}: hash does not match the current item (its text or source changed)`);
    const rec = l as Record<string, unknown>;
    for (const q of QUESTIONS[item.kind]) {
      const v = rec[q.key];
      if (v === null || v === undefined || v === "") e.push(`${l.item_id}: ${q.key} is not answered`);
      else if (!q.options.includes(v as string)) e.push(`${l.item_id}: ${q.key} = ${JSON.stringify(v)} is not one of ${q.options.join(", ")}`);
    }
    const allowed = new Set(["item_id", "hash", "comment", ...QUESTIONS[item.kind].map((q) => q.key),
      ...(item.kind === "requirement" ? ["modality_expected"] : []), ...(item.kind === "document" ? ["missing_requirements"] : [])]);
    for (const k of Object.keys(rec)) if (!allowed.has(k)) e.push(`${l.item_id}: field ${k} does not belong to a ${item.kind} item`);
    if (rec.comment !== undefined && typeof rec.comment !== "string") e.push(`${l.item_id}: comment must be text`);
    if (item.kind === "requirement") {
      const me = l.modality_expected;
      if (l.modality === "incorrect" && !MODALITIES.includes(me as never)) e.push(`${l.item_id}: modality is incorrect, so modality_expected must be one of ${MODALITIES.join(", ")}`);
      if (l.modality !== "incorrect" && me !== null && me !== undefined && me !== "") e.push(`${l.item_id}: modality_expected is given but modality is not "incorrect"`);
    }
    if (item.kind === "document") {
      const doc = set.docs.find((d) => d.id === item.doc_id)!;
      const mr = l.missing_requirements;
      if (!Array.isArray(mr)) e.push(`${l.item_id}: missing_requirements must be a list`);
      else {
        if (l.missing === "yes" && mr.length === 0) e.push(`${l.item_id}: missing is "yes" but no missing requirement is written`);
        if (l.missing === "no" && mr.length > 0) e.push(`${l.item_id}: missing is "no" but missing requirements are written`);
        for (const m of mr) {
          if (!m || typeof m.text !== "string" || !m.text.trim()) e.push(`${l.item_id}: a missing requirement has no text`);
          if (!m || !Number.isInteger(m.source_sentence) || m.source_sentence < 1 || m.source_sentence > doc.sentences.length) e.push(`${l.item_id}: a missing requirement has no valid source_sentence (1-${doc.sentences.length})`);
        }
      }
    }
  }
  for (const idx of items.keys()) if (!seen.has(idx)) e.push(`item ${idx} has no label`);
  return e;
}

// ---------- CSV (work sheet alternative to the HTML form) ----------

export const CSV_COLUMNS = ["order", "section", "item_id", "item_hash", "kind", "doc_id", "source_sentence", "sentence_text", "requirement_text", "listed_requirements",
  "is_requirement", "faithful", "modality", "modality_expected", "source_correct", "atomic", "states_requirement", "missing", "missing_requirements", "comment"] as const;
const ANSWER_COLUMNS = ["is_requirement", "faithful", "modality", "modality_expected", "source_correct", "atomic", "states_requirement", "missing"] as const;

const csvCell = (v: unknown) => { const s = v === undefined || v === null ? "" : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export function packageToCsv(pkg: Package): string {
  const docText = new Map(pkg.documents.map((d) => [d.id, d.text.trim()]));
  const rows: string[][] = [[...CSV_COLUMNS]];
  let order = 0;
  for (const i of pkg.section_a) rows.push([String(++order), "A", i.item_id, i.hash, i.kind, i.doc_id, String(i.source_sentence ?? ""), i.sentence_text ?? "", i.requirement_text ?? "", "", "", "", "", "", "", "", "", "", "", ""]);
  for (const i of pkg.section_b) rows.push([String(++order), "B", i.item_id, i.hash, i.kind, i.doc_id, "", docText.get(i.doc_id) ?? "", "",
    i.listed_requirements.map((r) => `${r.source_sentence}: ${r.text}`).join("\n"), "", "", "", "", "", "", "", "", "", ""]);
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ""; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c !== ""));
}

/** Turns a filled CSV work sheet plus the annotator block (identity, declaration, times) into a return file. It copies answers;
 *  it never invents one (an empty cell stays null and the validator reports it). "missing_requirements" cells: "2: text | 4: text". */
export function csvToAnnotations(csv: string, pkg: Package, annotator: Pick<Annotations, "annotator" | "started_at" | "completed_at" | "minutes_spent">): Annotations {
  const rows = parseCsv(csv);
  const head = rows[0] ?? [];
  const col = (r: string[], k: string) => { const j = head.indexOf(k); return j < 0 ? "" : (r[j] ?? "").trim(); };
  const out = blankAnnotations(pkg);
  Object.assign(out, annotator);
  const byId = new Map(out.labels.map((l) => [l.item_id, l]));
  for (const r of rows.slice(1)) {
    const l = byId.get(col(r, "item_id"));
    if (!l) continue;
    l.hash = col(r, "item_hash"); // copied as returned, so the validator sees an edited or stale row
    const rec = l as Record<string, unknown>;
    for (const k of ANSWER_COLUMNS) if (k in rec) { const v = col(r, k).toLowerCase(); rec[k] = v === "" ? null : v; }
    if ("missing_requirements" in rec) rec.missing_requirements = col(r, "missing_requirements").split("|").map((s) => s.trim()).filter(Boolean)
      .map((s) => { const m = /^(\d+)\s*:\s*([\s\S]*)$/.exec(s); return m ? { source_sentence: Number(m[1]), text: m[2].trim() } : { source_sentence: 0, text: s }; });
    l.comment = col(r, "comment");
  }
  return out;
}

// ---------- agreement statistics ----------

export type Kappa = { n: number; po: number; pe: number; kappa: number | null; categories: Record<string, [number, number]> };

/** Cohen's kappa for two raters over the same items. kappa is null when chance agreement is 1 (both raters used one single,
 *  identical category): it is undefined, not perfect. */
export function cohenKappa(a: readonly string[], b: readonly string[]): Kappa {
  if (a.length !== b.length) throw new Error("raters must label the same items");
  const n = a.length;
  const cats = [...new Set([...a, ...b])].sort();
  const categories: Record<string, [number, number]> = Object.fromEntries(cats.map((c) => [c, [0, 0]]));
  let agree = 0;
  for (let i = 0; i < n; i++) { categories[a[i]][0]++; categories[b[i]][1]++; if (a[i] === b[i]) agree++; }
  if (n === 0) return { n, po: NaN, pe: NaN, kappa: null, categories };
  const po = agree / n;
  const pe = cats.reduce((s, c) => s + (categories[c][0] / n) * (categories[c][1] / n), 0);
  return { n, po, pe, kappa: pe >= 1 ? null : (po - pe) / (1 - pe), categories };
}

/** Simple large-sample 95 % interval: SE = sqrt(po (1 - po) / (n (1 - pe)^2)) (Cohen 1960). Clipped to [-1, 1]. */
export function kappaAnalyticCi(k: Kappa, z = 1.959964): [number, number] | null {
  if (k.kappa === null || k.n === 0) return null;
  const se = Math.sqrt((k.po * (1 - k.po)) / (k.n * (1 - k.pe) ** 2));
  return [Math.max(-1, k.kappa - z * se), Math.min(1, k.kappa + z * se)];
}

/** Percentile bootstrap 95 % interval over items, seeded (reproducible). Resamples whose kappa is undefined are counted and left out. */
export function kappaBootstrapCi(a: readonly string[], b: readonly string[], reps = 2000, seed = "hv-bootstrap"): { ci: [number, number] | null; undefinedResamples: number; reps: number } {
  const n = a.length, rand = prng(seed), ks: number[] = [];
  let undef = 0;
  for (let r = 0; r < reps; r++) {
    const ia: string[] = [], ib: string[] = [];
    for (let i = 0; i < n; i++) { const j = Math.floor(rand() * n); ia.push(a[j]); ib.push(b[j]); }
    const k = n ? cohenKappa(ia, ib).kappa : null;
    if (k === null) undef++; else ks.push(k);
  }
  if (ks.length < reps / 2) return { ci: null, undefinedResamples: undef, reps };
  ks.sort((x, y) => x - y);
  const q = (p: number) => ks[Math.min(ks.length - 1, Math.max(0, Math.floor(p * ks.length)))];
  return { ci: [q(0.025), q(0.975)], undefinedResamples: undef, reps };
}

// ---------- adjudication and report ----------

export type Adjudication = {
  format: typeof ADJUDICATION_FORMAT; set_hash: string; adjudicator_id: string; method: "discussion" | "third_annotator";
  decided_at: string; decisions: { item_id: string; question: string; final: string; rationale: string }[];
};

/** PROPOSED thresholds, to be confirmed (or changed) by the owner BEFORE any annotation is collected. See the protocol, section 9. */
export const PROPOSED_THRESHOLDS = { minPercentAgreement: 0.85, minKappa: 0.6, minItemsAcceptedShare: 1.0 } as const;

const ACCEPT: Record<string, string> = { is_requirement: "yes", faithful: "yes", modality: "correct", source_correct: "yes", atomic: "yes", states_requirement: "no", missing: "no" };

export type QuestionStats = { kind: ItemKind; question: string; n: number; percentAgreement: number; kappa: number | null; analyticCi: [number, number] | null;
  bootstrapCi: [number, number] | null; bootstrapUndefined: number; categories: Record<string, [number, number]>; meetsProposed: boolean | null };
export type ItemStatus = { item_id: string; kind: ItemKind; status: "accepted" | "rejected" | "needs_adjudication"; finals: Record<string, string | null>; openQuestions: string[] };
export type Report = {
  set_hash: string; annotators: [string, string]; adjudicator: string | null; questions: QuestionStats[]; items: ItemStatus[];
  proposedMissing: { item_id: string; annotator: string; source_sentence: number; text: string }[];
  modalityCorrections: { item_id: string; annotator: string; modality_expected: string }[];
  summary: { requirementItems: number; accepted: number; rejected: number; needsAdjudication: number; agreementMeetsProposed: boolean; setAcceptedAsIs: boolean };
  thresholds: typeof PROPOSED_THRESHOLDS; thresholdsStatus: "proposed, not confirmed by the owner";
};

export function agreementReport(set: ExtractionSet, A: Annotations, B: Annotations, adj?: Adjudication, opts: { reps?: number } = {}): Report {
  for (const [who, x] of [["A", A], ["B", B]] as const) {
    const errs = validateAnnotations(set, x);
    if (errs.length) throw new Error(`annotations ${who} are not valid: ${errs.slice(0, 5).join("; ")}${errs.length > 5 ? " …" : ""}`);
  }
  if (A.annotator.id === B.annotator.id) throw new Error("the two files come from the same annotator");
  if (adj) {
    if (adj.format !== ADJUDICATION_FORMAT) throw new Error(`adjudication format must be ${ADJUDICATION_FORMAT}`);
    if (adj.set_hash !== set.setHash) throw new Error("adjudication set_hash does not match the current set");
    if (!ANNOTATOR_ID.test(adj.adjudicator_id ?? "") || MACHINE_ID.test(adj.adjudicator_id)) throw new Error("adjudicator_id is missing, malformed or names a model");
  }
  const items = itemsOf(set);
  const la = new Map(A.labels.map((l) => [l.item_id, l as Record<string, unknown>]));
  const lb = new Map(B.labels.map((l) => [l.item_id, l as Record<string, unknown>]));
  const questions: QuestionStats[] = [];
  for (const kind of ["requirement", "non_requirement_sentence", "document"] as ItemKind[]) {
    const its = items.filter((i) => i.kind === kind);
    for (const q of QUESTIONS[kind]) {
      const xa = its.map((i) => String(la.get(i.item_id)![q.key])), xb = its.map((i) => String(lb.get(i.item_id)![q.key]));
      const k = cohenKappa(xa, xb);
      const bs = kappaBootstrapCi(xa, xb, opts.reps ?? 2000, `${set.setHash}/${kind}/${q.key}`);
      questions.push({ kind, question: q.key, n: k.n, percentAgreement: k.po, kappa: k.kappa, analyticCi: kappaAnalyticCi(k), bootstrapCi: bs.ci,
        bootstrapUndefined: bs.undefinedResamples, categories: k.categories,
        meetsProposed: k.n === 0 ? null : k.po >= PROPOSED_THRESHOLDS.minPercentAgreement && (k.kappa === null ? k.po === 1 : k.kappa >= PROPOSED_THRESHOLDS.minKappa) });
    }
  }
  const decided = new Map((adj?.decisions ?? []).map((d) => [`${d.item_id}|${d.question}`, d]));
  const statuses: ItemStatus[] = items.map((i) => {
    const finals: Record<string, string | null> = {}; const open: string[] = [];
    for (const q of QUESTIONS[i.kind]) {
      const va = String(la.get(i.item_id)![q.key]), vb = String(lb.get(i.item_id)![q.key]);
      const d = decided.get(`${i.item_id}|${q.key}`);
      if (d && q.options.includes(d.final) && d.final !== "unsure") finals[q.key] = d.final;
      else if (va === vb && va !== "unsure") finals[q.key] = va;
      else { finals[q.key] = null; open.push(q.key); }
    }
    const status = open.length ? "needs_adjudication" : Object.entries(finals).every(([k, v]) => v === ACCEPT[k]) ? "accepted" : "rejected";
    return { item_id: i.item_id, kind: i.kind, status, finals, openQuestions: open };
  });
  const proposedMissing = [A, B].flatMap((x) => x.labels.filter((l) => l.missing_requirements?.length)
    .flatMap((l) => l.missing_requirements!.map((m) => ({ item_id: l.item_id, annotator: x.annotator.id, ...m }))));
  const modalityCorrections = [A, B].flatMap((x) => x.labels.filter((l) => l.modality === "incorrect")
    .map((l) => ({ item_id: l.item_id, annotator: x.annotator.id, modality_expected: String(l.modality_expected) })));
  const req = statuses.filter((s) => s.kind === "requirement");
  const accepted = req.filter((s) => s.status === "accepted").length;
  const agreementMeetsProposed = questions.every((q) => q.meetsProposed !== false);
  const allOthersAccepted = statuses.filter((s) => s.kind !== "requirement").every((s) => s.status === "accepted");
  return {
    set_hash: set.setHash, annotators: [A.annotator.id, B.annotator.id], adjudicator: adj?.adjudicator_id ?? null, questions, items: statuses,
    proposedMissing, modalityCorrections,
    summary: { requirementItems: req.length, accepted, rejected: req.filter((s) => s.status === "rejected").length,
      needsAdjudication: statuses.filter((s) => s.status === "needs_adjudication").length, agreementMeetsProposed,
      setAcceptedAsIs: agreementMeetsProposed && allOthersAccepted && req.length > 0 && accepted / req.length >= PROPOSED_THRESHOLDS.minItemsAcceptedShare },
    thresholds: PROPOSED_THRESHOLDS, thresholdsStatus: "proposed, not confirmed by the owner",
  };
}

export function reportMarkdown(r: Report): string {
  const f = (x: number | null) => (x === null || Number.isNaN(x) ? "undefined" : x.toFixed(3));
  const ci = (c: [number, number] | null) => (c ? `[${f(c[0])}, ${f(c[1])}]` : "n/a");
  const lines = [
    `# Human validation report: demo/extraction-set`,
    ``,
    `Set hash: \`${r.set_hash}\`  `,
    `Annotators: ${r.annotators.join(", ")}; adjudicator: ${r.adjudicator ?? "none yet"}  `,
    `Thresholds: ${r.thresholdsStatus} (percent agreement >= ${r.thresholds.minPercentAgreement}, kappa >= ${r.thresholds.minKappa}, accepted share of requirement items >= ${r.thresholds.minItemsAcceptedShare}).`,
    ``,
    `| item kind | question | n | percent agreement | Cohen's kappa | 95 % CI (analytic) | 95 % CI (bootstrap) | categories (A / B) | meets proposed |`,
    `|---|---|---|---|---|---|---|---|---|`,
    ...r.questions.map((q) => `| ${q.kind} | ${q.question} | ${q.n} | ${f(q.percentAgreement)} | ${f(q.kappa)} | ${ci(q.analyticCi)} | ${ci(q.bootstrapCi)}${q.bootstrapUndefined ? ` (${q.bootstrapUndefined} undefined resamples)` : ""} | ${Object.entries(q.categories).map(([c, [a, b]]) => `${c} ${a}/${b}`).join(", ")} | ${q.meetsProposed === null ? "n/a" : q.meetsProposed ? "yes" : "no"} |`),
    ``,
    `Requirement items: ${r.summary.requirementItems}; accepted ${r.summary.accepted}, rejected ${r.summary.rejected}; items of any kind still needing adjudication: ${r.summary.needsAdjudication}.  `,
    `Set accepted as is (under the proposed thresholds): ${r.summary.setAcceptedAsIs ? "yes" : "no"}.`,
    ``,
    `## Items not accepted`,
    ``,
    ...(r.items.filter((s) => s.status !== "accepted").map((s) => `- ${s.item_id} (${s.kind}): ${s.status}${s.openQuestions.length ? `, open: ${s.openQuestions.join(", ")}` : ""}; finals ${JSON.stringify(s.finals)}`)),
    ``,
    `## Missing requirements proposed by an annotator`,
    ``,
    ...(r.proposedMissing.length ? r.proposedMissing.map((m) => `- ${m.item_id}, sentence ${m.source_sentence} (${m.annotator}): ${m.text}`) : ["none"]),
    ``,
    `## Modality corrections proposed by an annotator`,
    ``,
    ...(r.modalityCorrections.length ? r.modalityCorrections.map((m) => `- ${m.item_id} (${m.annotator}): ${m.modality_expected}`) : ["none"]),
    ``,
  ];
  return lines.join("\n");
}
