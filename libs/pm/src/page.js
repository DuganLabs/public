// private.<domain>/pm: the owner's kanban + feature briefs for one app, and /pm/briefs/<F#>.
// Server-rendered with the shared coming-soon layout (same tokens, light/dark, 320px up),
// plus one small native web component, <pm-filter>, that narrows the board to open work.
// Without JavaScript every card is still listed (progressive enhancement).
import { layout, monogram } from '@duganlabs/coming-soon/render';
import { html, raw } from '@duganlabs/coming-soon/escape';
import { hasMark, inlineMark } from '@duganlabs/coming-soon/logo';
import { COLUMNS, summary, acProgress } from './model.js';

const LABEL = { idea: 'Idea', proposed: 'Proposed', accepted: 'Accepted', in_progress: 'In progress', blocked: 'Blocked', review: 'In review', done: 'Done', dropped: 'Dropped' };

export const PM_CSS = String.raw`
.pm h2{font-size:1.125rem;letter-spacing:-.01em;margin:36px 0 12px}
.pm .vision{font-size:1.0625rem;max-width:68ch;margin:12px 0 0}
.pm .grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr))}
.pm .pcard{text-align:start;background:var(--bn-surface,var(--surface));border:1px solid var(--line);border-radius:var(--radius);padding:16px 18px;box-shadow:var(--shadow)}
.pm .pcard b{display:block}
.pm .pcard p{margin:4px 0 0;color:var(--muted);font-size:.9375rem}
/* One column through 768px (the 375 and 768 checks). Five columns only from 900px, each allowed to shrink. */
.pm .board{display:grid;gap:12px;grid-template-columns:minmax(0,1fr);min-inline-size:0}
@media (min-width:900px){.pm .board{grid-template-columns:repeat(5,minmax(0,1fr))}}
.pm .col{background:var(--bn-bg,var(--bg));border:1px solid var(--line);border-radius:var(--radius);padding:10px;min-inline-size:0}
.pm .col h3{display:flex;justify-content:space-between;align-items:baseline;margin:2px 4px 10px;font-size:.8125rem;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.04em}
.pm .col .lane{margin:-6px 4px 10px;font-size:.75rem;color:var(--faint)}
.pm ul.items{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.pm .item[hidden]{display:none}
.pm h1{overflow-wrap:anywhere}
.pm .item{display:grid;grid-template-columns:auto minmax(0,1fr);overflow-wrap:anywhere;gap:2px 10px;align-items:baseline;background:var(--bn-surface,var(--surface));border:1px solid var(--line);border-radius:12px;padding:10px 12px;min-inline-size:0}
.pm .item .id{font-variant-numeric:tabular-nums;color:var(--faint);font-size:.8125rem;font-weight:600}
.pm .item .t{font-weight:600}
.pm .item .meta{grid-column:2;min-width:0;overflow-wrap:anywhere;color:var(--muted);font-size:.8125rem;display:flex;flex-wrap:wrap;gap:4px 12px}
.pm .item a{color:inherit}
.pm .st,.pm .pri{display:inline-block;font-size:.75rem;font-weight:600;padding:2px 8px;border-radius:999px;border:1px solid var(--line-strong);background:var(--bn-surface,var(--surface));color:var(--bn-fg,var(--fg));white-space:nowrap}
.pm .pri-p0{color:var(--err);border-color:var(--err)}
.pm .pri-p1{color:var(--accent-strong,var(--bn-accent,var(--accent)));border-color:currentColor}
.pm .pri-p2,.pm .pri-none{color:var(--bn-muted,var(--muted))}
.pm .st-accepted,.pm .st-in_progress,.pm .st-review{background:var(--accent-soft);color:var(--accent-strong,var(--accent));border-color:transparent}
.pm .st-done{color:var(--ok)}
.pm .st-blocked{color:var(--err)}
.pm .st-dropped,.pm .st-idea{color:var(--faint)}
.pm pm-filter{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 12px}
.pm pm-filter button{font:inherit;font-size:.8125rem;min-height:44px;padding:0 14px;border-radius:999px;border:1px solid var(--bn-border,var(--control-border));background:var(--bn-surface,var(--surface));color:var(--bn-fg,var(--fg));cursor:pointer}
.pm pm-filter button[aria-pressed="true"]{background:var(--bn-accent,var(--accent));color:var(--bn-accent-ink,var(--accent-ink));border-color:var(--bn-accent,var(--accent))}
.pm .empty{color:var(--muted);font-size:.875rem;margin:4px}
.pm .src{overflow-wrap:anywhere;color:var(--faint);font-size:.8125rem;margin-top:40px}
.pm code{font-size:.8125rem}
.pm .brief{max-width:72ch}
.pm .brief h2{font-size:1.0625rem}
.pm .brief ul{padding-inline-start:1.25rem}
.pm .brief li.check{list-style:none;margin-inline-start:-1.25rem}
.pm .brief li.check span{display:inline-block;width:1.25rem;color:var(--muted)}
.pm .brief p,.pm .brief li{overflow-wrap:anywhere}
.pm .metav{font-size:.9375rem;font-weight:500;overflow-wrap:anywhere}
.pm .back{display:inline-flex;align-items:center;min-height:44px}
@media (forced-colors:active){.pm pm-filter button[aria-pressed="true"]{outline:2px solid CanvasText}}
`;

