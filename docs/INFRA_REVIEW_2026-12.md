# Infrastructure review, December 2026

Scope: GitHub Actions workflows, `infra/terraform`, Dockerfiles and compose files, Fly configuration (`ops/fly`).
Nothing was deployed, planned against a real account, pushed or published. No cloud account was contacted.

## 1. GitHub Actions

CI annotated every job with "Node.js 20 is deprecated ... forced to run on Node.js 24". Each action was moved to its
latest major. The evidence is the `runs.using` field of the action's `action.yml` at that major tag, read from the
public GitHub API on 2026-12-28.

| Action | Before | After | `runs.using` at the new tag |
|---|---|---|---|
| `actions/checkout` | v4 | v7 | `node24` |
| `actions/setup-node` | v4 | v7 | `node24` |
| `actions/setup-python` | v5 | v7 | `node24` |
| `aws-actions/configure-aws-credentials` | v4 | v6 | `node24` |
| `aws-actions/amazon-ecr-login` | v2 | v2 (unchanged) | `node24` (the v2 tag already points at a Node 24 release) |
| `docker/login-action` | v3 | v4 | `node24` |

The repository pins actions by major tag, not by SHA, so the new references are major tags too.

Inputs checked against each new `action.yml`: `node-version` and `cache` (setup-node), `python-version`
(setup-python), `role-to-assume` and `aws-region` (configure-aws-credentials), `registry`, `username` and `password`
(login-action). All still exist. Breaking changes in the release notes, and why they do not apply here:

- checkout v6 stores persisted credentials in a separate file; v7 refuses to check out fork pull requests under
  `pull_request_target` and `workflow_run`. These workflows use `push`, `pull_request`, `workflow_dispatch` and tags only.
- setup-node v5/v6 changed automatic caching. `cache: npm` is set explicitly, so behaviour is unchanged.
- setup-python v7 removed the `pip-install` input, which is not used here.
- configure-aws-credentials v5 changed how invalid boolean inputs are handled. No boolean input is passed.

Unchanged on purpose: jobs, steps, triggers, permissions, the `ghcr` environment gate, the vidimus ref annotation
steps (`announce-vidimus-ref.sh`), the pinned-image check (`check-pinned-image.sh`) and `vidimus-svc/requirements.txt`.
Validation: YAML parses, and `actionlint` 1.7.12 reports nothing.

## 2. Terraform (`infra/terraform`)

Tool: Terraform 1.17.3, downloaded with its SHA-256 checked and kept outside the repository.

- `terraform fmt -check` failed on whitespace in `main.tf`, `outputs.tf` and `variables.tf`. Fixed with
  `terraform fmt`. `git diff -w` on that commit is empty.
- `terraform init -backend=false`: succeeds. The `hashicorp/aws` constraint `~> 5.0` resolved to 5.100.0.
- `terraform validate`: "Success! The configuration is valid."

Findings that need a decision. They are not changed because each one alters real infrastructure, and none of them
can be checked without a plan against an account:

- **No `required_version`, no backend, no committed lock file.** The state is local, and it holds the database
  password and the API keys in plaintext. `.gitignore` excludes it, but a remote encrypted backend would be safer.
- **Provider pin `~> 5.0`.** AWS provider 6.x exists. Upgrading is a separate change that needs a plan.
- **OIDC trust of the deploy role.** It matches `repo:<owner>/<repo>:*`, so a workflow on any branch or pull request
  ref can assume it. It also has no `aud` condition. Recommended: `StringEquals` on `aud = sts.amazonaws.com`, and
  `sub` limited to `ref:refs/heads/main` or to a protected `environment:`.
- **RDS** has `publicly_accessible = true` and `skip_final_snapshot = true`. The file already says to tighten this.
- **App Runner** gets its secrets as plain `runtime_environment_variables`. `runtime_environment_secrets` with Secrets
  Manager or SSM would keep them out of the service description.

## 3. Docker and compose

- hadolint runs clean apart from these warnings. DL3008/DL3018 (unpinned apt/apk packages): accepted. DL3025 on the
  `HEALTHCHECK CMD` lines: a false positive, because the shell form is valid there. DL3002 on the `fly` stage of
  `vidimus-svc/Dockerfile`: intentional. `fly-entrypoint.sh` starts as root and then drops to uid 10001 with
  `setpriv --no-new-privs`, and the default target stays non-root.
- Non-root users: app `runner` (`node`), `migrate` (`node`), sidecar (`svc`, uid 10001), backup (uid 10001). OK.
- Health checks: the app and the sidecar have a Dockerfile `HEALTHCHECK`, and compose Postgres has `pg_isready`.
  Qdrant and Neo4j have none, and nothing depends on them being healthy.
- Secrets: none are baked into an image. `.dockerignore` and `vidimus-svc/Dockerfile.dockerignore` exclude `.env*`,
  `*.pem` and everything not copied. `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` is a build argument and is public by design.
- `docker compose config -q` passes for `docker-compose.yml` on its own, with the `dev` overlay and with the `prod`
  overlay. It ran with a dummy env file built from `.env.example` key names. Without `VIDIMUS_AUTH_TOKEN` it refuses
  to start, as documented.

Recommendations, not changed. Each one changes a runtime and needs its own build and test run:

- **Node 20 has been end-of-life since April 2026.** It is still used by `node:20-slim` in `Dockerfile` and by
  `node-version: 20` in CI. Move both together to an LTS line (22 or 24), then run the whole CI.
- **`alpine:3.20`** (`ops/backup/Dockerfile`) has been end-of-life since April 2026. Bump it and re-run
  `ops/backup/test-restore.sh`.
- **The Qdrant version differs in three places**: compose uses `latest` (v1.21.0 today), CI integration uses
  v1.18.0 and Fly uses v1.12.4. Pin one version. Qdrant upgrades should go one minor version at a time, so on Fly
  move up in steps. `neo4j:5` and `postgres:16` float within their major.
- No base image is pinned by digest.

## 4. Fly (`ops/fly`)

- `python ops/fly/test_config.py`: 5/5 ok. `bash -n` passes on `ops/fly/deploy.sh`, `ops/backup/*.sh`,
  `scripts/*.sh`, `.github/scripts/*.sh` and `vidimus-svc/fly-entrypoint.sh`.
- The mounts match `docs/FLY_PILOT.md`: pgdata 3 GB, neo4jdata 2 GB, qdrantdata 1 GB, sidecar manifests 1 GB with
  14-day snapshot retention.
- The secrets in the TOML comments match what `deploy.sh` sets. `CLOUDINARY_URL` is optional and not set by the script.
- Health checks: the app has `/api/healthz`, the sidecar has `/health` and Postgres has a TCP check. Qdrant and Neo4j
  have none. The docs already say they can stop mid-session.
- The private apps are deployed with `--no-public-ips` and given Flycast addresses only.

## 5. Not verified

- How the new action majors behave on GitHub runners, until CI runs on this branch.
- The real AWS behaviour of the Terraform configuration. No plan or apply was run.
- The real Fly behaviour: volumes, `[[files]]` secrets, auto-stop and Flycast wake-up.
- The compose stack was not started and no image was built, because no Docker file changed.
