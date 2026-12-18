// @ts-check
import { signal, computed } from '@basenative/runtime';

export const name = 'tag';
export const root = 'data';

/**
 * @typedef {object} TagProps
 * @property {string} label Visible chip text.
 * @property {string} [value] Machine-readable `<data value>` attribute.
 * @property {'default' | 'info' | 'success' | 'warning' | 'danger'} [variant] A registered tone variant.
 * @property {boolean} [removable] When true, renders a dismiss button.
 * @property {string} [removeLabel] Accessible name for the dismiss button.
 * @property {(value: string) => void} [onRemove] Called when the dismiss button activates.
 */

/** @param {TagProps} props */
export function create(props) {
  if (!props.label) throw new TypeError('tag: label is required');

  const label = signal(props.label);
  const value = signal(props.value ?? '');
  const variant = signal(props.variant ?? 'default');
  const removable = signal(Boolean(props.removable));
  const removeLabel = signal(props.removeLabel ?? `Remove ${props.label}`);
  const valueAttr = computed(() => (value() ? value() : false));

  function remove() {
    props.onRemove?.(value() || label());
  }

  return { label, value, valueAttr, variant, removable, removeLabel, remove };
}

/** @param {import('../registry.js').Registry} registry */
export function registerVariants(registry) {
  registry.registerVariant('tag', 'default');
  registry.registerVariant('tag', 'info');
  registry.registerVariant('tag', 'success');
  registry.registerVariant('tag', 'warning');
  registry.registerVariant('tag', 'danger');
}

export const template = import.meta.url ? new URL('./index.html', import.meta.url) : null;
export const styles = import.meta.url ? new URL('./styles.css', import.meta.url) : null;
export const tag = { name, root, create, registerVariants, template, styles };
export default tag;
