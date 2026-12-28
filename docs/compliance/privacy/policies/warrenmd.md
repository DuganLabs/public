# Privacy policy (DRAFT): warrenmd.com

- Policy version: f12-policy-v1
- Last updated: 2026-12-18
- lawyer_review_pending: true
- Status: draft_not_published (live /privacy copy unchanged until CDO and lawyer sign-off)

## Who is responsible

DuganLabs (GreenPut) (Controller / Business (CCPA)).

## Categories of personal information collected

- consent_proof: Consent choice and proof record; Consent disclosure version shown (fields: consent, consent_version)
- identifiers: Identifiers (email address) (fields: email)
- owner_activity: Archive release or withdrawal (fields: command)
- owner_credentials: Owner account identifier (passkey login); Owner enrollment token (fields: setupToken, username)
- owner_search: Owner search filter (lead source); Owner search query (lead email or name) (fields: q, source)
- security_signals: Internet activity (bot-check token) (fields: cf-turnstile-response)
- verification: Archive review state check; Request verification; Verification code (double opt-in) (fields: code, csrf, stamp)

## Sources

- directly from the consumer through the forms on this site
- automatically from the browser and network request (bot-check token, IP address hashed before storage, user agent)
- from the primary owner during private archive review

## Purposes and lawful bases

- Record and check the release, withdrawal or supersession of a reviewed WarrenMD scan for a published revision (lawful basis: legitimate_interests, Proposed basis pending assessment of necessity, interests and safeguards before activation)
- Consumer lead intake, spam/dedup screening, and routing to a matched service contractor (lawful basis: consent, GDPR Art. 6(1)(a))
- Email subscription double opt-in verification and transactional/marketing email delivery (lawful basis: consent, GDPR Art. 6(1)(a))
- Owner WebAuthn passkey authentication, ephemeral auth challenges, and infrastructure backup lifecycle (lawful basis: legitimate_interests, GDPR Art. 6(1)(f) & Art. 32)
- Immutable proof of consumer consent grants, PEWC disclosure versions, and revocations (lawful basis: legal_obligation, GDPR Art. 6(1)(c) & Art. 7(1))

## Sale or sharing

No sale or cross-context behavioral advertising is declared for this site; pending lawyer review.

## Sensitive personal information

No sensitive personal information category is collected by these forms; pending lawyer review.

## Recipients

- cloudflare_email_sending
- cloudflare_infrastructure
- internal_compliance_only
- internal_owner_only
- matched_contractor_under_terms
- regulators_on_lawful_request

## International transfers

- Proposed Cloudflare D1 storage of decisions subject to review
- US / Cloudflare D1
- US / Cloudflare D1 managed backups
- US / Cloudflare global edge
- US / Cloudflare global edge (vendor DPA link tracked; SCCs/DPF pending vendor DPA execution)

## Retention

| Category | Period | Trigger | Action |
|---|---|---|---|
| Short-lived login and registration challenges | 1 day | after the challenge expired | deleted |
| Consent disclosure versions shown to consumers | 4 years | after last use | kept unchanged (append-only record) for the stated period |
| Signup and double opt-in consent events (append-only ledger) | 4 years | after last use | kept unchanged (append-only record) for the stated period |
| Consent ledger records (grants, revocations, proof-of-consent stubs) | 4 years | after last use | kept unchanged (append-only record) for the stated period |
| Exact consent wording versions shown on forms | 4 years | after last use | kept unchanged (append-only record) for the stated period |
| Lead contact details (name, email, phone, ZIP, interest, IP hash, user agent) | 4 years | after the lead is closed or the last contact, whichever is later | personal details removed; consent-proof stub kept |
| Owner passkey credentials (owner email, public key) | 1 year | after last use | managed outside the retention job (documented separately) |
| Archive publication decisions, article references and revision digests (draft pending review) | 24 months | after the event was recorded | kept unchanged (append-only record) for the stated period |

## Your California rights (CCPA/CPRA)

- Right to know / access the personal information collected, used, disclosed, sold or shared (CCPA 1798.100, 1798.110, 1798.115)
- Right to delete personal information (CCPA 1798.105)
- Right to correct inaccurate personal information (CCPA 1798.106)
- Right to opt out of the sale or sharing of personal information (CCPA 1798.120, 1798.135)
- Right to limit the use and disclosure of sensitive personal information (CCPA 1798.121)
- Right to non-discrimination for exercising privacy rights (CCPA 1798.125)

## Your EU/UK rights (GDPR)

- Right of access (GDPR Art. 15)
- Right to rectification (GDPR Art. 16)
- Right to erasure (GDPR Art. 17)
- Right to restriction of processing (GDPR Art. 18)
- Right to data portability (GDPR Art. 20)
- Right to object (GDPR Art. 21)
- Right to withdraw consent at any time (GDPR Art. 7(3))
- Right to lodge a complaint with a supervisory authority (GDPR Art. 13(2)(d), Art. 77)

## Complaints

EU/UK residents may lodge a complaint with their local data protection supervisory authority (GDPR Art. 13(2)(d), Art. 77).

## How to exercise your rights

Use the privacy and communication preferences center (/preferences) or submit a request; identity is verified before fulfillment.

