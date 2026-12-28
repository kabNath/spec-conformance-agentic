# npm security advisories

Review of the `npm audit` findings of the web application (`package.json` at the repository root), done on 2026-12-28.
`vidimus-svc/` (Python) is out of scope here.

**How to read the "reachable" column.** Reachability was judged by *reading* this repository's code and the dependency's
code (which function of the package is called, with what input, in which environment). It was not proven by a
proof-of-concept or by a dynamic analysis. "Not reachable (read)" means that no call path from this application to the
vulnerable function was found in the code; it does not mean that the package is harmless.

## Counts

| state | critical | high | moderate | low | total |
|---|---|---|---|---|---|
| before (main at `198c25f`) | 3 | 10 | 14 | 0 | 27 |
| after `npm audit fix` (lockfile only) | 2 | 9 | 5 | 0 | 16 |
| after vitest 4 | 0 | 9 | 4 | 0 | 13 |
| after LangChain 1.x + zod 4 | 0 | 3 | 2 | 0 | 5 |
| after Next 16 (end of this branch) | 0 | 2 | 1 | 0 | 3 |
| end of this branch, `npm audit --omit=dev` | 0 | 2 | 1 | 0 | 3 |

`npm audit` counts *packages*, not advisories: one package entry can carry several advisories, and a package that is only
affected through a dependency (e.g. `@langchain/core` via `langsmith`) is counted too. Earlier notes gave 13 alerts; the
count was 27 on the day of this review because new advisories had been published since (vite, tinypool, vitest, zod,
postcss, browserslist, minimatch...).

## Advisories, before and after

Severity is npm's. "Fix" is what npm proposed; "major" means outside the range declared in `package.json`.

