# BaseNative workspace patterns

## Public server kit documentation

The catalog uses the DuganLabs workspace package `@duganlabs/basenative`. The
[documentation host handler](../../services/tenant-site/src/documentation-host.js)
is independent of the apex launch switch and published tenant data. Its exact
origin is `https://docs.basenative.com`. The host is **disabled by default**:
only a separately approved deployment with `GREENPUT_DOCS_ENABLED=true`
can expose the new routes. No live launch is implied by these source checks.

The [section catalog](../../libs/basenative/src/catalog.js) derives its entries,
templates, examples and machine-readable text from the shared builder's
`COMPOSITE_REGISTRY`. The first-page tutorial takes a validated brand and
demonstrates manifest validation, a hero and a keyboard-operable FAQ.

Open **Section catalog** and expand an entry. **Link to** gives that entry a
shareable address, such as `/#section-site-header`. The same links appear beside
each JSON example in `/llms.txt`. Browsers that reveal a fragment inside a native
disclosure open the selected entry. You can also expand the named entry manually.

Place objects with a `type` in the page's `sections` array. Merge the complete
`site-header` and `site-footer` examples at the top level of the manifest beside
`pages`. The builder already renders both, so inserting a second copy into
`sections` would repeat the navigation or footer. For example, in the first-page
tutorial, apply the two parsed objects before validation:

```js
const configured = { ...manifest, ...headerExample, ...footerExample }
const result = validateSiteManifest(configured)
if (!result.valid) throw Error(result.errors.join(' '))
return renderSitePage(configured, '/')
```

The playground remains restricted to the verified primary owner even when the
documentation flag is enabled. In the local synthetic fixture, open
`/playground?example=faq-accordion&variant=multiple` to try the two-question
example. Select a preset and choose **Update preview**. The server passes the
selected props to the registered renderer and shows the same object as section
JSON. Give the section a unique ID when adding it to a page.

Open **Select JSON for copying** to reveal a read-only field. Its selection is
limited to the current example. Copy the selected JSON, then follow **Back to
preview options**. Native fragment navigation preserves the selected preset
without submitting or reloading the document. The documentation does not mount
page scripts, accept writes, call customer services or load tenant revisions.

When adding a registered section, add the integration note and JSON example to
the [catalog examples module](../../libs/basenative/src/catalog-examples.js). Add
preview states only when the section can run without service calls or sensitive
records.

## Local acceptance

The focused [catalog tests](../../libs/basenative/test/catalog.test.mjs) render
each documented JSON object where the text says it belongs, including exactly
one automatic header and footer. The
[host tests](../../services/tenant-site/test/documentation-host.test.mjs) check
disabled-by-default routing, exact-origin isolation, verified-owner access,
read-only requests and the absence of customer or tenant-service calls. The
[browser checks](../../services/tenant-site/test/documentation-host-browser.mjs)
reopen direct links, select the current example and return to the preset by
keyboard and touch, with scripts disabled, both themes and widths of 320, 390,
768 and 1440 CSS pixels. They can target a locally dry-built Worker by setting
`TENANT_WORKER_PATH` to its bundle. Browser checks do not use live site
data or activate a host.

This document covers the catalog and its documentation shell only. Other
workspace, editorial, project and commercial patterns require their separate
implementation and acceptance evidence.

## Shared native controls and workspace parity

The [shared section primitive](../../libs/basenative/src/workspace-section.js)
gives both the catalog and private revision editor the same opt-in fragment
heading and escaping contract. Their host-specific shells and access policies
remain separate.

The ordinary BaseNative and tenant-site e2e targets exercise the existing
native select/date/time picker implementation, CSP, keyboard and touch,
selection/cancellation, local date-time precision, and the synthetic private
editor and populated Leads views at four widths in both themes. Check that
native validity prevents a write, Search can reach its next meaningful
control, theme changes leave form values intact, and each compressed response
stays below 20 KiB.

The cross-framework parity rehearsal deliberately loads both BaseNative
implementations outside production. Install the nested workspace's locked
dependencies separately, then run from the repository root:

```sh
pnpm --dir apps/basenative-framework/workspace install --frozen-lockfile --ignore-scripts
node --test services/tenant-site/test/workspace-framework-parity-browser.mjs
```

The browser check compares script-disabled skip/disclosure behavior in the
nested app shell with the real seeded private revision editor, including
required-field focus, no invalid submission and a 20 KiB compressed response
budget. It does not activate any route or use live records. This explicit
cross-workspace check avoids reinstalling the nested dependencies on every
ordinary Worker CI run.

The tenant Worker and GreenPut route contract rejects raw native select or
disclosure markup in product modules. The T4BS Daily schedule uses the same
BaseNative server field and accordion renderers; the separate T4BS component
adoption guard prevents views introducing those raw tags again. The Daily
operator fixture checks search by phrase and number, dismissal without mutation,
explicit Pin, past-day disclosures, theme, and keyboard/touch behavior.

The private editor's browser fixture measures the actual rendered footer at 320,
390, 768 and 1440 CSS pixels in both themes: independent 44px appearance targets,
a painted keyboard focus indicator on the selected theme, no whole-panel ring on
fragment navigation, pointer/touch entry into the editor, and unchanged unsaved
values. These are offline, seeded Worker and browser checks, not production
inspection or physical-device/operator sign-off.
