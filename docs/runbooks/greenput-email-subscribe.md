# GreenPut email-subscribe runbook

Owner: CAO (operations: SEM and CTO). Brief F25, card duganlabs T27. Scorecard: private.duganlabs.com/scorecard (owner passkey gate). Gate logic: libs/pm/src/scorecard.js (flowGate), built on libs/greenput/src/gate.js and libs/greenput/src/scorecard.js. Counters: services/leads/src/counters.js (dl-leads GET /scorecard, LEADS binding only).

Gate: a flow type (today email-subscribe) is offered to customers only after all of these hold: 30 days on at least 3 DuganLabs domains, bounce rate below 2%, complaint rate below 0.1%, no unsubscribe failures, no Sev-1 incident.

## Overview
* A visitor submits the email form on a public apex. Every site is a GreenPut tenant (createTenant in libs/greenput/src/tenant.js) and stores the signup in dl-leads (services/leads, D1 dl-leads) through the LEADS service binding.
* Double opt-in is ON for all 11 public sites: signup.doubleOptIn.enabled is true in every tenant content.json. Each public signup gets the 6-digit verification email (15 minutes, 5 tries) with a fallback link, sent from hello@notify.greenput.com.
* Lead states (STATES in libs/greenput/src/doi.js): submitted (transient, never stored), pending, confirmed, unsubscribed, suppressed. Only confirmed counts as a lead.
* Consent: CONSENT_VERSION v2 (libs/greenput/src/consent.js). Consent history is in the consent_events ledger (migrations 0006 and 0008).
* Mail: libs/greenput/src/mailer.js through the Cloudflare Email Sending send_email binding named EMAIL, declared in all 11 public site wrangler.toml files (production only, sender restricted to hello@notify.greenput.com) and on dl-leads.

