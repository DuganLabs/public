# F4 — Private PendingBusiness and T4BS brand shell

- status: accepted
- owner: tpm
- tier: 0
- worker: CDO +1
- epic: E6
- cards: T6
- priority: P1
- size: M
- lane: sem
- source: CDO design audit, 2026-12-05

## Problem

The two owner surfaces that are separate apps do not follow the brand system. The Dec 5 audit found them always dark, with old fixed-color favicons (no `prefers-color-scheme`), `/favicon.ico` 404, an SVG apple-touch icon (iOS ignores it), a single theme-color, and an old OG card. `private.t4bs.com/login` 404s because sign-in is an in-app modal. The PendingBusiness login has an unlabelled username input. The T4BS game overflows horizontally at 375 px (the audit measured scroll width 386). PR #100 mounted the shared owner hub at `/owner` and left each app's own chrome in place. Unifying the session is pendingbusiness/F5, sequenced after the signup cards T5 on both boards.

## Users

Owner, on private.pendingbusiness.com. The T4BS player, on private.t4bs.com.

## Outcome

Both private hosts use the domain's mono favicon, light and dark theme-color, and branded OG card, with no horizontal scroll at 375, 768, or 1280. Inputs are labelled. Gates stay as they are.

## Scope

In: the private PendingBusiness app (`apps/pendingbusiness-app`) and the T4BS game (`apps/t4bs-game`) brand shell. Cross-link: t4bs/T6.
Out: replacing `pb_auth` or the T4BS modal with the shared passkey session (pendingbusiness/F5). The apex signup copy (pendingbusiness/F3, t4bs/F3).

## Acceptance criteria

- [ ] Mono favicon (black in light, white in dark, transparent) from `apps/<d>/brand/favicon.svg`, plus PNG fallbacks, `/favicon.ico` 200, and a 180x180 PNG apple-touch icon, on both hosts.
- [ ] Light and dark theme-color pair per brand. The product respects `prefers-color-scheme`. T4BS may keep a dark game board, and may not keep a dark-only shell without a stated reason.
- [ ] The OG image is the branded 1200x630 card from `apps/<d>/brand/`.
- [ ] No horizontal scroll at 375, 768, or 1280. T4BS fixes the overflow the audit measured at 375 px. Screenshots in light and dark are attached.
- [ ] `/login` exists on both or redirects to `/owner/login` (PR #100). Every input is labelled. Contrast pairs are recomputed and are at least 4.5:1 for text and 3:1 for UI.
- [ ] Gates are unchanged. After deploy, the rendered pages are read, not the merge status.

## Metrics

none

## Links

- https://github.com/DuganLabs/public/pull/100
- `apps/pendingbusiness-app/workspace/worker/src/index.ts`
- `apps/t4bs-game/src/components/auth-modal.js`
- `apps/t4bs-game/src/bn/route-table.js`
- Cross-link: t4bs/T6
- Session unification: pendingbusiness/F5
