# @basenative/server

## 3.3.1

### Patch Changes

- @basenative/runtime@3.3.1

## 3.3.0

### Patch Changes

- @basenative/runtime@3.3.0

## 3.2.0

### Patch Changes

- Updated dependencies [67013fd]
- Updated dependencies [6d735e2]
  - @basenative/runtime@3.2.0

## 3.1.0

### Patch Changes

- Updated dependencies [f88c30b]
  - @basenative/runtime@3.1.0

## 3.0.0

### Patch Changes

- @basenative/runtime@3.0.0

## 2.4.0

### Patch Changes

- Updated dependencies [4f3a5bb]
  - @basenative/runtime@2.4.0

## 2.3.2

### Patch Changes

- fca7129: Effects settle once per write. A `set()` queues subscribers, runs derived computeds until the graph settles, then runs each user effect once. An effect that writes a signal it also read throws `BN_EFFECT_LOOP` and tells the caller to use `.peek()` or write a different signal.

  `class` and `:class` merge. `mergeClass()` is shared by `render()` and `hydrate()`, so `class="item" :class="done() ? 'done' : ''"` keeps both tokens. A false or null binding adds nothing.

  `@basenative/validate` reports React habits (`className`, `htmlFor`, `onClick`, `dangerouslySetInnerHTML`, and `{expr}` text) with the BaseNative replacement. `bn from-jsx` applies the same translation to a draft file.

- Updated dependencies [fca7129]
  - @basenative/runtime@2.3.2

## 2.3.1

### Patch Changes

- @basenative/runtime@2.3.1

## 2.3.0

### Patch Changes

- @basenative/runtime@2.3.0

## 2.2.0

### Patch Changes

- @basenative/runtime@2.2.0

## 2.1.0

### Patch Changes

- @basenative/runtime@2.1.0

## 2.0.1

### Patch Changes

- Updated dependencies
  - @basenative/runtime@2.0.1

## 2.0.0

### Major Changes

- Unify all 45 BaseNative packages at 2.0.0 under a changesets fixed group.

### Patch Changes

- Updated dependencies
  - @basenative/runtime@2.0.0

## 0.6.4

### Patch Changes

- ae4701e: First release on npmjs.org. `@basenative/*` moves off GitHub Packages, so installing any package no longer needs a token.

  Every package now declares a `types` condition for each JavaScript subpath, so TypeScript finds the declarations under `moduleResolution: "bundler"` and `"node16"`; ships without its test files; declares `sideEffects` for bundlers; and is published with an npm provenance attestation through trusted publishing.

  The version moves even where the code did not: the same version number already exists on GitHub Packages with different contents, and reusing it on npm would fail a consumer's lockfile integrity check when it switches registry.

- Updated dependencies [ae4701e]
  - @basenative/runtime@0.6.4

## 0.6.3

### Patch Changes

