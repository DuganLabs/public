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

- Business desktop uses Alder Electric at 1280 × 800 on `9e5f499d7394f8d7a75e442ca9e6428a3f4dfa3a`.
  The light tiles show Today, Jobs, Leads, a customer and the weekly calendar.
  The Business hero pairs dark Today with light Jobs on the compact 390 × 844
  mobile shell from `a9e9cf90c181f7416f0ec53e9b10c3190de62f64`.
- Customer uses Cedar & Circuit Electric on `/portal` at `9e5f499d7394f8d7a75e442ca9e6428a3f4dfa3a`.
  The light 1600 × 1000 desktop and dark 390 × 852 phone use the same sample job.
- The Northline Electric invoice and signup email use the renderers in the
  table at `955036eb42f116b59e96f8e02a137776dc89c1a4` in light mode at 1600 × 1000.
  Check both at 390 × 844 before publishing a replacement.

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
