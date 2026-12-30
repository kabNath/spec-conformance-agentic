// Browser entry of the test harness (see server.ts): mounts the real evidence navigator for the row named in ?row=,
// or, with ?view=export&run=<id>, the real "Export .xlsx" button of the run page.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import EvidenceNavigator from "@/app/(app)/runs/[id]/EvidenceNavigator";
import ExportButton from "@/app/(app)/runs/[id]/ExportButton";

const params = new URLSearchParams(location.search);
const row = params.get("row") ?? "row-cited";
createRoot(document.getElementById("root")!).render(
  <StrictMode>{params.get("view") === "export"
    ? <ExportButton runId={params.get("run") ?? "run-ok"} runName="Synthetic run" />
    : <EvidenceNavigator key={row} runId="run-synthetic" rowId={row} />}</StrictMode>,
);
