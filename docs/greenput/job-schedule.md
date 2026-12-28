# HiPower job schedule

The owner opens **Job schedule** at `admin.hipowerinc.com/jobs`. This read-only view requires `HIPOWER_JOBS_ENABLED`, the mapped primary owner, a current verified business owner and the matching active workspace. The [separate account](service-requests.md) keeps its own session.

| View | What to compare |
| --- | --- |
| `/jobs?view=requests` | Unbooked requests, short references and contact consent |
| `/jobs` | Current appointment and saved time zone for that reference |
| `/jobs?view=history` | Historical jobs, recorded work and optional invoice evidence |

The operator invoice disclosure needs `HIPOWER_INVOICE_REVIEW_ENABLED` set to the string `true`. Customer history switches cannot enable it. Check the line totals including signed credits, invoice total and up to three recent matching payments. A manual job mark cannot establish collection. A refund status does not establish how much was refunded. Settlement, balance, void status and customer acceptance remain unverified. A GreenPut lead fee is a separate platform record.

Both invoice copies exclude team notes and private request references. The same document policy permits the fixed Print action. A stored day is shown in UTC, independent of system time zone.

## Reproduce offline

With both workspaces' pinned dependencies and Chromium already available, run these commands from the monorepo root. The last line is optional browser and PDF evidence using PowerShell.

```powershell
node --test services/tenant-site/test/job-schedule.test.mjs services/tenant-site/test/service-requests.test.mjs services/tenant-site/test/request-history.test.mjs services/tenant-site/test/request-summary.test.mjs
node --test services/tenant-site/test/job-schedule-browser.mjs services/tenant-site/test/service-requests-browser.mjs services/tenant-site/test/request-summary-browser.mjs
pnpm exec nx run tenant-site-worker:commercial-journey
$env:HIPOWER_INVOICE_BROWSER='1'
pnpm exec nx run tenant-site-worker:commercial-journey
```

The journey starts with a synthetic published offer. It follows one booking through delivery, credit, invoicing, a declined payment and retry, duplicate and delayed events, manual marking and contact withdrawal in separate scenarios. It uses local handlers, a mocked processor and offline Chromium. The browser run writes screenshots and Letter PDFs under `dist/audit/hipower-invoice/`. No command here deploys a Worker, runs a remote migration or sends a provider event.
