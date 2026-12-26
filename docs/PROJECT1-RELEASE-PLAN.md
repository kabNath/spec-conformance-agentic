# Project 1 — validation, blockers and release plan

**Current status lives in `docs/EXECUTION_REGISTER.md`; where the two differ, the register is right.** This file is the reasoning
behind the release, written on 22–24 Dec 2026, and the runnable sequence is in `docs/MERGE_AND_PUBLISH.md`.

Since it was written, the owner has merged vidimus PR #3, #4 and #5 and both feature branches have been pushed. Still true:
**nothing has been tagged, released or published**, no training was relaunched, no security control was circumvented and no
paid API call was made.

This file is in English, per the project's documentation convention. The two older operational documents it
cross-references — `docs/RUN_TESTS.md` and `docs/publication-checklist.md` — are in French and are left as
they are rather than half-translated; `publication-checklist.md` describes an earlier state (`6be9042`) and is
superseded by §3 and §4 below wherever the two disagree.

Branch state this file described when written (current state: the register, §1):

| repo | branch | HEAD | base | commits ahead |
|---|---|---|---|---|
| `kabNath/vidimus` | `feat/run-manifest` | `78e914e` | `origin/main` `41e45d5` | 36 |
| `kabNath/spec-conformance-agentic` | `feat/vidimus-dedup` | `3e0281c` | `main` `e828cb4` | 15 |

The production pin `f031962` **is an ancestor of `vidimus/origin/main`**, so it
stays resolvable; this was re-verified, not assumed.

> Snapshot of that date. Since 26 Dec 2026 the pin is `51e80ec`, the merge commit of vidimus PR #6 (`docs/EXECUTION_REGISTER.md`, D1).

---

## 1. Importing the cumulative bundles

Both bundles are incremental: each requires its base commit to be present already, which is why
`git bundle verify` lists a required ref. Import into the existing clones — **never into a new repository.**

```bash
# Vidimus — requires 41e45d5 (origin/main) to be present
cd vidimus
git bundle verify /path/to/vidimus-cumulative-20261222.bundle
git fetch /path/to/vidimus-cumulative-20261222.bundle feat/run-manifest:feat/run-manifest
git log --oneline 41e45d5..feat/run-manifest   # expect 36 commits
```

```bash
# Spec Conformance — requires e828cb4 (main) to be present
cd spec-conformance-agentic
git bundle verify /path/to/spec-conformance-cumulative-20261222.bundle
git fetch /path/to/spec-conformance-cumulative-20261222.bundle feat/vidimus-dedup:feat/vidimus-dedup
git log --oneline e828cb4..feat/vidimus-dedup   # expect 15 commits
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
.venv/bin/python -m pytest -q tests -p no:cacheprovider            # 393 passed
.venv/bin/python -m pytest -q research/tests -p no:cacheprovider   # 269 passed, 5 skipped
```

The 5 skips are CUDA-only and skip on a machine without a GPU. On the university RTX 4090 they run; **they
have not been re-run there since the A5/A6/A8 work**, so treat GPU coverage as unverified for those commits.

```bash
.venv/bin/ruff check --no-cache src tests          # All checks passed!
.venv/bin/ruff format --no-cache --check src tests # 60 files already formatted
.venv/bin/python -m mypy src/vidimus               # Success: no issues found in 33 source files
node verifier/test.mjs                             # browser verifier, no browser needed
```

All three are CI gates (`.github/workflows/ci.yml`). They were **broken on this branch and are now green**:
mypy reported 99 errors across 11 files and ruff 71, every one introduced by the A5/A6/A8, B6-promotion and
trust work, against an `origin/main` that is clean under all three. Four of the mypy findings were
substantive rather than annotation noise — see the commit message of `78e914e`. 19 files were reformatted
and every suite was re-run afterwards.

### 2.2 Spec Conformance

```bash
cd spec-conformance-agentic
npm ci
npx prisma generate              # REQUIRED before build/vitest; see below
npx tsc --noEmit                 # 0 errors
npm run test:unit                # no failures
npm run lint                     # clean
npm test                         # vitest: 88 tests
VIDIMUS_REF=<commit> npm run test:integration   # Docker: 12 tests on real services, no paid call
npm run build
```

