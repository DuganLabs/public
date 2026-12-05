# F10 — Favicon ICO fallback per color scheme

- status: proposed
- owner: tpm
- tier: 0
- worker: CDO +1
- epic: E6
- cards: T12
- priority: P2
- size: S
- lane: sem
- source: CDO design audit, 2026-12-05

## Problem

`/favicon.ico` is a black mark only. A browser that picks the ICO, or ignores `media` on `rel=icon`, shows an invisible icon on a dark tab strip. The Dec 5 audit checked the files and the link tags on main and could not test Safari or Firefox tab rendering. Duganlabs ids F4 through F9 and T6 through T11 are reserved by the open PM platform phase 2 pull request, so this brief starts at F10.

## Users

Visitor, on a dark tab strip. Owner.

## Outcome

Every browser the owner uses shows a visible mono favicon in light and dark, on the apex and on `private.<d>`, with no branded color in the favicon.

## Scope

In: `tools/brand/lib.mjs`, `apps/*/brand/favicon.ico`, and the link tags from `libs/coming-soon/src/site.js`, only if a real browser shows a black icon on dark.
Out: a new favicon drawing. Logo marks at 16 px are warrenmd/F3.

## Acceptance criteria

- [ ] Real tab rendering is checked in Chrome, Safari, and Firefox, light and dark, on the Mac mini, with screenshots. The brief records which file each browser picks.
- [ ] If any browser shows a black icon on dark, the ICO becomes a mid-contrast neutral (at least 3:1 on both `#fff` and `#1f1f1f`) or the link tags are reordered. No branded color in favicons.
- [ ] `brand:build` output is byte-deterministic, the hash test passes, and the apex and `private.<d>` serve the same files.

## Metrics

none

## Links

- `tools/brand/lib.mjs`
- `libs/coming-soon/src/site.js`
- https://github.com/DuganLabs/public/pull/98
