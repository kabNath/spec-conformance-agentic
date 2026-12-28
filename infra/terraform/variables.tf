variable "name" {
  type    = string
  default = "spec-conformance"
}
variable "region" {
  type    = string
  default = "ap-northeast-1" # Tokyo — close to Taiwan
}

# ── Network ─────────────────────────────────────────────────────────
# The database is private. The app reaches it through an App Runner VPC connector in these subnets, and reaches the
# internet (Clerk, model provider, Qdrant Cloud, Neo4j Aura, the sidecar) through their NAT gateway.
variable "vpc_id" {
  type        = string
  description = "VPC holding the database and the app's VPC connector."
}
variable "private_subnet_ids" {
  type        = list(string)
  description = "Private subnets (no route from the internet, default route to a NAT gateway), in at least two availability zones."
  validation {
    condition     = length(var.private_subnet_ids) >= 2
    error_message = "RDS needs subnets in at least two availability zones."
  }
}
variable "app_egress_tcp_ports" {
  type        = list(number)
  description = "Outbound TCP ports the app may open to the internet: HTTPS, Neo4j Bolt, Qdrant Cloud REST."
  default     = [443, 7687, 6333]
}

# ── Database ────────────────────────────────────────────────────────
variable "db_instance_class" {
  type    = string
  default = "db.t4g.micro"
}
variable "db_backup_retention_days" {
  type    = number
  default = 7
  validation {
    condition     = var.db_backup_retention_days >= 1 && var.db_backup_retention_days <= 35
    error_message = "Automated backups must stay on: 1 to 35 days."
  }
}
variable "db_deletion_protection" {
  type        = bool
  default     = true
  description = "Set to false, apply, then destroy, to delete the database on purpose. A final snapshot is taken either way."
}
variable "db_tls_ca_path" {
  type        = string
  default     = null
  description = "Path, inside the app image, of the RDS CA bundle (e.g. global-bundle.pem from AWS). Passed to Prisma as sslcert= so that sslaccept=strict can verify the server. null: no sslcert, and strict verification uses whatever Prisma trusts by default, which does not include the RDS CA."
}
variable "db_kms_key_arn" {
  type        = string
  default     = null
  description = "Customer-managed KMS key for the database storage. null: the AWS-managed RDS key (still encrypted)."
}

# ── Secrets ─────────────────────────────────────────────────────────
# Ephemeral: Terraform passes these to write-only arguments and never stores them in the plan or the state. Pass them
# with TF_VAR_<name> environment variables rather than a tfvars file. They must be given on every plan and apply.
variable "db_password" {
  type      = string
  sensitive = true
  ephemeral = true
}
variable "clerk_secret_key" {
  type      = string
  sensitive = true
  ephemeral = true
}
variable "openrouter_api_key" {
  type      = string
  sensitive = true
  ephemeral = true
}
variable "neo4j_password" {
  type      = string
  sensitive = true
  ephemeral = true
}
# Shared secret between the app and the signing sidecar (openssl rand -hex 32), and the sidecar's Ed25519 key (PKCS#8 PEM).
variable "vidimus_auth_token" {
  type      = string
  sensitive = true
  ephemeral = true
}
variable "vidimus_signing_key_pem" {
  type      = string
  sensitive = true
  ephemeral = true
}
variable "qdrant_api_key" {
  type      = string
  sensitive = true
  ephemeral = true
  default   = ""
}
variable "qdrant_api_key_enabled" {
  type        = bool
  default     = false
  description = "Store qdrant_api_key and pass it to the app. An ephemeral value cannot decide this by itself."
}
variable "cloudinary_url" {
  type      = string
  sensitive = true
  ephemeral = true
  default   = ""
}
variable "cloudinary_enabled" {
  type        = bool
  default     = false
  description = "Store cloudinary_url and pass it to the app."
}
variable "db_password_version" {
  type        = number
  default     = 1
  description = "Increase to send a new db_password to RDS."
}
variable "secrets_version" {
  type        = number
  default     = 1
  description = "Increase to write new values of the runtime secrets to Secrets Manager."
}
variable "secrets_kms_key_arn" {
  type        = string
  default     = null
  description = "Customer-managed KMS key for the runtime secrets. null: the AWS-managed Secrets Manager key."
}

# ── Not secret ──────────────────────────────────────────────────────
variable "clerk_publishable_key" { type = string }
variable "openrouter_model" {
  type    = string
  default = "anthropic/claude-sonnet-4.6"
}
variable "qdrant_url" { type = string }
variable "neo4j_uri" { type = string }
variable "neo4j_user" {
  type    = string
  default = "neo4j"
}

# ── GitHub OIDC deploy role ─────────────────────────────────────────
variable "github_repo" {
  type        = string
  description = "owner/repository allowed to assume the deploy role."
  validation {
    condition     = can(regex("^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$", var.github_repo))
    error_message = "github_repo must be exactly owner/repository, without wildcards."
  }
}
variable "github_deploy_refs" {
  type        = list(string)
  description = "Git refs whose workflows may assume the deploy role (exact match). Default: the default branch only."
  default     = ["refs/heads/main"]
  validation {
    condition     = alltrue([for r in var.github_deploy_refs : can(regex("^refs/(heads|tags)/[A-Za-z0-9_./-]+$", r))])
    error_message = "Each ref must be an exact refs/heads/... or refs/tags/... name: no wildcards, no pull request refs."
  }
}
variable "github_deploy_environments" {
  type        = list(string)
  description = "GitHub environments whose jobs may assume the deploy role (protect them with required reviewers)."
  default     = []
  validation {
    condition     = alltrue([for e in var.github_deploy_environments : can(regex("^[A-Za-z0-9_.-]+$", e))])
    error_message = "Each environment must be an exact name, without wildcards."
  }
}
