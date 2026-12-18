// @ts-check
import { signal, computed } from '@basenative/runtime';
import { raw } from '@basenative/runtime/shared/escape';

export const name = 'accordion';
export const root = 'details';

/**
 * @typedef {object} AccordionProps
 * @property {string} summary The always-visible heading line.
 * @property {string} [bodyHtml] Rendered HTML for the disclosure body.
 * @property {string} [name] Optional native `<details name>` exclusive group identifier.
 * @property {boolean} [open] Start expanded.
 * @property {string} [variant] A registered variant name.
 */

/** @param {AccordionProps} props */
export function create(props) {
  if (!props.summary) throw new TypeError('accordion: summary is required');

  const summary = signal(props.summary);
  const bodyHtml = signal(props.bodyHtml ?? '');
  const groupName = signal(props.name ?? '');
  const nameAttr = computed(() => (groupName() ? groupName() : false));
  const open = signal(props.open ?? false);
  const variant = signal(props.variant ?? 'default');

  return { summary, bodyHtml, groupName, nameAttr, open, variant, raw };
}

/** @param {import('../registry.js').Registry} registry */
export function registerVariants(registry) {
  registry.registerVariant('accordion', 'default');
}

export const template = import.meta.url ? new URL('./index.html', import.meta.url) : null;
export const styles = import.meta.url ? new URL('./styles.css', import.meta.url) : null;
export const accordion = { name, root, create, registerVariants, template, styles };
export default accordion;