**`tsc --noEmit` is now clean, 0 errors, down from 8.** Those eight were one root cause, not eight defects:
every one was a Prisma-typed call site, and the generated client does not exist until `prisma generate` has
run, so the typecheck silently required it. Six were implicit-`any` callbacks whose delegate degraded to
`any`; two referenced `Prisma.InputJsonValue`, which the empty namespace does not export. The callbacks are
annotated structurally and the JSON casts use `lib/prisma-json.ts`, a strict subset of Prisma's own
`InputJsonValue`, so the values stay assignable once the client exists. The repository now typechecks on a
fresh checkout.

**`npm run build` and `npm test` need a generated Prisma client.** `lib/clients/prisma.ts` instantiates
`PrismaClient` at module load, so `tests/compile-regression.test.ts` and the build's page-data collection
both fail without it — on `main` as well as here, verified by checking out `main` and reproducing both. CI
runs `npx prisma generate` before either, so this does not affect CI. It could not be run in the authoring
environment: `prisma generate` downloads its engine from `binaries.prisma.sh`, which that environment's
network policy refuses (403). Everything up to and including compile, lint and typecheck passes there.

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
../vidimus/.venv/bin/python vidimus-svc/preflight.py                       # must pass FIRST
../vidimus/.venv/bin/python -m pytest -q vidimus-svc -p no:cacheprovider   # 48 passed
```

`preflight.py` checks that the installed vidimus provides what the sidecar imports. Run it first: against a
vidimus without the unmerged work it names the missing modules and the merge order, instead of failing as a
`ModuleNotFoundError` five frames inside `main.py`. See §4.0.

Do **not** install `vidimus-svc/requirements.txt` into the Vidimus development environment: it pins the public
`f031962` and silently replaces the local build. This was observed in practice, not predicted.
`vidimus-svc/requirements-candidate.txt` is the test overlay and documents the install order; it bakes in no
default path on purpose.

### 2.5 What these commands do not establish

- That anything works on real 3GPP or O-RAN text. The red-team clauses are synthetic and the gold set is 40
  items with a 29.6-point interval width.
- That the assessor or verifier resists any injection. Every red-team case supplies the model's output.
- That the manifest wiring works with a real model. `tests/integration` now runs the pipeline against the real sidecar and
  stores, but the model is a stand-in.
- That the corpus baseline works against a real ingested corpus. `scripts/test-corpus-integrity.ts` exercises
  the real `judge()` with injected dependencies and `scripts/build-corpus-baseline.ts` was run end to end
  against a hand-written clause file, but never against Neo4j with an ingested specification.
- That the GPU path still holds for the most recent Vidimus commits.
- That the no-specification-text claim on `eval/redteam-set.json` is machine-checked. It is an authorship
  claim; `scripts/check-no-spec-text.ts` needs the licensed corpus, which is not in this environment.

The only end-to-end result here is the OTLP path: a live `secure_otlp_receiver` returned 200 with one trace
stored for an authenticated POST, and 401 with nothing stored and `bad_token` counted for a bad one.

---

### 2.6 The merge was rehearsed, not just planned

Done twice in a scratch worktree, pushing nothing: on 23 Dec, and again on 24 Dec with the tag↔version
guard branch inserted. The numbers below are the second run,
`main` → PR #3 → `chore/release-tag-version-guard` → `feat/run-manifest`, each with `--no-ff`:

| check | result |
|---|---|
| conflicts across the whole chain | **0** |
| resulting distribution name / version | `vidimus-audit` / `0.1.0a4` |
| `feat/run-manifest` touches `pyproject.toml` | **no** — which is why the rename and the bump do not collide |
| the guard step present in the merged `release.yml` | yes; `pypi` and `testpypi` environments intact |
| research tree identical to `feat/run-manifest` | yes — PR #3, PR #4 and the guard touch no file under `research/`, so its **269 passed, 5 skipped** carries over |
| ruff check / format / mypy strict on the merged tree | clean / 60 formatted / **no issues in 33 files** |
| library suite on the merged tree | **393 passed** |
| node verifier on the merged tree | pass |

The release workflow's own build gate was then rehearsed on that tree, step by step:

| workflow step | result |
|---|---|
| `python -m build` | built `vidimus_audit-0.1.0a4` sdist and wheel |
| `twine check --strict dist/*` | both PASSED |
| **the tag↔version guard, as a `v0.1.0a4` push** | **pass**; `v0.2.0` and `0.1.0a4` both rejected |
| built name and version match the declared ones | pass |
| clean-venv install, `import vidimus`, `vidimus version` | `0.1.0a4` |
| required extras present | all nine: all, anthropic, dev, duckdb, ollama, onchain, openai, otel, rag |

So tagging `v0.1.0a4` after the merge would build and pass the gate, and then **stop at your approval** on the
`pypi` environment. What this does not rehearse: the OIDC exchange with PyPI, which only happens for real,
and the Trusted Publishing configuration on pypi.org, which cannot be read from here — confirm that the four
values in `release.yml`'s header comment (owner `kabNath`, repo `vidimus`, workflow `release.yml`,
environment `pypi`) match what pypi.org has, or the publish fails at the OIDC step after you have approved it.

## 3. External blockers

Each of these is outside this environment. None can be worked around from here, and none was.

**Status at 24 Dec:** B1 and B2 cleared, and with B2 the two gaps it did not cover. B7 is reduced to one script. The rest stand.

| # | status | what remains |
|---|---|---|
| B1 | **cleared** | vidimus PR #3, #4 and #5 are merged |
| B2 | **cleared** | — |
| B3 | **standing** | your approval for each push, merge, tag and publication |
| B4 | **blocked** | an OpenRouter key, used by you, never placed in this environment |
| B5 | **blocked** | your approval of the 8 USD cap |
| B6 | **blocked** | the licensed 3GPP corpus, on the machine that holds it |
| B7 | **ready to execute** | one run of `vidimus/scripts/validate_4090.sh` on the server |
| B8 | **standing** | not to be worked around, and was not |
| B9 | **blocked** | a hosting decision |
| B10 | **blocked** | the production key, at deployment time |

### 3.1 Blocking the A1 merge

| # | blocker | who clears it | note |
|---|---|---|---|
| ~~B1~~ | **CLEARED 24 Dec (PR #3, #4, #5 merged).** ~~Vidimus PR #4 needs a manual retarget.~~ It targets `fix/pypi-distribution-name` (PR #3), not `main`. `delete_branch_on_merge: false` on both repos, so merging #3 does not auto-retarget #4. | you, one command | `gh pr edit 4 --base main`. Merge order is #3, #4, then the guard branch, then `feat/run-manifest`. Merge commits, source branches kept. |
| ~~B2~~ | ~~The `pypi` environment's protection rules could not be read.~~ **CLEARED 23–24 Dec.** `pypi`, `testpypi` and `ghcr` all require `kabNath` with administrator bypass disabled; `pypi` is additionally restricted to the tag `v0.1.0a4`; both Trusted Publishers are configured. Verified to bind: the `pypi` job declares `environment: pypi` and `github-release` carries `needs: pypi`. | — | §4.1 |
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
| B7 | **The RTX 4090 is on the university server**, reachable from your WSL2 machine, not from here. The 5 CUDA tests, the full research suite on GPU and the B4 rebaseline happen there. **Reduced to one command:** `VENV=<project1-env> bash scripts/validate_4090.sh --with-bundles <dir>`. It refuses to create a torch-less virtualenv, reports interpreter/torch/CUDA separately, and **demotes a CUDA test that skipped to FAILED**, because a skip is not a pass. It never relaunches pre-training and never writes to an existing receipt. | you, one run |
| B8 | **University network restrictions** are not to be bypassed and no remote-access infrastructure is to be installed. | standing constraint |

### 3.4 Blocking a pilot deployment

| # | blocker | who clears it |
|---|---|---|
| B9 | **No cloud account is connected and no hosting decision is made.** `docs/HOSTING_OPTIONS.md` prices the options; `deploy.yml` is `workflow_dispatch` only, so nothing deploys on push. | you |
| B10 | **The production Ed25519 key** must exist as a secret, with its fingerprint recorded separately, and `vidimus-svc` must not be reachable from the internet. | you, at deployment time |

---

## 4. Deployment and publication plan

Ordered, with the gate on each step. **Steps 3, 3b, 4, 5 and 6b are done; no other step has been taken.** Steps marked **approval** need your
explicit word in the conversation; steps marked **you** are yours to perform because I cannot.

### 4.0 Merge order is not a preference — CI enforces it

`.github/scripts/resolve-vidimus-ref.sh` resolves the vidimus version from the branch name: the same branch
name if it exists upstream, otherwise `main`. The vidimus work for this release is on `feat/run-manifest`
and the spec-conformance work on `feat/vidimus-dedup`, so the sidecar job installs vidimus **`main`**, where
`vidimus.service`, `vidimus.metrics` and `vidimus.audit.manifest` do not exist.

Verified, not assumed: installing vidimus at `origin/main` into a clean virtual environment and running the
sidecar suite fails at collection with `ModuleNotFoundError: No module named 'vidimus.audit.manifest'`.

So **the vidimus pull requests must merge before the spec-conformance branch.** Merging them the other way
round turns the sidecar job red. `vidimus-svc/preflight.py` now runs as that job's first step and says this
in those words, with the resolution order, rather than leaving an import error to be deciphered.

### 4.1 Publication paths that are already armed — read before tagging anything

There are **three** automatic publication triggers. B2 covers one of them.

| # | path | fires on | gated now? |
|---|---|---|---|
| 1 | Vidimus `release.yml` → **PyPI** (added by PR #4) | `push: tags: ["v*"]` | **Yes.** `environment: pypi`, which now requires `kabNath`, admin bypass off, tag restricted to `v0.1.0a4` |
| 1b | the same workflow's `github-release` job | `needs: pypi` | **Yes, transitively** — it cannot start until the `pypi` job is approved |
| 2 | the same workflow → **TestPyPI** | `workflow_dispatch`, `target: testpypi` | **Yes**, since 24 Dec — `environment: testpypi` configured |
| 3 | Spec Conformance `release-images.yml` → **GHCR** | `push: tags: ["v*"]` | **Yes**, since 24 Dec — `environment: ghcr` configured, and this branch adds the `environment:` line the job needs |

**What B2 clearing actually bought.** Verified rather than assumed: the `pypi` job declares
`environment: pypi`, so the required reviewer binds to it, and the `github-release` job depends on `pypi`,
so a GitHub release cannot be created without the same approval. The tag restriction to exactly `v0.1.0a4`
is a second, independent brake: any other `v*` tag fails at the deployment gate rather than publishing.

**The two gaps B2 left are now closed too** (24 Dec). `testpypi` and `ghcr` are configured the same way,
and this branch supplies the half that had to live in the repository: `release-images.yml`'s job had no
`environment:` line at all, so there was nothing for a configured environment to attach to. Both halves are
needed — a configured environment protects nothing if the job does not name it, and naming an environment
protects nothing if it has no rules.

Consequence, restated: **every automatic publication path now stops at your approval.** They are
*separate* approvals, though. A `v0.1.0a4` tag pushed to vidimus waits at `pypi`; the same tag pushed to
spec-conformance waits at `ghcr`, and approving one does not approve the other. Do not push a `v*` tag to
spec-conformance unless you mean to publish three container images, two of them tagged `:latest`. The
existing `prereg-v2` tag is not a `v*` tag and triggers nothing. Vidimus has no remote tags.

### 4.2 Step order

| # | step | gate |
|---|---|---|
| 1 | Import both bundles (§1) and re-run §2 on your machine. | you |
| 2 | Re-run the 5 CUDA tests and the research suite on the RTX 4090; record the result. Do **not** relaunch training. | you |
| 3 | ~~Read the `pypi` environment's protection rules (B2).~~ **Done 23 Dec**, see §3.1. | — |
| 3b | ~~Configure `ghcr` and `testpypi`.~~ **Done 24 Dec**, along with both Trusted Publishers. | — |
| 4 | **Done.** Merge Vidimus PR #3 (`fix/pypi-distribution-name` → `main`) with a merge commit. **Vidimus merges first — §4.0.** | **approval** |
| 5 | **Done** (PR #4, then #5, the guard). **Next: PR #6, `feat/run-manifest`.** Retarget Vidimus PR #4 to `main` in the UI, then merge it with a merge commit. Keep both source branches. | **approval** |
| 6 | Verify after each merge that `f031962` is still an ancestor of `main` and that `pip install 'vidimus @ git+…@f031962'` still resolves. **Note the distribution rename:** PR #3 renames `vidimus` to `vidimus-audit`, so after the merge a fresh install is `pip install vidimus-audit` while the import stays `import vidimus`. The sidecar's pinned requirement installs from a git URL and is unaffected. | you |
| 6b | ~~Apply the tag↔version guard as a post-merge patch.~~ **Superseded**: it is now the branch `chore/release-tag-version-guard`, one commit on top of PR #4's branch, merged as its own pull request in `docs/MERGE_AND_PUBLISH.md` step 2c. | — |
| 7 | **Read D1 in the register first: PR #5 moves the pin to a commit this branch cannot use, and conflicts with it in `ci.yml`.** Merge Spec Conformance PR #5, then `feat/vidimus-dedup` → `main`. **Only after vidimus PR #6**, or the sidecar job goes red (§4.0). Re-run §2.2, §2.3 and §2.4 on `main`; `vidimus-svc/preflight.py` must pass. | **approval** |
| 7b | Rehearse on **TestPyPI** (`docs/MERGE_AND_PUBLISH.md` §4), then install from the index and check the version and console script. This is the only way to test the OIDC exchange and the Trusted Publishing configuration. | **approval** |
| 8 | Run the v3 paid groups (`eval/BENCHMARK-V3.md` §5), probe first, in order, within the 8 USD cap. | **approval** + B4 |
| 9 | Report the v3 result against the pre-registered criteria, without changing any threshold or prompt. | — |
| 10 | Decide whether to publish at all. Only then consider a `v*` tag, knowing §4.1 — above all that the spec-conformance GHCR path is still open until step 3b is done. | **approval** |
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

### 4.4 The tag and the version could disagree — fixed, merged as vidimus PR #5

The rest of this section is the reasoning as written before the merge.

`release.yml` checks that `dist/` matches `pyproject.toml`, and the `pypi` environment is currently
restricted to the tag `v0.1.0a4`. Nothing checks that the **tag** and the **declared version** agree. For
this release they do — `origin/release/0.1.0a4` declares `version = "0.1.0a4"`, verified — so the gap is
latent, and the tag restriction masks it. Once that restriction is lifted for a later release,
`git tag v0.2.0` on a tree still declaring `0.1.0a4` would build, pass every check, and publish `0.1.0a4`
under a `v0.2.0` tag and GitHub release. A PyPI upload cannot be replaced afterwards.

`release-tag-version-guard.patch` adds the comparison, with a message naming both values and both ways to
resolve it. It runs only on a tag push, so `workflow_dispatch` rehearsals are unaffected. The logic was
checked both ways: `v0.1.0a4` passes against the merged tree, `v0.2.0` is rejected.

It is **deliberately not committed onto PR #4's branch.** That pull request is open and awaiting review, and
rewriting what is under review from underneath is the wrong move. It is instead the branch
`chore/release-tag-version-guard`, a single commit on top of `origin/release/0.1.0a4`, to be merged as its
own pull request after PR #4 — step 2c of `docs/MERGE_AND_PUBLISH.md`. Verified three ways against the
merged tree: `v0.1.0a4` accepted, `v0.2.0` rejected, and a tag without the `v` prefix rejected.

## 5. What is still not done

Carried forward, so it is not mistaken for complete:

- **A4** grounding/retrieval navigator — implemented and tested locally, see `docs/EVIDENCE_NAVIGATOR.md`. Not
  merged, not run in CI, and never tried on a real specification or with a real model.
- **Run manifests on Fly** — persistent by configuration, tested on the real image without Fly; never deployed
  (`docs/FLY_PILOT.md`). Not possible on AWS App Runner as configured.
- **A7** independent evaluation v3 — pre-registered (`eval/BENCHMARK-V3.md`), free part done, paid part blocked.
- **A2** red-team injection set against the live models — the set exists; the live run is group G2, blocked.
- **B2 scaling ladder** — unsatisfied. One model, one context length. No scaling claim may be made.
- **B5** — still blocked by its gate: the six attested B4 variants (36.5 % to 46.0 %) all sit below the 79.5 %
  baseline [0.7284, 0.8407], and all 15 pairs are **not separated**.
- **Honest majority baseline on the real B4 run** — the oracle/honest gap measured 0.0 on that sample, so the
  defect had no effect there, but the receipt stage has not been re-run to confirm it on a fresh pass. No
  training is needed for that.
- **DM-04** — the corpus baseline *detects* the deleted NOTE; it does not establish what the NOTE would have
  excused. Detection is not prevention and is not claimed as such.
- **A baseline is only as good as the corpus it was taken from.** One recorded from an already-altered
  corpus certifies the alteration. Nothing here can tell the difference.
- **`TimestampVerifier.verify` is still unimplemented, deliberately.** RFC 3161 needs a timestamp authority,
  a transparency log needs a log service, and an anchor needs a chain client; each is a networked or paid
  dependency, and no RFC 3161 test vectors were reachable in the authoring environment. Shipping a verifier
  that cannot be tested against real tokens would be worse than shipping none, so the refusal stands as a
  decision rather than an open defect. The design does not rest on it: `VerifiedTimeProof` is constructible
  only through `_accept`.
- **Frozenness is not tamper-proofing.** `object.__setattr__` bypasses a frozen dataclass and can force
  `verified = True` in-process. A test now asserts that bypass explicitly, so it cannot be mistaken for a
  guarantee; the guarantee is the constructor token, not immutability.
