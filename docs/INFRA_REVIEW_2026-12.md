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

## 6. Follow-up: fixes (decision D14, branch `fix/terraform-security`)

Nothing was deployed. No `terraform plan` or `apply` was run against an account, and no credentials were used.

### Terraform

| Finding | Fix | Checked by |
|---|---|---|
| Deploy role assumable from any ref, no `aud` | `StringEquals` on `aud = sts.amazonaws.com` and an exact `sub`; default `ref:refs/heads/main` only (`github_deploy_refs`, `github_deploy_environments`); wildcards, pull request refs and a wildcard repository are rejected by validation | `terraform test` (5 runs) |
| RDS public, no final snapshot | Private subnet group, own security group (5432 from the App Runner VPC connector only), not public, encrypted, 7-day backups (cannot be 0), deletion protection, final snapshot `<name>-pg-final`, logs to CloudWatch | `terraform test` (3 runs) |
| No TLS settings on `DATABASE_URL` | `sslmode=require&sslaccept=strict`, and `sslcert=` from `db_tls_ca_path` | `terraform test` (2 runs) |
| `VIDIMUS_URL` without a scheme (requests went to `<host>/attest`) | `https://<service_url>` | `terraform test` |
| Secrets as plain App Runner env vars | Secrets Manager references (`runtime_environment_secrets`), one instance role per service that can read only its own secrets | `terraform test` (3 runs) |
| Secrets in local state | Ephemeral variables and write-only arguments (`password_wo`, `secret_string_wo`): not in plan or state. Encrypted S3 backend with S3-native locking prepared, commented out | `terraform test`; backend not exercised |
| No `required_version`, loose provider | `required_version >= 1.11, < 2`; AWS `>= 5.100, < 6`; lock file committed with hashes for five platforms | `init -lockfile=readonly` |
| ECR images not scanned | `scan_on_push` | checkov |

CI gains a `terraform` job: `fmt -check`, `init -backend=false -lockfile=readonly`, `validate`, `test`, all offline
with a mocked provider. A mutation check (each property broken in turn in a copy of the configuration) made the
tests fail every time.

checkov 3.4.18 (run locally, not in CI): 27 passed / 17 failed before, 73 passed / 10 failed after. The ten left,
and why they are not changed here:

- ECR tag immutability (CKV_AWS_51): the deploy workflow pushes `:latest`. Needs versioned tags in `deploy.yml` first.
- ECR KMS encryption (CKV_AWS_136): images are already encrypted with AES-256; a KMS key adds cost and key policy work.
- RDS Multi-AZ, enhanced monitoring, Performance Insights (CKV_AWS_157/118/353): cost decisions for the owner.
- RDS IAM authentication (CKV_AWS_161), query logging (CKV2_AWS_30): need app and parameter group changes.
- Secret rotation (CKV2_AWS_57): needs rotation Lambdas and an app that rereads secrets.

### Docker and compose

- Node 20 to **Node 22 LTS** (`Dockerfile`, CI). typecheck, unit tests, vitest (124), lint, both image targets,
  integration tests, and the live network-isolation test pass locally.
- Backup image **alpine 3.20 to 3.24**. 3.25 no longer ships `postgresql16-client`. `ops/backup/test-restore.sh` passes.
- **Qdrant pinned to v1.18.0** in compose, the integration tests and Fly. v1.18.0 matches the locked
  `@qdrant/js-client-rest` 1.18.0. With server v1.21.0 the client warned that the versions are incompatible, and
  client 1.21 drops the `search` method used in `lib/clients/qdrant.ts`. Integration tests pass on v1.18.0.

### Remaining owner actions

1. **State.** Create the state bucket, enable the backend in `infra/terraform/versions.tf`, then run
   `terraform init -migrate-state` (steps in `infra/terraform/README.md`). Any state written by the old configuration
   holds plaintext secrets. Rotate them all and delete the local state files.
2. **Network.** The configuration now needs `vpc_id` and at least two private subnets with a NAT gateway.
3. **RDS CA bundle.** Add it to the app image and set `db_tls_ca_path`. Otherwise `sslaccept=strict` cannot connect.
4. **Real plan review.** Against an existing deployment the plan is large: the database moves subnet group and
   security group, and the services get roles, a VPC connector and secret references. Read it line by line.
5. **Deploy workflow.** It must run from `main`, or `deploy.yml` must use a protected environment listed in
   `github_deploy_environments`.
6. **Fly Qdrant.** v1.12.4 became v1.18.0. If a volume already holds data, upgrade one minor at a time or re-ingest.
   A compose volume written by `latest` (v1.21) may have to be recreated, then re-ingested with `npm run ingest`.
7. **Not verified anywhere:** real AWS behaviour (App Runner VPC egress, secret injection, RDS TLS with Prisma),
   CI on GitHub runners for the new job, and the Node 22 image in production.
