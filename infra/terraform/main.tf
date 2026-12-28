# Real AWS infrastructure for the conformance agent.
# App container + vidimus sidecar on App Runner; Postgres on RDS in private subnets.
# Qdrant + Neo4j use managed cloud (Qdrant Cloud / Neo4j Aura) via env vars —
# provision those in their own consoles and pass the endpoints in.
#
# Read infra/terraform/README.md before the first `terraform init`: it covers the state backend, the network the
# configuration expects (private subnets with a NAT gateway) and how secrets are passed.
# Requires: AWS credentials with admin (or the equivalent scoped policy).

provider "aws" { region = var.region }

# ── Container registries ────────────────────────────────────────────
resource "aws_ecr_repository" "app" {
  name = "${var.name}-app"
  image_scanning_configuration { scan_on_push = true }
}
resource "aws_ecr_repository" "vidimus" {
  name = "${var.name}-vidimus"
  image_scanning_configuration { scan_on_push = true }
}

# ── Network: the database is reachable only from the app's VPC connector ──
resource "aws_security_group" "apprunner_connector" {
  name        = "${var.name}-apprunner-connector"
  description = "App Runner VPC connector of the app (egress only)"
  vpc_id      = var.vpc_id
}

# The app calls Postgres inside the VPC and HTTPS services outside it (Clerk, the model provider, Qdrant Cloud,
# Neo4j Aura, the sidecar). Outbound internet traffic goes through the NAT gateway of the private subnets.
resource "aws_vpc_security_group_egress_rule" "connector_to_pg" {
  security_group_id            = aws_security_group.apprunner_connector.id
  description                  = "Postgres"
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
  referenced_security_group_id = aws_security_group.pg.id
}
resource "aws_vpc_security_group_egress_rule" "connector_out" {
  for_each          = toset([for p in var.app_egress_tcp_ports : tostring(p)])
  security_group_id = aws_security_group.apprunner_connector.id
  description       = "Outbound TCP ${each.value} (external services)"
  ip_protocol       = "tcp"
  from_port         = tonumber(each.value)
  to_port           = tonumber(each.value)
  cidr_ipv4         = "0.0.0.0/0"
}

resource "aws_security_group" "pg" {
  name        = "${var.name}-pg"
  description = "Postgres: ingress from the app VPC connector only"
  vpc_id      = var.vpc_id
}
resource "aws_vpc_security_group_ingress_rule" "pg_from_connector" {
  security_group_id            = aws_security_group.pg.id
  description                  = "Postgres from the App Runner VPC connector"
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
  referenced_security_group_id = aws_security_group.apprunner_connector.id
}

resource "aws_db_subnet_group" "pg" {
  name       = "${var.name}-pg"
  subnet_ids = var.private_subnet_ids
}

resource "aws_apprunner_vpc_connector" "app" {
  vpc_connector_name = "${var.name}-app"
  subnets            = var.private_subnet_ids
  security_groups    = [aws_security_group.apprunner_connector.id]
}

# ── Postgres (RDS) ──────────────────────────────────────────────────
resource "aws_db_instance" "pg" {
  identifier        = "${var.name}-pg"
  engine            = "postgres"
  engine_version    = "16"
  instance_class    = var.db_instance_class
  allocated_storage = 20
  db_name           = "conformance"
  username          = "postgres"

  # Write-only: the password is sent to AWS but never stored in the plan or the state.
  # Bump db_password_version to apply a new password.
  password_wo         = var.db_password
  password_wo_version = var.db_password_version

  db_subnet_group_name   = aws_db_subnet_group.pg.name
  vpc_security_group_ids = [aws_security_group.pg.id]
  publicly_accessible    = false

  storage_encrypted                   = true
  kms_key_id                          = var.db_kms_key_arn # null: the AWS-managed RDS key
  backup_retention_period             = var.db_backup_retention_days
  copy_tags_to_snapshot               = true
  deletion_protection                 = var.db_deletion_protection
  skip_final_snapshot                 = false
  final_snapshot_identifier           = "${var.name}-pg-final"
  auto_minor_version_upgrade          = true
  enabled_cloudwatch_logs_exports     = ["postgresql", "upgrade"]
  iam_database_authentication_enabled = false
}

