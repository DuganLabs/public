# Household renewal calendar

T225541 gives the verified primary owner a private, date-only subscription calendar at `app.theduganhouse.com/renewals`. It is disabled by default.

## Track a subscription

Open **Renewals** from the household maintenance board. Enter a short service name and its next renewal date. The name can contain letters and up to four digits. Keep account numbers, contact information, payment details, passwords and private infrastructure details out of labels.

- **Add renewal** adds the date to the calendar. The earliest dates appear first.
- **Update date** records a new next date. The new date needs its own confirmation.
- **Confirm date** records that the owner checked the current date. The calendar never assumes a payment or advances a date automatically.
- **Stop tracking** removes the entry from the calendar and preserves its history. Any provider changes or cancellations must be handled separately.
- **History** shows additions, corrections, confirmations and stops, most recent first. Each correction shows the previous date and the replacement together, even if the earlier revision is on another history page. History and calendar pages each show up to ten entries.

If active subscriptions share a name, match the subscription number on
the heading, date field, action and History link before making a change.
The number follows the original addition even when the date moves to
another page. Returning from History takes you back to the matching entry.
The calendar checks for matching names across all pages.

When past dates precede the next renewal on this page or the next renewal is on a different page, use **Review** at the top. The link takes you to the first subscription due today or later, including when several share the date. Check its name and number. Tab moves to its **History** link. A past date stays on the calendar until you correct it or stop tracking it. Checking a date does not mark a payment as made.

Adding, updating or confirming returns to the page containing that entry in date order. A correction can move a service to an earlier or later page. A rejected date returns you to the saved date on its current page with the error linked to the field. The page number is a navigation aid. A simultaneous change can move the entry again, and a failed page lookup after saving returns to the first page. Check **History** before adding it again.

If someone corrected the date in another tab, your earlier confirmation cannot confirm the new date. Under **Current saved date**, choose **Review subscription** for the matching number. Check the name and new date before confirming.

If another tab stopped tracking the subscription, the conflict page shows **Last saved date** and a link to that subscription’s history. Check the number and the last recorded change. The page offers no further change to this entry. Choose **Calendar** to review active subscriptions separately, including any with the same name and date.

Dates stay in `YYYY-MM-DD` form without time zone conversion. Calendar labels use the current UTC day. History timestamps also use UTC. The server rejects impossible dates, including leap days in non-leap years.

## Review one subscription

Choose **History for** the service on the calendar. For a subscription you stopped tracking, open **History** and choose any change for that service. The subscription number distinguishes entries with the same name and date. The review shows the latest status and up to ten changes at a time, starting with the most recent. A stopped subscription shows its last recorded date and stays read-only.

When the selected change is outside the first ten, choose **Show change** to open the page that contains it. **Selected in History** identifies that revision even if a later correction arrived while you were reading. **All changes** returns to the full history.

Use **Older** and **Newer** to follow the revision numbers through to the original addition. Dates can move in either direction, and changes recorded at the same time still appear in the order they were made, newest first. A correction includes the previous date even when that date was recorded on another page. If someone adds a revision while you read, **Older** continues below the last change you saw. Reopen the review to start at the latest change.

**Calendar** returns to the active subscription’s current page, or the first page after tracking stops. **All changes** returns to the page containing the change you selected in History. When you opened the review from the calendar, it returns to the latest change for that subscription. The Worker calculates these destinations when it renders the review. Later edits can move them again.

## Isolation and activation

Both `HOUSEHOLD_APP_ENABLED` and `HOUSEHOLD_RENEWALS_ENABLED` must equal the string `true`. The [Worker](../../services/tenant-site/src/renewals.js) requires the exact application host, the compiled owner-only tenant, a verified active owner and the configured `GREENPUT_OWNER_ID`. An account on another tenant, a secondary owner or a preview cannot open this calendar.

[Migration 0001](../../services/tenant-site/migrations/household/0001-renewals.sql) belongs exclusively in the isolated `HOUSEHOLD_DB`. Keep it separate from the site and GreenPut databases. The handler rejects a missing binding or the same binding object reused for either shared store. Verify the underlying database identity separately before activation. The migration is standalone and seeds no subscriptions. Provisioning, migration and live activation remain pending.

The calendar stores the owner reference, entry reference, revision, action, label, date and record time. A conditional insert appends each revision while preserving earlier decisions. A stale form, an unchanged date or a stopped entry cannot overwrite history. The primary owner reference scopes every read and change. Changing the owner mapping cannot grant access to a prior owner's entries.

The BaseNative forms submit to the same origin with a host-only cookie and matching token. Review links use only numeric positions within the signed-in owner’s calendar and change history. The subscription number follows the order in which that owner added subscriptions, including those now stopped. Each read resolves that number again in the current owner’s records. A position grants no access. Labels, dates, account references and database identifiers stay out of URLs. Responses are private, uncached and excluded from indexing. This workflow has no public data endpoint, provider calls, payments, notices to recipients or device operations.

## Local verification

Run from the repository root.

```sh
pnpm exec nx run tenant-site-worker:test
node --test services/tenant-site/test/renewals.test.mjs
node --test services/tenant-site/test/renewals-browser.mjs
```

The tests use synthetic labels and isolated in-memory SQLite. They cover a leap day at the UTC boundary, identical labels and dates, stopped subscriptions, stale forms and owner changes. Offline Chromium runs with JavaScript disabled at 320, 390, 768 and 1440 pixels in light and dark themes. Add a renewal after ten past dates, use the shortcut by keyboard or touch, move a past date to the second page, reject an invalid correction and confirm the saved date. Open its history and return to the second page. Stop tracking after several changes with tied timestamps. From History, follow all 13 changes across both pages, check the earlier and replacement dates together and return to the full list. Screenshots stay under `dist/audit/renewals/`.
