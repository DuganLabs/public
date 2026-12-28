# Dormant consumer grant and reviewed hold core

This source-only implementation provides the scoped account grant, revoke and overview functions, first-party provider reader, reviewed hold receipt integration and retention eligibility count. It has no package export, mounted HTTP route, provider credentials, real review resolver, account request mutation, erasure operation or scheduled process. Existing DSAR and publishing paths remain unchanged. The explicit provider enable switch must stay off until separately approved implementation, identity and policy acceptance.

An authorized caller must supply an already verified primary owner, the exact compiled HiPowerInc tenant and registry, the mapped primary-owner and business operator identifiers, the corresponding server-owned workspace mapping, and a distinct GreenPut store. The reader rechecks this scope for each operation; the business record must be active and the actor a current email-verified owner or administrator. Only an ordinary, current, linked grant for the exact authorized purpose can disclose the selected fields; Grant & Keep snapshots are excluded. The terms read is authoritative via the existing LEADS binding; the D1 transaction rechecks membership, relationship, purpose, grant revision and expiration before projecting selected profile fields and recording an access decision. Rate limits, revocations and denials remain audited without profile values. No export or recipient-transfer operation is exposed.

A job-based retention grant requires an explicitly selected completed job from the same business and linked customer, with sufficient remaining retention time for the access window. Candidate rows exclude other workspaces, future completions and elapsed windows. The insert rechecks the completion and exact policy snapshot in its transaction; only requested fields are stored. Reviewed hold records preserve their receipt trail and do not change or restore access. Retention count is dry-run only; attempting to enable erasure is refused.

Offline proof:

    node --test libs/greenput/test/governance-provider.test.mjs
    node --test libs/greenput/test/hold-audit.test.mjs

The fixture uses only synthetic SQLite stores and the existing in-process LEADS service. T276446/T703009/T940204 remain pending route, review and product acceptance; no live provider or production verification is implied.
