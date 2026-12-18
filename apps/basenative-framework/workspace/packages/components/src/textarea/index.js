// @ts-check
import { signal } from '@basenative/runtime';

export const name = 'textarea';
export const root = 'textarea';

/**
 * @typedef {object} TextareaProps
 * @property {string} [value]
 * @property {string} [id] The control id a field's label points at.
 * @property {number} [rows]
 * @property {string} [placeholder]
 * @property {string} [variant] A registered variant name.
 * @property {boolean} [disabled]
 * @property {boolean} [invalid]
 * @property {string} [name]
 * @property {boolean} [readonly]
 * @property {boolean} [required]
 * @property {number} [minlength]
 * @property {number} [maxlength]
 */

/** @param {TextareaProps} props */
export function create(props = {}) {
  const value = signal(props.value ?? '');
  const controlId = signal(props.id ?? '');
  const rows = signal(props.rows ?? 4);
  const placeholder = signal(props.placeholder ?? '');
  const variant = signal(props.variant ?? 'default');
  const disabled = signal(props.disabled ?? false);
  const isInvalid = signal(props.invalid ?? false);
  const name = signal(props.name ?? null);
  const required = signal(props.required ?? false);
  const readonly = signal(props.readonly ?? false);
  const minlength = signal(props.minlength ?? null);
  const maxlength = signal(props.maxlength ?? null);

  /** @param {{ target: { value: string } }} event */
  function update(event) {
    value.set(event.target.value);
  }

  return {
    value,
    controlId,
    rows,
    placeholder,
    variant,
    disabled,
    isInvalid,
    name,
    required,
    readonly,
    minlength,
    maxlength,
    update,
  };
}

/** @param {import('../registry.js').Registry} registry */
export function registerVariants(registry) {
  registry.registerVariant('textarea', 'default');
}

export const template = import.meta.url ? new URL('./index.html', import.meta.url) : null;
export const styles = import.meta.url ? new URL('./styles.css', import.meta.url) : null;
export const textarea = { name, root, create, registerVariants, template, styles };
export default textarea;
