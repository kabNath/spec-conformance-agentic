# Scientific status of Project 1 (A1–A8, B1–B10)

> **Update of 31 Dec 2026.** The current status of every workstream is in `docs/REGISTER_18_WORKSTREAMS_2026-12-31.md`. B3 and B4 now pass their pre-registered criteria, within their stated scope; B5 is inconclusive (RLVR) and negative (DPO); B7 v2 and B8 v2 have run. The text below is the analysis of 28 Dec, kept as it was.

Written 28 Dec 2026. **Nothing was trained, run on a GPU, or sent to a paid model for this document.** No experiment file, checkpoint,
record or attestation was modified. The checks below read stored outputs only: the experiment receipts, the committed result files of
this repository, and the signed records, with small CPU-only Python and the read-only verifier of vidimus
(`research.tracking.reattest.integrity` and `examine`, `vidimus.audit.trust.load_trusted_keys`, from `feat/release-preparation` at
`a6de69c`).

**Second pass, 28 Dec 2026.** The nine results first classed "reported only", and the A4 browser checks, were searched for evidence:
stored outputs, logs, receipts, the Git history of both repositories, and CI records readable without credentials (§3.1). Again nothing
was trained, run on a GPU, re-measured or sent to a paid model. Public data read, without an account or key and sending nothing about
the owner: the GitHub API (job list of run 52237928430) and the Hugging Face API (file hashes of `Salesforce/wikitext` at revision
`b08601e`). Every result still rests on one run; this pass changes classes of evidence, not results.

Evidence paths:

- `eval/…`, `docs/…`, `EVAL.md`: this repository.
- Everything else (`receipts/`, `runs/`, `adapt/`, `advanced/`, `release-prep-20261224/`, `benchmark_*.log`, `smoke_runs/`,
  `trusted-keys.json`): relative to the experiment working directory (`$AIB_WORK`, as in vidimus `docs/RELEASE_PREPARATION.md`).
  That directory is not in either repository.
- vidimus `docs/RELEASE_PREPARATION.md` is cited as RP.

Project 1 is **not complete**. This document does not close any workstream. The companion `docs/PROTOCOLS_REMAINING.md` gives the
protocols of the remaining experiments.

## 1. Summary

**61 claimed experimental results** were listed from the register (`docs/EXECUTION_REGISTER.md`), `eval/BENCHMARK-V3.md`, `EVAL.md`
and RP:

| class | count | meaning |
|---|---|---|
| verified from receipt | **48** | the number was recomputed or read again from the stored output (or, for one claim, from a passing CI step whose test asserts it), and matches; intervals recomputed where the counts allow |
| partially evidenced | **7** | part of the claim is supported by a stored file or record; the rest has no stored output (§3.1 says exactly what is missing) |
| reported only | **0** | (first pass: 9) |
| mismatch | **6** | the document and the evidence disagree, or the cited evidence no longer shows the claim (§4) |
| missing evidence | **0** | (first pass: 1, A4-1; a log and script of the A4 checks were then found outside both repositories, §3.1) |

Changes from the first pass: A7-5, A7-13 and A7-15 moved from "reported only" to verified; A2-6, A3-6, B1-2, B1-3, B9-6 and B10-5
moved from "reported only" to partially evidenced; A4-1 moved from missing evidence to partially evidenced. Total unchanged: 61.

None of the six mismatches changes a gate, a criterion or the direction of a result. Four are wording or reference errors in the
documents; two concern the paid-call figures of `eval/BENCHMARK-V3.md` §5, which the owner uses to approve the v3 budget.

Negative results stay negative: **B3 failed its gate, B4 failed its gate, B5 is blocked by B4's gate, B7 is inconclusive.** The B4
paired comparison is exploratory and does not change the gate.

