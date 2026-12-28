# Publish sourced editorial collections

The existing tenant-specific primary-owner publishing editor supports the
reviewed collections listed in the tenant registry. Open the private
`/publish/articles` workspace only when publishing has been explicitly
enabled for that tenant.

| Tenant | Collection | Source details |
|---|---|---|
| VisitNorthwood | Events and directory | Organizer dates and venue, or business service area |
| WarrenMD | Timeline | Historical year, month or full date at the source's precision |
| WarrenDugan | Projects | Project date, month or year as sourced |
| BoxSized | Regular articles | Plain editorial articles, optional verified source |

All collection entries and WarrenMD records require a public HTTPS permalink
without credentials, a query or fragment. The editor checks the URL format,
not its truth or reuse rights. Add the optional source citation only with
a source. A business listing is editorial information, not a verified
business claim. Enter only facts reviewed against the source.

Saving creates an immutable private revision; it does not publish. A listed
entry appears in its collection, article index, feed and sitemap only after
explicit publication, separate launch and any earliest UTC release. Direct-link
entries remain unindexed and out of discovery. Holding an entry is a separate
draft change; publish the revision to withdraw it. Previous releases remain
reviewable and restoring one is explicit. Source details, release dates,
holds and discovery are preserved on subsequent corrections unless explicitly
changed. A held or scheduled entry is not public. The private preview is
authenticated, uncached and free of live actions or source navigation.

The generated directory is alphabetical, with locally filtered published
names, service areas, categories and descriptions. Query matching folds
accents, case and equivalent typographic punctuation without rewriting text;
categories preserve the displayed taxonomy. Filtering changes only the
current document. There is no submission, index endpoint, stored preference,
tracking or network query. Without scripts the entire list remains visible.
Ambiguous identical listings include their own public path.

Timeline and project order uses the source's original date precision, without
inventing a day or converting historical dates between zones. The calendar
uses the [reviewed event-zone policy](event-calendar.md). Corrections regenerate
the conditional RSS/HTML validators from reviewed content while retaining the
source-specified release date. A cancellation can become a regular article on
its original address when incompatible event fields are cleared. Rollback
restores the earlier reviewed collection.

Local acceptance uses real in-memory SQLite migrations and synthetic tenant
records:

    node --test services/tenant-site/test/editorial-collections.test.mjs
    node --test services/tenant-site/test/editorial-directory-browser.mjs

Set `TEST_COLLECTION_WORKER` to the exact local dry-run Worker artifact to
repeat both against the compiled bundle. The browser checks eight widths and
theme combinations, source navigation, filter revalidation and the script-free
list. There is no domain activation, real source assertion, provider permission,
owner-account change, or production migration in these checks.

### Linked work, search review and restore impact

The owner-only publishing editor provides author and category profiles and optional linked credits. A biography is plain text and requires a public HTTPS source; draft previews display the source as text. Summary-only profiles remain valid. Public profiles are generated only from currently listed linked entries in the released revision; held, scheduled, unlisted, or ambiguous-credit entries do not populate public profiles or discovery. An older client cannot silently clear saved search fields or credit references. Publication and restoration reject unresolved linked credits, except held articles that are being withdrawn.

Each article can override its page title and search description independently of the reader-facing headline and summary. The editor shows saved metadata and the selected discovery mode, and a site-level noindex policy still controls public discovery. BoxSized uses the same local-only list filter as the VisitNorthwood directory, with published title, summary, category, and resolved byline, rather than article body or a separate search service. Its generated index stays navigable without script.

The revision review compares the current marketing revision, not the working draft, with a selected earlier published revision. It reports visibility, release time and calendar/directory detail changes across every affected path; later groups can be expanded. When integrity evidence is unavailable, it reports that comparison is unavailable instead of inventing results. The separate restore action retains the stale-generation and primary-owner checks. This review does not restore a revision or alter the coming-soon policy on its own.
### Reader channels

A released editorial home, generated collection, approved profile, or listed article offers a first-party RSS link and a matching HTML/HTTP alternate link. A 304 response retains the same discovery headers. The home shows only a small sample of released listed summaries. Held, future, unlisted, draft, private, and legal surfaces never offer the reader discovery links. Pausing the publication removes the links as well as its feed. The site-wide indexing policy still applies.

