import { llmJSON } from "../../clients/openrouter";
import type { ConformanceStateT } from "../state";

/** Characters of the implementation document that ONE extraction call reads. */
export const EXTRACT_MAX_CHARS = 12000;
/** A run above this is refused before anything is assessed. Also sets the step limit of the graph (lib/graph/pipeline.ts). */
export const MAX_REQUIREMENTS = 500;
/** Extraction calls per document (env EXTRACT_MAX_WINDOWS, default 1: only the first 12,000 characters are read, one paid call). */
export const extractMaxWindows = () => Math.min(50, Math.max(1, Math.floor(Number(process.env.EXTRACT_MAX_WINDOWS)) || 1));

/** What part of the document was read. Kept with the run: an unread half is otherwise indistinguishable from a clean one. */
export interface ExtractionCoverage { charsRead: number; charsTotal: number; truncated: boolean; windows: number }

/** Consecutive parts of at most EXTRACT_MAX_CHARS, cut at a line end when there is one in the second half. */
export function extractionWindows(text: string, max: number): string[] {
  const out: string[] = [];
  for (let at = 0; at < text.length && out.length < max;) {
    let end = Math.min(text.length, at + EXTRACT_MAX_CHARS);
    if (end < text.length && max > 1) {
      const nl = text.lastIndexOf("\n", end - 1) + 1;
      if (nl > at + EXTRACT_MAX_CHARS / 2) end = nl;
    }
    out.push(text.slice(at, end)); at = end;
  }
  return out;
}

/** Shown to the user as is: it says nothing about the infrastructure. */
export class RunError extends Error { constructor(m: string, o?: { cause?: unknown }) { super(m, o); this.name = "RunError"; } }

export async function extractRequirements(text: string, _docName?: string): Promise<{ requirement: string; section?: string }[]> {
  const sys =
    "Extract atomic, individually testable requirements from a wireless implementation " +
    "document. Do not invent requirements. Reply ONLY with JSON: " +
    '{"requirements":[{"requirement":"...","section":"3.4"}]}.';
  const data = await llmJSON<{ requirements: { requirement: string; section?: string }[] }>(
    // Red-team v6 (UD-03): the file name is chosen by whoever uploads the file and was placed here as it was, line breaks and
    // instructions included. Extraction does not need it, so it no longer reaches the prompt; it stays in the run's records.
    sys, `IMPLEMENTATION DOCUMENT:\n${text.slice(0, EXTRACT_MAX_CHARS)}`
  );
  // The reply comes from a model: an entry without text would otherwise fail later, when it is hashed or stored.
  const list: unknown[] = data && Array.isArray(data.requirements) ? data.requirements : [];
  return list.filter((r): r is { requirement: string; section?: unknown } =>
    !!r && typeof r === "object" && typeof (r as { requirement?: unknown }).requirement === "string" && !!(r as { requirement: string }).requirement.trim())
    .map((r) => { const section = sectionOf(r.section); return section === undefined ? { requirement: r.requirement } : { requirement: r.requirement, section }; });
}

/**
 * The section label as a string. Models write `"section": 3.4` as often as `"3.4"`: a number broke the output schema of
 * extract_requirements (string or null) and reached the stored source as a number. Anything else is dropped.
 */
export function sectionOf(v: unknown): string | undefined {
  if (typeof v === "string") { const t = v.trim().slice(0, 64); return t || undefined; }
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return undefined;
}

export async function extractNode(s: ConformanceStateT): Promise<Partial<ConformanceStateT>> {
  const windows = extractionWindows(s.implDocText, extractMaxWindows());
  const requirements: ConformanceStateT["requirements"] = [];
  const seen = new Set<string>();
  for (const w of windows) for (const r of await extractRequirements(w, s.implDocName)) {
    // the same sentence found in two windows is one requirement; inside one window the list is kept as the model gave it
    if (windows.length > 1 && seen.has(r.requirement)) continue;
    seen.add(r.requirement); requirements.push(r);
  }
  if (!requirements.length) throw new RunError("No requirement was found in the implementation document, so there is nothing to assess.");
  if (requirements.length > MAX_REQUIREMENTS) throw new RunError(`The document yields ${requirements.length} requirements; a run is limited to ${MAX_REQUIREMENTS}. Split the document.`);
  const charsRead = windows.reduce((n, w) => n + w.length, 0);
  return { requirements, cursor: 0, extraction: { charsRead, charsTotal: s.implDocText.length, truncated: charsRead < s.implDocText.length, windows: windows.length } };
}
