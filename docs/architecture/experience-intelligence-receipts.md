# Synthetic experiment receipt lifecycle

The T971013 follow-on adds `SyntheticExperimentLedger` with a pluggable synchronous compare-and-swap store contract and a **memory-only** adapter. The ledger uses the exact existing HiPower event evaluator; it does not create a second metric model or issue a real publishing request.

Run `node --test libs/greenput/test/experience-learning.test.mjs libs/greenput/test/experience-experiment-ledger.test.mjs`.

The fixed synthetic scope admits consented assignment, reviewed treatment, synthetic publication, separate exposure and linked quote/booking/payment events, exact rollback, and a versioned retain-baseline decision. Every accepted command advances the optimistic version; a duplicate exact command returns the original version while conflicting replay and stale writers fail. A retained decision cannot promote a variant or accept new observational writes. All validation occurs before replacing store state.

Revocation removes session events and assignment, drops prior command fingerprints, invalidates computed metrics and prevents revival of that synthetic session. Purge expires grants/observations at seven days; minimized tombstones remain scoped to this fixture until teardown. The retained decision contains only baseline revision, synthetic-only disposition, version and time, not counts or financial metrics. An explicit read clock filters expired evidence even before purge. This is a fixture contract, not a claim of deployed retention enforcement. Raw events and command receipts are never sent externally.

Production acceptance still requires an authenticated tenant-scoped transactional adapter, persistent consent and immutable publisher/revision receipts, scheduled purge/retention with justified tombstone lifetime and teardown, reviewed collection and separately authorized actual merchant/customer payment evidence. No production migration, route, CMS publication, provider activity or model invocation is included.
