# Execution register (reconstruction)

> **This is a reconstruction, not the original.** The original register was kept in Claude Docs (last known revision: 32) and was
> not consulted. This file was rebuilt on 24 Dec 2026 from the release documents, the Git history of both repositories, the
> public GitHub API and test runs that can be repeated. Anything the original held that those sources do not show is missing
> here. From now on this file is the register: update it in the same commit as the work it describes.

How to read the status columns. **Local**: the code exists. **Unit** / **Integration**: tests ran on a developer machine, and
"integration" means real services or the real image, never a real model. **CI**: a GitHub Actions run passed on a pushed commit.
**Merged**: on `main`. "Reported" means that a release document or a commit says so and it was not re-run for this register.

## 1. Repository state (24 Dec 2026, 14:20 UTC)

| repo | branch | state |
|---|---|---|
| `kabNath/vidimus` | `main` `3f8018f` | PR #3, #4, #5 and the governance PR #7 merged. No tag, nothing on PyPI from this work. **CI not green** (§5): the ARM64 macOS job never got a runner |
| `kabNath/vidimus` | `feat/run-manifest` `7463529` | **PR #6 open**, corrections signed off and pushed by the owner, CI and DCO green, not independently reviewed. **Frozen**: 24 h of waiting (D7) |
| `kabNath/spec-conformance-agentic` | `main` `e828cb4` | without any of the work below |
| `kabNath/spec-conformance-agentic` | `fix/pypi-distribution-name` `9bffbec` | **PR #5 open**; moves the pin (§4, D1) |
| `kabNath/spec-conformance-agentic` | `feat/vidimus-dedup` | pushed, no pull request yet; carries this register |

Production pin on this branch: `f031962` (0.1.0a3), **unchanged**.

## 2. Workstreams A1–A8

Software. "Local" means implemented; no row is on `main` of spec-conformance, and no vidimus row is on `main` until PR #6 is merged.

| item | local | unit | integration | CI | open, limits |
|---|---|---|---|---|---|
| **A1** Consolidation of the branches of both repositories | yes | – | merge rehearsed; this branch tested against the published vidimus commit `7463529` | both green, this branch only through `VIDIMUS_REF` (§5) | D1, D2, D7 |
| **A2** Red-team set | yes | yes, deterministic layers | no | yes, same layers | live group G2 needs paid calls |
| **A3** Run manifests and reconciliation | yes | yes | yes: also a run that breaks half-way, recorded as `failed` with its verdicts kept | vidimus side green | AWS App Runner has no persistent volume; Fly never deployed (D4) |
| **A4** Evidence navigator | yes | yes | yes; 13 checks in a headless browser (script not in the repository) | yes, without the browser checks | synthetic clauses only |
| **A5** Provenance, authenticated receiver, observability | yes | yes | spans of a run stored by the real receiver, in memory and in DuckDB | vidimus side green | **Correction:** this register said that telemetry was done. The module existed but the pipeline never called it, and the receiver kept only the last span. Both fixed on 24 Dec |
| **A6** Metrics and signing service | yes | yes | yes, 401/200 checked on the live stack | vidimus side green | – |
| **A7** Evaluation v3 | pre-registered; free part and paired statistics of the stored results | yes | – | yes, free part | paid part blocked. 40 items: no v1/v2 difference established, none excluded (`EVAL.md`) |
| **A8** Optimise and federate modules | yes | yes | no | vidimus side green | – |

Software of this repository by area, all on this branch:

| area | what exists | unit | integration | limits |
|---|---|---|---|---|
| Document reading | size, type, encoding, empty and scanned files checked before any upload or paid call; the unread part of a long document is announced | yes | – | no character recognition; by default 12,000 characters are read |
| Clause parser v2 | letters, annexes, lists of references, other documents' clauses, duplicates | yes, invented text | yes | never compared with a real specification: none is licensed here |
| Graph and vector retrieval | search record, isolation between organisations, version of the ingested text enforced | yes | yes | stand-in model and embedder: says nothing about retrieval quality |
| Citations and grounding | verbatim, whole words, cut negation refused, gap guard | yes | yes | effect of the two new rules on abstention not measured |
| Long and failing runs | up to 500 requirements (12 or more used to fail); a failure keeps what was assessed | yes | yes | a killed process keeps nothing: needs a queue |
| Application security | sidecar authentication, private and unique document names, response headers, no internal error text, npm advisories 28 → 13 (D9) | yes | network isolation live | no script policy (CSP), no external penetration test |
| Persistence | Compose and Fly volumes, backup and restore, migrations match the schema | yes | yes, **Fly without Fly** | restart of the Compose stack not exercised |
| Corpus | rights manifest, admission check, ingestion gate (`docs/CORPUS.md`), integrity baseline | yes | no | **no authorised document yet** (B1) |
| Terraform | syntax repaired | `terraform validate`, not re-run on 24 Dec (tool absent) | no | never applied |

