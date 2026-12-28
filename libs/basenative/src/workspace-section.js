// Shared heading and explicit fragment-focus primitive for public docs and private editors.
import { html } from './escape.js';

export function bnWorkspaceSection(title, content, { target } = {}) {
  // A fragment can move keyboard focus to this heading without adding a Tab stop.
  const anchor = target ? html` id="${target}" tabindex="-1"` : '';
  return html`<section class="workspace-section"><h2${anchor}>${title}</h2>${content}</section>`;
}