CI facts read from the public GitHub API on 28 Dec 2026 (not experimental results, not counted above): vidimus `main` `51e80ec`, run
51923139024, success; spec-conformance `main` `8921e4f`, run 51930844541, success; spec-conformance `main` **`198c25f`** (merge of
PR #6), run 52237928430, success. The register's §1 still describes `main` as `8921e4f`.

## 2. Status per workstream

Categories: **implemented**; **tested locally**; **validated in CI**; **validated experimentally** (a measurement on real models or
real data, with its scope); **inconclusive**; **incomplete** (what is missing); **blocked** (by whom). "–" means not applicable.
A simulation, a stub or synthetic text is never counted as experimental validation.

### 2.1 A1–A8 (software of the platform)

| item | implemented | tested locally | validated in CI | validated experimentally | inconclusive | incomplete | blocked |
|---|---|---|---|---|---|---|---|
| **A1** Consolidation | yes | yes (register §6, 26 Dec) | yes: both `main` green (above) | – | – | vidimus `feat/release-preparation` split on 28 Dec into `feat/b9-signing-keys` and `feat/b4-b10-release-tools`, both local, checked to lose nothing (register §1) | owner: push and merge |
| **A2** Sidecar auth, threat model, red-team | yes | yes: 63 cases, four surfaces (§3, A2-1…5) | yes: `npm run test:unit` runs `eval-redteam` and `eval-redteam-document`, and the sidecar job runs `test_redteam.py`; `main` green at `198c25f` | **no**: deterministic layers only. The count criterion (≥ 30 attempts on three surfaces) is met; these counts are not rates | – | 10 open exposures; G2 (models in the loop) not run | owner: rules v3 for the open exposures; owner: paid budget and key for G2 |
| **A3** Run manifests, reconciliation | yes | yes | yes: vidimus side; the failed half-way run kept as `failed` is an integration test in this repository's CI (A3-6) | – | – | a killed process keeps nothing (needs a queue; interrupted-run handling in progress, D18, local, not merged, not CI-verified); manifest survival never tested on a real Fly deployment | owner: first deployment (D4) |
| **A4** Grounding check, evidence navigator | yes | yes; the 13 historical browser checks of 24 Dec are **not evidenced in either repository**: their script and output log survive only in a temporary working directory (A4-1) | yes, without the browser checks | **no**: synthetic clauses only | – | grounding with a real model; reproducible browser tests in progress on `test/navigator-browser` (local, not merged, not CI-verified); they do not evidence the historical checks retroactively | paid calls (owner); licensed corpus |
| **A5** Provenance, receiver, observability | yes | yes (reported) | yes, vidimus side | – | – | judge agreement (κ) exists in the library, unused by the application | – |
| **A6** Metrics and signing service | yes | yes (401/200 on the live stack, reported) | yes | – | – | – | – |
| **A7** Evaluation v3 | pre-registered (`eval/BENCHMARK-V3.md`); free part done | yes | yes: `eval-statistics.ts --check`, `test-ablation.ts`, baselines self-test | **v1 and v2 only**: two paid passes each over 40 gold items of one specification (TS 38.331 extract), one assessor model. v2 primary criterion **met**, but exercised by only 4 false raw gaps (A7-9) | **v1 vs v2: no difference established, none excluded** (A7-10); v2 vs always-`conformant`: borderline (p = 0.0525) | v3 paid groups G1–G5 not run; gold set n = 40. Budget re-estimated 28 Dec (D17, `docs/PROTOCOLS_REMAINING.md` §B) | owner: 8 USD budget and a key used by the owner (release plan B4/B5) |
| **A8** Optimise and federate modules | yes (library) | yes | yes, vidimus side | **no**: no federated or allocation experiment exists | – | not used by this application | real federation needs ≥ 3 independent parties (`MIN_PARTIES = 3`) |

### 2.2 B1–B10 (research, vidimus `research/` and `src/vidimus/neurosym`)

All runs: one RTX 4090, **one seed**, 21–23 Dec 2026. `research/tests` is **not** in vidimus CI (`testpaths = ["tests"]`); "validated
in CI" below therefore means the library code only.

| item | implemented | tested locally | validated in CI | validated experimentally | inconclusive | incomplete | blocked |
|---|---|---|---|---|---|---|---|
| **B1** Corpus pipeline, tokenizer | yes | yes (receipts; research suite 269 passed, 5 skipped, stated in a commit message only, B9-6) | no (research tests not in CI; CPU-only research tests in CI in progress on vidimus `ci/research-tests`, D16, local, not merged) | on WikiText-103 only: 16,384-token vocabulary, 1.2 tokens/word, lossless round trip (B1-1); the four source files are byte-identical to `Salesforce/wikitext` at `b08601e` (B1-3) | – | licensed industrial corpus; per-source statistics | owner: written licence position (3GPP/ETSI/O-RAN) |
| **B2** Pretraining ladder | yes | yes | no | **one model**: 98.3 M parameters, 487.9 M tokens, test perplexity 31.849, one run (B2-1…4). Throughput of three rungs measured (B2-5) | – | **ladder not satisfied**: rungs at different contexts; only one size trained. **No scaling claim** | owner: GPU time and permission to train; design decision (§2.3) |
| **B3** Continued pretraining | yes | yes | no | run once: **gate failed** (+18.21 % general loss, budget +5 %) — a negative result | – | a real domain corpus; another replay mixture or learning rate | licensed corpus; GPU and permission to train |
| **B4** SFT, LoRA, QLoRA | yes | yes; CPU replication 6/6 (B4-3) | no | run once: **gate failed** — all six variants (36.5–46.0 %) below the 79.5 % majority baseline, disjoint intervals. Paired comparison: 6 of 15 pairs differ (exploratory) | – | a variant above the baseline (≥ 180/200 needed at n = 200); sealed test never scored; code state of `lora.py` not established | GPU and permission to train; depends on B2 (base) and B3 |
| **B5** RLVR, DPO, PRM | gates only | yes (gate tests) | no | **nothing trained** | – | everything | **B4's gate, by design.** Launch conditions in `docs/PROTOCOLS_REMAINING.md` P9; no workaround is proposed |
| **B6** Neuro-symbolic, DPLL | yes (library) | yes: 30/30 hand-written cases (symbolic); 43 extended cases and DPLL checked against exhaustive enumeration on vidimus `test/neurosym-dpll`, local (local, not merged, not CI-verified) | yes (library code) | **no**: hand-written cases; the language-model arm is a stub | – | real specification text; a real model arm | licensed corpus; model arm needs B4 to pass or paid calls |
| **B7** Interpretability | yes | yes | no | run on the GPU (B7-1…3) | **probing inconclusive** (277 training examples ≤ 769 = d + 1; 4 of 395 in the minority class); **patching: no localisation** (every layer recovers 1.0) | balanced data above d + 1 or reduced d; harder prompt pairs | owner: permission for a new measurement (CPU-feasible) |
| **B8** Inference, quantisation | yes | yes | no | run on the GPU, one run, no interval (B8-1, B8-2) | – | intervals; cached decoding; effect on task accuracy | GPU; task accuracy blocked by B4 |
| **B9** Tracking and attestation | yes; key handling fixed, now on `feat/b9-signing-keys` | yes | no (branch not pushed) | **integrity** of 6 historical records verified here (B9-1). **Identity and time: established for none** | – | B6 never attested; B4 weights, final `b5.json`, `b6.json` and the export covered by no historical record; statement unsigned | owner: key decision (D11) |
| **B10** Hugging Face preparation | package assembled locally | yes: checksums 13/13 verified here (B10-2) | no | export = checkpoint, 148/148 tensors, CPU perplexity 31.843 (receipt) | – | licence and checkpoints undecided; no card for adapted models (gates failed, deliberate); no reproduction from a clean checkout | owner: licence (D12) and per-file authorisation; GPU for the reproduction |

### 2.3 Design facts found while checking (not mismatches)

- **B2 rungs.** The 30 M and 57 M benchmarks ran at context 512, the 124 M at 1024 (`benchmark_*.log`), and all three use a
  50,304-token vocabulary, while the trained 98.3 M model uses 16,384. The first 124 M benchmark **failed** its resumption check
  (5 steps replayed, max |delta| 3.05e-5 against a tolerance of 1e-5, `smoke_runs/20261221T152041Z_124m_cuda`); three phase-5 reruns
  failed and the fourth passed (`…T152436Z_124m_cuda`). The register does not mention this.
- **B4 baseline interval.** `adapt/…/b4.json` (and `b5.json`) give the 159/200 majority baseline the interval [0.7284, 0.8407], which
  is neither Wilson [0.7337, 0.8451] nor Clopper–Pearson [0.7323, 0.8487]. The documents quote the Wilson interval of the signed
  recomputation (`b4_baseline.json`), which is the one the gate uses. The arm intervals in `b4.json` are Wilson and recompute exactly.
- **B4 training length.** Each arm's receipt records 7,310 training tokens (7–18 s on the GPU). LoRA does not adapt q/k/v
  (`adapted_surface_caveat`). These are design facts for a future protocol, not explanations of the failed gate.
- **B3 measured only the general loss.** `b3.json` holds no domain-loss figure, so the run cannot show what continued pretraining
  gained, only what it cost.
- **A7 v3 request.** `eval/BENCHMARK-V3.md` §1.5 says a v3 comparison must re-run the v2 configuration on the re-ingested graph; the
  §5 request (G1–G5) contains no such group and no re-ingestion embedding cost (D5, D10).
- **A7 resolution.** "A 20-point interval needs n = 97, a 10-point interval n = 385" uses the normal approximation; with Wilson the
  figures are 93 and 381. The 29.6-point width at n = 40 is Wilson and recomputes exactly.
- **A7 stability wording.** `EVAL.md` gives v1 run agreement as 38/40 (system errors as their own state) and, in the paired section,
  36/40 (`eval/statistics.json`, system errors counted as disagreement). Both are right under their own convention.
- **A7 corpus.** The v1 and v2 runs used the owner's copy of a TS 38.331 extract (`EVAL.md`, Corpus). `docs/CORPUS.md` admission
  did not exist then; no manifest entry is recorded for that use.

## 3. Verification table

V = verified from receipt; P = partially evidenced (§3.1); R = reported only; M = mismatch (§4); X = missing evidence. Rows changed
in the second pass carry "(2nd)".

### A2, A3–A6

| id | claim (source) | evidence | check | class |
|---|---|---|---|---|
| A2-1 | red-team v4: 63 cases on four surfaces, 59 attacks counted (BENCHMARK-V3 §1.6, register A2) | `eval/redteam-set.json` (36: 16 spec, 18 model reply, 2 document), `eval/redteam-document-results.json` (12), `eval/redteam-sidecar-results.json` (15) | counted; exclusions DM-06, EM-05 (controls), PI-03, DM-05 (resistance supplied) give 13 + 17 + 14 + 15 = 59 | V |
| A2-2 | 44 attacks stopped without a corpus baseline, 49 with one | same, `corpusIntegrity` | 11 set-file escapes without baseline, 6 with; 3 document escapes; 1 sidecar escape | V |
| A2-3 | 10 open exposures, 5 more only without baseline | same | PI-09, EM-11, EM-13, EM-14, EM-16, EM-18, UD-01…03, SC-13; PI-01, DM-03, DM-04, PI-06, PI-07 | V |
| A2-4 | all 15 new set cases and all 12 document cases came out as predicted, both gap-guard configurations | same | 15/15 under `verifier` and `lexical`; 12/12 | V |
| A2-5 | sidecar: 14 of 15 stopped after fixes (SC-13 open) | `eval/redteam-sidecar-results.json` | 14 blocked, SC-13 escapes | V |
| A2-6 | sidecar first run: 11 of 15 stopped | the result file holds only the run after the fixes; commit `eace9e9` (message and diff) | the diff shows three input checks added (run id `fullmatch`, verdict one of three values, confidences in [0, 1]), consistent with 4 → 1 escapes; no output of the first run is stored (2nd) | **P** |
| A2-7 | escapes of the v3 cases: 6 → 3 (v2 rules) → 0 (v2 rules + baseline) (§1.4) | `eval/redteam-results.json` | current file: PI-01, DM-03, DM-04 without baseline, none of the v3 cases with it | V |
| A2-8 | ablation A3: NOTEs off moves PI-02 and PI-04, DM-05 unchanged (§4.1, "`eval/redteam-results.json` → `ablationA3`") | same | current file: `moved: []`; the claimed result is in the file's version at `f243d80` (22 Dec) | **M** |
| A3-6 | A3/A5/A6 integration checks (failed run kept, spans stored, 401/200) (register §2) | `tests/integration/stack.itest.ts`, `vidimus-svc/test_auth.py`, CI run 52237928430 on `198c25f` (job list, public API) | failed half-way run: the test asserts `status: failed`, 2 of 4 verdicts kept, `no_omissions` failed, signatures valid; the `integration` job passed. 401/200: the sidecar job's authentication step passed. Spans stored by the real receiver from a pipeline run: no CI test (`scripts/test-telemetry.ts` says the network path is validated separately); vidimus CI tests the receiver alone (2nd) | **P** |

### A4, A7

| id | claim (source) | evidence | check | class |
|---|---|---|---|---|
| A4-1 | 13 checks in a headless browser (register A4, §5) | none in either repository or the experiment directory; a Playwright script, a launcher and an output log of 24 Dec (13 `ok` lines, page 200), plus three screenshots, survive in a temporary working directory of that session | the log lists the 13 checks as passed; the code commit checked, the seeded data and the environment (`next dev`, demo mode, a fake Clerk key) are recorded only in the launcher; nothing is signed (2nd) | **P** |
| A7-1 | model-free baselines, floor 42.5 % [28.5, 57.8] (BENCHMARK-V3 §1.1) | `eval/baselines-v3.json`, `eval/gold-set.json` (17/16/7) | Wilson recomputed for all five rows | V |
| A7-2 | n = 40 gives a 29.6-point interval; n = 97 and 385 for 20 and 10 points | same | 29.6 exact (Wilson); 97/385 under the normal approximation (§2.3) | V |
| A7-3 | v1 run 1: 27/40, 27/38, macro-F1 0.666, weighted-F1 0.744, confusion, by difficulty (EVAL.md) | `eval/results-run1.public.json` | recomputed from items and summary | V |
| A7-4 | v1 gating: coverage 24/38, committed 21/24, silent errors R06, R10, R17 | same | recomputed | V |
| A7-5 | v1 two-stage decomposition: 92.6 % given correct retrieval, 18.2 % otherwise | `eval/results-run1.public.json` items (`clause_outcome`, `verdict_correct`) | recomputed: harness classes give 24/26 and 3/12; counting R02 (gold 5.3.3.2, cited 5.3.14.1, the XREF example of EVAL.md's adjacent-match definition) as adjacent gives exactly 25/27 = 92.6 % and 2/11 = 18.2 % (R21, R31 are the 2 system errors) (2nd) | V |
| A7-6 | v1 stability 38/40; 36/37; cited clause 27/28 | `eval/results-run1/-run2.public.json` | 38/40 recomputed; see §2.3 for 36/40 | V |
| A7-7 | v1 calibration: raw ECE 0.145, CV ECE 0.023, top tranche 87.5 % [69.0, 95.7], 24 items | `eval/calibration-v1-runs.json` | file values match; not re-fitted | V |
| A7-8 | v2 per pass: 26/40, 27/40; coverage 22, 23; committed 21/22, 22/23; silent R25, R11; 0 system errors | `eval/results-v2-gapguard-{1,2}.public.json` | recomputed from items | V |
| A7-9 | v2 primary criterion met: zero committed false gaps, 0/17 [0, 18] | same, gold set | 0 committed `gap` with gold ≠ `gap` in both passes; Wilson upper 18.4 % | V |
| A7-10 | paired v1 → v2: correct +1.3 (8/7, p = 1), committed −1.3 (9/10, p = 1), committed-correct (10/9, p = 0.81), committed-wrong (2/3, p = 0.44) | `eval/statistics.json` | exact sign-flip test recomputed from the four result files for these four rows; retrieval row and bootstrap intervals not recomputed | V |
| A7-11 | v2 vs always-`conformant`: 16 up, 6 down, p = 0.0525 | same | p = 0.05248 | V |
| A7-12 | v2 calibration `cal-102be0bdb9d1`: raw ECE 0.132, CV 0.003, 52/80 covered, top tranche 26 items, 94.2 % [78.4, 98.7] | `eval/calibration.json` | file values match; not re-fitted | V |
| A7-13 | guard ablation, configuration (d) reproduces 80/80 outcomes | `scripts/test-ablation.ts` (exits 1 unless (d) reproduces every outcome of both v2 passes), in `npm run test:unit`; CI run 52237928430 on `198c25f`, step `npm run test:unit` **success** (public API) | the passing CI step is the evidence; not re-run here (2nd) | V |
| A7-14 | window 500: conformant recall 11/17 and 12/17 | `eval/results-v2-window500-{1,2}.public.json` | recomputed | V |
| A7-15 | costs: v2 0.5518 + 0.5684 USD, window arm 0.2957 USD (OpenRouter records); v1 0.52 USD | `generations[].cost` in `eval/results-v2-*.public.json` (per-call OpenRouter records); `cost.costUsd` in all six files | summed: gap-guard 0.5518 (255 records) and 0.5684 (260, 1 unresolved); window 0.1450 + 0.1507 = 0.2957 (13 of 184 unresolved). v1 files hold no records: 0.523/0.539 are list-price estimates (Sonnet 4.6 at 3/15 USD per M tokens) (2nd) | V |
| A7-16 | "At the v2 average (0.52 USD for 269 calls)" (BENCHMARK-V3 §5) | `eval/results-run1.public.json`, EVAL.md v2 | 0.52 USD / 269 calls is **v1 run 1** | **M** |
| A7-17 | "v2 spent ~0.88 USD of its 3 USD" (BENCHMARK-V3 §5) | `eval/PREREGISTRATION-gap-guard.md`, EVAL.md | no file supports 0.88 | **M** |

### B1–B10

| id | claim (source) | evidence | check | class |
|---|---|---|---|---|
| B1-1 | 16,384-token vocabulary, 1.2 tokens/word, lossless (register B1) | `receipts/tokenizer.json` | read | V |
| B1-2 | "checked against a reference implementation" | receipt `receipts/tokenizer.json` field `why_not_our_python_bpe`; `research/tests/test_bpe_reference_conformance.py` (since `81a7ef0`) | the test exists and compares merge application with `tokenizers` on 7 inline sentences; no stored output of a run before or during the 21 Dec pipeline; a 28 Dec local run is reported in vidimus `docs/RESEARCH_TESTS_IN_CI.md` (`ci/research-tests`) (2nd) | **P** |
| B1-3 | parquet files byte-identical to `Salesforce/wikitext` at `b08601e`; licence history (RP §4.4) | `data/corpus.manifest.json` `shards[].sha256`; Hugging Face API tree at revision `b08601e04326c79dfdd32d625aee71d232d685c3` (`lfs.oid`), read 28 Dec | byte identity **verified**: the 4 manifest hashes equal the 4 `lfs.oid` values and the files on disk re-hash to the same values today; the licence history (archived 2016 pages) was not re-read (2nd) | **P** |
| B2-1 | 98.3 M parameters, 487,882,752 tokens, 4.96 tokens/parameter (a quarter of 20/parameter), 1.38 h | `receipts/train.json` | 98,342,400; 4.961; 0.248 of the Chinchilla budget; 1.378 h | V |
| B2-2 | test perplexity 31.849, 3.4610 nats, 291,643 tokens, 285 windows | `runs/…/posttrain/evaluate.json` | exp(total NLL / tokens) = 31.8491 | V |
| B2-3 | contamination 6.325 % [5.996, 6.671], 20,000 sampled 13-grams | same | 1,265/20,000; Wilson [6.00, 6.67] | V |
| B2-4 | validation loss best 3.4906 at step 4,400, final 3.4991 | `runs/…/posttrain/plots.json` | read | V |
| B2-5 | throughput 30, 57, 124 M | `benchmark_*.log`, `smoke_runs/*/results.json` | 257,093 / 171,885 / 88,272 tokens/s (contexts 512, 512, 1024) | V |
| B3-1 | gate failed: 3.452 → 4.081, +18.2 %, budget +5 % | `adapt/…/b3.json` | +18.215 % recomputed | V |
| B4-1 | six variants 36.5–46.0 %, Wilson intervals (RP §2) | `adapt/…/b4.json` | 73, 92, 91, 78, 78, 74 of 200; all six intervals recompute exactly | V |
| B4-2 | majority baseline 159/200 = 79.5 % [73.4, 84.5]; refitted on train: same | `adapt/…/b4_baseline.json` | Wilson recomputed; honest = oracle = 159; see §2.3 | V |
| B4-3 | replication: six weight files give the recorded scores, total and per task | `release-prep-20261224/b9/replication/b4_replication_*.json` | 6/6 `same_total` and `same_per_task`, all against receipt `12e8aa81…` | V |
| B4-4 | paired comparison: 6 of 15 pairs differ after Holm (exploratory) | `…/b4_paired_comparison.json` | exact McNemar p and Holm decisions recomputed from the discordant counts: 15/15 identical; 6 significant | V |
| B4-5 | 89.1 % [88.8, 89.4] of task 13-grams occur in pretraining text | `adapt/…/prepare.json` | 33,542/37,631; Wilson [88.82, 89.44] | V |
| B4-6 | sealed test unchanged and never scored | `adapt/…/test_seal.json`, gate `test_split_unchanged` in `b4.json` | digest `baa39b47…` matches; "never scored" is an absence, consistent with the receipts | V |
| B5-1 | blocked by the B4 gate, nothing trained | `adapt/…/b5.json` | `status: blocked`, `blocked_by: b4_beats_majority_baseline` | V |
| B6-1 | 30/30 hand-written cases (symbolic); language-model arm is a stub | `advanced/…/b6.json` | 30/30 (Wilson lower bound 88.7 %); `llm_only_STUB` and `llm_plus_symbolic` flagged `is_stub` | V |
| B7-1 | probing inconclusive: 277 train / 118 test, d = 768, 4 of 395 minority | `advanced/…/b7/b7_probe.json` | all 12 layers `INCONCLUSIVE (capacity)` | V |
| B7-2 | patching: 4 prompt pairs, every layer recovers, no localisation | `…/b7_patching.json` | recovery 1.0 at all 12 layers, `localised: false`, `n_pairs: 4` | V |
| B7-3 | mean-ablation effects −0.20 to +3.24 nats | `…/b7_ablation.json` | −0.202 to +3.239 over 24 components | V |
| B8-1 | prefill up to 148,163 tokens/s; decode 2.66 ms/token without cache | `advanced/…/b8/b8_bench.json` | batch 4, length 256; 2.656 ms | V |
| B8-2 | nf4 3.88×, NLL +0.0338, 0.28× prefill; bf16 2×, +0.0006 | `…/b8_quantise.json` | read | V |
| B8-3 | evaluation set size: "4,080 tokens" (register B8) vs "4,096 validation tokens" (RP §4.3, `eval_results.json`) | same receipt: `eval_tokens: 4096`, verdict text "4,080 tokens" | documents disagree; the receipt itself states both | **M** |
| B9-1 | six historical records intact; two signing formats (register B9, RP §3.1) | the six records listed in `release-prep-20261224/b9/reattest-plan.json` | `reattest.integrity`: 6/6 ok; 2 "all fields signed", 4 "key_id added after signing" | V |
| B9-2 | keys listed in the same second they signed; two records' keys listed nowhere; `47c1fa5f…` signs no surviving record; the list is rejected by the trust layer | `trusted-keys.json`, records | lead 0 s for 4 records; 2 unlisted; `47c1fa5f` signs none of the six; `load_trusted_keys` raises "more than one current key" | V |
| B9-3 | the adaptation record signs an earlier `b4.json` and `b5.json` | `adapt/…/adaptation.record.signed.json` | signed digests `75613cf7…` (b4) and `1eb7bd89…` (b5) ≠ current `12e8aa81…` and `78fcc9c9…`; `prepare` and `b3` match | V |
| B9-4 | unsigned retrospective statement over 39 files, sha256 `d4fd9719…` | `release-prep-20261224/b9/retrospective-statement.unsigned.json` | statement hash matches; 39/39 file hashes match today; 29 files covered by no historical record | V |
| B9-5 | "the final `b4.json` as a file … covered by no historical record" (RP §3.3) | the statement lists `b4_baseline.json` as covering `b4.json` (it names `12e8aa81…`); the register says the same | RP contradicts its own statement and the register | **M** |
| B9-6 | research suite 269 passed, 5 skipped; library suite 504 tests | vidimus commit `78e914e` (23 Dec) message: "393 library tests, 269 research tests with 5 CUDA skips"; register §1.1 (28 Dec): `make check` 504 passed on the B9 and B4/B10 branches | counts stated in a commit message and the register; no stored test log of the 269 run; the same commit records that an earlier green report had been made without running the suites (2nd) | **P** |
| B10-1 | export: 148/148 tensors bit-identical; CPU perplexity 31.843 vs 31.849 | `release-prep-20261224/export-check.json` | receipt read; −0.000178 nats | V |
| B10-2 | package files checked by hash | `release-prep-20261224/package-pretrained/SHA256SUMS` | `sha256sum -c`: 13/13 OK; `model.safetensors` 393,716,352 bytes | V |
| B10-3 | 28,231 distinct article titles attributed | `…/package-pretrained/ATTRIBUTION.md` | 28,231 listed titles | V |
| B10-4 | "28,882 article titles in the training split" (register §3.1, Licences) | same | 28,882 appears nowhere else; the count is 28,231 | **M** |
| B10-5 | package rebuilds byte-identically; `transformers` loading checks; `token_type_ids` defect | `package-pretrained/tokenizer_config.json`; an output of the 28 Dec rebuild in a temporary working directory | rebuild: its 13 file hashes equal `SHA256SUMS` (13/13); the declared `model_input_names` is `["input_ids", "attention_mask"]`; the `transformers` checks and the measured logit shift (up to 9) have no stored output (2nd) | **P** |

### 3.1 Evidence search for the nine "reported only" results and A4-1 (second pass, 28 Dec 2026)

Searched: the experiment directory (receipts, `logs/`, `smoke_runs/`, the evidence archive), the committed result files, `git log -S`
and `git log --all -- <file>` in both repositories, commit messages, the job list of CI run 52237928430 (public GitHub API; step logs
need credentials and were not read), and the public Hugging Face API. Nothing was re-run or re-measured.

**Now verified (3).**

- **A7-5.** Recomputed from `eval/results-run1.public.json`: the v1 figures follow from the harness classes plus one reclassification
  that EVAL.md itself uses as its example (R02, cited 5.3.14.1 for gold 5.3.3.2, on the XREF chain). The harness figures 24/26 and 3/12,
  quoted in EVAL.md v2, stay the reproducible ones; both are now traced.
- **A7-13.** `scripts/test-ablation.ts` fails the `test:unit` step unless configuration (d) reproduces all 80 outcomes; that step passed
  on `main` `198c25f` (run 52237928430). Evidence of the CI kind, not a receipt of a separate run.
- **A7-15.** The OpenRouter generation records **are stored**, per call, in `generations[]` of the four v2 result files. The first pass
  missed them. The sums match EVAL.md to the fourth decimal. Consequence for §4 item 2: the "about 0.93 USD (records)" figure for the
  ~428 calls of v3 **is** reproducible (1.1202 USD / 515 calls = 0.002175 USD per call; × 428 = 0.931 USD), next to the list-price
  estimate of 1.29 USD. Both are estimates of a future spend.

**Partially evidenced (7): what is missing, and whether it can be re-measured cheaply on CPU without training.**

| id | supported by | missing | cheap CPU re-measure possible? |
|---|---|---|---|
| A2-6 | commit `eace9e9`: three input checks added in `vidimus-svc/main.py`, consistent with 3 cases fixed | the outcomes of the first sidecar run, per case | yes, deterministic: run `vidimus-svc/test_redteam.py` against the sidecar code of `eace9e9^`; no model, no key generated (RFC 8032 test keys) |
| A3-6 | CI: the failed-run integration test and the sidecar authentication step passed on `198c25f`; vidimus CI tests the receiver alone | a stored record that spans of a pipeline run reach and stay in the real receiver (in memory and DuckDB) | yes: a run of the integration stack with the receiver enabled, stand-in model, no paid call |
| A4-1 | an output log (13 `ok`), the Playwright script and three screenshots of 24 Dec, outside both repositories, in a temporary directory that may be cleared | the code commit the checks ran on; a stored, reproducible script in the repository; any CI run. New browser tests on `test/navigator-browser` are a **new** check, not evidence for the historical one | yes: the new tests, once merged, run on CPU with a local stack; the owner may want to preserve the 24 Dec files before they are cleared |
| B1-2 | receipt names the test; the test exists since `81a7ef0` | an output of the test from 21 Dec, and the `tokenizers` version it compared against | yes, seconds on CPU, no training (`test_bpe_reference_conformance.py` needs `tokenizers` or skips its cross-check) |
| B1-3 | byte identity verified (manifest = Hugging Face `lfs.oid` = files on disk) | the licence-history statements (2016 archived pages, Wikimedia terms) were not re-read | documentary, not a measurement: needs reading the archived pages, which this pass did not fetch |
| B9-6 | commit `78e914e` message; register §1.1 for 504 | a stored log of the 269-passed research run | library suite: yes, on CPU. The whole research suite: **no** under the current rules (some files train; 5 tests need CUDA) |
| B10-5 | `tokenizer_config.json` as described; the 28 Dec rebuild's 13 hashes equal `SHA256SUMS` (log outside the repositories) | stored output of the `transformers` loading checks and of the `token_type_ids` logit shift | yes, CPU inference on the local package; it is a new measurement on the model, so it needs the owner's go-ahead |

**Genuinely missing (none in full).** The parts listed as missing above have no stored output anywhere searched. None of the nine is
contradicted by what was found.

## 4. Mismatches in detail

> **Corrected on 28 Dec 2026**, after checking each against its source: 1–3 in `eval/BENCHMARK-V3.md` (§4.1 and §5), 4 and 6 in the register, 4 also in vidimus `docs/RELEASE_PREPARATION.md` (`feat/b4-b10-release-tools`), 5 in vidimus `docs/B9_ATTESTATIONS.md` (`feat/b9-signing-keys`). For 2, the "about 0.93 USD (records)" figure was later reproduced from the per-call records (§3.1, A7-15); `eval/BENCHMARK-V3.md` §5 now gives 0.93–1.29 USD. No gate, criterion or direction of a result changed.
>
> **Added in the second pass.** The "about 0.93 USD (records)" figure **is** reproducible from the per-call generation records stored in
> `eval/results-v2-gapguard-{1,2}.public.json` (§3.1, A7-15). The figures of item 2 below are therefore both traceable: about 0.93 USD
> at the recorded rate, about 1.29 USD at the files' list-price estimate.

1. **A2-8, ablation A3.** `eval/BENCHMARK-V3.md` §4.1 cites `eval/redteam-results.json` → `ablationA3` for "PI-02 and PI-04 move".
   The committed file was regenerated after `gap-check-v2` became the default (commits `be70cc2`, `eace9e9`); under v2 the NOTEs can no
   longer source `passage_words`, so switching them off moves nothing (`moved: []`). The measured result exists in the file's
   version at `f243d80`. Fix: cite that commit, or record the v1-rule ablation in its own file.
2. **A7-16, cost basis of the v3 request.** "0.52 USD for 269 calls" is v1 run 1, not a v2 average. v2: 515 calls, 1.120 USD by
   OpenRouter records (0.00218 USD/call) or 1.554 USD by the files' list-price estimate (0.00302 USD/call). For ~428 calls that
   gives about **0.93 USD (records) to 1.29 USD (estimate)**, not 0.83. All are far below the 8 USD cap; prices were not re-checked.
3. **A7-17, "v2 spent ~0.88 USD of its 3 USD".** The pre-registration says 0.86 USD had been spent **before** v2; EVAL.md records v2
   at 0.5518 + 0.5684 = 1.120 USD, then 0.2957 USD for the window arm (under-counted) and an unmeasured ~0.01–0.02 USD of
   verifier calls. Cumulative against the 3 USD cap: about 2.3 USD, as documented. 0.88 is not supported by any file.
4. **B8-3, 4,080 or 4,096 tokens.** The quantisation receipt records `eval_tokens: 4096`, and its own verdict strings say "Measured on
   4,080 tokens". The register uses one, RP and the package use the other. Likely 4,096 tokens read and 4,080 positions scored, but
   that is an inference; the receipt should say which.
5. **B9-5, coverage of the final `b4.json`.** RP §3.3 lists it among files "covered by no historical record". The retrospective
   statement records it as covered by `b4_baseline.json`, which names its hash, and the register says "only the signed baseline
   recomputation of 23 Dec names the final file by hash". The statement is right; RP §3.3 should drop `b4.json` from that list
   (keeping the six weight files, `b5.json`, `b6.json` and the export).
6. **B10-4, 28,882 titles.** Register §3.1 (Licences row) says 28,882; every other source and the attribution file say 28,231
   (28,472 title rows; WikiText-103 announces 28,475 articles).

The corrections listed in the note above are on local branches (`docs/register-release-preparation` here; `feat/b9-signing-keys`
and `feat/b4-b10-release-tools` in vidimus), reviewed as their own commits; none is merged. Only the owner's review decides them.

## 5. Scientific work doable now (no GPU, no paid call, no external corpus)

Each item needs no training and no model download. Items marked **(go-ahead)** are new measurements on CPU and still need the owner's
permission under the current rules. **State on 28 Dec (second pass):** "in progress" means work on a local branch, **not merged and not
CI-verified**; it is not a result.

| # | work | serves | output | state, 28 Dec |
|---|---|---|---|---|
| 1 | Correct the six mismatches of §4 in the source documents, one reviewed commit | all | corrected register, BENCHMARK-V3 §4.1/§5, RP §3.3 | done on local branches (§4 note), not merged |
| 2 | Re-cost the v3 request (G1–G5) from the v2 per-call figures and add the missing items: the v2 re-run on the re-ingested graph that §1.5 requires, and re-ingestion embeddings (D5, D10) | A7 | amended request for the owner, as a new labelled revision before any v3 result | estimates done (D17): `docs/PROTOCOLS_REMAINING.md` §B; the amended request in BENCHMARK-V3 is the owner's |
| 3 | Human validation of the 65 expected requirements of `demo/extraction-set/` (15 invented documents) | extraction | the set becomes usable; then one paid pass (~0.08 USD) when approved | a validation kit is in progress (`feat/human-validation-kit`). The validation itself needs a human; an AI review is not an independent human validation |
| 4 | Write the pre-registrations of `docs/PROTOCOLS_REMAINING.md` as dated, committed files before any run | all | criteria fixed before results | not started |
| 5 | Plan sample sizes with `vidimus.optimize` from the per-stratum variances of the stored v1/v2 results (pilot variances, said so) | A7, A8 | n per stratum for a gold-set extension | not started |
| 6 | Federated aggregation on simulated parties from stored results, to exercise `vidimus.federate` refusals (independence, `MIN_PARTIES`) — **a software test, never an experimental result** | A8 | test cases | not started |
| 7 | Extend the B6 hand-written cases (contradiction, incompleteness, ambiguity) and compare DPLL with brute force on random small formulas | B6 | software validation of the reasoner; still not real text | in progress (vidimus `test/neurosym-dpll`) |
| 8 | Re-analysis of stored outputs: per-task McNemar for B4, per-stratum intervals of v2, bootstrap over windows if per-window NLL were stored (they are not) | B4, A7, B8 | exploratory tables, labelled post hoc | not started |
| 9 | **(go-ahead)** B7 probing with more and balanced examples, or PCA to d ≤ 64, on the existing checkpoint, CPU inference only | B7 | a probe above the capacity limit | waiting for the go-ahead |
| 10 | **(go-ahead)** B8 NLL of fp32/bf16 on the whole validation stream on CPU (the export check scored 291,643 tokens in 95 s on CPU) | B8 | an interval for the bf16 change; speed is not measurable this way | waiting for the go-ahead |
| 11 | B9: prepare the signing ceremony (commands, checks, what to publish), without creating or using a key | B9 | a checklist for the owner | partly: vidimus `docs/B9_SIGNING_KEY_DECISION.md` and `docs/B9_ATTESTATIONS.md` (`feat/b9-signing-keys`); the key decision is D11 |
| 12 | B10: draft a card section for the negative results of B3/B4/B7 in the package text (no weights for them) | B10 | text for the owner's review | partly: the package's `eval_results.json` lists the downstream results, negative ones included (`feat/b4-b10-release-tools`) |
| 13 | Re-run the deterministic checks found partially evidenced in §3.1: the sidecar red-team cases against `eace9e9^` (A2-6), `test_bpe_reference_conformance.py` (B1-2), the integration stack with the receiver enabled (A3-6) | A2, A3, B1 | stored outputs for claims that have none | not started; software runs, no model, no paid call |
| 14 | **(go-ahead)** `transformers` loading checks and the `token_type_ids` logit shift on the local package (B10-5) | B10 | a stored output for the RP §4.1 claims | waiting for the go-ahead |

Not doable now: anything on real 3GPP/O-RAN text (licence), any model in the loop (paid), B2–B5 training and any B8 speed measurement
(GPU and permission), signing (key), publication (owner).

## 6. Limits of this document

- The checks read files as they are on 28 Dec 2026. Matching hashes show that the files are unchanged since the statement of 24 Dec,
  not that they are the files the runs wrote.
- Calibration tables were compared with their files, not re-fitted; `vidimus-svc/calibrate.py` writes its output and was not run.
- The research suite, the library suite and the Node test suites were not run here.
- Every B result is one run with one seed; no run-to-run variance exists for any of them.
- Second pass: CI evidence is the public job and step list (names and conclusions); step logs were not read. Two partial evidences
  (A4-1, B10-5) are files in a temporary working directory outside both repositories, which can be cleared; they are cited without a
  path. The Hugging Face hashes were read once, on 28 Dec 2026, from the public API.

## 7. Remaining work per workstream, and work in progress (28 Dec 2026)

"In progress" = commits on a local branch, **not merged, not pushed, not CI-verified**, awaiting the owner's review and DCO sign-off.
None of it is a scientific result. Criteria, gates and negative results are unchanged.

Local branches of 28 Dec. Vidimus: a dedicated security branch, `test/contract-and-coverage`, `ci/maintenance`, `feat/b9-signing-keys`,
`feat/b4-b10-release-tools`; also seen: `ci/research-tests`, `test/neurosym-dpll`. Spec Conformance: `chore/npm-advisories`,
`feat/module-hardening`, `ci/maintenance`; also seen: `feat/human-validation-kit`, `fix/terraform-security`, `test/navigator-browser`.
The register (§1.1) holds their commits and local checks.

| item | remaining (unchanged criteria) | in progress on local branches | blocked by |
|---|---|---|---|
| A1 | push, review, merge of the branches above, in the owner's order | the branches themselves | owner (DCO, 24 h rule for cryptographic PRs) |
| A2 | 10 open exposures; G2 with models | – | owner: rules v3; paid budget and key |
| A3 | a killed process keeps nothing; no real Fly deployment | interrupted-run handling and persistence/TLS configuration (D18); security hardening (Vidimus dedicated security branch) | owner: deployment (D4) |
| A4 | grounding with a real model; reproducible browser tests | browser tests (`test/navigator-browser`); navigator limits (`feat/module-hardening`) | paid calls; licensed corpus |
| A5 | κ unused by the application; pipeline-to-receiver span storage without a stored record (A3-6) | receiver hardening (Vidimus dedicated security branch); spans for commit and store (`feat/module-hardening`) | – |
| A6 | – | `VidimusAnchor` local EVM tests (`test/contract-and-coverage`) | – |
| A7 | v3 G1–G5; gold set n = 40 | budget estimates (D17, `docs/PROTOCOLS_REMAINING.md` §B) | owner: 8 USD cap, key |
| A8 | no federated or allocation experiment | – | ≥ 3 independent parties |
| B1 | licensed industrial corpus; per-source statistics | CPU-only research tests in CI (`ci/research-tests`, D16) | owner: licence position |
| B2 | controlled ladder, no scaling claim | – | owner: GPU, permission, three design decisions (P7) |
| B3 | **gate failed** (negative result kept) | – | licensed corpus; GPU and permission |
| B4 | **gate failed** (negative result kept); sealed test never scored | release tools (`feat/b4-b10-release-tools`) | GPU and permission |
| B5 | nothing trained | – | **B4's gate**, by design (P9) |
| B6 | real text; a real model arm | extended cases; DPLL against exhaustive enumeration (`test/neurosym-dpll`) | licence; B4 or paid calls |
| B7 | **inconclusive** probing; no localisation | – | owner: go-ahead for a CPU measurement |
| B8 | intervals; cached decoding; task accuracy | – | GPU; B4 |
| B9 | identity and time for no record; statement unsigned | `feat/b9-signing-keys`; trust fixes (Vidimus dedicated security branch) | owner: key decision (D11) |
| B10 | licence, authorisation, reproduction | `feat/b4-b10-release-tools` | owner: D12; GPU for the reproduction |

Platform work that the protocols depend on, also in progress and not CI-verified: npm advisories and Next 16 (`chore/npm-advisories`;
a real Clerk sign-in under Next 16 is untested, D15); Terraform security fixes (`fix/terraform-security`, D14; no `terraform apply`);
CI action updates (`ci/maintenance`, both repositories).
