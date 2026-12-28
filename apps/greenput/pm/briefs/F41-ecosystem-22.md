# F41 — Separate publication, registration and access

- status: in_progress
- owner: tpm
- epic: E22
- priority: P0
- tier: 3
- worker: CAO +1
- source: Owner platform brief, 2026-12-25

## Problem

The shared Worker cutover left separate application, publication and access workflows. The launch matrix records remaining work.

## Users

Editors, visitors, members and developers.

## Outcome

Separate publication, registration and access.

## Scope

Use one domain policy and the existing BaseNative manifest plus D1. Keep preview data private and implicit signup privileges empty.

## Acceptance criteria

- [x] Validate versioned edits, reject stale or cross-tenant submissions, require explicit promotion and test the independent coming-soon switch. Private previews cannot submit, track or contact third parties.
- [x] Verify owner-only and invite-only access. Exercise open policy only with a synthetic tenant. Require scoped assignments, audited single-use recipient-bound invitations and reviewed imports. Preserve passkeys and prove cross-domain identity handoff.
- [ ] Exercise double opt-in, exact consent, deduplication, suppression, withdrawal and registration-aware messaging with synthetic recipients. No implicit accounts. T940203 covers editing consent during verification and returning to a fresh signup after expiry. Require an explicit new request.
- [ ] Verify per-tenant administration and provider grants. Keep engineering PR workflows, implement D1 business projects, aggregate only linked relationships and audit revocation, requests, holds and retention.

Use synthetic identities for access tests. Keep the production routes, provider operations and identity rollout subject to independent verification. Owner access is distinct from member access. Enrollment never follows from a waitlist signup.

## Metrics

Track published revisions, recovery after conflicts and denied unauthorized requests per tenant.

## Links

- [Delivery matrix](../../../../docs/architecture/ecosystem.md)
