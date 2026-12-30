// Test-only server for the browser tests of the evidence navigator (tests/browser/). Not part of the application build:
// Next.js builds app/ only, and nothing here is imported from app/, components/ or lib/.
//
// It serves the real client component (app/(app)/runs/[id]/EvidenceNavigator.tsx, bundled with esbuild in development mode so
// that React reports duplicate keys) and answers its fetch with the real server function readEvidence() over a synthetic graph
// (graph.ts). No Clerk, no database, no network: it listens on 127.0.0.1 only.
// It also serves the real "Export .xlsx" button (ExportButton.tsx, ?view=export&run=<id>) with a synthetic export, the JSON
// 401/403 answers of the middleware (rows row-401/row-403, runs run-401/run-403) and stand-ins for /sign-in and /onboarding.
// Run: npx tsx tests/browser/harness/server.ts   (PORT, default 4317)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import postcss from "postcss";
import tailwindcss from "tailwindcss";
import autoprefixer from "autoprefixer";
import { readEvidence } from "../../../lib/evidence";
import { deps } from "./graph";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../..");
const port = Number(process.env.PORT ?? 4317);

async function bundle(): Promise<string> {
  const r = await build({
    entryPoints: [path.join(here, "client.tsx")], bundle: true, write: false, format: "esm", platform: "browser", target: "es2022",
    jsx: "automatic", tsconfig: path.join(root, "tsconfig.json"), sourcemap: "inline", logLevel: "warning",
    define: { "process.env.NODE_ENV": '"development"' },
  });
  return r.outputFiles[0].text;
}

async function styles(): Promise<string> {
  const from = path.join(root, "app/globals.css");
  const cwd = process.cwd();
  process.chdir(root); // tailwind.config.ts content globs are relative to the repository root
  try {
    const out = await postcss([tailwindcss({ config: path.join(root, "tailwind.config.ts") }), autoprefixer()]).process(await readFile(from, "utf8"), { from });
    return out.css;
  } finally { process.chdir(cwd); }
}

/** The body of the synthetic export (not a real workbook: the test checks that the bytes arrive unchanged). */
const EXPORT_BYTES = "PK synthetic export bytes";
const escape = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const page = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Evidence navigator test harness</title><link rel="stylesheet" href="/app.css"></head>
<body><main class="p-6 max-w-5xl"><h1 class="sr-only">Evidence navigator test harness</h1><div id="root"></div></main>
<script type="module" src="/app.js"></script></body></html>`;

async function main() {
  const [js, css] = await Promise.all([bundle(), styles()]);
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
    const send = (status: number, type: string, body: string) => { res.writeHead(status, { "content-type": type, "cache-control": "no-store" }); res.end(body); };
    if (req.method !== "GET") return send(405, "text/plain", "method not allowed");
    if (url.pathname === "/") return send(200, "text/html; charset=utf-8", page);
    if (url.pathname === "/app.js") return send(200, "text/javascript; charset=utf-8", js);
    if (url.pathname === "/app.css") return send(200, "text/css; charset=utf-8", css);
    if (url.pathname === "/healthz") return send(200, "text/plain", "ok");
    // Stand-ins for the Clerk pages the session notice links to: they show where the link led.
    if (url.pathname === "/sign-in" || url.pathname === "/onboarding") {
      const back = url.searchParams.get("redirect_url");
      return send(200, "text/html; charset=utf-8", `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${url.pathname}</title></head><body><h1>${url.pathname === "/sign-in" ? "Sign-in stand-in" : "Onboarding stand-in"}</h1><p id="redirect">${back === null ? "" : escape(back)}</p></body></html>`);
    }
    // The JSON answers of the middleware (middleware.ts) for an expired session and for no active organisation.
    const authError = (status: number) => send(status, "application/json", JSON.stringify({ error: status === 401 ? "Unauthenticated" : "No active organization selected" }));
    const exp = /^\/api\/runs\/([^/]+)\/export$/.exec(url.pathname);
    if (exp) {
      const run = decodeURIComponent(exp[1]);
      if (run === "run-401") return authError(401);
      if (run === "run-403") return authError(403);
      if (run === "run-500") return send(500, "text/html; charset=utf-8", "<html><body>Internal error</body></html>");
      res.writeHead(200, { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": 'attachment; filename="Synthetic_run_conformance.xlsx"', "cache-control": "no-store" });
      return res.end(Buffer.from(EXPORT_BYTES));
    }
    const m = /^\/api\/runs\/([^/]+)\/evidence\/([^/]+)$/.exec(url.pathname);
    if (m && m[2] === "row-401") return authError(401);
    if (m && m[2] === "row-403") return authError(403);
    // a 403 that is not about the organisation selection (lib/evidence.ts: the standard is not ingested)
    if (m && m[2] === "row-403-standard") return send(403, "application/json", JSON.stringify({ error: "This organisation has not ingested the standard, so its clauses cannot be shown" }));
    if (m) {
      const r = await readEvidence(deps, { orgId: "org-synthetic", runId: decodeURIComponent(m[1]), rowId: decodeURIComponent(m[2]), clause: url.searchParams.get("clause") });
      return send(r.status, "application/json", JSON.stringify(r.status === 200 ? r.body : { error: r.error }));
    }
    send(404, "text/plain", "not found");
  });
  server.listen(port, "127.0.0.1", () => console.log(`evidence navigator harness on http://127.0.0.1:${port}`));
}

main().catch((e) => { console.error(e); process.exit(1); });
