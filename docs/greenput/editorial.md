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