locals {
  # Ephemeral (it is built from an ephemeral variable): usable only in write-only arguments. RDS for PostgreSQL 16
  # enforces TLS by default (rds.force_ssl = 1). The client insists on TLS too (sslmode=require) and verifies the
  # server certificate (sslaccept=strict). Prisma checks it against the CA file named by sslcert= (db_tls_ca_path):
  # the RDS CA bundle must be present in the app image at that path, otherwise strict verification fails to connect.
  # Kept apart from the ephemeral URL so that tests can check it.
  database_tls_params = join("&", concat(
    ["sslmode=require", "sslaccept=strict"],
    var.db_tls_ca_path == null ? [] : ["sslcert=${urlencode(var.db_tls_ca_path)}"],
  ))
  database_url = "postgresql://postgres:${urlencode(var.db_password)}@${aws_db_instance.pg.address}:5432/conformance?${local.database_tls_params}"

  # Plain HTTP to a public host is refused by the app in production (lib/transport-policy.ts); service_url is a bare
  # host name, so the scheme is added here.
  vidimus_url = "https://${aws_apprunner_service.vidimus.service_url}"

  # Secrets of each App Runner service, by environment variable name. Values are written to Secrets Manager with
  # write-only arguments and injected by App Runner at start; they appear in neither the state nor the service
  # description. Optional secrets are created only when enabled (an ephemeral value cannot decide a count).
  app_secret_names = concat(
    ["DATABASE_URL", "CLERK_SECRET_KEY", "OPENROUTER_API_KEY", "NEO4J_PASSWORD", "VIDIMUS_AUTH_TOKEN"],
    var.qdrant_api_key_enabled ? ["QDRANT_API_KEY"] : [],
    var.cloudinary_enabled ? ["CLOUDINARY_URL"] : [],
  )
  vidimus_secret_names = ["VIDIMUS_AUTH_TOKEN", "VIDIMUS_SIGNING_KEY_PEM"]
  secret_names         = toset(concat(local.app_secret_names, local.vidimus_secret_names))
}

# ── Secrets Manager ─────────────────────────────────────────────────
resource "aws_secretsmanager_secret" "runtime" {
  for_each    = local.secret_names
  name        = "${var.name}/${each.key}"
  description = "Runtime secret ${each.key} of ${var.name} (written by Terraform, write-only)"
  kms_key_id  = var.secrets_kms_key_arn # null: the AWS-managed Secrets Manager key
}

resource "aws_secretsmanager_secret_version" "runtime" {
  for_each  = local.secret_names
  secret_id = aws_secretsmanager_secret.runtime[each.key].id
  # A map of ephemeral values cannot be iterated by for_each, so the value is looked up by key here.
  secret_string_wo = {
    DATABASE_URL            = local.database_url
    CLERK_SECRET_KEY        = var.clerk_secret_key
    OPENROUTER_API_KEY      = var.openrouter_api_key
    NEO4J_PASSWORD          = var.neo4j_password
    VIDIMUS_AUTH_TOKEN      = var.vidimus_auth_token
    VIDIMUS_SIGNING_KEY_PEM = var.vidimus_signing_key_pem
    QDRANT_API_KEY          = var.qdrant_api_key
    CLOUDINARY_URL          = var.cloudinary_url
  }[each.key]
  # Bump to push new secret values (Terraform cannot see a change in a write-only value).
  secret_string_wo_version = var.secrets_version
}

