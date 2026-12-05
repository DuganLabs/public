# F8 — TCPA prior express written consent capture with versioned disclosures

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E9
- cards: T10
- priority: P0
- size: M
- after: F7
- regulation: TCPA 47 U.S.C. 227(b); 47 CFR 64.1200(a)(2), (f)(9); E-SIGN Act
- lawyer_review: yes (disclosure wording, seller naming)
- source: Chief, 2026-12-05 (the owner's compliance direction)
- prs: 

## Problem

GreenPut sells or routes homeowner leads to contractors who call and text them. Calls or texts using an autodialer or prerecorded/artificial voice for marketing need prior express written consent (PEWC). Our forms have no TCPA disclosure, no unchecked consent box, and no proof of which seller the person agreed to hear from.

## Users

Consumers submitting a quote request; contractors who will contact them; GreenPut owner defending a claim.

## Outcome

Every lead form that can lead to a marketing call or text captures PEWC with exact, versioned disclosure text, naming the specific seller(s), and writes a ledger record.

## Scope

In: disclosure component in `libs/coming-soon` (BaseNative), unchecked consent checkbox, seller naming, disclosure versioning, e-sign-compliant signature (checkbox + submit), ledger write.
Out: STOP handling (F9), quiet hours and DNC (F10).

## Acceptance criteria

- [ ] Consent checkbox is unchecked by default and is not a condition of purchase; the disclosure says so.
- [ ] Disclosure is shown next to the checkbox (no hover or link-only), names each seller that may contact the person (one-to-one: one named seller per consent row, or a per-seller checkbox), the phone number, channels (calls/texts), use of automated technology, and that consent is not required to buy.
- [ ] Disclosure text comes from a versioned record (F7); changing the text creates a new version and new submissions reference it.
- [ ] On submit, the ledger stores the version ID, page URL, timestamp, IP, user agent and Turnstile result; the lead in dl-leads references the consent record ID.
- [ ] A lead without valid PEWC is flagged "no marketing calls/texts" and is never routed for outbound marketing.
- [ ] Screenshot of each form plus the stored record attached to the PR (test data only).
- [ ] Standard Design ACs (UI briefs) checklist applies; CDO design ACs attached before Ready.
- [ ] Lawyer approves disclosure wording before Ready.

Note: the FCC's 2023 one-to-one consent rule was vacated by the 11th Circuit in January 2025. This brief keeps per-seller consent as a product choice (lower dispute risk, better lead quality). The lawyer confirms.

## Dependencies

F7; `libs/coming-soon` lead form; GreenPut signup and waitlist forms; Turnstile; dl-leads schema (adds consent_record_id).

## Metrics

Leads routed without a PEWC record (target 0).

## Links

- Epic: pm/EPICS.md
