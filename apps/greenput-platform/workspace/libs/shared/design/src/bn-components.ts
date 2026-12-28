/**
 * BaseNative 3.x component rendering helpers for GreenPut.
 *
 * `@basenative/components` 3.x replaced legacy string renderers with Holy
 * Trinity component definitions (`{ name, root, create, template, styles }`).
 * This module keeps GreenPut's existing `[data-bn="..."]` SSR markup hooks,
 * ARIA contracts, and `initTabs()` behavior intact while sharing `@basenative/components/ids`
 * and delegating defaults/roles to the 3.3.1 `create()` view models where safe.
 */
import { create as rawCreateAlert } from '@basenative/components/alert';
import { create as rawCreateBadge } from '@basenative/components/badge';
import { create as rawCreateButton } from '@basenative/components/button';
import { nextId, resetIds } from '@basenative/components/ids';
import { escapeAttr, escapeText } from '@basenative/runtime/shared/escape';
import {
  dismissButton,
  iconReference,
} from '../../../../../../../libs/basenative/src/icon-reference.js';

export { nextId, resetIds };

// @basenative/components 3.3.x publishes stub `(props: never) => unknown` declarations for subpath create().
const createButton = rawCreateButton as unknown as (props: {
  label: string;
  variant?: string;
  size?: string;
  type?: string;
  disabled?: boolean;
}) => { variant(): string; type(): string; isDisabled(): boolean };

const createBadge = rawCreateBadge as unknown as (props: {
  label: string;
  variant?: string;
}) => { variant(): string };

const createAlert = rawCreateAlert as unknown as (props: {
  title: string;
  body: string;
  variant?: string;
}) => { role(): string };

/**
 * Append caller-supplied raw attribute markup to a tag.
 */
export function attrsSuffix(attrs?: string): string {
  return attrs ? ' ' + attrs : '';
}

function normalizeItem(
  item: string | { value?: string; label?: string; disabled?: boolean },
): { value: string; label: string; disabled: boolean } {
  if (typeof item === 'string') {
    return { value: item, label: item, disabled: false };
  }
  return {
    value: item.value ?? '',
    label: item.label ?? '',
    disabled: Boolean(item.disabled),
  };
}

function describedBy(id: string, helpText: string, error: string): string {
  const ids: string[] = [];
  if (helpText) ids.push(`${id}-help`);
  if (error) ids.push(`${id}-error`);
  return ids.length ? ` aria-describedby="${escapeAttr(ids.join(' '))}"` : '';
}

function renderField(field: {
  id: string;
  label?: string;
  control: string;
  helpText?: string;
  error?: string;
}): string {
  const safeId = escapeAttr(field.id);
  let html = `<div data-bn="field">`;
  if (field.label) {
    html += `<label for="${safeId}">${escapeText(field.label)}</label>`;
  }
  html += field.control;
  if (field.helpText) {
    html += `<span data-bn="field-help" id="${safeId}-help">${escapeText(field.helpText)}</span>`;
  }
  if (field.error) {
    html += `<span data-bn="field-error" id="${safeId}-error" role="alert">${escapeText(field.error)}</span>`;
  }
  html += `</div>`;
  return html;
}

export interface AccordionItem {
  title: string;
  content?: string;
  open?: boolean;
}

export interface RenderAccordionOptions {
  items?: AccordionItem[];
  multiple?: boolean;
  id?: string;
  attrs?: string;
}

export function renderAccordion(options: RenderAccordionOptions = {}): string {
  const {
    items = [],
    multiple = false,
    id = nextId('accordion'),
    attrs = '',
  } = options;

  const exclusiveName = multiple ? '' : ` name="${escapeAttr(id)}"`;
  const sectionsHtml = items
    .map((item) => {
      const open = item.open ? ' open' : '';
      return `<details data-bn="accordion-item"${exclusiveName}${open}>
  <summary data-bn="accordion-header">${escapeText(item.title ?? '')}${iconReference('down')}</summary>
  <div data-bn="accordion-content">${item.content ?? ''}</div>
</details>`;
    })
    .join('');

  return `<div data-bn="accordion" id="${escapeAttr(id)}"${attrsSuffix(attrs)}>${sectionsHtml}</div>`;
}

export interface RenderAlertOptions {
  variant?: 'info' | 'success' | 'warning' | 'error' | string;
  dismissible?: boolean;
  text?: string;
  attrs?: string;
}

