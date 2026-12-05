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
- [accepted] R3 — Product + project board at private.greenput.com/pm (libs/pm)
  - horizon: now
  - why: One PM model per app, run by product- and project-manager agents through PRs.

## Specs

- [accepted] S1 — GreenPut platform (app, api, tenant sites)
  - doc: apps/greenput-platform/workspace/docs/PRD.md

## Metrics

- [accepted] K1 — Lead signups
  - source: dl-leads D1, source=greenput (private.greenput.com/leads)
  - target: todo
