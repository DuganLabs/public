# ADR 0017 — Cloudflare Email Sending instead of SendGrid

- Status: Accepted
- Date: 2026-12-05

## Context

GreenPut marketing lead-notification email needed a send path that actually fails when it cannot send (see [PR #97](https://github.com/DuganLabs/public/pull/97)) and that does not depend on a paid email-API key as the primary route.

## Decision

Lead notification email is sent with Cloudflare Email Sending (a Workers `send_email` binding, no API key). The sender is a dedicated subdomain so the apex MX, SPF, and DKIM records are not changed. SendGrid remains a no-cost fallback when only that provider is configured; if neither is configured, the send is a failure. This was approved as CTO route B on 2026-12-05.

## Consequences

- New send wiring should prefer the Email Sending binding and `EMAIL_FROM`.
- Until a sending domain is onboarded in Cloudflare, sends can fail with a sender-domain error and are logged as failed.

## Links

- [PR #109](https://github.com/DuganLabs/public/pull/109)
- [PR #97](https://github.com/DuganLabs/public/pull/97)
- Chief log, 2026-12-05 1:48 PM PT
