# F8 — Private PendingBusiness shell follows the pendingbusiness brand block

- status: accepted
- owner: tpm
- tier: 0
- worker: CDO +1
- epic: E6
- cards: T10
- priority: P2
- size: S
- after: T6
- source: CDO QA of pendingbusiness/T6, relayed by SEM, 2026-12-14

## Problem

The private PendingBusiness shell does not follow the pendingbusiness brand block. The CDO decided it should: primary #475569, and theme-color #475569 in light and #1b1f25 in dark. That change is outside the scope of pendingbusiness/T6 (brief F4), so it is a follow-up.

## Users

The owner, on private.pendingbusiness.com.

## Outcome

The private shell uses the pendingbusiness brand block colors in light and dark.

## Scope

In: the private PendingBusiness app shell (`apps/pendingbusiness-app`): primary color and the light and dark theme-color.
Out: the skip link and canonical fixes, which SEM keeps inside pendingbusiness/T6. The T4BS private shell.

## Acceptance criteria

- [ ] Starts after pendingbusiness/T6.
- [ ] The private shell's primary color is #475569, from the pendingbusiness brand block (`apps/pendingbusiness/content.json`).
- [ ] theme-color is #475569 in light and #1b1f25 in dark.
- [ ] Text and UI contrast stay at least 4.5:1 for text and 3:1 for UI, and screenshots at 375 and 1280, light and dark, are attached.

### Design ACs (CDO decision, Dec 14, 2026)

- [ ] The private shell follows the pendingbusiness brand block, with primary #475569 and theme-color #475569 light / #1b1f25 dark.

## Metrics

none

## Links

- apps/pendingbusiness/content.json (brand block)
- pendingbusiness F4 (T6)
