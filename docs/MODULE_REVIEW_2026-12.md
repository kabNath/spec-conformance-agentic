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
| Interrupted runs (`lib/run-recovery.ts`, `lib/graph/pipeline.ts`), D18 | yes | yes | yes, a child process killed with SIGKILL | **no** | resuming a run needs a queue or worker (D4) |
| Transport policy (`lib/transport-policy.ts`), D18 | yes | yes | – (pure; start-up refusal checked by hand with `next start`) | **no** | Fly 6PN encryption is Fly's statement, not verified |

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

### D18: TLS, persistence and interrupted runs (approved 28 Dec 2026)

| # | module | gap | fix | tests |
|---|---|---|---|---|
| 8 | runs | **A killed process kept nothing.** Rows were written at the end of the run; a run killed in the middle (restart, deployment, crash, time limit) stayed `running` for ever, with no verdict and no trace of its expected manifest. | Each verdict is stored as soon as it is made (`persistRows`, idempotent). The run row carries `heartbeatAt` (every step, and a timer of at most one minute) and `progress` (stage, rows stored, items extracted, expected-manifest outcome); migration `20261228120000_run_heartbeat`. A run whose heartbeat is older than `RUN_STALE_AFTER_SECONDS` (default 600) is marked **`interrupted`**, a new terminal status, on every read of runs (dashboard, run page, `GET /api/runs/[id]`, export) and at server start. The update is a compare-and-set on status and heartbeat: concurrent sweeps mark a run once, and a live run's heartbeat beats a sweep. Its summary counts only the stored verdicts, says `partial: true` and why, and, when the expected manifest had been committed, that the application never sent the completion manifest and that the run is not reconciled. A run that finds itself declared interrupted stops (no further paid step), sends no completion and leaves the record as is; `failed` and `complete` never overwrite `interrupted`. The run page, the dashboard, the API (`partial`) and the export (a "Run" sheet) label partial results. | `tests/run-recovery.test.ts` (14), `tests/pipeline-run.test.ts` (3 new), `tests/integration/run-recovery.itest.ts` (4: a child process killed with SIGKILL mid-run; concurrent sweeps on real Postgres; organisation scope; API and export) |
| 9 | configuration | **Plaintext to a public host was possible in production.** Nothing stopped `http://` for the sidecar (bearer token), the span receiver (token) or Qdrant (API key), `bolt://` for Neo4j (password), or a Postgres URL without TLS. | `lib/transport-policy.ts`: with `NODE_ENV=production`, a public host needs `https://`, `neo4j+s://`/`bolt+s://` (not `+ssc`) or `sslmode=require&sslaccept=strict`. Private hosts are accepted: loopback, RFC 1918, `fc00::/7`, `*.flycast`/`*.internal` (Fly 6PN, the accepted exception of the pilot) and single-label Docker service names. Explicit opt-in per variable: `TRANSPORT_PLAINTEXT_ALLOWED`. Checked at start-up (`instrumentation.ts`, `mcp/main.ts`) and before each client connects (sidecar, Neo4j, Qdrant, health check); the span emitter drops spans rather than throw. Messages never repeat a password. | `tests/transport-policy.test.ts` (68, including the exact Fly and Compose values) |

**Findings for the Terraform work (D14, another branch; not changed here).** Under this policy `infra/terraform/main.tf` would not start in production: `VIDIMUS_URL = aws_apprunner_service.vidimus.service_url` is a host name without a scheme (App Runner's `service_url`), which is not a URL at all (the client would call `<host>/attest`), and the RDS `DATABASE_URL` has no `sslmode`. It needs `https://${…service_url}` and `?sslmode=require&sslaccept=strict` with the RDS certificate authority available to Prisma (`sslcert=`).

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
| A killed run is marked `interrupted` with its stored verdicts (D18), but it is not resumed, its missing completion manifest is never sent, and its spans are lost (they are only sent at the end of a run) | pipeline, telemetry | a queue or worker (register §2); a decision on deployment (D4) |
| Fly's 6PN encryption between hosts, on which the plaintext Flycast connections rely | deployment | Fly's statement; check at the first deployment |
| The full-text index is created lazily and fills in the background: the first keyword queries after creation on a large graph may return fewer clauses | keyword seeds | create it at ingestion time in a deployment that enables `keyword` or `hybrid` |
| MCP and REST calls emit no OTLP span (they are recorded as signed call records in Postgres) | telemetry | a decision on whether call records are enough; then a span per call keyed on the request id |
| Upload failures to Cloudinary are swallowed without a log line | runs route | a log line or a span; small |
| Real grounding, live red-team group, evaluation v3 | A2, A4, A7 | paid calls (owner's decision) |
| Anything about real specifications | parser, retrieval, navigator | a licensed corpus (B1) |
| CI on these commits | all of the above | the owner's authorisation to push |

## 5. Commands run (28 Dec 2026, this branch)

After D18: `npx tsc --noEmit`, `npm run lint` (now also on the two new modules and `instrumentation.ts`), `npm run test:unit`,
`npx vitest run` (242 passed, 19 files; 157 before D18), `npx prisma generate && npm run build`, `npm run test:integration` (migrations,
including the new one, match the schema; trace database checks; 20 integration tests passed). `next start` with a public
plaintext `VIDIMUS_URL` and a `DATABASE_URL` without `sslmode` under `NODE_ENV=production`: every request answered 500 and the
log listed both variables.

Before D18:

`npx tsc --noEmit`, `npm run lint`, `npm run test:unit`, `npx vitest run` (157 passed, 17 files; 124 before this branch),
`npx prisma generate && npm run build`, `npm run test:integration` (migrations match the schema, trace database checks, 16
integration tests passed; 13 before this branch).

## Fixed on 28 Dec: resource budgets of document reading

- **`.docx`:** besides the sizes its central directory declares, every entry is now inflated (output discarded) against a byte
  budget before `mammoth` reads the file (`zipInflatesWithin`, env `MAX_DOCX_UNPACKED_MB`, default 300). A file that unpacks to
  more is refused with 413; an archive that cannot be walked is refused with 422.
- **PDF:** at most `MAX_PDF_PAGES` pages are parsed (default 500); a longer PDF is refused with 413 and the message gives its page
  count and the limit, instead of being read whole inside the request.
- Tests (`tests/document.test.ts`): a real deflated archive whose directory claims 10 bytes per entry is refused at a 1 MB budget
  and accepted at 4 MB; a damaged entry is refused; a real three-page PDF (fixture made with matplotlib, metadata removed) is read,
  refused at a two-page limit with its page count, and read at three. Removing either check makes its test fail.
