// @ts-check
import { signal, computed } from '@basenative/runtime';

export const name = 'spinner';
export const root = 'output';

/**
 * A busy indicator: an empty <output> (an ARIA live region that
 * announces nothing but its accessible name) whose ring is drawn by
 * CSS, so the markup stays a single semantic element.
 *
 * @typedef {object} SpinnerProps
 * @property {string} [label] The accessible name; defaults to 'Loading'.
 * @property {string} [size] sm | md | lg — an element-level registration
 *   styled exactly in this component's sheet.
 * @property {string} [variant] A registered variant name.
 */

/** @param {SpinnerProps} props */
export function create(props = {}) {
  const label = signal(props.label ?? 'Loading');
  const size = signal(props.size ?? 'md');
  const variant = signal(props.variant ?? 'spinner');
  // data-size is a registration only for a known size: an unknown
  // value falls back to the default instead of claiming an unstyled slot.
  const sizeAttr = computed(() => {
    const value = size();
    return value === 'sm' || value === 'md' || value === 'lg' ? value : 'md';
  });

  return { label, size, sizeAttr, variant };
}

/** @param {import('../registry.js').Registry} registry */
export function registerVariants(registry) {
  registry.registerVariant('spinner', 'spinner');
  registry.registerVariant('spinner', 'inline');
}

export const template = import.meta.url ? new URL('./index.html', import.meta.url) : null;
export const styles = import.meta.url ? new URL('./styles.css', import.meta.url) : null;
export const spinner = { name, root, create, registerVariants, template, styles };
export default spinner;