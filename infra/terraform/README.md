# AWS infrastructure (Terraform)

Nothing here has been applied. The configuration is checked offline only (`terraform validate` and
`terraform test` with a mocked AWS provider, in CI). Review a real `terraform plan` before any apply.

Note: AWS App Runner is closed to new customers, and it has no persistent volume for the sidecar's run manifests
(`docs/HOSTING_OPTIONS.md`, `docs/SELF_HOSTING.md`).

## Checks (offline, no credentials)

    terraform fmt -check -recursive
    terraform init -backend=false
    terraform validate
    terraform test          # tests/security.tftest.hcl, mock_provider "aws"

## What the configuration enforces

- **Deploy role (GitHub OIDC).** The trust policy requires `aud = sts.amazonaws.com` and an exact `sub`: by default
  `repo:<owner>/<repo>:ref:refs/heads/main`. Other branches, tags, pull requests and forks cannot assume it. To allow
  a protected GitHub environment instead, set `github_deploy_environments = ["production"]` and add
  `environment: production` to the job in `.github/workflows/deploy.yml` (a job with an environment presents
  `environment:<name>` as its `sub`, not its ref). Wildcards are rejected by variable validation.
- **Database.** Private subnets, not publicly accessible, its own security group with ingress on 5432 from the app's
  VPC connector only. Storage encrypted, automated backups (7 days by default, cannot be set to 0), deletion
  protection on, final snapshot `<name>-pg-final` on deletion.
- **TLS to the database.** `DATABASE_URL` carries `sslmode=require&sslaccept=strict`: TLS is required and the
  server certificate is verified. Prisma verifies it against the file named by `sslcert=`, set from
  `db_tls_ca_path`. Owner action before any deploy: add the RDS CA bundle (`global-bundle.pem`, published by AWS)
  to the app image and set `db_tls_ca_path` to its absolute path in the image (Prisma resolves a relative path
  against the `prisma/` folder). Without the bundle, strict verification fails and the app cannot connect; this has
  not been tried against a real RDS instance.
- **Sidecar URL.** `VIDIMUS_URL` is `https://<service_url>`: App Runner's `service_url` is a bare host name, and the
  app refuses plain HTTP to public hosts in production.
- **Secrets.** Ephemeral variables, written with write-only arguments (`password_wo`, `secret_string_wo`), so they
  are in neither the plan nor the state. App Runner reads them from Secrets Manager (`runtime_environment_secrets`),
  so they are not in the service description either. Each service has its own instance role that can read only its
  own secrets; the app cannot read the sidecar's signing key.
- **Network.** The app's outbound traffic goes through a VPC connector: Postgres inside the VPC, and TCP 443, 7687
  and 6333 to the internet through the NAT gateway (`app_egress_tcp_ports`). The subnets must have one.

## State

The state no longer contains the secrets (see above), but it still describes the whole account and should not live
on one laptop. A remote S3 backend is prepared in `versions.tf`, commented out. Owner steps, once:

1. Create a dedicated S3 bucket for state: versioning on, Block Public Access on, default encryption (SSE-KMS with a
   customer-managed key if you want to control access through the key policy), and a bucket policy that denies
   non-TLS requests. Restrict access to the people and roles that run Terraform.
2. Uncomment the `backend "s3"` block in `versions.tf` and fill in `bucket`, `region` and, if used, `kms_key_id`.
   `use_lockfile = true` locks the state with an S3 object (Terraform >= 1.10), so no DynamoDB table is needed.
3. If a local `terraform.tfstate` exists: `terraform init -migrate-state`, answer yes, then check
   `terraform state list` matches. An existing state written by the old configuration contains the old secrets in
   plaintext: after migrating, rotate every secret (database password, Clerk, OpenRouter, Neo4j, Qdrant, Cloudinary,
   sidecar token and signing key) and delete the local `terraform.tfstate*` files and any copies.
4. CI never initialises the backend (`-backend=false`), so it needs no access to the bucket.

## Upgrading an existing deployment

If this configuration was applied before (the old version), the plan will be large: the database moves to private
subnets and a new security group, the services get instance roles, a VPC connector and Secrets Manager references.
Moving an RDS instance to another subnet group may need a maintenance window or a snapshot restore. Read the plan
line by line; do not apply it unreviewed.
