# Household public entry

T940307 public-entry slice: before launch, the canonical household site retains its existing waitlist. A published household release cannot render its marketing draft publicly. Launch requires the usual owner publication authorization and the explicit HOUSEHOLD_APP_ENABLED flag.

After launch the apex serves only the shared BaseNative sign-in link for the application. Public aliases redirect only their root; the page sends no analytics, presents no signup or private links, and does not advertise private records. If the application is disabled or the publication state is unavailable, the entry is withheld. The read-only preview host cannot render the activated household revision.

Previously delivered unsubscribe links remain usable without allowing re-enrollment. This change neither enables the household application nor provisions its database or identity. The authenticated maintenance workspace uses the shared primary owner session and the separate HOUSEHOLD_DB with migration 051. The application never falls back to the site or GreenPut business stores. Live binding identity, host configuration and staging verification remain separate release gates. No host or live data settings are changed.

Run the synthetic tests with the repository's pinned Node toolchain:

    node --test services/tenant-site/test/household-public.test.mjs

The opt-in app host is app.theduganhouse.com. Guest reads receive the owner sign-in page; only the verified mapped primary owner can use maintenance. Native project and task forms, revision history and the JSON project route use the same scoped operational store. The app does not expose device controls, subscription changes, telemetry or billing. Switching the primary owner identifier yields a separate maintenance history; restoring that identifier restores its own history.

Offline verification commands:

    node --test services/tenant-site/test/household-projects.test.mjs
    node --test libs/greenput/test/projects.test.mjs
    node --test services/tenant-site/test/household-projects-browser.mjs

The browser suite checks keyboard and touch, JavaScript disabled, light and dark themes at 320, 390, 768 and 1440 pixels. It uses an in-process synthetic owner and database; screenshots are ignored under dist/audit/household-projects. This is not live credential or infrastructure activation evidence.