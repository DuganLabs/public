# F1 — Dec 5 brand sheet

- status: review
- owner: product-manager
- roadmap: R1
- epic: E2
- cards: T1, T2
- prs: https://github.com/DuganLabs/public/pull/84, https://github.com/DuganLabs/public/pull/89

## Problem

VisitNorthwood shipped on the generic coming-soon look with a letter tile instead of its own brand.

## Users

Visitors to visitnorthwood.com, and the owner, who wants every DuganLabs site to look like its own product.

## Outcome

visitnorthwood.com carries the brand from the owner's Dec 5 brand sheet everywhere the site shows up: page, tab, share card and home-screen icon.

## Scope

In: meta description, primary color in light and dark, Open Graph card, favicon and touch icon, logo mark.
Out: per-page OG titles (epic E4), new page copy.

## Acceptance criteria

- [x] Meta description reads "VisitNorthwood: local businesses, events and what's happening in Northwood."
- [x] Primary color is pine green, with light and dark variants that pass the contrast checks in libs/coming-soon
- [x] Open Graph card and favicon are generated from the brand (tools/brand/build.mjs)
- [ ] The logo mark (eucalyptus tree abstracted into a true-north arrow) replaces the letter tile (open: the drafted mark reads as a leaf, not a eucalyptus north arrow)

## Metrics

Lighthouse on production after deploy (tools/audit/post-deploy.sh).

## Links

- Brand config: `apps/visitnorthwood/content.json` (brand)
- https://github.com/DuganLabs/public/pull/84
- https://github.com/DuganLabs/public/pull/89
