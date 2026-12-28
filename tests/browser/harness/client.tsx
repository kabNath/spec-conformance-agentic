// Browser entry of the test harness (see server.ts): mounts the real evidence navigator for the row named in ?row=.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import EvidenceNavigator from "@/app/(app)/runs/[id]/EvidenceNavigator";

const row = new URLSearchParams(location.search).get("row") ?? "row-cited";
createRoot(document.getElementById("root")!).render(
  <StrictMode><EvidenceNavigator key={row} runId="run-synthetic" rowId={row} /></StrictMode>,
);
