variable "account_id" {
  type        = string
  description = "Cloudflare account id of Dugan Labs (TF_VAR_account_id from Doppler)."
}

locals {
  # Every coming-soon site. Its /app area and private.<domain> are gated by the
  # shared owner passkey login in the site Worker (libs/coming-soon), not Access.
  # private_host = true: the six live sites (Turnstile group "live").
  sites = {
    greenput        = { domain = "greenput.com", private_host = true }
    pendingbusiness = { domain = "pendingbusiness.com", private_host = true }
    basenative      = { domain = "basenative.com", private_host = true }
    t4bs            = { domain = "t4bs.com", private_host = true }
    warrendugan     = { domain = "warrendugan.com", private_host = true }
    duganlabs       = { domain = "duganlabs.com", private_host = true }
    boxsized        = { domain = "boxsized.com", private_host = false }
    hipowerinc      = { domain = "hipowerinc.com", private_host = false }
    theduganhouse   = { domain = "theduganhouse.com", private_host = false }
    visitnorthwood  = { domain = "visitnorthwood.com", private_host = false }
    warrenmd        = { domain = "warrenmd.com", private_host = false }
  }
}
