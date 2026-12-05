# F6 — Light-mode brand fill contrast

- status: proposed
- owner: tpm
- tier: 0
- worker: CDO +1
- epic: E6
- cards: T10
- priority: P2
- size: S
- lane: sem
- source: CDO design audit, 2026-12-05

## Problem

The Dec 5 audit measured light-mode primary fills against `#fbfbfa`: HiPowerInc `#ffe600` at 1.22:1, BaseNative `#f5c518` at 1.57:1, BoxSized `#c19a6b` at 2.50:1, TheDuganHouse `#7d9a7e` at 2.98:1. Labels pass (7.5:1 to 15:1), so this is visibility and WCAG 1.4.11 hardening, not an outright AA text failure. The same audit found `accent-strong` text on bg only 4.52:1 to 4.64:1 on BoxSized, TheDuganHouse, BaseNative, and HiPowerInc.

## Users

Visitor, in light mode, on basenative.com, hipowerinc.com, boxsized.com, and theduganhouse.com.

## Outcome

A filled primary control is visible against the page in both schemes, on all 11 brands, and `accent-strong` text keeps headroom above 4.5:1.

## Scope

In: `deriveTheme` in `libs/coming-soon/src/brand.js`, the button and field rules in `styles.js`, and `libs/coming-soon/test/brand.test.mjs`. Cross-links on the hipowerinc, boxsized, and theduganhouse boards.
Out: a new brand hue. The Dec 5 sheet color stays recognisable.

## Acceptance criteria

- [ ] A rule in `deriveTheme` and `brand.test.mjs`: a filled primary is at least 3:1 against the page in each scheme, or it has a 1 px border or inset ring at at least 3:1. The test fails otherwise, for all 11 brands, light and dark.
- [ ] `accent-strong` text is at least 4.5:1 on bg and surface, with at least 0.1 headroom. Nudge darker and keep the brand hue.
- [ ] The brand color stays recognisably the Dec 5 sheet color. The CDO compares before and after at 1280, light.
- [ ] Light and dark screenshots of the four sites are attached.

## Metrics

`libs/coming-soon/test/brand.test.mjs`.

## Links

- `libs/coming-soon/src/brand.js`
- `libs/coming-soon/src/styles.js`
- Cross-links: hipowerinc/T7, boxsized/T5, theduganhouse/T5
