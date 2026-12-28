# Security properties of the configuration, checked offline: the AWS provider is mocked, so no credentials are
# needed and nothing is created. Run: terraform init -backend=false && terraform test
# A mocked apply proves what Terraform would send, not how AWS would behave; the real plan still needs a review.

# The provider validates a few computed values (ARNs, the ECR image identifier), so these get realistic shapes. Secret
# ARNs stay random so that each secret is distinct in the policy assertions.
mock_provider "aws" {
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::111111111111:role/mock" }
  }
  mock_resource "aws_ecr_repository" {
    defaults = { repository_url = "111111111111.dkr.ecr.ap-northeast-1.amazonaws.com/mock", arn = "arn:aws:ecr:ap-northeast-1:111111111111:repository/mock" }
  }
  mock_resource "aws_apprunner_vpc_connector" {
    defaults = { arn = "arn:aws:apprunner:ap-northeast-1:111111111111:vpcconnector/mock/1/0" }
  }
  mock_resource "aws_iam_openid_connect_provider" {
    defaults = { arn = "arn:aws:iam::111111111111:oidc-provider/token.actions.githubusercontent.com" }
  }
}

variables {
  vpc_id                  = "vpc-00000000"
  private_subnet_ids      = ["subnet-aaaaaaaa", "subnet-bbbbbbbb"]
  github_repo             = "example-owner/example-repo"
  clerk_publishable_key   = "pk_test_placeholder"
  qdrant_url              = "https://qdrant.example.invalid:6333"
  neo4j_uri               = "neo4j+s://neo4j.example.invalid"
  db_password             = "placeholder-db-password"
  clerk_secret_key        = "placeholder-clerk-secret"
  openrouter_api_key      = "placeholder-openrouter-key"
  neo4j_password          = "placeholder-neo4j-password"
  vidimus_auth_token      = "placeholder-auth-token"
  vidimus_signing_key_pem = "placeholder-not-a-key"
}

run "oidc_trust_requires_audience_and_default_branch" {
  command = apply

  assert {
    condition     = jsondecode(aws_iam_role.github_deploy.assume_role_policy).Statement[0].Condition.StringEquals["token.actions.githubusercontent.com:aud"] == "sts.amazonaws.com"
    error_message = "The deploy role must require aud = sts.amazonaws.com."
  }
  assert {
    condition     = jsondecode(aws_iam_role.github_deploy.assume_role_policy).Statement[0].Condition.StringEquals["token.actions.githubusercontent.com:sub"] == ["repo:example-owner/example-repo:ref:refs/heads/main"]
    error_message = "By default only the main branch may assume the deploy role."
  }
  assert {
    condition     = !can(jsondecode(aws_iam_role.github_deploy.assume_role_policy).Statement[0].Condition.StringLike)
    error_message = "The trust policy must not use wildcard (StringLike) matching."
  }
  assert {
    condition     = length(regexall("\\*", aws_iam_role.github_deploy.assume_role_policy)) == 0
    error_message = "The trust policy must not contain a wildcard."
  }
}

run "oidc_trust_accepts_a_named_environment" {
  command = apply
  variables {
    github_deploy_refs         = []
    github_deploy_environments = ["production"]
  }
  assert {
    condition     = jsondecode(aws_iam_role.github_deploy.assume_role_policy).Statement[0].Condition.StringEquals["token.actions.githubusercontent.com:sub"] == ["repo:example-owner/example-repo:environment:production"]
    error_message = "A named environment must map to its exact sub claim."
  }
}

run "oidc_rejects_wildcard_refs" {
  command = plan
  variables {
    github_deploy_refs = ["refs/heads/*"]
  }
  expect_failures = [var.github_deploy_refs]
}

run "oidc_rejects_pull_request_refs" {
  command = plan
  variables {
    github_deploy_refs = ["refs/pull/1/merge"]
  }
  expect_failures = [var.github_deploy_refs]
}

run "oidc_rejects_wildcard_repo" {
  command = plan
  variables {
    github_repo = "example-owner/*"
  }
  expect_failures = [var.github_repo]
}

