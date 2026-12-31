import { bnAccordion } from './accordion.js';
import { METRIC_TABLE_CSS } from './styles.js';
// Script-free read-only workspaces use the owner shell and page-scoped theme.
import { html, raw } from './escape.js';
import { bnButton, bnGroupedList, bnStatGrid, bnAlert } from './components.js';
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

// The summary is a single native disclosure per record. Labels stay in
// the accessible name even when the wide comparison header is visible.
export function bnRecordGrid({title, columns, records, empty}) {
  return html`<div data-bn="record-grid" role="group" aria-label="${title}">
    <div class="record-summary" aria-hidden="true">${columns.map(label=>html`<b>${label}</b>`)}</div>
    ${records.length ? records.map(({key,values,fields})=>bnAccordion({
      kind: 'record', id: 'record-' + key,
      summary: html`<span class="record-summary">${values.map((value,i)=>html`<span><small>${columns[i]}</small>${value}</span>`)}</span>`,
      content: html`<dl>${fields.map(([label,value])=>html`<div><dt>${label}</dt><dd>${value}</dd></div>`)}</dl>`,
    })) : html`<p>${empty}</p>`}
  </div>`;
}

export function bnMetricReport({nonce, title, intro, alerts, stats, checks, grid, notes, exports, markdown}) {
  return html`<style nonce="${nonce}">${raw(METRIC_TABLE_CSS)}</style>
    <div data-bn="metric-report">
    <div class="owner-heading"><h1>${title}</h1></div><p class="sub">${intro}</p>
    ${alerts.filter(Boolean).map(message=>bnAlert({message,role:'alert',tone:'danger'}))}
    <div class="report-summary">
      <section><h2>Overview</h2>${bnStatGrid({stats,ariaLabel:'Totals',attrs:{'data-layout':'metrics'}})}</section>
      ${checks.map(({label,verdict,detail,criteria})=>html`<section>
        <h2 id="gate-h">${label}</h2>
        <div class="checks"><p><strong>${verdict}</strong> · ${detail}</p>
        <ul aria-labelledby="gate-h">${criteria.map(k=>html`<li data-criterion="${k.id}" data-status="${k.status}">
          <span>${k.label}<small>${k.detail}</small></span><strong>${k.result}</strong></li>`)}</ul></div>
      </section>`)}
    </div>
    <section><h2 id="domains-h">${grid.title}</h2><p class="sub">${grid.help}</p>${bnRecordGrid(grid)}</section>
    <section><h2 id="dogfood-h">${notes.title}</h2><p>${notes.summary}</p>
      ${notes.items.length?bnGroupedList({items:notes.items,inset:false}):''}</section>
    <section><h2 id="weekly-h">${exports.title}</h2>
      <div class="workspace-actions">${exports.links.map(link=>bnButton({...link,variant:'ghost'}))}</div>
      ${bnAccordion({summary: exports.label, content: html`<pre>${markdown}</pre>`})}
    </section></div>`;
}
