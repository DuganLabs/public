# F10 — Favicon ICO fallback per color scheme

- status: accepted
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

## Verification (T12, 2026-12-17, Mac mini)

Which file each browser picks, from window captures of the real tab strip. A local probe page used the production icon link tags with color-coded files (favicon.svg blue in light and cyan in dark, favicon-light.png green, favicon-dark.png magenta, favicon.ico red), and live https://duganlabs.com was captured in Chrome. The Mac mini screen was locked and Safari remote automation is off, so Safari itself could not be driven. Playwright WebKit 27.2 stood in for the WebKit engine, and its window draws Playwright's own icon, not the page favicon.

| Engine | Light | Dark |
|---|---|---|
| Chrome 159 | /favicon.ico (red probe icon) | /favicon.ico (red probe icon; live duganlabs.com tab showed the black flask on the dark tab strip) |
| Firefox (Playwright Nightly 159) | /favicon.svg, drawn in its light color (blue) | /favicon.svg, drawn in its light color (blue) although the page reported dark |
| WebKit 27.2 (Playwright; Safari not drivable) | not observable | not observable |

Chrome requests /favicon.ico, the matching media PNG and /favicon.svg, and shows the ICO. Firefox requests /favicon.svg and /apple-touch-icon.png, never the ICO.

Change: tools/brand/lib.mjs now draws favicon.ico in the neutral gray #7e7e7e (R = G = B, no branded color). WCAG contrast is 4.06:1 on #ffffff and 4.06:1 on #1f1f1f. All 11 apps/*/brand/favicon.ico and assets.generated.js were regenerated with pnpm brand:build; two runs gave identical SHA-256 hashes. The icon link tags are unchanged. The SVG and PNG favicons stay black in light and white in dark.

The Playwright observation raised a concern about a black mark on dark Firefox tabs. The subsequent native observations below supersede it.

Follow-up T729415 (2026-12-19, Tower on Windows): real Firefox Release 156.0.1 and Nightly 164.0a1 dark tab strips apply the SVG dark media query (colour-coded probe drew cyan; light mode drew blue), and live basenative.com favicon.svg drew a visible white mark on the dark Release tab strip. The earlier Playwright Nightly light-colour reading was not reproduced.

## Native Safari findings for T729415 on December 29, 2026

The [four hosted observations](https://github.com/DuganLabs/public/actions/runs/52560795771) used Safari 27.2 on disposable macOS 15 machines at 7c54e38f. The original BaseNative icon was visible on both the active and background tabs. In a separate clean run with the same link order, both tabs rendered the blue BN glyph. Only the light SVG contained that glyph and color. Safari also fetched the ICO and two PNG variants.

| Requested appearance | Observed appearance | Original mark | Color probe | Finding |
| --- | --- | --- | --- | --- |
| Light | Light | Visible on both tabs | Blue BN | Light SVG selected |
| Dark | Light | Visible on both tabs | Blue BN | Dark unavailable |

The reviewed light strip digests begin with `52003a41b996624c` for the original and `6dc5f2b219e28213` for the probe. The hosted setting was unavailable and both attempted changes were restored. T729415 records the investigation. The broader Mac mini screenshot matrix above stays unchecked, including Safari in an actual dark appearance.
