# @basenative/components API

Each catalog entry combines an HTML template, a stylesheet and a factory that creates a signal-based view model. The [migration guide](../migration.md#component-migration-steps) explains how to replace the earlier string renderers. The [historical renderer reference](components-v2.md) preserves old signatures for maintainers of earlier releases.

## Render a component

Install `@basenative/components` and `@basenative/server` at compatible versions. This server example creates a submit button.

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

`loadRegistry()` returns a registry of compiled definitions. Reuse it between requests. `renderComponent(registry, render, name, props)` creates a fresh view model and returns it alongside the rendered HTML. For client interaction, create a view model in the browser with the same initial props and attach it to matching server markup using the [runtime](runtime.md). HTML alone does not install event handlers.

When registering your own component, supply a string template and a factory that returns a view model object. A definition registered only for its variants can omit the template. Calling `renderComponent` on that definition raises a `TypeError`.

## Compose a labeled field

Use the same registry and server renderer. Give the control a stable ID and pass its markup to the field. Each control in the document needs its own ID.

```js
const input = renderComponent(registry, render, 'input', {
  id: 'contact-email', name: 'email', type: 'email', required: true,
});
const field = renderComponent(registry, render, 'field', {
  controlId: 'contact-email', label: 'Email', controlHtml: input.html, required: true,
});
```

Use `bindFieldValidation(root)` to install client validation on a form subtree and `reportField(control)` to update an individual control. Put native constraints on the control itself. The required mark on the label is visual. Always check submissions on the server too.

### Telephone formatting and native constraints

Use `type: 'tel'` with `name`, a visible label, and `autocomplete: 'tel'`. Set `phoneCountry: 'US'` to format US numbers as the user types or pastes. The field keeps explicit international numbers and unsupported input visible. The named input submits the displayed value, including separators. Normalize and validate that value at your submission boundary if your service stores a canonical number.

Hydration installs the input's behavior. If you use server markup without hydrating it, import `bindPhoneInput` from `@basenative/runtime/shared/phone-input` and invoke it on the opted-in field. Without JavaScript the same labelled field accepts ordinary telephone text.

Use `min`, `max` and `step` with number, date and time controls. For text-like fields, use `minlength`, `maxlength` and `pattern` where they apply. A pattern reports the final value at validation time and does not prevent intermediate editing. Avoid setting a short `maxlength` on formatted telephone fields, since it can cut off a pasted country code or extra digits before validation sees them.

## Select a single value

The [Select factory](#select) has two variants. The default `select` variant uses a button and listbox. Hydrate it with the same initial props as the server markup. Pass `id`, a visible label that references that ID, `label` for the listbox, and `name` for the submitted field.

```js
const trade = renderComponent(registry, render, 'select', {
  id: 'service-trade', name: 'trade', label: 'Trade', value: 'electrical',
  options: [
    { value: 'electrical', label: 'Electrical' },
    { value: 'plumbing', label: 'Plumbing' },
  ],
});
const field = renderComponent(registry, render, 'field', {
  controlId: 'service-trade', label: 'Trade', controlHtml: trade.html,
});
```

Enclose `field.html` in a form. In the popover variant, the named hidden input carries the option’s `value`. The trigger alone does not submit anything. Opening and moving with the arrows, Home, End or a typed character does not change the form value. Enter or Space commits the active option. Escape closes without committing. Tab closes and moves focus onward.

Set `variant: "native"` for browser-managed interaction before hydration. It renders a real `<select>`, which carries the name and selected value itself. Disabled native selects are omitted from submission. Use a plain labelled `<select>` with a native constraint such as required when the form needs it. The factory has no required prop. In the popover variant, the `disabled` prop disables the trigger alone. Omit `name` or use a disabled fieldset to exclude its hidden value. Validate allowed values on the server in both cases.

Choose [Combobox](#combobox) when the user needs to filter choices by typing, and [date and time inputs](date.md) when the value represents a calendar date or wall time.

## Escaping policy

Ordinary text bindings escape text. Pass only trusted, already rendered markup to slots such as `controlHtml` and `bodyHtml`. Never put raw user text into one of these slots. Validate URL destinations independently. Choose names and variants from the registry.

## Deterministic IDs

Prefer explicit IDs for hydrated controls. When using `nextId(prefix)`, call `resetIds()` before each server render and keep component order identical on server and client. The counter is module scoped. Avoid relying on its state across asynchronous work.

## Styling

Import `@basenative/components/css` with a CSS-aware bundler to include layer ordering, reset, tokens, layout, catalog styles and states. For a subset, `assembleStyles(registry, usedNames)` returns the token sheet and the CSS for the names supplied. Include nested components too. The package also exports `layers.css`, `reset.css`, `tokens.css`, `layout.css`, `trinity.css`, `states.css` and individual `<slug>/styles.css` paths. See [brand foregrounds](../../packages/components/README.md#brand-foregrounds).

### Responsive stacking

Give a table a container that supports inline size queries. At 40rem or narrower the default and striped variants stack cells by row. The table view model derives cell labels from column headings. The visible stacked labels are hidden from assistive technology and the column headers remain in the DOM. Keep headings descriptive and check both the wide and narrow presentation. See the [template](../../packages/components/src/table/index.html) and [container rules](../../packages/components/src/table/styles.css).

## Registry and utilities

Use `registry.listComponents()`, `registry.getComponent(name)` and `registry.listVariants(name)` to inspect the loaded catalog. The [registry module](../../packages/components/src/registry.js) also exposes `createRegistry`, `registry`, `validateTemplate` and `validateCss` for custom registrations. The aggregate export for a component and its subpath `create(props)` both expose factory access. Use the loaded definition when you need compiled template text.

- [Toast queue](../../packages/components/src/toast/index.js) uses `createToaster`.
- [Scheduling state](../../packages/components/src/calendar-state.js) provides `createCalendarState`, `createPipelineState`, `eventsCollide`, `getEventDuration` and `updateEvent`.
- The separate [placeholder utility](../../packages/components/src/skeleton.js) still exports `renderSkeleton(options)`. The [layout grid](../../packages/components/src/layout-grid.js) exports `renderLayoutGrid` and `layoutGridStyles`.

## Component directory

Each entry lists the registry name, subpath, registered variants and factory inputs. A question mark identifies a property marked optional in the source declaration. Check the linked factory for conditional requirements, nested types and defaults. For example, a hero requires either `title` or trusted rendered `titleHtml`. When both are supplied, `titleHtml` takes precedence. See the [example catalog](../../examples/express/trinity-catalog.js) for compositions.

<!-- Generated by packages/components/scripts/build-reference.mjs -->

## Accordion

`@basenative/components/accordion` · `accordion.create(props)` · [Factory](../../packages/components/src/accordion/index.js) · [Declaration](../../packages/components/types/accordion.d.ts)

Registered variants include `default`.

`summary: string`, `bodyHtml?: string`, `name?: string`, `open?: boolean`, `variant?: string`

## Alert

`@basenative/components/alert` · `alert.create(props)` · [Factory](../../packages/components/src/alert/index.js) · [Declaration](../../packages/components/types/alert.d.ts)

Registered variants include `info`, `success`, `warning`, `danger`.

`title: string`, `body: string`, `dismissHtml?: string`, `variant?: string`

## App Bar

`@basenative/components/app-bar` · `appBar.create(props)` · [Factory](../../packages/components/src/app-bar/index.js) · [Declaration](../../packages/components/types/app-bar.d.ts)

Registered variants include `app-bar`.

`items: AppBarItem[]`, `barLimit?: number`, `moreLabel?: string`, `label?: string`, `id?: string`, `variant?: string`

## App Shell

`@basenative/components/app-shell` · `appShell.create(props)` · [Factory](../../packages/components/src/app-shell/index.js) · [Declaration](../../packages/components/types/app-shell.d.ts)

Registered variants include `default`.

`sidebarHtml: string`, `appBarHtml: string`, `contentHtml: string`, `headerHtml?: string`, `mainId?: string`, `variant?: string`

## Avatar

`@basenative/components/avatar` · `avatar.create(props)` · [Factory](../../packages/components/src/avatar/index.js) · [Declaration](../../packages/components/types/avatar.d.ts)

Registered variants include `default`, `tone-0`, `tone-1`, `tone-2`, `tone-3`, `tone-4`, `tone-5`, `tone-6`, `tone-7`.

`src?: string`, `alt?: string`, `initials?: string`, `variant?: string`

## Badge

`@basenative/components/badge` · `badge.create(props)` · [Factory](../../packages/components/src/badge/index.js) · [Declaration](../../packages/components/types/badge.d.ts)

Registered variants include `default`, `info`, `success`, `warning`, `danger`.

`label: string`, `variant?: string`

## Breadcrumb

`@basenative/components/breadcrumb` · `breadcrumb.create(props)` · [Factory](../../packages/components/src/breadcrumb/index.js) · [Declaration](../../packages/components/types/breadcrumb.d.ts)

Registered variants include `breadcrumb`.

`items: BreadcrumbItem[]`, `label?: string`, `variant?: string`

## Button

`@basenative/components/button` · `button.create(props)` · [Factory](../../packages/components/src/button/index.js) · [Declaration](../../packages/components/types/button.d.ts)

Registered variants include `default`, `primary`, `ghost`, `destructive`.

`label: string`, `variant?: string`, `size?: 'sm' | 'md' | 'lg'`, `href?: string`, `type?: 'button' | 'submit' | 'reset'`, `disabled?: boolean`, `busy?: boolean`, `loading?: boolean`, `onActivate?: (event: MouseEvent) => void`

## Calendar

`@basenative/components/calendar` · `calendar.create(props)` · [Factory](../../packages/components/src/calendar/index.js) · [Declaration](../../packages/components/types/calendar.d.ts)

Registered variants include `month`, `schedule`.

`year: number`, `month: number`, `today?: string`, `selected?: string`, `events?: CalendarEvent[]`, `onDrop?: (drop: { eventId: string, date: string, hour: number, minute: number, datetime: string, sourceType: string }) => void`, `prevHtml?: string`, `nextHtml?: string`, `bodyHtml?: string`, `prevLabel?: string`, `nextLabel?: string`, `onMonthChange?: (event: { year: number, month: number }) => void`, `variant?: string`

## Card

`@basenative/components/card` · `card.create(props)` · [Factory](../../packages/components/src/card/index.js) · [Declaration](../../packages/components/types/card.d.ts)

Registered variants include `default`, `floating`.

`title: string`, `body: string`, `variant?: string`, `footerHtml?: string`

## Checkbox

`@basenative/components/checkbox` · `checkbox.create(props)` · [Factory](../../packages/components/src/checkbox/index.js) · [Declaration](../../packages/components/types/checkbox.d.ts)

Registered variants include `checkbox`.

`label: string`, `checked?: boolean`, `disabled?: boolean`, `onToggle?: (checked: boolean) => void`

## Choice Group

`@basenative/components/choice-group` · `choiceGroup.create(props)` · [Factory](../../packages/components/src/choice-group/index.js) · [Declaration](../../packages/components/types/choice-group.d.ts)

Registered variants include `choice-group`.

`legend: string`, `name: string`, `type?: "radio" | "checkbox"`, `options: ChoiceOption[]`, `value?: string`, `values?: string[]`, `variant?: string`, `onChange?: (change: ChoiceChange) => void`

## Code Block

`@basenative/components/code-block` · `codeBlock.create(props)` · [Factory](../../packages/components/src/code-block/index.js) · [Declaration](../../packages/components/types/code-block.d.ts)

Registered variants include `code`.

`code: string`, `caption?: string`, `actionsHtml?: string`, `variant?: string`

## Combobox

`@basenative/components/combobox` · `combobox.create(props)` · [Factory](../../packages/components/src/combobox/index.js) · [Declaration](../../packages/components/types/combobox.d.ts)

Registered variants include `default`.

`id: string`, `label: string`, `inputHtml: string`, `options?: ComboboxOption[]`, `open?: boolean`, `activeValue?: string`, `onSelect?: (event: { value: string, label: string }) => void`, `variant?: string`

## Command Palette

`@basenative/components/command-palette` · `commandPalette.create(props)` · [Factory](../../packages/components/src/command-palette/index.js) · [Declaration](../../packages/components/types/command-palette.d.ts)

Registered variants include `command-palette`.

`id: string`, `label: string`, `searchHtml: string`, `groups?: PaletteGroup[]`, `activeValue?: string`, `emptyText?: string`, `onSelect?: (event: { value: string, label: string }) => void`, `variant?: string`

## Data Grid

`@basenative/components/datagrid` · `datagrid.create(props)` · [Factory](../../packages/components/src/datagrid/index.js) · [Declaration](../../packages/components/types/datagrid.d.ts)

Registered variants include `datagrid`.

`columns: DatagridColumn[]`, `rows: DatagridRow[]`, `caption?: string`, `orientation?: 'item' | 'metric'`, `selectable?: boolean`, `selectedIds?: string[]`, `selectAllHtml?: string`, `onSort?: (sort: { key: string, dir: 'asc' | 'desc' }) => void`, `onSelectionChange?: (ids: string[]) => void`, `variant?: string`

## Dialog

`@basenative/components/dialog` · `dialog.create(props)` · [Factory](../../packages/components/src/dialog/index.js) · [Declaration](../../packages/components/types/dialog.d.ts)

Registered variants include `default`, `destructive`.

`title: string`, `body?: string`, `bodyHtml?: string`, `childrenHtml?: string`, `id?: string`, `onChange?: (open: boolean) => void`, `variant?: string`, `closeHtml?: string`, `footerHtml?: string`

## Divider

`@basenative/components/divider` · `divider.create(props)` · [Factory](../../packages/components/src/divider/index.js) · [Declaration](../../packages/components/types/divider.d.ts)

Registered variants include `default`, `subtle`, `strong`, `vertical`.

`variant?: 'default' | 'subtle' | 'strong' | 'vertical'`

## Drawer

`@basenative/components/drawer` · `drawer.create(props)` · [Factory](../../packages/components/src/drawer/index.js) · [Declaration](../../packages/components/types/drawer.d.ts)

Registered variants include `drawer`.

`title: string`, `body?: string`, `bodyHtml?: string`, `childrenHtml?: string`, `id?: string`, `onChange?: (open: boolean) => void`, `closeHtml?: string`, `footerHtml?: string`, `variant?: string`

## Dropdown Menu

`@basenative/components/dropdown-menu` · `dropdownMenu.create(props)` · [Factory](../../packages/components/src/dropdown-menu/index.js) · [Declaration](../../packages/components/types/dropdown-menu.d.ts)

Registered variants include `default`.

`items: DropdownMenuItem[]`, `id?: string`, `popover?: boolean | 'auto' | 'manual'`, `label?: string`, `onSelect?: (action: string, item: DropdownMenuItem) => void`, `onClose?: () => void`, `variant?: string`

## Empty State

`@basenative/components/empty-state` · `emptyState.create(props)` · [Factory](../../packages/components/src/empty-state/index.js) · [Declaration](../../packages/components/types/empty-state.d.ts)

Registered variants include `empty-state`.

`title: string`, `body?: string`, `mediaHtml?: string`, `actionHtml?: string`, `variant?: string`

## Field

`@basenative/components/field` · `field.create(props)` · [Factory](../../packages/components/src/field/index.js) · [Declaration](../../packages/components/types/field.d.ts)

Registered variants include `field`, `inline`, `drop`, `code`.

`label: string`, `controlId: string`, `controlHtml?: string`, `variant?: string`, `hint?: string`, `error?: string`, `success?: string`, `required?: boolean`, `requiredMark?: string`, `requiredText?: string`, `optional?: boolean`, `optionalText?: string`, `prefix?: string`, `suffix?: string`, `leadingHtml?: string`, `trailingHtml?: string`, `reveal?: boolean`, `revealLabel?: string`, `clearable?: boolean`, `clearLabel?: string`, `stepper?: boolean`, `maxlength?: number`, `value?: string`, `length?: number`, `name?: string`, `filesText?: string`

## Form

`@basenative/components/form` · `form.create(props)` · [Factory](../../packages/components/src/form/index.js) · [Declaration](../../packages/components/types/form.d.ts)

Registered variants include `default`.

`name?: string`, `heading?: string`, `fieldsHtml: string`, `summaryHtml?: string`, `actionsHtml?: string`, `onSubmit?: (event: { name: string }) => void`, `variant?: string`, `statusMessage?: string`

## Hero

`@basenative/components/hero` · `hero.create(props)` · [Factory](../../packages/components/src/hero/index.js) · [Declaration](../../packages/components/types/hero.d.ts)

Registered variants include `stacked`, `overlay`, `split`.

`title?: string`, `titleHtml?: string`, `headingLevel?: 'h1' | 'h2'`, `eyebrow?: string`, `lede?: string`, `ledeHtml?: string`, `mediaSrc?: string`, `mediaAlt?: string`, `mediaHtml?: string`, `actionsHtml?: string`, `afterHtml?: string`, `actionsLabel?: string`, `variant?: string`

## Input

`@basenative/components/input` · `input.create(props)` · [Factory](../../packages/components/src/input/index.js) · [Declaration](../../packages/components/types/input.d.ts)

Registered variants include `default`, `sm`, `lg`.

`value?: string`, `id?: string`, `variant?: string`, `type?: string`, `phoneCountry?: 'US'`, `disabled?: boolean`, `invalid?: boolean`, `name?: string`, `placeholder?: string`, `autocomplete?: string`, `inputmode?: string`, `required?: boolean`, `readonly?: boolean`, `pattern?: string`, `min?: string | number`, `max?: string | number`, `step?: string | number`, `minlength?: number`, `maxlength?: number`, `accept?: string`, `multiple?: boolean`, `title?: string`

## List Group

`@basenative/components/list-group` · `listGroup.create(props)` · [Factory](../../packages/components/src/list-group/index.js) · [Declaration](../../packages/components/types/list-group.d.ts)

Registered variants include `default`.

`items: ListGroupItem[]`, `variant?: string`

## Multiselect

`@basenative/components/multiselect` · `multiselect.create(props)` · [Factory](../../packages/components/src/multiselect/index.js) · [Declaration](../../packages/components/types/multiselect.d.ts)

Registered variants include `multiselect`.

`id: string`, `label: string`, `inputHtml: string`, `options?: MultiselectOption[]`, `selected?: { value: string, label: string, dismissHtml: string }[]`, `open?: boolean`, `onChange?: (event: { values: string[] }) => void`, `variant?: string`

## Pagination

`@basenative/components/pagination` · `pagination.create(props)` · [Factory](../../packages/components/src/pagination/index.js) · [Declaration](../../packages/components/types/pagination.d.ts)

Registered variants include `pagination`.

`page: number`, `pages: number`, `hrefFor?: (page: number) => string`, `label?: string`, `prevLabel?: string`, `nextLabel?: string`, `variant?: string`

## Pipeline

`@basenative/components/pipeline` · `pipeline.create(props)` · [Factory](../../packages/components/src/pipeline/index.js) · [Declaration](../../packages/components/types/pipeline.d.ts)

Registered variants include `pipeline`.

`columns: PipelineColumn[]`, `onCardMove?: (move: { fromColumn: number, fromIndex: number, toColumn: number, toIndex: number }) => void`, `variant?: string`

## Popover

`@basenative/components/popover` · `popover.create(props)` · [Factory](../../packages/components/src/popover/index.js) · [Declaration](../../packages/components/types/popover.d.ts)

Registered variants include `popover`.

`triggerHtml: string`, `contentHtml: string`, `id?: string`, `mode?: 'auto' | 'manual'`, `label?: string`, `variant?: string`

## Progress

`@basenative/components/progress` · `progress.create(props)` · [Factory](../../packages/components/src/progress/index.js) · [Declaration](../../packages/components/types/progress.d.ts)

Registered variants include `default`.

`value?: number | null`, `max?: number`, `variant?: string`

## Radio

`@basenative/components/radio` · `radio.create(props)` · [Factory](../../packages/components/src/radio/index.js) · [Declaration](../../packages/components/types/radio.d.ts)

Registered variants include `default`.

`legend: string`, `name: string`, `options: RadioOption[]`, `value?: string`, `variant?: string`, `onChoose?: (value: string) => void`

## Rating

`@basenative/components/rating` · `rating.create(props)` · [Factory](../../packages/components/src/rating/index.js) · [Declaration](../../packages/components/types/rating.d.ts)

Registered variants include `rating`.

`legend: string`, `name: string`, `starHtml: string`, `value?: number`, `max?: number`, `onChange?: (change: { name: string, mode: string, values: number[], changed: number, selected: boolean }) => void`, `variant?: string`

## Search Field

`@basenative/components/search-field` · `searchField.create(props)` · [Factory](../../packages/components/src/search-field/index.js) · [Declaration](../../packages/components/types/search-field.d.ts)

Registered variants include `default`.

`label: string`, `controlId: string`, `name?: string`, `value?: string`, `clearLabel?: string`, `placeholder?: string`, `submitHtml?: string`, `onSearch?: (event: { name: string, value: string }) => void`, `onClear?: (event: { name: string }) => void`, `variant?: string`

## Segmented Control

`@basenative/components/segmented-control` · `segmentedControl.create(props)` · [Factory](../../packages/components/src/segmented-control/index.js) · [Declaration](../../packages/components/types/segmented-control.d.ts)

Registered variants include `segmented-control`.

`legend: string`, `name: string`, `options: SegmentedOption[]`, `value?: string`, `onChange?: (change: { name: string, mode: string, values: string[], changed: string, selected: boolean }) => void`, `variant?: string`

## Select

`@basenative/components/select` · `select.create(props)` · [Factory](../../packages/components/src/select/index.js) · [Declaration](../../packages/components/types/select.d.ts)

Registered variants include `select`, `native`.

`options: SelectOption[]`, `value?: string`, `id?: string`, `name?: string`, `label?: string`, `variant?: string`, `open?: boolean`, `disabled?: boolean`, `onChoose?: (value: string) => void`

## Sidebar

`@basenative/components/sidebar` · `sidebar.create(props)` · [Factory](../../packages/components/src/sidebar/index.js) · [Declaration](../../packages/components/types/sidebar.d.ts)

Registered variants include `sidebar`, `subnav`.

`sections: SidebarSection[]`, `label?: string`, `variant?: string`, `headerHtml?: string`

## Site Footer

`@basenative/components/site-footer` · `siteFooter.create(props)` · [Factory](../../packages/components/src/site-footer/index.js) · [Declaration](../../packages/components/types/site-footer.d.ts)

Registered variants include `default`.

`groups: SiteFooterGroup[]`, `noteHtml?: string`, `variant?: string`

## Skeleton

`@basenative/components/skeleton` · `skeleton.create(props)` · [Factory](../../packages/components/src/skeleton/index.js) · [Declaration](../../packages/components/types/skeleton.d.ts)

Registered variants include `skeleton`, `skeleton-text`, `skeleton-circle`, `skeleton-rect`.

`variant?: string`, `size?: string`

## Spinner

`@basenative/components/spinner` · `spinner.create(props)` · [Factory](../../packages/components/src/spinner/index.js) · [Declaration](../../packages/components/types/spinner.d.ts)

Registered variants include `spinner`, `inline`.

`label?: string`, `size?: string`, `variant?: string`

## Stepper

`@basenative/components/stepper` · `stepper.create(props)` · [Factory](../../packages/components/src/stepper/index.js) · [Declaration](../../packages/components/types/stepper.d.ts)

Registered variants include `stepper`.

`name?: string`, `steps: StepperStep[]`, `current?: string`, `onStep?: (event: { name: string, index: number, value: string, label: string }) => void`, `variant?: string`

## Table

`@basenative/components/table` · `table.create(props)` · [Factory](../../packages/components/src/table/index.js) · [Declaration](../../packages/components/types/table.d.ts)

Registered variants include `default`, `striped`.

`columns: string[]`, `rows: (string | TableCell)[][]`, `numeric?: number[]`, `caption?: string`, `orientation?: 'item' | 'metric'`, `rowLabels?: string[]`, `variant?: string`

## Tabs

`@basenative/components/tabs` · `tabs.create(props)` · [Factory](../../packages/components/src/tabs/index.js) · [Declaration](../../packages/components/types/tabs.d.ts)

Registered variants include `tabs`.

`id: string`, `label: string`, `name?: string`, `tabs: TabItem[]`, `value?: string`, `activation?: 'automatic' | 'manual'`, `onSelect?: (change: { name: string, mode: string, values: string[], changed: string, selected: boolean }) => void`, `variant?: string`

## Tag

`@basenative/components/tag` · `tag.create(props)` · [Factory](../../packages/components/src/tag/index.js) · [Declaration](../../packages/components/types/tag.d.ts)

Registered variants include `default`, `info`, `success`, `warning`, `danger`.

`label: string`, `value?: string`, `variant?: 'default' | 'info' | 'success' | 'warning' | 'danger'`, `removable?: boolean`, `removeLabel?: string`, `onRemove?: (value: string) => void`

## Textarea

`@basenative/components/textarea` · `textarea.create(props)` · [Factory](../../packages/components/src/textarea/index.js) · [Declaration](../../packages/components/types/textarea.d.ts)

Registered variants include `default`.

`value?: string`, `id?: string`, `rows?: number`, `placeholder?: string`, `variant?: string`, `disabled?: boolean`, `invalid?: boolean`, `name?: string`, `readonly?: boolean`, `required?: boolean`, `minlength?: number`, `maxlength?: number`

## Theme Toggle

`@basenative/components/theme-toggle` · `themeToggle.create(props)` · [Factory](../../packages/components/src/theme-toggle/index.js) · [Declaration](../../packages/components/types/theme-toggle.d.ts)

Registered variants include `theme-toggle`.

`legend?: string`, `name?: string`, `value?: string`, `onThemeChange?: (event: { name: string, mode: string, previousMode: string }) => void`, `variant?: string`

## Toast

`@basenative/components/toast` · `toast.create(props)` · [Factory](../../packages/components/src/toast/index.js) · [Declaration](../../packages/components/types/toast.d.ts)

Registered variants include `default`.

`items?: ToastItem[]`, `label?: string`, `live?: string`, `variant?: string`, `onPauseChange?: (paused: boolean) => void`

## Toggle

`@basenative/components/toggle` · `toggle.create(props)` · [Factory](../../packages/components/src/toggle/index.js) · [Declaration](../../packages/components/types/toggle.d.ts)

Registered variants include `switch`.

`label: string`, `checked?: boolean`, `disabled?: boolean`, `onToggle?: (checked: boolean) => void`

## Toolbar

`@basenative/components/toolbar` · `toolbar.create(props)` · [Factory](../../packages/components/src/toolbar/index.js) · [Declaration](../../packages/components/types/toolbar.d.ts)

Registered variants include `toolbar`.

`label: string`, `actionsHtml: string`, `overflowHtml?: string`, `overflowLabel?: string`, `overflowOpen?: boolean`, `onOverflow?: (event: { open: boolean }) => void`, `variant?: string`

## Tooltip

`@basenative/components/tooltip` · `tooltip.create(props)` · [Factory](../../packages/components/src/tooltip/index.js) · [Declaration](../../packages/components/types/tooltip.d.ts)

Registered variants include `tooltip`.

`text: string`, `invokerHtml: string`, `id?: string`, `variant?: string`

## Tree

`@basenative/components/tree` · `tree.create(props)` · [Factory](../../packages/components/src/tree/index.js) · [Declaration](../../packages/components/types/tree.d.ts)

Registered variants include `tree`, `treegrid`.

`items: TreeItem[]`, `selectedId?: string`, `onToggle?: (id: string, expanded: boolean) => void`, `onSelect?: (id: string) => void`, `variant?: string`, `nested?: boolean`

## Virtualizer

`@basenative/components/virtualizer` · `virtualizer.create(props)` · [Factory](../../packages/components/src/virtualizer/index.js) · [Declaration](../../packages/components/types/virtualizer.d.ts)

Registered variants include `virtualizer`.

`id: string`, `total: number`, `scrollTop?: number`, `rowHeight?: number`, `viewportRows?: number`, `overscan?: number`, `itemHtmlFor?: (index: number) => string`, `labelFor?: (index: number) => string`, `variant?: string`
