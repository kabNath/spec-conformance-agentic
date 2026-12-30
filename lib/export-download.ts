// The "Export .xlsx" action of the run page: fetch GET /api/runs/:id/export, then hand the file to the browser.
// Fetching (rather than a plain link) lets the page show a readable message when the session has expired (401) or no
// organisation is active (403), instead of the JSON body of the API answer.
import { sessionProblem, type SessionProblem } from "./session-problem";

export type ExportOutcome =
  | { kind: "file"; blob: Blob; filename: string }
  | { kind: "session"; problem: SessionProblem }
  | { kind: "error"; message: string };

/** The default name, built like the server's: `<run name with unsafe characters replaced>_conformance.xlsx`. */
export function fallbackExportName(runName: string): string {
  return `${runName.replace(/[^\w.-]+/g, "_") || "run"}_conformance.xlsx`;
}

/** The file name of a Content-Disposition header (filename* first, then filename), reduced to a bare name; else the fallback. */
export function exportFilename(disposition: string | null, runName: string): string {
  let name: string | null = null;
  if (disposition) {
    const star = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(disposition);
    const plain = /filename\s*=\s*(?:"([^"]*)"|([^;\s]+))/.exec(disposition);
    if (star) { try { name = decodeURIComponent(star[1].trim()); } catch { name = null; } }
    if (!name && plain) name = plain[1] ?? plain[2] ?? null;
  }
  // a bare file name: no directory part, no control characters, not "." or ".."
  const bare = name?.split(/[/\\]/).pop()?.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return bare && bare !== "." && bare !== ".." ? bare : fallbackExportName(runName);
}

/** Fetch the export of a run. Never throws: a network failure is an "error" outcome. */
export async function fetchExport(runId: string, runName: string, returnPath: string, fetchImpl: typeof fetch = fetch): Promise<ExportOutcome> {
  let res: Response;
  try {
    res = await fetchImpl(`/api/runs/${encodeURIComponent(runId)}/export`);
  } catch {
    return { kind: "error", message: "The export could not be downloaded. Check your connection and try again." };
  }
  const body = res.status === 403 ? await res.clone().json().catch(() => null) : null;
  const problem = sessionProblem(res.status, returnPath, body);
  if (problem) return { kind: "session", problem };
  if (!res.ok) return { kind: "error", message: `The export could not be downloaded (${res.status}).` };
  return { kind: "file", blob: await res.blob(), filename: exportFilename(res.headers.get("content-disposition"), runName) };
}