Email is a separate choice. A published home must contain exactly one reviewed double opt-in email signup form before the publication can advertise it; a missing, repeated, unrelated, or single opt-in form leaves RSS available without a new email choice. The server reuses the tenant's existing disclosure, verification, and withdrawal flow. The choice itself does not create an account, start a provider action, or promise delivery. Code and signed-link confirmation acknowledge the address and keep existing delivery restrictions and opt-outs intact. RSS is not tied to email and does not request a contact address.

### Editorial picker behavior

The article editor progressively enhances its native single selects, date/time inputs and UTC release field with the shared BaseNative anchored picker. The selected value stays on the actual native control; typeahead, navigation and Escape never save a draft. Linked profile choices expose the public profile slug separately from the title, with long labels stacked. The generated BoxSized article index and VisitNorthwood directory use the same picker for their local category filter, leaving all rows visible with scripts disabled. Only these trusted surfaces emit the nonce-bound controller, reserve one SVG sprite and use the shared keyboard/touch semantics. At 320 CSS pixels with doubled text the editorial form remains within its grid; changing theme or cancelling the picker leaves fields intact. A selected date/time is not published until the existing explicit draft-save and publication steps.

### Project inquiries (dormant)

WarrenDugan project correspondence is independent of reader subscriptions,
lead delivery and contractor routing. Only a listed, current public project
can advertise the dedicated inquiry form. Both the tenant and LEADS Workers
require the existing explicit inquiry opt-in, and the tenant also requires its
reviewed publication and launch settings. The form is pinned to its release
and dedicated disclosure. A changed or removed project or a pause during
verification cannot add an inquiry. The primary owner can review a retained
question but only link the exact active published project; restoring the
prior revision restores the link. Marking it reviewed does not send email.

The separate encrypted store is covered by the existing subject-access/export
and erasure workflow even if intake is disabled; a legal hold stops erasure
and a matching withdrawal stops review. Retention and the purpose/inventory
entries are drafts, pending policy and legal review, with no automated inquiry
cleanup. No new DNS route, production flag, provider account or migration is
applied by this implementation. Release still requires explicit review.

Local acceptance: `node --test services/tenant-site/test/project-inquiry.test.mjs`
and `node --test services/tenant-site/test/project-inquiry-browser.mjs` with
`TEST_COLLECTION_WORKER` set to a local dry-run artifact. These use synthetic
in-memory data and stubbed bot verification, no actual delivery or provider call.

### Downstream editorial engineering acceptance

- [#681](https://github.com/DuganLabs/public/pull/681) verifies WarrenMD source decades, precision, private preview, canonical deep links, scheduled release, hold, direct-only and rollback. Its native browser tests cover both themes and four widths with no scripts.
- [#683](https://github.com/DuganLabs/public/pull/683) reports only the four publications' verified active released counts and next UTC time; hold, unlisting, withheld evidence, release boundaries, pause, rollback, corrupt/stale reads and no writes/tracking are checked by source tests and the read-only overview browser journey.
- [#688](https://github.com/DuganLabs/public/pull/688) retains article and author pagination, repeated-title URL context, stale generations, preview/return state, long CRLF event rescheduling with hold/listing controls and biography limits. The narrow targeted follow-up adds category page-two URL/invalid/stale proof and checks native discovery options, one chevron, credit-column fit at wide width, wrap at doubled text on phone, and unused collection fields absent on a new article. Existing shared [picker acceptance](../../services/tenant-site/test/editorial-picker-browser.mjs) covers active byline typeahead with 19 profiles, cancellation, exact native change, discovery, UTC release and filter controls; keep that evidence instead of repeating permutations.
- This is source engineering acceptance. [#692](https://github.com/DuganLabs/public/pull/692) pins the independent compiled product journey receipts; successful local browser tests are not a claim of production import, media-rights approval, verified live identities, claimant review or physical acceptance. The final operator-facing acceptance of an actual approved release, cleared media and approved factual imports is consolidated under T940102/T940103, with applicable identity/privacy under T940205. Do not activate a host, publication, provider or migration from these receipts.

The residual project-inquiry browser journey also followed the actual released project link, changed the footer appearance while retaining entered synthetic email/question/consent, submitted against the local mock verification and exercised the script-free confirmation and visible keyboard return to the original project. One inquiry and zero leads remained; no automatic contact was issued.