// <pm-filter for="board">: "Open work" hides done/dropped cards; "Everything" shows all.
export const PM_FILTER_JS = String.raw`
customElements.define('pm-filter', class extends HTMLElement {
  connectedCallback() {
    const root = document.getElementById(this.getAttribute('for'));
    if (!root) return;
    const buttons = [...this.querySelectorAll('button[data-show]')];
    this.hidden = false;
    this.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-show]');
      if (!b) return;
      for (const x of buttons) x.setAttribute('aria-pressed', String(x === b));
      const open = b.dataset.show === 'open';
      for (const li of root.querySelectorAll('li[data-open]')) li.hidden = open && li.dataset.open !== 'true';
      const shown = root.querySelectorAll('li[data-open]:not([hidden])').length;
      const live = document.getElementById(this.getAttribute('for') + '-live');
      if (live) live.textContent = shown + ' card' + (shown === 1 ? '' : 's') + ' shown';
    });
  }
});
`;

const status = (s) => html`<span class="st st-${s}">${LABEL[s] ?? s}</span>`;
const META_KEYS = ['brief', 'horizon', 'milestone', 'roadmap', 'lane', 'size', 'source', 'target', 'pr', 'prs', 'meshq', 'why'];
const PORTFOLIO = 'https://private.duganlabs.com/pm';

function priorityOf(it, pm) {
  if (it.props.priority) return String(it.props.priority);
  const brief = (pm.briefs ?? []).find((b) => b.id === it.props.brief);
  return brief?.props?.priority ? String(brief.props.priority) : '';
}

function priChip(priority) {
  const label = priority || 'none';
  const slug = /^p\d+$/i.test(label) ? label.toLowerCase() : 'none';
  return html`<span class="pri pri-${slug}">${label}</span>`;
}

function itemLi(it, base, { showStatus = true, owner = '', priority = '', anatomy = false } = {}) {
  const metaKeys = anatomy ? META_KEYS : ['brief', 'epic', 'horizon', 'milestone', 'roadmap', 'owner', 'lane', 'size', 'source', 'target', 'pr', 'prs', 'meshq', 'why'];
  const meta = metaKeys.filter((k) => it.props[k]).map((k) => (k === 'brief'
    ? html`<span>brief: <a href="${base}/briefs/${it.props.brief}">${it.props.brief}</a></span>`
    : html`<span>${k}: ${it.props[k]}</span>`));
  const open = !['done', 'dropped'].includes(it.status);
  const who = it.props.owner || owner;
  const anatomyMeta = anatomy
    ? html`<span class="epic">Epic ${it.props.epic || 'none'}</span>${priChip(priority)}<span class="owner">Owner ${who || 'none'}</span>`
    : '';
  return html`<li class="item" data-status="${it.status}" data-open="${String(open)}">
  <span class="id">${it.id}</span><span><span class="t">${it.title}</span>${showStatus ? html` ${status(it.status)}` : ''}</span>
  ${anatomy || meta.length ? html`<span class="meta">${anatomyMeta}${meta}</span>` : ''}
</li>`;
}

const list = (items, empty, base) => (items.length
  ? html`<ul class="items">${items.map((it) => itemLi(it, base))}</ul>`
  : html`<p class="empty">${empty}</p>`);

