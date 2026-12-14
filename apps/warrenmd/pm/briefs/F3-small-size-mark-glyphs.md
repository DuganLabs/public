# F3 — Small-size mark glyphs for VisitNorthwood, HiPowerInc and WarrenMD

- status: review
- tier: 0
- worker: CDO +1
- owner: tpm
- epic: E2
- priority: P2
- cards: T5
- prs: https://github.com/DuganLabs/public/pull/113

## Problem

The Dec 5 marks are first drafts. At favicon and tab size (16 to 24 px) three of them fail: VisitNorthwood reads as a palm tree instead of a true-north arrow, HiPowerInc's bolt cuts the H and is unclear at 16 px, and WarrenMD's waterline-and-houses is illegible at 16 px. Chief decided (Dec 5, 2026, no Warren decision needed): keep the full marks for 32 px and up, and add simplified small-size glyphs for 16 to 24 px.

## Users

Visitors with a browser tab open on visitnorthwood.com, hipowerinc.com or warrenmd.com; the owner reviewing the brand.

## Outcome

Each of the three marks carries an optional `small` glyph (16 grid, pixel-snapped, at most 2 shapes). `pnpm brand:build` uses it for the favicon (SVG, light and dark PNG fallbacks, ICO with a 16 px entry). Header marks, lockups, the apple-touch-icon and OG cards keep the full mark.

## Scope

In: `small` glyph field in `libs/coming-soon/src/marks/<key>.js`, `small` glyph support in `libs/coming-soon/src/logo.js` and `tools/brand/lib.mjs`, the three glyphs, regenerated `apps/{visitnorthwood,hipowerinc,warrenmd}/brand/` output, `tools/brand/small-marks.mjs` (before and after sheet), tests, `standards/coming-soon.md`.
Out: any change to marks at 32 px and up, to the other eight sites, to brand colors, or to the apple-touch-icon.

Glyphs: VisitNorthwood is one notched arrowhead (true north). HiPowerInc is the bolt alone, bold. WarrenMD is a roof above one waterline (the sunken town in two shapes).

Before and after sheet (current mark at 16/24/32, new glyph at 16/24, full mark at 32+, light and dark tab strips): `/workspace/state/branding/shots/small-marks.png` on the box. Regenerate with `node tools/brand/small-marks.mjs [out.png]` (not committed, like `preview.mjs`).

## Acceptance criteria

- [x] Each glyph is legible at 16 px on a white and on a #1f1f1f tab strip (sheet reviewed by the CDO).
- [x] The favicon switches white in dark mode and black in light mode through `prefers-color-scheme`, as in PR #98; transparent, no brand color.
- [x] Marks at 32 px and up are unchanged: header tile, lockups, apple-touch-icon and OG output for all 11 sites are byte-identical to main.
- [x] `pnpm brand:build` output is committed and only the three apps' favicon files and `assets.generated.js` change; the hashes test passes.
- [x] Light and dark screenshots of the tab favicon on each of the three live domains are attached to the PR or verified live after deploy.
- [x] Glyph rules are tested: 16 grid, integer coordinates, at most 2 shapes, no text or fonts.

#113 ships the glyphs, the favicon wiring, the committed brand output for the three apps, and the glyph tests in `libs/coming-soon/test/brand.test.mjs` (16 grid, pixel-snapped coordinates, at most 2 shapes, no text or fonts; full mark and tile stay off the small glyph; the hash test is the committed-assets test in that file). The PR states a clean rebuild left header tiles, lockups, apple-touch-icon, and OG output byte-identical, and the diff touches only those three apps' favicon files and `assets.generated.js` in `brand/`. Left unchecked: the PR records an eye check, not a CDO review of the sheet, and it says live tab rendering was not verified. Status stays `review`, not `done`. A done brief needs every criterion checked (`libs/pm/src/model.js`). The board card is in Done because the implementation merged.

## Metrics

none

## Links

- `/workspace/design-audit/baseline.md` (box), B4 in `/workspace/design-audit/tpm-briefs.md` (box)
- https://github.com/DuganLabs/public/pull/98 (mono favicons)
- https://github.com/DuganLabs/public/pull/113
- CDO review passed 2026-12-14. Safari and Firefox tab rendering was emulated only; that's tracked in basenative F10/B5.
