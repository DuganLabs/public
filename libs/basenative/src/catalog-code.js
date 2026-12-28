import { bnAccordion } from './accordion.js';
import { html } from './escape.js';
import { bnButton, bnField } from './components.js';

// A named, read-only field keeps Select All inside one example. The visible
// code can include wrapping hints without inserting them into the source.
export function catalogCode({ id, help, label, language, value, display = value, runTarget }) {
  const field = bnField({ id, label, multiline: true, rows: 4,
    value, ariaDescribedBy: help, attrs: { readonly: true, spellcheck: 'false' } });
  return html`${bnAccordion({ summary: html`Select ${language} for copying`, content: html`
    <p id="${help}">Press Ctrl+A then Ctrl+C (Command on Mac). On touch screens, hold the text,
    then choose Select All and Copy.</p>
    ${runTarget ? html`<div class="workspace-stack">${field}
      ${bnButton({ href: '#' + runTarget, label: 'How to run', variant: 'ghost' })}</div>` : field}
  ` })}
  <pre><code>${display}</code></pre>`;
}
