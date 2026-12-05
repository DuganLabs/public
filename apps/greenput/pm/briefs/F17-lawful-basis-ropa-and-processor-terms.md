# F17 — Lawful basis register, records of processing, DPAs, subprocessors and service-provider terms

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E9
- cards: T19
- priority: P2
- size: M
- after: F12
- regulation: GDPR Art. 6, 28, 30; CCPA 1798.100(d), 1798.140(ag), 11 CCR 7051 (service-provider contracts)
- lawyer_review: yes (all contract terms)
- source: Chief, 2026-12-05 (the owner's compliance direction)
- prs: 

## Problem

There is no written lawful basis per processing purpose, no record of processing activities, no subprocessor list, and no CCPA service-provider or GDPR DPA terms with contractors and vendors (Cloudflare, Twilio, any email provider).

## Users

GreenPut owner; contractors (sign terms); regulators.

## Outcome

A maintained register in the repo (no PII): purposes, lawful basis, data categories, recipients, transfers, retention (from F16), security; a public subprocessor list; template DPA and service-provider/contractor terms that contractors accept before receiving leads.

## Scope

In: register file and generated ROPA, subprocessor page, contract templates (lawyer-drafted), contractor acceptance tracked in GreenPut (clickwrap) with version, TCPA terms requiring contractors to honor revocations and use the gate (F10).
Out: Negotiating vendor DPAs (owner executes; links only).

## Acceptance criteria

- [ ] Every purpose in the data inventory has a lawful basis; consent-based purposes link to F7.
- [ ] The ROPA can be generated on demand and matches the inventory (CI check).
- [ ] The subprocessor list is public and versioned; changes notify contractors.
- [ ] Contractors can't receive leads until they've accepted the current terms version, and acceptance is logged in F11.
- [ ] Lawyer drafts and approves templates before Ready.

## Dependencies

F12, F16, F11, contractor onboarding in greenput-platform, dl-leads routing.

## Metrics

Contractors receiving leads without current terms (target 0).

## Links

- Epic: pm/EPICS.md
