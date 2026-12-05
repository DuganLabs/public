// private.<domain>/pm: the owner's product + project board for one app.
// Server-rendered with the shared coming-soon layout (same tokens, light/dark, 320px up),
// plus one small native web component, <pm-filter>, that filters the backlog by status.
// Without JavaScript every item is still listed (progressive enhancement).
import { layout, monogram } from '@duganlabs/coming-soon/render';
import { html, raw } from '@duganlabs/coming-soon/escape';
import { hasMark, inlineMark } from '@duganlabs/coming-soon/logo';
import { OPEN, STATES } from './fsm.js';
import { summary } from './model.js';

const LABEL = { idea: 'Idea', proposed: 'Proposed', accepted: 'Accepted', in_progress: 'In progress', blocked: 'Blocked', review: 'In review', done: 'Done', dropped: 'Dropped' };

export const PM_CSS = String.raw`
.pm h2{font-size:1.125rem;letter-spacing:-.01em;margin:36px 0 12px}
.pm .vision{font-size:1.0625rem;max-width:68ch;margin:12px 0 0}
.pm .grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr))}
.pm .pcard{text-align:start;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:16px 18px;box-shadow:var(--shadow)}
.pm .pcard b{display:block}
.pm .pcard p{margin:4px 0 0;color:var(--muted);font-size:.9375rem}
.pm ul.items{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.pm .item{display:grid;grid-template-columns:auto minmax(0,1fr);overflow-wrap:anywhere;gap:2px 12px;align-items:baseline;background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:12px 14px}
.pm .item .id{font-variant-numeric:tabular-nums;color:var(--faint);font-size:.8125rem;font-weight:600}
.pm .item .t{font-weight:600}
.pm .item .meta{grid-column:2;min-width:0;overflow-wrap:anywhere;color:var(--muted);font-size:.8125rem;display:flex;flex-wrap:wrap;gap:4px 12px}
.pm .st{display:inline-block;font-size:.75rem;font-weight:600;padding:2px 8px;border-radius:999px;border:1px solid var(--line-strong);white-space:nowrap}
.pm .st-accepted,.pm .st-in_progress,.pm .st-review{background:var(--accent-soft);color:var(--accent-strong,var(--accent));border-color:transparent}
.pm .st-done{color:var(--ok)}
.pm .st-blocked{color:var(--err)}
.pm .st-dropped,.pm .st-idea{color:var(--faint)}
.pm .counts{display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0;list-style:none}
.pm pm-filter{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 12px}
.pm pm-filter button{font:inherit;font-size:.8125rem;min-height:44px;padding:0 14px;border-radius:999px;border:1px solid var(--control-border);background:var(--surface);color:var(--fg);cursor:pointer}
.pm pm-filter button[aria-pressed="true"]{background:var(--accent);color:var(--accent-ink);border-color:var(--accent)}
.pm .empty{color:var(--muted);font-size:.9375rem}
.pm .src{overflow-wrap:anywhere;color:var(--faint);font-size:.8125rem;margin-top:40px}
.pm code{font-size:.8125rem}
@media (forced-colors:active){.pm pm-filter button[aria-pressed="true"]{outline:2px solid CanvasText}}
`;

// <pm-filter for="backlog">: buttons that show only items of one status. Built on native
// buttons + aria-pressed; hidden items use the hidden attribute (no layout tricks).
export const PM_FILTER_JS = String.raw`
customElements.define('pm-filter', class extends HTMLElement {
  connectedCallback() {
    const list = document.getElementById(this.getAttribute('for'));
    if (!list) return;
    const buttons = [...this.querySelectorAll('button[data-status]')];
    this.hidden = false;
    this.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-status]');
      if (!b) return;
      for (const x of buttons) x.setAttribute('aria-pressed', String(x === b));
      const want = b.dataset.status;
      for (const li of list.children) li.hidden = !(want === 'open' ? li.dataset.open === 'true' : want === 'all' || li.dataset.status === want);
      const shown = [...list.children].filter((li) => !li.hidden).length;
      const live = document.getElementById(this.getAttribute('for') + '-live');
      if (live) live.textContent = shown + ' item' + (shown === 1 ? '' : 's') + ' shown';
    });
    this.querySelector('button[data-status="open"]')?.click();
  }
});
`;

const status = (s) => html`<span class="st st-${s}">${LABEL[s] ?? s}</span>`;
const META_KEYS = ['horizon', 'milestone', 'roadmap', 'spec', 'owner', 'due', 'source', 'target', 'size', 'pr', 'meshq', 'why', 'doc'];

