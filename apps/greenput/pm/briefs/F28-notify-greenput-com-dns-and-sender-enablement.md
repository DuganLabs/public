# F28 — notify.greenput.com in Terraform, and the sender declared on the tenants (inert)

- status: accepted
- owner: tpm
- tier: 3
- worker: CTO +1
- epic: E14
- cards: T33, T34
- priority: P0
- size: M
- after: F20
- regulation: CAN-SPAM; Gmail and Yahoo bulk-sender requirements (SPF, DKIM, DMARC)
- lawyer_review: no (copy and footer are F20; sending stays off until T31 is done)
- source: TPM, 2026-12-14 (split from greenput F20: its DNS and test-send criteria); Chief, 2026-12-14 (approves terraform apply once the plan is clean and touches only notify.greenput.com records; DNS records cost nothing, so no new spend and no Warren step)

## Problem

F20 asks for notify.greenput.com DNS managed in infra/cloudflare, and the tenant Workers to be able to send.

- `infra/cloudflare` has only d1.tf, turnstile.tf, variables.tf and versions.tf. Nothing declares notify.greenput.com.
- `apps/greenput-platform/workspace/apps/marketing/wrangler.toml` already uses a send_email binding named EMAIL with EMAIL_FROM set to a "leads" address on notify.greenput.com, and its comment says notify.greenput.com is a sending subdomain onboarded to Email Sending on its own (the apex MX, SPF and DKIM that Proton Mail uses are never touched). So the live records exist outside Terraform.
- #192 declared the EMAIL send_email binding on dl-greenput production only (sender restricted to notify.greenput.com), with EMAIL_FROM and MAIL_SENDING coming from Doppler through the deploy. The other tenant Workers do not declare it, so the T22 mailer stays on the fail-closed noopMailer there. `libs/greenput/src/mailer.js` still carries an older header saying nothing declares the binding.

## Users

GreenPut operations (CTO, who owns Cloudflare); Chief, who approves the apply; the owner, who approves protected paths.

## Outcome

The notify.greenput.com records are declared in Terraform, match what is live and are applied, and every tenant Worker declares the EMAIL binding, with MAIL_SENDING still off so nothing sends.

## Scope

In: T33, read the live notify.greenput.com records (SPF, DKIM, DMARC) and the Email Sending onboarding state, declare them in infra/cloudflare, run `terraform plan`, and, once the plan is clean and touches only notify.greenput.com records, run `terraform apply` under Chief's recorded approval. T34, declare `[[send_email]] name = "EMAIL"` on the other tenant wrangler.toml files the way #192 did for dl-greenput, keep MAIL_SENDING unset, and run one test send.
Out: setting MAIL_SENDING=on in production; enabling signup.doubleOptIn on any tenant (T31); moving DMARC from p=none to quarantine (a later decision with delivery data); templates (F20).

## Acceptance criteria

- [ ] T33: the PR description lists the live records read for notify.greenput.com (names and record types, no keys) and the Email Sending onboarding state.
- [ ] T33: `terraform plan` on infra/cloudflare shows no change to the live notify.greenput.com records and none to the greenput.com apex MX, SPF or DKIM.
- [ ] T33: `terraform apply` runs only after the plan is clean and the plan diff touches only notify.greenput.com records. SEM or CAO runs the plan, then the apply. The apply is recorded in the PR with Chief's approval (Chief, 2026-12-14) and the plan output it relied on. If the plan touches any other record, the apply does not run and the PR says why.
- [ ] T33: after the apply, a second `terraform plan` shows no changes, and the live records are unchanged.
- [ ] T34: the PR lists the protected paths it touches (`**/wrangler.toml`) and waits for warren-approved on the head SHA. It starts after T33 and T22 are merged.
- [ ] T34: every tenant Worker declares the EMAIL binding as #192 did for dl-greenput. EMAIL_FROM and MAIL_SENDING reach the Worker only from Doppler through the deploy, never from a [vars] block. `tools/secrets/drift.mjs` and `pnpm repo-index --check` pass.
- [ ] T34: with MAIL_SENDING unset, `mailerReady` is false and the noopMailer is used on every tenant (existing mailer tests, plus one assertion per tenant Worker config).
- [ ] T34: one test send to a mailbox the owner controls shows SPF, DKIM and DMARC pass, and DKIM signs List-Unsubscribe and List-Unsubscribe-Post. Header screenshots go in the PR with no personal address visible. Staging declares no binding after #192, so the PR states where the test send runs.
- [ ] Production MAIL_SENDING=on is not set by this brief; the runbook step (docs/runbooks/greenput-email-subscribe.md) names Chief as the approver.

## Metrics

Tenants declaring the sender: 1 of 11 today (dl-greenput, #192), target 11 of 11 with sending still off.

## Links

- libs/greenput/src/mailer.js; docs/runbooks/greenput-email-subscribe.md
- apps/greenput/wrangler.toml (#192); apps/greenput-platform/workspace/apps/marketing/wrangler.toml
- infra/cloudflare; greenput F20, F19, T31
