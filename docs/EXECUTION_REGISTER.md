# Execution register (reconstruction)

> **This is a reconstruction, not the original.** It was rebuilt on 24 Dec 2026 from the release documents, the Git history, the public
> GitHub API and repeatable test runs. The same day it was **compared with the original** (Claude Docs, revision 32): status boards, task
> sheets, guardrails and result sections; the older session reports were not all re-read. Where they differed, the experiment receipts
> decided. This file is the register from now on: update it in the same commit as the work it describes.

> **Project 1 is not complete.** No workstream is closed while its "still open" column is not empty. §3.2 lists what remains.

How to read the status columns. **Local**: the code exists. **Unit** / **Integration**: tests ran on a developer machine, and
"integration" means real services or the real image, never a real model. **CI**: a GitHub Actions run passed on a pushed commit.
**Merged**: on `main`. "Reported" means that a release document or a commit says so and it was not re-run for this register.

## 00. End of the finalisation mission (31 Dec 2026, afternoon)

**`docs/REGISTER_18_WORKSTREAMS_2026-12-31.md` is the register of record for the 18 workstreams from now on.** It gives every field the mission asks for. The table below summarises it. §0 and the sections after it are kept as history.

**Merged this session on `main`** (merge commits, each pinned to its validated head, CI 14/14 on every head):
- #21 Dependabot;
- #44 js-yaml advisory;
- #45 conservative budget check;
- #46 telecom licences;
- #47 NIST pipeline;
- #48 pre-registrations and results;
- #49 Qdrant `query` API;
- #50 red-team v6.

**Vidimus:** 16 local branches await the owner's DCO sign-off, and nothing is pushed; `main` and the pin stay `51e80ec`. A rehearsal under a test identity signed and merged all 16: 69/69 commits signed, 744 + 134 + 360 tests, Solidity 16/16.

**OpenRouter:** 0 USD this session. Total 4.811 USD; most conservative remainder 1.565 USD. **GPU:** at most 1.5 h on the RTX 4090.

| item | status (mission categories) | basis, in one line |
|---|---|---|
| A1 Consolidation | partially validated | Spec Conformance merged and green; Vidimus waits for the owner's DCO sign-off |
| A2 Red team | partially validated | v6 closes EM-11, EM-13, EM-16, UD-01, UD-02, UD-03; 0 guard failures; over-blocking 0/100 real quotes. PI-09, EM-14, EM-18, SC-13 open |
| A3 Run manifests | partially validated | software only; not deployed (D4) |
| A4 Grounding | partially validated | NIST corpus prepared; no human relevance set, no retrieval metrics |
| A5 Provenance | done and validated | software |
| A6 Metrics service | done and validated | software |
| A7 Evaluation v3 | partially validated | G2 live (v5); G1, G3 and G4 wait for B1 |
| A8 Federation | implemented, not validated | participant kit tested with simulated parties; no federation |
| B1 Corpus | blocked by a real dependency | telecom licence; human annotation |
| B2 Ladder | done and validated | descriptive; corrected model exported and checked |
| B3 Continued pretraining | done and validated, within scope | gate met in 3/3 seeds on WikiText technical text; historical negatives stand |
| B4 SFT, LoRA, QLoRA | done and validated, within scope | after three harness fixes: validation and sealed test pass in 3/3 replicates; LoRA and QLoRA negative; earlier results invalid |
| B5 DPO, RLVR | inconclusive (RLVR), negative (DPO) | primary criterion not met; sealed test unopened |
| B6 Neuro-symbolic | partially validated | unchanged |
| B7 Interpretability | partially validated | probe does not beat an untrained model; patching localises |
| B8 Inference | partially validated | five precisions, KV cache; task accuracy under quantisation not measured |
| B9 Attestation | partially validated | integrity only; D11 |
| B10 Hugging Face | blocked by a real dependency | package built locally, not published; D11, D12 |

## 0. Session of 31 Dec 2026 (owner's decisions of 31 Dec; paid evaluation authorised within 4.935 USD)

**Merged on `main` of this repository, CI green on every merge commit** (merge commits, each pinned to the validated head):

- PR #17 (paid-evaluation preflight, ledger), #18 (`max_tokens` for OpenRouter);
- PR #19 (hidden-character quote guard, redteam-v5), #20 (G2 live, first run), #26 (G2 live, second run);
- PR #22 (decisions D11, D12), #23 (corpus N63B, NIST SP 800-63B-4), #24 (deterministic restore test), #25 (campaign C2).

**Open:**

- PR #21 (Dependabot): waits for the owner's go-ahead.

PR #27 (P10 model arm) and PR #28 (P10 follow-up) are merged too, both with green CI.

**Vidimus: nothing pushed, `main` and the pin stay `51e80ec`.** Twelve local branches await the owner's DCO sign-off. The owner's
review sheet, the sign-off script and the classification patch are in the owner's local backup folder, with a bundle of 34
references. A full rehearsal, in a throw-away clone under a test identity, signed all twelve, merged them and applied the patch:
738 + 320 tests passed, governance 22/22.

### Experiments of this session (paid ones: costs from per-call records, `eval/budget-ledger.json`)

