# notify.greenput.com: Cloudflare Email Sending DNS (greenput T33, brief F28).
# Onboarded 2026-12-05 as its own sending subdomain, so the greenput.com apex
# MX, SPF and DKIM (Proton Mail) are never touched. These six records already
# exist live; each is adopted with the import block below, so a plan must show
# no change. The five cf-bounce records are owned by Email Sending (meta
# read_only): never edit or delete them here, change them through Email Sending.
#
# Live state read 2026-12-17:
#   sending subdomain notify.greenput.com: enabled, return path
#   cf-bounce.notify.greenput.com, DKIM selector cf-bounce, DNS status ready.
#   MX  cf-bounce.notify.greenput.com            route1/2/3.mx.cloudflare.net (94/100/31)
#   TXT cf-bounce.notify.greenput.com            SPF
#   TXT cf-bounce._domainkey.notify.greenput.com DKIM
#   TXT _dmarc.notify.greenput.com               DMARC p=reject
locals {
  greenput_zone_id = "11d32eb52b876e09d476809e2e8bf612" # greenput.com zone (not a secret)
}

resource "cloudflare_email_sending_subdomain" "notify_greenput" {
  zone_id                    = local.greenput_zone_id
  name                       = "notify.greenput.com"
  preview_enabled            = true
  drop_suppressed_recipients = false
}

# Bounce handling (return path) for notify.greenput.com.
resource "cloudflare_dns_record" "notify_greenput_bounce_mx" {
  for_each = {
    route1 = { target = "route1.mx.cloudflare.net", priority = 94 }
    route2 = { target = "route2.mx.cloudflare.net", priority = 100 }
    route3 = { target = "route3.mx.cloudflare.net", priority = 31 }
  }
  zone_id  = local.greenput_zone_id
  type     = "MX"
  name     = "cf-bounce.notify.greenput.com"
  content  = each.value.target
  priority = each.value.priority
  ttl      = 1
}

# SPF for the return path.
resource "cloudflare_dns_record" "notify_greenput_spf" {
  zone_id = local.greenput_zone_id
  type    = "TXT"
  name    = "cf-bounce.notify.greenput.com"
  content = "\"v=spf1 include:_spf.mx.cloudflare.net ~all\""
  ttl     = 1
}

# DKIM (selector cf-bounce). Public key, stored as two quoted strings as live.
resource "cloudflare_dns_record" "notify_greenput_dkim" {
  zone_id = local.greenput_zone_id
  type    = "TXT"
  name    = "cf-bounce._domainkey.notify.greenput.com"
  content = "\"v=DKIM1; h=sha256; k=rsa; p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAiweykoi+o48IOGuP7GR3X0MOExCUDY/BCRHoWBnh3rChl7WhdyCxW3jgq1daEjPPqoi7sJvdg5hEQVsgVRQP4DcnQDVjGMbASQtrY4WmB1VebF+RPJB2ECPsEDTpeiI5ZyUAwJaVX7r6bznU67g7LvFq35yIo4sdlmtZGV+i0H4cpYH9+3JJ78k\" \"m4KXwaf9xUJCWF6nxeD+qG6Fyruw1Qlbds2r85U9dkNDVAS3gioCvELryh1TxKGiVTkg4wqHTyHfWsp7KD3WQHYJn0RyfJJu6YEmL77zonn7p2SRMvTMP3ZEXibnC9gz3nnhR6wcYL8Q7zXypKTMD58bTixDSJwIDAQAB\""
  ttl     = 1
}

# DMARC. Live policy is p=reject; any change is a later decision (F28 keeps it out of scope).
resource "cloudflare_dns_record" "notify_greenput_dmarc" {
  zone_id = local.greenput_zone_id
  type    = "TXT"
  name    = "_dmarc.notify.greenput.com"
  content = "\"v=DMARC1; p=reject;\""
  ttl     = 1
}

import {
  to = cloudflare_email_sending_subdomain.notify_greenput
  id = "11d32eb52b876e09d476809e2e8bf612/589b099336e34955adee7f2af3c3c75c"
}

import {
  to = cloudflare_dns_record.notify_greenput_bounce_mx["route1"]
  id = "11d32eb52b876e09d476809e2e8bf612/c60a0016b8fb6069a2665387fb806687"
}

import {
  to = cloudflare_dns_record.notify_greenput_bounce_mx["route2"]
  id = "11d32eb52b876e09d476809e2e8bf612/2a3bc446a9ab2ffbd778e22cb5a2f648"
}

import {
  to = cloudflare_dns_record.notify_greenput_bounce_mx["route3"]
  id = "11d32eb52b876e09d476809e2e8bf612/d8872342ddc6e2f535fbdb97ab5bf0be"
}

import {
  to = cloudflare_dns_record.notify_greenput_spf
  id = "11d32eb52b876e09d476809e2e8bf612/cb71ece9c561fbd75c8f7b936cf95a41"
}

import {
  to = cloudflare_dns_record.notify_greenput_dkim
  id = "11d32eb52b876e09d476809e2e8bf612/c5a26ffdb158f7c3d93ef3113471dfe0"
}

import {
  to = cloudflare_dns_record.notify_greenput_dmarc
  id = "11d32eb52b876e09d476809e2e8bf612/988e1e508a5062674acfa28201077299"
}
