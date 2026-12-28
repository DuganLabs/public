/**
 * BaseNative 3.x component rendering helpers for PendingBusiness.
 *
 * @basenative/components 3.x replaced legacy string renderers with Holy
 * Trinity component definitions ({ name, root, create, template, styles }).
 * This module delegates defaults, state, and ARIA roles to the 3.x component
 * create() view models while emitting the [data-bn='...'] markup hooks styled
 * by @basenative/components/css and src/styles.css.
 */
import { create as rawCreateButton } from '@basenative/components/button';
import { create as rawCreateBadge } from '@basenative/components/badge';
import { create as rawCreateAlert } from '@basenative/components/alert';
import { create as rawCreateDialog } from '@basenative/components/dialog';
import { create as rawCreateTable } from '@basenative/components/table';

// @basenative/components 3.3.0 publishes stub (props: never) => unknown declarations for subpath create().
const createButton = rawCreateButton as unknown as (props: {
  label: string;
  variant?: string;
  type?: string;
  disabled?: boolean;
}) => { variant(): string; type(): string; isDisabled(): boolean };
const createBadge = rawCreateBadge as unknown as (props: { label: string; variant?: string }) => {
  variant(): string;
};
const createAlert = rawCreateAlert as unknown as (props: {
  title: string;
  body: string;
  variant?: string;
}) => { role(): string };
const createDialog = rawCreateDialog as unknown as (props: {
  id?: string;
  title: string;
  body: string;
}) => { titleId: string | (() => string) };
const createTable = rawCreateTable as unknown as (props: {
  columns: string[];
  rows: unknown[];
  caption?: string | undefined;
}) => { hasCaption(): boolean; caption(): string };
import { nextId } from '@basenative/components/ids';
import { escapeAttr, escapeText } from '@basenative/runtime/shared/escape';

export { nextId };

const extra = (attrs?: string): string => (attrs ? ' ' + String(attrs).trim() : '');

export interface RenderButtonOptions {
  variant?: string;
  size?: string;
  type?: 'button' | 'submit' | 'reset';
  disabled?: boolean;
  attrs?: string;
}

export function renderButton(label: string, opts: RenderButtonOptions = {}): string {
  const vm = createButton({
    label: label || ' ',
    variant: opts.variant ?? 'primary',
    type: opts.type ?? 'button',
    disabled: Boolean(opts.disabled),
  });
  const size = opts.size ?? 'default';
  const dis = vm.isDisabled() ? ' disabled' : '';
  return `<button data-bn="button" data-variant="${escapeAttr(vm.variant())}" data-size="${escapeAttr(size)}" type="${escapeAttr(vm.type())}"${dis}${extra(opts.attrs)}>${label}</button>`;
}

export interface RenderBadgeOptions {
  variant?: string;
  attrs?: string;
}

export function renderBadge(label: string, opts: RenderBadgeOptions = {}): string {
  const vm = createBadge({
    label: label || ' ',
    variant: opts.variant ?? 'default',
  });
  return `<span data-bn="badge" data-variant="${escapeAttr(vm.variant())}"${extra(opts.attrs)}>${label}</span>`;
}

export interface RenderAlertOptions {
  variant?: string;
  title?: string;
  attrs?: string;
}

export function renderAlert(content: string, opts: RenderAlertOptions = {}): string {
  const variant = opts.variant ?? 'info';
  const vm = createAlert({
    title: opts.title || ' ',
    body: ' ',
    variant: variant === 'error' ? 'danger' : variant,
  });
  const titleHtml = opts.title
    ? `<strong data-bn="alert-title">${escapeText(opts.title)}</strong>`
    : '';
  return `<div data-bn="alert" data-variant="${escapeAttr(variant)}" role="${escapeAttr(variant === 'error' || variant === 'danger' || variant === 'warning' ? 'alert' : vm.role())}"${extra(opts.attrs)}>${titleHtml}<span data-bn="alert-content">${content}</span></div>`;
}

export interface RenderDialogOptions {
  id?: string;
  title?: string;
  description?: string;
  content?: string;
  footer?: string;
  open?: boolean;
  modal?: boolean;
  closable?: boolean;
  size?: string;
  attrs?: string;
}

