# VisitNorthwood listing claims

The primary owner can record or withdraw a private decision about a published business listing. The review page creates no public badge, access grant, registration, onboarding, CRM record or message. It reads no leads or reader details. The public directory and listing pages remain unchanged.

## Review workflow

The feature is disabled by default. The exact admin host `admin.visitnorthwood.com` shows **Listing claims** on its private administration landing at `/claims` only with `VISITNORTHWOOD_CLAIMS_ENABLED` set to the string `true` and a verified primary owner. The Worker checks the configured owner subject, canonical site, directory capability and separate storage bindings. Preview hosts and delegated sessions cannot decide claims.

1. An independent trusted review process must first approve a claimant for a specific listing. Only synthetic tests supply this evidence today. The owner page has no endpoint for submitting or approving evidence.
2. The owner checks the published title, place, listing path, revision, claimant reference, review reference and expiry. **Record verified claim** submits a same-origin BaseNative form. A changed review, competing decision or changed publication generation requires a fresh review. Reload after a pause and relaunch or a rollback, even if the same revision reappears.
3. **Withdraw claim** closes the decision while retaining the original evidence scope and both owner decisions and times. The owner can still withdraw when publication is paused or evidence is no longer valid. Another decision requires a different approved review and a fresh form.

After a correction, **Recorded place** identifies the original branch on an inactive claim. The owner view checks that the archived revision belongs to the same tenant, matches both recorded hashes and included that listing when the claim was recorded. It also checks the approval window and revocation. A missing record or failed check shows **Unavailable**. The replacement address cannot stand in for the original. The owner can still withdraw using the original path and revision. The historical label grants no permission and stays off the public site.

## Working through the queues

When navigating by button, listen for the action followed by the public article path. The review number distinguishes competing reviews of one listing. Withdrawal identifies the recorded revision. Check the reference on the record before making a decision. The queue number is a navigation aid and carries no approval.

T343086 separates open claims from pending reviews. Each queue shows up to eight entries at a time, newest first. **Older claims** and **Newer claims** move through recorded decisions. **Older reviews** and **Newer reviews** move through evidence awaiting a decision. Each pair of links preserves the other queue's position. When both queues have entries, **Jump to reviews** and **Back to claims** move keyboard focus between the two headings.

Review eligibility is checked before taking a page. Only evidence for a released, indexed directory listing with the current revision and manifest digest can appear. Both queues check expiry again after loading the page and preparing its forms. An approval that lapses during that work is no longer offered. A prior claim with lapsed evidence appears as inactive. Previously recorded claims remain available for withdrawal even when the corresponding listing disappears.

Each link uses the time and numeric row position of a boundary record to locate the adjacent page. The URL carries only a direction and a numeric position per queue. Claimant references, evidence references and claim IDs stay out of the URL. These positions are temporary navigation aids. Open `/claims` again after storage maintenance or to see the latest additions.

If a boundary leaves the queue or a page empties, the Worker returns a private 409 page with no decision forms. **Refresh listing claims** restarts the affected queue and preserves any valid position in the other queue. Invalid parameters return 404. A decision always submits to `/claims` without page parameters and returns to the newest entries after success. Page positions never authorize an action.

## Storage and validation

[Migration 056](../../apps/greenput-platform/workspace/migrations/056-listing-claims.sql) adds two empty tables to `GREENPUT_DB`. The publication database remains in `DB`; the claim store must also be distinct from household and game databases. No seed or remote migration is included.

- `listing_claim_reviews` binds the VisitNorthwood tenant ID and listing slug to the exact marketing version and stored manifest SHA-256. References use `review_` and `claimant_` followed by 16 to 64 lowercase hexadecimal characters. The review stores approval, expiry and optional revocation times in UTC epoch milliseconds. Keep identity documents, contact details and verification material outside these tables.
- `listing_claims` preserves the reviewed scope and configured owner subject. A unique active slot per tenant and slug prevents competing claims. A review can be used only once. The conditional insert rechecks the full approved record, validity and decision history. A withdrawn claim cannot be reopened by resubmitting the form.

[The Worker](../../services/tenant-site/src/listing-claims.js) rechecks the active canonical marketing release and its digest before recording a claim. It resolves the exact business slug through the existing public directory collection projection; no parallel publishing filter is maintained. Drafts, scheduled listings before release, events and the signup page are ineligible. Each subsequent review rechecks publication and evidence. An invalidated claim is marked inactive and continues to block replacements until withdrawn.

When the last eligible review on an older page expires during a read, the owner sees a private refresh page. Refresh returns to the current reviews and keeps the position of the separate claims queue. Neither approval nor withdrawal is available from the stale page. If another review is still eligible on that page, only its own decision form remains available.

## Remaining work before activation

The trusted evidence process, operator permissions, retention policy and production approval remain pending. Publication and review use separate databases, so a concurrent release change can leave a decision inactive on the next read. No downstream permission or public status depends on these records. Any future onboarding or access workflow needs its own explicit authorization and current release check.

## Local verification

Run from the repository root.

```sh
pnpm exec nx run tenant-site-worker:test
node --test services/tenant-site/test/listing-claims.test.mjs
node --test services/tenant-site/test/listing-claims-browser.mjs
pnpm --dir apps/greenput-platform/workspace db:check
```

The Worker tests traverse 53 open claims and 53 eligible reviews in both directions, including tied times and newer ineligible entries. They also cover new arrivals, stale boundaries, malformed links, tenant isolation, paused publication and decisions from the oldest page. Chromium intercepts each request and redirect locally with networking and JavaScript disabled. Keyboard checks at 320, 768 and 1440 pixels and touch checks at 390 pixels cover navigation, recording, stale page recovery and withdrawal in light and dark modes. Screenshots stay under `dist/audit/listing-claims/`.