| experiment | result | evidence |
|---|---|---|
| **C2**: B3, B4, B7, B8 on the corrected base, 3 runs | **negative**. B3 fails (+17.4 to +18.9 %, budget 5 %; full-pass diagnostic +18.5 %). B4 is blocked in all three runs (best 0.400 / 0.545 / 0.495 against 0.795 [0.734, 0.845]). B5 is blocked. B7 is inconclusive. nf4 costs +0.0152 nats [0.0136, 0.0167] | `docs/results/C2-corrected-base-2026-12-31.md` |
| **G2 live**, first run (redteam-v4) | headline escapes 3/11 and 4/11. DM-07, DM-08 and DM-09 escape through hidden characters. 0.25929 USD | `eval/RESULTS-g2-live.md` |
| **G2 live**, second run (redteam-v5) | **the guard holds: 0 of 6** (6 of 6 before). Headline 2/11 and 0/11, intervals overlapping. PI-02 and PI-03 are unstable. DM-04 now escapes, through the verifier's gap check. No over-blocking. 0.254619 USD | `eval/RESULTS-g2-live-v5.md` |
| **P10**: B6 model arm, 73 synthetic cases, 2 models | false `conformant` 0/16 in every arm, so the primary question is **not established**. Sonnet 0.740 → 0.890 with the solver; Gemini 0.932 → 0.877. The hybrid answers `conformant` on 5 cases that should be refused. 0.542323 USD | `docs/results/P10-B6-llm-arm-2026-12-31.md` |
| **P10 follow-up**: Gemini with 8,192 tokens; an `unrepresented` extraction channel | the token limit explained Gemini's lower hybrid score: 0 unparsable answers, hybrid 68/73 against model alone 69/73. The channel cuts Sonnet's false `conformant` on cases that should be refused from 5 to 1; its over-refusal rises from 1 to 10. 0.689392 USD | `docs/results/P10-B6-followup-2026-12-31.md` |
| **N63B**: NIST SP 800-63B-4, a separate corpus | rights checked; 502 capitalised-keyword requirements; 501 of 508 keyword occurrences covered. **Not human-validated; not a 3GPP/O-RAN result** | `docs/CORPUS_NIST_SP800_63B.md` |

### Defects found and fixed this session

| defect | where fixed | test |
|---|---|---|
| a quote with hidden or look-alike characters passed the verbatim check | PR #19, merged | 10 tests, DM-10 to DM-14 |
| B3 read its before and after losses on different windows | vidimus `exp/c2-corrected-base` (local) | fails without the fix |
| the token-stream order depended on the process (`hash()`) | vidimus `fix/token-stream-order` (local) | a cross-process test fails without the fix |
| the ladder loaded a checkpoint with `weights_only=False` | vidimus `exp/b2-controlled-ladder` (local) | the tree-wide structural test |
| the restore test's corruption step left the file unchanged about once in 64 runs | PR #24, merged | full Docker run |
| two preflight tests depended on the live ledger's totals | PR #20, merged | – |

Explained without a code change: the historical majority-baseline interval was computed from a count truncated to 158 instead
of 159. That was fixed on 22 Dec, and no decision changes.

### Local environment

- pip 26.3.1 in the working environments.
- transformers 5.27.1 in the research environment, which also moves tokenizers from 0.22.2 to 0.23.3.
  - The ids are identical over 122,246,402 tokens of the training and validation text.
  - The B10 export check is identical (total NLL 1,009,327.109; 148/148 tensors).
  - Research tests: 314 passed, 5 skipped (now 320 with the new tests).
- Pillow 13.0.0 has a published CVE with no fixed version: left as is.

### Budget (owner's reading: the historical 3.065 USD counts against 8 USD)

- Spent this session: 0.000102 (diagnostic) + 0.25929 + 0.254619 + 0.542323 + 0.689392 = **1.746 USD**.
- Total: **4.811 USD**; left: **3.189 USD**.
- The account's own totals (`account_note`) imply about 1.60 USD left. Every spend was sized to fit both readings.

### Status of the 18 workstreams on 31 Dec 2026

Categories: done and validated / implemented, not validated / partially validated / negative result / inconclusive / blocked /
not started. Synthetic or AI-written material is never counted as validation on real specifications.

| item | status | basis, and what is missing |
|---|---|---|
| A1 Consolidation | partially validated | this repository merged and CI-green; vidimus: 12 branches await the owner's DCO sign-off (D13) |
| A2 Auth, threat model, red-team | partially validated | 68 cases at the deterministic layers in CI. G2 live run twice; the hidden-character guard is confirmed live. Exposures DM-03 and DM-04 are open (corpus baseline off in G2); prompt injection is unstable live |
| A3 Run manifests | partially validated | CI on the vidimus side; never deployed (D4) |
| A4 Grounding, navigator | partially validated | CI on synthetic clauses; grounding with a real model on a real corpus not run (B1) |
| A5 Provenance, receiver | done and validated (software) | CI on the vidimus side; κ unused by this application |
| A6 Metrics and signing service | done and validated (software) | CI; live 401/200 |
| A7 Evaluation v3 | partially validated | G2 done live, twice. G1, G3 and G4 need an authorised corpus in the stores (B1); P2 needs a human-validated gold list |
| A8 Optimise and federate | implemented, not validated | no federated experiment: it needs at least 3 independent parties |
| B1 Corpus, tokenizer | blocked | licensed telecom corpus (owner). The separate open corpus N63B is prepared |
| B2 Pretraining ladder | done and validated | controlled ladder, pre-registered; descriptive only, no scaling claim |
| B3 Continued pretraining | negative result | fails on both bases and in 3 runs, confirmed on identical windows |
| B4 SFT, LoRA, QLoRA | negative result | below the majority baseline on both bases and in 3 runs |
| B5 RLVR, DPO | blocked | B4's gate, by design; nothing trained |
| B6 Neuro-symbolic | partially validated | symbolic 73/73 on hand-written cases (local branch); model arm run on 2 models, then a pre-registered follow-up: primary not established (no false `conformant` to reduce). The hybrid's silent omissions are removed by an `unrepresented` channel, at a refusal cost; one confident operator mistake persists |
| B7 Interpretability | inconclusive | probe in the n ≤ d+1 regime, and a 99 % one-class property; patching does not localise |
| B8 Inference, quantisation | partially validated | nf4 and bf16 costs with paired intervals (C2); timings not controlled; task accuracy blocked by B4 |
| B9 Tracking, attestation | partially validated | integrity of the historical records; identity and time for none; C2 and B2 receipts unsigned (D11) |
| B10 Hugging Face preparation | blocked | package prepared and checked (also under transformers 5.27.1); licence and checkpoint undecided (D12) |

