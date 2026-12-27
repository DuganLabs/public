// Native components for a read-and-review workspace. The same headings,
// row labels and actions work during server rendering and after hydration.
import { html } from './escape.js';

export function bnOperationsHeading(id, title, description) {
  return html`<header data-bn="page-heading"><h1 id="${id}">${title}</h1><p>${description}</p></header>`.s;
}

export function bnOperationsSearch(id, label, placeholder) {
  return html`<label for="${id}"><span class="sr-only">${label}</span>
    <input id="${id}" type="search" placeholder="${placeholder}" autocomplete="off" spellcheck="false"></label>`.s;
}

// Retain the native table headers. At narrow widths each metric also has
// a visible label beside the value when its row is laid out as a record.
export function bnMetricLabel(label) {
  return html`<span aria-hidden="true" data-bn="cell-label">${label}</span>`.s;
}