## Setup and onboarding a domain
1. Scaffold the site: node tools/scripts/new-app.mjs example.com (GreenPut tenant on createTenant; seeds apps/<name>/pm and prints the live-steps checklist, also docs/greenput/onboarding-micro-site.md).
2. In the tenant content.json set signup.enabled and signup.doubleOptIn.enabled to true, with the Turnstile site key.
3. In the site wrangler.toml declare the LEADS service binding to dl-leads and the production [[send_email]] binding EMAIL with allowed_sender_addresses = ["hello@notify.greenput.com"]. Staging declares no EMAIL binding, so it never sends.
4. Make sure the deploy pushes EMAIL_FROM and MAIL_SENDING (listed in the site's deploy.json secrets). Changing deploy.json or wrangler.toml is a protected path covered by the review policy in AGENTS.md.
5. The mailer is live only when the EMAIL binding, a valid EMAIL_FROM and MAIL_SENDING=on all exist. With double opt-in on, a missing sender makes the confirmation send fail (no-sender-configured) and the visitor sees "Try again later".
6. Deploy through CI. Then check the domain appears on /scorecard (migrated list) and that a real signup produces a sent count.

## DNS (notify.greenput.com, SPF, DKIM, DMARC, Terraform)
* Sending subdomain: notify.greenput.com, Cloudflare Email Sending, onboarded 2026-12-05 as its own subdomain so the greenput.com apex mail records are never touched.
* Terraform: infra/cloudflare/notify_greenput_dns.tf declares the sending subdomain and its records, adopted with import blocks, so terraform plan must show no change:
  * MX cf-bounce.notify.greenput.com to route1/2/3.mx.cloudflare.net (return path)
  * TXT cf-bounce.notify.greenput.com: SPF (include:_spf.mx.cloudflare.net)
  * TXT cf-bounce._domainkey.notify.greenput.com: DKIM, selector cf-bounce
  * TXT _dmarc.notify.greenput.com: DMARC p=reject (live policy; any change is a separate decision)
* The five cf-bounce records are owned by Email Sending (read only): change them through Email Sending, never in Terraform.
* Check live DNS read-only: dig +short TXT cf-bounce.notify.greenput.com; dig +short TXT cf-bounce._domainkey.notify.greenput.com; dig +short TXT _dmarc.notify.greenput.com.
* Other files in infra/cloudflare: d1.tf, turnstile.tf, variables.tf, versions.tf.
* Email Sending requires Workers Paid on the DuganLabs Cloudflare account.

## Credential and key rotation (Doppler duganlabs)
* All secrets and variables live in the Doppler project duganlabs (docs/org/DOPPLER.md). Never set Worker or GitHub secrets by hand; the only writer of Worker secrets is tools/deploy/push-runtime-secrets.sh during deploy.
* Names only (see repo-index/secrets.md):
  * Site Workers: EMAIL_FROM, MAIL_SENDING; owner gate OWNER_EMAILS, OWNER_AUTH_SECRET, OWNER_SETUP_TOKEN; read-only test owner TEST_OWNER_EMAILS, TEST_OWNER_CREDENTIALS.
  * dl-leads: MAIL_EVENTS_SECRET, BOOKING_LINK_SECRET (signs confirm and unsubscribe links), IP_SALT, SUPPRESSION_SALT (optional), TURNSTILE_SECRETS.
  * GreenPut marketing Worker: MAIL_POSTAL_ADDRESS, MAIL_TEST_TOKEN, MAIL_TEST_ALLOW.
* Rotate: change the value in Doppler duganlabs, run the deploy so the new value reaches the Worker, then verify (a signup sends its verification email; /healthz on the site answers). Rotating BOOKING_LINK_SECRET invalidates outstanding confirm and unsubscribe links, so plan it and watch flow errors on /scorecard afterwards.
* Never print, log or commit a value.

## Bounce or complaint spike
Thresholds (same as the gate): bounce rate below 2%, complaint rate below 0.1%.
1. Read /scorecard (or /scorecard.json) for per-domain bounce and complaint rates.
2. If a threshold is exceeded, stop sending: set MAIL_SENDING to off (or remove it) in Doppler duganlabs and deploy. Anything other than on makes the mailer inert.
3. Check suppression is working: hard bounces, complaints and 3 soft bounces write suppressions rows in dl-leads (migration 0007).
4. Review the mail events path: Cloudflare Email Sending events arrive on the dl-mail-events queue, consumed by dl-leads (services/leads/wrangler.toml), which records them through the /mail-event logic. POST /mail-event answers 404 until MAIL_EVENTS_SECRET exists.
5. Find the cause (list source, DNS change, template), fix it, and resume sending only after Chief approval.
6. Open a card on the greenput board for the gap, tagged source: dogfood.

## Deliverability incident response
1. Stop sending (MAIL_SENDING off in Doppler, deploy) if mail goes to people who did not ask for it or suppression is not honored.
2. Check DNS as above and the Email Sending status for notify.greenput.com.
3. Check /scorecard flow errors and bounce/complaint rates per domain.
4. Record the incident as a card on the greenput board with the timeline and severity; tag source: dogfood if found while dogfooding.
5. Escalate Sev-1 to Chief immediately.

## Suppression and unsubscribe
* Every message carries List-Unsubscribe and List-Unsubscribe-Post: List-Unsubscribe=One-Click headers and a footer unsubscribe link.
* GET /unsubscribe/<token> only shows a confirmation page (mail scanners cannot unsubscribe). POST unsubscribes at once.
* Unsubscribe links are valid for unsubscribeTtlDays (default 90, range 30..365).
* Suppression is a global list in dl-leads keyed by salted SHA-256 (suppressions table). Reasons: hard_bounce, complaint, soft_bounce_limit (3 soft bounces, soft_bounces table).
* Suppression is checked in dl-leads before a token is minted and by the site Worker before sending (guardMailer in libs/greenput/src/unsubscribe.js); anything but an explicit "not suppressed" blocks the send.

## Erasure requests
* Deleting a lead row leaves the hashed suppression row, so the address stays suppressed and is not mailed again.
* The full erasure tool (greenput F15) does not exist yet. Escalate erasure requests to Chief; do not delete rows by hand.

## Incident steps and Sev-1 classification
* Sev-1: mail sent to suppressed or unsubscribed addresses, sending that cannot be stopped, consent not honored, or personal data exposed. Everything else that degrades delivery is Sev-2 or lower.
* Steps: detect (scorecard, reports), contain (MAIL_SENDING off), assess scope from counters only, fix, verify, resume after Chief approval, write the incident card.
* Any Sev-1 fails the acceptance gate for the flow type.

## Acceptance gate checklist and dogfood issue tagging
Read /scorecard (signed in) or pull /scorecard.json or /scorecard.md for the weekly roll-up. For email-subscribe, confirm each line:
* [ ] 30 or more days on 3 or more DuganLabs domains. dl-leads does not record the first send date per domain today, so the scorecard shows "Not enough data" for this line until it does; confirm from deploy and send history.
* [ ] Bounce rate below 2%.
* [ ] Complaint rate below 0.1%.
* [ ] 0 unsubscribe failures. dl-leads does not record unsubscribe failures today, so the scorecard shows "Not enough data"; confirm from logs and reports.
* [ ] 0 Sev-1 incidents, confirmed from the incident cards on the greenput board.
A line that is "Not enough data" never counts as a pass. The flow is offered to customers only when every line passes and CAO agrees.
Every bug or gap found while dogfooding becomes a card on the greenput or basenative board with source: dogfood (for example "- why: source: dogfood (duganlabs brief F25)"). The scorecard counts those cards as dogfood-found issues, opened and closed.

## Weekly roll-up
Chief and SEM pull the weekly roll-up from private.duganlabs.com/scorecard.md (Markdown) or /scorecard.json (JSON), behind the owner passkey gate; the read-only svc-test-owner can read it. It holds counters, rates, latencies, gate status and dogfood issue counts only, no personal data.

## Postal address and message kinds
* The mailer takes a kind on every message: transactional (default) or commercial.
* Transactional verification-code mail may send without a postal address. Commercial mail refuses to send (mailer: postal-address-missing) while MAIL_POSTAL_ADDRESS is empty or starts with PLACEHOLDER. Never use a home address.

## Gated one-off test send (admin only)
* POST /_mail/test on greenput.com sends one templated message with Authorization: Bearer <token>. It answers 404 unless Doppler has MAIL_TEST_TOKEN (32+ characters) and MAIL_TEST_ALLOW, and the mailer is live. Set the two values for the test, deploy, send, then remove them and deploy again.

## dl-leads role and migrated signups (duganlabs T26, F24)
* dl-leads (services/leads, D1 dl-leads) is the only store for coming-soon email signups. It has no public route: sites reach it only through the LEADS service binding, and the site Worker sets the source tag and client IP server-side.
* Intake is the shared GreenPut POST /api/lead on each tenant apex (createTenant in libs/greenput), which forwards to dl-leads POST /lead. The other dl-leads routes serve the same flow: POST /doi and /doi/code (confirm), POST /unsubscribe, POST /suppression/check, mail events, GET /leads (owner view, confirmed rows only) and GET /scorecard.
* No ad-hoc per-site lead endpoint remains. Every public site entry uses createTenant, and no site writes leads or a waitlist table itself. services/leads/test/t26-legacy-pending.test.mjs checks both on every test run.
* PendingBusiness waitlist: the private app's POST /api/waitlist was retired in #313 (pendingbusiness T9). The waitlist is the pendingbusiness.com apex signup, stored in dl-leads. The old rows in the app's own waitlist table are left untouched; exporting, migrating or deleting them is a separate decision for Chief.
* Migrated signups: rows that were 'confirmed' only because migration 0006 defaulted pre-double-opt-in rows to 'confirmed' are moved to 'pending' by migration 0014_t26_legacy_pending.sql, applied by tools/deploy/deploy.sh with the other dl-leads migrations. A pending row is not a lead and gets no marketing until the address confirms.
* 0014 leaves alone rows confirmed through double opt-in (confirmed_at set, or a 'confirm' row in the consent ledger), pilot requests (phone, service or ZIP), and unsubscribed or suppressed rows. It never sets a row to 'confirmed', sends nothing, and is idempotent.
* Dry run before a deploy, counts only and read-only: node services/leads/scripts/t26-legacy-pending.mjs --db <sqlite export of dl-leads>. After the deploy, the same command should report wouldMoveToPending 0.
* A migrated address has no live confirmation token. It confirms by signing up again on its site, which issues a fresh 6-digit code through double opt-in, or by using the code or link from that email.
* The single re-permission email to migrated signups is not sent by this migration. It waits for counsel on the copy (F24 lawyer_review) and is then sent once, through F20, with one-click unsubscribe.
* New plain email signups that reach dl-leads without double opt-in are stored 'pending' too (services/leads/src/index.js), so no unconfirmed address becomes a lead by default.

## SEM walk-through
Done Dec 14, 2026 (SEM), read-only, against main 854e5804. Since then double opt-in was turned on for all 11 sites, the send_email binding was added to all 11 public site Workers (#305), and infra/cloudflare/notify_greenput_dns.tf was added; this runbook was rewritten for duganlabs T27 on Dec 17, 2026 to match.