- 9741b75: Public-readiness metadata sweep, no behavior change:

  - Add a per-package `LICENSE` file (Apache-2.0) — previously only the repo root
    carried one, so it was never included in the published tarball.
  - Fix `repository.url`/`homepage`/`bugs.url` to the correct `DuganLabs/BaseNative`
    casing with a `git+` prefix on `repository.url`, matching npm's convention; add
    the `bugs` field to `@basenative/eslint-config` and `@basenative/tsconfig`, which
    were missing it.
  - Normalize `publishConfig` to `{ "access": "public" }` across every publishable
    package. The previous per-package `registry` override duplicated the scope
    mapping `.npmrc` already sets for `@basenative:*` (and that the Release/publish
    workflows reassert via `actions/setup-node`'s `registry-url`/`scope` inputs), so
    it only added drift risk and would have blocked a future npmjs registry target.
  - Fix README `## License` sections that said `MIT` while `package.json` and the
    repo `LICENSE` say `Apache-2.0` (`auth`, `config`, `date`, `db`, `fetch`, `flags`,
    `fonts`, `forms`, `i18n`, `icons`, `logger`, `marketplace`, `middleware`,
    `notify`, `realtime`, `router`, `runtime`, `server`, `tenant`, `upload`,
    `visual-builder`); add a missing `## License` section to `builder` and `evals`.
  - Add the missing `README.md` for `@basenative/integrations` (Plaid Link +
    accounts/transfers, and the pure float-yield-optimization math).

  No `private`/version/`exports` changes. `@basenative/evals`, `fonts`, and `icons`
  stay private and are not part of this changeset.

- Updated dependencies [9741b75]
  - @basenative/runtime@0.6.3

## 0.6.2

### Patch Changes

- 9bd4c1b: Fix CodeQL `js/incomplete-html-attribute-sanitization` (alert #140) by applying a final, literal `"` → `&quot;` replace at the attribute serialisation sink in `render.js`, making the sink itself provably quote-free instead of relying on upstream escaping alone.

## 0.6.1

### Patch Changes

- ebecc61: Static attribute values in a template are re-emitted inside double quotes; a single-quoted value containing `"` could previously break out of them. Bare double quotes in static values are now written as `&quot;` (existing entities are left intact).
- Updated dependencies [40a3472]
  - @basenative/runtime@0.6.1

## 0.6.0

### Minor Changes

- 62d9857: Add a general template-directive extension hook and the `@feature` / `@t` directives.

  - **runtime / server**: new `registerDirective(name, { on: 'template' | 'element', server, client })` in `@basenative/runtime/shared/directives`, consulted by both the SSR renderer and client hydrate/bind loops, so other packages can add directives without the core importing them. Additive; existing directives are unchanged.
  - **flags**: `<template @feature="flagName">` / `@else`, driven by a synchronous `ctx.$flags` created with the new `createFlagContext(flagManager, context?)`. With no provider the block renders as disabled and a `BN_FEATURE_NO_PROVIDER` diagnostic is emitted.
  - **i18n**: `<el @t="message.key">fallback</el>` sets the element text from `ctx.$i18n.t(key, ctx)`; re-renders on `onLocaleChange()` client-side. With no provider the existing content is preserved and `BN_T_NO_PROVIDER` is emitted.
  - **validate / mcp**: both directives are recognised by the validator's known-directive list and listed in the MCP directive reference.

### Patch Changes

- Updated dependencies [62d9857]
  - @basenative/runtime@0.6.0

## 0.5.0

### Minor Changes

- d3e979d: Security: close a sandbox escape in the CSP-safe expression evaluator, and escape SSR output by default.

  **Evaluator sandbox escape (runtime — critical).** `safeMemberRead` consulted its blocklist only for string keys, so a non-string computed key such as `x[["constructor"]]` skipped the guard and was coerced to `"constructor"` by the property read itself, reaching `Function` — arbitrary code execution from an ordinary `{{ }}` expression, in both the client runtime and SSR. Keys are now resolved with ToPropertyKey semantics _before_ the blocklist check, and object/array computed keys are rejected outright.

  **SSR output escaping (server — high).** `render()` performed no HTML escaping, so any application rendering user-supplied data was XSS-injectable with no malicious template required. Interpolated values and `:attr` bindings are now HTML-escaped on both server and client (one shared module, so the two sides cannot diverge again); URL-bearing attributes (`href`, `src`, `action`, `formaction`, …) reject `javascript:`, `vbscript:`, `data:`, `blob:` and `file:` schemes and report `BN_UNSAFE_URL`; `'` is escaped in attribute values. Static template markup is never escaped — only substituted data.

  **New API.** `raw(value)`, exported from `@basenative/runtime`, is the explicit per-value opt-out for trusted markup. It does not bypass the URL-scheme guard. `findInterpolations` is exported from `@basenative/runtime/shared/escape` — a linear scanner that replaces the polynomial `{{ }}` regex on the untrusted-input path.

  **Behaviour change.** Templates that relied on unescaped interpolation to inject markup must now wrap those values in `raw()`.

### Patch Changes

- ce9ff49: Fix broken published-package imports and types resolution.

  - `@basenative/runtime`: move `src/shared/expression.js` inside the package and update internal imports from `../../../src/shared/expression.js` to `./shared/expression.js`. Add `./shared/expression` subpath export so server can consume it. Add `types` conditional to the main export.
  - `@basenative/server`: switch `render.js` to import `evaluateExpression` from `@basenative/runtime/shared/expression`. Add `@basenative/runtime` as a workspace dependency. Add `types` conditional to exports.
  - `@basenative/router`: add `types` conditional to exports so TypeScript with `moduleResolution: "bundler"` resolves the bundled `types/index.d.ts`.

  Closes DuganLabs/basenative#54, #55, #56.

- Updated dependencies [ce9ff49]
- Updated dependencies [d3e979d]
  - @basenative/runtime@0.5.0

## 0.4.0

### Minor Changes

- fdfa251: v1.0 release readiness: comprehensive test coverage, complete documentation, deployment examples, and CI/CD hardening.
  - 682 tests across all 21 packages (was ~250)
  - Package-level READMEs for npm publishing
  - Cloudflare Workers and Node.js deployment examples
  - CLAUDE.md for AI assistant guidance
  - Root README rewrite for open-source audience
  - All package.json files have complete npm publishing metadata
