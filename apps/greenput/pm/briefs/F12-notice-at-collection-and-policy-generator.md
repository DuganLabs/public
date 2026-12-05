# F12 — Notice at collection and privacy policy generator

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E9
- cards: T14
- priority: P3
- size: M
- after: F7
- regulation: CCPA 1798.100(b), 1798.130(a)(5), 11 CCR 7010-7012; GDPR Art. 13-14
- lawyer_review: yes (policy content per jurisdiction)
- deferred: build later, when DuganLabs starts tracking more (the owner, via Chief, 2026-12-05)
- source: Chief, 2026-12-05 (the owner's compliance direction)
- prs: 

## Problem

Forms collect personal information without a notice at collection, and each DuganLabs/GreenPut tenant site needs a privacy policy that matches what it actually collects and shares.

## Users

Consumers; GreenPut owner; future GreenPut tenants (contractor sites).

## Outcome

A short notice at or before every collection point, linking to a privacy policy generated from one structured data inventory (categories, purposes, retention, sharing, rights), versioned and per-site.

## Scope

In: data-inventory file per site (repo, no PII), policy template rendered by `libs/coming-soon`, notice component on every form, version history, "last updated" date.
Out: Legal drafting of the template text (lawyer).

## Acceptance criteria

- [ ] Every form shows a notice at collection listing categories collected, purposes, whether data is sold or shared, retention period, and a link to the full policy.
- [ ] The policy is generated from the inventory; CI fails if a form collects a field the inventory doesn't list.
- [ ] The policy covers CCPA rights (know, delete, correct, opt-out of sale/share, limit sensitive, non-discrimination) and GDPR Art. 13 items (controller, lawful basis, recipients, transfers, retention, rights, complaint).
- [ ] Policy versions are kept, and each consent record references the policy version in force.
- [ ] Design ACs apply; lawyer approves the template before Ready.

## Dependencies

`libs/coming-soon` (render, privacy page), F7, F17 (lawful basis and subprocessors feed the policy).

## Metrics

Forms without a notice (target 0, CI check).

## Links

- Epic: pm/EPICS.md
