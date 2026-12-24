// ============================================================
// 3GPP-aware parser — THE MOAT (Phase 1)
// ------------------------------------------------------------
// A 3GPP spec is NOT flat prose. It has: hierarchical clause numbering
// (5, 5.3, 5.3.5, 5.3.5.1), tables, ASN.1 blocks, message sequence
// charts, and — decisively — normative keywords (shall / should / may).
// Generic chunking destroys all of that. This parser preserves it, and
// the structure it emits is exactly what the vectorless navigator walks.
//
// Replaces lib/rag.ts::chunkRegulation() from the AEC scaffold, whose
// article-based (第X條) splitting is wrong for 3GPP's decimal clauses.
// ============================================================

import type { NormativeKeyword } from "./conformance-contract";

// A clause heading: a dotted number, then a TAB (real .docx→text output) or
// 2+ spaces (plain-text specs), then the title. The title carries no further
// TAB — that rejects table-of-contents lines, which are "num<TAB>title<TAB>page".
//
// A clause inserted in a later release takes a letter ("5.3.13.1a") so that the ones after it keep their number, and
// annex clauses start with a letter ("B.2.1"). A heading that is not recognised is not merely lost: its text is appended
// to the clause before it, and a verdict on it then cites the wrong clause.
const SEG = "\\d+[a-z]?";
const CLAUSE_ID = `(?:${SEG}(?:\\.${SEG})+|\\d+|[A-Z](?:\\.${SEG})+)`;
const CLAUSE_RE = new RegExp(`^(${CLAUSE_ID})(?:\\t| {2,})([^\\t]+?)\\s*$`);
// "Annex B (informative):", the title being on the same line or on the next one. The parenthesis is required: a sentence
// may start with "Annex B describes".
const ANNEX_RE = /^Annex ([A-Z])\s*(\((?:normative|informative)\))\s*:?\s*([^\t]*?)\s*$/;

// Normative keywords, in priority order (strongest first).
const NORMATIVE_PATTERNS: { kw: NormativeKeyword; re: RegExp }[] = [
  { kw: "shall_not",  re: /\bshall not\b/i },
  { kw: "shall",      re: /\bshall\b/i },
  { kw: "should_not", re: /\bshould not\b/i },
  { kw: "should",     re: /\bshould\b/i },
  { kw: "may",        re: /\bmay\b/i },
];

