# GreenPut — product

## Vision

The operating system for trade contractors. A lead-to-payment platform that charges one price per delivered lead, so contractors pay for booked jobs, not bought leads.

## Personas

- **Owner**: Runs GreenPut; wants to see what's shipping and decide what's next from private.greenput.com/pm.
- **Trade contractor**: Wants booked jobs, paying one price per delivered lead instead of buying leads.
- **Visitor**: Finds greenput.com, wants to know what GreenPut is, and can leave an email to hear more.

## Roadmap

- [done] R1 — Standard landing on greenput.com (libs/coming-soon)
  - horizon: now
  - why: Every DuganLabs domain shares one landing, lead form and privacy page.
- [done] R2 — Owner area only on private.greenput.com behind the shared passkey login
  - horizon: now
  - why: Replaced Cloudflare Access; nothing private lives on the apex.
  - pr: https://github.com/DuganLabs/public/pull/86
- [accepted] R3 — Product board and feature briefs at private.greenput.com/pm (libs/pm)
  - horizon: now
  - why: One kanban + brief system per app, run by product- and project-manager agents through PRs.
- [done] R4 — Consumer login, portal, and live WebRTC chat
  - horizon: now
  - why: #61 added the platform /portal and live WebRTC chat on the customer-portal routes.
  - pr: https://github.com/DuganLabs/public/pull/61
  - decision: Chief, 2026-12-05
- [done] R5 — Email verification and Twilio Verify recovery
  - horizon: now
  - why: GreenPut parts of #62 only. Email verification and Twilio Verify recovery. The rest of that PR is out of this item.
  - pr: https://github.com/DuganLabs/public/pull/62
  - decision: Chief, 2026-12-05
- [done] R6 — Unified consumer identity
  - horizon: now
  - why: #63. Passkeys, Google and Apple OAuth, and linked providers on a consumer account decoupled from one workspace.
  - pr: https://github.com/DuganLabs/public/pull/63
  - decision: Chief, 2026-12-05

## Metrics

- [accepted] K1 — Lead signups
  - source: dl-leads D1, source=greenput (private.greenput.com/leads)
  - target: todo

## Links

- GreenPut platform (app, api, tenant sites): `apps/greenput-platform/workspace/docs/PRD.md`
