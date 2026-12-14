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
- prs: 

## Problem

Confirmation and subscriber emails need a dedicated, authenticated sending domain so they reach inboxes and don't harm the reputation of the main domains.

## Users

Subscribers; site owners; GreenPut operations.

## Outcome

All GreenPut flow email goes through Cloudflare Email Sending from notify.greenput.com with SPF, DKIM and DMARC aligned. Every message carries CAN-SPAM-required content and the RFC 8058 one-click headers.

## Scope

In: notify.greenput.com DNS (SPF, DKIM, DMARC, starting at p=none and moving to quarantine), sending from a GreenPut Worker, templates rendered with BaseNative, required headers, a CAN-SPAM footer (sender identity, a valid postal address taken from config rather than the repo, unsubscribe notice), per-site From names, send logs without message bodies.
Out: marketing campaigns and newsletters (later).

## Acceptance criteria

- [ ] DNS for notify.greenput.com is managed in `infra/cloudflare` (Terraform), and SPF, DKIM and DMARC pass on a test send to Gmail and Outlook (header screenshots in the PR).
- [ ] Every message sets `List-Unsubscribe` (an HTTPS URL, plus mailto if used) and `List-Unsubscribe-Post: List-Unsubscribe=One-Click`, and DKIM signs both headers.
- [ ] Every message has an accurate From name, a non-deceptive subject, the sender's postal address and a visible unsubscribe link. The address comes from Doppler or config, never from the repo.
- [ ] Send credentials and keys come only from Doppler.
- [ ] Any Cloudflare Email Sending cost or plan change is flagged to CFO and Chief before setup.
- [ ] Templates follow the brand block in content.json for each site. Standard Design ACs apply; CDO design ACs attached before Ready.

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
- Depends on: F19, F21; `infra/cloudflare` (DNS, Terraform); `@basenative/notify` (`apps/basenative-framework/workspace/packages/notify`, SMTP and SendGrid today, needs a Cloudflare Email Sending transport); Doppler.
