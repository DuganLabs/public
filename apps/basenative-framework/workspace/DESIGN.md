# DESIGN.md — the BaseNative design contract

This file is the contract for every UI change in this repository, by a person
or an agent. The values live in **one token sheet**:

- **`packages/components/src/tokens.css`**, generated from the DTCG sources in
  `packages/components/tokens/*.json` by
  `cd packages/components && node scripts/build-tokens.mjs`. Never edit the CSS
  by hand; `tokens-drift.test.js` fails if it differs from the JSON.

Everything else reads `var(--…)`. `node scripts/ds-lint.js` (rule **DS009**,
part of `nx run-many -t lint` and CI) fails on a raw colour, length or
duration anywhere else.

## Brand intent

BaseNative is an Apple-grade design system written in plain HTML and CSS:

| Pillar               | What backs it                                                                                                                                                                                                                 |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Apple-grade design   | Apple's type ramp, system colours, 44 px targets, spring motion; checked at 320–1440 px, light and dark (`docs/conformance.md`).                                                                                              |
| All in code          | Components are semantic HTML plus one stylesheet. Every value is a token in this repo. No design-tool export is involved.                                                                                                     |
| Open source          | Apache-2.0 (`LICENSE`); the docs site is built from this repo.                                                                                                                                                                |
| Web standards        | Native elements (`<dialog>`, `popover`, `<details>`, forms), cascade layers, container queries, `:has()`. No custom elements and no build step is needed to use it.                                                           |
| AI-safe              | Template expressions are an allowlist (no `eval`, no `new Function`) and text is escaped by default; `@basenative/validate` reports off-system markup, and a lint fails raw values, so an agent's change stays on the system. |
| CLI- and agent-ready | The `bn` CLI (`bn from-jsx`), MCP tools (`validate_template`, `render_preview`), `llms.txt` / `llms-full.txt`, `AGENTS.md` and this file.                                                                                     |

Claims must stay defensible. Say what BaseNative does. Do not say "the only",
and do not disparage other systems.

Voice: short, plain sentences. No internal jargon, and no "known weakness"
copy on public pages.

## Tokens

Token names follow the category-first CTI+ shape (`--{category}-{type}-{item}-{variant}-{state}`),
and **no new prefixes**.

`--bn-*` is retired. The one token sheet uses category-first names (`--color-*`,
`--spacing-*`, `--size-*`, `--font-*`, `--shadow-*`, `--layer-*`, `--motion-*`,
`--material-*`, `--palette-*`, `--number-*`). Do not add `--bn-*` aliases in
`tokens.css`, in `@basenative/theme`, or in the `libs/basenative` page stylesheet
(`src/styles.js`). The one leftover is `tokensCss()` in `libs/basenative/src/tokens.js`,
which still emits a `--bn-*` tier (ADR 0008 P2); nothing renders it, and T8
renames or drops it. The theme
package bridges a theme onto those same roles (the CTI+ bridge in `bridge.css`);
it is not a `--bn-*` ladder, and `tokens-legacy.css` is gone. Apps still pinned
to BaseNative 2.x may declare `--bn-*` locally until they move to 3.x. Coming-soon
tokens map onto these roles in `libs/basenative/TOKEN-MAP.md`.

The sheet declares 263
distinct custom properties inside `@layer tokens`. They are emitted in three blocks:

1. **The system** (`:root`), Apple-style roles (`"system": "trinity"` in the JSON) plus core legacy aliases.
2. **Dark**. `@media (prefers-color-scheme: dark)` and `:root[data-theme="dark"]`
   override the colour roles and shadows. `:root[data-theme="light"]` pins light.
3. **Site tokens**. Docs-site and playground tokens live in `examples/express/tokens/*.json`
   so `@basenative/components/tokens.css` stays compact (< 15 KB minified).

| Group (prefix)                                              | Count | Role                                             |
| ----------------------------------------------------------- | ----: | ------------------------------------------------ |
| `--font-*`                                                  |    73 | type ramp, families, weights                     |
| `--spacing-*`                                               |    18 | spacing scale and safe-area insets               |
| `--color-*`                                                 |    56 | semantic colour roles (light + dark)             |
| `--size-*`                                                  |    38 | targets, controls, radii, borders                |
| `--palette-*`                                               |    35 | raw palette, read by roles only                  |
| `--shadow-*`                                                |     5 | elevation and focus                              |
| `--motion-*`                                                |    11 | durations and curves                             |
| `--material-*`                                              |    20 | glass material grades                            |
| `--layer-*`                                                 |     4 | z-index stacking layers                          |
| `--number-*`                                                |     3 | numeric layout defaults                          |

