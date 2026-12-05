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

WarrenMD shipped on the generic coming-soon look with a letter tile instead of its own brand.

## Users

Visitors to warrenmd.com, and the owner, who wants every DuganLabs site to look like its own product.

## Outcome

warrenmd.com carries the brand from the owner's Dec 5 brand sheet everywhere the site shows up: page, tab, share card and home-screen icon.

## Scope

In: meta description, primary color in light and dark, Open Graph card, favicon and touch icon, logo mark.
Out: per-page OG titles (epic E4), new page copy.

## Acceptance criteria

- [x] Meta description reads "WarrenMD, named for the sunken town of Warren, Maryland. Games, builds and side quests."
- [x] Primary color is reservoir blue, with light and dark variants that pass the contrast checks in libs/coming-soon
- [x] Open Graph card and favicon are generated from the brand (tools/brand/build.mjs)
- [x] The logo mark (waterline / sunken-town) replaces the letter tile

## Metrics

Lighthouse on production after deploy (tools/audit/post-deploy.sh).

## Links

- Brand config: `apps/warrenmd/content.json` (brand)
- https://github.com/DuganLabs/public/pull/84
