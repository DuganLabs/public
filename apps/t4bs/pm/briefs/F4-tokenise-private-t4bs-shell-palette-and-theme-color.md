# F4 — Tokenise private.t4bs.com shell palette and set brand theme-color

- status: accepted
- owner: tpm
- tier: 1
- worker: CAO +1
- design_ac: CDO design ACs provided (/workspace/design-audit/t4bs-t186518-acs.md, CDO, 2026-12-17)
- epic: E6
- cards: T186518
- priority: P2
- size: M
- source: /workspace/design-audit/t4bs-t6-review.md and /workspace/design-audit/t4bs-t186518-acs.md

## Problem

The private.t4bs.com game shell (`/`, `404`, `/?legacy=1`, `/s/:id`) hard-codes ~153 distinct hex colours across its stylesheets and templates and serves `theme-color` `#0C0B09` for both light and dark. Live `t4bs.com` and `private.t4bs.com/owner/login` serve the derived brand pair `#c4168a` light / `#2f1628` dark. The CDO accepted dark-only for T6 on condition that the shell is tokenised so a light scheme hook exists and `theme-color` matches the brand pair.

## Users

T4BS players on private.t4bs.com (mobile browser chrome and accessibility); CDO and engineers maintaining the theme.

## Outcome

Every shell colour reads from CSS custom properties, the page remains dark by default with zero visual regression, a single `:root[data-theme="light"]` hook proves light-scheme readiness without shipping light chrome, and every game shell page serves `theme-color` `#c4168a` (light) / `#2f1628` (dark) and `color-scheme: dark`.

## Scope

In: `apps/t4bs/private` shell CSS/HTML/JS (`src/styles.css`, `src/theme.css`, `src/bn/views/layout.js`, `<style data-bn-critical>` in `index.html` and `layout.js`, `PAGE_STYLE` in `functions/s/[id].js`, `functions/_shared/security.js` CSP hashes if critical CSS changes, and `tests/brand-shell.test.js`).
Out: shipping a light game chrome (separate CDO call); changing `/owner/login`, `t4bs.com`, favicons, confetti palette, OG image generation, or `mask-icon` (`#0C0B09`).

## Acceptance criteria

- [ ] 1. Every shell colour in `src/styles.css`, `src/bn/views/layout.js`, `<style data-bn-critical>` blocks (`index.html`, `layout.js`), `PAGE_STYLE` in `functions/s/[id].js`, and component JS reads from a CSS custom property. Raw hex/`rgb()`/`rgba()`/`hsl()` allowed only in token definition blocks (exceptions listed in PR).
- [ ] 2. Reuse `--bn-*` where it exists; game-only values (`--kb-*`, `--cb-*`, gradient stops, key states) get named tokens in `src/theme.css`. PR includes a token table (name, dark value, provisional light value if defined).
- [ ] 3. Allowed exceptions listed in PR: confetti palette (`src/lib/confetti.js`), OG image generation, test fixtures, `mask-icon` color (`#0C0B09`).
- [ ] 4. Zero `var()` calls referencing undefined tokens (script + console check).
- [ ] 5. Without `data-theme`, computed colours match pre-change production under OS light and dark on `/`, `/?legacy=1`, `404`, and `/s/:id` (computed-style diff = 0).
- [ ] 6. Before/after pixel diff <= 0.1% per page/viewport (375 and 1280, OS light and dark); any larger diff explained and CDO-approved.
- [ ] 7. First paint stays `#0C0B09` under both OS schemes.
- [ ] 8. Inline style CSP sha256 hashes in `functions/_shared/security.js` updated if critical CSS changes; `tests/security-headers.test.js` passes; zero CSP console errors.
- [ ] 9. Single `:root[data-theme="light"]` block overrides shell tokens without component changes, proven in headless Chromium.
- [ ] 10. No `prefers-color-scheme: light` rule changes page colours; nothing in production sets `data-theme="light"`; OS light screenshots match OS dark screenshots.
- [ ] 11. Any provisional light tokens pass WCAG AA contrast and are labelled provisional/unshipped.
- [ ] 12. `/`, `/?legacy=1`, `404`, and `/s/:id` (found and not-found) serve `theme-color` `#c4168a` (`prefers-color-scheme: light`) and `#2f1628` (`prefers-color-scheme: dark`) — one tag per scheme, no `#0C0B09` or `#2f1629` (curl-verified on deployed URL).
- [ ] 13. Same pages serve `<meta name="color-scheme" content="dark">` (including `/s/:id`), no `light dark`, CSS `color-scheme: dark`.
- [ ] 14. Extend `tests/brand-shell.test.js` to assert served values equal `themeColors(deriveTheme(brand.primary))`.
- [ ] 15. `/owner/login`, `t4bs.com`, and favicons remain unchanged.
- [ ] 16. WCAG 2.2 AA in dark default (and light hook if defined): >= 4.5:1 normal text, >= 3:1 large text/UI boundaries/focus rings; ratios table in PR; no normal text uses `--bn-color-text-subtle` (`#6B5F4F`, 3.16:1 on `#0C0B09`).
- [ ] 17. Skip link (first in tab order, moves focus to main per #253) and all interactive elements show `:focus-visible` >= 3:1, >= 2px in dark default and light hook.
- [ ] 18. `prefers-reduced-motion: reduce` still suppresses animations and confetti.
- [ ] 19. No horizontal overflow (`scrollWidth <= clientWidth`) or clipping at 375, 768, 1280.
- [ ] 20. Owner-free verification: shell pages verified signed-out; any signed-in game states checked via local/preview fixtures or `svc-test-owner` (#283) via `tools/auth/test-owner-check.mjs` (PR states fixture coverage since private.t4bs.com currently treats svc-test-owner as signed out). No AC depends on Warren signing in or clicking. No secrets/PII in PR or shots.
- [ ] 21. Screenshot set on deployed/preview URL: 4 pages x 2 viewports (375, 1280) x 2 OS schemes (light, dark) + 1280 focus shots + light-hook shots (375, 1280) vs T6 baseline, plus raw-colour grep, computed-style diff, pixel diff, curl meta check, contrast table, and green CI. Full CDO spec: `/workspace/design-audit/t4bs-t186518-acs.md`.

## Metrics

- Zero raw shell colour values outside token blocks and allowed exceptions.
- 0.0%–0.1% visual regression on dark-default game shell; `theme-color` matches `#c4168a` / `#2f1628`.

## Links

- Card: T186518
- CDO design ACs: `/workspace/design-audit/t4bs-t186518-acs.md`