# ── App Runner: IAM to pull from ECR ────────────────────────────────
resource "aws_iam_role" "apprunner_ecr" {
  name = "${var.name}-apprunner-ecr"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17",
    Statement = [{ Effect = "Allow", Principal = { Service = "build.apprunner.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}
resource "aws_iam_role_policy_attachment" "apprunner_ecr" {
  role       = aws_iam_role.apprunner_ecr.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSAppRunnerServicePolicyForECRAccess"
}

# ── App Runner: instance roles, each allowed to read its own secrets only ──
locals {
  apprunner_instance_trust = jsonencode({
    Version   = "2012-10-17",
    Statement = [{ Effect = "Allow", Principal = { Service = "tasks.apprunner.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
  app_secrets_policy = jsonencode({
    Version = "2012-10-17",
    Statement = concat(
      [{ Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = [for n in local.app_secret_names : aws_secretsmanager_secret.runtime[n].arn] }],
      var.secrets_kms_key_arn == null ? [] : [{ Effect = "Allow", Action = ["kms:Decrypt"], Resource = [var.secrets_kms_key_arn] }],
    )
  })
  vidimus_secrets_policy = jsonencode({
    Version = "2012-10-17",
    Statement = concat(
      [{ Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = [for n in local.vidimus_secret_names : aws_secretsmanager_secret.runtime[n].arn] }],
      var.secrets_kms_key_arn == null ? [] : [{ Effect = "Allow", Action = ["kms:Decrypt"], Resource = [var.secrets_kms_key_arn] }],
    )
  })
}
resource "aws_iam_role" "app_instance" {
  name               = "${var.name}-app-instance"
  assume_role_policy = local.apprunner_instance_trust
}
resource "aws_iam_role_policy" "app_instance" {
  role   = aws_iam_role.app_instance.id
  policy = local.app_secrets_policy
}
resource "aws_iam_role" "vidimus_instance" {
  name               = "${var.name}-vidimus-instance"
  assume_role_policy = local.apprunner_instance_trust
}
resource "aws_iam_role_policy" "vidimus_instance" {
  role   = aws_iam_role.vidimus_instance.id
  policy = local.vidimus_secrets_policy
}

# ── App Runner service: the Next.js app ─────────────────────────────
resource "aws_apprunner_service" "app" {
  service_name = "${var.name}-app"
  source_configuration {
    authentication_configuration { access_role_arn = aws_iam_role.apprunner_ecr.arn }
    auto_deployments_enabled = true
    image_repository {
      image_identifier      = "${aws_ecr_repository.app.repository_url}:latest"
      image_repository_type = "ECR"
      image_configuration {
        port = "3000"
        # Not secret.
        runtime_environment_variables = {
          NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = var.clerk_publishable_key
          OPENROUTER_MODEL                  = var.openrouter_model
          QDRANT_URL                        = var.qdrant_url
          NEO4J_URI                         = var.neo4j_uri
          NEO4J_USER                        = var.neo4j_user
          VIDIMUS_URL                       = local.vidimus_url
        }
        runtime_environment_secrets = { for n in local.app_secret_names : n => aws_secretsmanager_secret.runtime[n].arn }
      }
    }
  }
  instance_configuration {
    cpu               = "1024"
    memory            = "2048"
    instance_role_arn = aws_iam_role.app_instance.arn
  }
  network_configuration {
    egress_configuration {
      egress_type       = "VPC"
      vpc_connector_arn = aws_apprunner_vpc_connector.app.arn
    }
  }
  # The secret values must exist before App Runner starts the service.
  depends_on = [aws_secretsmanager_secret_version.runtime, aws_iam_role_policy.app_instance]
}

# App Runner has no persistent volume: run manifests are LOST when the instance is replaced (docs/SELF_HOSTING.md). Not fit for a pilot as is.
# ── App Runner service: the vidimus eval sidecar ────────────────────
resource "aws_apprunner_service" "vidimus" {
  service_name = "${var.name}-vidimus"
  source_configuration {
    authentication_configuration { access_role_arn = aws_iam_role.apprunner_ecr.arn }
    auto_deployments_enabled = true
    image_repository {
      image_identifier      = "${aws_ecr_repository.vidimus.repository_url}:latest"
      image_repository_type = "ECR"
      image_configuration {
        port = "4319"
        # The service refuses to start without a caller token or a signing key.
        runtime_environment_secrets = { for n in local.vidimus_secret_names : n => aws_secretsmanager_secret.runtime[n].arn }
      }
    }
  }
  instance_configuration {
    cpu               = "512"
    memory            = "1024"
    instance_role_arn = aws_iam_role.vidimus_instance.arn
  }
  depends_on = [aws_secretsmanager_secret_version.runtime, aws_iam_role_policy.vidimus_instance]
}

# ── GitHub OIDC role so CI can push images + trigger deploys (no long-lived keys) ──
resource "aws_iam_openid_connect_provider" "github" {
  url             = "https://token.actions.githubusercontent.com"
  client_id_list  = ["sts.amazonaws.com"]
  thumbprint_list = ["6938fd4d98bab03faadb97b34396831e3780aea1"]
}

locals {
  # Exact `sub` claims allowed to assume the deploy role. A job without `environment:` has
  # `repo:<owner>/<repo>:ref:<ref>`; a job with `environment: X` has `repo:<owner>/<repo>:environment:X` instead.
  github_deploy_subjects = concat(
    [for r in var.github_deploy_refs : "repo:${var.github_repo}:ref:${r}"],
    [for e in var.github_deploy_environments : "repo:${var.github_repo}:environment:${e}"],
  )
  github_deploy_trust = jsonencode({
    Version = "2012-10-17",
    Statement = [{
      Effect    = "Allow",
      Principal = { Federated = aws_iam_openid_connect_provider.github.arn },
      Action    = "sts:AssumeRoleWithWebIdentity",
      Condition = {
        StringEquals = {
          "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
          "token.actions.githubusercontent.com:sub" = local.github_deploy_subjects
        }
      }
    }]
  })
}
resource "aws_iam_role" "github_deploy" {
  name               = "${var.name}-github-deploy"
  assume_role_policy = local.github_deploy_trust
}
resource "aws_iam_role_policy" "github_deploy" {
  role = aws_iam_role.github_deploy.id
  policy = jsonencode({
    Version = "2012-10-17",
    Statement = [
      { Effect = "Allow", Action = ["ecr:GetAuthorizationToken"], Resource = "*" },
      { Effect = "Allow", Action = ["ecr:BatchCheckLayerAvailability", "ecr:CompleteLayerUpload", "ecr:InitiateLayerUpload", "ecr:PutImage", "ecr:UploadLayerPart"], Resource = [aws_ecr_repository.app.arn, aws_ecr_repository.vidimus.arn] },
      { Effect = "Allow", Action = ["apprunner:StartDeployment"], Resource = [aws_apprunner_service.app.arn, aws_apprunner_service.vidimus.arn] }
    ]
  })
}