function itemLi(it) {
  const meta = META_KEYS.filter((k) => it.props[k]).map((k) => html`<span>${k}: ${it.props[k]}</span>`);
  return html`<li class="item" data-status="${it.status}" data-open="${String(OPEN.has(it.status))}">
  <span class="id">${it.id}</span><span><span class="t">${it.title}</span> ${status(it.status)}</span>
  ${meta.length ? html`<span class="meta">${meta}</span>` : ''}
</li>`;
}

function list(id, items, empty) {
  if (!items.length) return html`<p class="empty">${empty}</p>`;
  return html`<ul class="items" id="${id}">${items.map(itemLi)}</ul>`;
}

const brandEl = (c) => (hasMark(c)
  ? raw(`<span class="mark mark-svg" aria-hidden="true">${inlineMark(c)}</span>`)
  : html`<span class="mark" aria-hidden="true">${monogram(c)}</span>`);

/** Full HTML for /pm. `c` is the site's content (withBrand applied). */
export function pmPage(c, pm, { nonce, email = '', base = '/pm' }) {
  const sum = summary(pm);
  const openCount = (k) => STATES.filter((s) => OPEN.has(s)).reduce((n, s) => n + (sum[k][s] ?? 0), 0);
  const backlogStates = STATES.filter((s) => pm.project.backlog.some((t) => t.status === s));
  const body = html`<div class="app">
<header class="bar"><div class="wrap">
  <a class="brand" href="/">${brandEl(c)}<span>${c.name}</span><span class="pill">Private</span></a>
  <div class="who">${email ? html`<span>${email}</span>` : ''}<a href="/">Hub</a><a href="/logout">Sign out</a></div>
</div></header>
<style nonce="${nonce}">${raw(PM_CSS)}</style>
<main id="main" tabindex="-1" class="wrap page pm">
  <h1>Product &amp; project</h1>
  <p class="sub">${pm.product.name}: what we're building, for whom, and what's next. Agents propose through PRs; you decide.</p>
  <p class="vision">${pm.product.vision}</p>
  <dl class="stats" aria-label="Open work">
    <div class="stat"><dt>Roadmap open</dt><dd>${openCount('roadmap')}</dd></div>
    <div class="stat"><dt>Milestones open</dt><dd>${openCount('milestones')}</dd></div>
    <div class="stat"><dt>Tasks open</dt><dd>${openCount('backlog')}</dd></div>
    <div class="stat"><dt>Tasks done</dt><dd>${sum.backlog.done ?? 0}</dd></div>
  </dl>
  <h2>Personas</h2>
  ${pm.product.personas.length ? html`<div class="grid">${pm.product.personas.map((p) => html`<div class="pcard"><b>${p.name}</b><p>${p.need}</p></div>`)}</div>` : html`<p class="empty">No personas yet.</p>`}
  <h2>Roadmap</h2>
  ${list('roadmap', pm.product.roadmap, 'No roadmap items yet. The product-manager agent proposes them.')}
  <h2>Milestones</h2>
  ${list('milestones', pm.project.milestones, 'No milestones yet.')}
  <h2 id="backlog-h">Backlog</h2>
  ${pm.project.backlog.length ? html`<pm-filter for="backlog" role="group" aria-labelledby="backlog-h" hidden>
    <button type="button" data-status="open" aria-pressed="true">Open</button>
    <button type="button" data-status="all" aria-pressed="false">All</button>
    ${backlogStates.map((s) => html`<button type="button" data-status="${s}" aria-pressed="false">${LABEL[s]}</button>`)}
  </pm-filter><p id="backlog-live" class="sr-only" role="status" aria-live="polite"></p>` : ''}
  ${list('backlog', pm.project.backlog, 'No tasks yet. The project-manager agent breaks accepted roadmap items into tasks.')}
  <h2>Specs</h2>
  ${list('specs', pm.product.specs, 'No specs yet.')}
  <h2>Metrics</h2>
  ${list('metrics', pm.product.metrics, 'No metrics yet.')}
  <p class="src">Source of truth: <code>apps/${pm.app}/pm/product.md</code> and <code>apps/${pm.app}/pm/project.md</code> in DuganLabs/public. JSON: <a href="${base}.json">${base}.json</a>.</p>
</main></div>`;
  return layout(c, {
    title: `PM · ${c.name}`,
    description: 'Private product and project board.',
    nonce,
    body,
    path: base,
    noindex: true,
    scripts: `<script nonce="${nonce}">${PM_FILTER_JS}</script>`,
  });
}