export function renderAlert(
  content = '',
  options: RenderAlertOptions = {},
): string {
  const variant = options.variant || 'info';
  const dismissible = options.dismissible || false;
  const attrs = options.attrs || '';
  const vm = createAlert({
    title: options.text ?? (content || ' '),
    body: '',
    variant: variant === 'error' ? 'danger' : variant,
  });
  const role =
    variant === 'error' || variant === 'warning' ? 'alert' : vm.role();
  const slot = options.text != null ? escapeText(options.text) : content;

  let html = `<div data-bn="alert" data-variant="${escapeAttr(variant)}" role="${role}"${attrsSuffix(attrs)}>`;
  html += `<span data-bn="alert-content">${slot}</span>`;
  if (dismissible) {
    html += dismissButton('alert');
  }
  html += `</div>`;
  return html;
}

export interface RenderBadgeOptions {
  variant?: 'default' | 'primary' | 'success' | 'warning' | 'error' | string;
  text?: string;
  attrs?: string;
}

export function renderBadge(
  content = '',
  options: RenderBadgeOptions = {},
): string {
  const variant = options.variant || 'default';
  const attrs = options.attrs || '';
  const vm = createBadge({ label: options.text ?? (content || ' '), variant });
  const slot = options.text != null ? escapeText(options.text) : content;
  return `<span data-bn="badge" data-variant="${escapeAttr(vm.variant())}"${attrsSuffix(attrs)}>${slot}</span>`;
}

export interface RenderButtonOptions {
  text?: string;
  variant?: string;
  size?: string;
  disabled?: boolean;
  type?: string;
  attrs?: string;
}

export function renderButton(
  content = '',
  options: RenderButtonOptions = {},
): string {
  const variant = options.variant || 'primary';
  const size = options.size || 'default';
  const type = options.type || 'button';
  const attrs = options.attrs || '';
  const vm = createButton({
    label: options.text ?? (content || ' '),
    variant,
    size,
    type,
    disabled: Boolean(options.disabled),
  });
  const disabled = vm.isDisabled() ? ' disabled' : '';
  const slot = options.text != null ? escapeText(options.text) : content;

  return `<button data-bn="button" data-variant="${escapeAttr(vm.variant())}" data-size="${escapeAttr(size)}" type="${escapeAttr(vm.type())}"${disabled}${attrsSuffix(attrs)}>${slot}</button>`;
}

export interface RenderCheckboxOptions {
  name: string;
  label?: string;
  checked?: boolean;
  disabled?: boolean;
  value?: string;
  id?: string;
  attrs?: string;
}

export function renderCheckbox(options: RenderCheckboxOptions): string {
  const {
    name,
    label,
    checked = false,
    disabled = false,
    value = '',
    attrs = '',
  } = options;
  const id = options.id || name;
  const checkedAttr = checked ? ' checked' : '';
  const disabledAttr = disabled ? ' disabled' : '';
  const valueAttr = value ? ` value="${escapeAttr(value)}"` : '';

  return `<label data-bn="checkbox-label"${attrsSuffix(attrs)}><input data-bn="checkbox" type="checkbox" id="${escapeAttr(id)}" name="${escapeAttr(name)}"${valueAttr}${checkedAttr}${disabledAttr} /><span>${escapeText(label || '')}</span></label>`;
}

export interface RenderDialogOptions {
  title?: string;
  description?: string;
  content?: string;
  open?: boolean;
  modal?: boolean;
  closable?: boolean;
  size?: string;
  footer?: string;
  id?: string;
  attrs?: string;
}

export function renderDialog(options: RenderDialogOptions = {}): string {
  const {
    title,
    description,
    content = '',
    open = false,
    modal = true,
    closable = true,
    size = 'default',
    footer = '',
    id = nextId('dialog'),
    attrs = '',
  } = options;

  const openAttr = open ? ' open' : '';
  const modalAttrs = modal
    ? ' aria-modal="true" data-modal="true"'
    : ' data-modal="false"';
  const titleId = escapeAttr(`${id}-title`);
  const descriptionId = escapeAttr(`${id}-description`);
  const labelAttrs =
    (title ? ` aria-labelledby="${titleId}"` : '') +
    (description ? ` aria-describedby="${descriptionId}"` : '');
  const closeBtn = closable ? dismissButton('dialog') : '';

  return `<dialog data-bn="dialog" data-size="${escapeAttr(size)}" id="${escapeAttr(id)}"${openAttr}${modalAttrs}${labelAttrs}${attrsSuffix(attrs)}>
  <div data-bn="dialog-header">
    ${title ? `<h2 data-bn="dialog-title" id="${titleId}">${escapeText(title)}</h2>` : ''}
    ${closeBtn}
  </div>
  <div data-bn="dialog-body">${description ? `<p data-bn="dialog-description" id="${descriptionId}">${escapeText(description)}</p>` : ''}${content}</div>
  ${footer ? `<div data-bn="dialog-footer">${footer}</div>` : ''}
</dialog>`;
}

