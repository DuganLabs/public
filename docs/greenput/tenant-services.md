# HiPower service estimates and release review

HiPower uses the service definitions, state machine and rates published in its mapped GreenPut workspace. Site content cannot supply rates, questions, credentials or approval. The public apex stays on its coming-soon page. These tenant views cannot authorize access or publish a service.

## Configure a workspace service

The ordinary service profile in **Services** in **Settings** stays available independently. The API advertises revision editing only for the workspace selected by the server's `SERVICE_AUTHORING_WORKSPACE_ID` and a verified, current owner or administrator of an active mapped business. The setting is absent by default. A client cannot select a different business. `GET /api/workspace` returns the capability, and `/api/services` checks the session and workspace again.

1. Choose the service, enter its customer-facing description and define each qualification question, reason and required answer. Enter the hourly rate, priced minutes and total range spread.
2. Preview the computed range and appointment length. A 75-minute service at $240 per hour with a 10% spread quotes $285 to $315 and reserves 90 minutes.
3. Save a revision. A conflicting save requires a fresh read and a new decision. Check the proposed questions and pricing against the current publication before confirming.
4. Publish the reviewed revision in GreenPut. The previous tenant mapping becomes stale. A separate site release must select the exact published revision. Withdrawal stops new estimates and preserves historical evidence.

### Release order and recovery

Confirm the existing 049 business mapping and 052 revision schema in the target environment before any opt-in. The booking continuation also uses 059. No migration, runtime setting or tenant approval is part of this code change. Ship the API and the legacy tenant quote reader with the managed-service exclusions before enabling any editor. Verify that a withdrawn or unmapped service cannot reappear through an older template with the same slug, even from a cached link. Then verify the compatible Settings client against that API. Keep the public coming-soon page in place.

To stop authoring, remove the workspace opt-in through the approved release process. This does not withdraw existing publications. Roll back the client first. Keep the exclusions in both readers while any managed history exists. Restoring an older quote reader without those checks can expose a stale template. Reconcile open sessions and approved site mappings before changing the readers.

### Rehearse with synthetic data

Build the GreenPut platform in its workspace with the existing Vite configuration. From the repository root, run the commercial journey in an offline checkout with Chromium available.

```sh
(cd apps/greenput-platform/workspace && pnpm exec vite build --config apps/platform/vite.config.ts)
node --test services/tenant-site/test/calendar-geometry-browser.mjs
GREENPUT_SERVICE_BROWSER=1 GREENPUT_CONTRACTOR_BROWSER=1 HIPOWER_INVOICE_BROWSER=1 pnpm exec nx run tenant-site-worker:commercial-journey
GREENPUT_SERVICE_BROWSER=1 GREENPUT_CONTRACTOR_BROWSER=1 GREENPUT_REVERSE_SCHEMES=1 pnpm exec nx run tenant-site-worker:commercial-journey
```

The browser uses the compiled app, its declared content security policy and local Worker dispatch. Each synthetic operator has an isolated session and in-memory database. The checks cover first publication, a lost save response, withdrawal, replacement, separate site approval and booking. A simulated payment exercises record matching only. It does not establish settlement or merchant adoption.

The contractor cases follow one replacement service through the owner-gated HiPower estimate, permission grant, appointment selection and job history. The GreenPut operator uses a separate synthetic workspace session. The operator starts and finishes the visit in Today, then checks the customer and amount before issuing an invoice in Jobs. The phone drops the response after the write. Reopening the invoice must recover the original link with exactly one job, one invoice, one pending platform fee and zero customer payments. The test never shares the link.

The calendar check moves 15, 30, 60 and 180-minute visits to 08:15 by touch and keyboard. Each move must preserve the end time relative to the new start, leave the next appointment reachable and write only once. Both themes must keep the event label, time, focus ring and drop target legible.

In the credited booking, open the $300 invoice review in one tab and approve a $19.99 credit in another. Confirming the old review must return 409. The job stays completed with no invoice link, issue date, paid date or billing event. Reopen the review and check $280.01 before issuing the invoice.

A simulated processor success and its replay produce one payment record. Before the staff mark, the customer list and detail must both show zero jobs marked paid. After the mark both must show one job at $280.01, even when the phone loses the response. The $5 platform fee stays pending. A separate control verifies that a staff mark alone creates no payment. Independent merchant delivery and settlement evidence are still required.

The shared invoice link and private invoice currently reflect later edits to the job title and site address. The issue date, recipient and amount stay unchanged in this rehearsal. Staff notes remain private. The operator must review whether issued documents should reflect later edits before commercial acceptance.

### Job review compatibility

Release the API with reviewed change-order approvals before the Jobs client. The client submits the reviewed job total in cents to `POST /api/change-orders/:id/approve/reviewed`. A missing endpoint cannot authorize a fallback to the older approval action. A conflict requires another review. On an uncertain billing response, refresh the job and calendar before taking any action. A staff mark alone cannot prove that a payment settled. For rollback, revert the client first while the API still accepts the older request format.

## Review a service privately

The primary owner can review **Service estimates** at `admin.hipowerinc.com/services` when estimates are enabled and a publication is explicitly mapped. Select a service and answer the questions. The server checks the revision and replays the answers on each request. A changed or withdrawn publication invalidates the form. The estimate alone saves no contact details, makes no reservation and creates no lead.

**Service readiness** at `admin.hipowerinc.com/service-readiness` also requires the mapped provider operator and a current verified owner role in that workspace. The operator mapping, business and publication evidence are checked on each read. The route accepts GET and HEAD. It has no release action.

- **Eligible estimates** shows each verified revision, price, duration and a collapsed preview of qualifying and review outcomes. Its links stay inside the private admin site.
- **Needs review** identifies a mapping by its position in the approved list. It gives a reason when evidence supports one. A replacement needs separate review. A missing or ambiguous record reveals no questions, pricing or identifiers.
- A failed read returns an unavailable page with a retry link. A missing operator role denies review. Neither result implies that an appointment is available.

The worker uses the same eligibility query, compiler and time grid for private review, estimates and request eligibility. For example, a 09:10 opening allows the first visit at 09:30. A 90-minute visit and 30 minutes of travel require an 11:30 close. A fitting weekly window does not establish live capacity or address eligibility.

## Configuration and evidence

`HIPOWER_ESTIMATES_ENABLED` gates both screens. `HIPOWER_SERVICE_RELEASES` maps up to twelve service slugs to exact publications in the workspace configured by `TENANT_WORKSPACES`. `GREENPUT_PROVIDER_OPERATOR` must match the primary owner and workspace for readiness. No mapping is inferred from a hostname or form. A linked account, explicit terms, sharing permission and confirmation remain separate [request and booking steps](service-requests.md).

Run the following checks in an existing development checkout with the repository dependencies available.

```sh
node --test services/tenant-site/test/service-estimates.test.mjs services/tenant-site/test/service-readiness.test.mjs
node --test services/tenant-site/test/service-estimates-browser.mjs
```

The fixtures use synthetic data and an in-memory database. The browser checks run offline with scripts disabled and the page's content security policy enforced. No service, migration, billing change, public launch or account enrollment is activated by these tests.
