# Execution register (reconstruction)

> **This is a reconstruction, not the original.** It was rebuilt on 24 Dec 2026 from the release documents, the Git history, the public
> GitHub API and repeatable test runs. The same day it was **compared with the original** (Claude Docs, revision 32): status boards, task
> sheets, guardrails and result sections; the older session reports were not all re-read. Where they differed, the experiment receipts
> decided. This file is the register from now on: update it in the same commit as the work it describes.

> **Project 1 is not complete.** No workstream is closed while its "still open" column is not empty. §3.2 lists what remains.

How to read the status columns. **Local**: the code exists. **Unit** / **Integration**: tests ran on a developer machine, and
"integration" means real services or the real image, never a real model. **CI**: a GitHub Actions run passed on a pushed commit.
**Merged**: on `main`. "Reported" means that a release document or a commit says so and it was not re-run for this register.

## 1. Repository state (26 Dec 2026)

| repo | branch | state |
|---|---|---|
| `kabNath/vidimus` | `main` `51e80ec` | PR #3, #4, #5, the governance PR #7 and **PR #6 merged** (merge commit `51e80ec`, 26 Dec 2026 08:40 UTC, by the owner; parents `3f8018f` and `7463529`, same tree as `7463529`). No tag, nothing on PyPI from this work. **CI green, 11 of 11** (run 51923139024, read from the GitHub API; §5) |
| `kabNath/spec-conformance-agentic` | `main` `8921e4f` | **PR #5 merged** by the owner (pin `51e80ec`, pin-first resolver); CI green, 4 of 4 (run 51930844541). None of the work of `feat/vidimus-dedup` yet |
| `kabNath/spec-conformance-agentic` | `fix/pypi-distribution-name` `3b12f60` | **PR #5 merged** into `main` (`8921e4f`); `3b12f60` (pin `0669555` → `51e80ec`) pushed on 26 Dec with the owner's authorisation. **CI green, 4 of 4**, on the re-run of the pull-request run; the push run's single attempt stays red (§5, D1) |
| `kabNath/spec-conformance-agentic` | `feat/vidimus-dedup` | pushed up to `58c0efd` with the owner's authorisation; **CI green, 5 of 5, on the pin `51e80ec`** (§5). `origin/main` merged in (merge commit, no file changed) and the pinned-image CI step added: **local only**; no pull request yet; carries this register |
| `kabNath/vidimus` | `feat/release-preparation` `51c4851` | **local only**, two commits from `7463529` (now on vidimus `main` through PR #6): B9 key handling, retrospective attestation, B4 replication, export check, B10 package tool and corrected card, `docs/RELEASE_PREPARATION.md`, `docs/B9_SIGNING_KEY_DECISION.md`. Not pushed |

Production pin on this branch: **`51e80ec`** (vidimus-audit 0.1.0a4, the merge commit of vidimus PR #6), moved on 26 Dec 2026 with the owner's authorisation, through PR #5's branch. Previously `f031962` (0.1.0a3). Pushed on 26 Dec; **CI tests it** (run 51929684306, §5).

## 2. Workstreams A1–A8

Software. "Local" means implemented; no row is on `main` of spec-conformance, and no vidimus row is on `main` until PR #6 is merged.

| item | local | unit | integration | CI | open, limits |
|---|---|---|---|---|---|
| **A1** Consolidation of the branches of both repositories | yes | yes | vidimus PR #6 merged. PR #5 merged into this branch locally, conflicts resolved; **tested locally on the pin `51e80ec` with no `VIDIMUS_REF`** (§6, 26 Dec) | vidimus `main` green; **this branch green on the pin `51e80ec`** at `1c1aa31`; PR #5 green at `3b12f60` (§5) | D2: merges, by the owner |
| **A2** Sidecar authentication, threat model, red-team set | yes | yes, deterministic layers | authentication only | yes, same layers up to `2f40930`; the v4 cases not yet (not pushed) | **63 cases, 59 attacks counted, on four surfaces: the criterion of 30 is met at the deterministic layers** (`eval/BENCHMARK-V3.md` §1.6). 49 attacks stopped when a corpus baseline is configured, 44 without. 10 open exposures. The first sidecar run let 4 of 15 through; 3 were fixed. Live group G2 needs paid calls, so the documented pass rate against a real model does not exist yet |
| **A3** Run manifests and reconciliation | yes | yes | yes: also a run that breaks half-way, recorded as `failed` with its verdicts kept | vidimus side green | AWS App Runner has no persistent volume; Fly never deployed (D4) |
| **A4** Grounding check and evidence navigator | yes | yes | yes; 13 checks in a headless browser (script not in the repository) | yes, without the browser checks | synthetic clauses only; grounding with a real model needs paid calls |
| **A5** Provenance, authenticated receiver, observability | yes | yes | spans of a run stored by the real receiver, in memory and in DuckDB | vidimus side green | **Correction:** this register said that telemetry was done. The module existed but the pipeline never called it, and the receiver kept only the last span. Both fixed on 24 Dec. The original also planned to use judge agreement (κ) here: the library has it, this application does not use it |
| **A6** Metrics and signing service | yes | yes | yes, 401/200 checked on the live stack | vidimus side green | merge of PR #6 |
| **A7** Evaluation v3 | pre-registered; free part and paired statistics of the stored results | yes | – | yes, free part | paid part blocked. 40 items: no v1/v2 difference established, none excluded (`EVAL.md`) |
| **A8** Optimise and federate modules | yes | yes | no | vidimus side green | merge of PR #6; not used by this application |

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

Research, in vidimus `research/` and `src/vidimus/neurosym`. **Nothing was trained for this register.** On 24–25 Dec the six saved B4 weight files were re-scored on the CPU, on the validation items only, and the SafeTensors export was checked against its checkpoint. Everything else was read on 24 Dec
from the receipts of the runs of 21–23 Dec (one RTX 4090, one seed), which are not in the repositories. `research/tests` was not re-run (reported: 269 passed, 5 skipped for lack of CUDA).

| item | done, with evidence | still open |
|---|---|---|
| **B1** Corpus pipeline and tokenizer | WikiText-103 prepared; 16,384-token vocabulary, 1.2 tokens per word, checked against a reference implementation | **licensed industrial corpus**: a written position on 3GPP/ETSI derivatives; statistics per source |
| **B2** Pretraining ladder | one model: 98.3 M parameters, 488 M tokens (about 5 per parameter, a quarter of the usual budget), 1.38 h; throughput measured for 30, 57 and 124 M | **not satisfied**: the ladder needs its other sizes at one context length. No scaling claim |
| **B3** Continued pretraining | run; **its gate failed**: general loss 3.452 → 4.081 (+18.2 %, budget +5 %) | another replay mixture or learning rate, on a real domain corpus. The corpus used was a subset of the pretraining data |
| **B4** SFT, LoRA, QLoRA | six variants, 200 validation items: 36.5–46.0 % against a majority baseline of 79.5 % [73.4, 84.5]. **Gate failed.** The baseline was refitted on the training split (23 Dec): the same 79.5 % | a variant above the baseline. **Replicated on 24 Dec:** the six weight files give exactly the recorded scores, in total and per task. Paired comparison, now possible (exact McNemar, Holm over 15 pairs; exploratory, one seed): **6 of 15 pairs differ**. In each, LoRA or QLoRA without continued pretraining beats full fine-tuning (with or without) or QLoRA with continued pretraining. All variants remain below the baseline. The sealed test split has never been scored. 89 % of the 13-grams tested occur in the pretraining text |
| **B5** RLVR, DPO, process reward models | gate implemented | **blocked by B4**, as designed; nothing trained |
| **B6** Neuro-symbolic verification | 30 of 30 on hand-written cases; in the library | real specification text; the comparison with a language model used a stub |
| **B7** Interpretability | run on the GPU. Probing **inconclusive** (277 training examples for 768 dimensions, 4 of 395 in the minority class); patching shows **no localisation** (4 prompt pairs, every layer recovers); ablation effects −0.20 to +3.24 nats | more, balanced examples or a reduced dimension; harder prompt pairs |
| **B8** Inference and quantisation | run on the GPU: prefill 148,163 tokens/s at best, decoding 2.66 ms per token without a cache; nf4 3.88 times smaller, loss +0.034, prefill at 0.28 of the speed; bf16 twice smaller, +0.0006 | 4,080 tokens and no interval; effect on task accuracy not measured; cached decoding |
| **B9** Experiment tracking and attestation | six historical records intact (hash and signature; two signing formats, both recognised). Retrospective statement prepared **unsigned**, over 39 files of B2–B8 and the export. Key handling fixed on `feat/release-preparation` | **identity and time not established for any record**; the statement is unsigned until the owner names a key (§4, D11) |
| **B10** Preparation of the distribution on Hugging Face | **package assembled locally** for the pretrained model (25 Dec), §3.1 | **not satisfied**: licence and checkpoints undecided (D12); publication blocked |

**Gaps found in B9 on 24 Dec, and a third on 25 Dec.** (1) The signed record of the adaptation run covers an earlier `b4.json` with **four** variants, and an earlier `b5.json`; the final six-variant
file is not the one it signs. Only the signed baseline recomputation of 23 Dec names the final file by hash. The original register calls the six variants "attested": that is not
established. (2) The pretraining record and the post-training record were signed with throw-away keys: they are intact, but nothing shows who signed them. Neither can be repaired by editing: it takes a new record, signed with a registered key, that says what it covers and when. (3) **No key was registered before it signed.** `ensure_signing_key()` looked for a file name that nothing writes, so each `attest` or `rebaseline` call created a key and listed it in the same second. Three records say that their key was registered before them, which is not true. One listed key, `47c1fa5f…`, signs no surviving record; its origin is unknown. Also: B6 was never attested; the six B4 weight files and the export are covered by no record; no B3–B8 receipt records the code commit. Fixed in code, not in the records: `vidimus` `feat/release-preparation`, `docs/RELEASE_PREPARATION.md` §3.

(The B numbers of `PROJECT1-RELEASE-PLAN.md` §3 are blockers, a different list. §4 cites that list.)

### 3.1 B10: definition and state

**Definition (owner, 24 Dec 2026).** Preparation of the distribution of the models and of the experimental results on Hugging Face: model cards, licences, metadata, evaluation
results, scientific limits, authorised checkpoints and reproducibility instructions. **It is not an authorisation to publish.**

**Checked against the original.** Its board reads: "B10 | Hugging Face publication | Blocked | Explicit approval; licensing position". Its guardrails exclude any Hugging Face upload, and one of its session reports lists "the publication package" as not done.
Same subject and same two blockers. The difference: the original names the publication itself and does not list the contents; the list above comes from the owner's definition. So the preparation can go on, and the publication stays blocked.

| part | state | missing |
|---|---|---|
| Model cards | generated for the pretrained model (22 Dec), limits first; **corrected 25 Dec** in `cards.py` (tokens seen, real commit, `model-index`, licence provenance, no absolute path) and generated into the local package | no card for the adapted models, deliberately: their gates failed. (Was:) the token count is the budget, badly formatted (`487965484.0000`; 487,882,752 were seen); the commit to check out is a placeholder (`a5a9ec4` in the signed record). No card for the adapted models |
| Licences | **checked 24–25 Dec.** The parquet files are byte-identical to `Salesforce/wikitext` at `b08601e`. The authors' 2016 page says CC BY-SA without a version. Wikimedia's terms of 2016 say CC BY-SA 3.0 and GFDL. CC BY-SA 3.0 adaptations may use a later version. **Proposal:** weights and tokenizer under CC BY-SA 4.0 with attribution (28,882 article titles in the training split) and a change notice; code under Apache-2.0; no GFDL | **owner's decision**, in writing. Not legal advice |
| Metadata | language, library, dataset, task; **25 Dec:** `model-index`, `eval_results.json`, tokenizer and generation configuration. The tokenizer configuration declares the model's inputs: without it the fast tokenizer returns `token_type_ids`, which moved this model's logits by up to 9 | – |
| Evaluation results | pretrained model: perplexity 31.85 on 291,643 test tokens; 6.3 % of the sampled test 13-grams occur in the training text | one run, so no interval between runs. The negative results of B3, B4 and B7 must be distributed with the rest |
| Scientific limits | in the card and in the experiment report | B3 to B8, as in the table above |
| **Authorised checkpoints** | **none.** Candidate: the SafeTensors export of the pretrained model. **Checked 24 Dec:** its 148 tensors are bit-identical to the checkpoint, and loaded by `transformers` alone it gives a test perplexity of 31.843 on the CPU, against 31.849 recorded on the GPU | owner's authorisation, file by file. Not candidates: raw training checkpoints (pickle files that also hold the optimiser), B3 and B4 weights (gates failed), anything derived from restricted text |
| Reproducibility | scripts, seeds, data hashes and commit recorded; **25 Dec:** `REPRODUCIBILITY.md` with the commit, the data revision and the training run's `pip freeze`; the package itself rebuilds byte-identically | a run from a clean checkout (needs GPU time). Identical weights are not expected (performance mode) |
| Provenance | signed records; unsigned retrospective statement | gaps 1–3 above; a signature by a key listed beforehand; a time proof if wanted |

### 3.2 What keeps Project 1 open

| needs | items |
|---|---|
| nobody: software or writing | nothing that does not wait for a decision below |
| the owner's decision | A1 (merges, pin), A3 (first deployment), B1 and B10 (licences), B10 (checkpoints), B9 (a key, D11), A2 (rules v3 for the open exposures), pushing the two local branches |
| paid calls | A2 (live group), A4 (grounding with a real model), A7 |
| GPU time and permission to train | B2, B3, B4, then B5; B7 and B8 for wider measurements |
| a licensed corpus | B1, B3, B6, and any claim about real specifications |

## 4. Decisions and blockers

| # | what | who |
|---|---|---|
| D1 | **Done: the pin is `51e80ec` and CI tests it.** Vidimus PR #6 merged as `51e80ec`, CI of `main` green on it; the owner authorised the pin on that exact SHA and removed the temporary repository variables. First runs (09:17 UTC): PR #5 red at its resolver test, because a variable was still visible to the workflow (its test fails only then; reproduced locally), so the green run of `990936e` did not establish the pin. `1c1aa31` adds a public annotation of the resolved ref. After the removal: PR #5's pull-request run re-run green, 4 of 4, the owner reading `51e80ec` in its logs; run 51929684306 of `1c1aa31` green, 5 of 5, the annotations of `vidimus-svc`, `selfhost` and `integration` each reading `51e80ec… — the pin of vidimus-svc/requirements.txt` (node and backup do not install vidimus). In CI the sidecar images receive that SHA as build argument, so they install the pinned commit through the override path of the Dockerfile; the `requirements.txt` path itself was built locally (26 Dec). **Added to CI, not pushed yet:** `.github/scripts/check-pinned-image.sh` builds the test stage and the default image from `requirements.txt` alone, with no `VIDIMUS_REF` build argument, and fails unless the vidimus commit recorded in the image is the pin. So CI will test both paths: the override path with the exact SHA, and the production path from `requirements.txt` | – |
| D2 | Merge order: vidimus governance (D6) and vidimus PR #6 **done**; then PR #5 here with the new pin, then this branch. Merge commits only | owner |
| D3 | **Resolved.** `main` also green since, 11 of 11 (run 51589092152). The ARM64 job of vidimus PR #6 never got a `macos-15` runner. It now runs on `macos-26` (`f75710f`); the three macOS jobs ran and passed | – |
| D4 | First Fly deployment, and there the check that a manifest survives a stop | owner |
| D5 | One copy of each clause per organisation: needs every specification ingested again (paid embeddings). Until then a conflicting ingestion is refused | owner |
| D6 | **Done.** Vidimus governance merged by the owner (PR #7). The GitHub settings of `docs/GITHUB_SETTINGS.md` there were not verified: they are not visible without the owner's access | owner: confirm |
| D7 | **Done: PR #6 merged by the owner on 26 Dec 2026, 08:40 UTC (`51e80ec`).** Last substantial cryptographic commit of PR #6: `9697309`, 24 Dec 13:20 UTC; CI finished 13:43 UTC. Not before **25 Dec 2026, 13:43 UTC**: re-read the diff, then merge with a merge commit. Any new commit there restarts the delay | owner |
| D8 | **Corrected, signed off, pushed, green in CI** (`6206b15`, `e2e806d`, `9697309`): `reconcile()` accepted a commitment signed after the run, a failed run, wrong counters and unknown signers. This branch needs those commits | – |
| D9 | **13 npm advisories left (9 high, 4 moderate, 0 critical)**; each fix is a major version: LangChain 1.x, zod 4, Next 16, exceljs. Reading of this code: LangSmith is not configured; `unzipper` is only used to read a workbook, which only a test does; PostCSS runs at build time on our own CSS; the zod limits here are on strings, not on collections. Reachability was read, not proven | owner: accept, or plan the upgrades after the merge |
| D10 | Specifications must be ingested again to benefit from parser v2 (paid embeddings) | owner |
| D11 | **Signing key for B9** (options: vidimus `docs/B9_SIGNING_KEY_DECISION.md`). The current list has five current keys and is **rejected** by `vidimus.audit.trust`; signing refuses it. Either create one persistent key, list and publish it, and only then sign (recommended); or reuse an existing listed key (all five were created and listed by the runs themselves). Explain or retire `47c1fa5f…`. Optional time proof (RFC 3161, OpenTimestamps or a public commit of the hash; each sends only a hash). Nothing is signed until then | owner |
| D12 | **Licence and checkpoints for B10**: accept or change the CC BY-SA 4.0 proposal; authorise the export file by file | owner |
| B4–B7, B10 | paid evaluation, licensed corpus, GPU run, production key: `PROJECT1-RELEASE-PLAN.md` §3 | owner |

## 5. CI

| commit | result |
|---|---|
| spec-conformance `9cda831` | **red** (run 51487269997): `vidimus-svc` and the self-hosted stack failed; node build and backup restore passed |
| vidimus `27cc6b4` (PR #6) | Linux and other jobs green, macOS cancelled (D3), "Build distribution" skipped (run 51541977946) |
| vidimus `f75710f` (PR #6) | **green, 11 of 11 jobs ran and passed** (run 51563274501): lint and types; Ubuntu and Windows 3.10, 3.11, 3.12; macOS Intel 3.10, 3.12; macOS 26 ARM64 3.11; Build distribution |
| vidimus `7463529` (PR #6) | **green, 12 of 12** (runs 51594718040 and 51594718047): lint and types; Ubuntu and Windows 3.10, 3.11, 3.12; macOS Intel 3.10, 3.12; macOS 26 ARM64 3.11; Build distribution; DCO |
| vidimus `main` `3f8018f` | **green, 11 of 11** (run 51589092152, re-run by the owner; read from the GitHub API on 25 Dec). An earlier reading of this run found the `macos-26` job without a runner |
| spec-conformance `d8abbb1` | **red as expected** (run 51560091838). Passed: node build with unit tests, backup restore. Failed: `vidimus-svc` at the preflight step, `selfhost`, `integration`. The same image build with vidimus `main` was reproduced locally and stops at `preflight.py`; the job logs themselves were not readable. All three pass locally with `VIDIMUS_REF=27cc6b4` |
| spec-conformance `0b7e0ee` | **red as expected** (run 51560770094): the same two jobs passed, the same three failed |
| spec-conformance `03463ac` | **red as expected** (run 51585339636): node build and backup passed; `vidimus-svc`, `selfhost`, `integration` failed for lack of PR #6 in vidimus `main` |
| spec-conformance `9adfdbf` | **green, 5 of 5 jobs** (run 51603470253): node build with unit tests and vitest, `vidimus-svc`, `selfhost`, `integration`, backup and restore. It did not test vidimus `main`, which lacks the modules that `preflight.py` requires: the repository variable `VIDIMUS_REF` must be set. Its value is not readable from outside (inference: `feat/run-manifest`). **This does not validate the pin**, which is still `f031962`. Run locally only: Fly persistence without Fly, 13 browser checks |
| vidimus `main` `51e80ec` (merge of PR #6) | **green, 11 of 11** (run 51923139024, read from the GitHub API on 26 Dec; not re-run): lint and types; Ubuntu and Windows 3.10, 3.11, 3.12; macOS Intel 3.10, 3.12; macOS 26 ARM64 3.11; Build distribution |
| spec-conformance `3b12f60` (PR #5) | **pull-request run 51927101809 green, 4 of 4, at attempt 2** (re-run by the owner after removing the variables; the owner reports `51e80ec` in the logs, not readable here). Push run 51927092403: red, single attempt, not re-run. First attempts **red**: `vidimus-svc` fails at the step "Resolve the vidimus ref" (exit code 1, read from the public annotations; the log needs admin rights); node, self-hosted stack, backup and restore pass. Cause inferred and reproduced locally: a non-empty `VIDIMUS_REF` or `VIDIMUS_MATCH_BRANCH` in the job (D1) |
| spec-conformance `990936e` | **green, 5 of 5** (run 51927095683): node, `vidimus-svc`, self-hosted stack, integration, backup and restore. **Does not establish the pin**: which vidimus ref the jobs resolved is not readable from outside, and the PR #5 run of the same minute points to a variable still set (D1) |
| spec-conformance `1c1aa31` | **green, 5 of 5, on the pin** (run 51929684306): node, `vidimus-svc`, self-hosted stack, integration, backup and restore. Annotations of `vidimus-svc`, `selfhost` and `integration`: `51e80ecc0bd97a2ee957e3e76c9ad7a4dada03e7 — the pin of vidimus-svc/requirements.txt`, no warning; read from the public check-runs API |
| later commits | GitHub Actions page of the branch; add a line here when the result changes |

This branch, pushed with PR #5's resolver, resolves vidimus to the pin `51e80ec` unless `VIDIMUS_REF` or `VIDIMUS_MATCH_BRANCH` is set in the job. Since `1c1aa31` each job that uses vidimus states the ref in an annotation; run 51929684306 is the first shown to test the pin.

## 6. Log

| date | entry |
|---|---|
| 24 Dec 2026 | Register reconstructed. Sidecar image, CI install, deployment token, Terraform syntax repaired; A4 navigator; integration bench; manifests persistent on Fly (configuration and tests only); conflicting shared ingestion refused; Postgres readiness race fixed in Compose and in the backup test. |
| 24 Dec 2026 | Vidimus: ARM64 runner moved to `macos-26`, PR #6 CI 11/11. Governance audited and rewritten on its own branch; description, risk analysis and changelog entry of PR #6 prepared there (`docs/pull-requests/0006-run-manifest.md`). Nothing merged, tagged or published; pin unchanged. |
| 24 Dec 2026 | Defects of `reconcile()` corrected before PR #6 is merged, at the owner's request (D8). Sidecar, client, pipeline and run page adapted. The pipeline used to date the assessment from before extraction, and to count abstentions by row. Nothing merged, tagged or published; pin unchanged. |
| 24 Dec 2026 | Governance merged (PR #7); PR #6 signed off, pushed and green, left untouched. Here: runs of 12 requirements or more no longer fail, failed runs keep their verdicts, parser v2, stricter citation guard, document checks, telemetry really connected, paired statistics of the stored results, corpus admission check. §2 and §3 rewritten as A1–A8 and B1–B10. Nothing merged, tagged, published, deployed or trained; pin unchanged. |
| 24 Dec 2026 | B10 defined by the owner and checked against the original register (revision 32). §3 corrected from the experiment receipts: B3 failed its gate, B7 and B8 ran on the GPU, the B4 baseline was recomputed; two attestation gaps recorded (B9). A2 brought back to its original criterion (30 cases). Project 1 stays open. Nothing published, deployed or trained. |
| 25 Dec 2026 | A2: red-team set v4, 63 cases on four surfaces. The first sidecar run let 4 of 15 through; 3 fixed (run id, verdict values, confidence range). 10 exposures open, rules not changed. One test request reached OpenRouter with a fake key and was refused (401, no cost); network now blocked in that runner. B4 replicated exactly on the CPU, paired comparison computed. Export checked against the checkpoint. B9: key defect found and fixed in code, retrospective statement prepared unsigned, six historical records intact. Licences of the training data checked. **Committed locally in both repositories, nothing pushed**, nothing merged, tagged, published, deployed or trained; no key created; pin unchanged. |
| 25 Dec 2026 | Local validation of `eace9e9` and of this commit, with vidimus `7463529` (the CI rule): types, lint, unit tests, vitest 124/124, sidecar suites with the red-team cases, Next.js build, application image, sidecar test and runtime images, integration 13/13, self-hosted network isolation, backup and restore, Fly configuration and manifest survival: all passed. Without `VIDIMUS_REF` the sidecar image stops at `preflight.py`, as expected while the pin lacks PR #6. Vidimus `feat/release-preparation`: B10 package assembled locally and rebuilt byte-identically; `cards.py` corrected; tokenizer defect (`token_type_ids`) found and avoided; 28,231 articles attributed; B9 key decision prepared, and the current trusted-key list found invalid for `vidimus.audit.trust`. Library suite 496 passed, 8 skipped; `ruff`, `format`, `mypy` clean. Vidimus `main` CI read as green, 11/11. Scans of both branches before push: no secret, no model or data file, no Signed-off-by. Nothing pushed, merged, tagged, published, deployed or trained; no key created or used; pin unchanged. B4, B9 and B10 stay open. |
| 26 Dec 2026 | Vidimus PR #6 merged by the owner (`51e80ec`); `main` CI read as green, 11/11. With the owner's authorisation the pin moves to `51e80ec`: commit `3b12f60` on PR #5's branch (`fix/pypi-distribution-name`), merged into this branch with a merge commit; conflicts in the CI workflow and the resolver test resolved by keeping both sides; docs that said the pin predated the sidecar's needs corrected. **Validated locally with no `VIDIMUS_REF` set** (vidimus-audit 0.1.0a4 installed from `51e80ec`, checked by its recorded commit): PR #5's branch alone, its six sidecar suites and both images; this branch, resolver test (also with both variables set), preflight and the 14 sidecar suites, sidecar test and runtime images built from `requirements.txt`, integration 13/13, Fly configuration and manifest survival, self-hosted network isolation, backup and restore, types, lint, unit tests, vitest 124/124, Next.js build, application image: all passed. Nothing pushed, merged, tagged, published, deployed or trained. |
| 26 Dec 2026 | Owner removed the repository variable `VIDIMUS_REF` and authorised the push of `3b12f60` and `990936e`; both pushed (fast-forward). CI: this branch green 5/5; PR #5 red at its resolver test, which locally fails only when `VIDIMUS_REF` or `VIDIMUS_MATCH_BRANCH` is non-empty, so a variable was most likely still visible to the runs (inference; logs not readable). The green run therefore does not establish the pin. Annotation of the resolved ref prepared and committed locally, not pushed. Nothing merged, tagged, published, deployed or trained; `feat/release-preparation` not pushed. |
| 26 Dec 2026 | Owner removed the temporary variables, re-ran PR #5 (green 4/4, `51e80ec` in its logs) and authorised the push of `1c1aa31`. Run 51929684306: 5 of 5 green, the three jobs that use vidimus annotated with the pin `51e80ec`. D1 closed. Nothing merged, tagged, published, deployed or trained; `feat/release-preparation` not pushed. |
| 26 Dec 2026 | PR #5 merged by the owner; `main` CI green, 4/4 (run 51930844541). `origin/main` merged into this branch with a merge commit; no file changed (PR #5 was already in); the MCP test fix of `eace9e9` kept. New CI step: sidecar test stage and default image built from `requirements.txt` alone, no `VIDIMUS_REF` build argument, checked to hold vidimus `51e80ec`. Locally, with no `VIDIMUS_REF`: the new check passes, and fails as intended on an image holding `7463529`; resolver test, preflight and 14 sidecar suites, CI-style images and Fly manifest survival with the exact SHA, integration 13/13, network isolation, backup and restore, tsc, lint, unit tests, vitest 124/124, Next.js build, application image: all passed. Not pushed; not yet run in CI. Nothing merged, published or deployed. |
| 28 Dec 2026 | Module review on `feat/module-hardening` (local, not pushed): seven focused fixes with tests, no paid call, stand-in model and embedder, invented text. Search over several specs ranked as one list and embedded once; navigator replies and extraction section labels validated; optional keyword and hybrid seeds (reciprocal rank fusion, Lucene-safe query; default stays vector, quality not measured); navigator lists de-duplicated and bounded; Excel cell limit; spans for the manifest commitment and store. vitest 124 → 157, integration 13 → 16, unit tests, lint, types and build pass. No CI run. Details and what remains: `docs/MODULE_REVIEW_2026-12.md`. |
