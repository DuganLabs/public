# @basenative/components

Build semantic interfaces with HTML templates, signal-based view models and token-based styles. The [component directory](../../docs/api/components.md#component-directory) lists the registered variants and factory inputs for each component.

## Install

```sh
pnpm add @basenative/components @basenative/server
```

## Quick start

```js
import { loadRegistry, renderComponent } from '@basenative/components';
import { render } from '@basenative/server';

const registry = loadRegistry();
const { html, viewModel } = renderComponent(registry, render, 'button', {
  label: 'Save draft',
  type: 'submit',
  variant: 'primary',
});
```

Use `html` as the server output. Create a client model with matching props when attaching behavior. For a direct factory import, use `import { create } from '@basenative/components/button'`. The factory returns the view model. Pass only trusted component markup to HTML slots. See [field composition and escaping](../../docs/api/components.md#compose-a-labeled-field).

## Styles

Import the complete stylesheet in a CSS-aware bundler.

```js
import '@basenative/components/css';
```

Alternatively call `assembleStyles(registry, ['button'])` from the package to get the token sheet and selected component CSS. Include nested components in the list.

### App shell masthead

The optional `headerHtml` slot places a phone masthead just before
`aside[data-variant="sidebar"]` and `main[data-variant="default"]` in the
document body. At 48rem and wider the sidebar takes over and the masthead
is hidden. Set the sidebar's `headerHtml` for the wide layout. A separate
page header keeps its native display when the sidebar is missing or marked
`hidden`. A header marked `hidden` stays hidden at every width.

### Brand foregrounds

Re-pointing `--palette-primary-*` at your brand is only half the job: something has
to be readable *on top of* those filled boxes. Four tokens name that foreground, so a
brand built on a light hue (amber, mint, sand) stays legible without forking any CSS:

| Token | Default | Applies to |
|-------|---------|------------|
| `--color-text-on-primary` | `--palette-white` | primary button label, `[aria-current="page"]` in pagination, toggle knob when on |
| `--color-text-on-accent` | `--color-text-on-primary` | checkbox tick, radio dot, data-grid checkbox tick (these sit on `--palette-accent-600`) |
| `--color-text-on-error` | `--palette-white` | destructive button label |
| `--color-bkg-toggle-knob-legacy` | `--palette-white` | toggle knob when off (rides the neutral track, not the brand) |

Two more tokens split "the page" from "a thing sitting on the page", which are the
same colour only on a light theme:

| Token | Default | Applies to |
|-------|---------|------------|
| `--color-surface-control` | `--color-surface` | input, textarea, select, combobox input, checkbox, radio, secondary button |
| `--color-surface-card` | `--color-surface` | card |

```css
:root {
  --palette-primary-600: #e8920a;   /* amber brand */
  --color-text-on-primary: #1a0a00;    /* 7.86:1 — white would be 2.46:1 */
}
```

## API

Use the [API reference](../../docs/api/components.md) for the registry, server rendering, validation, IDs, state utilities and responsive layout. The [migration guide](../../docs/migration.md#component-migration-steps) covers the transition from the earlier string renderers.

## License

Apache-2.0