Recount with
`rg -o '^\s*--[a-z0-9-]+:' packages/components/src/tokens.css | tr -d ' :' | sort -u`.

### Type

The system font comes first: `--font-family-text` (SF Pro Text stack),
`--font-family-display`, `--font-family-mono`. Each step has `-size`,
`-leading`, `-weight` and `-tracking`.

| Step                                 | Size                                  | Use                     |
| ------------------------------------ | ------------------------------------- | ----------------------- |
| `--font-display-*`                   | `clamp(2.25rem, 1.25rem + 3vw, 4rem)` | marketing H1 only       |
| `--font-large-title-*`               | 2.125rem                              | page title              |
| `--font-title-1-*` / `-2-*` / `-3-*` | 1.75 / 1.375 / 1.25rem                | section titles          |
| `--font-headline-*`                  | 1.0625rem, semibold                   | row titles, masthead    |
| `--font-body-*`                      | 1.0625rem                             | running text            |
| `--font-callout-*`                   | 1rem                                  | controls                |
| `--font-subheadline-*`               | 0.9375rem                             | secondary rows          |
| `--font-footnote-*`                  | 0.8125rem                             | meta                    |
| `--font-caption-1-*` / `-2-*`        | 0.75 / 0.6875rem                      | labels, never body copy |

### Colour roles

Read roles, never palette steps.

| Role                                                          | Light                                               | Dark                        |
| ------------------------------------------------------------- | --------------------------------------------------- | --------------------------- |
| `--color-text-label`                                          | #000                                                | #fff                        |
| `--color-text-label-2`                                        | #545458                                             | #d1d1d6                     |
| `--color-text-label-3`                                        | #5c5c61                                             | #aeaeb2                     |
| `--color-background` / `-2` / `-3`                            | #fff / #f2f2f7 / #fff                               | #000 / #1c1c1e / #2c2c2e    |
| `--color-background-grouped-2` (the card surface)             | #fff                                                | #1c1c1e                     |
| `--color-tint` (fills, rings)                                 | #e8920a                                             | #e8920a                     |
| `--color-tint-strong` (tint as **text**)                      | #8f5804                                             | #ffb340                     |
| `--color-text-on-tint`                                        | #0c0b09                                             | #0c0b09                     |
| `--color-danger-strong` / `success-strong` / `warning-strong` | #c80013 / #1c7230 / #8f5100                         | #ff6961 / #30d158 / #ff9f0a |
| `--color-danger-solid` (danger fills)                         | #c80013                                             | #d70015                     |
| `--color-fill` / `-2` / `-3`                                  | rgb(120 120 128 / .2 / .16), rgb(118 118 128 / .12) | doubled alpha               |
| `--color-border-separator`                                    | rgb(60 60 67 / .29)                                 | rgb(84 84 88 / .6)          |
| `--color-scrim`                                               | rgb(0 0 0 / .4)                                     | rgb(0 0 0 / .55)            |

Rules:

- Tint is never a text colour. Use `--color-tint-strong`; site-composition
  enforces it.
- Text contrast must be at least 4.5:1 in both modes.

### Spacing

The scale is `--spacing-1` 0.25rem, `-2` 0.5, `-3` 0.75, `-4` 1, `-5` 1.25,
`-6` 1.5, `-7` 2, `-8` 2.5, `-12` 3 and `-20` 5rem, plus `--spacing-0`. Page
gutters are `--spacing-margin` (1rem) and `--spacing-margin-wide` (1.25rem).
There is no `--spacing-16` or `--spacing-half` on the sheet; do not invent them.

Rules:

- Gaps between separate things are 16 px (`--spacing-4`) or more.
- Use the safe-area tokens (`--spacing-safe-*`) at the screen edges.

### Size, radii, borders

- Tap target: `--size-target-min` (2.75rem = 44 px) on every interactive element.
- Control height: `--size-control` (2.75rem).
- Hairline: `--size-hairline` (0.5px). Also `--size-1px`. A card or control
  border is `--size-border` (1px). The focus outline is `--size-border-thick`
  (2px).
