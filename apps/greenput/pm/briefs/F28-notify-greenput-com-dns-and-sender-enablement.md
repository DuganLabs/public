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
- source: TPM, 2026-12-14 (split from greenput F20: its DNS, cost and test-send criteria)

## Problem

F20 asks for notify.greenput.com DNS managed in infra/cloudflare, and the tenant Workers to be able to send. Neither is in the repo:

- `infra/cloudflare` has only d1.tf, turnstile.tf, variables.tf and versions.tf. Nothing declares notify.greenput.com.
- `apps/greenput-platform/workspace/apps/marketing/wrangler.toml` already uses a send_email binding named EMAIL with EMAIL_FROM set to a "leads" address on notify.greenput.com, and its comment says notify.greenput.com is a sending subdomain onboarded to Email Sending on its own (the apex MX, SPF and DKIM that Proton Mail uses are never touched). So the live records exist outside Terraform.
- No tenant site Worker declares the EMAIL binding or EMAIL_FROM (`libs/greenput/src/mailer.js` header says so), so the T22 mailer stays on the fail-closed noopMailer everywhere.

## Users

GreenPut operations (CTO, who owns Cloudflare); the owner, who approves apply and protected paths.

## Outcome

The notify.greenput.com records are declared in Terraform and match what is live, and every tenant Worker declares the EMAIL binding and EMAIL_FROM, with MAIL_SENDING still off so nothing sends.

## Scope

In: T33, read the live notify.greenput.com records (SPF, DKIM, DMARC) and the Email Sending onboarding state, declare them in infra/cloudflare, and ship a plan-only PR. T34, add `[[send_email]] name = "EMAIL"` and an EMAIL_FROM var to the tenant wrangler.toml files (staging first), keep MAIL_SENDING unset, and run one staging test send.
Out: terraform apply (Warren's yes, AGENTS.md rule 4); setting MAIL_SENDING=on in production; enabling signup.doubleOptIn on any tenant (T31); moving DMARC from p=none to quarantine (a later decision with delivery data); templates (F20).

## Acceptance criteria

- [ ] T33: the PR description lists the live records read for notify.greenput.com (names and record types, no keys) and the Email Sending onboarding state.
- [ ] T33: `terraform plan` on infra/cloudflare shows no change to the live notify.greenput.com records and none to the greenput.com apex MX, SPF or DKIM. The PR does not run apply.
- [ ] T33: the PR asks CFO and Chief whether the existing marketing-Worker binding means the Email Sending plan cost is already covered, and flags any plan or cost change before it is made.
- [ ] T34: the PR lists the protected paths it touches (`**/wrangler.toml`) and waits for warren-approved on the head SHA. It starts after T33 and T22 are merged.
- [ ] T34: every tenant Worker declares the EMAIL binding and an EMAIL_FROM var on notify.greenput.com as a plain var, not a secret. `tools/secrets/drift.mjs` and `pnpm repo-index --check` pass.
- [ ] T34: with MAIL_SENDING unset, `mailerReady` is false and the noopMailer is used on every tenant (existing mailer tests, plus one assertion per tenant Worker config).
- [ ] T34: one staging test send to a mailbox the owner controls shows SPF, DKIM and DMARC pass, and DKIM signs List-Unsubscribe and List-Unsubscribe-Post. Header screenshots go in the PR with no personal address visible.
- [ ] Production MAIL_SENDING=on is not set by this brief; the runbook step (docs/runbooks/greenput-email-subscribe.md) names Chief as the approver.

## Metrics

Tenants declaring the sender: 0 of 11 today, target 11 of 11 with sending still off.

## Links

- libs/greenput/src/mailer.js; docs/runbooks/greenput-email-subscribe.md
- apps/greenput-platform/workspace/apps/marketing/wrangler.toml
- infra/cloudflare; greenput F20, F19, T31
