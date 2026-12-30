# Provider connection configuration (source-only T971011 slice)

The pure GreenPut projection in `libs/greenput/src/provider-connections.js`
separates versioned tenant intent, reviewed evidence, payer choice, and cost
classification. It never changes credentials or authorizes live operations.
An authorized server adapter must supply the workspace scope, revision and
scope-matched evidence. Opaque references are server-side references, not
provider account IDs, credentials or customer records.

Stripe merchant and business-owned Google Ads, GTM, optional GA, and Business
Profile are direct-billed choices; eligible Twilio messaging may be at-cost or
direct-billed. This is the product decision, not evidence of current provider
contract eligibility. A verified, current receipt and all required checks only
produce "ready-for-review"; missing or stale evidence remains unknown and
revocation denies. Provider terms and actual consent must independently pass.
At-cost actual provider spend is kept separate from direct-billed spend,
estimated provider cost, prepaid funding, and a separately disclosed fee.
Unknown amounts are null, never zero.

Runtime dependencies: GreenPut platform workspaces already distinguish
`stripe_customer_id` for platform billing from `stripe_account_id` for merchant
Connect. Map both independently and never infer merchant readiness from a
billing customer ID. Platform Twilio messaging must gain authoritative
per-workspace sender/tenant mapping before use; Google property/account
ownership, published service eligibility, delegation and consent checks must
come from reviewed evidence. Connect authorization, callback identity,
idempotent settlement, prepaid balance reservations, refund/reversal, live
provider enablement and owner UI remain T971011 work, not proven here.