- Radii are read by role. Each role maps to a scale step:

  | Role                      | Scale step                  |
  | ------------------------- | --------------------------- |
  | `--size-radius-control`   | `--size-radius-md` 0.625rem |
  | `--size-radius-container` | `--size-radius-xl` 1rem     |
  | `--size-radius-sheet`     | `--size-radius-2xl` 1.25rem |
  | `--size-radius-pill`      | pill                        |

### Shadows

- `--shadow-raised` `0 8px 24px rgb(0 0 0 / .08)` (dark `/ .35`): cards.
- `--shadow-float` `0 12px 32px rgb(0 0 0 / .12)` (dark `/ .45`): popovers,
  menus, toasts.
- `--shadow-focus-ring`: a 2px background gap plus a 4px tint ring.

Dark mode leans on fills and separators more than shadows.

### Motion

| Token                      | Duration and curve               | Use                |
| -------------------------- | -------------------------------- | ------------------ |
| `--motion-spring-*`        | 550ms, cubic-bezier(.32,.72,0,1) | sheets             |
| `--motion-spring-stiff-*`  | 380ms                            | controls           |
| `--motion-spring-bouncy-*` | 700ms                            | delight, sparingly |
| `--motion-fade-*`          | 250ms                            | opacity            |

`prefers-reduced-motion: reduce` collapses all of them; the sheet does it, not
each component.

## Component rules

- Use the native element first: `<button>`, `<dialog>`, `<details>`, `popover`,
  `<input>`, `<select>`. ARIA only fills gaps.
- Variants are attributes (`variant="…"`, `size="…"`) declared by the
  component sheet. Site CSS never paints a `[variant=…]` selector. Fix the
  component or the token instead.
- Fix things at the shared component or token level, not per page.
- Every finding gets a fail-before test and a `docs/conformance.md` row.
- Icons are centred within ±2 px in their target. There are no mid-word breaks,
  and code never wraps.
- Layout follows the column (container queries), not the viewport, wherever a
  sidebar can take width.
- Check 320, 393, 768, 1024, 1100, 1280 and 1440 px, light and dark, with
  overlays open.
- New site CSS goes inside `@layer components`.

## Patterns

These are the shared recipes the site uses on every page. Pages do not add
their own variants of them.

### Card

One card recipe, on the card tokens:

| Token                 | Value                            |
| --------------------- | -------------------------------- |
| `--color-bkg-card`    | `--color-background-grouped-2`   |
| `--size-border-card`  | `--size-border` (1px)            |
| `--border-style-card` | solid                            |
| `--color-border-card` | `--color-border-separator`       |
| `--size-radius-card`  | `--size-radius-container` (1rem) |
| `--shadow-card`       | `--shadow-raised`                |

On the site it paints `main > section`, `article`, the stat tiles, the
component cards and their preview and source panes, the playground panes and
the builder window. A section that only holds cards (a heading zone over
articles, lists, code or the component grid) is transparent, with no border
and no shadow, so cards never nest in cards. A card's padding is its inset:
its first and last child carry no outward margin (the layout audit's `inset`
rule). The builder package keeps its own glass window as the default for
other hosts; the site overrides it with the card.

### Page header, page nav and search

Every page (Home, Compare, Components, Docs, AI, Playground, Builder) has one
page nav, rendered by `renderPageNav` in `examples/express/page.js` as
`<aside variant="subnav">`:

- **Sticky.** `--position-sidebar-subnav` (sticky) at
  `--inset-sidebar-subnav-block-start` (`--spacing-safe-top` +
  `--spacing-2`), on `--layer-sidebar-subnav` (`--layer-chrome`), on the
  regular material (`--color-bkg-sidebar-subnav`,
  `--backdrop-filter-sidebar-subnav`), at every width.
- **One row of links.** The list never wraps
  (`--flex-wrap-sidebar-subnav-list`); it scrolls sideways
  (`--overflow-x-sidebar-subnav-list`, `x proximity` snap, no scrollbar) and
  fades at its ends (`--mask-sidebar-subnav-list`). Every link is at least
  `--size-target-min`. The scrollspy (`public/scrollspy.js`) marks the link
  for the section whose top last crossed the viewport's centre line (the last
  section at the end of the page) with `aria-current="true"`, and scrolls the
  row, never the page, to keep that link in view.
- **Search.** A route with `pageSearch` puts the shared `search-field` in the
  nav's `<header>`; `public/page-filter.js` hides every item that does not
  hold every word of the query, hides a section left empty (and its link),
  shows a count with a reset in a `role="status"` line, and clears on Escape.
  Search is on Home, Compare, Components, Docs and AI; Playground and Builder
  have the nav only.