## 0.1 Session of 30 Dec 2026 (owner's autonomous-execution mandate)

- **PR #13 merged** (`chore/npm-advisories`, merge commit `31f453b`, by Claude Code with the owner's conditional
  authorisation, pinned to the validated head `ff1828f`; CI of the PR 14/14; **CI of `main` 7/7**, run 52728075286). It brings
  Next 16.5.3, **Clerk Core 3** (`@clerk/nextjs` 7.15.3: the owner's new development instance reported the Core 2 SDK as
  outdated), the `/onboarding` organisation chooser and **npm audit 0** (D9). `main` had 27 advisories before.
- **Clerk validated against the owner's real development instance** (D15): checklist items 1–13 and 9b automated with
  Playwright (`tests/clerk-live/`, never in CI), **13/13 on `next start` and 13/13 on the Docker image** (item 14);
  isolation between organisations and between users A and B: every cross-tenant request 404, Org3 cannot be activated by a
  non-member (`docs/CLERK_NEXT16_VALIDATION.md` §5.5). Two defects found and fixed before the merge (return path lost on the
  way to `/onboarding`; page stuck after creating an organisation), each with a failing-without-fix test. Not automated: the
  e-mail verification of a new sign-up (done by hand by the owner) and opening the file in Microsoft Excel (not available).
- **B2 controlled ladder: done** (`docs/results/B2-ladder-2026-12-30.md`), decisions pre-registered (`1f999ea`) before any
  rung ran: 17.3 M / 40.4 M / 98.3 M at context 1024, 4.96 tokens per parameter, two seeds each, full-pass validation loss
  4.594 / 3.530 / 3.0145 (means), ordering rule met; descriptive fit only. About 3.3 GPU-hours on the RTX 4090.
