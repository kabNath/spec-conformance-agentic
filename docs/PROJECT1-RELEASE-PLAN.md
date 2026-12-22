# Project 1 — validation, blockers and release plan

State at 22 Dec 2026. **Nothing has been pushed, merged, tagged, released or published.** No training has been
relaunched. No security control has been circumvented. No paid API call has been made.

This file is in English, per the project's documentation convention. The two older operational documents it
cross-references — `docs/RUN_TESTS.md` and `docs/publication-checklist.md` — are in French and are left as
they are rather than half-translated; `publication-checklist.md` describes an earlier state (`6be9042`) and is
superseded by §3 and §4 below wherever the two disagree.

Branch state this file describes:

| repo | branch | HEAD | base | commits ahead |
|---|---|---|---|---|
| `kabNath/vidimus` | `feat/run-manifest` | `6e72e56` | `origin/main` `41e45d5` | 35 |
| `kabNath/spec-conformance-agentic` | `feat/vidimus-dedup` | `f243d80` | `main` `e828cb4` | 10 |

Both working trees are clean. The production pin `f031962` **is an ancestor of `vidimus/origin/main`**, so it
stays resolvable; this was re-verified, not assumed.

---

## 1. Importing the cumulative bundles

Both bundles are incremental: each requires its base commit to be present already, which is why
`git bundle verify` lists a required ref. Import into the existing clones — **never into a new repository.**

```bash
# Vidimus — requires 41e45d5 (origin/main) to be present
cd vidimus
git bundle verify /path/to/vidimus-cumulative-20261222.bundle
git fetch /path/to/vidimus-cumulative-20261222.bundle feat/run-manifest:feat/run-manifest
git log --oneline 41e45d5..feat/run-manifest   # expect 35 commits
```

```bash
# Spec Conformance — requires e828cb4 (main) to be present
cd spec-conformance-agentic
git bundle verify /path/to/spec-conformance-cumulative-20261222.bundle
git fetch /path/to/spec-conformance-cumulative-20261222.bundle feat/vidimus-dedup:feat/vidimus-dedup
git log --oneline e828cb4..feat/vidimus-dedup   # expect 10 commits
```

If `git bundle verify` reports a missing prerequisite, the clone is behind: fetch `origin` first. Do not
force anything, and do not create a replacement branch.

---

## 2. Local validation commands

Every command below is free: no paid API call, no network beyond package installation. All of them were run
in this session and the counts are measured, not expected.

### 2.1 Vidimus

```bash
cd vidimus
python3 -m venv .venv && .venv/bin/pip install -e ".[dev,otel]"
.venv/bin/python -m pytest -q tests -p no:cacheprovider            # 392 passed
.venv/bin/python -m pytest -q research/tests -p no:cacheprovider   # 269 passed, 5 skipped
```

The 5 skips are CUDA-only and skip on a machine without a GPU. On the university RTX 4090 they run; **they
have not been re-run there since the A5/A6/A8 work**, so treat GPU coverage as unverified for those commits.

```bash
.venv/bin/ruff check --no-cache src tests
.venv/bin/ruff format --no-cache --check src tests
node verifier/test.mjs                                             # browser verifier, no browser needed
```

### 2.2 Spec Conformance

```bash
cd spec-conformance-agentic
npm ci
npx tsc --noEmit                 # 8 errors, IDENTICAL to main; 0 in lib/graph, lib/redteam, lib/telemetry
npm run test:unit                # 202 lines marked ok, no failures
```

The 8 TypeScript errors pre-date this work (implicit `any` in four app/script files, and two Prisma
`InputJsonValue` namespace errors from the installed client). They are unchanged from `main` and are not
introduced here. They are **not** fixed in this branch: fixing them is a separate change.

### 2.3 The v3 benchmark, free part

```bash
npx tsx scripts/eval-baselines.ts --json eval/baselines-v3.json
npx tsx scripts/eval-baselines.ts --selftest
npx tsx scripts/eval-redteam.ts --json eval/redteam-results.json
```

Both are in `npm run test:unit`. `eval-redteam.ts` exits non-zero only when a case at layer
`deterministic` behaves other than `eval/redteam-set.json` specifies; the six recorded exposures at layers
`corpus` and `none` are expected to commit and do not fail the run. See `eval/BENCHMARK-V3.md`.

