# F11 — Compliance audit log

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E9
- cards: T13
- priority: P1
- size: M
- after: F7
- regulation: GDPR Art. 5(2), Art. 30; CCPA 11 CCR 7101 (request records, 24 months); TCPA (defense records)
- lawyer_review: no
- source: Chief, 2026-12-05 (the owner's compliance direction)
- prs: 

## Problem

When a consumer or regulator asks "who contacted me, why, and what did you do with my request?", we have no tamper-evident trail.

## Users

GreenPut owner; future auditors; DSAR handling (F15).

## Outcome

An append-only, tamper-evident audit log of consent decisions, outbound gate decisions, data-sharing to contractors, DSAR handling, and admin actions.

## Scope

In: event schema, hash-chained entries, owner-only read view on private.greenput.com, export.
Out: General app logging.

## Acceptance criteria

- [ ] Entries are append-only, and each includes the hash of the previous entry; a verifier detects tampering.
- [ ] Events cover consent grant/revoke, gate allow/deny (F10), lead shared to contractor (who, when, which consent record), DSAR steps (F15), and admin actions.
- [ ] No raw contact data in entries; pseudonymous subject IDs only.
- [ ] CCPA request records are kept at least 24 months; the retention period comes from F16.
- [ ] The owner view is behind the shared passkey gate; Design ACs apply.
- [ ] Follow-up from F21 (moved 2026-12-14): unsubscribe, suppression, bounce and complaint events appear in the audit log.

## Dependencies

F7; greenput-api; private.greenput.com owner area (E3).

## Metrics

Verifier passes daily (source: scheduled check).

## Links

- Epic: pm/EPICS.md
