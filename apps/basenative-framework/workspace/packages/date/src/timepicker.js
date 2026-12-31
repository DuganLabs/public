import { escapeAttr, escapeText } from '@basenative/runtime/shared/escape';

/**
 * Time picker using native <input type="time">.
 *
 * Caller-supplied values are escaped; `attrs` is a raw markup composition
 * point, inserted verbatim. See renderDatepicker for the full contract.
 *
 * @param {object} [options]
 * @param {string} [options.name]
 * @param {string} [options.label]
 * @param {string} [options.value]
 * @param {string} [options.min]
 * @param {string} [options.max]
 * @param {number | 'any'} [options.step] Step in seconds, or any time in range.
 * @param {boolean} [options.required]
 * @param {boolean} [options.disabled]
 * @param {string} [options.id]
 * @param {string} [options.attrs]  Raw attribute markup appended to the <input>; not escaped
 * @returns {string}
 */
let nextTimeId = 0;

export function renderTimepicker(options = {}) {
  const {
    name,
    label,
    value = '',
    min,
    max,
    step,
    required = false,
    disabled = false,
    id = `bn-time-${name || ++nextTimeId}`,
    attrs = '',
  } = options;

  const req = required ? ' required' : '';
  const dis = disabled ? ' disabled' : '';
  const minAttr = min ? ` min="${escapeAttr(min)}"` : '';
  const maxAttr = max ? ` max="${escapeAttr(max)}"` : '';
  const stepAttr = step != null ? ` step="${escapeAttr(step)}"` : '';
  const safeId = escapeAttr(id);

  return `<div data-bn="timepicker">
  ${label ? `<label for="${safeId}" data-bn="label">${escapeText(label)}</label>` : ''}
  <input type="time" id="${safeId}" name="${escapeAttr(name ?? '')}" value="${escapeAttr(value)}"${minAttr}${maxAttr}${stepAttr}${req}${dis} data-bn="timepicker-input"${attrs ? ' ' + attrs : ''}>
</div>`;
}
