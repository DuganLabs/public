# F11 — deriveTheme contrast for the Private pill and status chips (closes the eight /pm Review cards)

- status: accepted
- owner: tpm
- tier: 0
- worker: CDO +1
- epic: E6
- cards: T15
- priority: P1
- size: S
- source: CDO QA of the /pm boards, relayed by SEM, 2026-12-14

## Problem

The CDO's QA of the private /pm boards found that the only failure is contrast: the Private pill and the status chips measure 3.87-4.23:1, below 4.5:1 for text. It fails on the eight /pm cards in Review: boxsized/T3, hipowerinc/T5, theduganhouse/T3, pendingbusiness/T3, t4bs/T3, visitnorthwood/T4, warrendugan/T3 and warrenmd/T3. The colors come from the shared theme, `deriveTheme` in `libs/basenative/src/brand.js`, so one shared fix clears all eight.

## Users

The owner, reading the /pm boards on each private host; SEM, who closes the eight Review cards; the CDO, who re-runs QA.

## Outcome

Pill and chip text on every private /pm board is at least 4.5:1 in light and dark, and the eight /pm Review cards can close.

## Scope

In: one shared fix in `deriveTheme` in `libs/basenative/src/brand.js`. The CDO has a diff ready, and it matches the basenative F6 design ACs.
Out: the F6 fill and `accent-strong` work itself (basenative F6: basenative T10, boxsized T5, hipowerinc T7, theduganhouse T5), and any per-site override.
Sequencing: the F6 contrast cards change the same file, so this card and those land together or one after the other, never as conflicting parallel edits.
Rank: second in the cross-app Ready order, right after duganlabs/T57, because the diff is ready and it unblocks eight cards.
Tier 0: the diff exists and the change is a token adjustment with a measured check.

## Acceptance criteria

- [ ] Chip and pill text is at least 4.5:1 in light and dark on all eight private /pm boards (boxsized, hipowerinc, theduganhouse, pendingbusiness, t4bs, visitnorthwood, warrendugan, warrenmd).
- [ ] The fix follows the F6 design ACs: only OKLCH lightness changes, the hue stays fixed, and chroma is clamped to the sRGB gamut. No hand-picked hexes.
- [ ] Design AC 3, brand fidelity, measured against the Dec 5 sheet hex (from F6): the adjusted fill is within ΔE2000 10, the `accent-strong` text is within ΔE2000 15, and in both cases the OKLCH hue stays within ±5°. The PR includes a before/after swatch sheet generated from the brand block (tools/brand), and the CDO signs off on it. CDO amendment, Dec 14, 7:36 PM: the ΔE2000 limit is waived for any brand/scheme pair whose Dec 5 sheet hex itself fails 4.5:1. In 7 brand/scheme pairs, reaching 4.5:1 pushes ΔE past 15 even with OKLCH lightness-only stepping (CDO QA recheck, Dec 14, 2026). OKLCH hue within ±5° stays the hard gate. The fill limit of ΔE2000 10 still applies wherever it is achievable.
- [ ] The CDO re-runs QA on the eight boards and signs off.
- [ ] After that sign-off, SEM can close the eight Review cards: boxsized/T3, hipowerinc/T5, theduganhouse/T3, pendingbusiness/T3, t4bs/T3, visitnorthwood/T4, warrendugan/T3 and warrenmd/T3.
- [ ] The F6 brand contrast tests still pass, and the change lands together with or in sequence with the F6 contrast cards (boxsized/T5, hipowerinc/T7, theduganhouse/T5).

## Metrics

Private /pm boards where the Private pill or status chips are below 4.5:1: 8 today; target 0.

## Links

- libs/basenative/src/brand.js (deriveTheme)
- basenative F6 (design ACs 1-5)
