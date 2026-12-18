// @ts-check
import { signal, computed } from '@basenative/runtime';

export const name = 'skeleton';
export const root = 'figure';

/**
 * A loading placeholder: an empty, decorative <figure> whose surface
 * pulses while the real content is on its way. aria-hidden, because a
 * placeholder says nothing a screen reader can use — the busy state
 * belongs to the spinner's status or the region around it.
 *
 * @typedef {object} SkeletonProps
 * @property {string} [variant] A registered variant name.
 * @property {string} [size] sm | md | lg — an element-level registration
 *   styled exactly in this component's sheet.
 */

/** @param {SkeletonProps} props */
export function create(props = {}) {
  const variant = signal(props.variant ?? 'skeleton');
  const size = signal(props.size ?? 'md');
  const sizeAttr = computed(() => {
    const value = size();
    return value === 'sm' || value === 'md' || value === 'lg' ? value : 'md';
  });

  return { variant, size, sizeAttr };
}

/** @param {import('../registry.js').Registry} registry */
export function registerVariants(registry) {
  registry.registerVariant('skeleton', 'skeleton');
  registry.registerVariant('skeleton', 'skeleton-text');
  registry.registerVariant('skeleton', 'skeleton-circle');
  registry.registerVariant('skeleton', 'skeleton-rect');
}

export const template = import.meta.url ? new URL('./index.html', import.meta.url) : null;
export const styles = import.meta.url ? new URL('./styles.css', import.meta.url) : null;
export const skeleton = { name, root, create, registerVariants, template, styles };
export default skeleton;