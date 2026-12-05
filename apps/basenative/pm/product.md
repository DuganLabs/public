# BaseNative — product

## Vision

Apple-grade design, all in code. An open-source design system kit: 52 accessible components on native HTML elements, in light and dark.

## Personas

- **Owner**: Runs BaseNative; wants to see what's shipping and decide what's next from private.basenative.com/pm.
- **Developer**: Builds web UIs and wants accessible components on native HTML, in light and dark, without lock-in.
- **Visitor**: Finds basenative.com, wants to know what BaseNative is, and can leave an email to hear more.

## Roadmap

- [done] R1 — Standard landing on basenative.com (libs/coming-soon)
  - horizon: now
  - why: Every DuganLabs domain shares one landing, lead form and privacy page.
- [done] R2 — Owner area only on private.basenative.com behind the shared passkey login
  - horizon: now
  - why: Replaced Cloudflare Access; nothing private lives on the apex.
  - pr: https://github.com/DuganLabs/public/pull/86
- [done] R3 — Product board and feature briefs at private.basenative.com/pm (libs/pm)
  - horizon: now
  - why: One kanban + brief system per app, run by TPM and SEM agents through PRs.
  - pr: https://github.com/DuganLabs/public/pull/91
- [done] R4 — Packages publish to the public npm registry
  - horizon: now
  - why: docs/releasing.md + #68. Every public package publishes to the public npm registry; #68 moved the last @basenative consumer off GitHub Packages.
  - pr: https://github.com/DuganLabs/public/pull/68
  - decision: Chief, 2026-12-05

## Specs

- [accepted] S1 — BaseNative framework (governing PRD)
  - doc: apps/basenative-framework/workspace/docs/PRD.md
  - decision: Chief, 2026-12-05

## Metrics

- [accepted] K1 — Lead signups
  - source: dl-leads D1, source=basenative (private.basenative.com/leads)
  - target: todo

## Links

- BaseNative framework (packages, docs site): `apps/basenative-framework/workspace/docs/PRD.md`