- **Layout.** Below 64rem the header (search) sits above the links, two rows;
  from 64rem it is one row with the search first at
  `--size-sidebar-subnav-header-inline-wide` (`--spacing-8` × 7, 280px).
- **Anchor jumps** clear the bar: the site sets `scroll-padding-block-start`
  from `--size-page-nav-block` (`--size-target-min` + 3 × `--spacing-2`;
  2 × `--size-target-min` + 4 × `--spacing-2` below 64rem when the nav has a
  search header) plus `--spacing-4`.
- On the tool pages (Playground, Builder) the nav takes the tool's wide
  column, like the hero, so the title, the nav and the tool share one edge.

### Table

- The head row is `--color-text-table-head` (`--color-text-label`) on
  `--color-bkg-table-head` (`--color-fill-3`), at the subheadline size and
  semibold.
- Cells pad `--spacing-table-cell-padding-block` (`--spacing-3`) by
  `--spacing-table-cell-padding-inline` (`--spacing-4`), with a hairline
  separator under each row and tabular figures
  (`--font-variant-numeric-table-cell`).
- A numeric column (the `numeric` prop: versions, counts, sizes) renders its
  heading and values in `<data>` and aligns them to the trailing edge
  (`--text-align-table-cell-numeric`).
- Under a 40rem container the table restacks: each row becomes a block, the
  row header becomes its label line, and numeric values return to the start
  edge (`--text-align-table-cell-numeric-restack`).

### Toast

- The stack is fixed at the end corner, inset `--spacing-toast-inset-block-end`
  and `--spacing-toast-inset-inline-end` (`--spacing-4` plus the safe area),
  on `--layer-toast`.
- Every item takes one width, `--size-toast-inline`
  (`min(100% − 2 × --spacing-4, --spacing-8 × 9)`, 360px at most), so items
  line up in one column whatever they say.
- The message is a `<p>` that takes the free space
  (`--flex-toast-item-message`), so the dismiss action sits at the item's
  trailing edge. Items are `--color-background-3` with a hairline separator
  border and `--shadow-float`.
- With the phone app bar on the page, the stack lifts above it
  (`--spacing-app-shell-toast-inset-block-end`); on the rail layout it
  returns to the corner (`-rail`).

## For agents

Before **any** UI change:

1. Read this file and `packages/components/src/tokens.css` (or the JSON in
   `packages/components/tokens/`).
2. Use tokens only. Never hard-code a colour, length, radius, shadow or
   duration. If no token fits, add one to the right `tokens/*.json` with an
   existing prefix, rebuild the sheet, and say so in the PR.
3. Do not rename tokens. If two names or values disagree, list them in the PR
   and leave them be (see Conflicts below).
4. Run `node scripts/ds-lint.js`. DS009 fails any raw value outside the token
   sheet. Existing debt is counted in `design-system.baseline.json`, which may
   only shrink. Re-record it with `--update-baseline` only after removing debt.
   The escape hatch is `/* bn-allow: DS009 — reason */` on the line, and it is
   reviewed.
5. Verify in a browser at the widths above, light and dark. Never code blind.

## Conflicts

None open. Every row below is settled. The value that was already **live**
(computed in the browser) was kept, except where the decision was the amber
tint and the 2.25 / 2.75 / 3.25rem control ladder. A computed-style diff of
every custom property on 4 routes × 2 modes shows the only rendered change on
those routes is the new `--size-control-sm` row in the `/docs` token table.

