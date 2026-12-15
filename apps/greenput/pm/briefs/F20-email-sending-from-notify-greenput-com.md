# F20 — Email sending through Cloudflare Email Sending from notify.greenput.com

- status: accepted
- owner: tpm
- tier: 3
- worker: CAO +1
- epic: E14
- cards: T22
- priority: P0
- size: M
- after: F19
- regulation: CAN-SPAM 15 U.S.C. 7704(a)(1) (accurate headers), 7704(a)(5) (postal address and opt-out notice); Gmail and Yahoo bulk-sender requirements (SPF, DKIM, DMARC)
- lawyer_review: yes (CAN-SPAM footer and postal address choice)
- source: Chief, 2026-12-05 (the owner's direction: email subscribe as the basic GreenPut flow)
- prs: https://github.com/DuganLabs/public/pull/187

## Problem

Confirmation and subscriber emails need a dedicated, authenticated sending domain so they reach inboxes and don't harm the reputation of the main domains.

State on main (2026-12-14): #187 added the send_email-binding mailer (`libs/greenput/src/mailer.js`, inert until the EMAIL binding, EMAIL_FROM and MAIL_SENDING=on all exist). #184 and #185 added the double opt-in confirmation mail with the RFC 8058 List-Unsubscribe headers and the suppression guard. Still missing here: branded HTML and text templates with a CAN-SPAM footer (sender identity and postal address), and a send log without bodies. #192 declared the EMAIL binding on dl-greenput only, with EMAIL_FROM and MAIL_SENDING from Doppler; it added none of the items below. Still open on T22: templates, brand, the postal-address footer and log privacy (the unchecked criteria below). DNS in Terraform and declaring the binding on the other tenants are split into greenput F28 (T33, T34).

## Users

Subscribers; site owners; GreenPut operations.

## Outcome

All GreenPut flow email goes through Cloudflare Email Sending from notify.greenput.com with SPF, DKIM and DMARC aligned (F28). Every message carries CAN-SPAM-required content and the RFC 8058 one-click headers.

## Scope

In (T22, code only, inert): templates rendered with BaseNative for each flow mail (HTML and text parts), per-site From names, a CAN-SPAM footer (sender identity, a valid postal address taken from config rather than the repo, unsubscribe notice), send logs without message bodies or addresses.
Out: notify.greenput.com DNS and the binding on the tenants (F28); turning sending on (needs T31, Warren's go on the final consent copy, and Chief); marketing campaigns and newsletters (later).

## Acceptance criteria

- [x] A send_email-binding mailer exists, fails closed without the binding, EMAIL_FROM and MAIL_SENDING=on, and needs no API key (#187, `libs/greenput/test/mailer.test.mjs`).
- [x] The confirmation mail carries `List-Unsubscribe` (HTTPS) and `List-Unsubscribe-Post: List-Unsubscribe=One-Click` and goes through the suppression guard (#185).
- [ ] Every message has an HTML part and a plain-text part, an accurate From name from the sending site's name, and a non-deceptive subject that starts with the site name, e.g. "T4BS: Confirm your email".
- [ ] Every message has a footer with the sender's postal address and a visible unsubscribe link. The address comes from Doppler or config (the variable name is chosen in the PR and added to repo-index/secrets.md), never from the repo. A test fails a message built without it.
- [ ] Send logs and errors carry counts and codes only. A test asserts no recipient address and no body is logged.
- [ ] Send credentials and keys come only from Doppler (none are used today; the binding needs none).
- [ ] No tenant sets signup.doubleOptIn.enabled in this card (T31 blocks it).
- [ ] Templates follow the brand block in content.json for each site. Standard Design ACs apply; the CDO design ACs below are attached.

## Design acceptance criteria

- [ ] Every email has an HTML part and a plain-text part with the same content, and the plain-text version reads cleanly on its own.
- [ ] Sender name, mark and accent color come from the sending site's brand block. The subject starts with the site name, e.g. "T4BS: Confirm your email".
- [ ] The layout is a single column no wider than 600px. Text is real text, not images, and body text is at least 16px.
- [ ] Link text has at least 4.5:1 contrast. Screenshots in Gmail web and iOS Mail, in light and dark, are attached to the PR.
- [ ] The confirm button is a bulletproof button, and the raw URL is also shown below it.
- [ ] Every non-transactional email has a working unsubscribe link in the footer, plus the List-Unsubscribe and List-Unsubscribe-Post headers.

## Metrics

Delivery rate, bounce rate below 2%, complaint rate below 0.1% (source: sending events).

## Links

- Epic: pm/EPICS.md
- Implementation home: `libs/greenput` (E12, duganlabs F30).
- Depends on: F19, F21; `libs/greenput/src/mailer.js`, `libs/greenput/src/doi.js`; Doppler.
- Split to: greenput F28 (DNS in infra/cloudflare, binding on the tenants).