## 3. Workstreams B1–B10

Research, in vidimus `research/` and `src/vidimus/neurosym`. **Nothing was trained or re-run for this register**; "reported" results come from commits and receipts.
`research/tests` trains small models and was not re-run (reported: 269 passed, 5 skipped for lack of CUDA). `scripts/validate_4090.sh` has not run on the current commits.

| item | evidence | status |
|---|---|---|
| **B1** Data and tokenizer | `research/data/corpus.py`, `bpe.py`, conformance to a reference tokenizer | code done; **licensed industrial corpus missing**. Restricted documents gate B3 and B10 |
| **B2** Scaling ladder, pretraining configurations | `7e17680` | not satisfied: one model, one context length; no scaling claim |
| **B3** Continued pretraining | `11c6310` | reported; the data come from the base model's own distribution, so a null result would say little |
| **B4** Adaptation variants | `03877fd` | **negative** (reported): 36.5–46.0 % against a 79.5 % baseline [72.8, 84.1], 200 items; the 15 pairs of variants are not separated, which does not make them equivalent |
| **B5** DPO / RLVR | gate in `research/adapt/phases.py` | **blocked by the gate of B4**, as designed |
| **B6** Symbolic verification | `5832044`, `01687b7` | code done, checked against brute force; synthetic rules |
| **B7** Interpretability | `6b8a667`, `5c6e75a` | code and controls done; no finding claimed |
| **B8** Inference and quantisation | `08467fd` | code done; benchmark not re-run on the current commits |
| **B9** Attested artefacts and runner | `de1fcfb`, `eb8df9c` | code done |
| **B10** | **no definition in either repository.** The only mention (`research/data/corpus.py`) says that the licence of the data gates it, with datasets and weights derived from restricted documents | owner: say what B10 is; nothing started |

(The B numbers of `PROJECT1-RELEASE-PLAN.md` §3 are blockers, a different list. §4 cites that list.)

## 4. Decisions and blockers

