# Experience Intelligence operational review

See [portfolio evidence](experience-portfolio.md) for source reuse, regression history and release observations.

## What it tells us

An operational observation answers which behavior needs a reproduction. It cannot count people, estimate conversion or approve a change. The [synthetic experiment](experience-intelligence-synthetic.md) has a separate schema and eligibility checks. Never feed an error count into its exposure, attribution or revenue calculations.

The [scheduled review](../../.github/workflows/experience-operations.yml) runs on the trusted main branch every six hours at minute 27. Each run evaluates the most recent complete UTC six-hour window after a 15-minute ingestion allowance. A manual rerun during that interval checks the same window. There is no accumulator, visitor identifier or new analytics store. Delayed records may change the answer. A missed run leaves a gap. Logs are subject to source retention and sampling.

Use the existing private, authorized Cloudflare read environment for a detailed diagnosis.
Both the workflow and the command use `CLOUDFLARE_API_TOKEN_READONLY` with `CLOUDFLARE_ACCOUNT_ID`.
The monitor does not use the deployment credential. A fixed diagnostic identifies whether
the [database](https://developers.cloudflare.com/api/resources/d1/subresources/database/methods/query/)
or [Worker](https://developers.cloudflare.com/api/observability/telemetry/methods/query/) read was denied or unavailable.

```sh
node tools/experience/review.mjs --private
node --test libs/greenput/test/experience-operations.test.mjs
```

Private mode stays off in CI. The public workflow reports only completion, a generic review warning or failure to read all sources. It has no input for arbitrary SQL, branch, account selection or recipient. It creates no artifact and uses the existing repository Cloudflare bindings. If a provider refuses a read, record the coverage gap and confirm the approved read scope. Do not grant additional rights implicitly.

## Four reads per run

1. Select the exact production GreenPut database by name.
2. Read a bounded indexed time range of API errors. Reduce browser reports, sign-in, reports, lead intake and other server failures to fixed categories in SQL. The query stops at 5,001 rows and discards an oversized interval. No free text, routes, credentials, addresses or row identifiers leave the store.
3. Group existing Worker HTTP events for the tenant site and lead store by service and status. Ignore non-HTTP invocations. Missing requests, unavailable reads and sampled counts are distinct states.
4. Check the exact public GreenPut contact URL separately. General 404s can come from unrelated traffic. A known broken link deserves a targeted page check.

These are three independent reads after database selection dependencies. None runs on a visitor request. Browser errors remain reports, not verified causes. An unsampled group with at least three matching errors in one window prompts investigation. A smaller or sampled signal remains on watch. This is an initial noise filter, not a service guarantee. Always check severe failures directly regardless of count.

## From signal to release

Reproduce the behavior offline in a supported browser, add a regression that fails before the patch and passes after it, then use the normal reviewed release path. Compare the first full post-release window with the earlier window. A quiet window alone cannot demonstrate a successful fix.

| Signal | Reproduction |
| --- | --- |
| Passkey verification | Check the explicit button and conditional autofill against the existing server requirement. |
| Reports | Use unequal nonzero periods, increased text, mobile widths and keyboard navigation. |
| Intake or browser errors | Test an invalid submission, interrupted request and retry with simulated data and providers. |
| Contact page | Check the link, public contact action and policy pages while signed out. |
| Worker errors | Compare the deployed revision, expected host matrix and synthetic checks before attributing an incident to an interaction. |

The design uses [Cloudflare grouped log calculations](https://developers.cloudflare.com/workers/observability/query-builder/) and [D1 index guidance](https://developers.cloudflare.com/d1/best-practices/use-indexes/). The fixed categories follow [OpenTelemetry guidance on sensitive data](https://opentelemetry.io/docs/security/handling-sensitive-data/). Separating observed symptoms from possible causes follows [Google SRE monitoring guidance](https://sre.google/sre-book/monitoring-distributed-systems/).
