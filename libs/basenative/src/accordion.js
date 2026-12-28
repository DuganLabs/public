import { html, raw } from './escape.js';
import { iconReference } from './icon-reference.js';

// Native disclosure works with scripts disabled and uses the shared icon sprite.
export function bnAccordion({ summary, content, open = false, id, className, kind = 'accordion', name }) {
  // Named grouped items keep the Trinity accordion's existing native
  // exclusive-group semantics and styling hooks; standalone disclosure keeps
  // the default wrapper unchanged. Both emit one native details/summary pair.
  const item = kind === 'accordion-item';
  const variant = item ? '' : raw(' data-variant="default"');
  const header = item ? raw(' data-bn="accordion-header"') : '';
  const body = item ? html`<div data-bn="accordion-content">${content}</div>` : content;
  return html`<details data-bn="${kind}"${variant}${className ? html` class="${className}"` : ''}${name ? html` name="${name}"` : ''}${id ? html` id="${id}"` : ''}${open ? raw(' open') : ''}><summary${header}>${summary}${raw(iconReference('down'))}</summary>${body}</details>`;
}