const brandEl = (c) => (hasMark(c)
  ? raw(`<span class="mark mark-svg" aria-hidden="true">${inlineMark(c)}</span>`)
  : html`<span class="mark" aria-hidden="true">${monogram(c)}</span>`);

const bar = (c, email, { home = '/', logout = '/logout' } = {}) => html`<header class="bar"><div class="wrap">
  <a class="brand" href="${home}">${brandEl(c)}<span>${c.name}</span><span class="pill">Private</span></a>
  <div class="who">${email ? html`<span>${email}</span>` : ''}<a href="${home}">Hub</a><a href="${logout}">Sign out</a></div>
</div></header>`;

function board(pm, base) {
  if (!pm.project.backlog.length) {
    return html`<p class="empty">This app has no cards yet. <a href="${PORTFOLIO}">Open the portfolio</a>.</p>`;
  }
  const COLUMN_OWNER = { Backlog: 'TPM', Ready: 'TPM', 'In Progress': 'SEM', Review: 'SEM', Done: 'SEM' };
  return html`<div class="board" id="board">${COLUMNS.map(([col, states]) => {
    const key = col.replace(/\s/g, '');
    const cards = pm.project.backlog.filter((x) => states.includes(x.status));
    return html`<section class="col" aria-labelledby="col-${key}"><h3 id="col-${key}"><span>${col}</span><span>${cards.length}</span></h3><p class="lane">${COLUMN_OWNER[col]}</p>
    ${cards.length ? html`<ul class="items">${cards.map((it) => itemLi(it, base, { showStatus: true, owner: COLUMN_OWNER[col], priority: priorityOf(it, pm), anatomy: true }))}</ul>` : html`<p class="empty">Empty</p>`}</section>`;
  })}</div>`;
}

/** Full HTML for /pm. `c` is the site's content (withBrand applied). */
export function pmPage(c, pm, { nonce, email = '', base = '/pm', home = '/', logout = '/logout' }) {
  const sum = summary(pm);
  const openBriefs = (pm.briefs ?? []).filter((b) => !['done', 'dropped'].includes(b.status)).length;
  const body = html`<div class="app">
${bar(c, email, { home, logout })}
<style nonce="${nonce}">${raw(PM_CSS)}</style>
<main id="main" tabindex="-1" class="wrap page pm">
  <h1>Product board</h1>
  <p class="sub">${pm.product.name}: what we're building, for whom, and what's next. The TPM plans Backlog and Ready, the SEM runs In Progress to Done; both propose through PRs, you decide.</p>
  <p class="vision">${pm.product.vision}</p>
  <dl class="stats" aria-label="Board">
    <div class="stat"><dt>Ready</dt><dd>${sum.columns.Ready}</dd></div>
    <div class="stat"><dt>In progress</dt><dd>${sum.columns['In Progress']}</dd></div>
    <div class="stat"><dt>In review</dt><dd>${sum.columns.Review}</dd></div>
    <div class="stat"><dt>Open briefs</dt><dd>${openBriefs}</dd></div>
  </dl>
  <h2 id="board-h">Board</h2>
  ${pm.project.backlog.length ? html`<pm-filter for="board" role="group" aria-labelledby="board-h" hidden>
    <button type="button" data-show="all" aria-pressed="true">Everything</button>
    <button type="button" data-show="open" aria-pressed="false">Open work</button>
  </pm-filter><p id="board-live" class="sr-only" role="status" aria-live="polite"></p>` : ''}
  ${board(pm, base)}
  <h2>Feature briefs</h2>
  ${(pm.briefs ?? []).length ? html`<ul class="items">${pm.briefs.map((b) => {
    const p = acProgress(b);
    return html`<li class="item"><span class="id">${b.id}</span><span><a class="t" href="${base}/briefs/${b.id}">${b.title}</a> ${status(b.status)}</span><span class="meta"><span>acceptance: ${p.done}/${p.total}</span>${b.props.cards ? html`<span>cards: ${b.props.cards}</span>` : ''}${b.props.epic ? html`<span>epic: ${b.props.epic}</span>` : ''}</span></li>`;
  })}</ul>` : html`<p class="empty">No briefs yet. The TPM agent writes them from the template.</p>`}
  ${pm.project.milestones.length ? html`<h2>Milestones</h2>${list(pm.project.milestones, '', base)}` : ''}
  <h2>Roadmap</h2>
  ${list(pm.product.roadmap, 'No roadmap items yet.', base)}
  <h2>Personas</h2>
  ${pm.product.personas.length ? html`<div class="grid">${pm.product.personas.map((p) => html`<div class="pcard"><b>${p.name}</b><p>${p.need}</p></div>`)}</div>` : html`<p class="empty">No personas yet.</p>`}
  <h2>Metrics</h2>
  ${list(pm.product.metrics, 'No metrics yet.', base)}
  <p class="src">Source of truth: <code>apps/${pm.app}/pm/BOARD.md</code>, <code>apps/${pm.app}/pm/briefs/</code> and <code>apps/${pm.app}/pm/product.md</code> in DuganLabs/public, rolled up in the root <code>BOARD.md</code>. JSON: <a href="${base}.json">${base}.json</a>.</p>
</main></div>`;
  return layout(c, { title: `Board · ${c.name}`, description: 'Private product board.', nonce, body, path: base, noindex: true, scripts: `<script nonce="${nonce}">${PM_FILTER_JS}</script>` });
}

