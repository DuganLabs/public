// @ts-check
import { signal, computed } from '@basenative/runtime';

export const name = 'divider';
export const root = 'hr';

/**
 * @typedef {object} DividerProps
 * @property {'default' | 'subtle' | 'strong' | 'vertical'} [variant] A registered variant name.
 */

/** @param {DividerProps} [props] */
export function create(props = {}) {
  const variant = signal(props.variant ?? 'default');
  const orientationAttr = computed(() => (variant() === 'vertical' ? 'vertical' : false));
  return { variant, orientationAttr };
}

/** @param {import('../registry.js').Registry} registry */
export function registerVariants(registry) {
  registry.registerVariant('divider', 'default');
  registry.registerVariant('divider', 'subtle');
  registry.registerVariant('divider', 'strong');
  registry.registerVariant('divider', 'vertical');
}

export const template = import.meta.url ? new URL('./index.html', import.meta.url) : null;
export const styles = import.meta.url ? new URL('./styles.css', import.meta.url) : null;
export const divider = { name, root, create, registerVariants, template, styles };
export default divider;