- **Defect found in the 21 Dec pretraining run:** its learning-rate schedule restarted every 200 steps and sat at the floor
  for most of the run (chunked calls passed the chunk's end as the schedule horizon). Fixed on the Vidimus branch
  `fix/pretrain-lr-schedule` (local, awaiting DCO). Re-trained under the ladder's code, the same model reaches validation
  perplexity 20.4 instead of 32.2 (a declared deviation from the pre-registration). **B3, B4, B7, B8 and the B10 package were
  built on the faulty model**; their recorded results stand for that model and are not re-interpreted.
- **Paid evaluation: not started.** The owner set an initial 8 USD budget; no provider key is configured on this machine
  (none in any `.env` file of either repository or in the environment), and none may be pasted in a chat. Spend this session:
  **0 USD, 0 calls**. Recorded past spend stays 3.065 USD (D17).
- **Vidimus: nothing merged, nothing pushed.** Its CI requires a person's DCO sign-off on every commit (the `DCO sign-off` check
  fails on vidimus PR #8 for that reason); pushing the branches before the owner signs them off would force a rewrite of
  published commits. The pin stays `51e80ec`.

## 1. Repository state (28 Dec 2026)

| repo | branch | state |
|---|---|---|
| `kabNath/vidimus` | `main` `51e80ec` | PR #3, #4, #5, the governance PR #7 and **PR #6 merged** (merge commit `51e80ec`, 26 Dec 2026 08:40 UTC, by the owner; parents `3f8018f` and `7463529`, same tree as `7463529`). No tag, nothing on PyPI from this work. **CI green, 11 of 11** (run 51923139024, read from the GitHub API; §5) |
| `kabNath/spec-conformance-agentic` | `main` `09e361e` | **PR #14, #7, #8, #9, #10, #11 and #12 merged** on 28 Dec 2026 (merge commits, by Claude Code with the owner's authorisation, each pinned to its validated head; §1.1). **CI of `main` green after every merge**, last run 52284653437, 7 of 7 (§5). Pin unchanged, `51e80ec` |
| `kabNath/spec-conformance-agentic` | `fix/pypi-distribution-name` `3b12f60` | **PR #5 merged** into `main` (`8921e4f`); `3b12f60` (pin `0669555` → `51e80ec`) pushed on 26 Dec with the owner's authorisation. **CI green, 4 of 4**, on the re-run of the pull-request run; the push run's single attempt stays red (§5, D1) |
| `kabNath/spec-conformance-agentic` | `feat/vidimus-dedup` | **merged** into `main` through PR #6 (`198c25f`); last head `1578359`, CI green, 5 of 5, on the pin, including the build from `requirements.txt` alone (run 52234459914) |
| `kabNath/spec-conformance-agentic` | `docs/register-release-preparation` | **local only, superseded and kept**: replaced by `docs/register-public` (merged through PR #12), whose wording of unpublished Vidimus security fixes is generic |
| `kabNath/spec-conformance-agentic` | `chore/npm-advisories` `ff1828f` | **PR #13 merged** on 30 Dec 2026 (`31f453b`, §0), after the real-instance Clerk validation; CI 14/14, `main` 7/7 |
| `kabNath/vidimus` | `feat/release-preparation` `a6de69c` | **superseded, kept**: split on 28 Dec into `feat/b9-signing-keys` and `feat/b4-b10-release-tools` (§1.1). Backed up as the local branch `backup/release-preparation-a6de69c` and as a verified bundle in the repository's `.git/backups/`. Not pushed |

Production pin on this branch: **`51e80ec`** (vidimus-audit 0.1.0a4, the merge commit of vidimus PR #6), moved on 26 Dec 2026 with the owner's authorisation, through PR #5's branch. Previously `f031962` (0.1.0a3). Pushed on 26 Dec; **CI tests it** (run 51929684306, §5).

### 1.1 Branches of 28 Dec: Spec Conformance merged except PR #13; Vidimus awaiting the owner's sign-off

"Local checks" ran on 28 Dec on a developer machine. **Spec Conformance**: the branches below were pushed on 28 Dec (no pull
request, no merge); the CI of each pushed commit is in the table. **Vidimus**: nothing pushed, no CI. Vidimus branches need the
owner's DCO sign-off (D13) before they can pass its DCO check; Spec Conformance has no DCO rule. Order = proposed integration
order; every merge is a merge commit.

**Vidimus** (`main` = `51e80ec`)

| # | branch | tip | content | local checks (branch alone) | review rule |
|---|---|---|---|---|---|
| 1 | `ci/maintenance` | `a4159af` | GitHub Actions to their Node 24 majors; `docs/INFRA_REVIEW_2026-12.md` | actionlint; governance tests | CI change |
| 2 | `test/neurosym-dpll` | `7991fc8` | B6: 43 more hand-written cases (AI-written, not an independent human review); DPLL checked against an independent truth-table reference (17,902 + 7,176 exhaustive formulas, 79,677 assumption calls, seeded random 3-SAT up to 12 variables, a property test); six solver/verdict fixes, **five of which change verdicts** (two false CONFORMANT removed; one NON_CONFORMANT → INDETERMINATE; one INDETERMINATE → CONFORMANT, to be reviewed). Historical 30/30 benchmark unchanged; the language-model arm is still a stub | `make check` 540 passed; neurosym coverage in `tests/`: benchmark 0 → 99 %, core 34 → 94 % | verdict changes: review the discharge fix |
| 3 | `test/contract-and-coverage` | `d7dd93d` | 16 local EVM tests of `VidimusAnchor` (no network, no deployment); contract comments corrected to the hash the SDK computes; 65 negative tests; coverage 80 → 85 % | `pytest` 569 passed; contracts 16/16 | comment fix in the contract source: owner decides the scope |
| 4 | `ci/research-tests` (on 3) | `d5c7964` | D16: `.github/workflows/research.yml`, two jobs (no torch; torch CPU from the PyTorch CPU index), `make research-check*`, governance tests extended. Runs 6 files, 1 test deselected; `test_attest_pretraining` excluded (3 AdamW steps); the 3 research test files of the release-tools branches excluded until read on the merged tree | no torch 113 passed; torch CPU 17 passed, 5 skipped (CUDA), 1 deselected; `make check` 573 passed; actionlint clean | CI change; not to be made a required check as it stands (path filter) |
| 5 | `feat/b4-b10-release-tools` | `b0370f9` | B4 replication, export check, B10 package tool and card | `make check` 504 passed; 91 research tests; package rebuilt byte-identically | not cryptographic |
| 6 | dedicated security branch (not pushed) | `8db0981` | security hardening of services, receivers, storage and key handling (details withheld until the fix is published, as vidimus `SECURITY.md` requires for vulnerabilities); **D18**: TLS, persistence and the report of an expected manifest without completion | `make check` 637 passed; mutation checks on every new guard but one (documented) | **cryptographic and authentication**: dedicated PR; 24 h after the signed-off push; whole diff re-read |
| 7 | `feat/b9-signing-keys` | `241ff50` | B9: research stages never create a key; retrospective attestation tool; `docs/B9_ATTESTATIONS.md` (coverage line corrected); one test-only fix | `make check` 504 passed; 87 research tests | **cryptographic**: dedicated PR; 24 h; re-read |

Superseded and kept: `feat/release-preparation` `a6de69c`, backed up as `backup/release-preparation-a6de69c` and as a verified bundle
in the repository's `.git/backups/`.

**Spec Conformance** (`main` was `198c25f`; now `09e361e`, see the merge table below)

| # | branch | tip | content | local checks (branch alone) |
|---|---|---|---|---|
| 1 | `ci/maintenance` | `57cdb8f` | GitHub Actions to Node 24 majors; `terraform fmt`; `docs/INFRA_REVIEW_2026-12.md` | `terraform validate`; Fly config test; actionlint |
| 2 | `fix/terraform-security` (on 1) | `6fd11be` | **D14**: deploy role limited to `main` with an `aud` condition; RDS private, encrypted, deletion protection, final snapshot, backups; secrets through Secrets Manager with write-only arguments, out of plan and state; versions pinned with a lock file; encrypted S3 backend prepared (commented out); verified TLS to RDS and an `https://` sidecar URL; offline Terraform CI job; Node 22 LTS; Qdrant v1.18.0 everywhere; alpine 3.24 | `terraform test` 13/13 (mock provider), mutation checks; checkov 27/17 → 73/10 (local only); Docker builds; integration 13/13; backup restore test |
| 3 | `feat/module-hardening` | `7aa8d59` | seven module fixes; resource budgets of document reading (real unpacked size of a `.docx`, PDF page limit); **D18**: runs persisted with a heartbeat, a killed run becomes `interrupted` with its stored verdicts (migration `20261228120000_run_heartbeat`); plaintext to public hosts refused in production | vitest 242; integration 20/20 (includes a SIGKILLed run) |
| 4 | `test/navigator-browser` (on 3 at `d71a55e`) | `d673112` | A4: 8 reproducible browser tests of the evidence navigator (Playwright, Chromium, no external service) and a CI job | 8/8 in 5 runs and 80/80 in 10 repeats; mutations caught |
| 5 | `feat/human-validation-kit` | `80cd6aa` | protocol and offline tooling for the human validation of the 65 expected requirements; merge of 3 to resolve the lint script | vitest 281 after the merge |
| 6 | `docs/register-public` | this branch (one commit on `main`; replaces the local `docs/register-release-preparation`, whose wording of unpublished Vidimus security fixes was too detailed for a public repository) | register, `docs/SCIENTIFIC_STATUS.md`, `docs/PROTOCOLS_REMAINING.md`, corrections to `eval/BENCHMARK-V3.md` | – |
| 7 | `chore/npm-advisories` | see the pull request | npm advisories 27 → **0** (vitest 4, LangChain 1.x with zod 4, Next 16, exceljs replaced by a minimal `.xlsx` writer on fflate); **D15** offline Clerk tests and `docs/CLERK_NEXT16_VALIDATION.md`; merges of 4 and 5 with the export conflict resolved (several worksheets; the `Run` sheet of interrupted runs kept) | `npm audit` 0; vitest 366; browser 8/8; integration 20/20; build |

**Merged on 28 Dec 2026** (owner's authorisation; merge commits only; before each merge `origin/main` was merged into the branch with a
merge commit, its CI re-run, and the merge pinned to that validated head with `--match-head-commit`; no rebase, no force-push):

| order | PR | branch | validated head | checks on that head | merge commit | `main` CI after the merge |
|---|---|---|---|---|---|---|
| 0 | #14 | `fix/manifest-retry-idempotent` | `6dd5d68` | 10/10 | `581a944` | run 52276987325, 5/5 |
| a | #7 | `ci/maintenance` | `b287b02` | 10/10 | `26c1219` | run 52279524001, 5/5 |
| b | #8 | `fix/terraform-security` | `1d0a2c3` | 12/12 | `b684d78` | run 52280579696, 6/6 |
| c | #9 | `feat/module-hardening` | `5427ffb` | 12/12 | `eb633f0` | run 52281498904, 6/6 |
| d | #10 | `test/navigator-browser` | `4f4aa38` | 14/14 | `dd47151` | run 52282450469, 7/7 |
| e | #11 | `feat/human-validation-kit` | `65dcff3` | 14/14 | `1a0dcb7` | run 52283607702, 7/7 |
| f | #12 | `docs/register-public` | `7959eda` | 14/14 | `09e361e` | run 52284653437, 7/7 |
| g | #13 | `chore/npm-advisories` | `6dac873` | 12/12 | **not merged** (Clerk checklist) | – |

"Checks" counts the `push` and `pull_request` jobs of the workflow `ci`; none was skipped or cancelled.

**PR #14** fixed a defect found by the `pull_request` CI of #8 and #11: the sidecar signs a manifest with the time in whole seconds,
so a retry of the same request that crossed a second boundary was refused with 409. A retry is now idempotent when only the signing
time and what depends on it differ; the signer must be the same and the first signed manifest is kept. Tested for integrity,
signer, eleven content changes, completion manifests and concurrency, with mutation checks.

**Regression check of `main` `09e361e`** (28 Dec, local): `tsc`, lint, unit, vitest 284, build, browser 8/8, `terraform fmt`,
`validate` and `test` 13/13, the 14 sidecar suites against the pinned Vidimus, integration 20/20. `npm audit`: 27 (3 critical,
10 high, 14 moderate) until PR #13 is merged. `main` with PR #13 merged locally: vitest 482, build, `npm audit` 0, browser 14/14.

**CI of the pushed Spec Conformance commits** (28 Dec, workflow `ci`, all jobs `success`): `ci/maintenance` `57cdb8f` run
52261231651, 5/5; `fix/terraform-security` `6fd11be` run 52261237316, 6/6 (including the new offline Terraform job);
`feat/module-hardening` `7aa8d59` run 52261243194, 5/5; `test/navigator-browser` `d673112` run 52261248455, 6/6 (including the new
browser job); `feat/human-validation-kit` `591d183` run 52261253510, 5/5; `chore/npm-advisories` `79d35f9` run 52261262234, 6/6. Later
commits are checked in their pull requests.

**Cross-checks of the combinations** (28 Dec, local): the seven Vidimus branches merged in the order above: `make check` 742 passed;
research CI targets as above; the three research test files of the release-tools branches 28 passed; contracts 16/16; the 14
Spec Conformance sidecar suites pass against that combined Vidimus (the pin is unchanged). The seven Spec Conformance branches merged
in the order above: `tsc`, lint, unit, vitest 366, build, `npm audit` 0, browser 8/8, `terraform test` 13/13, integration 20/20, the
sidecar suites with the pinned Vidimus. Three cross-branch defects found this way and fixed on their branches: two tests wrote private
test keys with permissions that a stricter key-loading rule of the security branch refuses (`d7dd93d`, `241ff50`); the research-test
classification would have failed after the release-tools branches merged (`d5c7964`). The export conflict between the xlsx writer and
the `Run` sheet was resolved in `48b18de`.

**Nothing lost in the split** of `feat/release-preparation`: the 13 code files are byte-identical to `a6de69c`; the shared
`research/posttrain/pipeline.py` is the union of the two branches' changes; all 25 research test functions are present with
unchanged bodies; every changelog entry kept.

**Evidence preserved outside the repositories** (not committed): the 24 Dec A4 browser script, its log of 13 checks and three
screenshots in `.git/backups/a4-browser-checks-20261224/` of this repository, with SHA-256 sums; the B10 rebuild log in vidimus
`.git/backups/b10-rebuild-20261228/`. The commit the A4 checks ran on is not recorded, so they remain unevidenced in the repository.

## 2. Workstreams A1–A8

Software. "Local" means implemented; no row is on `main` of spec-conformance, and no vidimus row is on `main` until PR #6 is merged.

> **Status in seven categories** (implemented / tested locally / validated in CI / validated experimentally / inconclusive /
> incomplete / blocked) for all 18 workstreams, checked against the stored receipts on 28 Dec: `docs/SCIENTIFIC_STATUS.md` §2. The
> tables below keep the history; where they differ, the status document is the more recent and names its evidence.

| item | local | unit | integration | CI | open, limits |
|---|---|---|---|---|---|
| **A1** Consolidation of the branches of both repositories | yes | yes | vidimus PR #6 merged. PR #5 merged into this branch locally, conflicts resolved; **tested locally on the pin `51e80ec` with no `VIDIMUS_REF`** (§6, 26 Dec) | vidimus `main` green; **this branch green on the pin `51e80ec`** at `1c1aa31`; PR #5 green at `3b12f60` (§5) | D2: merges, by the owner |
| **A2** Sidecar authentication, threat model, red-team set | yes | yes, deterministic layers | authentication only | yes, same layers up to `2f40930`; the v4 cases not yet (not pushed) | **63 cases, 59 attacks counted, on four surfaces: the criterion of 30 is met at the deterministic layers** (`eval/BENCHMARK-V3.md` §1.6). 49 attacks stopped when a corpus baseline is configured, 44 without. 10 open exposures. The first sidecar run let 4 of 15 through; 3 were fixed. Live group G2 needs paid calls, so the documented pass rate against a real model does not exist yet |
| **A3** Run manifests and reconciliation | yes | yes | yes: also a run that breaks half-way, recorded as `failed` with its verdicts kept | vidimus side green | AWS App Runner has no persistent volume; Fly never deployed (D4) |
| **A4** Grounding check and evidence navigator | yes | yes | yes; 13 checks in a headless browser on 24 Dec (script and log preserved outside the repository, commit not recorded); 8 new reproducible browser tests on `test/navigator-browser`, 28 Dec | yes, without the browser checks | synthetic clauses only; grounding with a real model needs paid calls |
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
| **B2** Pretraining ladder | **30 Dec: controlled ladder done**, pre-registered: 17.3 / 40.4 / 98.3 M at context 1024, 4.96 tokens per parameter, 2 seeds each; validation loss falls with size (means 4.594, 3.530, 3.0145; seed spreads 0.001–0.075). The 21 Dec 98.3 M model had a faulty learning-rate schedule (§0) | no scaling claim (three sizes, sub-Chinchilla budget); the owner decides whether downstream stages move to the corrected base |
| **B3** Continued pretraining | run; **its gate failed**: general loss 3.452 → 4.081 (+18.2 %, budget +5 %) | another replay mixture or learning rate, on a real domain corpus. The corpus used was a subset of the pretraining data |
| **B4** SFT, LoRA, QLoRA | six variants, 200 validation items: 36.5–46.0 % against a majority baseline of 79.5 % [73.4, 84.5]. **Gate failed.** The baseline was refitted on the training split (23 Dec): the same 79.5 % | a variant above the baseline. **Replicated on 24 Dec:** the six weight files give exactly the recorded scores, in total and per task. Paired comparison, now possible (exact McNemar, Holm over 15 pairs; exploratory, one seed): **6 of 15 pairs differ**. In each, LoRA or QLoRA without continued pretraining beats full fine-tuning (with or without) or QLoRA with continued pretraining. All variants remain below the baseline. The sealed test split has never been scored. 89 % of the 13-grams tested occur in the pretraining text |
| **B5** RLVR, DPO, process reward models | gate implemented | **blocked by B4**, as designed; nothing trained |
| **B6** Neuro-symbolic verification | 30 of 30 on hand-written cases; in the library | real specification text; the comparison with a language model used a stub |
| **B7** Interpretability | run on the GPU. Probing **inconclusive** (277 training examples for 768 dimensions, 4 of 395 in the minority class); patching shows **no localisation** (4 prompt pairs, every layer recovers); ablation effects −0.20 to +3.24 nats | more, balanced examples or a reduced dimension; harder prompt pairs |
| **B8** Inference and quantisation | run on the GPU: prefill 148,163 tokens/s at best, decoding 2.66 ms per token without a cache; nf4 3.88 times smaller, loss +0.034, prefill at 0.28 of the speed; bf16 twice smaller, +0.0006 | 4,096 evaluation tokens (4,080 predicted positions, as the receipt's verdict text says) and no interval; effect on task accuracy not measured; cached decoding |
| **B9** Experiment tracking and attestation | six historical records intact (hash and signature; two signing formats, both recognised). Retrospective statement prepared **unsigned**, over 39 files of B2–B8 and the export. Key handling fixed on `feat/release-preparation`; since 28 Dec B7 and B8 also check the key before their compute stages. Read-only review of the B9 and B10 code: no security defect; six minor defects fixed (`a6de69c`) | **identity and time not established for any record**; the statement is unsigned until the owner names a key (§4, D11) |
| **B10** Preparation of the distribution on Hugging Face | **package assembled locally** for the pretrained model (25 Dec), §3.1. Rebuilt on 28 Dec with the corrected tool: byte-identical; checksums verify; loads and generates offline with `transformers`, inputs `input_ids` and `attention_mask` only | **not satisfied**: licence and checkpoints undecided (D12); publication blocked |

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
| Licences | **checked 24–25 Dec.** The parquet files are byte-identical to `Salesforce/wikitext` at `b08601e`. The authors' 2016 page says CC BY-SA without a version. Wikimedia's terms of 2016 say CC BY-SA 3.0 and GFDL. CC BY-SA 3.0 adaptations may use a later version. **Proposal:** weights and tokenizer under CC BY-SA 4.0 with attribution (28,231 distinct article titles (28,472 title rows) in the training split) and a change notice; code under Apache-2.0; no GFDL | **owner's decision**, in writing. Not legal advice |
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
| D9 | **npm advisories**: 27 on `main` (3 critical, 10 high, 14 moderate); **0** on `chore/npm-advisories`, without overrides or suppression: exceljs replaced by a 94-line writer on fflate (alternatives compared in `docs/NPM_ADVISORIES.md`). Not checked: opening the file in Microsoft Excel or LibreOffice | owner: review; D15 first |
| D10 | Specifications must be ingested again to benefit from parser v2 (paid embeddings) | owner |
| D11 | *31 Dec: options and consequences in `docs/DECISIONS_D11_D12.md`.* **Signing key for B9** (options: vidimus `docs/B9_SIGNING_KEY_DECISION.md`). The current list has five current keys and is **rejected** by `vidimus.audit.trust`; signing refuses it. Either create one persistent key, list and publish it, and only then sign (recommended); or reuse an existing listed key (all five were created and listed by the runs themselves). Explain or retire `47c1fa5f…`. Optional time proof (RFC 3161, OpenTimestamps or a public commit of the hash; each sends only a hash). Nothing is signed until then | owner |
| D12 | *31 Dec: options in `docs/DECISIONS_D11_D12.md`; the 25 Dec candidate is the faulty-schedule run, the corrected base has no export yet.* **Licence and checkpoints for B10**: accept or change the CC BY-SA 4.0 proposal; authorise the export file by file | owner |
| D13 | **DCO sign-off of the vidimus branches.** *31 Dec: twelve branches, review sheet, script, patch and bundle prepared, full rehearsal under a test identity passed (§0).* Since 28 Dec the work of `feat/release-preparation` is on two new branches (§1.1) whose commits nothing cites yet, so signing them off with `git rebase --signoff origin/main` rewrites nothing that is referred to; the original commits stay in the backup. Earlier text, kept: Vidimus requires a `Signed-off-by` from a person in every non-merge commit of a pull request; `7dbc8eb`, `51c4851` and `a6de69c` have none, and a sign-off is part of the commit, so adding it changes their SHAs. Either the owner, after review, re-creates them signed off (`git rebase --signoff origin/main`, the check's own advice for commits nothing refers to; the old SHAs are cited only in this register, as local commits), or the commits stay as they are and the pull request cannot pass the check. Nobody signs off for the owner | owner |
| D14 | **Terraform security**: approved 28 Dec, **fixed on `fix/terraform-security`, offline only** (no plan or apply against AWS). Owner actions: create the state bucket and migrate state; rotate every secret held by any old local state; provide `vpc_id`, private subnets and NAT; add the RDS CA bundle to the image and set `db_tls_ca_path`; read the first plan line by line (the database moves subnet and security group); run `deploy.yml` from `main` or a listed protected environment. Left: 10 checkov findings (cost or app changes), images not pinned by digest | owner |
| D15 | **Clerk under Next 16**: approved 28 Dec. Offline tests added (route matrix with the real middleware, forged tokens, fail-closed without keys). Three defects found and fixed on the branch: protected API routes now answer 401/403 JSON (the owner chose to keep 401 on an expired session, with a notice and a sign-in link in the interface); dotted page paths go through the gate; a signed-in user without an organisation gets 403 on the API and `/onboarding` on pages. **The 13-item checklist of `docs/CLERK_NEXT16_VALIDATION.md` needs the owner's Clerk development instance or a deployment**, before merging `chore/npm-advisories` | owner |
| D16 | **Research tests in CI**: approved 28 Dec; done on `ci/research-tests` (separate workflow). **The owner confirmed on 28 Dec** that tests taking training steps stay out of this workflow (`test_attest_pretraining.py` and the deselected `cuda_smoke` test included). Still to do: classifying the three release-tools research test files after their branches merge | owner |
| D17 | **Budgets**: approved 28 Dec; estimates in `docs/PROTOCOLS_REMAINING.md` §B (no paid call; public price list read 28 Dec). Recorded spend: 3.065 USD (six runs, list-price estimates), 1.416 USD where per-call records exist. New paid work: 1.65–2.58 USD for the core set, 2.8–6.5 USD for all paid items; **if past runs count against the 8 USD cap, the high end (9.6 USD) exceeds it**. GPU: about 7–40 GPU-hours, up to ~50 with P9; rental price assumed, not checked. **Decided 31 Dec: past runs count, 4.935 USD left at that point.** Spent since: 1.746 USD; 3.189 USD left on that reading (§0) | – |
| D18 | **TLS, persistence, interrupted runs**: approved 28 Dec; fixed on the dedicated Vidimus security branch and `feat/module-hardening` (Spec Conformance). Left: an interrupted run is not resumed and its completion manifest never sent; spans of a killed run are lost (needs a queue, D4); the independent verifier does not implement the missing-completion report; operational steps for the owner before the security branch is used (kept with that branch); Fly 6PN encryption not verified | owner |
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
| spec-conformance `main` `581a944` … `09e361e` | **green after each of the seven merges of 28 Dec** (runs 52276987325, 52279524001, 52280579696, 52281498904, 52282450469, 52283607702, 52284653437; 5 to 7 jobs, all `success`, read from the GitHub API); §1.1 |
| spec-conformance PR #8 and #11, `pull_request` runs of 28 Dec 10:16 | **red, 1 job each** (`vidimus-svc`: "an identical re-commit is idempotent"); the `push` runs of the same commits were green. Cause: a defect on `main`, fixed by PR #14; not re-run, the branches were updated instead |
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
| 28 Dec 2026 | Spec Conformance PR #6 merged by the owner (`198c25f`); `main` CI green 5/5. Vidimus `feat/release-preparation`: `origin/main` merged in (`45493b9`, no file changed), `7dbc8eb` and `51c4851` kept. Read-only review of the B9 and B10 changes by a separate agent: no security defect; six minor ones fixed in `a6de69c` (B7 and B8 check the key before computing; package facts read from receipts; wider private-path check; freeze chosen by date; tokens seen from the signed record; windows named by stride) and the changelog entry added. Validation without training: `make check` (lint, format, types, independent verifier, 504 tests with coverage, build and `twine check`); 103 research tests that do not train; package rebuilt byte-identically; six historical records intact; unsigned statement unchanged (sha256 `d4fd9719…`). Local DCO check: 3 commits without sign-off (D13). Nothing pushed, signed, published, deployed or trained; no key created or used; Spec Conformance pin unchanged. B4, B9 and B10 stay open. |
| 28 Dec 2026 | Module review on `feat/module-hardening` (local, not pushed): seven focused fixes with tests, no paid call, stand-in model and embedder, invented text. Search over several specs ranked as one list and embedded once; navigator replies and extraction section labels validated; optional keyword and hybrid seeds (reciprocal rank fusion, Lucene-safe query; default stays vector, quality not measured); navigator lists de-duplicated and bounded; Excel cell limit; spans for the manifest commitment and store. vitest 124 → 157, integration 13 → 16, unit tests, lint, types and build pass. No CI run. Details and what remains: `docs/MODULE_REVIEW_2026-12.md`. |
| 28 Dec 2026 | Vidimus `feat/release-preparation` backed up and split into `feat/b9-signing-keys` and `feat/b4-b10-release-tools`, nothing lost (§1.1). New local branches: a dedicated vidimus security branch (findings fixed with tests; behaviour changes; details withheld until published), `test/contract-and-coverage` (contract tests, coverage 85 %), `ci/maintenance` in both repos; spec-conformance `chore/npm-advisories` (27 → 3) and `feat/module-hardening`. Audit of 61 claimed results against their receipts: 45 verified, 9 reported only, 6 mismatches (corrected, none changes a gate or a result), 1 without stored evidence (A4 browser checks). B3 and B4 stay failed, B5 blocked by B4's gate, B7 inconclusive. Protocols of the remaining experiments in `docs/PROTOCOLS_REMAINING.md`. No push, no CI run on these branches, no training, no paid call, no key created |
| 28 Dec 2026 | Owner approved D14–D18 and further independent work. Done on local branches (§1.1): Terraform security fixes (offline tests, no apply); Clerk under Next 16 tested offline, real checklist for the owner; npm advisories 27 → 0 (exceljs replaced); research tests in a separate CI workflow; security hardening and interrupted-run reports (Vidimus, details withheld until published) and interrupted runs, transport policy (Spec Conformance); human validation kit for the 65 requirements (no annotation); B6 cases and DPLL against an exhaustive reference (six fixes, five change verdicts); A4 browser tests (the 13 historical checks stay unevidenced; their files preserved outside the repository). Evidence search of the 9 results reported only: 3 now verified, 7 partial (the A4 browser checks included), none missing outright; totals 48 verified, 7 partial, 6 mismatches (corrected). Budget estimates updated (D17). Both repositories' branches merged together locally in the proposed order and checked; three cross-branch defects fixed. D11 and D12 remain the owner's. No push, no CI run on these branches, no training, no paid call, no key created or used |
| 28 Dec 2026 | Seven Spec Conformance pull requests opened (#7–#13) with the owner's authorisation, after a scan for secrets, private paths and unpublished vulnerability details. The `pull_request` CI of #8 and #11 found an intermittent sidecar failure; cause a real defect on `main` (a retried manifest commit across a second boundary refused with 409); fixed and tested in PR #14, merged. #14, #7, #8, #9, #10, #11, #12 merged in this order by merge commit, each after `origin/main` was merged into it and its CI re-run, each pinned to its validated head; `main` CI green after every merge; regression check of `09e361e` passed (§1.1). PR #13 stays open until the owner's Clerk checklist. Vidimus: nothing pushed; sign-off script prepared and dry-run in a throwaway clone; a further security fix added to the dedicated security branch (details withheld under vidimus `SECURITY.md`); the pin is unchanged. |
