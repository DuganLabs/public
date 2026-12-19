# F12 — Subscription and plan limits

- status: done
- prs: https://github.com/DuganLabs/public/pull/458
- owner: tpm
- tier: 0
- worker: CIO +1
- roadmap: R4
- epic: E7
- cards: T14
- source: Owner request, 2026-12-05

## Problem

The org froze agent work on Dec 5, 2026 after the shared weekly usage pool climbed in one day. Plan limits and current usage were scattered across CIO snapshots, CI standards, and logs. This brief holds a single verified table. Figures that were not measured in this pass are marked unknown. No numbers were invented.

## Users

The owner, who wants a clear view of subscription and plan limits. The CIO, who owns org-wide usage management. Chief, who enforces the weekly stop rules.

## Outcome

The duganlabs board carries a dated table of each relevant service, its plan or tier, its limit, current usage, and the source. Unknown cells stay labeled unknown until a later measured update.

## Scope

In: Grok Bot and the shared weekly pool (including per-agent shares and stop rules), Antigravity / Google AI Pro, Cursor / Grok Build, Claude Code, Nx Cloud, GitHub Actions, Cloudflare Workers and Email Sending, and Turnstile where a limit was already recorded.
Out: OpenRouter model prices and monthly scenarios (F14, F15). Local model RAM and VRAM (F13). Connecting the missing meters (F16). Personal billing account details.

## Acceptance criteria

- [x] The service table below is on this brief, with a source for every row and unknown used wherever a live figure was not verified.
- [x] The Grok Bot row includes both Dec 5 snapshots (42.9% at about 2:12 PM PT and 79.3% later the same day), the reset at 1:33 PM PT on Wed Dec 9, 2026, $0 extra credits, and the CIO weekly shares and stop rules.
- [x] A later update changes this brief through a PR; it does not invent replacement numbers.

## Metrics

Weekly pool percent from the Grok Bot usage report, written to the CIO weekly pool series. Other meters are listed in F16.

## Links

- CIO usage plan, Dec 5, 2026 (workspace, not in this repo)
- `standards/ci.md` (Nx Cloud Team plan and public-repo Actions cost)
- CIO baseline and usage snapshot, Dec 5, 2026
- CIO weekly pool series and Grok Bot usage JSON, Dec 5, 2026

### Service, plan, limit, and usage

All times are America/Los_Angeles (PT). Dollar figures are plan prices or measured estimates, not invoices unless the source says so.

