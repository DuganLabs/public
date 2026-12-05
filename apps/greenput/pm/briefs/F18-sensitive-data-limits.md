# F18 — Sensitive personal information limits

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E9
- cards: T20
- priority: P3
- size: S
- after: F12, F17
- regulation: CCPA 1798.121, 11 CCR 7027 (Limit the Use); GDPR Art. 9
- lawyer_review: yes (whether any field is sensitive)
- deferred: build later, when DuganLabs starts tracking more (the owner, via Chief, 2026-12-05)
- source: Chief, 2026-12-05 (the owner's compliance direction)
- prs: 

## Problem

Some verticals may collect sensitive data (precise geolocation from service addresses, financial details for financing offers, account logins). CCPA gives a right to limit its use, and GDPR restricts special categories.

## Users

Consumers; GreenPut owner.

## Outcome

Sensitive fields are identified, minimized, used only for permitted purposes, and either not collected or covered by a "Limit the Use of My Sensitive Personal Information" control.

## Scope

In: tag sensitive fields in the data inventory, CI rule against new sensitive fields without review, limit-use toggle (F14) if needed, minimization (e.g., store ZIP, not precise geolocation, unless required).
Out: Collecting new sensitive categories.

## Acceptance criteria

- [ ] Every field in the inventory has a sensitive yes/no tag reviewed by the lawyer.
- [ ] Precise geolocation and financial data are collected only when needed to deliver the requested service; otherwise forms use coarse data.
- [ ] If sensitive data is used beyond permitted purposes, a Limit the Use link and toggle exist and write to F7.
- [ ] CI fails when a form adds a field tagged sensitive without a linked review.

## Dependencies

F12, F14, F17, the data inventory.

## Metrics

Sensitive fields collected (count, trending down).

## Links

- Epic: pm/EPICS.md
