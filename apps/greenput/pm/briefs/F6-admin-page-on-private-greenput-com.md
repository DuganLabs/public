# F6 — Admin page on private.greenput.com

- status: proposed
- owner: tpm
- tier: 3
- worker: CAO +1
- epic: E3
- cards: 
- priority: P2
- source: CTO per Chief, 2026-12-05
- card: SEM

## Problem

Platform admin calls already exist on `greenput-api` at `api.greenput.com/api/admin/*`. No frontend in this repo serves them. `apps/admin` (the Angular page on admin.greenput.com) was removed on 2026-09-10. The API still expects that origin for admin passkeys: `adminRpConfig` in `apps/greenput-platform/workspace/apps/api/src/routes/admin.ts` uses production origins `https://admin.greenput.com` and rpID `greenput.com`. Staging is `https://admin.greenput.site`. `getAllowedOrigin` in `apps/api/src/middleware/auth.ts` already echoes `https://private.greenput.com`, because the production pattern allows any `https://<label>.greenput.com` host. The production admin session cookie is `gp_admin_session` with `Domain=.greenput.com`.

The routes mounted in `apps/api/src/index.ts` (admin router plus feature flags) are:

- `POST /api/admin/auth/setup`
- `POST /api/admin/auth/webauthn/register/options`
- `POST /api/admin/auth/webauthn/register/verify`
- `POST /api/admin/auth/webauthn/login/options`
- `POST /api/admin/auth/webauthn/login/verify`
- `GET /api/admin/auth/status`
- `POST /api/admin/auth/logout`
- `GET /api/admin/auth/me`
- `GET /api/admin/metrics`
- `GET /api/admin/workspaces`
- `GET /api/admin/workspaces/:id`
- `DELETE /api/admin/workspaces/:id`
- `GET /api/admin/users`
- `GET /api/admin/activity`
- `GET /api/admin/feature-flags`
- `PATCH /api/admin/feature-flags/:name`

`requireAdmin` covers the session routes. Setup stays behind its bootstrap secret and answers 404 when that secret is absent. This list is the whole `/api/admin/*` surface.

private.greenput.com is the owner area (`apps/greenput/src/index.js`, `createPrivateGate`). The hub links are the `links` array there. greenput/F2 shipped that gate and left new owner features out.

## Users

Owner. From product.md: runs GreenPut and decides what's next from private.greenput.com.

## Outcome

An admin page on private.greenput.com, behind the shared BaseNative owner passkey gate, operates the existing `/api/admin/*` routes. admin.greenput.com is no longer required for those operations. greenput-api allows that page's origin and accepts it for admin passkeys.

## Scope

In: the page on private.greenput.com, a hub link, and the greenput-api allowed-origin and admin passkey settings for `https://private.greenput.com`. The page calls the routes listed above.

Out: a new admin API, restoring `apps/admin`, or replacing `admin_users` / `gp_admin_session` with the owner passkey. The owner gate and the admin API session stay two checks. Staging `admin.greenput.site` is unchanged. `/api/monitoring/*` is outside `/api/admin/*`.

## Acceptance criteria

- [ ] The page is served only on private.greenput.com, behind the shared owner passkey gate in `apps/greenput/src/index.js`. With no owner session the path returns 302 to `/login`. The apex does not serve it. The owner hub links to it.
- [ ] The page replaces the retired admin.greenput.com frontend. It operates the `/api/admin/*` routes listed in this brief and adds none.
- [ ] A credentialed response to origin `https://private.greenput.com` carries `Access-Control-Allow-Origin: https://private.greenput.com`, and admin WebAuthn verification accepts that origin. Today the subdomain pattern already echoes the origin; `adminRpConfig` production origins are only `https://admin.greenput.com`.
- [ ] CDO design ACs attached before Ready

The standard design ACs in `libs/pm/templates/brief.md` (`## Design ACs (UI briefs)`) also apply.

- [ ] Brand block: `apps/greenput/content.json` has `brand` (primary, mark, description) matching the brand sheet; `pnpm brand:build greenput` was run and `apps/greenput/brand/*` is committed; `brand.test.mjs` and `nx run coming-soon:test` pass.
- [ ] Favicon: `/favicon.svg` is a transparent single-color mark, black by default and white inside `@media (prefers-color-scheme: dark)`; the light and dark PNG fallbacks, `/favicon.ico`, and a 180x180 `apple-touch-icon.png` all return 200 on the apex and on `private.greenput.com`; rendered and checked in light and dark at 16 px and 32 px.
- [ ] Meta: description byte-equal to the sheet; light and dark `theme-color`; absolute https `og:image` that is a 1200x630 PNG under 300 KB, with `og:title`, `og:description`, and `twitter:card=summary_large_image`.
- [ ] WCAG 2.2 AA: `lang`, one `h1`, no skipped heading levels, landmarks, skip link, visible `:focus-visible` (at least 3:1), every control labelled (or `aria-label` on a hidden WebAuthn field), images have alt or are `aria-hidden`, touch targets at least 44 px (24 px minimum), `prefers-reduced-motion` honored, no zoom lock.
- [ ] Contrast, from the token hex in light and dark: body and muted text at least 4.5:1; large text and UI boundaries, icons, and focus rings at least 3:1; brand fill versus the page at least 3:1, or an explicit border at least 3:1; `accent-strong` on bg and surface at least 4.5:1 with a stated margin.
- [ ] Responsive: no horizontal scroll (`scrollWidth` <= `clientWidth`) and no clipped text at 375, 768, and 1280.
- [ ] Screenshot QA: desktop and mobile, light and dark, of the admin page on private.greenput.com from the deployed or staging URL, compared with the brand sheet; paths listed in the PR. A fix counts only after the rendered result was read.
- [ ] BaseNative first: reuse a BaseNative component or token before hand-rolling; no raw color, length, or duration outside tokens (ds-lint DS009); no glyph icons (DS010); no React or JSX; a shared defect is fixed in the component, not the page.
- [ ] Owner surfaces: the same brand shell on `private.greenput.com` as the apex (mark, mono favicon, theme-color, light and dark); `/login` returns 200; gated paths stay as they are.
- [ ] No secrets, personal data, or unannounced project names in copy, screenshots, or the PR.

## Design acceptance criteria

- [ ] It's behind the shared owner passkey gate. Signed-out users are redirected to sign-in with a return path, the page is noindex, and no admin UI or API data reaches signed-out users.
- [ ] It's built from the BaseNative shell and tokens with GreenPut branding, and reuses the shared table and list components.
- [ ] Every api.greenput.com/api/admin/* route used has loading, empty and error states. Errors appear inline and are announced with aria-live.
- [ ] Destructive actions use a danger-styled button and a confirm dialog that traps focus, closes on Esc and returns focus to the button that opened it.
- [ ] Tables have a header row, a caption or aria-label, and a stacked layout at 375px with no horizontal page scroll.
- [ ] admin.greenput.com returns a 301 to the new route, or a 410 if it's retired. It never serves a stale page.

## Metrics

none

## Links

- `apps/greenput/src/index.js`
- `apps/greenput-platform/workspace/apps/api/src/index.ts`
- `apps/greenput-platform/workspace/apps/api/src/routes/admin.ts`
- `apps/greenput-platform/workspace/apps/api/src/routes/feature-flags.ts`
- `apps/greenput-platform/workspace/apps/api/src/middleware/auth.ts`
- greenput/F2
- `libs/pm/templates/brief.md`
