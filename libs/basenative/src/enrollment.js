// Host-defined enrollment steps. Inputs use native constraints and ordinary
// navigations, including explicit confirmation before a cross-site POST.
import { html, raw } from './escape.js';
import { bnDocumentFigure } from './document-figure.js';
import { iconReference } from './icon-reference.js';
import { bnAlert, bnButton, bnField, bnGroupedList } from './components.js';
import { bnWorkspaceSection } from './revision-editor.js';
import { ownerPage } from './render.js';
import { withBrand } from './brand.js';

function stepForm({ action, label, button, buttonLabel, command, fields = [], variant, proof }, prefix, csrf) {
  const local = /^\/(?!\/)[a-zA-Z0-9/_-]+$/.test(action);
  const external = /^https:\/\/[a-z0-9.-]+\/[a-zA-Z0-9/_-]+$/.test(action);
  if (proof ? !external || fields.length || command : !local || !command || !csrf)
    throw new TypeError('Unexpected form destination');
  const hidden = proof ? { proof } : { csrf, command };
  return html`<form method="post" action="${action}" aria-label="${label}" autocomplete="off">
    ${Object.entries(hidden).map(([name, value]) => bnField({ name, type: 'hidden', value }))}
    ${fields.map(({ invalid, ...field }, index) => field.type === 'hidden' ? bnField(field) : bnField({
      ...field, id: prefix + '-' + index, required: true, autocomplete: 'off',
      label: field.label + ' (required)', ariaInvalid: invalid,
      ariaDescribedBy: invalid ? 'workspace-note' : undefined, attrs: { autofocus: !!invalid },
    }))}
    ${bnButton({ label: button, ariaLabel: buttonLabel, type: 'submit', variant, destructive: variant === 'destructive' })}
  </form>`;
}

// Keep administration inside the same BaseNative layout as owner review.
// A membership page must never substitute the owner login or expose an address.
export function bnEnrollmentParts({sections,sidebar=[],csrf}) {
  function render(entries, prefix) {
    return entries.map(({ title, description, rows, figure, forms = [] }, index) =>
      bnWorkspaceSection(title, html`
        ${description ? html`<p>${description}</p>` : ''}
        ${figure ? bnDocumentFigure(figure) : ''}
        ${rows?.length ? bnGroupedList({ inset: false, items: rows.map(row => row.href
          ? { ...row, trailing: raw(iconReference('arrow', 16)) } : row) }) : ''}
        ${forms.map((form, n) => stepForm(form, prefix + '-' + index + '-' + n, csrf))}`));
  }
  return {content:render(sections,'enroll'),sidebar:sidebar.length?render(sidebar,'panel'):''};
}

export function bnEnrollment({ manifest, nonce, brandHref, path, title, context, links = [], sections, sidebar = [], csrf, error, notice }) {
  const parts=bnEnrollmentParts({sections,sidebar,csrf});
  const site = withBrand({ name: manifest.siteName, domain: manifest.siteId + '.com', brand: manifest.brand });
  return ownerPage(site, { nonce, title, context, paths: { hub: brandHref }, path, content: html`
    <div class="owner-heading"><h1>${title}</h1>
      ${links.length ? html`<nav aria-label="${context}" class="workspace-actions">
        ${links.map(({ href, label }) => bnButton({ href, label, variant: 'ghost' }))}</nav>` : ''}
    </div>
    ${error ? bnAlert({ id: 'workspace-note', message: error, role: 'alert', tone: 'danger' })
      : notice ? bnAlert({ message: notice, role: 'status' }) : ''}
    <div class="revision-workspace"><div>${parts.content}</div>
      ${sidebar.length ? html`<div>${parts.sidebar}</div>` : ''}</div>` });
}