export interface RenderInputOptions {
  name: string;
  type?: string;
  label?: string;
  placeholder?: string;
  value?: string;
  required?: boolean;
  disabled?: boolean;
  helpText?: string;
  error?: string;
  id?: string;
  attrs?: string;
}

export function renderInput(options: RenderInputOptions): string {
  const {
    name,
    type = 'text',
    label,
    placeholder = '',
    value = '',
    required = false,
    disabled = false,
    helpText = '',
    error = '',
    attrs = '',
  } = options;

  const id = options.id || name;
  const requiredAttr = required ? ' required' : '';
  const disabledAttr = disabled ? ' disabled' : '';
  const ariaInvalid = error ? ' aria-invalid="true"' : '';

  const control = `<input data-bn="input" type="${escapeAttr(type)}" id="${escapeAttr(id)}" name="${escapeAttr(name)}" value="${escapeAttr(value)}" placeholder="${escapeAttr(placeholder)}"${requiredAttr}${disabledAttr}${describedBy(id, helpText, error)}${ariaInvalid}${attrsSuffix(attrs)} />`;

  return renderField({ id, label, control, helpText, error });
}

export interface RenderProgressOptions {
  value?: number;
  max?: number;
  label?: string;
  attrs?: string;
}

export function renderProgress(options: RenderProgressOptions = {}): string {
  const { value = 0, max = 100, label = '', attrs = '' } = options;
  const ariaLabel = label ? ` aria-label="${escapeAttr(label)}"` : '';
  const percent = max > 0 ? Math.round((value / max) * 100) : 0;
  return `<progress data-bn="progress" value="${escapeAttr(String(value))}" max="${escapeAttr(String(max))}"${ariaLabel}${attrsSuffix(attrs)}>${percent}%</progress>`;
}

export interface RenderRadioGroupOptions {
  name: string;
  label?: string;
  items?: Array<
    string | { value?: string; label?: string; disabled?: boolean }
  >;
  selected?: string;
  disabled?: boolean;
  attrs?: string;
}

export function renderRadioGroup(options: RenderRadioGroupOptions): string {
  const {
    name,
    label,
    items = [],
    selected = '',
    disabled = false,
    attrs = '',
  } = options;

  let html = `<fieldset data-bn="radio-group"${attrsSuffix(attrs)}>`;
  if (label) {
    html += `<legend>${escapeText(label)}</legend>`;
  }
  for (const raw of items) {
    const item = normalizeItem(raw);
    const checkedAttr = item.value === selected ? ' checked' : '';
    const disabledAttr = disabled || item.disabled ? ' disabled' : '';
    const id = `${name}-${item.value}`;
    html += `<label data-bn="radio-label"><input data-bn="radio" type="radio" id="${escapeAttr(id)}" name="${escapeAttr(name)}" value="${escapeAttr(item.value)}"${checkedAttr}${disabledAttr} /><span>${escapeText(item.label)}</span></label>`;
  }
  html += `</fieldset>`;
  return html;
}

export interface TableColumn {
  key: string;
  label: string;
  srLabel?: string;
  sortable?: boolean;
  align?: 'start' | 'center' | 'end';
  numeric?: boolean;
  render?: (value: unknown, row: Record<string, unknown>) => string;
  cellAttrs?:
    string | ((value: unknown, row: Record<string, unknown>) => string);
}

export interface RenderTableOptions {
  columns: TableColumn[];
  rows: Array<Record<string, unknown>>;
  footer?: Array<Record<string, unknown>>;
  emptyMessage?: string;
  emptyContent?: string;
  caption?: string;
  labelCells?: boolean;
  attrs?: string;
}

const ALIGNMENTS = new Set(['start', 'center', 'end']);

