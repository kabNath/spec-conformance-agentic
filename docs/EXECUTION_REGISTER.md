# Execution register (reconstruction)

> **This is a reconstruction, not the original.** The original register was kept in Claude Docs (last known revision: 32) and was
> not consulted. This file was rebuilt on 24 Dec 2026 from the release documents, the Git history of both repositories, the
> public GitHub API and test runs that can be repeated. Anything the original held that those sources do not show is missing
> here. From now on this file is the register: update it in the same commit as the work it describes.

How to read the status columns. **Local**: the code exists. **Unit** / **Integration**: tests ran on a developer machine, and
"integration" means real services or the real image, never a real model. **CI**: a GitHub Actions run passed on a pushed commit.
**Merged**: on `main`. "Reported" means that a release document or a commit says so and it was not re-run for this register.

## 1. Repository state (24 Dec 2026)

| repo | branch | state |
|---|---|---|
| `kabNath/vidimus` | `main` `7e5aaa3` | PR #3 (rename to `vidimus-audit`), #4 (0.1.0a4) and #5 (tag/version guard) merged. No tag, nothing on PyPI from this work |
| `kabNath/vidimus` | `feat/run-manifest` `27cc6b4` | pushed, **PR #6 open**, 40 commits ahead of `main` |
| `kabNath/spec-conformance-agentic` | `main` `e828cb4` | without any of the work below |
| `kabNath/spec-conformance-agentic` | `fix/pypi-distribution-name` `9bffbec` | **PR #5 open**; moves the pin (§4, D1) |
| `kabNath/spec-conformance-agentic` | `feat/vidimus-dedup` | pushed, no pull request yet; carries this register |

Production pin on this branch: `f031962` (0.1.0a3), **unchanged**.

## 2. Spec Conformance workstreams

None of these is merged. CI: see §5.

| item | local | unit | integration | evidence, limits |
|---|---|---|---|---|
| Caller authentication of the sidecar | yes | yes | yes | `c7dd37e`; token now passed by Compose, Fly and Terraform; live 401/200 check in `scripts/test-network-isolation.sh` |
| A3 run manifests, reconciliation | yes | yes | yes | `03cd8b9`, `0a8fcae`; full run in `tests/integration` |
| Manifest persistence, Compose | yes | yes | stack starts with the volume; restart not exercised | volume `vidimusmanifests` |
| **Manifest persistence, Fly** | yes | yes | yes, **without Fly** | `scripts/test-fly-manifests.sh`, `ops/fly/test_config.py`; never deployed (`docs/FLY_PILOT.md`) |
| Manifest persistence, AWS App Runner | **no** | – | – | the platform has no persistent volume |
| **A4 evidence navigator** | yes | yes | yes, and in a headless browser (13 checks, script not in the repository) | `docs/EVIDENCE_NAVIGATOR.md`; synthetic clauses only |
| RAG: search record, ingestion, isolation between organisations | yes | yes | yes | stand-in model and embedder: says nothing about retrieval quality |
| Prisma migrations match the schema | yes | – | yes | `scripts/test-integration.sh` |
| Telemetry (OTLP to vidimus) | yes | yes | reported | `b8efaa7` |
| Corpus integrity baseline | yes | yes | no | `1501050`; never run on a real corpus |
| A2 red-team set | yes | yes (deterministic layers) | no | `10c4ded`, `be70cc2`; the live group G2 needs paid calls |
| A7 evaluation v3 | pre-registered | free part | no | `eval/BENCHMARK-V3.md`; paid part blocked (B4, B5) |
| Terraform | yes | `terraform validate` | no | was not parseable before; never applied |

## 3. Vidimus workstreams (branch `feat/run-manifest`, not merged)

Library suite, ruff, mypy strict and the Node verifier were re-run on `27cc6b4` on 24 Dec: 393 tests passed, no finding.
The research suite (`research/tests`) was **not** re-run: it trains small models. Reported: 269 passed, 5 skipped (CUDA).

| item | evidence | open |
|---|---|---|
| A3 dual manifests | `df6afe4` | – |
| A5 provenance, secure receiver | `329dd4b` | – |
| A6 metrics and service modules | `cac462f` | – |
| A8 optimize / federate | `3219a06` | – |
| B2 scaling ladder | `7e17680` | unsatisfied: one model, one context length; no scaling claim |
| B3–B5 adaptation | `11c6310`, `03877fd` | B5 blocked by its gate: B4 variants at 36.5–46.0 %, below the 79.5 % baseline [0.7284, 0.8407], 15 pairs not separated (reported) |
| B6 symbolic verification | `5832044`, `01687b7` | – |
| B7 probing and patching | `6b8a667`, `5c6e75a` | – |
| B8 inference lab, B9 attested runner | `08467fd`, `eb8df9c` | – |
| GPU re-verification | `scripts/validate_4090.sh` | not run on the current commits |

(These B numbers are workstreams. The B numbers of `PROJECT1-RELEASE-PLAN.md` §3 are blockers, a different list.)

## 4. Decisions and blockers

| # | what | who |
|---|---|---|
| D1 | **The pin.** This branch needs a vidimus that contains PR #6. PR #5 here moves the pin to `0669555`, which does **not** (no `vidimus.audit.manifest`, `vidimus.metrics`, `vidimus.service`), and makes CI test the pin instead of `main`. So once PR #5 is merged, this branch stays red until the pin moves to a commit that contains PR #6, even after PR #6 is merged. PR #5 also conflicts with this branch in `.github/workflows/ci.yml`. Suggested: merge vidimus #6, then point PR #5's pin at that merge commit. | owner |
| D2 | Merge vidimus PR #6, then the two pull requests here | owner |
| D3 | Re-run the macOS jobs of vidimus PR #6: cancelled after 15 min without a runner, no step executed | owner |
| D4 | First Fly deployment, and there the check that a manifest survives a stop | owner |
| D5 | One copy of each clause per organisation: needs every specification ingested again (paid embeddings). Until then a conflicting ingestion is refused | owner |
| B4–B7, B10 | paid evaluation, licensed corpus, GPU run, production key: `PROJECT1-RELEASE-PLAN.md` §3 | owner |

## 5. CI

| commit | result |
|---|---|
| spec-conformance `9cda831` | **red** (run 51487269997): `vidimus-svc` and the self-hosted stack failed; node build and backup restore passed |
| vidimus `27cc6b4` (PR #6) | Linux and other jobs green, macOS cancelled (D3), "Build distribution" skipped (run 51541977946) |
| spec-conformance `d8abbb1` | **red as expected** (run 51560091838). Passed: node build with unit tests, backup restore. Failed: `vidimus-svc` at the preflight step, `selfhost`, `integration`. The same image build with vidimus `main` was reproduced locally and stops at `preflight.py`; the job logs themselves were not readable. All three pass locally with `VIDIMUS_REF=27cc6b4` |
| later commits | GitHub Actions page of the branch; add a line here when the result changes |

Expected while D1 is open: `vidimus-svc`, `selfhost` and `integration` stop at `preflight.py`, because CI resolves vidimus to
`main`. To test the branch before the merge, set the repository variable `VIDIMUS_REF=feat/run-manifest` and re-run.

## 6. Log

| date | entry |
|---|---|
| 24 Dec 2026 | Register reconstructed. Sidecar image, CI install, deployment token, Terraform syntax repaired; A4 navigator; integration bench; manifests persistent on Fly (configuration and tests only); conflicting shared ingestion refused; Postgres readiness race fixed in Compose and in the backup test. |
