# VisitNorthwood — product

## Vision

Local businesses and events in Northwood. A local blog shining a light on the shops, people, and happenings around town.

## Personas

- **Owner**: Runs VisitNorthwood; wants to see what's shipping and decide what's next from private.visitnorthwood.com/pm.
- **Local reader**: Wants to know about the shops, people and happenings around Northwood.
- **Visitor**: Finds visitnorthwood.com, wants to know what VisitNorthwood is, and can leave an email to hear more.

## Roadmap

- [done] R1 — Standard landing on visitnorthwood.com (libs/coming-soon)
  - horizon: now
  - why: Every DuganLabs domain shares one landing, lead form and privacy page.
- [done] R2 — Owner area only on private.visitnorthwood.com behind the shared passkey login
  - horizon: now
  - why: Replaced Cloudflare Access; nothing private lives on the apex.
  - pr: https://github.com/DuganLabs/public/pull/86
- [accepted] R3 — Product board and feature briefs at private.visitnorthwood.com/pm (libs/pm)
  - horizon: now
  - why: One kanban + brief system per app, run by product- and project-manager agents through PRs.

## Metrics

- [accepted] K1 — Lead signups
  - source: dl-leads D1, source=visitnorthwood (private.visitnorthwood.com/leads)
  - target: todo