run "database_is_private_encrypted_and_recoverable" {
  command = apply

  assert {
    condition     = aws_db_instance.pg.publicly_accessible == false
    error_message = "RDS must not be publicly accessible."
  }
  assert {
    condition     = aws_db_instance.pg.storage_encrypted == true
    error_message = "RDS storage must be encrypted."
  }
  assert {
    condition     = aws_db_instance.pg.skip_final_snapshot == false && aws_db_instance.pg.final_snapshot_identifier == "spec-conformance-pg-final"
    error_message = "A final snapshot with a fixed identifier must be taken on deletion."
  }
  assert {
    condition     = aws_db_instance.pg.deletion_protection == true
    error_message = "Deletion protection must be on by default."
  }
  assert {
    condition     = aws_db_instance.pg.backup_retention_period >= 1
    error_message = "Automated backups must be on."
  }
  assert {
    condition     = contains(aws_db_instance.pg.enabled_cloudwatch_logs_exports, "postgresql")
    error_message = "Postgres logs must be exported to CloudWatch."
  }
  assert {
    condition     = aws_db_instance.pg.vpc_security_group_ids == toset([aws_security_group.pg.id])
    error_message = "RDS must use its own security group, not the VPC default."
  }
  assert {
    condition     = aws_db_instance.pg.password == null && aws_db_instance.pg.password_wo == null
    error_message = "The database password must not be stored in the state (write-only argument)."
  }
}

run "database_and_sidecar_urls_use_verified_tls" {
  command = apply
  variables {
    db_tls_ca_path = "/app/certs/rds-global-bundle.pem"
  }
  assert {
    condition     = local.database_tls_params == "sslmode=require&sslaccept=strict&sslcert=%2Fapp%2Fcerts%2Frds-global-bundle.pem"
    error_message = "DATABASE_URL must require TLS, verify the certificate strictly and name the RDS CA bundle."
  }
  assert {
    condition     = startswith(aws_apprunner_service.app.source_configuration[0].image_repository[0].image_configuration[0].runtime_environment_variables["VIDIMUS_URL"], "https://")
    error_message = "VIDIMUS_URL must be an https:// URL (service_url is a bare host name)."
  }
}

run "database_tls_without_ca_path_still_strict" {
  command = plan
  assert {
    condition     = local.database_tls_params == "sslmode=require&sslaccept=strict"
    error_message = "Without a CA path the URL must still require TLS with strict verification."
  }
}

run "database_ingress_only_from_the_app_connector" {
  command = apply

  assert {
    condition     = aws_vpc_security_group_ingress_rule.pg_from_connector.referenced_security_group_id == aws_security_group.apprunner_connector.id && aws_vpc_security_group_ingress_rule.pg_from_connector.cidr_ipv4 == null
    error_message = "Postgres ingress must come from the connector security group, never from a CIDR."
  }
  assert {
    condition     = aws_vpc_security_group_ingress_rule.pg_from_connector.from_port == 5432 && aws_vpc_security_group_ingress_rule.pg_from_connector.to_port == 5432
    error_message = "Postgres ingress must be port 5432 only."
  }
  assert {
    condition     = alltrue([for r in aws_vpc_security_group_egress_rule.connector_out : r.ip_protocol == "tcp" && r.from_port == r.to_port])
    error_message = "Internet egress must be single TCP ports, not all traffic."
  }
}

run "backup_retention_cannot_be_disabled" {
  command = plan
  variables {
    db_backup_retention_days = 0
  }
  expect_failures = [var.db_backup_retention_days]
}

