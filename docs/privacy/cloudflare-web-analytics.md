# Cloudflare Web Analytics beacon: cookieless (duganlabs T63, brief F35)

Route taken: **Route B (document)**. The Cloudflare Web Analytics beacon (`libs/basenative/src/render.js` `beaconTag`, added by `libs/basenative/src/site.js` on public apex pages of sites with an `analyticsToken` in `content.json`) loads without a consent check, because Cloudflare's published documentation states that it sets and reads no cookie or other client-side storage. The consent requirement therefore does not apply to this beacon. Checked 2026-12-17.

## Sources (Cloudflare, quoted verbatim)

1. <https://www.cloudflare.com/web-analytics/> (Cloudflare Web Analytics product page, "Privacy first"):

   > Cloudflare Web Analytics does not use any client-side state, such as cookies or localStorage, to collect usage metrics. We also don’t “fingerprint” individuals via their IP address, User Agent string, or any other data for the purpose of displaying analytics.

2. <https://developers.cloudflare.com/speed/observatory/rum-beacon/> (RUM beacon for Web Analytics, "Privacy information"):

   > The RUM beacon script does not store any data in the browser or access any storage data, such as cookies, localStorage, sessionStorage, IP address, or IndexedDB. The data we collect is performance data from the browser performance APIs.

3. <https://developers.cloudflare.com/web-analytics/about/>:

   > Cloudflare Web Analytics does not collect or use your visitors’ personal data.

4. <https://developers.cloudflare.com/web-analytics/data-metrics/data-origin-and-collection/> (what it sends and where):

   > Web Analytics collects the minimum amount of information - timing metrics - to show customers how their websites perform. Cloudflare does not track individual end users across our customers’ Internet properties.
   >
   > The Web Analytics performance beacon loads from `https://static.cloudflareinsights.com/beacon.min.js`.
   >
   > Beacon data is sent to `https://<yourdomainname>/cdn-cgi/rum` for sites proxied through Cloudflare or `https://cloudflareinsights.com/cdn-cgi/rum` for sites not proxied through Cloudflare.

5. <https://developers.cloudflare.com/web-analytics/faq/>:

   > Currently, Cloudflare Web Analytics do not log query strings to avoid collecting potentially sensitive data, but we may add support for this in the future.

The privacy page claim ("It does not use cookies or track you across sites.") cites source 1 with the quoted sentence.

## Why the consent requirement does not apply

Consent rules for storing or reading information on a visitor's device (for example the EU ePrivacy "cookie" rule) apply to device storage and access. Sources 1 and 2 state that the beacon uses no client-side state and does not store or access cookies, localStorage, sessionStorage or IndexedDB, and source 1 states it does not fingerprint visitors. The beacon therefore stores and reads nothing on the device, so it is not gated. This covers only the Cloudflare Web Analytics beacon. Any other tag (for example a Google tag) stays subject to the F17 consent platform.

## Token pages: /confirm/* and /unsubscribe/* never load the beacon

The beacon reports the page URL, and double opt-in confirm and unsubscribe links carry a signed token in the path. So every HTML response under `/confirm/` and `/unsubscribe/` (GET and POST, including `/resend` and `/resubscribe`, and 404/405/502 answers on those paths):

- has any beacon `<script>` removed and never allows `static.cloudflareinsights.com` or `cloudflareinsights.com` in its CSP, even on sites with an `analyticsToken`;
- sends `Referrer-Policy: no-referrer`, so the token never travels in a `Referer` header;
- keeps `Cache-Control: ... no-transform`, so Cloudflare does not auto-inject the beacon at the edge.

This is enforced in one place, the `page()` response helper in `libs/basenative/src/site.js`, which every route (including the GreenPut confirm and unsubscribe routes) uses. Tests: `libs/greenput/test/t63-analytics-beacon.test.mjs`.

## Re-check

If Cloudflare changes the beacon so it uses cookies or device storage, switch to Route A (gate the beacon behind analytics consent) and update this page, the privacy page claim and the F17 beacon ACs.
