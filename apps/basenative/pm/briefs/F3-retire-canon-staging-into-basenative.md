# F3 — Retire Canon Staging into BaseNative

- status: done
- owner: tpm
- tier: 0
- worker: CAO +1
- cards: T4
- prs: https://github.com/DuganLabs/public/pull/79, https://github.com/DuganLabs/public/pull/83

## Problem

Canon Staging was a second design-system site next to BaseNative, with overlapping rules and its own staging deploy.

## Users

Developers using BaseNative, and the owner, who wants one design system.

## Outcome

Anything worth keeping from Canon lives in BaseNative, and Canon Staging is gone.

## Scope

In: port the one missing rule; remove the conflict markers merged in #75.
Out: Canon-only pages (Entries, Editions, Specimen Book).

## Acceptance criteria

- [x] ds-lint DS010 flags a Unicode glyph used as an icon
- [x] Tag dismiss and combobox toggle use SVG icons
- [x] The 24 files with committed conflict markers are restored

## Metrics

none

## Links

- https://github.com/DuganLabs/public/pull/79
- https://github.com/DuganLabs/public/pull/83
