// @ts-check
import { signal, computed } from '@basenative/runtime';
import { raw } from '@basenative/runtime/shared/escape';
import { nextId } from '../ids.js';

export const name = 'tooltip';
export const root = 'section';

/**
 * @typedef {object} TooltipProps
 * @property {string} text The note.
 * @property {string} invokerHtml The rendered invoker (usually a button).
 * @property {string} [id] Optional deterministic tooltip ID (linked via aria-describedby).
 * @property {string} [variant] A registered variant name.
 */

/** @param {TooltipProps} props */
export function create(props) {
  if (!props.text) throw new TypeError('tooltip: text is required');
  if (!props.invokerHtml) throw new TypeError('tooltip: invokerHtml is required (render the invoker)');

  const text = signal(props.text);
  const invokerHtml = signal(props.invokerHtml);
  const tooltipId = signal(props.id ?? nextId('tooltip'));
  const variant = signal(props.variant ?? 'tooltip');
  const dismissed = signal(false);
  const stateAttr = computed(() => (dismissed() ? 'dismissed' : false));

  // Automatically wire aria-describedby onto the first invoker element when
  // the caller has not already declared one, so screen readers announce the tooltip.
  const wiredInvokerHtml = computed(() => {
    const html = invokerHtml();
    const id = tooltipId();
    if (/\baria-describedby\s*=/.test(html)) return html;
    return html.replace(/<([a-z][a-z0-9-]*)(\b[^>]*?)(\/?)>/i, `<$1$2 aria-describedby="${id}"$3>`);
  });

  function dismiss() {
    dismissed.set(true);
  }

  function reset() {
    if (dismissed.peek()) dismissed.set(false);
  }

  /** @param {KeyboardEvent} event */
  function onKeydown(event) {
    if (event.key === 'Escape') {
      dismiss();
    }
  }

  return {
    text,
    invokerHtml,
    wiredInvokerHtml,
    tooltipId,
    variant,
    dismissed,
    stateAttr,
    dismiss,
    reset,
    onKeydown,
    raw,
  };
}

/** @param {import('../registry.js').Registry} registry */
export function registerVariants(registry) {
  registry.registerVariant('tooltip', 'tooltip');
}

export const template = import.meta.url ? new URL('./index.html', import.meta.url) : null;
export const styles = import.meta.url ? new URL('./styles.css', import.meta.url) : null;
export const tooltip = { name, root, create, registerVariants, template, styles };
export default tooltip;
