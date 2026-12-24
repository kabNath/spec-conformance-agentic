// Which documents may enter the corpus, on what authority, and for which uses. docs/CORPUS.md explains the fields.
//
// The check is on the DECLARATION, not on the law: it makes sure that somebody named the right holder, the basis and the
// uses, and that the file is the one they meant. It cannot tell whether the declaration is true.
import { createHash } from "node:crypto";
import { parseSpec, PARSER_VERSION } from "./parser-3gpp";

export const CORPUS_MANIFEST_VERSION = "corpus-manifest-v1";
/** What ingestion and a run do with the text. `external_processing`: clause text is sent to the embedding and model providers. */
export const USES = ["local_storage", "external_processing", "evaluation", "redistribution"] as const;
export type Use = (typeof USES)[number];
export const BASES = ["written_permission", "licence", "own_document", "public_domain"] as const;

export interface CorpusDocument {
  file: string; sha256: string;
  standardId: string; spec: string; version: string; release: string;
  rightsHolder: string; basis: (typeof BASES)[number];
  /** Where the permission can be found: a licence name and URL, or the reference of a letter or contract. Not the letter itself. */
  evidence: string;
  allowedUses: Use[];
  /** Who took responsibility for this entry, and when. */
  authorisedBy: string; authorisedOn: string;
  expiresOn?: string | null;
}
export interface CorpusManifest { version: typeof CORPUS_MANIFEST_VERSION; documents: CorpusDocument[] }

const TEXT_FIELDS = ["file", "standardId", "spec", "version", "release", "rightsHolder", "evidence", "authorisedBy"] as const;
const FIELDS = new Set<string>([...TEXT_FIELDS, "sha256", "basis", "allowedUses", "authorisedOn", "expiresOn"]);
const day = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);

/** Everything wrong with the declaration, all at once. Empty = usable. */
export function manifestProblems(m: unknown): string[] {
  const o = m as Partial<CorpusManifest> | null;
  if (o?.version !== CORPUS_MANIFEST_VERSION || !Array.isArray(o.documents)) return [`not a ${CORPUS_MANIFEST_VERSION} file`];
  const out: string[] = [], seen = new Set<string>();
  o.documents.forEach((d, i) => {
    const at = `documents[${i}]`, x = (d ?? {}) as unknown as Record<string, unknown>;
    for (const f of TEXT_FIELDS) if (typeof x[f] !== "string" || !(x[f] as string).trim() || /^(todo|tbd|unknown|\?+|<.*>)$/i.test((x[f] as string).trim())) out.push(`${at}.${f} is missing`);
    for (const f of Object.keys(x)) if (!FIELDS.has(f)) out.push(`${at}.${f} is not a known field`);
    if (typeof x.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(x.sha256)) out.push(`${at}.sha256 is not a SHA-256`);
    if (!BASES.includes(x.basis as never)) out.push(`${at}.basis must be one of ${BASES.join(", ")}`);
    if (!Array.isArray(x.allowedUses) || !x.allowedUses.length || x.allowedUses.some((u) => !USES.includes(u as Use))) out.push(`${at}.allowedUses must list some of ${USES.join(", ")}`);
    if (!day(x.authorisedOn)) out.push(`${at}.authorisedOn must be a date (YYYY-MM-DD)`);
    if (x.expiresOn != null && !day(x.expiresOn)) out.push(`${at}.expiresOn must be a date (YYYY-MM-DD) or null`);
    if (typeof x.file === "string") { if (seen.has(x.file)) out.push(`${at}.file is listed twice`); seen.add(x.file); }
  });
  return out;
}

/** May this file be used for these purposes today? Returns the reasons why not; empty = yes. */
export function useProblems(d: CorpusDocument, content: Buffer, uses: Use[], today: string): string[] {
  const out: string[] = [];
  if (createHash("sha256").update(content).digest("hex") !== d.sha256) out.push("the file is not the one that was authorised (SHA-256 differs)");
  for (const u of uses) if (!d.allowedUses.includes(u)) out.push(`the use "${u}" is not authorised`);
  if (d.authorisedOn > today) out.push(`the authorisation starts on ${d.authorisedOn}`);
  if (d.expiresOn && d.expiresOn < today) out.push(`the authorisation ended on ${d.expiresOn}`);
  return out;
}

/** What the parser makes of the text. Numbers and clause ids only, so the report can be shared when the text cannot. */
export function corpusQuality(d: Pick<CorpusDocument, "spec" | "version" | "release">, text: string) {
  const t = parseSpec(text, d), nodes = t.order.map((id) => t.nodes[id]);
  const first = nodes.length ? Math.min(...nodes.map((n) => n.charStart)) : text.length;
  const len = nodes.map((n) => n.text.length).sort((a, b) => a - b);
  const count = (k: string) => nodes.filter((n) => n.normative === k).length;
  const warnings: string[] = [];
  const bodyless = nodes.filter((n) => !n.children.length && n.text.split("\n").length < 2).map((n) => n.clause);
  const orphans = nodes.filter((n) => n.depth > 1 && !t.nodes[n.clause.slice(0, n.clause.lastIndexOf("."))]).map((n) => n.clause);
  if (!nodes.length) warnings.push("no clause heading was recognised");
  if (t.duplicates.length) warnings.push(`${t.duplicates.length} clause number(s) on several heading lines`);
  if (bodyless.length > nodes.length * 0.05) warnings.push(`${bodyless.length} clauses have a heading and no text`);
  if (first > text.length * 0.2) warnings.push(`${Math.round((100 * first) / text.length)} % of the file comes before the first clause and is not used`);
  if (nodes.length && !count("shall") && !count("shall_not")) warnings.push("no clause contains \"shall\": is this the normative text?");
  if (text.includes("\uFFFD")) warnings.push("the text contains replacement characters: it was decoded with the wrong encoding");
  return { parser: PARSER_VERSION, characters: text.length, clauses: nodes.length, annexes: t.roots.filter((r) => /^[A-Z]$/.test(r)).length,
    normative: { shall: count("shall"), shall_not: count("shall_not"), should: count("should") + count("should_not"), may: count("may"), none: count("none") },
    clauseLength: { median: len[len.length >> 1] ?? 0, max: len.at(-1) ?? 0 },
    references: { resolved: nodes.reduce((s, n) => s + n.xrefClauses.filter((c) => t.nodes[c]).length, 0), unresolved: nodes.reduce((s, n) => s + n.xrefClauses.filter((c) => !t.nodes[c]).length, 0) },
    duplicates: t.duplicates, withoutText: bodyless.slice(0, 20), withoutParent: orphans.slice(0, 20), warnings };
}