| Conflict               | Canonical                                                               | Decision                                                                                                                                                                                                                                                                                |
| ---------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| primary vs tint        | `--color-tint`, `--color-tint-strong`, `--color-tint-fill`              | amber wins. `--palette-primary-50…200` alias `--color-tint-fill`, `-300…600` alias `--color-tint`, `-700…900` alias `--color-tint-strong`; `--color-text-on-primary` aliases `--color-text-on-tint`. Links and calendar-event text use `--color-tint-strong` for AA contrast.           |
| control heights        | `--size-control-sm` / `--size-control` / `--size-control-lg`            | 2.25 / 2.75 / 3.25rem on every pointer (`--size-control-sm` is new). `--size-control-height-sm/-/-lg` alias them. The coarse-pointer re-point in `components.css` is gone; small buttons reserve the 44px tap target with an invisible `::after` hit area sized by `--size-target-min`. |
| `--size-text-max`      | `--size-text-max`                                                       | two roles, one name: 65ch is the package reading measure (token sheet); 52ch is the site's own measure, set in `styles.css`. Both kept.                                                                                                                                                 |
| radius scales          | `--size-radius-xs/md/xl/2xl/pill` and `--size-radius-control/container` | `--size-radius-sm` (0.5rem) and `-lg` (0.75rem) are deprecated, values kept (off the system scale, so not aliases). `--radius-*` are deprecated aliases of `--size-radius-control/container/2xl`.                                                                                       |
| durations (three sets) | `--motion-*` springs and fades, and `--motion-<component>-*`            | legacy `--motion-fast/base/slow` and site `--duration-fast/med/slow` are deprecated, values kept.                                                                                                                                                                                       |
| letter-spacing         | the `--font-*-tracking` ramp                                            | masthead already on `--font-headline-tracking`; `--letter-spacing-tight/wide/wider` deprecated, values kept.                                                                                                                                                                            |
| background roles       | both                                                                    | two roles: `--color-background-*` is the page/grouped background levels; `--color-bkg-*` is the component surface slots (`--color-bkg-card`, …) that components read. Both kept.                                                                                                        |
| danger                 | both                                                                    | two roles: `--color-danger-strong` is danger text and icons on a background (dark #ff6961); `--color-danger-solid` is a filled danger surface under white text (dark #d70015). Both kept.                                                                                               |
| focus ring             | `--shadow-focus-ring`                                                   | `--shadow-input-focus` already equals it. `--shadow-input` is a separate role (the input's 3px `--accent-glow` field ring) and stays. Legacy `--shadow-focus` now renders amber through `--color-border-focus`.                                                                         |
| font families          | `--font-family-text`                                                    | `--font-family-sans` deprecated, value kept. `--font-family` (the site's 'BaseNative' brand face) and `--font-family-playground-sans/-mono` are their own roles and stay.                                                                                                               |

Settled earlier:

| Variant                           | Values and where                                                                                                                    | Decision                                       |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `--radius-sm/md/lg/pill`          | site `styles.css`: 0.25/0.5/0.75/1rem (dead: overridden). Token sheet: control 0.625 / container 1 / container 1rem / 9999px (live) | kept the token sheet; dead site copies removed |
| `--space-xs…3xl` vs `--spacing-*` | site literals vs aliases of `--spacing-*` (same values)                                                                             | kept the aliases                               |
| `--font-serif`, `--font-mono`     | site `expanded` / `ultra-condensed` (dead) vs `normal` (live)                                                                       | kept `normal`                                  |
| `--shadow-btn`                    | site tint glow (dead) vs `var(--shadow-raised)` (live)                                                                              | kept live                                      |

## Deprecated aliases (remove next minor)

Marked with `$deprecated` in `packages/components/tokens/*.json`. "Alias" means
the old name now points at the new one; "value kept" means the old name keeps
its own live value until removal, so migrate by hand.

| Deprecated name                                       | Use instead                                                             | Kind       |
| ----------------------------------------------------- | ----------------------------------------------------------------------- | ---------- |
| `--palette-primary-50/100/200`                        | `--color-tint-fill`                                                     | alias      |
| `--palette-primary-300/400/500/600`                   | `--color-tint`                                                          | alias      |
| `--palette-primary-700/800/900`                       | `--color-tint-strong`                                                   | alias      |
| `--palette-accent-*`                                  | `--color-tint` family                                                   | alias      |
| `--color-text-on-primary`                             | `--color-text-on-tint`                                                  | alias      |
| `--size-control-height-sm` / `-height` / `-height-lg` | `--size-control-sm` / `--size-control` / `--size-control-lg`            | alias      |
| `--radius-xs/sm`, `--radius-md/lg/xl`, `--radius-2xl` | `--size-radius-control`, `--size-radius-container`, `--size-radius-2xl` | alias      |
| `--size-radius-sm`, `--size-radius-lg`                | `--size-radius-md`, `--size-radius-xl`                                  | value kept |
| `--motion-fast/base/slow`, `--duration-fast/med/slow` | `--motion-fade-duration` / `--motion-<component>-*`                     | value kept |
| `--letter-spacing-tight/wide/wider`                   | the type style's `--font-*-tracking`                                    | value kept |
| `--font-family-sans`                                  | `--font-family-text`                                                    | value kept |
