# T971005: battery-adjacent electrical service evaluation

**Decision: NO-GO for public quoting or booking; conditional candidate for a scoped, contractor-reviewed assessment pilot.** Source baseline: `2fbf0f327eef652dc49b5984ad290841b3ed3098`. This is a product and software evaluation, not electrical engineering guidance, an approved service, or a customer demand study. No customer data or provider requests were used.

## Scope and customer-facing boundary

| Request | Current decision |
|---|---|
| Home battery or Powerwall installation, commissioning, solar-plus-storage, backup-system design, equipment integration or battery troubleshooting | Not supported. Refer customers to a qualified battery installer. No price, directory, scheduling, affiliation or implied installation service. |
| An otherwise supported panel/service/circuit/surge job independently confirmed by a qualified participating electrician as separate from a battery system | Existing service may be a candidate **only** when expressly offered by that contractor, separately scoped, with the contractor's approved pricing inputs and eligibility. Do not infer that it is eligible from the customer's mention of a battery. |
| Unknown/mixed scope, uncertain eligibility, or work requiring assessment | No automated price or booking. Direct the customer to the contractor if an approved contact path exists; otherwise advise contacting a qualified professional. No homeowner booking deposit. |

Public wording: “GreenPut does not quote battery installations. A participating electrician may assess separate electrical work they offer; that is not a battery quote. Contact a qualified battery installer for the battery project.” The Powerwall guide should remain educational, not a service landing page.

## Source evidence and synthetic findings

The existing `seeds/pricing/` catalog covers residential electrical service scopes, not a battery system. The authoring format in `libs/shared/pricing/src/service-definition.ts` uses registered lead-rate identifiers, a contractor-entered labour rate/duration and bounded yes/no/unknown qualification. It supports no-price review. It is not a safe substitute for a reviewed battery system design, equipment selection, materials or electrical assessment.

- Existing frozen fixture verification: `node scripts/seed/pricing-fsms.mjs verify` from the GreenPut workspace exited **0** on the unchanged catalog.
- In a pure compiler/evaluator probe with synthetic inputs (no DB or provider), `battery-installation` and `battery-electrical-assessment` were both rejected. An existing `panel-service-upgrade` identifier with a synthetic approved-scope question compiled; a positive answer reached `quote`, negative or unknown reached `no_quote`. No quote price is evidence for actual work.
- **Mapping risk:** `apps/tenant-site/src/service-flow.ts` maps historical free-text service names to published flows using keywords. With the catalog as synthetic candidate flows, `flowForService()` returned:

| Free-text label | Result |
|---|---|
| Powerwall installation | null |
| Battery backup design | null |
| Powerwall panel upgrade | panel-service-upgrade |
| Battery backup circuit | circuit-outlet-addition |
| Solar and battery surge protection | whole-home-surge-protection |
| Panel Upgrade | panel-service-upgrade |
| Circuit Addition | circuit-outlet-addition |
| Whole-home surge protection | whole-home-surge-protection |

An exact slug alone and the presence of a published general flow cannot establish battery-related scope. For any eventual pilot, use explicit contractor-reviewed service identity and exclusions, not keyword routing or an unrestricted generic flow picker; ensure unsupported or mixed scope does not start a quote. Verify behavior in the actual tenant route, not just an offline matcher. The above is a local source finding, not evidence that a live customer received an incorrect quote.

## Proposed demand and qualification gates

1. **Contractor discovery (not yet conducted):** ask a qualified participating merchant to confirm which *separate* electrical assessments/work they can accept, exclusions, when independent site assessment/referral is necessary, local applicable qualifications/authorization, and who approves service scope. Confirm that a dedicated configured offering is appropriate rather than relabeling an ordinary job.
2. **Evidence before pricing:** contractor-reviewed scope and eligibility, verified scope of any independent assessment, current rate/service revision, required approvals and explicit fit/no-fit evidence. Do not assume equipment, permit or labour inputs from generic defaults. For a paid assessment, separately disclose its price and deliverable before a confirmed appointment; no battery installation price, no inferred fee, no deposit.
3. **Demand measure (not yet measured):** within consented existing first-party intake, aggregate distinct eligible inquiries versus assessment/referral/out-of-scope, accepted scoped outcomes and completed paid assessment when independently known. Record missing/unknown categories and avoid storing extra customer or equipment data solely for this evaluation. Do not collect new leads, turn on tracking, run ads, or send provider/customer communications to prove this card. Owner and merchant should agree on the minimum demand threshold/window and expected unit economics before approving a pilot; count impressions alone as insufficient.
4. **Pilot go/no-go:** require affirmative qualified merchant scope and pricing sign-off, independent approvals for availability and provider configuration, reviewed representative isolated synthetic outcomes (separate eligible scope; ambiguous/unknown; bundled battery request; dangerous condition follows existing safety fallback with no price; unavailable service; denial of unauthorized or stale config). Require explicit exclusions and proof that ordinary unsupported requests never enter an active quote. Merchant fee at qualifying confirmed appointment under v14 is distinct from the contractor's invoice; no duplicate fee, no deposit. Changes to accepted scope/price require affirmative customer approval. Do not enable live routes, provider use or booking under this evaluation.

**Outstanding:** contractor confirmation, applicable local qualification evidence, approved demand measurement and actual demand, reviewed rate inputs, isolated route-level pilot proof, and release approval. T971005 evaluation evidence is advanced but the card cannot honestly be marked Done until its actual demand and qualified contractor validation criteria are satisfied. No changes to runtime, catalog, marketing offers, data collection, or board status were made.
