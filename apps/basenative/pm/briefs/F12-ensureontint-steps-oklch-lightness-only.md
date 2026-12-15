# F12 — ensureOnTint steps OKLCH lightness only (hue within ±5°, closes warrendugan/T3 and T15)

- status: accepted
- owner: tpm
- tier: 0
- worker: CDO +1
- epic: E6
- cards: T16
- priority: P1
- size: S
- after: T15
- source: CDO QA recheck, Dec 14, 2026, relayed by SEM

## Problem

The CDO's re-QA after #218 found warrendugan/T3 failing brand fidelity: in dark mode the accent-strong hue drifts 7.96° in OKLCH, over the ±5° gate. `ensureOnTint` in `libs/basenative/src/brand.js` steps HSL lightness, and for this brand that shifts the OKLCH hue. SEM reopened basenative/T15 to Review because of it.

## Users

Visitors and the owner on warrendugan and the other brands; SEM, who closes warrendugan/T3 and basenative/T15; the CDO, who re-runs QA.

## Outcome

Every brand keeps its hue when accent-strong is adjusted, text on the tint stays at least 4.5:1, and warrendugan/T3 and basenative/T15 can close.

## Scope

In: `ensureOnTint` in `libs/basenative/src/brand.js` changes only OKLCH L; hue stays fixed and chroma is clamped to the sRGB gamut. The CDO has a local prototype that holds hue within 0.6° at a minimum of 4.50:1.
Out: the fill contrast work (basenative F6) and per-site overrides.

## Acceptance criteria

- [ ] Every brand/scheme pair in the CDO's QA set has OKLCH hue within ±5° of the Dec 5 sheet hex.
- [ ] Text on the tint is at least 4.50:1.
- [ ] The amended F6/F11 AC3 applies (CDO amendment, Dec 14, 7:36 PM).
- [ ] The CDO re-runs QA and signs off.
- [ ] A unit test asserts hue drift is 5° or less for all 11 brand blocks, in light and dark.

## Metrics

Brand/scheme pairs with OKLCH hue drift over 5°: 1 today (warrendugan dark, 7.96°); target 0.

## Links

- libs/basenative/src/brand.js (ensureOnTint)
- basenative F11, F6
