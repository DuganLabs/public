// @ts-check
import { signal, computed, batch } from '@basenative/runtime';
import { raw } from '@basenative/runtime/shared/escape';
import { eventElement } from '../internal/event.js';
import { tableOrientation } from '../internal/table-orientation.js';

export const name = 'datagrid';
export const root = 'table';

/**
 * A table whose cells and controls are components: header sort is a
 * caller-rendered button nested in the <th> (the th carries
 * aria-sort), selection is a caller-rendered checkbox in the first
 * cell, and a cell's content is rendered HTML — an editor control
 * where the grid is editable, plain formatted text elsewhere. The
 * grid owns the table semantics; the controls keep their own
 * directories.
 *
 * Behavior ported from the legacy initDataGrid:
 * - Sort: `sortBy(column)` flips ascending / descending on the sorted
 *   column and moves aria-sort; with `onSort` the caller re-renders
 *   rows, without it the model re-sorts its own rows by the cell
 *   text of that column (numeric-aware, stable).
 * - Selection: `selectedIds` is the model's set; `toggleRow` /
 *   `toggleAll` move it and report through `onSelectionChange`;
 *   `selectAllState` ('all' | 'some' | 'none') drives the header
 *   checkbox's checked / indeterminate rendering, and rows carry
 *   aria-selected from the set.
 * - Navigation: the APG grid pattern — a roving tabindex over every
 *   cell (header row included, present in the server HTML), arrows
 *   move along rows and columns, Home / End go to the row's ends and
 *   Ctrl+Home / Ctrl+End to the grid's. Arrow keys stay with the
 *   caret inside a contenteditable cell.
 *
 * @typedef {object} DatagridColumn
 * @property {string} key
 * @property {string} label
 * @property {string} [sort] ascending | descending — sets aria-sort.
 * @property {string} [sortHtml] The rendered sort button (defaults to the label).
 * @property {'status' | 'summary'} [card] In an item card, pair a status with the title or group short values.
 *
 * @typedef {object} DatagridRow
 * @property {string[]} cells Rendered cell HTML, one per column.
 * @property {string} [id] Selection identity (defaults to the row index).
 * @property {string} [selectHtml] The rendered selection checkbox.
 * @property {string} [label] Record name in metric view (defaults to the first cell text).
 *
 * @typedef {object} DatagridProps
 * @property {DatagridColumn[]} columns
 * @property {DatagridRow[]} rows
 * @property {string} [caption]
 * @property {'item' | 'metric'} [orientation] Which axis becomes the stacked rows.
 * @property {boolean} [selectable] Renders the selection column.
 * @property {string[]} [selectedIds] The initially selected row ids.
 * @property {string} [selectAllHtml] The rendered header selection checkbox.
 * @property {(sort: { key: string, dir: 'asc' | 'desc' }) => void} [onSort]
 * @property {(ids: string[]) => void} [onSelectionChange]
 * @property {string} [variant] A registered variant name.
 */

/** @param {string} html */
function cellText(html) {
  return String(html ?? '').replace(/<[^>]*>/g, '').trim();
}

