# VisitNorthwood calendar grouping

The event calendar is derived from the site's published, immutable event
articles. Each entry uses only the organizer's sourced calendar date, optional
inclusive range and optional local clock time. Date-only events use UTC until
the operator explicitly confirms a local calendar zone. The registry field
`eventTimeZone` is accepted only for a reviewed IANA zone or UTC on a tenant
with editorial and events capabilities. The VisitNorthwood registry does not
currently specify this field. An author, browser clock, venue string or
reader's location cannot change the policy.

An authorized primary owner may enter an event in the existing private
`/publish/articles` editor when explicitly enabled for that tenant. Provide an
organizer source URL, full date and public venue. Leave the time and zone blank
for date-only records. Timed events require the organizer's IANA name or UTC.
Skipped or repeated clock times and reversed ranges are invalid. Preview the
generated `/preview/events` calendar before explicitly publishing a revision.
The public `/events` collection is available only from an active release with
the existing separate publication and launch flags. There is no new production
configuration and no publication, data migration or launch in this change.

An event remains in **Today and upcoming** through its final day. Date-only
events cross midnight in the reviewed tenant zone (or UTC); timed events cross
midnight in the organizer zone. At each read the calendar recomputes the day
before rendering and ETag comparison; no scheduled job or database write
changes its group. Draft preview is authenticated and uncached, sends no
provider request, and prints the source link as text.

Synthetic verification runs with:

    node --test libs/greenput/test/event-calendar.test.mjs libs/greenput/test/experiences.test.mjs services/tenant-site/test/visitnorthwood-event-zone.test.mjs

The Worker test can also use the exact local dry-run bundle by setting
`TEST_EVENT_WORKER` to its path. Fixtures cover UTC, two daylight-saving
boundaries, a fractional offset in Intl fallback, organizer-zone precedence,
revalidation, invalid records and tenant isolation. These fixtures do not
establish VisitNorthwood's location or actual event facts.

A saved calendar or directory address can outlive its final listed entry. The response stays HTTP 404 and unindexed; it offers the generated public article list only when that list exists in the currently released site. The recovery page does not reveal the earlier listing's dates, organizer or venue. Later article summaries are shown newest-addition first; edits and cancellations retain the existing URL and do not claim a new entry position. Repeated event titles retain the reviewed date, organizer clock, zone, venue and summary in the link name. Only otherwise identical public rows add their own visible destination path; correcting one occurrence removes the extra path while the others remain readable.
