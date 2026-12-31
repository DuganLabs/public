# Portfolio evidence

The [existing index job](../../.github/workflows/ci.yml) includes ei.json in its seven-day archive. No new workflow, browser matrix, model or visitor event. Reproduce from a clean tracked checkout after frozen installation and index generation.

```sh
export EI_FILE=repo-index/ei.json
node tools/experience/portfolio.mjs > "$EI_FILE"
node --test tools/experience/portfolio.test.mjs tools/experience/history.test.mjs
node tools/experience/owner-browser.mjs
node tools/experience/warm-picker.mjs
```

## Reading the graph

The envelope carries a digest of the schema-versioned JSON, Git SHA and committer time. Nx supplies Worker dependencies and the index supplies configured production patterns. GreenPut policy, seed host catalog and configuration are independent inventories. None establishes serving. Consumers are tenant slugs. A route ID includes its host and path. Stable layer and implementation names identify definitions across line moves. Read source references against the snapshot SHA.

The collector runs local seeded Workers and the T4BS server templates with empty state. It instruments synchronous component calls only in the collector. Page edges distinguish composition from calls. Layout recognition uses ordered rendered main-region markers and the dedicated signup rule, one primary shell per view. Raw control implementations, conditional routes, unrendered package factories and alternate states may be missing. Token counts measure references in delivered CSS, including fallbacks and inactive rules. Direct selector edges cover the button and field base rules. DTCG declarations and mode overrides are inventoried separately from kit properties. Identical names never establish provenance. Unobserved means unused in this sample only. Named platform, docs and storefront patterns are additional source evidence. A future mount neither changes a route nor grants access.

* Layout average divides the sum of distinct observed layout IDs per tenant by tenants with at least one identified layout.
* Reuse divides observed definitions with two or more distinct tenants by all observed definitions in that layer. Per-domain reuse restricts the denominator to that domain's observed set.
* Adoption divides identifiable BaseNative calls by identifiable calls in the same layer. Report view coverage alongside it. Do not average layer percentages or infer call counts from imports.
* Presentation counts one nonblank, noncomment physical line with CSS file content, explicit HTML tags or recognized CSS in template strings per tracked source path. BaseNative package and site kit code is shared. Other identified markup is outside BaseNative, including legitimate domain design and other shared libraries. This is a conservative proxy, not the proportion of all code that could be eliminated. Count ambiguous markers separately. Exclude other logic, test, generated, vendor, extracted compatibility and build sources. Exact cross-file runs of four or more trimmed presentation lines are review leads, never an automatic deletion instruction.

## Regression history

[Reviewed signatures](../../tools/experience/regressions.mjs) group related changes and reports. Preserve prior observations when adding a new version. Link the relevant test and change, and confirm a recurrence only with a new observed failure after verification of the earlier fix. Presence of a test does not prove execution. The [Estimates picker change](https://github.com/DuganLabs/public/pull/846) has a matching [serving check](https://github.com/DuganLabs/public/actions/runs/52878470153) and production Pages deployment. This proves release of the code. The phone retest, cache cause and end-user recovery remain unknown.

## Reading and running EI

Production observations use one immutable key per promotion and attempt. A failed preflight and verified retry remain separate even if they share a build. Transient D1 errors get at most three attempts with the identical statement. Diagnostics include the operation, attempt and HTTP status only. Status zero means no response was received.

After recording current evidence, the existing writer checks the last twelve completed main promotions against retained keys, inspects up to three gaps and recovers at most one per event. Recovery requires an owner promotion job that ran the writer, a matching attempt and digest-checked release archive, and an independently matched successful main build. Historical recovery omits the current content pointer. The job never promotes an artifact again or changes release eligibility. Expired archives, older gaps and missing build evidence can leave history incomplete.

The [private hub](https://private.duganlabs.com/) links directly to [PM Boards](https://private.duganlabs.com/pm), [Experience Intelligence](https://private.duganlabs.com/pm/ei) and the [email subscription scorecard](https://private.duganlabs.com/scorecard). PM Boards retains the portfolio, board, brief and JSON URLs. The scorecard covers the GreenPut double opt-in flow only. Expand a domain to see denominators, samples and errors. Preliminary rates describe the observed sends. Missing history cannot satisfy the existing [acceptance gate](../runbooks/greenput-email-subscribe.md). The read-only test role retains scorecard access and cannot open EI.

For EI, the server requires the existing primary owner role on that exact private origin. No reader session or public query grants access. The views use the shared project board, with no user tracking. History lists 30 revisions. Delivery groups up to 50 promotion observations, deduplicating target and deployment for frequency and median lead time. This is an observed sample. There is no inference of incidents, recovery, rework, physical iOS success or real completion from a quiet window. Repeated builds compare push run identities for the same workflow and source. Repeated job names are a separate within-run signal.

The [writer](../../tools/experience/record.mjs) is disabled by default. With explicit production approval apply [portfolio.sql](../../tools/experience/portfolio.sql) to the verified gp-tenant-site DB binding (dl-leads) and set the repository variable EI_PORTFOLIO_ENABLED to true. The additive tables are independent of the synthetic PM proof and of tenant publication writes. The existing production job reads its own release receipt, the exact owner main run and its bounded digest-verified index. It records only the graph and selected delivery fields, plus registered published revision numbers as observed at insertion. The deployment token must already have access. A missing permission is a gap. Never expand grants to clear it. Clear the flag to stop writes and retain existing records. Missing schema yields an unavailable view. Failed observation cannot authorize or block release.

Source-only merges remain in the index archive. D1 receives history at production promotion attempts with a matching available CI index. A missing graph or a concurrent unfinished CI run leaves a gap. The current D1 publication pointer on the domain page is independent of the historical observation. Neither establishes a publish or rollback time. Package versions describe the source release manifest only. The warm picker probe in the existing browser job loads the older immutable paths with inert sentinel bytes, upgrades to the current shared assets on loopback, then checks both trigger counts and actual HTTP cache reuse. It exercises Chromium without customer content. The compiled journey matrix is admitted only when its build and module digest match the verified promotion.