/** @param {DatagridProps} props */
export function create(props) {
  if (!Array.isArray(props.columns)) throw new TypeError('datagrid: columns is required');
  if (!Array.isArray(props.rows)) throw new TypeError('datagrid: rows is required');

  const columns = signal(props.columns);
  const rows = signal(props.rows);
  const caption = signal(props.caption ?? '');
  const selectable = signal(props.selectable ?? false);
  const selectAllHtml = signal(props.selectAllHtml ?? '');
  const selectedIds = signal(props.selectedIds ?? []);
  const variant = signal(props.variant ?? 'datagrid');
  const hasCaption = computed(() => caption() !== '');
  /* Roving focus over the grid's cells: row 0 is the header row. */
  const focusPos = signal({ r: 0, c: 0 });
  const layout = tableOrientation(props.orientation, (cell) => {
    const row = cell?.parentElement;
    const r = row?.tagName === 'TR' ? /** @type {HTMLTableRowElement} */ (row).rowIndex : 0;
    focusPos.set({ r, c: cell?.cellIndex ?? 0 });
  });
  const isMetric = computed(() => layout.orientation() === 'metric' && rows().length > 0);
  const fallbackIds = new WeakMap(props.rows.map((row, index) => [row, String(index)]));

  const colOffset = computed(() => (selectable() ? 1 : 0));
  const viewColumns = computed(() => columns().map((column, i) => ({ ...column, c: i + colOffset() })));
  const viewRows = computed(() => rows().map((row, r) => ({
    ...row,
    id: row.id ?? fallbackIds.get(row) ?? String(r),
    r: r + 1,
    cells: row.cells.map((html, i) => ({ html, r: r + 1, c: i + colOffset() })),
  })));

  const selectAllState = computed(() => {
    const total = rows().length;
    const selected = new Set(selectedIds());
    const count = viewRows().filter((row) => selected.has(row.id)).length;
    if (total > 0 && count === total) return 'all';
    if (count > 0) return 'some';
    return 'none';
  });

  const head = computed(() => {
    const selector = { key: 'select-all', html: selectable() ? selectAllHtml() : '', label: isMetric() ? 'Metric' : 'Select records' };
    const headings = isMetric()
      ? [selector, ...viewRows().map((row, index) => ({ key: 'record:' + row.id, label: row.label || cellText(row.cells[0]?.html) || 'Item ' + (index + 1) }))]
      : [...(selectable() ? [selector] : []), ...viewColumns().map((column) => ({
        key: 'metric:' + column.key, label: column.label, html: column.sortHtml, sort: column.sort, column, card: column.card,
      }))];
    return headings.map((cell, c) => ({ ...cell, r: 0, c }));
  });

  const body = computed(() => {
    const records = viewRows();
    const metrics = viewColumns();
    if (!isMetric()) return records.map((row) => ({
      key: 'record:' + row.id, selected: isRowSelected(row),
      cells: [
        ...(selectable() ? [{ key: row.id + ':select', html: row.selectHtml, label: 'Select record', r: row.r, c: 0 }] : []),
        ...row.cells.map((cell, index) => ({
          ...cell, key: row.id + ':' + index, label: metrics[index]?.label,
          card: index === 0 ? 'identity' : metrics[index]?.card,
        })),
      ],
    }));

    /** @type {{ header: {key: string, label: string, html?: string, sort?: string, column?: DatagridColumn}, read: (row: ReturnType<typeof viewRows>[number]) => {key: string, html?: string} }[]} */
    const data = metrics.map((column, index) => ({
      header: { key: 'metric:' + column.key, label: column.label, html: column.sortHtml, sort: column.sort, column },
      read: (/** @type {ReturnType<typeof viewRows>[number]} */ row) => ({
        key: row.id + ':' + index, html: row.cells[index]?.html,
      }),
    }));
    if (selectable()) data.unshift({
      header: { key: 'selection', label: 'Select records' },
      read: (row) => ({ key: row.id + ':select', html: row.selectHtml }),
    });
    return data.map(({ header, read }, index) => ({
      key: header.key, header: { ...header, r: index + 1, c: 0 },
      cells: records.map((row, c) => {
        const cell = read(row);
        const label = head()[c + 1].label;
        return { ...cell, r: index + 1, c: c + 1, label: cell.html === label ? undefined : label };
      }),
    }));
  });

  const sortIcon = raw('<svg aria-hidden="true" focusable="false" viewBox="0 0 16 16"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>');

  /** @param {FocusEvent} event */
  function onFocus(event) {
    layout.observeTable(event);
    const cell = eventElement(event.target)?.closest('th, td');
    const row = cell?.parentElement;
    if (row instanceof HTMLTableRowElement && cell instanceof HTMLTableCellElement && row.closest('table') === event.currentTarget) {
      focusPos.set({ r: row.rowIndex, c: cell.cellIndex });
    }
  }

  /** @param {{ id: string }} row */
  function isRowSelected(row) {
    return selectedIds().includes(row.id) ? 'true' : 'false';
  }

  /** @param {string} id @param {boolean} checked */
  function toggleRow(id, checked) {
    const next = checked
      ? [...new Set([...selectedIds(), id])]
      : selectedIds().filter((item) => item !== id);
    selectedIds.set(next);
    props.onSelectionChange?.(next);
  }

  /** @param {Event} event */
  function onChange(event) {
    layout.observeTable(event);
    const input = eventElement(event.target);
    if (!selectable() || input?.tagName !== 'INPUT' || input.getAttribute('type') !== 'checkbox') return;
    const key = input.closest('th, td')?.getAttribute('data-label');
    const checked = /** @type {HTMLInputElement} */ (input).checked;
    if (key === 'select-all') toggleAll(checked);
    else if (key?.endsWith(':select')) toggleRow(key.slice(0, -7), checked);
    else return;
    const table = /** @type {HTMLTableElement} */ (event.currentTarget);
    for (const box of table.querySelectorAll('input[type="checkbox"]')) {
      const cellKey = box.closest('th, td')?.getAttribute('data-label');
      const control = /** @type {HTMLInputElement} */ (box);
      if (cellKey === 'select-all') {
        control.checked = selectAllState() === 'all';
        control.indeterminate = selectAllState() === 'some';
      } else if (cellKey?.endsWith(':select')) {
        control.checked = selectedIds().includes(cellKey.slice(0, -7));
      }
    }
  }

  /** @param {boolean} checked */
  function toggleAll(checked) {
    const next = checked ? viewRows().map((row) => row.id) : [];
    selectedIds.set(next);
    props.onSelectionChange?.(next);
  }

  /** Silent reflection: move the selection without reporting. @param {string[]} ids */
  function select(ids) {
    selectedIds.set([...ids]);
  }

  /**
   * Sort by a column: ascending first, flipping on the next call.
   * @param {DatagridColumn} column
   */
  function sortBy(column) {
    const dir = column.sort === 'ascending' ? 'desc' : 'asc';
    const updateSort = () => columns.set(columns().map((item) => (item.key === column.key
      ? { ...item, sort: dir === 'asc' ? 'ascending' : 'descending' }
      : { ...item, sort: undefined })));
    if (props.onSort) {
      updateSort();
      props.onSort({ key: column.key, dir });
      return;
    }
    const index = columns().findIndex((item) => item.key === column.key);
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    const sign = dir === 'asc' ? 1 : -1;
    layout.preserveControls(() => batch(() => {
      updateSort();
      rows.set(rows()
        .map((row, i) => ({ row, i, text: cellText(row.cells[index]) }))
        .sort((a, b) => collator.compare(a.text, b.text) * sign || a.i - b.i)
        .map((entry) => entry.row));
    }));
  }

  /**
   * A click on a sortable header's sort control sorts by its column.
   * The control is caller-rendered HTML inside the header cell, so
   * the click is delegated at the cell: only a click that lands on
   * the button sorts — a click on the cell itself just focuses it.
   * @param {MouseEvent} event
   * @param {DatagridColumn} column
   */
  function sortClick(event, column) {
    if (!column || !eventElement(event.target)?.closest('button')) return;
    sortBy(column);
  }

  /** @returns {{ key: string, dir: 'asc' | 'desc' } | null} */
  function sortState() {
    const sorted = columns().find((column) => column.sort);
    return sorted ? { key: sorted.key, dir: sorted.sort === 'ascending' ? 'asc' : 'desc' } : null;
  }

  /** @param {{ r: number, c: number }} cell */
  function cellTabIndex(cell) {
    const focus = focusPos();
    return focus.r === cell.r && focus.c === cell.c ? 0 : -1;
  }

  /** @param {DatagridColumn & { c: number }} column */
  function headerTabIndex(column) {
    const focus = focusPos();
    return focus.r === 0 && focus.c === column.c ? 0 : -1;
  }

  /* The selection column's cells sit at grid column 0. */
  function selectAllTabIndex() {
    const focus = focusPos();
    return focus.r === 0 && focus.c === 0 ? 0 : -1;
  }

  /** @param {{ r: number }} row */
  function selectionTabIndex(row) {
    const focus = focusPos();
    return focus.r === row.r && focus.c === 0 ? 0 : -1;
  }

  /**
   * APG grid keys. Coordinates come from the DOM (the event's cell and
   * its position among the table's rows), so they stay correct across
   * re-sorts and re-renders.
   * @param {KeyboardEvent} event
   */
  function onKeydown(event) {
    const source = eventElement(event.target);
    const cell = source?.closest('th, td');
    if (!cell?.parentElement) return;
    const table = cell.closest('table');
    if (!table) return;
    if (table !== event.currentTarget && event.currentTarget) return;
    if (source?.closest('input:not([type="checkbox"]), select, textarea, [contenteditable="true"]')) return;
    if (source !== cell && !source?.closest('button, a')) return;
    const rowEls = [...table.rows];
    const r = rowEls.indexOf(/** @type {HTMLTableRowElement} */ (cell.parentElement));
    const cellEls = [...cell.parentElement.children].filter((el) => el.matches('th, td'));
    const c = cellEls.indexOf(cell);
    if (r < 0 || c < 0) return;
    const lastRow = rowEls.length - 1;
    const lastCol = (/** @type {number} */ row) => [...rowEls[row].children].filter((el) => el.matches('th, td')).length - 1;
    let next;
    switch (event.key) {
      case 'ArrowRight': next = { r, c: c + 1 }; break;
      case 'ArrowLeft': next = { r, c: c - 1 }; break;
      case 'ArrowDown': next = { r: r + 1, c }; break;
      case 'ArrowUp': next = { r: r - 1, c }; break;
      case 'Home': next = event.ctrlKey ? { r: 0, c: 0 } : { r, c: 0 }; break;
      case 'End': next = event.ctrlKey ? { r: lastRow, c: lastCol(lastRow) } : { r, c: lastCol(r) }; break;
      default: return;
    }
    if (next.r < 0 || next.r > lastRow || next.c < 0 || next.c > lastCol(next.r)) return;
    event.preventDefault();
    focusPos.set(next);
    const targetRow = rowEls[next.r];
    const target = [...targetRow.children].filter((el) => el.matches('th, td'))[next.c];
    /** @type {HTMLTableCellElement | undefined} */ (target)?.focus();
  }

  return {
    columns, rows, caption, selectable, selectAllHtml, selectedIds, variant, hasCaption,
    orientation: layout.orientation, setOrientation: layout.setOrientation, observeTable: layout.observeTable,
    onFocus, onChange, head, body, sortIcon, viewColumns, viewRows, selectAllState, isRowSelected, toggleRow, toggleAll, select,
    sortBy, sortClick, sortState, focusPos, cellTabIndex, headerTabIndex, selectAllTabIndex, selectionTabIndex, onKeydown, raw,
  };
}

/** @param {import('../registry.js').Registry} registry */
export function registerVariants(registry) {
  registry.registerVariant('datagrid', 'datagrid');
}

export const template = import.meta.url ? new URL('./index.html', import.meta.url) : null;
export const styles = import.meta.url ? new URL('./styles.css', import.meta.url) : null;
export const datagrid = { name, root, create, registerVariants, template, styles };
export default datagrid;
