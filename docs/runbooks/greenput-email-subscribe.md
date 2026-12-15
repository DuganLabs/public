# GreenPut email-subscribe runbook

Owner: CAO. Brief F25 (duganlabs T27). Dogfood gate: see `libs/greenput/src/gate.js`; metrics maths: `libs/greenput/src/scorecard.js`.

Gate (a flow type is offered to customers only after all of these): 30 days on at least 3 DuganLabs domains, bounce rate below 2%, complaint rate below 0.1%, no unsubscribe failures, no Sev-1 incident.

## Overview
* Visitor submits email form via `createTenant` in `libs/greenput`.
* Double opt-in is OFF for all tenants until Warren records his go on the final consent copy (greenput T31) on greenput board card T31.
* Set `signup.doubleOptIn.enabled` in tenant `content.json` only after T31 review.
* Confirmation and subscriber mail processed via mailer in `libs/greenput/src/mailer.js`.
* Lead states: `pending`, `confirmed`, `unsubscribed`, `suppressed`.
* Only `confirmed` status counts as a lead.
* All consent history is recorded in the `consent_events` ledger table.

## Setup
* The `EMAIL` `send_email` binding is declared in apps/greenput/wrangler.toml (production only, sender restricted to notify.greenput.com).
* EMAIL_FROM and MAIL_SENDING live in Doppler duganlabs/repository (and prd_gates) and reach the Worker through the deploy; MAIL_EVENTS_SECRET and BOOKING_LINK_SECRET reach dl-leads the same way (DL_LEADS_* names).
* Set `EMAIL_FROM` to an address on `notify.greenput.com`.
* Set `MAIL_SENDING=on`.
* Note: If any of these three are missing, signup fails closed with an error.

## DNS
* Sending domain: `notify.greenput.com` via Cloudflare Email Sending (`send_email` binding).
* Manage SPF, DKIM, and DMARC via Terraform in `infra/cloudflare`.
* Transition DMARC from `p=none` to `quarantine`.
* Requires Workers Paid on the Dugan Labs Cloudflare account.

## Credential rotation
* Manage all secrets and variables in the `duganlabs` Doppler project.
* Do not set Worker or GitHub secrets directly; use Doppler and trigger a deploy.
* Relevant names: vars `EMAIL_FROM` and `MAIL_SENDING`; secrets `MAIL_EVENTS_SECRET`, `SUPPRESSION_SALT` (optional) and `BOOKING_LINK_SECRET` (signs confirm and unsubscribe links).
* To rotate a key: Change value in Doppler, deploy to sync, and verify.

## Bounce or complaint spike
* Thresholds: Bounce rate < 2%, Complaint rate < 0.1%.
* If thresholds are exceeded:
    1. Take `MAIL_SENDING` out of `on` (remove it or set it to `off`) in Doppler and deploy; anything other than `on` makes the mailer inert.
    2. Confirm suppression rows are being written to `dl-leads`.
    3. Review mail events.
    4. Resume sending only after Chief approval.

## Deliverability incident
* Classify as Sev-1 if mail is sent to suppressed/unsubscribed addresses or if sending cannot be stopped.
* Escalate to Chief immediately.
* Maintain notes in the incident card on the greenput board.
* Tag `dogfood`.

## Suppression and unsubscribe
* Every message carries the `List-Unsubscribe` and `List-Unsubscribe-Post: List-Unsubscribe=One-Click` headers and a footer unsubscribe link.
* POST to the unsubscribe link performs a one-click unsubscribe.
* GET requests to the link only show a confirmation page (mail scanners cannot unsubscribe).
* Unsubscribe links are valid for `unsubscribeTtlDays` (default 90, range 30..365).
* Suppression: Global list in `dl-leads` table using salted SHA-256 hashes.
* Suppression reasons: `hard_bounce`, `complaint`, `soft_bounce_limit` (3 soft bounces tracked in `soft_bounces` table).
* Suppression check: Performed in `dl-leads` before token minting and by the site Worker before sending.
* Event flow: Bounce/complaint events reach `dl-leads` via `reportMailEvent` in `libs/greenput/src/unsubscribe.js` to `POST /mail-event`.
* `MAIL_EVENTS_SECRET` must be set in Doppler to enable `POST /mail-event` on `dl-leads` Worker.

## Erasure request
* Deleting a lead row leaves the hashed suppression row; the address remains suppressed.
* The full erasure tool (F15) does not exist.
* Escalate erasure requests to Chief.

## Escalation
* Escalate to Chief for:
    * Deliverability incidents (Sev-1).
    * Bounce/complaint spikes (post-mitigation).
    * Erasure requests.

## SEM walk-through

Result: done Dec 14, 2026 (SEM), read-only, against main `854e5804`. Code, wrangler files, migrations and `repo-index/secrets.md` read; apex checks were GET only with a browser user agent (no POST, no leads created). This meets the walk-through acceptance criterion of T27; the scorecard half of T27 stays open (blocked on greenput T32 and T22).

Matches reality:
* Double opt-in is off for every tenant (no `content.json` sets `signup.doubleOptIn`); the mailer stays inert unless the `EMAIL` binding, a valid `EMAIL_FROM` and `MAIL_SENDING=on` all exist, and only the exact value `on` enables it.
* Unsubscribe: default TTL 90 days (range 30..365), one-click headers, GET shows a page only and POST unsubscribes.
* Suppression: reasons `hard_bounce`, `complaint`, `soft_bounce_limit` (limit 3, `soft_bounces` table); checked before a token is minted and before a send; `SUPPRESSION_SALT` is optional; `POST /mail-event` returns 404 until `MAIL_EVENTS_SECRET` exists; `consent_events` exists (migration 0006); the secret names are in `repo-index/secrets.md`.
* Apex GET on greenput.com, duganlabs.com, hipowerinc.com, basenative.com and t4bs.com: 200 with an email form.

Steps that do not match reality (fix when the owning card lands):
1. Lead states: the code has five, `submitted`, `pending`, `confirmed`, `unsubscribed`, `suppressed` (`STATES` in `libs/greenput/src/doi.js`); Overview lists four.
2. DNS: `infra/cloudflare` holds only `d1.tf`, `turnstile.tf`, `variables.tf` and `versions.tf`. No SPF, DKIM or DMARC Terraform exists, so "manage via Terraform" and the `p=none` to `quarantine` step are not yet real (T22).
3. Setup: no tenant site Worker (`apps/*/wrangler.toml`) has a `send_email` binding or `MAIL_SENDING`. The binding exists only on `dl-leads` and the GreenPut marketing Worker, so no apex can send mail today.
4. "Signup fails closed with an error" applies only with double opt-in enabled: the confirmation send fails (`no-sender-configured`) and the visitor sees "Try again later". With double opt-in off, signup is accepted and no mail is attempted.
5. `/confirm/*` and `/unsubscribe/*` are routed only when double opt-in is enabled; GET on all five apexes above returned 404 for both, as expected while it is off.
