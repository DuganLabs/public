# ADR 0010 — Landing and login tokens map onto BaseNative roles; `--bn-*` is retired

- Status: **accepted**
- Date: 2026-12-15
- Owner: CAO

## Context

The shared landing, login, and owner pages (`libs/basenative/src/styles.js`, formerly the coming-soon kit, moved by ADR 0008 P6) declare their
own token names (`--bg`, `--surface`, `--fg`, `--accent`, …) and, until this
change, unused `--bn-*` aliases. BaseNative `DESIGN.md` already said `--bn-*`
is retired, while the theme README still described a `--bn-*` ladder in
`tokens-legacy.css` (the file is gone; the theme package bridges `--color-*`
roles). Brief F5 / card T7 asks for a 1:1 map onto `--color-*` and
`--spacing-*` roles, a list of drift, and one written rule for the prefix.

## Decision

- Coming-soon tokens map onto the existing BaseNative token sheet. The map lives
  in `libs/basenative/src/token-map.js` and `libs/basenative/TOKEN-MAP.md`,
  covered by `libs/basenative/test/token-map.test.mjs`. T8 consumes that map
  rather than inventing names.
- There is one token system for color, spacing, radius, shadow, z-index, type
  and size. Do not add a parallel coming-soon sheet or new `--spacing-*` /
  `--color-*` steps (including `--spacing-16` and `--spacing-half`, which
  DESIGN.md once mentioned but the sheet does not declare).
- `--bn-*` is retired. Do not add `--bn-*` aliases in `tokens.css`, in
  `@basenative/theme`, or in the `libs/basenative` page stylesheet. The one leftover is `tokensCss()` in `libs/basenative/src/tokens.js` (a `--bn-*` tier from ADR 0008 P2): nothing renders it, and T8 renames or drops it. The written rule is the Tokens
  section of `apps/basenative-framework/workspace/DESIGN.md`. The theme package’s
  CTI+ bridge re-points those same category-first roles; it is not a `--bn-*`
  ladder. Apps still pinned to BaseNative 2.x may keep local `--bn-*` until they
  move to 3.x (card T9).
- The BaseNative sheet accent stays `--color-tint` `#e8920a`. Per-site coming-soon
  accents override the same roles at runtime from `brand.primary`. T7 does not
  change landing paint; listed drift is for T8.

## Consequences

- T8 can switch coming-soon onto `@basenative/components/tokens.css` from a
  written, tested map.
- Documentation no longer contradicts itself about `--bn-*`.
- Value drift (surfaces, separators, off-scale spacing, radius, shadow) is
  explicit, so a later visual change is a deliberate T8 choice.

## Alternatives considered

- **Keep `--bn-*` as a documented compatibility bridge.** Rejected: the aliases
  in coming-soon were unread, `tokens-legacy.css` is gone, and DESIGN.md had
  already retired the prefix. A compatibility story would re-open the
  contradiction T7 was asked to close.
- **Change coming-soon paint in this card to match the sheet exactly.**
  Rejected: F5 leaves visual adoption to T8, with agreed screenshot tolerances.

## Related

- `apps/basenative/pm/briefs/F5-dogfood-basenative-on-the-duganlabs-sites.md` (T7, T8, T9)
- `apps/basenative-framework/workspace/DESIGN.md`
- [ADR 0001 — BaseNative is the source of truth for shared code patterns](0001-basenative-is-source-of-truth.md)
