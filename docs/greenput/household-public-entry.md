# Household public entry

T940307 public-entry slice: before launch, the canonical household site retains its existing waitlist. A published household release cannot render its marketing draft publicly. Launch requires the usual owner publication authorization and the explicit HOUSEHOLD_APP_ENABLED flag.

After launch the apex serves only the shared BaseNative sign-in link for the application. Public aliases redirect only their root; the page sends no analytics, presents no signup or private links, and does not advertise private records. If the application is disabled or the publication state is unavailable, the entry is withheld. The read-only preview host cannot render the activated household revision.

Previously delivered unsubscribe links remain usable without allowing re-enrollment. This change neither enables the household application nor provisions its database or identity. The maintenance workflow, distinct owner-only store, member isolation and staging verification remain separate T940307/T650110 release gates. No host or live data settings are changed.

Run the synthetic tests with the repository's pinned Node toolchain:

    node --test services/tenant-site/test/household-public.test.mjs
