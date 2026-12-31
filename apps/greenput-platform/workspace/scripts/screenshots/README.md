# GreenPut marketing screenshot recipe

1. In an isolated checkout of the intended serving revision, run
   `pnpm nx run platform:build` from this workspace. Serve the built app
   locally or fulfill its assets in an offline Playwright Chromium context.
   Keep the app CSP and bundled fonts. Block external HTTP and WebSocket
   requests; fulfill only the fixture calls the route needs.
2. Capture populated views in light and dark. Use a 16:10 desktop viewport
   at 1280 × 800 or 1600 × 1000, and a touch viewport at 390 × 852 CSS px
   at 2×. Capture the phone viewport for artwork and the full page for
   review. Wait for fixture text and fonts, then check reflow, visible
   amounts and dates, and browser errors before encoding WebP.
3. Keep contact details fictional with `example.com` addresses. Use a
   fixture workspace and stable IDs, freeze the browser clock, and pin its
   time zone. Use no production cookies, credentials, customer records,
   provider calls, mail/SMS sends or payments.

| Surface                   | Source and fixture                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Business portal           | `/dashboard`, `/jobs`, `/jobs?view=calendar&week=YYYY-MM-DD`, `/leads` (list or pipeline), `/customers/:id`, `/estimates`, `/jobs/:id`, and `/settings`. Use the app's normal `{ data, meta? }` wire shape with an authenticated owner, one workspace, linked jobs, customers and estimates, and a dated calendar.                                                      |
| Customer portal           | `/portal` uses a separate customer session. Mock `/api/portal/me` with `{ data: { consumer } }` and rooms, jobs, estimates and invoices with `{ data: [...] }`. Match the provider room to the records by `workspaceId`. Include a scheduled appointment, a sent estimate, a paid invoice and seeded conversation events. Render `customer-portal.webp` from this view. |
| Invoice                   | `/api/jobs/:id/invoice` or the shared [`generateInvoiceHtml`](../../libs/shared/documents/src/invoice.ts) renderer. Use two or three line items, exact integer cents and matching totals. Capture the document and its print affordance.                                                                                                                                |
| Signup confirmation email | [`brandedVerificationEmail`](../../../../../libs/greenput/src/email-template.js) renders the tenant website signup template. Pass a synthetic brand, six-digit code and example link. Capture the returned HTML in the browser as a template preview.                                                                                                                   |

The signup template is for a tenant website, separate from customer portal
access and invoice delivery. Keep marketing labels and alt text consistent
with the flow visible in the capture. Keep mock HTML and fixtures local.
Record the revision, route, viewport and theme, then copy only reviewed
WebPs into marketing assets.

## Current capture sources

Use the single Rivertown Electric workspace from [seed.sql](seed.sql) for
the business and customer portals, proposal, invoice and verification email.
Read its name, phone, email and address from the row with slug `demo`.
The illustrated AI booking is a separate example with that same shop.
Keep its price, time and scoped consent consistent through the receipt.
The invoice capture uses JOB-1037. Verify its line items against the seeded
total and review the narrow phone version before replacing the desktop image.

The reference capture uses app revision c1d1e6ba with profile change 8b7c0b33.
Use 1280 x 800 for the desktop and 390 x 844 for mobile. Check all nine jobs
and six weekly calendar blocks. For the portal, assign the seeded EST-1019
to the fixture customer in memory only. Show JOB-1037 at $290 on both the
invoice and portal. Render the invoice and confirmation at 1600 x 1000.
Never send an email or change a hosted workspace to capture examples.

## Hero exports

Frame Today on desktop with Jobs on phone for the business image. Pair the
customer conversation on phone with the customer's desktop records. Use the
actual screenshots only. Preserve readable document totals in feature tiles.

- Export the two 1200 × 1200 WebPs to `apps/platform/src/routes/shared/{business,customer}-preview.webp`.
  Vite fingerprints the files. Check `/login`, `/portal/login` and `/recover`.
- For the public waitlist, keep the full frames inside a 1440 × 960 WebP
  under 240 KB each. In the root workspace, store the base64 bytes in
  `services/tenant-site/tenants/greenput/photos.json` keyed by
  `/_bn/media/{role}-{first 16 hex digits of SHA-256}.webp`. Match the URLs and
  alt text in `services/tenant-site/src/showcase.js`. Verify that only the GreenPut
  apex serves those images and both links still go to the waitlist.
- The full site is mounted at `private.greenput.com/site` for the owner.
  Verify its Home, Features and Guides images independently of the waitlist.

## Legacy desktop references

After the build, `node scripts/screenshots/capture.mjs` runs the in-process
SQLite and Worker harness against [seed.sql](seed.sql). It prints a fresh OS
temporary directory for the desktop samples. Set `CAPTURE_PNG=1` to write
PNGs beside the WebPs or `CHROMIUM_PATH` to use a cached Chromium executable.
This legacy harness can load public Google Fonts. Its `proposal-sample.webp`
shows a tenant proposal at `/proposal/:id`, a separate surface from
`/portal`. Treat these outputs as local references.
