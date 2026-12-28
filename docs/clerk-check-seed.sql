-- Synthetic runs for the Clerk checklist: no model call, no upload. Not a conformance result.
-- Run: docker exec -i sca-clerk-pg psql -v ON_ERROR_STOP=1 -U postgres -d conformance -v org1=<Org1 id> -v org2=<Org2 id> < docs/clerk-check-seed.sql
-- Used by docs/CLERK_NEXT16_VALIDATION.md, section 5. Idempotent (ON CONFLICT DO NOTHING). Rows have no citation: no graph, vector store or model is needed.
INSERT INTO "Organization" (id, name) VALUES (:'org1', 'Clerk check Org1'), (:'org2', 'Clerk check Org2') ON CONFLICT (id) DO NOTHING;
INSERT INTO "ConformanceRun" (id, "orgId", name, "targetRelease", status, summary, "completedAt") VALUES
  ('clerk-check-run-org1', :'org1', 'Clerk check Org1', 'Rel-18', 'complete', '{"total":2,"conformant":0,"gaps":0,"insufficientEvidence":2,"needsReview":0}', now()),
  ('clerk-check-run-org2', :'org2', 'Clerk check Org2', 'Rel-18', 'complete', '{"total":1,"conformant":0,"gaps":0,"insufficientEvidence":1,"needsReview":0}', now())
ON CONFLICT (id) DO NOTHING;
INSERT INTO "EvaluatedRequirement" (id, "runId", "orgId", requirement, source, citations, verdict, confidence, verifier, review, model) VALUES
  ('clerk-check-row-org1', 'clerk-check-run-org1', :'org1', 'Synthetic row for the Clerk check (not a real result).', '{"documentId":"none","documentName":"none"}', '[]', 'insufficient_evidence', 0, '{"agrees":true,"note":"synthetic","confidence":0}', '{"required":false}', 'none'),
  ('clerk-check-row-org1-b', 'clerk-check-run-org1', :'org1', E'=1+1 must show as this text, not as 2 (second synthetic row, not a real result).\nSecond line of a multi-line cell.', '{"documentId":"none","documentName":"none"}', '[]', 'insufficient_evidence', 0, '{"agrees":true,"note":"synthetic","confidence":0}', '{"required":false}', 'none'),
  ('clerk-check-row-org2', 'clerk-check-run-org2', :'org2', 'Synthetic row for the Clerk check (not a real result).', '{"documentId":"none","documentName":"none"}', '[]', 'insufficient_evidence', 0, '{"agrees":true,"note":"synthetic","confidence":0}', '{"required":false}', 'none')
ON CONFLICT (id) DO NOTHING;
