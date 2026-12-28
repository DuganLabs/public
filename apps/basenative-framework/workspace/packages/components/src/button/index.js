// @ts-check
import { signal, computed } from '@basenative/runtime';

export const name = 'button';
export const root = 'button';

/**
 * @typedef {object} ButtonProps
 * @property {string} label
 * @property {string} [variant] A registered variant name.
 * @property {'sm' | 'md' | 'lg'} [size] Optional size token (`sm`, `md`, `lg`).
 * @property {string} [href] When given, the button renders as a link (an
 *   anchor carrying the variant) — the navigation form of the same
 *   component. A disabled link drops its href and reports
 *   aria-disabled instead.
 * @property {'button' | 'submit' | 'reset'} [type]
 * @property {boolean} [disabled]
 * @property {boolean} [busy]
 * @property {boolean} [loading] Alias for `busy` that also sets `data-state="loading"`.
 * @property {(event: MouseEvent) => void} [onActivate]
 */

/** @param {ButtonProps} props */
export function create(props) {
  if (!props.label) throw new TypeError('button: label is required');

  const label = signal(props.label);
  const variant = signal(props.variant ?? 'default');
  const size = signal(props.size ?? '');
  const href = signal(props.href ?? '');
  const type = signal(props.type ?? 'button');
  const disabled = signal(props.disabled ?? false);
  const isBusy = signal(Boolean(props.busy ?? props.loading ?? false));
  const sizeAttr = computed(() => (size() ? size() : false));
  const stateAttr = computed(() => (isBusy() ? 'loading' : false));
  const isDisabled = computed(() => disabled() || isBusy());
  const hasHref = computed(() => href() !== '');
  const hrefAttr = computed(() => (isDisabled() ? false : href()));
  const disabledAttr = computed(() => (isDisabled() ? 'true' : false));

  /** @param {MouseEvent} event */
  function activate(event) {
    if (isDisabled.peek()) return;
    props.onActivate?.(event);
  }

  return {
    label,
    variant,
    size,
    sizeAttr,
    stateAttr,
    type,
    disabled,
    isBusy,
    isDisabled,
    hasHref,
    hrefAttr,
    disabledAttr,
    activate,
  };
}

/** @param {import('../registry.js').Registry} registry */
export function registerVariants(registry) {
  registry.registerVariant('button', 'default');
  registry.registerVariant('button', 'primary');
  registry.registerVariant('button', 'ghost');
  registry.registerVariant('button', 'destructive');
}

export const template = import.meta.url ? new URL('./index.html', import.meta.url) : null;
export const styles = import.meta.url ? new URL('./styles.css', import.meta.url) : null;
export const button = { name, root, create, registerVariants, template, styles };
export default button;
