# F1 — Dec 5 brand sheet

- status: done
- owner: tpm
- tier: 0
- worker: CDO +1
- roadmap: R1
- epic: E2
- cards: T1
- prs: https://github.com/DuganLabs/public/pull/84

## Problem

GreenPut shipped on the generic coming-soon look with a letter tile instead of its own brand.

## Users

Visitors to greenput.com, and the owner, who wants every DuganLabs site to look like its own product.

## Outcome

greenput.com carries the brand from the owner's Dec 5 brand sheet everywhere the site shows up: page, tab, share card and home-screen icon.

## Scope

In: meta description, primary color in light and dark, Open Graph card, favicon and touch icon, logo mark.
Out: per-page OG titles (epic E4), new page copy.

## Acceptance criteria

- [x] Meta description reads "GreenPut runs the workflow engines that turn small-business leads into revenue."
- [x] Primary color is deep green with a mint accent, with light and dark variants that pass the contrast checks in libs/coming-soon
- [x] Open Graph card and favicon are generated from the brand (tools/brand/build.mjs)
- [x] The logo mark (GP monogram) replaces the letter tile

## Metrics

Lighthouse on production after deploy (tools/audit/post-deploy.sh).

## Links

- Brand config: `apps/greenput/content.json` (brand)
- https://github.com/DuganLabs/public/pull/84
