# GreenPut market research findings

Recorded 31 December 2026 by an outside contributor, with AI research assistance, and offered for the owner's review. It describes this repository as read at commit `d545c4226c07` and treats it as the source of truth. It is research input, not policy: it changes no rule, card, price or code.

Full reports:

- [Competitive and frontier landscape](competitive-and-frontier-landscape.md)
- [Self-sourced fee and verticals](self-sourced-fee-and-verticals.md)

**How far to trust this.** Repo findings were read directly from the code and docs. Nearly all outside findings came from web-search summaries, not full page reads. Many prices are vendor estimates. Treat numbers as ranges until checked on the source page. Nothing here is legal advice.

## 1. What the repo says Greenput is

Greenput hosts a trade contractor's site, runs their ads, captures the lead and prices the job online. It starts with electricians.

- **Price:** a question flow gives a range first. It becomes one exact number only when the contractor confirms the work order. Built for five electrical services, EV charger included.
- **Booking:** the homeowner books a real slot, and can reschedule or cancel at no cost.
- **Fee:** one flat fee per booked lead, charged to the contractor's saved card at booking. Placeholder $60 for EV, $20 to $110 for other services. A failed charge pauses new leads.
- **No subscription. No homeowner deposit or card hold.** A deposit module exists but was revoked on 20 October 2026.
- **Fee stands** after cancellation or no-show. Refund only for fraud or platform fault.
- **Receiver pays,** even on leads the contractor sourced.
- **Consumer data** is held by Greenput and can move to another contractor under consent.

Status: a large codebase (103 tables, about 55 API areas), but not commercial yet. One pilot electrician, HiPower, at a $1 fee. Fee and pricing rates are marked as placeholders. Contractors cannot author their own pricing flows yet.

## 2. Competitive landscape

- No competitor found combines a contractor-branded site, ads, an online range, self-booking and a flat per-booking fee.
- Incumbents charge electricians roughly $25 to $120 per lead. Vendor estimates put their cost per booked job at about $170 to $540. The $60 placeholder looks low, not high.
- Angi is shrinking and moving to large contractors. Q3 2026 revenue down 9%, small-pro revenue down 17%.
- Kopperfield left its EV install marketplace and now sells permit and design software.
- Since 4 November 2026, Google AI Mode shows booking links through Angi, Thumbtack, Housecall Pro and Jobber. Jobber and Housecall Pro say those bookings carry no lead fee.

Open ground: nobody states a rule on whether an instant price can rise. Nobody prices the too-small-panel case online. Small shops have no route into AI assistants without joining a partner platform.

Three hypotheses, each inside the repo's settled rules:

1. Promise that the top of the range will not move, and publish how often that held.
2. Price a load-management device online before handing off an EV job that needs a panel upgrade.
3. Add availability, slot hold and duplicate-safe booking to the existing MCP server so independents are bookable by AI assistants.

## 3. The self-sourced lead fee

- No surviving platform was found charging a lead-sized flat fee ($20 to $110) on a business's own customers. Fresha, Booksy, StyleSeat, Faire and Zocdoc make the business's own link free or far cheaper.
- Fees that are accepted on own customers are small: about 3% as payment processing, a few dollars per order (Slice), or a franchise royalty near 6% (Mr. Electric).
- Zocdoc supports the fee level and the fee-stands rule. It does not support charging on existing customers.
- In the code, the fee fires on only two paths: homeowner self-booking and staff delivery into the schedule. A job entered by hand carries no fee. Lead source is stored but billing never reads it.
- So the fee is close to voluntary today. It would land on the contractors who do not think to avoid it, which is the pattern that hurt Grubhub.
- The repo's written reasoning is one sentence, and it covers a different case.

Options for the product owner, with precedents, are in the report: keep and reframe as the price of the software, a lower own-channel rate, an existing-customer exemption, an optional flat plan, or a monthly cap.

## 4. Additional verticals

Only electrical is real in the repo. The other trades are a fee number and a few service names. The repo puts the HiPower pilot first, lists expansion order as an open question, and marks battery and solar quoting NO-GO.

| Trade | Placeholder | Today's cost for the same unit | What a booked lead is |
|---|---|---|---|
| Plumbing | $45 | about $128 | Service visit or fixed-price swap |
| Drain cleaning | $15 | about $149 | Dispatched visit |
| HVAC | $60 | about $116 | Tune-up, diagnostic, or sales appointment |
| Roofing | $95 | $135 to $300 | Roof inspection |
| Solar | $110 | $200 to $300 typical | Sales consult |
| Fence | $25 | about $112 | On-site measure |

Market figures are vendor estimates and arithmetic on them.

- Whether these fees work depends on who pays for the ads. The repo was not found to say.
- HVAC needs three fees (maintenance, repair, replacement). Plumbing needs at least two.
- Suggested order (this research's synthesis): electrician-adjacent site assessments, then plumbing starting with water heaters, then HVAC, then drain, fence, roofing, and solar last.

## 5. Cheapest next steps

1. Count HiPower bookings by source, and hand-entered jobs against metered ones. The data is already stored.
2. Show five to ten electricians a one-page fee sheet with two framings of the rule. Record who says "my own customers".
3. Record who pays for ads in the pilot and compute Greenput's real cost per booked job.
4. Log first range against final invoice on 30 to 50 EV jobs to get a "range held" rate.
5. Paper-test a water heater quote flow with one plumber's price book.

## 6. Needs a lawyer

- Whether routing consumer data to another contractor for a fee makes Greenput a seller of data or a data broker under state privacy law.
- State rules on advertising and referral payments for licensed electrical work in launch states.
- Wording of the reroute consent and of the contractor's card agreement, including self-sourced leads and the no-refund term.

## 7. Decisions that belong to the product owner

Receiver-pays, fee-stands, no deposit, the battery NO-GO and HiPower-first are Warren Dugan's settled decisions. The reports present alternatives as evidence and name the pilot data that would justify revisiting each. They do not recommend overturning them.