// Minimal, escape-everything markdown for brief bodies: paragraphs, "- " lists,
// "- [ ]"/"- [x]" checklists, `code`, and http(s) links. Nothing else is interpreted.
function inline(text) {
  const parts = [];
  const re = /`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s)]+)/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    parts.push(html`${text.slice(last, m.index)}`);
    if (m[1]) parts.push(html`<code>${m[1]}</code>`);
    else if (m[2]) parts.push(html`<a href="${m[3]}" rel="noopener">${m[2]}</a>`);
    else parts.push(html`<a href="${m[4]}" rel="noopener">${m[4]}</a>`);
    last = m.index + m[0].length;
  }
  parts.push(html`${text.slice(last)}`);
  return raw(parts.map(String).join(''));
}

export function mdBlock(text) {
  const out = [];
  let items = null;
  let para = [];
  const flushPara = () => { if (para.length) { out.push(html`<p>${inline(para.join(' '))}</p>`); para = []; } };
  const flushList = () => { if (items) { out.push(html`<ul>${items}</ul>`); items = null; } };
  for (const line of String(text ?? '').split('\n')) {
    const check = /^- \[([ x])\] (.*)$/.exec(line);
    const li = /^- (.*)$/.exec(line);
    if (check || li) {
      flushPara();
      items ??= [];
      items.push(check
        ? html`<li class="check"><span aria-hidden="true">${check[1] === 'x' ? '☑' : '☐'}</span><span class="sr-only">${check[1] === 'x' ? 'Done: ' : 'Open: '}</span>${inline(check[2])}</li>`
        : html`<li>${inline(li[1])}</li>`);
    } else if (!line.trim()) { flushList(); flushPara(); } else { flushList(); para.push(line.trim()); }
  }
  flushList();
  flushPara();
  return raw(out.map(String).join('\n'));
}

export function briefPage(c, pm, brief, { nonce, email = '', base = '/pm', home = '/', logout = '/logout' }) {
  const p = acProgress(brief);
  const meta = Object.entries(brief.props).filter(([, v]) => v);
  const body = html`<div class="app">
${bar(c, email, { home, logout })}
<style nonce="${nonce}">${raw(PM_CSS)}</style>
<main id="main" tabindex="-1" class="wrap page pm">
  <a class="back" href="${base}">← Product board</a>
  <article class="brief">
  <h1>${brief.id} · ${brief.title}</h1>
  <p class="sub">${status(brief.status)} · acceptance ${p.done}/${p.total}</p>
  ${meta.length ? html`<dl class="stats">${meta.map(([k, v]) => html`<div class="stat"><dt>${k}</dt><dd class="metav">${inline(v)}</dd></div>`)}</dl>` : ''}
  ${brief.sections.map((s) => html`<h2>${s.name}</h2>${s.text ? mdBlock(s.text) : html`<p class="empty">None.</p>`}`)}
  </article>
  <p class="src">Source: <code>apps/${pm.app}/pm/briefs/${brief.file}</code></p>
</main></div>`;
  return layout(c, { title: `${brief.id} · ${c.name}`, description: 'Private feature brief.', nonce, body, path: `${base}/briefs/${brief.id}`, noindex: true });
}