export function renderDialog(opts: RenderDialogOptions = {}): string {
  const id = opts.id || nextId('dialog');
  const vm = createDialog({
    id,
    title: opts.title || ' ',
    body: opts.description || ' ',
  });
  const closable = opts.closable !== false;
  const modal = opts.modal !== false;
  const size = opts.size ?? 'default';
  const openAttr = opts.open ? ' open' : '';
  const modalAttrs = modal ? ' aria-modal="true" data-modal="true"' : ' data-modal="false"';
  const rawTitleId = typeof vm.titleId === 'function' ? vm.titleId() : vm.titleId;
  const titleId = escapeAttr(rawTitleId || `${id}-title`);
  const descId = escapeAttr(`${id}-description`);
  const labelledBy = opts.title ? ` aria-labelledby="${titleId}"` : '';
  const describedBy = opts.description ? ` aria-describedby="${descId}"` : '';
  const closeBtn = closable
    ? '<button data-bn="dialog-close" aria-label="Close" type="button">&times;</button>'
    : '';
  const headerHtml = `<header data-bn="dialog-header">${opts.title ? `<h2 data-bn="dialog-title" id="${titleId}">${escapeText(opts.title)}</h2>` : ''}${closeBtn}</header>`;
  const descHtml = opts.description
    ? `<p data-bn="dialog-description" id="${descId}">${escapeText(opts.description)}</p>`
    : '';
  const bodyHtml = `<div data-bn="dialog-body">${descHtml}${opts.content ?? ''}</div>`;
  const footerHtml = opts.footer ? `<footer data-bn="dialog-footer">${opts.footer}</footer>` : '';
  return `<dialog data-bn="dialog" data-size="${escapeAttr(size)}" id="${escapeAttr(id)}"${openAttr}${modalAttrs}${labelledBy}${describedBy}${extra(opts.attrs)}>${headerHtml}${bodyHtml}${footerHtml}</dialog>`;
}

export interface TableColumn<Row = Record<string, unknown>> {
  key: string;
  label: string;
  srLabel?: string;
  align?: 'start' | 'center' | 'end' | 'left' | 'right';
  numeric?: boolean;
  render?: (value: unknown, row: Row) => string;
  cellAttrs?: string | ((value: unknown, row: Row) => string | undefined);
}

export interface RenderTableOptions<Row = Record<string, unknown>> {
  columns?: Array<TableColumn<Row>>;
  rows?: Row[];
  footer?: Row[];
  caption?: string;
  emptyMessage?: string;
  emptyContent?: string;
  striped?: boolean;
  hoverable?: boolean;
  labelCells?: boolean;
  attrs?: string;
}

function cellAlignAttrs(col: { align?: string; numeric?: boolean }): string {
  const align = col.align ?? (col.numeric ? 'end' : '');
  let out = align ? ` data-align="${escapeAttr(align)}"` : '';
  if (col.numeric) out += ' data-numeric';
  return out;
}

function renderTableCell<Row extends object>(
  tag: 'td' | 'th',
  col: TableColumn<Row>,
  row: Row,
  opts: { labelCells?: boolean; scope?: string } = {},
): string {
  const val = (row as Record<string, unknown>)[col.key];
  const content = col.render ? col.render(val, row) : escapeText(val == null ? '' : String(val));
  const labelAttr = opts.labelCells && col.label ? ` data-label="${escapeAttr(col.label)}"` : '';
  const rawExtra = typeof col.cellAttrs === 'function' ? col.cellAttrs(val, row) : col.cellAttrs;
  return `<${tag}${opts.scope ?? ''}${cellAlignAttrs(col)}${labelAttr}${extra(rawExtra)}>${content}</${tag}>`;
}

export function renderTable<Row extends object = Record<string, unknown>>(
  opts: RenderTableOptions<Row> = {},
): string {
  const columns = opts.columns ?? [];
  const rows = opts.rows ?? [];
  const footer = opts.footer ?? [];
  const labelCells = Boolean(opts.labelCells);
  const vm = createTable({
    columns: columns.map(c => c.label),
    rows: [],
    caption: opts.caption,
  });
  const captionHtml = vm.hasCaption() ? `<caption>${escapeText(vm.caption())}</caption>` : '';
  const tableAttrs =
    (opts.striped ? ' data-striped="true"' : '') + (opts.hoverable ? ' data-hoverable="true"' : '');
  const theadHtml = `<thead><tr>${columns
    .map(c => {
      const heading = c.label
        ? escapeText(c.label)
        : c.srLabel
          ? `<span data-bn="sr-only">${escapeText(c.srLabel)}</span>`
          : '';
      return `<th scope="col"${cellAlignAttrs(c)}>${heading}</th>`;
    })
    .join('')}</tr></thead>`;
  let tbodyHtml: string;
  if (!rows.length) {
    const emptyBody = opts.emptyContent || escapeText(opts.emptyMessage ?? 'No data.');
    tbodyHtml = `<tbody><tr><td colspan="${Math.max(1, columns.length)}" data-bn="table-empty">${emptyBody}</td></tr></tbody>`;
  } else {
    tbodyHtml = `<tbody>${rows
      .map(
        row =>
          `<tr>${columns.map(c => renderTableCell('td', c, row, { labelCells })).join('')}</tr>`,
      )
      .join('')}</tbody>`;
  }
  const tfootHtml = footer.length
    ? `<tfoot>${footer
        .map(
          row =>
            `<tr>${columns
              .map((c, i) =>
                i === 0
                  ? renderTableCell('th', c, row, { labelCells, scope: ' scope="row"' })
                  : renderTableCell('td', c, row, { labelCells }),
              )
              .join('')}</tr>`,
        )
        .join('')}</tfoot>`
    : '';
  return `<div data-bn="table-container"${extra(opts.attrs)}><table data-bn="table"${tableAttrs}>${captionHtml}${theadHtml}${tbodyHtml}${tfootHtml}</table></div>`;
}
