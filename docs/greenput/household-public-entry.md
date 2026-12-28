# Household public entry

T940307 public-entry slice: before launch, the canonical household site retains its existing waitlist. A published household release cannot render its marketing draft publicly. Launch requires the usual owner publication authorization and the explicit HOUSEHOLD_APP_ENABLED flag.

After launch the apex serves only the shared BaseNative sign-in link for the application. Public aliases redirect only their root; the page sends no analytics, presents no signup or private links, and does not advertise private records. If the application is disabled or the publication state is unavailable, the entry is withheld. The read-only preview host cannot render the activated household revision.

Previously delivered unsubscribe links remain usable without allowing re-enrollment. This change neither enables the household application nor provisions its database or identity. The maintenance workspace now uses the shared private-application gate, checks the published canonical household manifest, requires the verified mapped primary owner, and uses a distinct HOUSEHOLD_DB with migration 051. It rejects missing bindings and aliases of the site, business or game stores. Owner-scoped lists, direct reads, writes and history remain isolated across owner changes. Live host, credential, database and staging verification remain separate release gates. No host or live data settings are changed.

Run the synthetic tests with the repository's pinned Node toolchain:

    node --test services/tenant-site/test/household-public.test.mjs

Run the in-process synthetic maintenance checks (no live records, credentials or network):

    node --test services/tenant-site/test/household-projects.test.mjs
    node --test libs/greenput/test/projects.test.mjs
    node --test services/tenant-site/test/household-projects-browser.mjs

The browser rehearsal covers real Worker responses and redirects, keyboard and touch, scripts disabled, and 320, 390, 768 and 1440 pixels in both themes. It checks task creation, editing, read-only history, private response policy and no unexpected destinations. T940307 implementation is covered by merged PRs #594 and #597; T650110 adds a combined synthetic owner transfer and restoration across maintenance and renewals in the same isolated household store. Each owner is denied direct reads and writes to records created by the other owner. Reversal restores the original records. A stale renewal confirmation cannot write a record belonging to another owner. The business and site stores remain untouched. The maintenance browser proof requires actual keyboard focus, contrasted native disclosure underline and tinted background, plus the forced-color outline. No release has been performed.
