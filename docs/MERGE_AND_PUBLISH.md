# Merge and publish — the exact sequence

Every command here is **for you to run**. Already done on 24 Dec 2026: §1 (branches pushed) and §2a–2c (vidimus PR #3, #4,
#5 and the governance PR #7 merged). **Start at §2d, not before 25 Dec 2026, 13:43 UTC** (24 h after the last push of PR #6 was verified). Nothing has been tagged, released or uploaded. Exact commits and open decisions:
`docs/EXECUTION_REGISTER.md`. Read §0 before the first command.

Environments, as you configured them: `pypi`, `testpypi` and `ghcr` all require `kabNath`, with
administrator bypass disabled. PyPI and TestPyPI Trusted Publishers are configured. That means **every**
publication path now stops at your approval, which is what makes the rest of this file safe to run.

---

## 0. The order is not negotiable

`.github/scripts/resolve-vidimus-ref.sh` resolves the sidecar's vidimus version from the branch name and
falls back to `main`. Merging spec-conformance before vidimus installs a vidimus without
`vidimus.service`, `vidimus.metrics` or `vidimus.audit.manifest`, and the sidecar job fails at collection.
Verified by installing `origin/main` into a clean virtualenv and watching it happen.

So: **vidimus first, spec-conformance second.** `vidimus-svc/preflight.py` runs as the sidecar job's first
step and will say so in those words if the order slips.

(Done.) PR #4 also needed a **manual retarget**: it points at `fix/pypi-distribution-name` (PR #3), not `main`, and
`delete_branch_on_merge` is `false` on both repos, so merging PR #3 does not retarget it.

---

## 1. Push the branches (nothing is merged by this) — done

```bash
cd vidimus
git push origin feat/run-manifest
git push origin chore/release-tag-version-guard

cd ../spec-conformance-agentic
git push origin feat/vidimus-dedup
```

Pushing a branch triggers CI but publishes nothing: both release workflows fire on **tags**, not branches.
Expect the sidecar job to **fail** on `feat/vidimus-dedup` until vidimus is merged — that is §0 working as
designed, and `preflight.py` will name it.

## 2. Vidimus, in order

```bash
cd vidimus

# 2a. DONE. PR #3 — the distribution rename
gh pr merge 3 --merge                      # a merge commit, source branch kept

# 2b. DONE. PR #4 — retarget, then merge. The retarget is the step that cannot be skipped.
gh pr edit 4 --base main
gh pr merge 4 --merge

# 2c. DONE (PR #5). the tag/version guard, on top of the release work
gh pr create --base main --head chore/release-tag-version-guard \
  --title "ci(release): the tag must match the declared version" \
  --body "Adds the missing tag-versus-version comparison to release.yml. See docs/PROJECT1-RELEASE-PLAN.md section 4.4."
gh pr merge --merge

# 2d. NEXT: the library and research work, already open as PR #6 (CI and DCO green at 7463529). Re-read the diff first: register, D7.
gh pr merge 6 --merge
```

**After each merge, check the pin is still reachable** — the sidecar's production pin must stay resolvable:

```bash
git fetch origin && git merge-base --is-ancestor 51e80ec origin/main \
  && echo "51e80ec still an ancestor of main: ok" || echo "STOP: the pin is no longer reachable"
```

**Note the rename.** After PR #3 the distribution installs as `pip install vidimus-audit`; the import stays
`import vidimus`. The sidecar pins a git URL, so it is unaffected.

## 3. Spec conformance, only after step 2

**The pin (register, D1).** Vidimus PR #6 is merged as `51e80ec`. PR #5 (`fix/pypi-distribution-name`) now pins that
commit (`3b12f60`) instead of `0669555`, which had no `vidimus.audit.manifest`, and makes CI test the pin.
`feat/vidimus-dedup` contains PR #5 through a merge commit; its conflicts in `.github/workflows/ci.yml` and the resolver
test were resolved by keeping this branch's nameless `pip install "git+https://…"` line, its preflight and Fly steps, and
PR #5's resolver. Remove the repository variable `VIDIMUS_REF` (register, D1) before relying on CI: while it is set, it
replaces the pin in every job.

```bash
cd spec-conformance-agentic
gh pr merge 5 --merge                      # the existing PR
gh pr create --base main --head feat/vidimus-dedup \
  --title "Vidimus integration: manifest, telemetry, guards, corpus integrity" \
  --body "See docs/EXECUTION_REGISTER.md."
gh pr merge --merge
```

Then confirm on `main`:

```bash
git checkout main && git pull
npm ci && npx prisma generate
npx tsc --noEmit && npm run lint && npm run test:unit && npm test && npm run build
python vidimus-svc/preflight.py && python -m pytest -q vidimus-svc
```

`prisma generate` is required before `npm test` and `npm run build`: `lib/clients/prisma.ts` instantiates
`PrismaClient` at import. This is true on `main` as well, and was verified there.

---

## 4. Rehearse on TestPyPI first

This is a **publication** and needs your approval at the `testpypi` environment. It uploads nothing until you
approve it there.

```bash
cd vidimus
gh workflow run release.yml -f target=testpypi
gh run watch
```

Then verify the artefact from the index itself, in a throwaway environment:

```bash
python3 -m venv /tmp/tpypi && /tmp/tpypi/bin/pip install \
  --index-url https://test.pypi.org/simple/ \
  --extra-index-url https://pypi.org/simple/ \
  vidimus-audit==0.1.0a4
/tmp/tpypi/bin/python -c "import vidimus; print(vidimus.__version__)"
/tmp/tpypi/bin/vidimus version
```

The `--extra-index-url` is needed because TestPyPI does not carry the real dependencies.

**Judge the rehearsal on this:** the version prints `0.1.0a4`, the console script runs, and the
Trusted Publishing exchange succeeded without any token. If the OIDC step fails, the four values on
pypi.org/test.pypi.org (owner `kabNath`, repo `vidimus`, workflow `release.yml`, environment `pypi`
or `testpypi`) do not match the workflow — that is the one thing no local rehearsal can check.

## 5. The real publication

Only after step 4 has been judged good.

```bash
cd vidimus
git checkout main && git pull
grep -m1 '^version' pyproject.toml          # must print 0.1.0a4
git tag v0.1.0a4
git push origin v0.1.0a4
```

The tag starts `release.yml`. The `build` job runs first and now includes the tag↔version guard; the `pypi`
job then **waits for you**. `github-release` carries `needs: pypi`, so no GitHub release appears until you
approve.

### Before you approve, know what else that tag does

The same tag pushed to **spec-conformance** starts `release-images.yml`, which publishes three images to
GHCR with two of them tagged `:latest`. That job is now behind `environment: ghcr`, so it also waits for you
— but it is a second, separate approval, and approving the PyPI one does not approve it. **Do not push a
`v*` tag to spec-conformance at all unless you mean to publish the images.**

### A PyPI upload cannot be taken back

A released version can be yanked but never replaced or re-uploaded. Check, before approving:

- `0.1.0a4` is the version you mean to publish;
- the artefact names in the run's `dist` artifact are `vidimus_audit-0.1.0a4-*`;
- the TestPyPI rehearsal in step 4 installed and imported cleanly.

## 6. After publishing

```bash
python3 -m venv /tmp/pypi-check && /tmp/pypi-check/bin/pip install vidimus-audit==0.1.0a4
/tmp/pypi-check/bin/python -c "import vidimus; print(vidimus.__version__)"
```

Then, and only then, consider moving the sidecar's pin from the git commit `51e80ec` to the released version — §4.2 step 11
of the release plan. Keep the git pin until the release is demonstrably installable.
