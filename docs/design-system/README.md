# BaseNative design-system knowledge base

Use the [framework components](../../apps/basenative-framework/workspace/packages/components)
and [shared site primitives](../../libs/basenative/src) for current behaviour. The platform and iOS
kit extracts below preserve design provenance. Check the current source before adopting a kit value.

## From a component to a page

| Layer | Put the decision here |
|---|---|
| Semantic tokens | BaseNative defines type, spacing, colour pairs and motion for both themes. |
| Controls | One accessible button, field, picker or disclosure owns its keyboard, touch, form and focus behaviour. |
| Composites | Reuse a filter toolbar, status panel, form group, inbox list or navigation bar across routes. |
| Layout | The shell owns insets, columns, reflow and how navigation collapses. Avoid duplicating chrome inside content. |
| Typed page template | A list or board keeps filters and view selection above loading, empty, error and populated results. A service chooser takes one catalog. |
| Domain data | GreenPut supplies authorized records, enabled capabilities and published tenant configuration. Never infer services from lead history. |

Apply the [Apple layout guidance](https://developer.apple.com/design/human-interface-guidelines/layout)
by keeping related actions together and aligning them with their results. Let available space determine
when controls wrap. Preserve reading order and use relative type sizes that respond to browser zoom.
For [toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars), keep the primary
action visible and move infrequent options into More. Follow the [accessibility guidance](https://developer.apple.com/design/human-interface-guidelines/accessibility)
with semantic HTML, visible keyboard focus, labelled actions and support for reduced motion.

Change the shared layer and remove the replaced path in the same PR. Check an affected consumer
with synthetic data at phone and desktop widths. Include a build input for any dependency outside
its Nx workspace. Verify the deployed route after merge. Code ships from main, package versions
ship through the package release process, and tenant content uses GreenPut revisions. A docs deploy never
authorizes changing or removing published packages.

## Responsive records and comparisons

Choose the reading order from the data. At up to 40rem of container width,
the [table](../../apps/basenative-framework/workspace/packages/components/src/table)
and [data grid](../../apps/basenative-framework/workspace/packages/components/src/datagrid)
show one card per displayed row. Keep the title in a row header or the first
grid column. Mark a single status with `card: 'status'` and paired short values
with `card: 'summary'` on table cells or grid columns. Other fields keep their
column labels. A grid retains the original sort buttons and checkboxes.
Use `orientation: 'metric'` to transpose records for comparison. Supply distinct
`rowLabels` or grid row labels when the first value alone is ambiguous.

| Consumer | Data and evidence |
|---|---|
| [Compare](../../apps/basenative-framework/workspace/examples/express/compare-tables.js) and [Docs](../../apps/basenative-framework/workspace/examples/express/design-system-data.js) | Each source row is already a measure, token or recipe. Item orientation keeps the heading and every named value together. [Adaptive tests](../../apps/basenative-framework/workspace/tests/e2e/adaptive.spec.js) cover all six comparisons and eight reference tables. |
| [Live component previews](../../apps/basenative-framework/workspace/tests/e2e/specimens.spec.js) | Compare the same records in either orientation. The width control sets a maximum. The measured width reflects the available container. |
| [GreenPut list routes](../../apps/greenput-platform/workspace/apps/platform/src/routes/shared/table.ts) | The compatibility renderer applies [BaseNative record styles](../../libs/basenative/src/record-detail.css) to decorated cells. Link, adjacent status and actions stay in one record. [Leads](../../apps/greenput-platform/workspace/e2e/src/leads.spec.ts) tests both themes. Comparable progress bars retain equal tracks. |
| Other renderers | [Tenant estimates](../../apps/greenput-platform/workspace/apps/tenant-site/src/intake.ts), [proposals](../../apps/greenput-platform/workspace/apps/tenant-site/src/proposal.ts), [PendingBusiness](../../apps/pendingbusiness/private/workspace/apps/site/src/lib/table.ts) and [game administration](../../apps/t4bs/private/src/lib/admin-view.js) use separate adapters. Verify each before migrating. Calendar grids retain day columns. |

## Footer and appearance

Use one page footer. Keep long links readable at 320px, controls in keyboard order and focus visible.
A status such as an honoured opt-out signal belongs with the privacy controls and must reflect the actual signal.

| Surface | Renderer and responsibilities |
|---|---|
| Public tenant | The [builder](../../libs/basenative/src/builder.js) uses the public [`bnFooter`](../../libs/basenative/src/components.js) variant. Keep appearance options on one row and preserve legal and owner links. The [consent layer](../../libs/greenput/src/cmp.js) supplies the privacy group for the page and for no-script settings. Return focus to the triggering link on dismiss. |
| Marketing | The separate [GreenPut marketing shell](../../apps/greenput-platform/workspace/apps/marketing/src/worker/gp4-shell.ts) groups Product and Company links. Preserve Privacy, Terms, operator attribution and support contact. |
| Documentation | The [docs shell](../../apps/basenative-framework/workspace/examples/express/shell.js) supplies navigation groups to the packaged [`site-footer`](../../apps/basenative-framework/workspace/packages/components/src/site-footer/index.js). Derive destinations from the same model as the app bar. |
| Signed in | [Owner hubs](../../libs/basenative/src/render.js) and [private admin](../../libs/greenput/src/admin.js) keep identity and appearance in the default footer. The [GreenPut app shell](../../apps/greenput-platform/workspace/apps/platform/src/shell/shell.ts) moves its single appearance control into More on phones and restores it on desktop. |

## Quick index

| File | What it holds | Read it when |
|---|---|---|
| [`README.md`](README.md) | This entry point: rules, ADR tie-ins, provenance | Starting any UI work |
| [`tokens.md`](tokens.md) | Human-readable token catalog: colour roles, type scale, spacing, radii, glass/materials, hairlines, motion, targets, domain accents, contrast and ring rules, canonical name mapping, and a full appendix of every token value | Choosing or checking a token |
| [`tokens.json`](tokens.json) | Machine-readable catalog: every declaration from both packages' token sheets, keyed by platform / scheme / contrast / axis context, plus the platform kit extract (`data/tokens.json`) and the iOS token data and provenance maps | Generating CSS, diffing, or auditing values |
| [`ios-posture.md`](ios-posture.md) | The iOS visual language: surface hierarchy, grouped and inset-grouped lists, navigation bars, sheets, tinting, vibrancy and glass, type and spacing rhythm, dark mode, and the fold posture | Laying out a screen or styling a surface |
| [`components-and-behaviors.md`](components-and-behaviors.md) | Every kit control: anatomy, host element, ARIA, CSS metrics, variants and states, keyboard behaviour, platform detection, WCAG contrast derivation, and the open verification list | Building or reviewing a control |
| [`modern-web-guidance.md`](modern-web-guidance.md) | Baseline-friendly modern web practice used to implement the above: semantic HTML, native `<dialog>`/`popover`, `@layer`, custom properties, container queries, `:has()`, `color-mix()`/`light-dark()`, reduced motion, 44px targets, no framework bloat | Writing the HTML/CSS/JS |

## How an agent uses this knowledge base

1. Start here. Confirm the iOS foundation rules below and the ADR 0011 / 0012 constraints.
2. Pick tokens by **role**, using the canonical unprefixed names in [`tokens.md`](tokens.md)
   (`--color-*`, `--font-*`, `--spacing-*`, `--size-*`, `--material-*`, `--motion-*`). Never
   hard-code a colour, size, or radius in an app stylesheet.
3. Use the iOS layout language in [`ios-posture.md`](ios-posture.md) for structure: grouped
   backgrounds, inset lists, translucent bars, sheets, and the tint for actions.
4. Build controls from the anatomy in [`components-and-behaviors.md`](components-and-behaviors.md),
   reusing the existing BaseNative component in the repo before writing anything new.
5. Implement with the patterns in [`modern-web-guidance.md`](modern-web-guidance.md).
6. Verify: WCAG 2.2 AA contrast, 44px targets, visible focus, light/dark, increased contrast,
   reduced motion, and screenshots at phone and desktop widths in both colour schemes.

## iOS-inspired visual foundation rules

1. **Typography.** Use the shared type roles and system fallbacks. The docs use Alata for display,
   Instrument Sans for body text and Red Hat Mono for code. Keep sizing in relative units.
2. **Semantic colour roles, not raw colours.** Labels (primary, secondary, tertiary, quaternary,
   placeholder), backgrounds (plain and grouped, each primary/secondary/tertiary), fills (four
   translucency steps), separators (translucent and opaque), and one tint for interactive
   elements. Every role has a light and a dark value.
3. **Surface hierarchy.** Content sits on layered surfaces: a grouped background behind white (light)
   or elevated grey (dark) cards and inset lists. Depth comes from surface steps, hairlines, and
   materials, not from heavy borders or drop shadows.
4. **Hairlines.** Separators are 0.5px (`--size-hairline`) and translucent by default.
5. **Materials and Liquid Glass.** Bars, sheets, popovers, and floating controls use translucent
   materials (ultra-thin, thin, regular, thick) with backdrop blur and saturation, an edge highlight,
   and a soft shadow. Text on materials uses the label roles.
6. **Tint.** Interactive text, selected states, and prominent controls take the tint. In BaseNative
   the tint is the domain brand colour (see domain accents in `tokens.md`), not Apple blue.
7. **Continuous, generous corners.** Controls and cards use rounded corners from the radius scale;
   buttons and segmented controls are capsules; sheets and share sheets have large top radii.
8. **44pt touch targets.** Interactive elements are at least 44×44 CSS px (`--size-target-min:
   2.75rem`). Smaller visual controls get an expanded hit area.
9. **Spring motion.** Transitions use the iOS spring presets (spring 550ms, bouncy 700ms, stiff
   380ms, fade 250ms) and collapse under `prefers-reduced-motion: reduce`.
10. **Safe areas and margins.** Respect `env(safe-area-inset-*)`; use 16pt (1rem) standard margins,
    20pt on wider layouts.
11. **Light and dark are equals.** Every surface, label, and tint is defined for both schemes, and
    increased contrast raises label contrast and removes translucency.
12. **Iconography.** Use [shared SVG symbols](../../libs/basenative/src/icons.js) for controls.
    Hide decorative icons from assistive technology and name icon-only actions. Keep Apple artwork
    and fonts out of shipped assets.

## Relationship to the repo and ADRs

- **Canonical token names.** Per `basenative/T13` (PR #430) and `libs/basenative/TOKEN-MAP.md`,
  `--bn-*` is retired. The packages' prefixes (`--bn-ios-*`, `--bn-plat-*`) are recorded in this
  knowledge base as **source names only**. New CSS uses the canonical category-first names
  (`--color-*`, `--font-*`, `--spacing-*`, `--size-*`, `--material-*`, `--motion-*`, `--shadow-*`,
  `--layer-*`). The mapping is in [`tokens.md`](tokens.md#canonical-token-mapping). The repo token
  sheet is `apps/basenative-framework/workspace/packages/components/src/tokens.css`.
- **ADR 0011 — 100% BaseNative unification and zero custom UI.** All 11 domains (`basenative`,
  `boxsized`, `duganlabs`, `greenput`, `hipowerinc`, `pendingbusiness`, `t4bs`, `theduganhouse`,
  `visitnorthwood`, `warrendugan`, `warrenmd`), including `www`, `private.*`, and subdomains, render
  from one brand config per domain and BaseNative tokens and components only. This knowledge base
  supplies the iOS-derived visual rules, token roles, and control anatomy those migrations use.
  See [`../adr/0011-basenative-unification-zero-custom-ui.md`](../adr/0011-basenative-unification-zero-custom-ui.md).
- **ADR 0012 — BaseNative builder and GreenPut multi-tenant generator.** GreenPut business sites
  are declarative `SiteManifest`s rendered by `@basenative/builder` from registered BaseNative
  composites and the five page templates, with no raw HTML/CSS escape hatches and no new
  `apps/<business>` folders. Builder output must follow the iOS foundation rules and tokens here.
  See [`../adr/0012-basenative-builder-greenput-multitenant.md`](../adr/0012-basenative-builder-greenput-multitenant.md).
- **Brand derivation.** Domain colours come from `deriveTheme()` in `libs/basenative/src/brand.js`:
  WCAG 2.2 AA pairs, the OKLCH ±5° hue gate, a 3:1 fill floor, and the 1px ring for light fills.

## Provenance

| Source | Version | Licence | What was distilled |
|---|---|---|---|
| `@basenative/ios` | 2.3.2 | Apache-2.0 | `src/tokens.js`, `src/tokens.css`, `src/css.js`, `src/posture.js`, `src/index.js`, `README.md`, `types/*` |
| `@basenative/platform` | 2.1.0 | Apache-2.0 | `data/tokens.json`, `src/tokens.css`, `src/tokens.js`, `src/kit.js`, `src/emit.js`, `src/css.js`, `src/components.css`, `src/components.js`, `src/behavior.js`, `src/contrast.js`, `src/platform.js`, `src/verify.js`, `src/html.js`, `src/ids.js`, `src/catalog.js`, `src/catalog.css`, `catalog/server.js`, `README.md`, `types/*` |

- `@basenative/ios` is an original implementation informed by Apple's published design
  specifications. Its `PROVENANCE` map marks each group as `documented` or `estimate` (see
  [`ios-posture.md`](ios-posture.md#provenance)).
- `@basenative/platform` values were extracted from the iOS/iPadOS 27 and macOS 27 Figma kits
  (read-only, 2026-10-21). Its `PROVENANCE` marks colour, typography, dimensions, control sizes,
  Liquid Glass, and materials as `kit`; Liquid Glass blur as `mapped`; material blur as `unread`;
  increased contrast as `derived`; motion as `absent`; shadows as `per-component`.
- `tokens.json` was generated from the two token sheets and data files. All 268 iOS declarations
  and all 2,962 platform declarations are preserved verbatim, in source order.

## Known limits carried over from the sources

The platform package lists ten items its kit screenshots could not settle (pixel fit of dense
pages, macOS pressed fills, macOS selected segment fill, iOS switch size, material blur radii,
macOS Title 2 Emphasized family, corner smoothing, motion, increased contrast, symbols). They are
reproduced in [`components-and-behaviors.md`](components-and-behaviors.md#open-verification-items).
