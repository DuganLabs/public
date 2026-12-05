# Cloudflare control plane for the monorepo: Turnstile (landing-page widgets) and
# D1 (leads). NOT APPLIED YET (Phase 3). Cloudflare Access is not used: every
# owner area is private.<domain> behind the shared passkey gate (libs/coming-soon).
#
#   doppler run -- terraform -chdir=infra/cloudflare plan
#
# Inputs come from Doppler duganlabs/repository as TF_VAR_* (never committed):
#   TF_VAR_account_id,
#   CLOUDFLARE_API_TOKEN (scopes: Turnstile Edit, D1 Edit).
# State: local by default and gitignored; move to a remote backend before team use.
terraform {
  required_version = ">= 1.6"
  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.0"
    }
  }
}

provider "cloudflare" {}
