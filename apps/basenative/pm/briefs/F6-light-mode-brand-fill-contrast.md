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

- [ ] A rule in `deriveTheme` and `brand.test.mjs`: a filled primary is at least 3:1 against the page in each scheme, or it has a 1 px border or inset ring at at least 3:1. The test fails otherwise, for all 11 brands, light and dark. (Refined by design AC 1 below.)
- [ ] `accent-strong` text is at least 4.5:1 on bg and surface, with at least 0.1 headroom. Nudge darker and keep the brand hue. (Refined by design AC 2 below.)
- [ ] The brand color stays recognisably the Dec 5 sheet color. The CDO compares before and after at 1280, light. (Refined by design AC 3 below.)
- [ ] Light and dark screenshots of the four sites are attached. (Refined by design AC 4 below.)

### Design ACs (CDO, Dec 14, 2026)

- [ ] Design AC 1, fill first: a filled primary reaches at least 3:1 against the page background in both light and dark (WCAG 1.4.11). A 1px border or inset ring at 3:1 or better is allowed only where darkening the fill would break brand recognition under design AC 3. The PR names each brand that uses the ring fallback. Label text on the fill is always at least 4.5:1.
- [ ] Design AC 2: `accent-strong` text is at least 4.5:1 on both bg and surface in each scheme, with a target of 4.6. It is reached by adjusting only OKLCH lightness, keeping the hue fixed and clamping chroma to the sRGB gamut. No hand-picked hexes.
- [ ] Design AC 3, brand fidelity, measured against the Dec 5 sheet hex: the adjusted fill is within ΔE2000 10, the `accent-strong` text is within ΔE2000 15, and in both cases the OKLCH hue stays within ±5°. The PR includes a before/after swatch sheet generated from the brand block (tools/brand), and the CDO signs off on it. CDO amendment, Dec 14, 7:36 PM: the ΔE2000 limit is waived for any brand/scheme pair whose Dec 5 sheet hex itself fails 4.5:1. In 7 brand/scheme pairs, reaching 4.5:1 pushes ΔE past 15 even with OKLCH lightness-only stepping (CDO QA recheck, Dec 14, 2026). OKLCH hue within ±5° stays the hard gate. The fill limit of ΔE2000 10 still applies wherever it is achievable.
- [ ] Design AC 4, screenshots: basenative, hipowerinc, boxsized and theduganhouse, in light and dark, at 375 and 1280; the primary button in its default, hover, focus-visible and disabled states; one 1280 light regression shot of each of the other 7 apexes, since this is a shared token; and the swatch sheet from design AC 3.
- [ ] Design AC 5: the standard design ACs 1-10 in `libs/pm/templates/brief.md` apply. Any that do not apply are marked N/A with a one-line reason (for example, new copy does not apply here).

## Metrics

`libs/coming-soon/test/brand.test.mjs`.

## Links

- `libs/coming-soon/src/brand.js`
- `libs/coming-soon/src/styles.js`
- Cross-links: hipowerinc/T7, boxsized/T5, theduganhouse/T5
