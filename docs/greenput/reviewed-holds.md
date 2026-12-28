# Reviewed consumer-data hold receipts

T703009 implements the restricted, dormant hold receipt primitive. It is not a public route, a consumer decision, an operator login, an erasure worker or a production approval system. A platform process must provide a trusted resolver for the exact approved review reference; this checkout supplies none outside synthetic tests. No real policies, grants, retention periods, review decisions or schedules are seeded.

Migration 057 adds immutable placement/release receipts, without personal values, case notes or documents. The exact scope includes grant, tenant, workspace, contractor, jurisdiction, policy version and reason code. A release must reference the original placement and unchanged obligation. A current review is required even when a dated hold has already elapsed. The receipt and obligation change run in a single D1 batch; conflicts and failed obligation writes cannot create an extra receipt. Neither operation changes the underlying access grant, its expiration, revocation or retention deadline. Mandatory obligations remain separate.

The fresh schema includes the already-merged 049 governance tables and the 057 receipt table and triggers. The default SQL migration runner processes a file as a unit; the offline migration coverage replay preserves compound trigger statements rather than splitting them at internal semicolons. Both fresh and migrated schemas reject updates and deletes of hold receipts.

Offline verification only:

    node --test libs/greenput/test/hold-audit.test.mjs libs/greenput/test/governance-holds.test.mjs
    node apps/greenput-platform/workspace/scripts/db/check-migration-coverage.mjs

The synthetic fixture checks exact review evidence, invalid scopes, replay and competing decisions, rollback, immutable receipts and unchanged revoked grant snapshots. The shared governance core now delegates to the reviewed receipt primitive through an optional resolver. Existing request handlers do not supply one. The retention eligibility function only counts due snapshots and rejects attempts to disable dry-run; a hold release is audited without changing the underlying grant or restoring access. No provider, operator authority, migration deployment or erasure is enabled.
