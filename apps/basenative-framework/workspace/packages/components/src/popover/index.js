// @ts-check
import { signal, computed } from '@basenative/runtime';
import { raw } from '@basenative/runtime/shared/escape';
import { nextId } from '../ids.js';

export const name = 'popover';
export const root = 'section';

/**
 * @typedef {object} PopoverProps
 * @property {string} triggerHtml Rendered trigger button HTML (trusted).
 * @property {string} contentHtml Rendered popover body HTML (trusted).
 * @property {string} [id] Optional deterministic popover element id.
 * @property {'auto' | 'manual'} [mode] Native popover mode (default `'auto'`).
 * @property {string} [label] Accessible name for the popover surface.
 * @property {string} [variant] A registered variant name.
 */

/** @param {PopoverProps} props */
export function create(props) {
  if (!props.triggerHtml) throw new TypeError('popover: triggerHtml is required');
  if (!props.contentHtml) throw new TypeError('popover: contentHtml is required');

  const triggerHtml = signal(props.triggerHtml);
  const contentHtml = signal(props.contentHtml);
  const popoverId = signal(props.id ?? nextId('popover'));
  const mode = signal(props.mode ?? 'auto');
  const label = signal(props.label ?? '');
  const variant = signal(props.variant ?? 'popover');

  const wiredTriggerHtml = computed(() => {
    const html = triggerHtml();
    const id = popoverId();
    if (/\bpopovertarget\s*=/.test(html)) return html;
    return html.replace(/<([a-z][a-z0-9-]*)(\b[^>]*?)(\/?)>/i, `<$1$2 popovertarget="${id}"$3>`);
  });

  return { triggerHtml, wiredTriggerHtml, contentHtml, popoverId, mode, label, variant, raw };
}

/** @param {import('../registry.js').Registry} registry */
export function registerVariants(registry) {
  registry.registerVariant('popover', 'popover');
}

export const template = import.meta.url ? new URL('./index.html', import.meta.url) : null;
export const styles = import.meta.url ? new URL('./styles.css', import.meta.url) : null;
export const popover = { name, root, create, registerVariants, template, styles };
export default popover;
