# F25 — Validate GreenPut and BaseNative operations by dogfooding: metrics, runbook and acceptance gate

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E11
- cards: T27
- priority: P1
- size: S
- after: F23, greenput F19
- regulation: none (operations)
- lawyer_review: no
- source: Chief, 2026-12-05 (the owner's direction: email subscribe as the basic GreenPut flow)
- prs: 

## Problem

Running every DuganLabs domain on GreenPut and BaseNative is only useful as validation if we measure it and write down how to operate it. Otherwise we learn nothing before customers do.

## Users

The owner; SEM and CTO (operations); future GreenPut customers.

## Outcome

A dogfooding scorecard on private.duganlabs.com, a GreenPut email-subscribe runbook, and an acceptance gate a flow type must pass on DuganLabs sites before it is offered to customers.

## Scope

In: metrics (confirmation rate, delivery, bounce and complaint rates, unsubscribe latency, flow errors, p95 intake latency, migrated domains), a runbook at `docs/runbooks/greenput-email-subscribe.md` (setup, DNS, rotating keys through Doppler, handling a complaint spike, suppression and erasure, incident steps), the gate checklist, and a weekly roll-up to the owner.
Out: customer-facing SLAs.

## Acceptance criteria

- [ ] The scorecard shows each metric per domain from real events, with no personal data, behind the passkey gate.
- [ ] The runbook covers setup, DNS, credential rotation, bounce or complaint spikes, a deliverability incident and an erasure request, and SEM has walked through it once.
- [ ] Gate: a flow type is offered to customers only after 30 days on at least 3 DuganLabs domains with a bounce rate below 2%, a complaint rate below 0.1%, no unsubscribe failures and no Sev-1 incidents.
- [ ] Every bug or gap found while dogfooding becomes a card on the greenput or basenative board, with the source tagged "dogfood".

## Metrics

Gate status per flow type, and dogfood-found issues opened and closed.

## Links

- Epic: pm/EPICS.md
- Depends on: F23, F24; greenput F19-F21; E5 (portfolio /pm roll-up for the scorecard home).
