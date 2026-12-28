import { html, raw } from './escape.js';
import { iconReference } from './icon-reference.js';

// Native disclosure works with scripts disabled and uses the shared icon sprite.
export function bnAccordion({ summary, content, open = false, id, className, kind = 'accordion' }) {
  return html`<details data-bn="${kind}" data-variant="default"${className ? html` class="${className}"` : ''}${id ? html` id="${id}"` : ''}${open ? raw(' open') : ''}><summary>${summary}${raw(iconReference('down'))}</summary>${content}</details>`;
}