### 2.4 Sidecar

```bash
cd spec-conformance-agentic
../vidimus/.venv/bin/python -m pytest -q vidimus-svc -p no:cacheprovider   # 39 passed
```

Do **not** install `vidimus-svc/requirements.txt` into the Vidimus development environment: it pins the public
`f031962` and silently replaces the local build. This was observed in practice, not predicted.
`vidimus-svc/requirements-candidate.txt` is the test overlay and documents the install order; it bakes in no
default path on purpose.

### 2.5 What these commands do not establish

- That anything works on real 3GPP or O-RAN text. The red-team clauses are synthetic and the gold set is 40
  items with a 29.6-point interval width.
- That the assessor or verifier resists any injection. Every red-team case supplies the model's output.
- That the manifest wiring works in the real application. `scripts/test-manifest-wiring.ts` uses an in-memory
  double at the client boundary — **fixtures, not the running pipeline**.
- That the GPU path still holds for the most recent Vidimus commits.
- That the no-specification-text claim on `eval/redteam-set.json` is machine-checked. It is an authorship
  claim; `scripts/check-no-spec-text.ts` needs the licensed corpus, which is not in this environment.

The only end-to-end result here is the OTLP path: a live `secure_otlp_receiver` returned 200 with one trace
stored for an authenticated POST, and 401 with nothing stored and `bad_token` counted for a bad one.

---

## 3. External blockers

Each of these is outside this environment. None can be worked around from here, and none was.

### 3.1 Blocking the A1 merge

| # | blocker | who clears it | note |
|---|---|---|---|
| B1 | **Vidimus PR #4 needs a manual retarget.** It targets `fix/pypi-distribution-name` (PR #3), not `main`. `delete_branch_on_merge: false` on both repos, so merging #3 does not auto-retarget #4. | you, in the GitHub UI | Merge order is #3 then #4. Use merge commits and keep the source branches. |
| B2 | **The `pypi` environment's protection rules could not be read.** The GitHub API path returned through the proxy filtered; the setting is unknown, not absent. | you, in repository settings | **Must be confirmed before the publication path is enabled at all** (§4.1). |
| B3 | **No push, merge, tag or release is authorised.** | you | Standing constraint; nothing here assumes otherwise. |

### 3.2 Blocking the v3 benchmark

| # | blocker | who clears it |
|---|---|---|
| B4 | **No OpenRouter key is available to this environment, and none may be placed in it.** A key written into a cell or a script is copied into the run record. | you, running the paid groups yourself |
| B5 | **The 8 USD paid budget of `eval/BENCHMARK-V3.md` §5 is unapproved.** | you |
| B6 | **The licensed 3GPP corpus is absent**, so `scripts/check-no-spec-text.ts` cannot run and nothing can be evaluated on real specification text. | you, on the machine holding the corpus |

### 3.3 Blocking GPU re-verification

| # | blocker | who clears it |
|---|---|---|
| B7 | **The RTX 4090 is on the university server**, reachable from your WSL2 machine, not from here. The 5 CUDA tests and any re-run of B4/B7/B8 happen there. | you |
| B8 | **University network restrictions** are not to be bypassed and no remote-access infrastructure is to be installed. | standing constraint |

### 3.4 Blocking a pilot deployment

| # | blocker | who clears it |
|---|---|---|
| B9 | **No cloud account is connected and no hosting decision is made.** `docs/HOSTING_OPTIONS.md` prices the options; `deploy.yml` is `workflow_dispatch` only, so nothing deploys on push. | you |
| B10 | **The production Ed25519 key** must exist as a secret, with its fingerprint recorded separately, and `vidimus-svc` must not be reachable from the internet. | you, at deployment time |

---

## 4. Deployment and publication plan

Ordered, with the gate on each step. **No step below has been taken.** Steps marked **approval** need your
explicit word in the conversation; steps marked **you** are yours to perform because I cannot.

### 4.1 Publication paths that are already armed — read before tagging anything

There are **two** automatic publication triggers, not one.

1. **Vidimus `release.yml`** does not exist on `main`. PR #4 adds it, with `on: push: tags: ["v*"]` and the
   `pypi` job gated on `if: github.event_name == 'push'`. **Merging PR #4 creates the path by which any `v*`
   tag publishes to PyPI automatically.** B2 must be cleared first: if the `pypi` environment has no
   protection rule, a tag is a publication with no human gate.
