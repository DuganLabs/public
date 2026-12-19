/**
 * BaseNative 3.x build-time partial renderers for scripts/partials.mjs.
 */
import { button } from '@basenative/components/button';
import { input } from '@basenative/components/input';
import { select } from '@basenative/components/select';
import { escapeAttr, escapeText } from '@basenative/runtime/shared/escape';

const extra = attrs => (attrs ? ' ' + String(attrs).trim() : '');

function describedBy(id, helpText, error) {
  const ids = [];
  if (helpText) ids.push(`${id}-help`);
  if (error) ids.push(`${id}-error`);
  return ids.length ? ` aria-describedby="${escapeAttr(ids.join(' '))}"` : '';
}

function renderField({ id, label, control, helpText = '', error = '' }) {
  const labelHtml = label ? `<label for="${escapeAttr(id)}">${escapeText(label)}</label>` : '';
  const helpHtml = helpText
    ? `<span data-bn="field-help" id="${escapeAttr(`${id}-help`)}">${escapeText(helpText)}</span>`
    : '';
  const errorHtml = error
    ? `<span data-bn="field-error" id="${escapeAttr(`${id}-error`)}" role="alert">${escapeText(error)}</span>`
    : '';
  return `<div data-bn="field">${labelHtml}${control}${helpHtml}${errorHtml}</div>`;
}

export function renderButton(label, opts = {}) {
  const vm = button.create({
    label: label || ' ',
    variant: opts.variant ?? 'primary',
    type: opts.type ?? 'button',
    disabled: Boolean(opts.disabled),
  });
  const size = opts.size ?? 'default';
  const dis = vm.isDisabled() ? ' disabled' : '';
  return `<button data-bn="button" data-variant="${escapeAttr(vm.variant())}" data-size="${escapeAttr(size)}" type="${escapeAttr(typeof vm.type === 'function' ? vm.type() : type)}"${dis}${extra(opts.attrs)}>${label}</button>`;
}

export function renderInput(opts = {}) {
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
  } = opts;
  const id = opts.id || name;
  const vm = input.create({
    name,
    type,
    value: String(value),
    placeholder,
    required,
    disabled,
  });
  const requiredAttr = required ? ' required' : '';
  const disabledAttr = disabled ? ' disabled' : '';
  const ariaInvalid = error ? ' aria-invalid="true"' : '';
  const control = `<input data-bn="input" type="${escapeAttr(vm.type())}" id="${escapeAttr(id)}" name="${escapeAttr(name)}" value="${escapeAttr(typeof vm.value === 'function' ? vm.value() : String(value))}" placeholder="${escapeAttr(typeof vm.placeholder === 'function' ? vm.placeholder() : placeholder)}"${requiredAttr}${disabledAttr}${describedBy(id, helpText, error)}${ariaInvalid}${extra(attrs)} />`;
  return renderField({ id, label, control, helpText, error });
}

export function renderSelect(opts = {}) {
  const {
    name,
    label,
    items = [],
    selected = '',
    placeholder = '',
    required = false,
    disabled = false,
    helpText = '',
    error = '',
    attrs = '',
  } = opts;
  const id = opts.id || name;
  const normalized = items.map(raw =>
    typeof raw === 'string' ? { value: raw, label: raw, disabled: false } : raw,
  );
  const vm = select.create({
    name,
    options: normalized,
    value: selected,
    required,
    disabled,
  });
  const requiredAttr = required ? ' required' : '';
  const disabledAttr = disabled ? ' disabled' : '';
  const ariaInvalid = error ? ' aria-invalid="true"' : '';
  let control = `<select data-bn="select" id="${escapeAttr(id)}" name="${escapeAttr(name)}"${requiredAttr}${disabledAttr}${describedBy(id, helpText, error)}${ariaInvalid}${extra(attrs)}>`;
  if (placeholder) {
    control += `<option value="" disabled${!selected ? ' selected' : ''}>${escapeText(placeholder)}</option>`;
  }
  for (const item of normalized) {
    const selectedAttr = item.value === selected ? ' selected' : '';
    const itemDisabled = item.disabled ? ' disabled' : '';
    control += `<option value="${escapeAttr(item.value)}"${selectedAttr}${itemDisabled}>${escapeText(item.label)}</option>`;
  }
  control += '</select>';
  return renderField({ id, label, control, helpText, error });
}