| # | what | who |
|---|---|---|
| D1 | **The pin.** This branch needs a vidimus that contains PR #6. PR #5 here moves the pin to `0669555`, which does **not** (no `vidimus.audit.manifest`, `vidimus.metrics`, `vidimus.service`), and makes CI test the pin instead of `main`. So once PR #5 is merged, this branch stays red until the pin moves to a commit that contains PR #6, even after PR #6 is merged. PR #5 also conflicts with this branch in `.github/workflows/ci.yml`. Plan: once PR #6 is merged and the CI of `main` has passed on it, and after the owner's authorisation, the pin moves to the **exact SHA of that merge commit**. Until then it stays at `f031962`. | owner |
| D2 | Merge order: vidimus governance (D6), vidimus PR #6, then PR #5 here with the new pin, then this branch. Merge commits only | owner |
| D3 | **Resolved.** The ARM64 job of vidimus PR #6 never got a `macos-15` runner. It now runs on `macos-26` (`f75710f`); the three macOS jobs ran and passed | – |
| D4 | First Fly deployment, and there the check that a manifest survives a stop | owner |
| D5 | One copy of each clause per organisation: needs every specification ingested again (paid embeddings). Until then a conflicting ingestion is refused | owner |
| D6 | **Done.** Vidimus governance merged by the owner (PR #7). The GitHub settings of `docs/GITHUB_SETTINGS.md` there were not verified: they are not visible without the owner's access | owner: confirm |
| D7 | **Waiting.** Last substantial cryptographic commit of PR #6: `9697309`, 24 Dec 13:20 UTC; CI finished 13:43 UTC. Not before **25 Dec 2026, 13:43 UTC**: re-read the diff, then merge with a merge commit. Any new commit there restarts the delay | owner |
| D8 | **Corrected, signed off, pushed, green in CI** (`6206b15`, `e2e806d`, `9697309`): `reconcile()` accepted a commitment signed after the run, a failed run, wrong counters and unknown signers. This branch needs those commits | – |
| D9 | **13 npm advisories left (9 high, 4 moderate, 0 critical)**; each fix is a major version: LangChain 1.x, zod 4, Next 16, exceljs. Reading of this code: LangSmith is not configured; `unzipper` is only used to read a workbook, which only a test does; PostCSS runs at build time on our own CSS; the zod limits here are on strings, not on collections. Reachability was read, not proven | owner: accept, or plan the upgrades after the merge |
| D10 | Specifications must be ingested again to benefit from parser v2 (paid embeddings) | owner |
| B4–B7, B10 | paid evaluation, licensed corpus, GPU run, production key: `PROJECT1-RELEASE-PLAN.md` §3 | owner |

## 5. CI

| commit | result |
|---|---|
| spec-conformance `9cda831` | **red** (run 51487269997): `vidimus-svc` and the self-hosted stack failed; node build and backup restore passed |
| vidimus `27cc6b4` (PR #6) | Linux and other jobs green, macOS cancelled (D3), "Build distribution" skipped (run 51541977946) |
| vidimus `f75710f` (PR #6) | **green, 11 of 11 jobs ran and passed** (run 51563274501): lint and types; Ubuntu and Windows 3.10, 3.11, 3.12; macOS Intel 3.10, 3.12; macOS 26 ARM64 3.11; Build distribution |
| vidimus `7463529` (PR #6) | **green, 12 of 12** (runs 51594718040 and 51594718047): lint and types; Ubuntu and Windows 3.10, 3.11, 3.12; macOS Intel 3.10, 3.12; macOS 26 ARM64 3.11; Build distribution; DCO |
| vidimus `main` `3f8018f` | **red** (run 51589092152): the `macos-26` job was never given a hosted runner, so "Build distribution" was skipped. Every job that ran passed. Not validated until those jobs run: re-run them |
| spec-conformance `d8abbb1` | **red as expected** (run 51560091838). Passed: node build with unit tests, backup restore. Failed: `vidimus-svc` at the preflight step, `selfhost`, `integration`. The same image build with vidimus `main` was reproduced locally and stops at `preflight.py`; the job logs themselves were not readable. All three pass locally with `VIDIMUS_REF=27cc6b4` |
| spec-conformance `0b7e0ee` | **red as expected** (run 51560770094): the same two jobs passed, the same three failed |
| spec-conformance `03463ac` | **red as expected** (run 51585339636): node build and backup passed; `vidimus-svc`, `selfhost`, `integration` failed for lack of PR #6 in vidimus `main` |
| spec-conformance `9adfdbf` | **green, 5 of 5 jobs** (run 51603470253): node build with unit tests and vitest, `vidimus-svc`, `selfhost`, `integration`, backup and restore. It did not test vidimus `main`, which lacks the modules that `preflight.py` requires: the repository variable `VIDIMUS_REF` must be set. Its value is not readable from outside (inference: `feat/run-manifest`). **This does not validate the pin**, which is still `f031962`. Run locally only: Fly persistence without Fly, 13 browser checks |
| later commits | GitHub Actions page of the branch; add a line here when the result changes |

Without the repository variable, and while D1 is open: `vidimus-svc`, `selfhost` and `integration` stop at `preflight.py`, because CI resolves vidimus to
`main`. Once PR #6 is merged and the pin moved, **remove the variable**: otherwise CI keeps testing the branch it names.

## 6. Log

| date | entry |
|---|---|
| 24 Dec 2026 | Register reconstructed. Sidecar image, CI install, deployment token, Terraform syntax repaired; A4 navigator; integration bench; manifests persistent on Fly (configuration and tests only); conflicting shared ingestion refused; Postgres readiness race fixed in Compose and in the backup test. |
| 24 Dec 2026 | Vidimus: ARM64 runner moved to `macos-26`, PR #6 CI 11/11. Governance audited and rewritten on its own branch; description, risk analysis and changelog entry of PR #6 prepared there (`docs/pull-requests/0006-run-manifest.md`). Nothing merged, tagged or published; pin unchanged. |
| 24 Dec 2026 | Defects of `reconcile()` corrected before PR #6 is merged, at the owner's request (D8). Sidecar, client, pipeline and run page adapted. The pipeline used to date the assessment from before extraction, and to count abstentions by row. Nothing merged, tagged or published; pin unchanged. |
| 24 Dec 2026 | Governance merged (PR #7); PR #6 signed off, pushed and green, left untouched. Here: runs of 12 requirements or more no longer fail, failed runs keep their verdicts, parser v2, stricter citation guard, document checks, telemetry really connected, paired statistics of the stored results, corpus admission check. §2 and §3 rewritten as A1–A8 and B1–B10. Nothing merged, tagged, published, deployed or trained; pin unchanged. |
