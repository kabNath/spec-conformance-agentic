# Module review, December 2026

Review of the application modules of this repository against `docs/EXECUTION_REGISTER.md` §2–4: document reading, the clause
parser and ingestion, hybrid retrieval (vector and keyword), the clause graph, the evidence navigator, metrics and
telemetry, and the MCP / REST surface that exposes them. Branch `feat/module-hardening`, from `main` `198c25f`.

**What this review is and is not.** Every fix below was tested with stand-ins for the model and the embedder, on invented
text (`tests/helpers/world.ts`), and on real Postgres, Neo4j, Qdrant and signing sidecar for the integration part. No paid
call was made, no real specification was read and no model was run. Nothing here says anything about retrieval or verdict
quality. No CI run has seen these commits: they are local.

## 1. Status by module

"Local": implemented. "Unit" / "integration": tests run on a developer machine on 28 Dec 2026 (integration = the real
services of `scripts/test-integration.sh`, never a real model). "CI": a GitHub Actions run passed on a pushed commit.

| module | local | unit | integration | CI | blocked by |
|---|---|---|---|---|---|
| Document reading (`lib/document.ts`) | yes | yes | – | yes, before this branch | OCR is not implemented; a real-document corpus (B1) |
| Clause parser v2, ingestion (`lib/parser-3gpp.ts`, `lib/ingest.ts`) | yes | yes, invented text | yes | yes, before this branch | a licensed specification (B1); re-ingestion is paid (D10) |
| Requirement extraction (`lib/graph/nodes/extract.ts`) | yes | yes, scripted replies | yes, stand-in model | **this branch: no** | its quality needs paid calls (A7) |
| Vector retrieval and the agent's walk (`lib/graph/nodes/retrieve.ts`) | yes | yes | yes | **this branch: no** | quality needs paid calls and a real specification |
| Keyword and hybrid seeds (`lib/fusion.ts`, new) | yes, off by default | yes | yes, real full-text index | **no** | quality comparison needs paid calls and a licensed corpus |
| MCP / REST search (`mcp/operations.ts`, `mcp/real-deps.ts`) | yes | yes | yes | **this branch: no** | – |
| Evidence navigator (`lib/evidence*.ts`, `components/EvidenceView.tsx`) | yes | yes, plus a static render test | yes | **this branch: no** | real grounding needs paid calls (A4) |
| Excel export (`lib/export-rows.ts`) | yes | yes, with an xlsx round trip | yes (file produced) | **this branch: no** | – |
| Telemetry (`lib/telemetry.ts`, `lib/graph/pipeline.ts`) | yes | yes | spans stored by the real receiver: reported 24 Dec, not re-run here | **this branch: no** | – |
| Run metrics: summary counters, usage and cost (`lib/usage.ts`) | yes | yes | yes | yes, before this branch | priced cost needs `MODEL_PRICES_JSON` |
| Tenant isolation (`hasStandard`, org-scoped queries) | yes | yes | yes | yes, before this branch | one copy per organisation needs re-ingestion (D5) |

## 2. Gaps found and fixed (one commit each)

