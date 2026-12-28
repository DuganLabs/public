# Reviewed consumer-data hold receipts

T703009 implements the restricted, dormant hold receipt primitive. It is not a public route, a consumer decision, an operator login, an erasure worker or a production approval system. A platform process must provide a trusted resolver for the exact approved review reference; this checkout supplies none outside synthetic tests. No real policies, grants, retention periods, review decisions or schedules are seeded.

Migration 057 adds immutable placement/release receipts, without personal values, case notes or documents. The exact scope includes grant, tenant, workspace, contractor, jurisdiction, policy version and reason code. A release must reference the original placement and unchanged obligation. A current review is required even when a dated hold has already elapsed. The receipt and obligation change run in a single D1 batch; conflicts and failed obligation writes cannot create an extra receipt. Neither operation changes the underlying access grant, its expiration, revocation or retention deadline. Mandatory obligations remain separate.

The fresh schema includes the already-merged 049 governance tables and the 057 receipt table and triggers. The default SQL migration runner processes a file as a unit; the offline migration coverage replay preserves compound trigger statements rather than splitting them at internal semicolons. Both fresh and migrated schemas reject updates and deletes of hold receipts.

Offline verification only:

    node --test libs/greenput/test/hold-audit.test.mjs libs/greenput/test/governance-retention.test.mjs
    node apps/greenput-platform/workspace/scripts/db/check-migration-coverage.mjs

The shared governance service now delegates reviewed holds to this primitive using an optional resolver; current request handlers do not supply one. Its retention eligibility method reports a count only and rejects attempts to disable dry-run. The synthetic fixture checks exact review evidence, invalid scopes, replay and competing decisions, rollback, immutable receipts and unchanged revoked grant snapshots. The integrated test also verifies explicit completed-job selection, workspace and retention eligibility, a concurrent job completion change, and hold release without restoring access. No provider, operator authority, migration deployment or erasure is enabled.