function alignOf(col: TableColumn): string {
  if (col.align && ALIGNMENTS.has(col.align)) {
    return col.align === 'start' ? '' : col.align;
  }
  return col.numeric ? 'end' : '';
}

function columnAttrs(col: TableColumn): string {
  let out = '';
  const align = alignOf(col);
  if (align) out += ` data-align="${escapeAttr(align)}"`;
  if (col.numeric) out += ' data-numeric';
  return out;
}

function renderCell(
  tag: 'th' | 'td',
  col: TableColumn,
  row: Record<string, unknown>,
  opts: { labelCells?: boolean; scope?: string } = {},
): string {
  const { labelCells = false, scope = '' } = opts;
  const value = row[col.key];
  const cell =
    typeof col.render === 'function'
      ? col.render(value, row)
      : value != null
        ? escapeText(String(value))
        : '';
  const labelText = col.label || col.srLabel;
  const label =
    labelCells && labelText ? ` data-label="${escapeAttr(labelText)}"` : '';
  const extra =
    typeof col.cellAttrs === 'function'
      ? col.cellAttrs(value, row)
      : col.cellAttrs;
  return `<${tag}${scope}${label}${columnAttrs(col)}${attrsSuffix(extra)}>${cell ?? ''}</${tag}>`;
}

export function renderTable(options: RenderTableOptions): string {
  const {
    columns = [],
    rows = [],
    footer = [],
    emptyMessage = 'No data',
    emptyContent = '',
    caption = '',
    labelCells = true,
    attrs = '',
  } = options;

  let html = `<div data-bn="table-container"${attrsSuffix(attrs)}>`;
  html += `<table data-bn="table">`;
  if (caption) {
    html += `<caption>${escapeText(caption)}</caption>`;
  }
  html += `<thead><tr>`;
  for (const col of columns) {
    const sortAttr = col.sortable ? ' data-sortable' : '';
    const heading = col.label
      ? escapeText(col.label)
      : col.srLabel
        ? `<span data-bn="sr-only">${escapeText(col.srLabel)}</span>`
        : '';
    html += `<th scope="col"${sortAttr}${columnAttrs(col)}>${heading}</th>`;
  }
  html += `</tr></thead>`;
  html += `<tbody>`;

  if (rows.length === 0) {
    const body = emptyContent || escapeText(emptyMessage);
    html += `<tr><td colspan="${escapeAttr(String(columns.length))}" data-bn="table-empty">${body}</td></tr>`;
  } else {
    for (const row of rows) {
      html += `<tr>`;
      for (const col of columns) {
        html += renderCell('td', col, row, { labelCells });
      }
      html += `</tr>`;
    }
  }

  html += `</tbody>`;

  if (footer.length > 0 && columns.length > 0) {
    html += `<tfoot>`;
    for (const row of footer) {
      html += `<tr>`;
      columns.forEach((col, i) => {
        html +=
          i === 0
            ? renderCell('th', col, row, { labelCells, scope: ' scope="row"' })
            : renderCell('td', col, row, { labelCells });
      });
      html += `</tr>`;
    }
    html += `</tfoot>`;
  }

  html += `</table></div>`;
  return html;
}

export interface TabItem {
  id: string;
  label: string;
  content?: string;
  disabled?: boolean;
}

export interface RenderTabsOptions {
  tabs?: TabItem[];
  activeTab?: string;
  variant?: string;
  id?: string;
  attrs?: string;
}

export function renderTabs(options: RenderTabsOptions = {}): string {
  const {
    tabs = [],
    activeTab,
    variant = 'default',
    id = nextId('tabs'),
    attrs = '',
  } = options;

  const active = activeTab ?? tabs[0]?.id;
  const focusable =
    tabs.find((tab) => tab.id === active && !tab.disabled) ??
    tabs.find((tab) => !tab.disabled);

  const tabList = tabs
    .map((tab) => {
      const isActive = tab.id === active;
      return `<button data-bn="tab" role="tab" type="button" tabindex="${tab === focusable ? 0 : -1}" id="${escapeAttr(`${id}-tab-${tab.id}`)}" aria-selected="${isActive}" aria-controls="${escapeAttr(`${id}-panel-${tab.id}`)}" data-tab="${escapeAttr(tab.id)}"${tab.disabled ? ' disabled' : ''}>${escapeText(tab.label ?? '')}</button>`;
    })
    .join('');

  const panels = tabs
    .map((tab) => {
      const isActive = tab.id === active;
      return `<div data-bn="tab-panel" role="tabpanel" id="${escapeAttr(`${id}-panel-${tab.id}`)}" aria-labelledby="${escapeAttr(`${id}-tab-${tab.id}`)}"${isActive ? '' : ' hidden'}>${tab.content ?? ''}</div>`;
    })
    .join('');

  return `<div data-bn="tabs" data-variant="${escapeAttr(variant)}" id="${escapeAttr(id)}"${attrsSuffix(attrs)}>
  <div data-bn="tab-list" role="tablist">${tabList}</div>
  ${panels}
</div>`;
}

