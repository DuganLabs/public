# F11 — Per-page branded OG cards

- status: proposed
- owner: tpm
- tier: 0
- worker: CDO +1
- epic: E6
- cards: T13
- priority: P3
- size: M
- lane: sem
- source: CDO design audit, 2026-12-05

## Problem

Only `/` and `/privacy` have OG cards. The brand sheet asks for per-page titles on a branded template. Epic E4 already tracks that gap. This brief is the design-baseline filing of the same work, so the Dec 5 audit items stay on one epic. Duganlabs ids F4 through F9 and T6 through T11 are reserved by the open PM platform phase 2 pull request.

## Users

Visitor, when a page is shared. Owner.

## Outcome

Every indexable page on all 11 sites has its own 1200x630 OG image from the branded template. Login and owner pages stay noindex.

## Scope

In: per-page `og:image` generation for the 11 coming-soon sites. Continues epic E4.
Out: login and owner pages (they stay noindex). A second card system.

## Acceptance criteria

- [ ] Every indexable page on all 11 sites has `og:image` as a 1200x630 PNG under 300 KB, generated from the template with its own title. Login and owner pages stay noindex.
- [ ] Title and description text is outlined from Inter, with no font dependency at render time. Contrast of that text on the card surface is at least 4.5:1. Truncation uses an ellipsis and does not clip.
- [ ] Screenshots of three sample cards per brand are attached.

## Metrics

none

## Links

- Epic E4 in `pm/EPICS.md`
- `libs/coming-soon/src/render.js` (`ogPath`)
- `tools/brand/`