2. **Spec Conformance `release-images.yml` is already on `main`** and fires on `push: tags: ["v*"]`. It builds
   and pushes three images to GHCR — `app`, `migrate`, `vidimus-svc` — tagging two of them `:latest`, using
   `secrets.GITHUB_TOKEN`. It needs no extra secret and would simply run. This was not in the earlier
   inventory and is a correction to it.

Consequence: **after PR #4 merges, a single `v0.1.0a4` tag pushed to either repo is a publication.** Until you
have decided to publish, push no tag beginning with `v` to either repository. A remote tag does already exist
in Spec Conformance — `prereg-v2`, your own pre-registration tag — and it is not a `v*` tag, so it triggers
nothing. Vidimus has no remote tags.

### 4.2 Step order

| # | step | gate |
|---|---|---|
| 1 | Import both bundles (§1) and re-run §2 on your machine. | you |
| 2 | Re-run the 5 CUDA tests and the research suite on the RTX 4090; record the result. Do **not** relaunch training. | you |
| 3 | Read the `pypi` environment's protection rules (B2) and write down what they are. | you |
| 4 | Merge Vidimus PR #3 (`fix/pypi-distribution-name` → `main`) with a merge commit. | **approval** |
| 5 | Retarget Vidimus PR #4 to `main` in the UI, then merge it with a merge commit. Keep both source branches. | **approval** |
| 6 | Verify after each merge that `f031962` is still an ancestor of `main` and that `pip install 'vidimus @ git+…@f031962'` still resolves. | you |
| 7 | Merge Spec Conformance PR #5, then `feat/vidimus-dedup` → `main`. Re-run §2.2 and §2.3 on `main`. | **approval** |
| 8 | Run the v3 paid groups (`eval/BENCHMARK-V3.md` §5), probe first, in order, within the 8 USD cap. | **approval** + B4 |
| 9 | Report the v3 result against the pre-registered criteria, without changing any threshold or prompt. | — |
| 10 | Decide whether to publish at all. Only then consider a `v*` tag, knowing §4.1. | **approval** |
| 11 | If publishing: bump the Spec Conformance pin from `f031962` to the new Vidimus commit, **but only once that version is actually installable from the public repository**. Keep the old pin until then. | **approval** |
| 12 | Deploy a pilot, if at all: hosting choice from `docs/HOSTING_OPTIONS.md`, `deploy.yml` by `workflow_dispatch`, production key as a secret with its fingerprint recorded separately, sidecar not internet-reachable. | **approval** + B9, B10 |

Steps 1–3 and 6 need no approval: they only read and verify.

### 4.3 Candidate packaging, unchanged

`vidimus/scripts/build_candidate.sh` refuses a dirty tree, copies the tree, rewrites the version to
`<base>+g<sha>`, builds, and writes `CANDIDATE.json` with a SHA-256 per artefact. The local version
identifier is PEP 440 and **PyPI refuses it**, which is deliberate: a candidate cannot be uploaded by
accident. A candidate is installed into an isolated environment only, and the production pin is never touched
to test one.

---

## 5. What is still not done

Carried forward, so it is not mistaken for complete:

- **A4** grounding/retrieval navigator — not started.
- **A7** independent evaluation v3 — pre-registered (`eval/BENCHMARK-V3.md`), free part done, paid part blocked.
- **A2** red-team injection set against the live models — the set exists; the live run is group G2, blocked.
- **B2 scaling ladder** — unsatisfied. One model, one context length. No scaling claim may be made.
- **B5** — still blocked by its gate: the six attested B4 variants (36.5 % to 46.0 %) all sit below the 79.5 %
  baseline [0.7284, 0.8407], and all 15 pairs are **not separated**.
- **Honest majority baseline on the real B4 run** — the oracle/honest gap measured 0.0 on that sample, so the
  defect had no effect there, but the receipt stage has not been re-run to confirm it on a fresh pass. No
  training is needed for that.
- **PI-05** — no mitigation, and the candidate fix in `eval/BENCHMARK-V3.md` §1.3 is neither implemented nor
  promised.
