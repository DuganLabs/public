// @ts-check
import { signal } from '@basenative/runtime';

/** @typedef {'item' | 'metric'} Orientation */
const controls = 'input, select, textarea, button, a[href], [contenteditable]';

/**
 * Build a common orientation signal. Match editable controls and focused
 * cells by their data coordinates, which stay the same when axes swap.
 * @param {Orientation | undefined} initial
 * @param {(cell: HTMLTableCellElement | undefined) => void} [onRestore]
 */
export function tableOrientation(initial, onRestore) {
  const orientation = signal(initial === 'metric' ? 'metric' : /** @type {Orientation} */ ('item'));
  /** @type {HTMLTableElement | undefined} */
  let table;
  /** @param {Event} event */
  function observeTable(event) {
    table = /** @type {HTMLTableElement} */ (event.currentTarget);
  }
  /** @param {Orientation} value */
  function setOrientation(value) {
    if ((value !== 'item' && value !== 'metric') || orientation.peek() === value) return;
    preserveControls(() => orientation.set(value));
  }
  /** @param {() => void} update */
  function preserveControls(update) {
    const host = table?.isConnected ? table : null;
    const active = host?.ownerDocument.activeElement;
    const oldCells = tableCells(host);
    const focused = oldCells.find((cell) => active && cell.contains(active));
    const tabStop = focused ?? oldCells.find((cell) => cell.tabIndex === 0);
    const capture = oldCells.flatMap((cell) =>
      [...cell.querySelectorAll(controls)].map((control, index) => ({
        key: cell.dataset.label,
        index,
        control,
      })));

    update();
    const newCells = new Map(tableCells(host).map((cell) => [cell.dataset.label, cell]));
    let activeTarget;
    for (const { key, index, control } of capture) {
      const target = newCells.get(key)?.querySelectorAll(controls)[index];
      if (target?.tagName !== control.tagName || target === control) continue;
      // The caller already supplied this control as trusted cell content.
      // Keeping its live node also keeps selection, textarea values and
      // listeners. The table template owns the cell, never its controls.
      target.replaceWith(control);
      if (active && control.contains(active)) activeTarget = active;
    }
    const restored = tabStop && newCells.get(tabStop.dataset.label);
    onRestore?.(restored);
    if (focused) /** @type {HTMLElement | undefined} */ (activeTarget ?? restored)?.focus({ preventScroll: true });
  }
  return { orientation, setOrientation, observeTable, preserveControls };
}

/** @param {HTMLTableElement | null} table */
function tableCells(table) {
  return table ? [...table.rows].flatMap((row) => [...row.cells].filter((cell) => cell.hasAttribute('data-label'))) : [];
}
