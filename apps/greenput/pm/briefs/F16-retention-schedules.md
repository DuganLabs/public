# F16 — Retention schedules and TCPA record retention

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E9
- cards: T18
- priority: P2
- size: S
- after: F7, F11
- regulation: GDPR Art. 5(1)(e); CCPA 1798.100(a)(3); TCPA (4-year limitations period, 28 U.S.C. 1658)
- lawyer_review: yes (periods per data type)
- source: Chief, 2026-12-05 (the owner's compliance direction)
- prs: 

## Problem

Lead and consent data is kept indefinitely; GDPR and CCPA require stated, limited retention, while TCPA defense needs consent proof kept long enough to cover the limitations period.

## Users

GreenPut owner; consumers.

## Outcome

A reviewed retention schedule per data category, enforced by scheduled jobs, with consent proof kept long enough to defend TCPA claims.

## Scope

In: schedule file (repo), scheduled purge/pseudonymize jobs per store, consent-proof stub retention, policy text feed to F12.
Out: Backups lifecycle (CTO), beyond documenting it.

## Acceptance criteria

- [ ] Each data category in the inventory has a retention period and a trigger (e.g., last contact, lead closed).
- [ ] Consent records and disclosure versions are retained at least 4 years after last use (proposed; lawyer confirms).
- [ ] Jobs run on schedule, write counts (never values) to F11, and fail loudly.
- [ ] The privacy policy (F12) shows the same periods.

## Dependencies

F7, F11, F12, all D1 stores, Cloudflare cron triggers.

## Metrics

Records past retention (target 0, source: job report).

## Links

- Epic: pm/EPICS.md
