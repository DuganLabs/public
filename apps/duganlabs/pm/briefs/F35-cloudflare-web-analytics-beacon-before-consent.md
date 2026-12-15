# F35 — Cloudflare Web Analytics beacon before consent: gate it, or confirm it is cookieless and document that

- status: accepted
- owner: tpm
- tier: 1
- worker: CAO +1
- epic: E8
- cards: T63
- priority: P1
- size: S
- source: CDO flag, Chief 2026-12-14

## Problem

The Cloudflare Web Analytics beacon loads on public apex pages of every site that carries an `analyticsToken` in content.json, with no consent check (`libs/basenative/src/site.js`, which sets `analytics = !ownerHost && !!c.analyticsToken`; the tag is `beaconTag` in `libs/basenative/src/render.js`). Eight sites carry an `analyticsToken`: basenative, duganlabs, hipowerinc, pendingbusiness, t4bs, visitnorthwood, warrendugan and warrenmd. The privacy page says "We use Cloudflare Web Analytics to count visits. It does not use cookies or track you across sites." (`render.js`), but the repo cites no source for that claim. The consent platform (F17) does not exist yet, so nothing gates the beacon today.

## Users

Visitors to the 8 sites; the owner, who answers for consent compliance; CAO, who builds the F17 consent platform.

## Outcome

Either the beacon loads only after an analytics consent choice, or the repo documents, with cited sources, that the beacon is cookieless and that the consent requirement does not apply to it. F17 then follows the same answer.

## Scope

In: check what the beacon stores or reads on the visitor's device and what it sends, using Cloudflare's published documentation as the source; decide between the two routes; if gating, add the consent check in `libs/basenative` (BaseNative owns the beacon) without breaking the signup form or the CSP; if documenting, add the sources to the privacy-page claim and to the runbook or docs.
Out: building the consent banner (F17); other analytics or Google tags; changing which sites carry an `analyticsToken`.
Tier 1: a small check and a small change or doc.

## Acceptance criteria

- [ ] The PR states which route was taken and why.
- [ ] Route A (gate): a test shows the beacon script is absent from the HTML before an analytics consent choice and after a reject, on each of the 8 sites, and present after an analytics accept. Until F17 exists, the check reads the consent state F17 will write, or the beacon stays off.
- [ ] Route B (document): the privacy-page claim and a docs page cite the Cloudflare documentation (URL and the quoted sentence) showing the beacon sets and reads no cookie or other device storage, and the PR records that the consent requirement does not apply to it.
- [ ] The F17 acceptance criterion and design AC on the beacon are updated to match the route taken, or left as they are if route A was taken.
- [ ] The signup form, Turnstile and the CSP keep working; `apex-signup.test.mjs` and the Signup synthetic stay green.
- [ ] No secrets or personal data in the PR.

## Metrics

Sites where the beacon loads before consent: 8 today; target 0, or 8 documented as cookieless with sources.

## Links

- libs/basenative/src/site.js, libs/basenative/src/render.js, libs/basenative/src/headers.js
- duganlabs F17 (T19)
