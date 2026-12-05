# F16 — Usage tracking that needs connecting

- status: proposed
- owner: tpm
- tier: 0
- worker: CIO +1
- roadmap: R4
- epic: E7
- cards: T18
- prs: 
- source: Owner request, 2026-12-05

## Problem

Several meters the cost tickets rely on are still disconnected. The Nov 26 to Dec 5 OpenRouter dollars are list-price estimates because Hermes logged `actual_cost_usd` as 0. Mini Hermes usage, a daily Grok Bot snapshot series, GitHub private Actions minutes after Nov 26, and Nx Cloud credit use were not read in this pass. The CIO plan (section 4) lists what to connect, using read-only access and no new paid tools.

## Users

The CIO, who owns usage management. Chief, who already takes some of the Grok Bot readings. The owner, who should see real dollars and minutes rather than gaps labeled unknown.

## Outcome

Each missing meter has a named, read-only source and a cadence. After they are connected, F12 and F15 can replace unknown and estimated cells with measured ones, through a later PR.

## Scope

In: the five connections in the CIO plan section 4, plus per-agent attribution for group chats.
Out: approving or spending an OpenRouter budget (declined Dec 5, 2026). Building a new paid dashboard. Writing secret values into this repo.

## Acceptance criteria

- [ ] The connection table below lists each meter, the intended read-only source, cadence, and current status.
- [ ] Secrets stay in Doppler; this brief names only secret *names* and APIs, never values.
- [ ] Until a meter is connected, the related cell in F12 or F15 stays unknown or is labeled as a list-price estimate.

## Metrics

Once connected: real OpenRouter dollars from the key API (not list-price estimates), a daily weekly-pool percent series, Mini Hermes token totals, private-repo Actions minutes after Nov 26, and Nx Cloud credits used in the current month.

## Links

- CIO usage plan, Dec 5, 2026, section 4
- CIO `requests/readonly-commands.md`

### What needs connecting

No new paid tools. Read-only. Secrets stay in Doppler.

| Meter | Intended source | Cadence | Status as of Dec 5, 2026 |
|---|---|---|---|
| OpenRouter key usage and credits | OpenRouter `/api/v1/key` and `/api/v1/credits`, run via `doppler run` | Daily, on the Mini | Not connected in this pass. Needed to replace list-price estimates (F15) with real dollars. Only useful if a budget is later approved; there is no OpenRouter budget now. |
| Hermes usage from the Mini | The same aggregate script already used on the Tower | Weekly or with the Tower read | Not read yet. Tower window was collected Dec 5. |
| Daily Grok Bot usage snapshot | Grok Bot usage report: pool percent and bot split, appended to the CIO weekly pool series | About twice a day (Chief already planned 9am and 3pm PT checks) | One-off snapshots exist (42.9% at about 2:12 PM PT Dec 5; 79.3% later that day). The series file had not yet been updated with the 79.3% freeze reading when this brief was written. |
| GitHub billing, private-repo Actions minutes | GitHub billing usage API, org DuganLabs, from the Mini's authenticated `gh` (account stays the owner login) | Weekly | Last measured through about Nov 26, 2026. Post-Nov 26 minutes: unknown. |
| Nx Cloud credit use | Existing Nx login on the Mini only; do not create a new login or token | Weekly | Team plan confirmed Nov 26, 2026. Current month credits: unknown. Public monorepo CI is `NX_NO_CLOUD`. |
| Group-chat attribution | Named agent on group work | Ongoing | 17% of 7-day Grok Bot usage was unattributed / group chats / deleted bots as of the Dec 5 2:12 PM PT snapshot. |

The CIO also asked for a one-off of under $0.05 of OpenRouter for a post-freeze tier 2 eval. That spend is not approved while the OpenRouter budget is declined. The harder local eval (3 repeats) does not need OpenRouter and can run after the weekly pool resets on Wed Dec 9, 2026 at 1:33 PM PT.