run "secrets_are_references_not_plain_environment" {
  command = apply

  assert {
    condition     = length(setintersection(keys(aws_apprunner_service.app.source_configuration[0].image_repository[0].image_configuration[0].runtime_environment_variables), ["DATABASE_URL", "CLERK_SECRET_KEY", "OPENROUTER_API_KEY", "QDRANT_API_KEY", "NEO4J_PASSWORD", "CLOUDINARY_URL", "VIDIMUS_AUTH_TOKEN", "VIDIMUS_SIGNING_KEY_PEM"])) == 0
    error_message = "No secret may be a plain environment variable of the app."
  }
  assert {
    condition     = toset(keys(aws_apprunner_service.app.source_configuration[0].image_repository[0].image_configuration[0].runtime_environment_secrets)) == toset(["DATABASE_URL", "CLERK_SECRET_KEY", "OPENROUTER_API_KEY", "NEO4J_PASSWORD", "VIDIMUS_AUTH_TOKEN"])
    error_message = "The app's secrets must be Secrets Manager references."
  }
  assert {
    condition     = aws_apprunner_service.vidimus.source_configuration[0].image_repository[0].image_configuration[0].runtime_environment_variables == null || length(aws_apprunner_service.vidimus.source_configuration[0].image_repository[0].image_configuration[0].runtime_environment_variables) == 0
    error_message = "The sidecar must get no plain environment variables."
  }
  assert {
    condition     = toset(keys(aws_apprunner_service.vidimus.source_configuration[0].image_repository[0].image_configuration[0].runtime_environment_secrets)) == toset(["VIDIMUS_AUTH_TOKEN", "VIDIMUS_SIGNING_KEY_PEM"])
    error_message = "The sidecar's token and key must be Secrets Manager references."
  }
  assert {
    condition     = alltrue([for v in aws_secretsmanager_secret_version.runtime : v.secret_string == null && v.secret_string_wo == null])
    error_message = "Secret values must not be stored in the state (write-only argument)."
  }
  assert {
    condition     = aws_apprunner_service.app.instance_configuration[0].instance_role_arn == aws_iam_role.app_instance.arn && aws_apprunner_service.vidimus.instance_configuration[0].instance_role_arn == aws_iam_role.vidimus_instance.arn
    error_message = "Each service must run with its own instance role."
  }
  assert {
    condition     = aws_apprunner_service.app.network_configuration[0].egress_configuration[0].egress_type == "VPC"
    error_message = "The app must reach the database through the VPC connector."
  }
}

run "instance_roles_are_least_privilege" {
  command = apply

  assert {
    condition     = length(jsondecode(aws_iam_role_policy.vidimus_instance.policy).Statement) == 1 && jsondecode(aws_iam_role_policy.vidimus_instance.policy).Statement[0].Action == ["secretsmanager:GetSecretValue"]
    error_message = "The sidecar role may only read secrets."
  }
  assert {
    condition     = toset(jsondecode(aws_iam_role_policy.vidimus_instance.policy).Statement[0].Resource) == toset([aws_secretsmanager_secret.runtime["VIDIMUS_AUTH_TOKEN"].arn, aws_secretsmanager_secret.runtime["VIDIMUS_SIGNING_KEY_PEM"].arn])
    error_message = "The sidecar role may read its own two secrets only."
  }
  assert {
    condition     = !contains(jsondecode(aws_iam_role_policy.app_instance.policy).Statement[0].Resource, aws_secretsmanager_secret.runtime["VIDIMUS_SIGNING_KEY_PEM"].arn)
    error_message = "The app role must not read the sidecar's signing key."
  }
  assert {
    condition     = length(regexall("\\*", aws_iam_role_policy.app_instance.policy)) == 0 && length(regexall("\\*", aws_iam_role_policy.vidimus_instance.policy)) == 0
    error_message = "Instance role policies must not contain wildcards."
  }
}

run "optional_secrets_are_references_when_enabled" {
  command = apply
  variables {
    qdrant_api_key_enabled = true
    qdrant_api_key         = "placeholder-qdrant-key"
    cloudinary_enabled     = true
    cloudinary_url         = "cloudinary://placeholder"
  }
  assert {
    condition     = contains(keys(aws_apprunner_service.app.source_configuration[0].image_repository[0].image_configuration[0].runtime_environment_secrets), "QDRANT_API_KEY") && contains(keys(aws_apprunner_service.app.source_configuration[0].image_repository[0].image_configuration[0].runtime_environment_secrets), "CLOUDINARY_URL")
    error_message = "Enabled optional secrets must be passed as references."
  }
}
