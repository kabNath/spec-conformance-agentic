terraform {
  # 1.11 for ephemeral variables and write-only arguments (the secrets never reach the state);
  # 1.7 would be enough for `terraform test` with mock providers.
  required_version = ">= 1.11.0, < 2.0.0"

  required_providers {
    aws = {
      source = "hashicorp/aws"
      # 5.88+ has the write-only `password_wo` and `secret_string_wo` arguments. 6.x is a separate upgrade that needs
      # its own plan review. The exact version and its hashes are in .terraform.lock.hcl.
      version = ">= 5.100.0, < 6.75.1"
    }
  }

  # Remote state. Disabled until the owner has created the bucket (see infra/terraform/README.md, "State").
  # Nothing in this repository creates the bucket or the key. To enable: uncomment, fill in, then run
  #   terraform init -migrate-state
  #
  # backend "s3" {
  #   bucket       = "<state-bucket>"             # versioning on, public access blocked
  #   key          = "spec-conformance/terraform.tfstate"
  #   region       = "ap-northeast-1"
  #   encrypt      = true                         # server-side encryption of the state object
  #   kms_key_id   = "<kms-key-arn>"              # optional: a customer-managed key instead of the S3 default
  #   use_lockfile = true                         # S3-native state locking (Terraform >= 1.10), no DynamoDB table
  # }
}