// Cross-references. Intra-doc clause refs appear as "clause 5.5.3",
// "subclause 5.3.5", "see 5.3.3", or "... in 5.3.5.3" (cascading refs are
// common in 3GPP). Inter-doc refs are "TS 38.300". Targets that do not exist
// in the tree are dropped later when wiring edges, so the trigger set is broad.
// Lists are followed ("clauses 5.3.3 and 5.3.5"). A clause OF ANOTHER document is not a reference inside this one, even
// when the same number exists here: "TS 38.321 [3], clause 5.4" and "clause 5.4 of TS 38.321" create no edge.
const REF_ID = `(?:${SEG}(?:\\.${SEG})+|[A-Z](?:\\.${SEG})+)(?![A-Za-z0-9]|\\.\\d)`;
const XREF_CLAUSE_RE = new RegExp(`\\b(?:[Ss]ub[- ]?clauses?|[Cc]lauses?|[Ss]ee|[Ii]n|[Aa]nnex)\\s+(${REF_ID}(?:(?:\\s*,\\s*(?:and\\s+|or\\s+)?|\\s+(?:and|or|to)\\s+)${REF_ID})*)`, "g");
const XREF_ANNEX_RE = /\b[Aa]nnex ([A-Z])\b(?!\.\d)/g;
const OTHER_DOC_BEFORE = /\bT[SR]\s?\d{2}\.\d{3}(?:-\d+)?(?:\s*\[\d+\])?\s*[,(]?\s*$/;
const OTHER_DOC_AFTER = /^\s*,?\s*(?:of|in|from)\s+(?:3GPP\s+)?T[SR]\s?\d{2}\.\d{3}/;
const XREF_SPEC_RE = /\bTS\s?(\d{2}\.\d{3}(?:-\d+)?)/gi;

/** Recorded with every ingestion. v1 (all results in EVAL.md): no letters in clause numbers, no annexes, references into
 *  other documents taken for references inside this one. */
export const PARSER_VERSION = "3gpp-parser-v2";

export interface ClauseNode {
  clause: string;             // "5.3.5"
  title: string;              // heading title
  depth: number;              // number of dotted segments
  text: string;               // body text of this clause (excl. children)
  normative: NormativeKeyword; // strongest force present in the body
  xrefClauses: string[];      // intra-doc clause references found in body
  xrefSpecs: string[];        // "38.300" style spec references found in body
  charStart: number;
  charEnd: number;
  children: string[];         // clause ids of direct children
}

export interface ClauseTree {
  spec: string;               // "TS 38.331"
  version: string;            // "18.3.0"
  release: string;            // "Rel-18"
  nodes: Record<string, ClauseNode>; // keyed by clause id
  roots: string[];            // top-level clause ids, in document order
  order: string[];            // all clause ids, in document order (the ToC)
  /** Numbers found on more than one heading line. The longest body was kept; the others are NOT in the tree. */
  duplicates: string[];
}

/** Detect the strongest normative keyword present in a body of text. */
export function detectNormative(text: string): NormativeKeyword {
  for (const { kw, re } of NORMATIVE_PATTERNS) if (re.test(text)) return kw;
  return "none";
}

function extractXrefs(text: string): { clauses: string[]; specs: string[] } {
  const clauses = new Set<string>();
  const specs = new Set<string>();
  let m: RegExpExecArray | null;
  const elsewhere = (at: number, end: number) =>
    OTHER_DOC_BEFORE.test(text.slice(Math.max(0, at - 40), at)) || OTHER_DOC_AFTER.test(text.slice(end, end + 40));
  for (const r of text.matchAll(XREF_CLAUSE_RE)) {
    if (elsewhere(r.index!, r.index! + r[0].length)) continue;
    for (const id of r[1].match(new RegExp(REF_ID, "g")) ?? []) clauses.add(id);
  }
  for (const r of text.matchAll(XREF_ANNEX_RE)) if (!elsewhere(r.index!, r.index! + r[0].length)) clauses.add(r[1]);
  XREF_SPEC_RE.lastIndex = 0;
  while ((m = XREF_SPEC_RE.exec(text)) !== null) specs.add(m[1]);
  return { clauses: [...clauses], specs: [...specs] };
}

const parentOf = (clause: string): string | null => {
  const i = clause.lastIndexOf(".");
  return i === -1 ? null : clause.slice(0, i);
};

/**
 * Parse a raw 3GPP spec text into a clause tree.
 * `meta` carries the spec/version/release the caller already knows
 * (from the upload form or the filename), since the cover page is noisy.
 */
export function parseSpec(
  raw: string,
  meta: { spec: string; version: string; release: string }
): ClauseTree {
  const text = raw.replace(/\r/g, "");
  const lines = text.split("\n");

  // 1) Locate every clause heading with its absolute char offset.
  const heads: { clause: string; title: string; depth: number; at: number }[] = [];
  let offset = 0;
  for (const line of lines) {
    const m = CLAUSE_RE.exec(line);
    const annex = m ? null : ANNEX_RE.exec(line);
    if (annex) heads.push({ clause: annex[1], title: annex[3] || `Annex ${annex[1]} ${annex[2]}`, depth: 1, at: offset });
    if (m) {
      const clause = m[1];
      const title = m[2].trim();
      // Keep real headings; reject front-matter numbered lists like
      // "1  presented to TSG for information;". A genuine heading is either a
      // dotted clause id, or a top-level id whose title is Title-cased. Deep
      // clauses whose title starts lowercase (e.g. "sk-Counter ...") are kept
      // via the dotted-id branch.
      if (title && (clause.includes(".") || /^[A-Z(]/.test(title))) {
        heads.push({ clause, title, depth: clause.split(".").length, at: offset });
      }
    }
    offset += line.length + 1; // +1 for the stripped "\n"
  }

  // 2) Body of each clause = text from its heading to the next heading.
  const nodes: Record<string, ClauseNode> = {};
  const order: string[] = [];
  const duplicates = new Set<string>();
  for (let i = 0; i < heads.length; i++) {
    const h = heads[i];
    const start = h.at;
    const end = i + 1 < heads.length ? heads[i + 1].at : text.length;
    const body = text.slice(start, end);
    const same = nodes[h.clause];
    if (same) {
      // A contents line without a tab, a table row or a page header can look like a heading. The last one used to win,
      // which could replace a clause by one empty line.
      duplicates.add(h.clause);
      if (body.trim().length <= same.text.length) continue;
    } else order.push(h.clause);
    const { clauses, specs } = extractXrefs(body);
    nodes[h.clause] = {
      clause: h.clause,
      title: h.title,
      depth: h.depth,
      text: body.trim(),
      normative: detectNormative(body),
      xrefClauses: clauses.filter((c) => c !== h.clause),
      xrefSpecs: specs,
      charStart: start,
      charEnd: end,
      children: [],
    };
  }

  // 3) Wire parent → child relationships (the tree the navigator walks).
  const roots: string[] = [];
  for (const id of order) {
    const p = parentOf(id);
    if (p && nodes[p]) nodes[p].children.push(id);
    else roots.push(id);
  }

  return { spec: meta.spec, version: meta.version, release: meta.release, nodes, roots, order, duplicates: [...duplicates] };
}

/** A compact table-of-contents view — what the vectorless navigator reads first. */
export function tableOfContents(tree: ClauseTree, maxDepth = 3): string {
  return tree.order
    .filter((id) => tree.nodes[id].depth <= maxDepth)
    .map((id) => {
      const n = tree.nodes[id];
      const indent = "  ".repeat(n.depth - 1);
      const norm = n.normative !== "none" ? ` [${n.normative}]` : "";
      return `${indent}${n.clause}  ${n.title}${norm}`;
    })
    .join("\n");
}

/** Follow cross-references one hop out from a clause (the graph-walk edges). */
export function neighbours(tree: ClauseTree, clause: string): string[] {
  const n = tree.nodes[clause];
  if (!n) return [];
  return n.xrefClauses.filter((c) => tree.nodes[c]);
}
