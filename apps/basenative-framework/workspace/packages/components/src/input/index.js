// @ts-check
import { signal } from '@basenative/runtime';
import { bindPhoneInput } from '@basenative/runtime/shared/phone-input';

export const name = 'input';
export const root = 'input';

/**
 * @typedef {object} InputProps
 * @property {string} [value]
 * @property {string} [id] The control id a field's label points at.
 * @property {string} [variant] `default`, `sm` (16px type, still a 44px target)
 *   or `lg` (a 52px control).
 * @property {string} [type]
 * @property {'US'} [phoneCountry] Opt in to US telephone display formatting. Full international numbers keep their spelling.
 * @property {boolean} [disabled]
 * @property {boolean} [invalid]
 * @property {string} [name]
 * @property {string} [placeholder]
 * @property {string} [autocomplete]
 * @property {string} [inputmode]
 * @property {boolean} [required] Constraint validation: the field reports a missing value.
 * @property {boolean} [readonly]
 * @property {string} [pattern]
 * @property {string | number} [min]
 * @property {string | number} [max]
 * @property {string | number} [step]
 * @property {number} [minlength]
 * @property {number} [maxlength]
 * @property {string} [accept] File types a file input takes.
 * @property {boolean} [multiple] A file or email input takes more than one.
 * @property {string} [title] Describes the pattern; the field reports it when the value does not match.
 */

/** @param {InputProps} props */
export function create(props = {}) {
  const value = signal(props.value ?? '');
  const controlId = signal(props.id ?? '');
  const variant = signal(props.variant ?? 'default');
  const type = signal(props.type ?? 'text');
  const phoneCountry = () => props.phoneCountry === 'US' && type() === 'tel' ? 'US' : null;
  const disabled = signal(props.disabled ?? false);
  const isInvalid = signal(props.invalid ?? false);
  /* Constraint attributes: absent (null) unless the caller sets them,
     so the browser's own validity drives the field's report. */
  /**
   * @template {string | number} T
   * @param {T | undefined} v
   */
  const attr = (v) => signal(v ?? null);
  const name = attr(props.name);
  const placeholder = attr(props.placeholder);
  const autocomplete = attr(props.autocomplete);
  const inputmode = attr(props.inputmode);
  const required = signal(props.required ?? false);
  const readonly = signal(props.readonly ?? false);
  const pattern = attr(props.pattern);
  const min = attr(props.min);
  const max = attr(props.max);
  const step = attr(props.step);
  const minlength = attr(props.minlength);
  const maxlength = attr(props.maxlength);
  const title = attr(props.title);
  const accept = attr(props.accept);
  const multiple = signal(props.multiple ?? false);

  /** @type {WeakSet<HTMLInputElement>} */
  const boundPhones = new WeakSet();

  /** @param {HTMLInputElement} control */
  function syncPhoneValue(control) {
    const resetValue = control.defaultValue;
    value.set(control.value);
    // The reactive value binding also writes the attribute. Keep the native
    // form reset default through user edits, including the displayed format.
    if (control.defaultValue !== resetValue) control.defaultValue = resetValue;
  }

  /** @param {{ target: HTMLInputElement, type?: string }} event */
  function connectPhone(event) {
    const control = event.target;
    const country = phoneCountry();
    if (!country || control.type !== 'tel' || boundPhones.has(control)) return;
    bindPhoneInput(control, {
      country,
      formatInitial: event.type !== 'focus',
      onReset: () => syncPhoneValue(control),
    });
    boundPhones.add(control);
  }

  /** @param {{ target: HTMLInputElement, type?: string, isComposing?: boolean }} event */
  function update(event) {
    if (event.isComposing) return;
    connectPhone(event);
    if (phoneCountry()) syncPhoneValue(event.target);
    else value.set(event.target.value);
  }

  return {
    value,
    controlId,
    variant,
    type,
    connectPhone,
    disabled,
    isInvalid,
    name,
    placeholder,
    autocomplete,
    inputmode,
    required,
    readonly,
    pattern,
    min,
    max,
    step,
    minlength,
    maxlength,
    title,
    accept,
    multiple,
    update,
  };
}

/** @param {import('../registry.js').Registry} registry */
export function registerVariants(registry) {
  registry.registerVariant('input', 'default');
  registry.registerVariant('input', 'sm');
  registry.registerVariant('input', 'lg');
}

export const template = import.meta.url ? new URL('./index.html', import.meta.url) : null;
export const styles = import.meta.url ? new URL('./styles.css', import.meta.url) : null;
export const input = { name, root, create, registerVariants, template, styles };
export default input;
