// Script-free read-only workspaces use the owner shell and page-scoped theme.
import { html, raw } from './escape.js';
import { bnButton, bnGroupedList } from './components.js';
import { iconReference } from './icon-reference.js';
import { bnWorkspaceSection } from './revision-editor.js';
import { ownerPage, OWNER_PATHS } from './render.js';

export { bnWorkspaceSection };

export function bnWorkspaceColumns({ content, sidebar }) {
  return html`<div class="revision-workspace"><div>${content}</div><div>${sidebar}</div></div>`;
}

export function bnWorkspaceDirectory({ items, title, description, empty }) {
  const destinations = items.map(({ title, detail, href, trailing }) => ({
    title, detail, href, trailing: html`${trailing ? html`<strong>${trailing}</strong>` : ''}
      ${href ? raw(iconReference('right', 16)) : ''}`,
  }));
  return bnWorkspaceSection(title, html`<p>${description}</p>
    ${items.length ? bnGroupedList({ items: destinations, ariaLabel: title, inset: false,
      attrs: { 'data-layout': 'directory' } }) : html`<p>${empty}</p>`}`);
}

export function evidencePage(c, { nonce, path, title, context, links, content, sidebar }) {
  const heading = html`<div class="owner-heading"><h1>${title}</h1>
    <nav class="workspace-actions" aria-label="Related views">${links.map(({ label, href }) =>
      bnButton({ href, label, variant: 'ghost' }))}</nav></div>`;
  return ownerPage(c, {
    nonce, title, path, context, pageOnly: true, paths: { ...OWNER_PATHS, hub: path },
    content: html`<div class="evidence">${heading}${sidebar ? bnWorkspaceColumns({ content, sidebar }) : content}</div>`,
  });
}
