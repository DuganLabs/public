# Turnstile free plan: 10 hostnames per widget, 20 widgets per account. 11 sites,
# so they are split into groups of up to 10 apex domains (an apex covers its
# subdomains). Each site's TURNSTILE_SITE_KEY var is its group's sitekey (public).
# The dl-leads Worker gets TURNSTILE_SECRETS = {"<sitekey>": "<secret>", ...} as a
# runtime secret via Doppler; it picks the secret by the sitekey the site Worker
# forwards server-side. Secrets never enter the repo.
locals {
  turnstile_groups = {
    live = sort([for k, s in local.sites : s.domain if s.private_host])
    new  = sort([for k, s in local.sites : s.domain if !s.private_host])
  }
}

resource "cloudflare_turnstile_widget" "landing" {
  for_each   = local.turnstile_groups
  account_id = var.account_id
  name       = "DuganLabs landing pages (${each.key})"
  mode       = "managed"
  domains    = each.value
}

# Staging: every site's [env.staging] Worker runs on <worker>.greenput.workers.dev,
# so one widget covers the account's workers.dev subdomain. Already exists in the
# account (sitekey 0x4AAAAAAGUyuK_Dx6XpaYx2, public); import before the first apply:
#   terraform import 'cloudflare_turnstile_widget.staging' '<account_id>/0x4AAAAAAGUyuK_Dx6XpaYx2'
resource "cloudflare_turnstile_widget" "staging" {
  account_id = var.account_id
  name       = "DuganLabs landing pages (staging)"
  mode       = "managed"
  domains    = ["greenput.workers.dev"]
}

output "turnstile_sitekeys" {
  description = "group -> sitekey; set TURNSTILE_SITE_KEY in each app's wrangler.toml ([env.staging] uses \"staging\")."
  value = merge(
    { for g, w in cloudflare_turnstile_widget.landing : g => w.sitekey },
    { staging = cloudflare_turnstile_widget.staging.sitekey },
  )
}

check "turnstile_hostname_limit" {
  assert {
    condition     = alltrue([for g in local.turnstile_groups : length(g) <= 10])
    error_message = "A Turnstile widget may hold at most 10 hostnames on the free plan; add a group."
  }
}