| Service | Plan or tier | Limit | Current usage | Source |
|---|---|---|---|---|
| Grok Bot (shared weekly pool) | Super | Weekly usage pool; the report gives percent used, not the pool's absolute token or dollar size. The weekly limit is shared with the other apps on the plan. | 42.9% at about 2:12 PM PT on Dec 5, 2026 (CIO usage report). 79.3% later the same day, when the org was frozen (Chief). Extra credits $0. On-demand share under 1%. Resets Wed Dec 9, 2026 at 1:33 PM PT. In the 7 days before the 2:12 PM snapshot, Chief was 67% of Grok Bot usage, unattributed/group was 17%, and the CTO was 9%. The pool had already passed 70% in 4 of the prior 6 weeks (73% to 87% on Nov 1 to 3, 77% on Nov 17, then 79%). | CIO Grok Bot usage report about 2:12 PM PT Dec 5; Chief freeze report later Dec 5; CIO weekly pool series |
| Antigravity / Google AI Pro | Google AI Pro (stated) | unknown | unknown | In use on the Mini and the Tower (`agy`). Current usage was not read in this pass. |
| Cursor / Grok Build | Shares the Super weekly pool with Grok Bot | Same shared weekly pool as the Grok Bot row. Cursor-only usage is not split out by that report. | unknown as a Cursor-only figure. The shared pool usage is in the Grok Bot row. | CIO usage snapshot caveats, Dec 5, 2026; CIO baseline (Cursor / Grok Build usage not visible to Grok Bot reports) |
| Claude Code | unknown | unknown | unknown | Present on the Mini. Plan name, limits, and current usage were not measured in this pass. |
| Nx Cloud | Team: $29/month with a $29 usage credit; $19 per extra contributor (a contributor is any commit author of a CI pipeline execution, bots included) | Stay on the included Team base; do not tip into overages. Hobby 50k credits/month and 500 credits per CI run are cited only as the reason the monorepo keeps Nx Cloud off. | 0 Nx Cloud credits from public monorepo CI (`NX_NO_CLOUD=true` on those workflows). Current month credits or dollars on the Team plan: unknown (needs an Nx sign-in). `nxCloudId` is not in `nx.json` until the owner approves connecting it. | `standards/ci.md`; Chief log Nov 26, 2026 (Team plan confirmed); CIO baseline Dec 5, 2026 |
| GitHub Actions | Plan SKU unconfirmed. Public repo `DuganLabs/public` uses standard runners at $0. | Private-repo Actions minutes count toward a 3,000-minute cap (the figure used in the Nov 26 / Dec 5 CI audit). Public-repo minutes do not. | Public monorepo: $0 (free minutes). Private repos: Oct 2026, 2,485 minutes on GreenPut (83% of the 3,000 cap) plus about 25 minutes elsewhere. Nov 2026 through about the 26th, about 738 minutes (GreenPut 682, canon 21, PendingBusiness 18, warrendugan 17). Post-Nov 26 private minutes: unknown (billing API not read in this pass). `DuganLabs/private` had zero Actions runs since Nov 5, 2026 (as of the Dec 5 baseline). | `standards/ci.md`; CIO baseline Dec 5, 2026 |
| Cloudflare Workers | Account / Workers plan unknown as of the Nov 26, 2026 inventory | unknown for Workers requests, CPU, and duration | unknown | Chief log Nov 26, 2026 (Workers / account plan unknown). No live Workers usage read in this pass. |
| Cloudflare D1 (Workers Free published limits) | Workers Free (published limits recorded Nov 28, 2026; not a confirmation of the live account plan) | 5 GB storage, 5M reads/day, 100k writes/day | unknown | Internal gap analysis, Nov 28, 2026. Current D1 bytes and daily reads/writes were not measured. |
| Cloudflare Email Sending | In use for GreenPut marketing lead alerts (`send_email` binding, no API key; sender on `notify.greenput.com`) | Numeric sending limits: unknown | unknown | `docs/org/DOPPLER.md`; `standards/secrets-doppler.md`. Volume and remaining quota were not measured. Destination verification for some addresses may still be pending; that is operational state, not a quota figure. |
| Cloudflare Turnstile | Free plan | 10 hostnames per widget | 11 sites use 2 widgets | Chief log (Turnstile free plan) |

### Weekly Grok Bot shares and stop rules (CIO plan, Dec 5, 2026)

Shares are of the weekly pool. The org ceiling is 70%. The last 30% is reserve for the owner and emergencies. These shares are the plan, not measured usage.

| Agent | Weekly budget (% of pool) |
|---|---|
| Chief | 25 |
| CAO | 10 |
| CTO | 8 |
| SEM | 6 |
| CIO | 4 |
| TPM | 4 |
| CDO | 4 |
| CGO | 3 |
| CFO | 2 |
| Group chats and unattributed | 4 |
| Org ceiling | 70 |

Stop rules, to be checked by Chief at about 9am and 3pm PT each day and on any big dispatch:

1. At 80% of its share: the agent warns Chief and works only on in-flight tasks (it starts nothing new without Chief).
2. At 100% of its share: the agent stops new work and dispatches no subagents, cloud agents, or routines that fan out. It may answer the owner or Chief briefly and finish a merge already on green. Borrowing is only through Chief, from an unused share, and is logged.
3. Org at 50% before Saturday of the reset week: pacing alarm. Chief cuts helper fan-out to 1 for the rest of the week.
4. Org at 70%: the whole org freezes until the reset. Only Chief may act, for the owner. Routines skip unless their saved prompt is a tiny summary.
5. Daily pace cap: no more than 15% of the pool in one day without Chief's approval (Dec 5 jumped from 0.3% to 42.9% in a day, then later to 79.3%).
6. Fan-out rule: at most 2 helpers by default and 3 at most, one wave, briefs of 150 words or fewer, and local or cheap models for routine subtasks.
