# Sandbox bank evidence contract (T971015)

The existing worker calls /accounts/get for each Item and records a fetch
timestamp. That endpoint may return cached institution data. A successful
fetch is not proof of fresh available cash, and absent/unknown balances must
remain null rather than become zero. The existing account summary currently
sums unknown balances as zero and does not establish transaction history.
This source-only slice does not change that live route or its consumers.

The pure reducer in worker/src/bank-observations.ts requires a separately
established member/user, Item and generation mapping. Its input has explicit
fetch and institution-as-of provenance. Freshness is an observation window
chosen by the caller, not an authorization to spend. Account amount and
currency values are preserved without cross-currency aggregation, a computed
cash total or transaction-derived balances. Pending/posted are shown apart.
An undated fetch shows unknown freshness. Within the same generation the last
known institution timestamp still rejects older observations, without
supplying a timestamp or amount for the undated fetch.

A complete transaction update applies all linked pages atomically to a copy
of prior evidence, rejecting invalid account scope, cursor gaps or conflicting
updates. Only a fully consumed update advances the cursor. Removed rows are
discarded, modified rows replace the same transaction ID, and incomplete
historical pulls are identified. If a provider reports mutation during
pagination, discard the whole batch and retry from the last committed cursor.
A reauthorization or removal invalidates the old generation and all exposed
evidence. New consent starts an empty generation and requires a new pull.
The reducer rejects cursor cycles within the batch, resets to the initial
cursor, modifications of unknown IDs and reappearance after removal within
the batch. A failed page leaves the prior snapshot untouched. Callers must
replace the active snapshot on revocation and discard earlier copies.

**Still required:** a reviewed sandbox-only provider adapter to map and verify
responses against the actual authorized Item, explicit history status mapping
and independent institution timestamp evidence; atomic durable scoped storage
with compare-and-set cursor/generation; a privacy/retention decision and
secure Item token handling; provider-approved update/remove flows and an
isolated hosted rehearsal. Do not expose this reducer as a route or rely on
its fixture timestamps as real bank data until that integration is reviewed.
No real provider call, account, token, transfer or financial advice is part of
this increment.

Official provider semantics:
- https://plaid.com/docs/api/accounts/
- https://plaid.com/docs/api/products/transactions/
- https://plaid.com/docs/transactions/add-to-app/
- https://plaid.com/docs/errors/transactions/
- https://plaid.com/docs/link/update-mode/

Verify locally from the worker directory:
node ../node_modules/vitest/vitest.mjs run test/bank-observations.test.ts
