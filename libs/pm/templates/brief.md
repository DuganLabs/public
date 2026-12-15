# F0 — Feature title

- status: proposed
- owner: tpm
- tier: 0
- worker: SEM +1
- roadmap: R1
- epic: E1
- cards: T1, T2
- prs: https://github.com/DuganLabs/public/pull/0

## Problem

What is wrong or missing today, from repo facts or the owner's words. No invented data.

## Users

Which persona(s) from product.md this is for.

## Outcome

What is true when this ships, in one or two sentences.

## Scope

In: what this brief covers.
Out: what it deliberately does not.

## Acceptance criteria

- [ ] Observable, testable condition (a reviewer or CI can check it).
- [ ] Another one.

## Design ACs (UI briefs)

A brief that changes a page, a brand mark, or shared chrome copies this checklist into Acceptance criteria. Name the app where that helps. The meaning stays.

- [ ] Brand block: `apps/<d>/content.json` has `brand` (primary, mark, description) matching the brand sheet; `pnpm brand:build <d>` was run and `apps/<d>/brand/*` is committed; `brand.test.mjs` and `nx run greenput-kit:test` pass.
- [ ] Favicon: `/favicon.svg` is a transparent single-color mark, black by default and white inside `@media (prefers-color-scheme: dark)`; the light and dark PNG fallbacks, `/favicon.ico`, and a 180x180 `apple-touch-icon.png` all return 200 on the apex and on `private.<d>`; rendered and checked in light and dark at 16 px and 32 px.
- [ ] Meta: description byte-equal to the sheet; light and dark `theme-color`; absolute https `og:image` that is a 1200x630 PNG under 300 KB, with `og:title`, `og:description`, and `twitter:card=summary_large_image`.
- [ ] WCAG 2.2 AA: `lang`, one `h1`, no skipped heading levels, landmarks, skip link, visible `:focus-visible` (at least 3:1), every control labelled (or `aria-label` on a hidden WebAuthn field), images have alt or are `aria-hidden`, touch targets at least 44 px (24 px minimum), `prefers-reduced-motion` honored, no zoom lock.
- [ ] Contrast, from the token hex in light and dark: body and muted text at least 4.5:1; large text and UI boundaries, icons, and focus rings at least 3:1; brand fill versus the page at least 3:1, or an explicit border at least 3:1; `accent-strong` on bg and surface at least 4.5:1 with a stated margin.
- [ ] Responsive: no horizontal scroll (`scrollWidth` <= `clientWidth`) and no clipped text at 375, 768, and 1280.
- [ ] Screenshot QA: desktop and mobile, light and dark, of the changed pages from the deployed or staging URL, compared with the brand sheet; paths listed in the PR. A fix counts only after the rendered result was read.
- [ ] BaseNative first: reuse a BaseNative component or token before hand-rolling; no raw color, length, or duration outside tokens (ds-lint DS009); no glyph icons (DS010); no React or JSX; a shared defect is fixed in the component, not the page.
- [ ] Owner surfaces: the same brand shell on `private.<d>` as the apex (mark, mono favicon, theme-color, light and dark); `/login` returns 200; gated paths stay as they are.
- [ ] No secrets, personal data, or unannounced project names in copy, screenshots, or the PR.

## Metrics

How we will know it worked (name the real source), or "none".

## Links

- Code, docs, PRs.