| # | module | gap | fix | tests |
|---|---|---|---|---|
| 1 | search (`search_spec`, `POST /api/v1/search`) | **Fusion bug.** With several specs, each spec was searched on its own, the lists concatenated in the order of the organisation's assets, and the first `top_k` kept: the first spec's hits were returned whatever their score. One query embedding was paid **per spec**. | One Qdrant search over every spec of the organisation (`searchClausesAcross`, organisation filter kept); the operation re-sorts by score, drops non-finite scores and specs it did not ask for; no spec, no embedding. | `tests/mcp/tools.test.ts` (4), `tests/integration/stack.itest.ts` (1, real Qdrant: a second standard's hit ranks first; another organisation gets nothing) |
| 2 | retrieval agent | **Unvalidated model output.** A reply that was not an object (`null`, a list, a string) threw a `TypeError` that stopped the whole run after its paid calls; a `clause` that was not a string reached the Cypher query as a map or a number (as a parameter, so no injection, but an unchecked value). | `parseStep()`: an unusable reply is `invalid_reply` and falls through to the re-seed; an id that cannot be a clause is never looked up. | `tests/retrieve.test.ts` (3) |
| 3 | hybrid retrieval | **No keyword retrieval existed.** The "hybrid RAG" was a graph walk plus a vector fallback. | `RETRIEVAL_SEEDS=keyword|hybrid` (default `vector`, unchanged): a Neo4j full-text index on clause title and body, fused with the vector ranking by reciprocal rank fusion (k = 60). **Lucene injection:** the query keeps only letter and digit runs, lower-cased (AND/OR/NOT become words), at most 32 terms; index, query, standard and limit are Cypher parameters. The retrieval record keeps each source's list. | `tests/fusion.test.ts` (10), `tests/retrieve.test.ts` (5), integration (1, real full-text index, hostile text, hybrid walk, other organisation refused) |
| 4 | evidence navigator | **Edge cases of the graph.** Neighbours came once per path: a clause reachable twice was listed twice (duplicate React keys), a cycle made a clause its own ancestor, and a clause referred to by most of a specification gave an unbounded response. | De-duplicated, self excluded, section order, at most 200 per list; `view.omitted` counts the rest and the panel says so. | `tests/evidence.test.ts` (4), `scripts/test-evidence-view.ts` (2), integration (1, a cycle and duplicate edges in real Neo4j) |
| 5 | extraction | **Unvalidated section label.** Models write `"section": 3.4`: the number broke the output schema of `extract_requirements` (string or null) and was stored as a number; an object went through; a reply that was not an object threw. | `sectionOf()`: a string of at most 64 characters, or absent. The requirement text is untouched (it is hashed into the manifest). | `tests/extract.test.ts` (3) |
| 6 | Excel export | **Cell limit.** Excel declares a workbook with a cell over 32,767 characters damaged; a model's gap note or a long requirement could exceed it. | Cut to the limit, with the full length stated in the cell; a surrogate pair is never split. (Formula injection was checked: exceljs writes strings as strings and strips XML-invalid characters.) | `scripts/test-export.ts` (4, including an xlsx round trip) |
| 7 | telemetry | **Silent failure path.** When the sidecar cannot commit, complete or reconcile the manifests, the run goes on by design and records it in its accounting, but no span said so: the trace of such a run looked healthy. | Spans `conformance.commit` and `conformance.store`, boolean attributes only; a swallowed failure marks the span as an error with a fixed label (`ManifestNotCommitted`, `CompletionNotCommitted`, `ReconciliationUnavailable`), never the message, which names hosts. | `tests/pipeline-run.test.ts` (4 new; the span list of the existing test now includes the two spans) |

## 3. Checked and found sound (no change)

- Cypher: every value is a parameter; the only interpolations are constants (edge type, index name).
- Tenant isolation: the walk, the clause hint, the navigator and the new keyword seeds are all behind `hasStandard(orgId, standardId)`; Qdrant searches carry the organisation filter; Postgres reads are scoped by `orgId`.
- Document reading: size, type, encoding, zip central-directory size, control characters and empty or scanned files are refused before any upload or paid call.
- API keys: constant-time comparison, one error for every failure; rate limit per key (per process, as documented).
- Run summary: `conformant + gaps + insufficientEvidence + needsReview = total`; review rows are counted once. Cost is null unless every model has a price.
- Telemetry redaction: denied keys, token-shaped values and content keys are dropped; the tenant id is hashed; errors carry their class, never their message.
- `holm()` in `scripts/eval-statistics.ts` was read and is the step-down procedure with monotonicity. The other evaluation statistics were not re-audited here.

## 4. Gaps remaining

| gap | module | what it needs |
|---|---|---|
| Quality of keyword and hybrid seeds compared with vector seeds | retrieval | a licensed specification (B1) and paid calls for the agent and the assessor (A7); keep `vector` as default until then |
| A zip whose central directory understates its unpacked size still reaches `mammoth` (zip bomb) | document reading | a streaming unzip with a byte budget, or reading `.docx` in a worker with a memory limit; no paid call needed |
| No page limit on `pdf-parse`: a very long PDF is parsed whole inside the request | document reading | a page budget that is announced like the 12,000-character limit; no paid call needed |
| A killed process keeps nothing of a run, and spans are only sent at the end of a run | pipeline, telemetry | a queue or worker (register §2); a decision on deployment (D4) |
| The full-text index is created lazily and fills in the background: the first keyword queries after creation on a large graph may return fewer clauses | keyword seeds | create it at ingestion time in a deployment that enables `keyword` or `hybrid` |
| MCP and REST calls emit no OTLP span (they are recorded as signed call records in Postgres) | telemetry | a decision on whether call records are enough; then a span per call keyed on the request id |
| Upload failures to Cloudinary are swallowed without a log line | runs route | a log line or a span; small |
| Real grounding, live red-team group, evaluation v3 | A2, A4, A7 | paid calls (owner's decision) |
| Anything about real specifications | parser, retrieval, navigator | a licensed corpus (B1) |
| CI on these commits | all of the above | the owner's authorisation to push |

## 5. Commands run (28 Dec 2026, this branch)

`npx tsc --noEmit`, `npm run lint`, `npm run test:unit`, `npx vitest run` (157 passed, 17 files; 124 before this branch),
`npx prisma generate && npm run build`, `npm run test:integration` (migrations match the schema, trace database checks, 16
integration tests passed; 13 before this branch).
