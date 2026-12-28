# Evidence navigator (A4)

On a run page, below the matrix. For the selected requirement it answers three questions:

1. **Which sentence, in which clause?** The whole clause, with the quoted sentence marked and the part the assessor was not shown dimmed.
2. **Is it still the text that was judged?** The clause is re-read from the graph on every view and compared with the digest stored in the row's trace.
3. **How was it found?** The vector candidates, each clause the model opened, and any clause it named that it had not been offered.

Parent clauses, sub-clauses and cross-references in both directions can be opened from there. They are labelled as not cited.

| State | Meaning |
|---|---|
| text unchanged | the clause has the digest recorded with the verdict |
| read part unchanged | older row without a digest: only the window the assessor read could be compared |
| text changed | nothing is highlighted, and the text that was judged is shown |
| clause missing | the clause is no longer in the graph; the text that was judged is shown |

## Endpoint

`GET /api/runs/:runId/evidence/:rowId[?clause=5.3.3]` (Clerk session). 404: the row is not in this organisation, or the clause does not exist. 403: the organisation has not ingested the standard. 503: a store is down.

## Organisation isolation

`Clause` nodes in Neo4j are keyed by standard, not by organisation. Until this change, an organisation could read clauses ingested by another by naming the same specification (the MCP `clause` hint, or a model that guessed a clause id). `hasStandard()` in `lib/clients/qdrant.ts` now requires vectors owned by the organisation before any walk, hint or navigator read.

Two organisations that ingest the same standard id still share one copy of the text. An ingestion that would change or prune clauses another organisation uses is refused before anything is written or embedded, unless the operator passes `--replace-shared`; the navigator then reports "text changed" on the older rows. A shared standard cannot be relabelled with another version either. The check and the write are not one transaction, so two ingestions of the same standard must not run at the same time. Separate copies per organisation would need every specification to be ingested again (paid embeddings), so that is left as a decision.

## Version of the text

Ingestion records the specification, version, release, parser and SHA-256 of the text on a `Standard` node. A run that names another version is refused (409) before any upload or paid call. Standards ingested before this change have no such record and are accepted as before: ingest them again to get the check, and the clauses that parser v2 recognises (`5.3.13.1a`, annexes).

## Limits

- "Text unchanged" compares the clause with what was judged. It does not say that the ingested text is the official one, nor that the verdict is right.
- The search record (`trace.retrieval`) exists only for rows evaluated from now on. Older rows show the stored path.
- Each neighbour list (sub-clauses, references, referred to by) shows one entry per clause, never the viewed clause itself, and at most 200 entries in section order; the panel gives the full count and says how many are not listed (`view.omitted`). Ancestors are de-duplicated the same way.
- The model may still open a real clause that it was not offered. This is shown, not blocked: blocking it would change retrieval behaviour, which cannot be re-evaluated without paid calls.

## Code

`lib/evidence.ts` (server), `lib/evidence-text.ts` (shared with the browser), `components/EvidenceView.tsx` (display), `lib/retrieval-trace.ts` (search record), `lib/ingest.ts` (ingestion). Tests: `tests/evidence.test.ts`, `tests/retrieve.test.ts`, `scripts/test-evidence-view.ts`, `tests/integration/`.
