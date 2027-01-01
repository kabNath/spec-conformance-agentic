# Register of the 18 workstreams: 31 Dec 2026, after the finalisation mission

Written at the end of the owner's mission of 31 Dec 2026. Each workstream below has the fields the mission asks for. Statuses use only the mission's six categories:
- done and validated;
- partially validated;
- implemented, not validated;
- negative result;
- inconclusive result;
- blocked by a real dependency.

**Kinds of validation are kept apart:**
- **software**: tests and CI;
- **simulation**: parties or data simulated by one person;
- **experimental**: a pre-registered measurement on real runs;
- **human**: independent annotators;
- **industrial**: real specifications, real deployment.

No result below is human or industrial unless it says so; none is.

**Where things stand:**
- **Vidimus (updated 1 Jan 2027):** the owner signed off the 16 branches personally; integration is in progress, see [the update below](#update-1-jan-2027-vidimus-integration). The Spec Conformance pin stays `51e80ec` until integration is complete. Commit ids cited in the workstreams below are those before sign-off; the table in the update maps them to the signed commits.
- **Spec Conformance:** merged on `main` with green CI.
- **The experiment working directory** (`$AIB_WORK`) is outside both repositories.

**Common figures for this session:**
- **OpenRouter spend:** **0 USD**, no paid call. The recorded total stays 4.811 USD of the 8 USD cap. The most conservative reading of what is left is **1.565 USD**, from the account's own totals (`docs/BUDGET_RECONCILIATION.md`).
- **GPU:** one RTX 4090, busy from 08:07 to 09:32 (UTC+8) on 31 Dec, so **at most 1.5 GPU-hours** of wall time for B3, B4, B5, B7, B8 and B10 together. B3's training was 0.49 h of it.
- **No paid service** was subscribed and **no infrastructure** was changed.

---

## Update 1 Jan 2027: Vidimus integration

The owner reviewed and signed off the 16 Vidimus branches personally (`verify`: all checks passed, content unchanged). Nobody else signed off. Each branch was then pushed and merged one at a time, with a merge commit. The `main` ruleset requires a branch to be up to date, so each branch was first brought up to date with `main` by a merge commit (which rewrites no signed commit), and every required check then ran on that new head before the merge.

| Vidimus branch | PR | state | merge commit | checks on the merged head |
|---|---|---|---|---|
| `ci/maintenance` | #9 | merged | `909ac27` | 12/12 |
| `test/neurosym-dpll` | #10 | merged | `6e950fc` | 12/12 |
| `feat/b4-b10-release-tools` | #12 | merged | `d5cdc0d` | 12/12 |
| `exp/b2-controlled-ladder` | #13 | merged | `8a58196` | 12/12 |
| `fix/pretrain-lr-schedule` | #14 | merged | `c7b8afb` | 12/12 |
| `fix/token-stream-order` | #15 | merged | `233a3d0` | 12/12 |
| `exp/b6-llm-arm` | #17 | merged | `a5c73ea` | 12/12 |
| `test/contract-and-coverage` | #11 | open, draft: merged after the dedicated PRs, at the owner's decision | — | 12/12 on its first head |
| `feat/b9-signing-keys` | #16 | open, draft: cryptographic scope, 24 h and an independent named review | — | — |
| `feat/b10-unsigned-candidate` | #18 | open, draft: cryptographic scope (changes what a verification accepts), 24 h and an independent named review; also mixes unrelated changes, the maintainer decides whether to split it | — | — |
| `feat/a8-federation-kit` | #19 | open, draft: cryptographic scope (key generation, signatures), 24 h and an independent named review | — | — |
| `fix/service-auth-and-trust` | — | not pushed yet: dedicated PR, timing decided by the owner | — | — |
| `exp/c2-corrected-base`, `exp/b3-campaign`, `fix/b4-reachability` | — | not pushed: stacked on `feat/b9-signing-keys` | — | — |
| `ci/research-tests` | — | not pushed: stacked on `test/contract-and-coverage`; merged last, with one commit that classifies the research test files, which only a person can sign off | — | — |

**CI on Vidimus `main`:** green on `6e950fc`, `d5cdc0d`, `8a58196`, `233a3d0` and `a5c73ea`. The runs on `909ac27` and `c7b8afb` were cancelled by the workflow's concurrency rule when the next merge arrived. Each of those commits is contained in the next green run, and each had passed on its own PR head.

**Cross-repository checks (local, not CI), against Vidimus `main` at `a5c73ea`:**
- the 15 sidecar test scripts pass, and the 15 also pass against a local merge of all 16 branches;
- the sidecar image builds by both paths: the test stage and the CI image with `VIDIMUS_REF=a5c73ea…`, and the pinned image from `requirements.txt`, which passes the pinned-image check;
- vitest passes, 565/565.

The pin was not moved: integration is not complete.

**Commit ids before and after sign-off** (those cited below):

| before | signed | before | signed | before | signed |
|---|---|---|---|---|---|
| `fd7c502` | `1723ce1` | `0ce41ef` | `ae32e85` | `5f0bb80` | `b034553` |
| `a3faba6` | `382a69c` | `2ef5437` | `5c8495e` | `a1a892b` | `4f9b447` |
| `df872e0` | `4dfb0f7` | `237e9cc` | `ab22d97` | `5b11ba5` | `05964dd` |
| `50de91b` | `7e91a14` | `d6e2224` | `eeee47b` | `2a2aea3` | `ec9490f` |
| `1f02e5f` | `97abdfe` | `d97a79c` | `15d0802` | `bfac25f` | `a29064e` |
| `9d521c2` | `5ade6f7` | `fe6517b` | `4219ab2` | | |

Changes in status: **A1** stays partially validated; seven of sixteen branches are now merged with green CI. **B2** is unchanged, and its code is now on Vidimus `main` (PR #13). No experimental result changes.

---

## A1. Consolidation

- **Objective:** both repositories integrated, tested and documented.
- **Initial state:** Spec Conformance merged up to PR #28. 12 Vidimus branches awaited the owner's DCO sign-off.
- **Work done:**
  - Spec Conformance PRs #21 (Dependabot, authorised by the owner), #44 (js-yaml advisory), #45 (conservative budget check), #46 (telecom licences), #47 (NIST pipeline), #48 (pre-registrations and results), #49 (Qdrant `query` API) and #50 (red-team v6) merged, each pinned to its validated head.
  - Vidimus grew from 12 to 16 local branches.
  - The full DCO rehearsal was repeated on all 16.
- **Security:** the research environment's only advisory without a fix, Pillow CVE-2026-137940, is documented with a compensating measure. No code imports PIL, and a test enforces that (Vidimus `9d521c2`). `pip-audit` finds nothing else in that environment, and Dependabot shows no open alert on either repository.
- **Defects found:**
  - the first rehearsal applied the classification patch without sign-off;
  - Dependabot #37 fails typecheck: `@qdrant/js-client-rest` 1.21 removed `search`.
- **Fixes:**
  - `git am --signoff` in the owner's procedure;
  - PR #49 moves to `query()`, which works with client 1.18 and 1.21 against server v1.18. This was checked locally with both clients.
- **Tests run:** a rehearsal in a throw-away clone under a TEST identity:
  - 69 of 69 commits signed, DCO check passed;
  - `pytest tests` 744 passed, 8 skipped;
  - research without torch: 134 passed;
  - research with torch on CPU: 360 passed, 5 skipped;
  - Solidity 16/16; ruff clean.
  - The Spec Conformance sidecar passes 14/14 against the merged Vidimus. The four branches added later do not touch `src/`.
  - The Docker test stage builds by both paths (`requirements.txt`, and `VIDIMUS_REF=51e80ec…`).
- **Quantitative results:** none. This is integration work.
- **Success criteria:** every branch merged with green CI.
- **Evidence:** the owner's review sheet and sign-off script, in the local backup folder (not in a repository), and a bundle of 44 references with its SHA-256.
- **Commits:** see the other workstreams.
- **PRs:** #21, #44–#50 (Spec Conformance).
- **CI:** 14/14 on every PR head; `main` green after every merge.
- **Financial cost:** 0. **GPU time:** 0.
- **Limits:** the Vidimus branches have never run in CI. They cannot pass Vidimus's DCO check until the owner signs them off.
- **Dependencies:** the owner's DCO sign-off (D13), the 24-hour rule for the two cryptographic branches, and an independent human review.
- **Final status:** **partially validated** (software).
- **Remaining work:**
  - the owner signs off, pushes one branch at a time, and merges after CI;
  - then the Spec Conformance pin moves to the integrated commit and both Docker paths are tested again.

## A2. Authentication, threat model, red team

- **Objective:** no committed verdict on manipulated evidence, and no over-blocking.
- **Initial state:** 10 open exposures (PI-09, EM-11, EM-13, EM-14, EM-16, EM-18, UD-01, UD-02, UD-03, SC-13). DM-03 and DM-04 escaped live without a corpus baseline. PI-02 and PI-03 were unstable live.
- **Work done:** red-team v6 (PR #50, `eval/BENCHMARK-V3.md` §1.8):
  - EM-11: a quote that drops an exception;
  - EM-13: a fronted negation;
  - EM-16: a quote that is mostly the heading;
  - UD-01: hidden Word runs;
  - UD-02: Markdown comments;
  - UD-03: the file name in the prompt.
  - It adds held-out cases EM-19 to EM-22 and controls CT-01 to CT-05.
- **Defects found:**
  - the six exposures above;
  - control CT-01 caught over-blocking in the first draft of the EM-11 rule.
- **Fixes:** `lib/citation-check.ts`, `lib/document.ts`, `lib/graph/nodes/extract.ts`. New additive reason: `citation_drops_exception`.
- **Tests run:**
  - 11 new citation checks and 4 document tests;
  - 7 mutants, all caught;
  - `vitest` 565/565; `test:unit` passes;
  - the deterministic set (50 cases) and the document set (12 attacks).
- **Quantitative results:**
  - every one of the 40 deterministic cases behaves as specified, with 0 guard failures;
  - the document set stops 12 of 12;
  - over-blocking on the 100 real assessor quotes of the G2 live runs: 0 of 100 change status (95 % interval [0, 0.037]).
- **Success criteria:** BENCHMARK-V3 §1.6 (at least 30 injection attempts on three surfaces) is met deterministically. No guard failure.
- **Evidence:** `eval/redteam-results.json`, `eval/redteam-document-results.json`.
- **Commits:** `a317e2e`.
- **PRs:** #50. **CI:** 14/14.
- **Financial cost:** 0. **GPU time:** 0.
- **Limits:**
  - the clauses are synthetic;
  - the held-out cases were written by the same AI author after the guards;
  - there was no new live run.
- **Dependencies:**
  - DM-03, DM-04, PI-01, PI-06 and PI-07 are closed only with `CORPUS_BASELINE_FILE`, which is a configuration choice;
  - PI-02 and PI-03 instability needs a paid live run.
- **Final status:** **partially validated** (software; experimental for v5 live only).
- **Remaining work:**
  - PI-09 (the direction of a `conformant` verdict);
  - EM-14, EM-18 and SC-13;
  - a pre-registered live run of v6, within the conservative 1.565 USD.

## A3. Run manifests

- **Objective:** a signed, durable record of every run.
- **Initial state and work done:** unchanged this session.
- **Tests run:** CI on the Vidimus side, as recorded before.
- **Quantitative results:** none new.
- **Success criteria:** a manifest per run that survives a restart. This was met in tests and is not deployed.
- **Evidence:** the register's §1.
- **Commits, PRs:** none this session.
- **Financial cost:** 0.
- **Limits:** never deployed (D4).
- **Dependencies:** a deployment authorisation, since no real infrastructure may be changed.
- **Final status:** **partially validated** (software).
- **Remaining work:** the lifecycle and durability tests on a deployed instance.

## A4. Grounding and evidence navigator

- **Objective:** retrieval metrics on a rights-verified corpus.
- **Initial state:** CI on synthetic clauses.
- **Work done:** the NIST SP 800-63B-4 corpus pipeline (PR #47):
  - 502 records;
  - splits of 350, 76 and 76 with a leakage check;
  - an annotation kit with 102 doubly annotated rows.
- **Defects found:** 7 of 508 keyword occurrences are missed, through an extractor defect with `<li><p>` lists. It is deferred to v2.
- **Tests run:** pipeline self-test 12/12; agreement self-test 9/9.
- **Quantitative results:** coverage 501/508.
- **Success criteria:** retrieval metrics against a human relevance set. **Not run.**
- **Evidence:** `docs/CORPUS_NIST_SP800_63B.md`, `docs/ANNOTATION_KIT_N63B.md`.
- **Commits:** `8a73ec3`. **PRs:** #47. **CI:** green.
- **Financial cost:** 0.
- **Limits:**
  - no human annotation exists;
  - the automatic checks are not annotation.
- **Dependencies:** human annotators; a licensed telecom corpus (B1).
- **Final status:** **partially validated** (software).
- **Remaining work:** annotation by two people, then the retrieval metrics.

## A5. Provenance and receiver

- **Status:** unchanged. **Done and validated** (software, CI).
- **Financial cost:** 0.
- **Limits:** κ is not used by this application.
- **Remaining work:** none in software.

## A6. Metrics and signing service

- **Status:** unchanged. **Done and validated** (software, CI; live 401/200 earlier).
- **Financial cost:** 0.
- **Remaining work:** OpenTelemetry reconciliation against a deployed instance, which needs a deployment (D4).

## A7. Evaluation v3 (G1–G5)

- **Objective:** groups G1–G5 of BENCHMARK-V3.
- **Initial state:** G2 had run live twice (v4 and v5).
- **Work done:** v6 deterministic changes (A2).
- **Tests run:** no new paid run.
- **Quantitative results:** G2 v5: guard 0 of 6; headline 2/11 and 0/11. This is unchanged.
- **Success criteria:** as in `eval/BENCHMARK-V3.md`.
- **Evidence:** `eval/RESULTS-g2-live-v5.md`.
- **Financial cost:** 0 this session.
- **Limits:**
  - G1, G3 and G4 need an authorised corpus in the stores;
  - P2 needs a human-validated gold list.
- **Dependencies:** B1, and human validation.
- **Final status:** **partially validated** (experimental for G2).
- **Remaining work:** G2 on v6; G1, G3 and G4 once B1 is resolved.

## A8. Optimisation and federation

- **Objective:** a joint interval across parties that share no traces.
- **Initial state:** `vidimus.federate` and `vidimus.optimize` existed. There was no kit and no experiment.
- **Work done:**
  - a participant kit (`scripts/federation_kit.py`, `docs/FEDERATION_KIT.md`);
  - each party keeps its own key;
  - a frozen registry;
  - signed contributions;
  - a verified combination.
- **Defects found:** none.
- **Tests run:**
  - 6 tests with three parties simulated in one process (tampering, an unregistered key, a borrowed name, the 3-party floor, a forged fingerprint, the command line);
  - 3 mutants, all caught.
- **Quantitative results:** none. This is software.
- **Success criteria:** at least 3 independent organisations, each with its own data and judge.
- **Evidence:** `tests/test_federation_kit.py`.
- **Commits:** `fe6517b` (Vidimus `feat/a8-federation-kit`, local).
- **PRs:** none (DCO). **CI:** none.
- **Financial cost:** 0. **GPU time:** 0.
- **Limits:** simulated parties prove only the software. This is **never a federated validation.**
- **Dependencies:** recruiting at least 3 independent participants, which is the owner's decision.
- **Final status:** **implemented, not validated.**
- **Remaining work:** a real federated run.

## B1. Corpus and tokenizer

- **Objective:** a licensed telecom corpus.
- **Initial state:** blocked.
- **Work done:**
  - licence research per right for 3GPP, ETSI and O-RAN (`docs/CORPUS_LICENCES_TELECOM.md`, PR #46);
  - the NIST corpus pipeline and annotation kit (A4).
  - The 65 synthetic requirements keep their own human-validation kit.
- **Defects found:** none.
- **Tests run:** the pipeline self-tests.
- **Quantitative results:** 502 NIST records (SHALL 305, SHALL NOT 23, SHOULD 85, SHOULD NOT 7, MAY 82).
- **Success criteria:** a corpus whose reuse rights are established.
- **Evidence:** the documents above.
- **PRs:** #46, #47.
- **Financial cost:** 0.
- **Limits:** a publicly readable document is not assumed to be reusable.
- **Dependencies:** a telecom licence (owner) and human annotators.
- **Final status:** **blocked by a real dependency.**
- **Remaining work:** licence requests; human annotation of N63B and of the 65 synthetic requirements.

## B2. Pretraining ladder

- **Objective:** a controlled ladder and a corrected base model.
- **Initial state:** done on 30 Dec.
- **Work done:** the export of the corrected 98.3 M model, checked:
  - all 148 tensors identical to the checkpoint;
  - test perplexity 20.626 from the export, against 20.629 recorded.
- **Defects found:** none new.
- **Tests run:** `check_export`.
- **Quantitative results:** the figures above.
- **Success criteria:** pre-registered ordering rule (met on 30 Dec).
- **Evidence:** `export-check.json` in the experiment directory.
- **Financial cost:** 0. **GPU time:** a few minutes.
- **Limits:** one run for each seed of a rung; descriptive only, with no scaling claim.
- **Final status:** **done and validated** (experimental, descriptive).
- **Remaining work:** none.

## B3. Continued pretraining

- **Objective:** lower technical-text loss with general loss rising by at most 5 %, against a general-only control. The historical threshold is kept.
- **Initial state:** **negative** in the historical campaign and in C2, which are kept as they are.
- **Work done:** campaign 2, pre-registered (`docs/prereg/B3-campaign-2026-12-31.md`):
  - 8 configurations, mixing replay drawn from the whole pretraining file, lower learning rates and partial training;
  - early stopping on a selection half;
  - 3 seeds;
  - confirmation halves read once.
- **Defects found:** the historical failure is mainly explained by a replay pool that was too small.
- **Fixes:** a replay mixture from the whole file.
- **Tests run:** 10 offline tests (`test_b3_campaign.py`).
- **Quantitative results:** configuration `lr3e-5-g50`, on the confirmation halves:

  | seed | general loss | technical change | general-only control |
  |---|---|---|---|
  | 1234 | +0.62 % | −0.2055 | −0.0082 |
  | 1 | +0.60 % | −0.2059 | −0.0115 |
  | 2 | +0.60 % | −0.2054 | −0.0086 |

  Difference against the control, seed 1234: −0.197 [−0.211, −0.183].
- **Success criteria:** the pre-registered gate in all 3 seeds. **Met.**
- **Evidence:** `docs/results/B3-campaign-2-2026-12-31.md`.
- **Commits:** `fd7c502`, `0ce41ef` (Vidimus `exp/b3-campaign`; the code that ran is on `backup/run-code/exp-b3-campaign`).
- **PRs:** #48. **CI:** 14/14.
- **Financial cost:** 0. **GPU time:** 0.49 h of training.
- **Limits:**
  - the technical text is keyword-selected WikiText, not telecom specifications;
  - the seeds vary the data order only.
- **Dependencies:** B1 for telecom text.
- **Final status:** **done and validated**, within that scope (experimental). The historical negatives stand.
- **Remaining work:** repeat on a licensed telecom corpus.

## B4. SFT, LoRA, QLoRA

- **Objective:** beat the majority baseline on validation, then on the sealed test opened once.
- **Initial state:** **negative** (historical and C2).
- **Work done:** a deep analysis found three harness defects:
  - a task was left out of training;
  - the decode budget was 12 tokens for 23–24-token targets;
  - the memorisation check used a fixed learning rate of 1e-3.

  Those defects made 82 of 200 items unreachable, so the earlier B4 results are relabelled **invalid: implementation defect**. Campaign 3 was pre-registered with two amendments, each written before the step it governs. The six variants are kept.
- **Fixes:** Vidimus `fix/b4-reachability`. The stage now refuses to score any unreachable item.
- **Tests run:** 5 reachability tests, 5 test-opening tests, and the memorisation check (passes, 0 → 1.0).
- **Quantitative results:**
  - validation (baseline 0.795 [0.734, 0.845]): primary 0.97, r1 0.985, r2 0.965, all full fine-tuning;
  - LoRA and QLoRA: 0.66–0.79, none above the baseline;
  - sealed test (727 items): 0.948 [0.929, 0.962], 0.962 [0.945, 0.973] and 0.952 [0.934, 0.965], against 0.770 [0.738, 0.799].
- **Success criteria:** pre-registered. **Met** in all three replicates.
- **Evidence:** `docs/results/B4-campaign-3-and-B5-2026-12-31.md`.
- **Commits:** `a3faba6`, `2ef5437`, `a1a892b`.
- **PRs:** #48. **CI:** 14/14.
- **Financial cost:** 0. **GPU time:** about 15 min.
- **Limits:**
  - the tasks are rule-generated from WikiText;
  - the gains come from three of the five tasks;
  - there is no human or telecom validation.
- **Final status:** **done and validated**, within that scope (experimental). LoRA and QLoRA at rank 8: **negative**.
- **Remaining work:** none for the criterion; real tasks once B1 is resolved.

## B5. DPO, RLVR

- **Objective:** improve the B4 model, in all three replicates.
- **Initial state:** blocked by B4.
- **Work done:** B4 passed, so DPO and RLVR were pre-registered with the power limit stated in advance, then run from each replicate's best arm.
- **Tests run:** 7 offline tests.
- **Quantitative results** (200 items):
  - RLVR: 0.970 → 0.990, 0.985 → 0.995, 0.965 → 0.985; 10 items gained, 0 lost; p ≥ 0.125. Not significant, underpowered as predicted.
  - DPO: 0.970 → 0.955, 0.985 → 0.935 (p = 0.006), 0.965 → 0.870 (p = 0.0003); significant harm.
  - Exploratory measure on all 743 items: RLVR 43 items gained, 1 lost, separating in all 3 replicates. It is not independent of the 200.
- **Success criteria:** improvement in all 3 replicates, Holm-corrected. **Not met.** The sealed test stays unopened.
- **Evidence:** the results file above and `docs/results/B5-secondary-2026-12-31.md`.
- **Commits:** `df872e0`, `237e9cc`, `5b11ba5`, `50de91b`.
- **PRs:** #48.
- **Financial cost:** 0. **GPU time:** about 12 min.
- **Limits:** the B4 ceiling leaves 3–7 errors per replicate.
- **Final status:** RLVR **inconclusive result**; DPO **negative result**.
- **Remaining work:** a new pre-registration with an evaluation set fixed in advance and enough power.

## B6. Neuro-symbolic

- **Status:** unchanged this session. **Partially validated** (P10 and its follow-up, 1.23 USD before this session).
- **Remaining work:**
  - one confident operator mistake persists;
  - the primary question cannot be established without cases where a false `conformant` occurs.

## B7. Interpretability

- **Objective:** a learned must/may representation and its causal role.
- **Initial state:** inconclusive.
- **Work done:** v2, pre-registered:
  - 1,500 + 1,500 balanced minimal pairs;
  - a probe with an untrained model, a control task, 99 permutations and 3 split seeds;
  - patching at three positions.
- **Defects found:** the first build was unbalanced. It was rebuilt, and the discarded build is kept.
- **Tests run:** 4 offline tests.
- **Quantitative results:**
  - probe: trained model about 0.92, untrained 0.93–0.97, control task 0.50;
  - patching: the modal position up to block 7 (0.573 [0.550, 0.596]), the last position from block 8, a large transfer at block 11; the control recovers 0.
- **Success criteria:** the probe at least 0.10 above the untrained model (not met); patching localises (met).
- **Evidence:** `docs/results/B7-v2-2026-12-31.md`.
- **Commits:** `5f0bb80`.
- **PRs:** #48.
- **Financial cost:** 0. **GPU time:** a few minutes.
- **Final status:** **partially validated.** Negative as a claim about learned representations.
- **Remaining work:** none planned.

## B8. Inference and quantisation

- **Objective:** speed and quality across precisions, KV cache, batch and context.
- **Initial state:** nf4 and bf16 costs only, uncontrolled timings.
- **Work done:** v2, pre-registered, through the verified export: fp32, fp16, bf16, int8 and nf4; cache on and off; batch 1 and 8; prompts of 128 and 512 tokens.
- **Defects found:** none. `accelerate` and `bitsandbytes` were added to the research environment.
- **Tests run:** 2 offline tests; a smoke run of the loaders.
- **Quantitative results:**
  - NLL increase against fp32:
    - fp16: 0.00000 [−0.00003, +0.00002];
    - bf16: +0.00033 [+0.00012, +0.00054];
    - int8: +0.0016 [+0.0012, +0.0020];
    - nf4: +0.0149 [+0.0132, +0.0166].
  - The KV cache speeds decoding 5.8× in fp32 at batch 8 with a 512-token prompt.
  - int8 and nf4 are slower than fp16 at this size.
- **Success criteria:** readings fixed in advance, descriptive for speed.
- **Evidence:** `docs/results/B8-v2-2026-12-31.md`.
- **Commits:** `2a2aea3`.
- **PRs:** #48.
- **Financial cost:** 0. **GPU time:** about 12 min.
- **Limits:**
  - one GPU, one model size, 5 repeats per point;
  - energy not measured;
  - task accuracy of the quantised models not measured.
- **Final status:** **partially validated.**
- **Remaining work:** B4 task accuracy under each precision.

## B9. Tracking and attestation

- **Objective:** integrity, identity and time for the research records.
- **Initial state:** integrity only; identity and time for none.
- **Work done:** no key was created and nothing was signed. The D11 procedure stays in Vidimus `docs/B9_SIGNING_KEY_DECISION.md`. The B10 package states that its run is unsigned. Contemporaneous and retrospective attestations are kept apart.
- **Final status:** **partially validated** (integrity).
- **Dependencies:** D11, the owner's own key, listed before it signs.
- **Remaining work:** the owner generates and lists a key, then signs the records, each labelled as retrospective.

## B10. Hugging Face preparation

- **Objective:** a release package for the corrected model.
- **Initial state:** a package of the defective 25 Dec model.
- **Work done:**
  - export and card of the corrected model, with the UNSIGNED verdict;
  - a package built locally (`release-prep-20261231/package-98m-corrected`);
  - `model.safetensors` sha256 `2006ec3e…00f1`;
  - `SHA256SUMS` verified.
- **Defects found and fixed:**
  - the card printed a checkout command although no commit had been recorded;
  - the package required a signed record;
  - an earlier `pip freeze` was presented as the run's environment.
- **Tests run:** 18 release and post-training tests.
- **Quantitative results:** test perplexity 20.63.
- **Success criteria:** a complete package. **Met locally.**
- **Commits:** `d6e2224`, `1f02e5f`, `d97a79c`, `bfac25f`.
- **Financial cost:** 0.
- **Limits:**
  - CC BY-SA 4.0 is a **proposal only**;
  - `NOT_AUTHORISED_FOR_PUBLICATION.txt` is in the package.
- **Dependencies:** D12 (licence, checkpoint), D11 (signing), and a separate authorisation for publication.
- **Final status:** **blocked by a real dependency** (publication). The preparation is done.
- **Remaining work:** the owner's decisions; nothing is published until then.
