# HiPower service estimates and release review

HiPower uses the service definitions, state machine and rates published in its mapped GreenPut workspace. Site content cannot supply rates, questions, credentials or approval. The public apex stays on its coming-soon page. No route in this change publishes a service or enables access.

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
