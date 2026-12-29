# Isolated reader withdrawal proof

This slice covers [T396541](../../apps/duganlabs/pm/cards/T396541.md) under [T940205](../../apps/greenput/pm/cards/T940205.md). The tenant account Worker can lose its confirmation after Leads commits a withdrawal. The recovery response asks the reader to check current email status before retrying. The existing revision and identity checks still reject stale forms. The first [hosted role proof](https://github.com/DuganLabs/public/actions/runs/52425913845) remains the T4BS, Household and treasury handoff baseline.

## Offline package

The [reader proof workflow](../../.github/workflows/reader-withdrawal-proof.yml) checks out the exact same-repository PR head and builds the `tenant-site-worker` and `leads` Nx projects with the locked toolchain. It runs the existing routed reader suite with the compiled pair, disposable SQLite stores and a local Turnstile fixture. The lost-reply and changed-link cases check the recovery UI, one seller-specific audit entry, no duplicate write on retry, and retention of a later opt-in. The verified owner-only case uses the shared owner session and the reviewed account subject link.

The archive `reader-withdrawal-offline-<head>-<attempt>` contains `tenant-site-worker.mjs`, `leads.mjs` and a `receipt.json` with the source, run, attempt, module SHA-256 digests and sizes. Public and production release jobs use their existing artifact families. This workflow has no Cloudflare credential or deploy job.

## Proposed hosted scope

The production account hostname has a GreenPut wildcard route but no exact address, Worker route or custom domain for `account.greenput.com`. The shared tenant Worker lacks the account D1 binding. Both Workers have the reader email flag off. The following private rehearsal would use the exact hostname as the URL inside a service-binding request, with no public DNS, TLS certificate, Access or production configuration change.

| Proposed stage target | Exact proof boundary |
| --- | --- |
| `gp-reader-proof-tenant` | Use the paired tenant module. Bind its `DB` to `gp-reader-proof-site-db` and `GREENPUT_DB` to `gp-reader-proof-account-db`. Forward the fixed logical `GET` and `POST https://account.greenput.com/reader/email` requests. Use one synthetic primary owner and a reviewed subject link. `GREENPUT_SESSIONS` is unnecessary for this owner-only path. |
| `gp-reader-proof-leads` | Use the paired Leads module on `gp-reader-proof-leads-db`. Use the binding-only `https://leads.internal/reader/email` and `/reader/withdraw` routes and the reviewed request lookup. Prepare consent, suppression and the request receipt with the existing synthetic fixtures. |
| `gp-reader-proof-runner` | Invoke one private Cloudflare Workflow instance through the authenticated control plane. Suppress the successful reply after one committed synthetic withdrawal and independently exercise a changed verified link. Record the selected seller, status class and audit counts with fixture identifiers, cookies and addresses omitted. |

Use three distinct, approved D1 identities. Prepare the tenant and Leads schemas from the exact fixture migration inputs in [the D1 helper](../../services/leads/test/_d1.mjs). Prepare the account schema from the [registration fixture](../../libs/greenput/test/registration-d1.mjs) and [routed reader fixture](../../services/tenant-site/test/_reader-routed.mjs). Generate fixture signing material within the private Workflow step and keep it out of receipts. The previously assigned role-proof Workers and their D1 and KV bindings remain reserved for that rehearsal.

## Future exact apply and rollback

1. A main-only stage workflow would accept the reviewed PR head, first successful run ID and archive digest. It would require the exact artifact name, compare the two module digests and sizes, and validate an explicit map of the three stage Worker names and approved D1 IDs. Record the stage versions and schema/fixture fingerprints before any writes. Reject unknown or populated stores and unexpected D1, KV, service, email or payment bindings. Keep the deploy credential in the existing staging environment.
2. After approval, allow only the selected stage targets and fresh synthetic fixture writes. Turn on the existing reader and reader-email gates only inside the private proof adapters and keep sender and provider bindings absent. Verify zero public routes, domains, preview URLs and schedules before invoking the single instance. Record role scope, stale retries, new opt-in continuity, the two failure outcomes and active version IDs.
3. If a response is ambiguous, reconcile the instance and the seller consent and audit receipts before any retry. Restore the previous versions of the affected stage Workers if applicable. For a first apply, leave the inaccessible Workers and fixtures available for reconciliation. Dataset reset or deletion requires a separate decision.

The next operator decision covers only the three isolated D1 identities and one private rehearsal using the existing stage credential. Production account hostname ownership and routing, device identity, real recipient or provider delivery, request operations and rights execution retain their separate authorization and verification.