function closestTab(target: EventTarget | null): HTMLElement | null {
  if (!target || typeof (target as HTMLElement).closest !== 'function') {
    return null;
  }
  return (target as HTMLElement).closest('[data-bn="tab"]');
}

export interface InitTabsOptions {
  onChange?: (id: string, tab: HTMLElement) => void;
  activation?: 'automatic' | 'manual';
}

export interface TabsHandle {
  select: (id: string) => boolean;
  active: () => string | null;
  destroy: () => void;
}

export function initTabs(
  root: HTMLElement,
  options: InitTabsOptions = {},
): TabsHandle {
  const { onChange, activation = 'automatic' } = options;

  const own = (selector: string): HTMLElement[] =>
    Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(
      (el) =>
        typeof el.closest !== 'function' ||
        el.closest('[data-bn="tabs"]') === root,
    );
  const tabs = () => own('[data-bn="tab"]');
  const panels = () => own('[data-bn="tab-panel"]');
  const enabled = () => tabs().filter((tab) => !tab.hasAttribute('disabled'));
  const idOf = (tab: HTMLElement) => tab.getAttribute('data-tab') ?? '';

  function roving(target: HTMLElement) {
    for (const tab of tabs()) {
      tab.setAttribute('tabindex', tab === target ? '0' : '-1');
    }
  }

  function apply(target: HTMLElement) {
    for (const tab of tabs()) {
      tab.setAttribute('aria-selected', tab === target ? 'true' : 'false');
    }
    roving(target);
    const controls = target.getAttribute('aria-controls');
    for (const panel of panels()) {
      if (panel.getAttribute('id') === controls) {
        panel.removeAttribute('hidden');
      } else {
        panel.setAttribute('hidden', '');
      }
    }
  }

  let current: HTMLElement | null =
    tabs().find((tab) => tab.getAttribute('aria-selected') === 'true') ??
    enabled()[0] ??
    null;
  if (current) apply(current);

  function change(tab: HTMLElement, focus = false) {
    const changed = tab !== current;
    if (changed) {
      current = tab;
      apply(tab);
    }
    if (focus && typeof tab.focus === 'function') tab.focus();
    if (changed && onChange) onChange(idOf(tab), tab);
  }

  function onClick(e: Event) {
    const tab = closestTab(e.target);
    if (!tab || tab.hasAttribute('disabled') || !tabs().includes(tab)) return;
    change(tab);
  }

  function onKeydown(e: KeyboardEvent) {
    const tab = closestTab(e.target);
    if (!tab) return;
    const list = enabled();
    const index = list.indexOf(tab);
    if (index < 0) return;

    let next: HTMLElement | undefined;
    switch (e.key) {
      case 'ArrowRight':
        next = list[(index + 1) % list.length];
        break;
      case 'ArrowLeft':
        next = list[(index - 1 + list.length) % list.length];
        break;
      case 'Home':
        next = list[0];
        break;
      case 'End':
        next = list[list.length - 1];
        break;
      default:
        return;
    }
    if (!next) return;
    e.preventDefault();
    if (activation === 'manual') {
      roving(next);
      if (typeof next.focus === 'function') next.focus();
    } else {
      change(next, true);
    }
  }

  root.addEventListener('click', onClick);
  root.addEventListener('keydown', onKeydown);

  return {
    select(id: string) {
      const tab = tabs().find((t) => idOf(t) === id);
      if (!tab) return false;
      if (tab !== current) {
        current = tab;
        apply(tab);
      }
      return true;
    },
    active: () => (current ? idOf(current) : null),
    destroy() {
      root.removeEventListener('click', onClick);
      root.removeEventListener('keydown', onKeydown);
    },
  };
}