| package (installed before) | sev. | advisories | dependency path | reachable in this app (read) | fix proposed | status |
|---|---|---|---|---|---|---|
| vite 7.3.7 | critical | GHSA-p4f5-76q4-ffq7 (network-exposed dev server RCE) | vitest → vite | No: dev/test only; vitest does not expose a dev server; not in the runtime image | 7.3.8 (patch) | **fixed** (7.3.8) |
| tinypool 1.1.1 | critical | GHSA-5gmw-xhrv-c9v3, GHSA-85c8-ppgw-ccpr (prototype-pollution gadget → RCE) | vitest → tinypool | No: test runner only, needs a prior prototype pollution in the test process | vitest 4/5 (major) | **fixed** (vitest 4.1.12 no longer uses tinypool) |
| vitest 3.2.7, @vitest/mocker 3.2.7 | critical / moderate | GHSA-82fw-gwwq-j7x9 (mock redirect path traversal), GHSA-qxg6-89mg-rqv8 (manual mock registration) | direct (dev) | No: test runner only, mocks are written in this repository | vitest ≥ 4.1.12 (major) | **fixed** (4.1.12) |
| browserslist 4.28.4 | high | GHSA-c83g-rgw3-j3cx (memory growth), GHSA-73wf-gq98-2v4g (custom stats file) | autoprefixer → browserslist | No: build time, queries and stats come from this repository | 4.30.0 (minor) | **fixed** |
| baseline-browser-mapping 2.10.41 | moderate | GHSA-w5vr-8v7q-w6rv (crash on invalid input) | browserslist → … | No: build time | 2.11.46 (minor) | **fixed** |
| postcss-selector-parser 6.1.4 | moderate | GHSA-rj75-hqrm-r3gf, GHSA-67xj-gfww-g738 (quadratic parsing) | tailwindcss → … | No: build time, on this repository's CSS | 6.1.6 (patch) | **fixed** |
| minimatch 10.2.6 | moderate | GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4 | typescript-eslint → typescript-estree → minimatch | No: lint time, on this repository's globs | 11.0.28 (`npm audit fix`) | **fixed** |
| typescript-eslint 8.71.2 (+ 5 sub-packages) | moderate | via minimatch | direct (dev) | No: lint time | 8.77.0 (minor) | **fixed** |
| langsmith 0.3.87 | high | GHSA-v34v-rq6j-cj6p (SSRF via tracing headers), GHSA-fw9q-39r9-c252 (prototype pollution in internal `set()`), GHSA-rr7j-v2q5-chgv (streamed tokens bypass redaction), GHSA-3644-q5cj-c5c7 (public prompt pull) | @langchain/core → langsmith | Not found: LangSmith tracing is not configured anywhere (no `LANGSMITH_*` / `LANGCHAIN_*` variable in the repo), no trace headers are propagated, no prompt is pulled from the hub | @langchain/core 1.x (major) | **fixed** (langsmith 0.16.2) |
| @langchain/core 0.3.80, @langchain/langgraph 0.2.74 (+ checkpoint, sdk), @langchain/openai 0.3.17 | high / moderate | via langsmith, uuid, zod, openai | direct | as their dependencies | 1.x (major) | **fixed** (core 1.5.7, langgraph 1.8.2, openai 1.9.1) |
| openai 4.104.0 | high | via zod | @langchain/openai → openai | as zod | @langchain/openai 1.x (major) | **fixed** (openai 7.82.1) |
| zod 3.25.76 | high | GHSA-mrhx-c7xc-m3w5 (memory exhaustion on oversized *constrained collections*) | direct, plus LangChain, openai, MCP SDK | Unlikely: zod validates the JSON bodies of `/api/v1` and the MCP tool inputs (API-key authenticated); the input schemas (`mcp/schemas.ts`) hold bounded strings and numbers, arrays only appear in output schemas | zod ≥ 4.6.6 (major) | **fixed** (4.6.7) |
| uuid 9.0.1 / 10.0.0 (LangChain side) | moderate | GHSA-w5hq-g745-h8pq (no bounds check in v3/v5/v6 when `buf` is passed) | @langchain/* → uuid | No: LangChain calls `v4()`/`v5(name, ns)` without a `buf` argument | LangChain 1.x | **fixed** (no longer in the LangChain tree) |
| postcss 8.4.31 (nested in next) | high | GHSA-qx2v-qp2m-jg93, GHSA-6g55-p6wh-862q, GHSA-fxqj-rqcc-2cmp, GHSA-r28c-9q8g-f849 (stringify XSS, `sourceMappingURL` file reads) | next → postcss (pinned exactly by next 15) | No: Next runs it at build time on this repository's own CSS; no request reaches it. The top-level postcss (8.5.35, Tailwind) was already patched | next 16 (major) | **fixed** (next 16.5.3 ships postcss 8.5.23) |
| next 15.5.31 | moderate | via postcss | direct | as postcss | 16.5.3 (major) | **fixed** |
| exceljs 4.4.0 | high | via unzipper, uuid | direct | see the two rows below | "3.4.0" (a *downgrade*, not a fix) | **remains** |
| unzipper 0.10.14 | high | GHSA-2756-j7rr-9464 (Zip Slip on extraction) | exceljs → unzipper | No: only exceljs's streaming `WorkbookReader` loads it, and it uses `unzip.Parse` (in-memory stream, no file written). This app only *writes* workbooks (`app/api/runs/[id]/export`); the test that reads one back uses `xlsx.load` (JSZip), not unzipper | none inside exceljs's range (`^0.10.11`); fixed in 0.12.5 | **remains** |
| uuid 8.3.2 (exceljs side) | moderate | GHSA-w5hq-g745-h8pq | exceljs → uuid | No: exceljs only calls `v4()` without `buf` | none inside exceljs's range (`^8.3.0`); fixed in 11.1.1 | **remains** |

## What was changed

Each step is a separate commit on `chore/npm-advisories`, so any of them can be dropped on its own.

1. **`npm audit fix` without `--force`** (lockfile only, `package.json` unchanged): vite 7.3.8, browserslist 4.30.0,
   baseline-browser-mapping 2.11.46, minimatch 11.0.28, postcss-selector-parser 6.1.6, typescript-eslint 8.77.0.
2. **vitest 3.2 → 4.1.12** (dev only). No test or configuration change. npm 10.9 crashes while resolving it
   (`Cannot read properties of null (reading 'edgesOut')` in arborist `#loadPeerSet`, on vitest 4's optional peer
   cycle), so the lockfile was resolved once with npm 11; the result installs with npm 10 `npm ci` (as in CI and in the
   Dockerfile). vitest 4 requires Node `^20 || ^22 || >=24`; vite 7 requires Node ≥ 20.19 (already the case before).
3. **LangChain 0.3 → 1.x and zod 3 → 4.6.7.** They go together: `@langchain/core` 1.x and `@langchain/openai` 1.x depend
   on `zod ^4.6.6`, and the zod advisory has no fix in zod 3. No source change was needed for the types or the tests,
   with one behaviour guard: `lib/clients/openrouter.ts` now passes `useResponsesApi: false`. `@langchain/openai` 1.x
   switches some model names (`gpt-5.6`, `*codex*`, `gpt-5.x-pro`) to the OpenAI *Responses* API on its own; this
   application calls OpenRouter through *Chat Completions*. An offline check (global `fetch` replaced, no network)
   confirmed that without the flag such a model name is sent to `/responses` and fails on a Chat Completions reply, and
   that with it the request goes to `/chat/completions` with the model, `temperature: 0`, the provider pin, the
   messages and the bearer token, and that the reply text, token usage and call id are read as before.
4. **Next 15.5 → 16.5.3.** `serverExternalPackages: ["langsmith"]` in `next.config.mjs`: Turbopack (the default builder in
   Next 16) fails on langsmith's optional `import("ws")` (reached through LangGraph); keeping langsmith external lets
   Node resolve it at run time, and the standalone output traces it into `.next/standalone/node_modules`. The build
   also rewrote `next-env.d.ts` and `tsconfig.json` (`jsx: react-jsx`, `.next/dev/types`), as Next 16 does on first
   build. `middleware.ts` was **kept as is**: Next 16 deprecates the `middleware` name in favour of `proxy` but still
   runs it; renaming the authentication gate is a separate change that deserves its own review.

## Checks run (on this branch, locally)

All with Node 22.24 / npm 10.9 unless noted. "Run" means run here; nothing in this list is inferred.

| check | after step 3 (LangChain + zod) | after step 4 (Next 16) |
|---|---|---|
| `npx tsc --noEmit` | pass | pass (also with no `.next` directory, as on a fresh CI checkout) |
| `npm run lint` | pass | pass |
| `npm run test:unit` | pass | pass |
| `npx vitest run` | 15 files, 124 tests pass | 15 files, 124 tests pass |
| `npx prisma generate && npm run build` | pass | pass (Turbopack) |
| `npm run test:integration` (throw-away Postgres, Neo4j, Qdrant, signing sidecar; stand-in model) | pass: migrations match the schema, trace DB tests pass, 13/13 stack tests | pass: migrations match the schema, trace DB tests pass, 13/13 stack tests |
| standalone server smoke (no network, placeholder Clerk keys, no database) | Next 15 build: `/dashboard`, `/runs/abc`, `/settings`, `/api/runs`, `/api/runs/abc/export` → 307 to `/sign-in`; `/api/v1/...` → 401; `/api/mcp` GET → 405; `/api/healthz` → 503 (no database); security headers present | identical status codes, redirects and headers |
| Docker `runner` image build | not run | builds; the container starts, `/api/v1/...` → 401, `/api/healthz` → 503 (no database); Clerk pages → 500 because the publishable key is a *build* argument and none was given (not compared with a Next 15 image) |

The smoke test compares the two builds; it does not exercise a real Clerk sign-in (no Clerk instance, and `/` and
`/sign-in` time out in *both* builds because Clerk tries to reach its frontend API with the placeholder key).

## What remains, and why

**exceljs 4.4.0 → unzipper 0.10.14 (high) and uuid 8.3.2 (moderate).** exceljs 4.4.0 is the latest release and declares
`unzipper ^0.10.11` and `uuid ^8.3.0`; no exceljs release depends on fixed versions. `npm audit fix --force` would
*downgrade* exceljs to 3.4.0, which is not a fix. An `overrides` entry (unzipper 0.12.5, uuid 11) would leave the
ranges exceljs declares, so it was not applied under the rule of this review (only semver-compatible overrides). By
reading, neither vulnerable function is called by this application (see the table).

## Recommended next steps

1. Before merging the Next 16 commit, sign in once on a deployment with a real Clerk instance (development keys are
   enough) and open `/dashboard`, a run and an export: the local smoke test cannot cover a signed-in session.
2. Plan React 19: Next 16 prints that React 18 support is deprecated and will be removed in Next 17.
3. Rename `middleware.ts` to `proxy.ts` (`npx @next/codemod middleware-to-proxy`) in a dedicated, reviewed change; in Next
   16 a proxy runs on the Node runtime, which changes how the gate is executed.
4. exceljs: either replace it for the export (the route only writes one sheet; a small writer on JSZip, already a dev
   dependency, or another maintained library), or, if it stays, add `overrides` for `unzipper` 0.12.5 and `uuid` 11
   *with* a test that loads and writes a workbook through both code paths, and accept that this leaves exceljs's
   declared ranges.
5. CI uses Node 20: keep it at ≥ 20.19 (vite 7) and consider moving CI and the Docker base image to Node 22.
6. Re-run `npm audit` regularly (or enable Dependabot alerts on the repository): the count went from 13 in the earlier note
   to 27 on the day of this review.
