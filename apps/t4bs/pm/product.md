# T4BS — product

## Vision

One subject. One phrase. No mercy. A daily phrase puzzle with poker mechanics. Pick a category, solve the hidden phrase, and stake your lives tile by tile.

## Personas

- **Owner**: Runs T4BS; wants to see what's shipping and decide what's next from private.t4bs.com/owner/pm.
- **Player**: Plays the daily phrase puzzle: pick a category, solve the hidden phrase, stake lives tile by tile.
- **Visitor**: Finds t4bs.com, wants to know what T4BS is, and can leave an email to hear more.

## Roadmap

- [done] R1 — Standard landing on t4bs.com (libs/coming-soon)
  - horizon: now
  - why: Every DuganLabs domain shares one landing, lead form and privacy page.
- [accepted] R2 — Owner area only on private.t4bs.com behind the shared passkey login
  - horizon: now
  - why: private.t4bs.com is still a separate app; the apex /app owner hub moves to private.* when they merge.
- [accepted] R3 — Product board and feature briefs at private.t4bs.com/owner/pm (libs/pm)
  - horizon: now
  - why: One kanban + brief system per app, run by product- and project-manager agents through PRs. /pm lives at /owner/pm on private.t4bs.com under the shared /owner* hub (CHI-29).
  - decision: Chief, 2026-12-05
- [accepted] R4 — Landing copy is "T4BS. A game. Sign in and play."
  - horizon: now
  - why: Use the brand-sheet line on the t4bs.com landing and drop the v1 pitch (shared lives, unlimited free play, all-in shove).
  - decision: Chief, 2026-12-05

## Metrics

- [accepted] K1 — Lead signups
  - source: dl-leads D1, source=t4bs (private.t4bs.com/leads)
  - target: todo

## Links

- Intended game: the `apps/t4bs-game` deployment (Pages project `t4bs`, production https://private.t4bs.com, `apps/t4bs-game/deploy.json`). The `apps/t4bs` Worker is the public landing at https://t4bs.com.
- Spec: `apps/t4bs-game/docs/PRD.md`
- decision: Chief, 2026-12-05
