# Coming-soon pages

Each domain's root is a standard landing page built from `apps/<app>/content.json`
by `createSite(content)` from `libs/coming-soon`.

## content.json
Validated by `tools/scripts/check-content.mjs` (Nx `check` target):

| Field | Required? | Rules |
|---|---|---|
| `name`, `domain` | Required | |
| `source` | Required | Lead tag, `[a-z0-9-]` |
| `status` | Required | `coming-soon` or `private-beta`. Set `"todo": true` on placeholder apps with no copy. |
| `brand` | Required for the 11 domain sites | `{ primary, secondary?, mark, description, og?: { title } }`. `primary` `#rrggbb` derives the whole light + dark theme (`libs/coming-soon/src/brand.js`: ink on fill >= 4.5:1, accent text >= 4.5:1 on light and dark surfaces, favicon mark >= 3:1 on both tab strips). `secondary` (optional) is the dark-mode accent (GreenPut mint). `mark` is a key in `libs/coming-soon/src/marks/`. `description` (20-160 chars) is the meta, og and twitter description of `/`. `og.title` overrides the OG card title (default: `headline`, or the first sentence of `brand.description` when `landing` is `brand`). `name` is the styled brand name. `attribution` (optional) `{ text, links?: { Label: https-url } }` renders a small subtle footer credit; used only on GreenPut-hosted client sites (HiPowerInc: "Built on BaseNative, hosted on GreenPut"). DuganLabs-owned sites leave it unset. |
| `theme.accent` | Required unless `brand.primary` is set | `#rrggbb`. Explicit `theme.*` keys override the derived ones. Optional `accentInk`, `accentStrong`, `accentDark`, `accentInkDark`, `accentStrongDark` must also be `#rrggbb`. `accentInk` on `accent` (and `accentInkDark` on `accentDark`) must be at least 4.5:1 (WCAG AA). |
| `headline`, `idea` | | One line each. Real facts only (never literal `"TODO"`). |
| `points` | | None, or 1–3 `{icon,title,body}` (never padded) |
| `visual.rows` | | Optional, 2–4 `{icon,title,detail}` |
| `form` | | `false` hides the lead form, rejects `POST /api/lead` with 404, and omits the lead-form script and Turnstile CSP (for example `theduganhouse`). |
| `landing` | | `brand`: the apex is the brand line plus one primary sign-in link. Copy comes only from `brand.description` (first sentence is the h1, the rest is the subline). Requires `form: false`. Omit headline, idea, points, visual, cta, and eyebrow. OG title defaults to that first sentence. |
| `noindex`, `eyebrow`, `cta`, `placeholder`, `parentLabel`, `parentUrl`, `monogram` | | Optional (`parentUrl` must be `https://`; `monogram` 1–3 alphanumeric chars) |
| `privateUrl` / `privateLabel` | | Where the previous site lives (`https://private.<domain>/`) |
| `leadsScope` | | `self` (default) or `all` (duganlabs: every source) |

## Assets & Metadata
- `/favicon.svg`: the logo mark only, transparent, black (`#000000`) in light and white (`#ffffff`) in dark via `prefers-color-scheme`. No brand color. Marks with a `small` glyph (VisitNorthwood, HiPowerInc, WarrenMD) use it here, for 16 to 24 px; see Small glyphs below.
- `/favicon-light.png` and `/favicon-dark.png`: 32 px monochrome PNG fallbacks, selected with `<link rel="icon" media="(prefers-color-scheme: …)">` for browsers that ignore SVG media queries.
- `/favicon.ico`: 32 and 48 px PNG entries of the black mark (plus a 16 px entry for marks with a `small` glyph); `/apple-touch-icon.png`: 180 px branded tile (iOS needs an opaque icon).
- `/og.png` (1200x630, home) and `/og/privacy.png`: branded card (title, description, domain, mark, wordmark). `/og.svg` redirects to `/og.png`.
- Binary assets are generated, not hand-made: `pnpm brand:build` (`tools/brand/`) writes `apps/<d>/brand/` (PNGs, ICO, logo lockup SVGs, `assets.generated.js`). Text is converted to outlines from Inter, so output is font-independent. CI does not rasterise; `libs/coming-soon/test/brand.test.mjs` fails if the committed hashes no longer match the SVG sources.
- Small glyphs: a mark may export `small` (`marks/<key>.js`), a simplified glyph for 16 to 24 px favicons and tabs. 16 grid (1 unit = 1 px at 16 px), integer coordinates, at most 2 shapes, drawn with `fill="currentColor"` (a stroke must say `stroke="currentColor"` itself), no text, no opacity. Used only by the favicon SVG, the light/dark PNG fallbacks and the ICO; header tiles, lockups, apple-touch-icon and OG keep the full mark. Before and after sheet: `node tools/brand/small-marks.mjs [out.png]` (not committed).
- Logo marks are custom SVG paths on a 64 grid in `libs/coming-soon/src/marks/<key>.js` (no fonts, no glyph icons). The Dec 5, 2026 set is a first draft pending Warren's review.
- `theme-color`: the brand fill in light, the brand over the dark surface in dark.
- `/privacy`, `/login`, `/app/*`, 404, and `todo`/`noindex` apps emit `noindex, nofollow` and omit `rel="canonical"`.

## Lead capture
- Form: `POST /api/lead` on the site Worker. The server sets `source`, `host`, IP and UA, and
  forwards to `dl-leads` over the `LEADS` service binding along with its Turnstile sitekey.
- `dl-leads`:
  - verifies Turnstile and fails closed;
  - stores a salted IP hash, never the IP;
  - rate-limits to 5 per 10 minutes per IP;
  - treats a duplicate `(email, source)` as a silent success.
- **Consent text:** "Email me about {name}. No spam; unsubscribe anytime. Privacy."
  It contains no personal email. `/privacy` is a generic statement.
  `CONSENT_VERSION` is stored with each lead.

## Private area
- `/login` explains, then goes to `/app/`. Cloudflare Access protects `/app*` (Warren only).
- The Worker re-verifies the Access JWT (RS256, `aud`, `iss`, `exp`) against `OWNER_EMAILS` (a secret).
- `/app/` is a hub that links to the leads view and the previous site.
- `/app/leads` offers stats, source chips, search and CSV export (formula-injection safe).
