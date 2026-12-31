# GreenPut market research findings

Research by [Kevin (@LincolnBeard), PR #850](https://github.com/DuganLabs/public/pull/850), with AI assistance, recorded 31 December 2026. The original source review used [d545c4226c07](https://github.com/DuganLabs/public/tree/d545c4226c07). This edition checks the booking rule and placeholder rate card against [bb62171b](https://github.com/DuganLabs/public/tree/bb62171b) and clarifies the Google AI workflows. No fees, pricing rules, product decisions or rollout plans change.

Full reports:

- [Competitive and frontier landscape](competitive-and-frontier-landscape.md)
- [Self-sourced fee and verticals](self-sourced-fee-and-verticals.md)

**How to use this research.** The contributor relied mostly on search summaries. Treat vendor prices, conversion rates and estimated costs as directional. A contact, a requested time, a confirmed appointment and a completed job have different denominators. The comparisons cannot establish profitability or willingness to pay. Proposed tests and trade rankings are hypotheses. The [approved booking policy](../../../apps/greenput/pm/cards/T971010.md) governs if anything here conflicts.

## 1. GreenPut’s booking model

The model combines a contractor site, marketing, lead capture and online quoting. The research focuses on electrical services. This describes the product model, without implying live availability of every feature.

- A homeowner starts with a price range. Once scheduled, the agreed quote is locked. A priced change in scope needs the homeowner’s affirmative approval.
- The receiving provider owes a fee on a committed, qualified booking. A request or acceptance alone does not trigger it. The same lead rebooked with the same workspace incurs no second fee.
- The [rate card](../../../apps/greenput-platform/workspace/libs/shared/models/src/lead-rate-card.ts) lists placeholder amounts of $60 for an EV charger and $15 to $110 for other categories. Pilot overrides can apply.
- The model has no homeowner booking deposit. Provider fees and homeowner invoices are separate.
- Ordinary cancellations and no-shows leave the fee in place. Reversals are limited to fraud or platform fault.
- The research examines how this rule applies to a provider’s own leads. It introduces no source-based exemption.
- Any rerouting of a consumer request must preserve consent and access restrictions.

The [meter implementation](../../../apps/greenput-platform/workspace/apps/api/src/lib/lead-meter.ts) distinguishes booking events from payment collection. An inserted or pending meter row does not prove a successful charge. The HiPower pilot rate is a configurable exception.

## 2. Competitive landscape

- The sample did not identify a competitor offering this exact bundle. Its coverage is incomplete.
- Sources in the comparison report suggest $25 to $120 per electrical contact and roughly $170 to $540 per booked job. These vendor estimates use different acquisition methods and cannot validate the $60 placeholder.
- [Angi’s Q3 2026 release](https://www.sec.gov/Archives/edgar/data/1705110/000170511026000104/q32026earningsrelease.htm) reports a 9% year-over-year revenue decline. A potential opening for smaller contractors is the contributor’s interpretation.
- Kopperfield left its EV install marketplace and now sells permit and design software.
- [Housecall Pro’s Google AI guide](https://help.housecallpro.com/en/articles/17736477-job-inbox-integration-with-google-ai) explains that a customer can select a time and see a confirmation screen. This creates a **Job Inbox lead**. The provider must still confirm the appointment, propose a different time or decline. The request does not schedule a job. Housecall Pro includes the integration at no extra cost for its account holders. It is not a free standalone booking service.
- [Jobber’s Google AI guide](https://help.getjobber.com/en/articles/jobber-and-google-ai-mode-integration/) describes either a request or a booking, depending on the configured form. Jobber reports no lead fee for Google AI Mode requests. An assessment can require approval.

The contributor found gaps in how the sampled products explain price increases, handle insufficient panel capacity and expose small shops to assistants. These are areas to investigate, not claims about the entire market.

Three proposed experiments for owner review

1. Promise that the top of the range will not move, and publish how often that held.
2. Price a load-management device online before handing off an EV job that needs a panel upgrade.
3. Add availability, slot hold and duplicate-safe booking to the existing MCP server so independents are bookable by AI assistants.

## 3. The self-sourced lead fee

- The sampled marketplaces offered limited precedent for charging a full acquisition fee on a provider’s existing business. The comparisons below depend on channel, plan and customer history.
- The report cites payment processing, per-order fees and franchise royalties. These pay for different services, so their rates do not establish an acceptable lead fee.
- Zocdoc offers a comparison for booking fees and no-shows. Its existing-customer terms limit the analogy.
- The reviewed metering paths cover homeowner self-booking and schedule-aware delivery. Manually entered jobs did not appear to invoke that meter in the original review.
- The possibility that contractors route work away from booking is a hypothesis. The review measured no avoidance rate.
- The report identifies questions about attribution and how to explain the fee to a provider.

Options for the product owner, with precedents, are in the report: keep and reframe as the price of the software, a lower own-channel rate, an existing-customer exemption, an optional flat plan, or a monthly cap.

## 4. Additional verticals

The contributor found electrical pricing flows and placeholder rates for other trades. The report assumes the existing HiPower-first sequence and leaves restrictions on battery and solar quoting in place.

| Trade | Placeholder fee | Vendor estimate or derived cost | Unit used in the comparison |
|---|---|---|---|
| Plumbing | $45 | about $128 | Service visit or fixed-price swap |
| Drain cleaning | $15 | about $149 | Dispatched visit |
| HVAC | $60 | about $116 | Tune-up, diagnostic, or sales appointment |
| Roofing | $95 | $135 to $300 | Roof inspection |
| Solar | $110 | $200 to $300 typical | Sales consult |
| Fence | $25 | about $112 | On-site measure |

Market figures are vendor estimates and arithmetic on them.

- Whether these fees work depends on who pays for the ads. The repo was not found to say.
- The contributor proposes testing whether HVAC and plumbing service types warrant different fee tiers. These examples have no billing effect.
- Suggested order (this research's synthesis): electrician-adjacent site assessments, then plumbing starting with water heaters, then HVAC, then drain, fence, roofing, and solar last.

## 5. Proposed research, subject to review

1. Assess whether approved aggregate counts could compare booking sources and metered paths. Exclude customer records from this research.
2. Show five to ten electricians a one-page fee sheet with two framings of the rule. Record who says "my own customers".
3. Record who pays for ads in the pilot and compute GreenPut's real cost per booked job.
4. Log first range against final invoice on 30 to 50 EV jobs to get a "range held" rate.
5. Paper-test a water heater quote flow with one plumber's price book.

## 6. Questions for counsel

- Whether routing consumer data to another contractor for a fee makes GreenPut a seller of data or a data broker under state privacy law.
- State rules on advertising and referral payments for licensed electrical work in launch states.
- Wording of the reroute consent and of the contractor's card agreement, including self-sourced leads and the no-refund term.

## 7. Decisions that belong to the product owner

The receiver-pays rule, cancellation treatment, no-deposit policy, battery restriction and pilot sequence remain unchanged. The alternatives in these reports are research questions only.
