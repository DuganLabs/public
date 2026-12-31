// private.<domain>/pm: the owner's kanban + feature briefs for one app, and /pm/briefs/<F#>.
// Server-rendered with the shared coming-soon layout (same tokens, light/dark, 320px up),
// plus one small native web component, <pm-filter>, that narrows the board to open work.
// Without JavaScript every card is still listed (progressive enhancement).
import { bnAccordion } from '@duganlabs/basenative';
import { bnKanban, KANBAN_CSS } from '@duganlabs/basenative/project-board';
import { layout, monogram, ownerPage } from '@duganlabs/basenative/render';
import { html, raw } from '@duganlabs/basenative/escape';
import { hasMark, inlineMark } from '@duganlabs/basenative/logo';
import { COLUMNS, summary, acProgress, briefCardIds, columnOf, unresolved } from './model.js';
import { refusal } from './fsm.js';

const LABEL = { idea: 'Idea', proposed: 'Proposed', accepted: 'Accepted', in_progress: 'In progress', blocked: 'Blocked', review: 'In review', done: 'Done', dropped: 'Dropped' };

export const PM_CSS = String.raw`
.pm h2{font-size:1.125rem;letter-spacing:-.01em;margin:36px 0 12px}
.pm .vision{font-size:1.0625rem;max-width:68ch;margin:12px 0 0}
.pm .grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr))}
.pm .pcard{text-align:start;background:var(--bn-surface,var(--surface));border:1px solid var(--line);border-radius:var(--radius);padding:16px 18px;box-shadow:var(--shadow)}
.pm .pcard b{display:block}
.pm .pcard p{margin:4px 0 0;color:var(--muted);font-size:.9375rem}
${KANBAN_CSS}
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
.pm pm-filter:not([hidden]){display:flex;flex-wrap:wrap;gap:8px;margin:0 0 12px}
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
.pm .actions{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;min-inline-size:0}
.pm .act{font:inherit;font-size:.8125rem;font-weight:600;min-height:44px;padding:0 12px;border-radius:10px;border:1px solid var(--bn-border,var(--control-border));background:var(--bn-surface,var(--surface));color:var(--bn-fg,var(--fg));cursor:pointer}
.pm .act:hover:not(:disabled){border-color:var(--bn-accent,var(--accent))}
.pm .act:focus-visible{outline:2px solid var(--bn-accent,var(--accent));outline-offset:2px}
.pm .act:disabled{opacity:.6;cursor:not-allowed}
.pm .act-danger{color:var(--err);border-color:var(--err)}
.pm .act-danger:hover:not(:disabled){border-color:var(--err)}
.pm .act-status{grid-column:1/-1;margin:6px 0 0;font-size:.8125rem;overflow-wrap:anywhere}
.pm .act-status[hidden]{display:none}
.pm .act-pending{color:var(--ok);font-weight:600}
.pm .act-err{color:var(--err);font-weight:600}
.pm .item[data-pending="true"]{border-style:dashed}
.pm .brief-actions{margin:16px 0 0;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:var(--bn-surface,var(--surface))}
.pm .brief-actions .actions{margin-top:0}
dialog.pm-dialog{max-width:min(440px,calc(100vw - 32px));width:100%;padding:20px;border-radius:var(--radius);border:1px solid var(--line-strong);background:var(--bn-surface,var(--surface));color:var(--bn-fg,var(--fg));box-shadow:var(--shadow)}
dialog.pm-dialog::backdrop{background:rgba(12,14,18,.55)}
dialog.pm-dialog h2{margin:0 0 8px;font-size:1.0625rem}
dialog.pm-dialog p{margin:0 0 16px;color:var(--muted);font-size:.9375rem;overflow-wrap:anywhere}
dialog.pm-dialog .dlg-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px}
dialog.pm-dialog .act-confirm{border-width:2px;font-weight:700}
@media (forced-colors:active){.pm .act:focus-visible{outline:2px solid Highlight}}
`;

// Keep the column links and live count in sync with the filtered board.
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
      let shown = 0;
      for (const col of root.querySelectorAll('.col')) {
        let count = 0;
        for (const li of col.querySelectorAll('li[data-open]')) {
          li.hidden = open && li.dataset.open !== 'true';
          if (!li.hidden) count++;
        }
        col.hidden = open && !count;
        const heading = col.querySelector('h3');
        heading.lastElementChild.textContent = count;
        root.querySelector('a[href="#' + heading.id + '"]').hidden = col.hidden;
        shown += count;
      }
      root.hidden = !shown;
      const live = document.getElementById(this.getAttribute('for') + '-live');
      if (live) {
        live.classList.toggle('sr-only', shown > 0);
        live.textContent = shown ? shown + ' card' + (shown === 1 ? '' : 's') + ' shown' : 'No open work.';
      }
    });
  }
});
`;


export const PM_ACTIONS_JS = String.raw`
(() => {
  const main = document.querySelector('main.pm[data-actions-url]');
  if (!main) return;
  const endpoint = main.dataset.actionsUrl;
  const dialog = document.getElementById('pm-drop-dialog');
  const dlgDesc = document.getElementById('pm-drop-desc');
  const dlgCancel = dialog ? dialog.querySelector('[data-dlg-cancel]') : null;
  const dlgConfirm = dialog ? dialog.querySelector('[data-dlg-confirm]') : null;
  let pendingDrop = null;

  function setStatus(box, text, cls, link) {
    const el = box.querySelector('.act-status');
    if (!el) return;
    el.hidden = false;
    el.className = 'act-status ' + cls;
    el.setAttribute('role', cls === 'act-err' ? 'alert' : 'status');
    el.setAttribute('aria-live', cls === 'act-err' ? 'assertive' : 'polite');
    el.textContent = '';
    el.appendChild(document.createTextNode(text));
    if (link && typeof link.url === 'string' && /^https:\/\/github\.com\//.test(link.url)) {
      el.appendChild(document.createTextNode(' '));
      const a = document.createElement('a');
      a.href = link.url;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = link.label;
      el.appendChild(a);
    }
  }

  function setDisabled(box, disabled) {
    for (const b of box.querySelectorAll('button.act')) b.disabled = disabled;
  }

  async function runAction(box, action) {
    if (box.dataset.pending === 'true') return;
    const id = box.dataset.id;
    if (!id) return;
    box.dataset.pending = 'true';
    setDisabled(box, true);
    setStatus(box, 'Opening pull request\u2026', 'act-pending');
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ id, action }),
      });
      let data = null;
      try { data = await res.json(); } catch { data = null; }
      if (!res.ok || !data || !data.ok) {
        delete box.dataset.pending;
        setDisabled(box, false);
        const msg = (data && data.error) ? String(data.error) : ('Action failed (HTTP ' + res.status + ')');
        setStatus(box, msg, 'act-err');
        return;
      }
      const pr = data.pr || {};
      const label = pr.number ? ('PR #' + pr.number) : 'View pull request';
      setStatus(box, 'PR pending \u00b7', 'act-pending', pr.url ? { url: pr.url, label } : null);
    } catch {
      delete box.dataset.pending;
      setDisabled(box, false);
      setStatus(box, 'Network error while opening pull request.', 'act-err');
    }
  }

  function closeDialog(restoreFocus) {
    const trigger = pendingDrop ? pendingDrop.trigger : null;
    pendingDrop = null;
    if (dialog && dialog.open) dialog.close();
    if (restoreFocus && trigger && typeof trigger.focus === 'function') trigger.focus();
  }

  if (dialog) {
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      closeDialog(true);
    });
    dialog.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab' || !dialog.open) return;
      const focusable = [...dialog.querySelectorAll('button:not([disabled])')];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });
    if (dlgCancel) dlgCancel.addEventListener('click', () => closeDialog(true));
    if (dlgConfirm) dlgConfirm.addEventListener('click', () => {
      const target = pendingDrop;
      closeDialog(true);
      if (target) runAction(target.box, 'drop');
    });
  }

  main.addEventListener('click', (e) => {
    const btn = e.target.closest('button.act[data-action]');
    if (!btn || btn.disabled) return;
    const box = btn.closest('[data-id]');
    if (!box || box.dataset.pending === 'true') return;
    const action = btn.dataset.action;
    if (action === 'drop' && dialog && typeof dialog.showModal === 'function') {
      pendingDrop = { box, trigger: btn };
      if (dlgDesc) dlgDesc.textContent = 'Open a pull request to drop ' + box.dataset.id + ' (' + (box.dataset.title || '') + ')? It stays in history as dropped.';
      dialog.showModal();
      if (dlgCancel) dlgCancel.focus();
      return;
    }
    runAction(box, action);
  });
})();
`;


function ownerActionsHtml(it, { isCard = true } = {}) {
  const btns = [];
  if (it.status !== 'accepted' && refusal(it, 'accepted', { role: 'owner' }) === null) {
    btns.push(html`<button type="button" class="act" data-action="accept" aria-label="Accept ${it.id}: ${it.title}">Accept</button>`);
  }
  if (isCard && (columnOf(it.status) === 'Backlog' || columnOf(it.status) === 'Ready')) {
    btns.push(html`<button type="button" class="act" data-action="prioritize" aria-label="Set priority for ${it.id}: ${it.title}">Set priority</button>`);
  }
  if (isCard && it.status !== 'done' && refusal(it, 'done', { role: 'owner' }) === null) {
    btns.push(html`<button type="button" class="act" data-action="done" aria-label="Mark done ${it.id}: ${it.title}">Mark done</button>`);
  }
  if (it.status !== 'dropped' && refusal(it, 'dropped', { role: 'owner' }) === null) {
    btns.push(html`<button type="button" class="act act-danger" data-action="drop" aria-label="Drop ${it.id}: ${it.title}">Drop</button>`);
  }
  if (!btns.length) return '';
  return html`<div class="actions" role="group" aria-label="Actions for ${it.id}: ${it.title}">${btns}</div><p class="act-status" role="status" aria-live="polite" hidden></p>`;
}

const dropDialog = () => html`<dialog id="pm-drop-dialog" class="pm-dialog" aria-labelledby="pm-drop-title" aria-describedby="pm-drop-desc">
  <h2 id="pm-drop-title">Drop item?</h2>
  <p id="pm-drop-desc">Open a pull request to drop this item?</p>
  <div class="dlg-actions">
    <button type="button" class="act" data-dlg-cancel>Cancel</button>
    <button type="button" class="act act-danger act-confirm" data-dlg-confirm>Drop</button>
  </div>
</dialog>`;

const status = (s) => html`<span class="st st-${s}">${LABEL[s] ?? s}</span>`;
function proof({delivery, receipt, pr}) {
  const ids = String(receipt || '').split(',').map(s => s.trim()).filter(id => /^[1-9]\d{0,19}$/.test(id));
  return html`${delivery ? html`<span>${delivery}</span>` : ''}
    ${ids.map(id => html`<a href="https://github.com/DuganLabs/public/actions/runs/${id}">Release ${id}</a>`)}
    ${/^https:\/\/github\.com\/DuganLabs\/public\/pull\/[1-9]\d*$/.test(pr) ? html`<a href="${pr}">PR #${pr.split('/').pop()}</a>` : ''}`;
}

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

function itemLi(it, base, { showStatus = true, owner = '', priority = '', anatomy = false, canWrite = false } = {}) {
  const metaKeys = anatomy ? META_KEYS : ['brief', 'epic', 'horizon', 'milestone', 'roadmap', 'owner', 'lane', 'size', 'source', 'target', 'pr', 'prs', 'meshq', 'why'];
  const meta = metaKeys.filter((k) => it.props[k]).map((k) => (k === 'brief'
    ? html`<span>brief: <a href="${base}/briefs/${it.props.brief}">${it.props.brief}</a></span>`
    : html`<span>${k}: ${it.props[k]}</span>`));
  const open = !['done', 'dropped'].includes(it.status);
  const who = it.props.owner || owner;
  const anatomyMeta = anatomy
    ? html`<span class="epic">Epic ${it.props.epic || 'none'}</span>${priChip(priority)}<span class="owner">Owner ${who || 'none'}</span>`
    : '';
  const actions = canWrite && anatomy ? ownerActionsHtml(it, { isCard: true }) : '';
  return html`<li class="item" data-id="${it.id}" data-title="${it.title}" data-status="${it.status}" data-open="${String(open)}">
  <span class="id">${it.id}</span><span><span class="t">${it.title}</span>${showStatus ? html` ${status(it.status)}` : ''}</span>
  ${anatomy || meta.length ? html`<span class="meta">${anatomyMeta}${meta}${it.props.delivery ? proof({...it.props,pr:null}) : ''}</span>` : ''}${actions}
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

function boardDocument(c, {nonce, email, home, logout, title, path, body, navigation, actionsUrl, scripts, portfolio=false}) {
  const style=html`<style nonce="${nonce}">${raw(PM_CSS)}${portfolio ? raw(PORTFOLIO_CSS) : ''}</style>`;
  if (navigation?.length) return ownerPage(c, {
    nonce, email, paths:{hub:home,logout}, title, path, mainClass:'pm', actionsUrl, scripts,
    navigation, content:html`${style}${body}`,
  });
  return layout(c, { title: title+' · '+c.name, description:'Private product boards.', nonce, path, noindex:true, scripts,
    body:html`<div class="app">${bar(c,email,{home,logout})}${style}<main id="main" tabindex="-1" class="wrap page pm"${actionsUrl ? html` data-actions-url="${actionsUrl}"` : ''}>${body}</main></div>` });
}

function board(pm, base, { canWrite = false } = {}) {
  if (!pm.project.backlog.length) {
    return html`<p class="empty">This app has no cards yet. <a href="${PORTFOLIO}">Open the portfolio</a>.</p>`;
  }
  const COLUMN_OWNER = { Backlog: 'TPM', Ready: 'TPM', 'In Progress': 'SEM', Blocked: 'SEM', Review: 'SEM', Done: 'SEM', Dropped: 'TPM' };
  const columns = COLUMNS.map(([col, states]) => {
    const cards = pm.project.backlog.filter((x) => states.includes(x.status));
    const owner = COLUMN_OWNER[col];
    return {
      headingId: 'col-' + col.replace(/\s/g, ''), title: col, count: cards.length, owner,
      content: cards.length
        ? html`<ul class="items">${cards.map((it) => itemLi(it, base, { owner, priority: priorityOf(it, pm), anatomy: true, canWrite }))}</ul>`
        : html`<p class="empty">Empty</p>`,
    };
  });
  return bnKanban({ id: 'board', columns });
}

/** Full HTML for /pm. `c` is the site's content (withBrand applied). */
export function pmPage(c, pm, { nonce, email = '', base = '/pm', home = '/', logout = '/logout', navigation, canWrite = false }) {
  const sum = summary(pm);
  const openBriefs = (pm.briefs ?? []).filter((b) => !['done', 'dropped'].includes(b.status)).length;
  const body = html`
  <h1>Product board</h1>
  <p class="sub">The TPM plans Backlog and Ready. The SEM tracks delivery. Active includes Ready, In Progress and Review.</p>
  <p class="vision">${pm.product.vision}</p>
  ${sourceLine(pm.snapshot)}
  <dl class="stats" data-layout="paired" aria-label="Board">
    ${metrics(sum.open, sum.active, sum.columns)}
    <div class="stat"><dt>Open briefs</dt><dd>${openBriefs}</dd></div>
  </dl>
  <h2 id="board-h">Board</h2>
  ${pm.project.backlog.length ? html`<pm-filter for="board" role="group" aria-labelledby="board-h" hidden>
    <button type="button" data-show="all" aria-pressed="true">Everything</button>
    <button type="button" data-show="open" aria-pressed="false">Open work</button>
  </pm-filter><p id="board-live" class="sr-only" role="status" aria-live="polite"></p>` : ''}
  ${board(pm, base, { canWrite })}
  <h2>Feature briefs</h2>
  ${(pm.briefs ?? []).length ? html`<ul class="items">${pm.briefs.map((b) => {
    const p = acProgress(b);
    const acts = canWrite ? ownerActionsHtml(b, { isCard: false }) : '';
    return html`<li class="item" data-id="${b.id}" data-title="${b.title}" data-status="${b.status}"><span class="id">${b.id}</span><span><a class="t" href="${base}/briefs/${b.id}">${b.title}</a> ${status(b.status)}</span><span class="meta"><span>acceptance: ${p.done}/${p.total}</span>${briefCardIds(b).length ? html`<span>cards: ${briefCardIds(b).join(', ')}</span>` : ''}${b.props.epic ? html`<span>epic: ${b.props.epic}</span>` : ''}</span>${acts}</li>`;
  })}</ul>` : html`<p class="empty">No briefs yet. The TPM agent writes them from the template.</p>`}
  ${pm.project.milestones.length ? html`<h2>Milestones</h2>${list(pm.project.milestones, '', base)}` : ''}
  <h2>Roadmap</h2>
  ${list(pm.product.roadmap, 'No roadmap items yet.', base)}
  <h2>Personas</h2>
  ${pm.product.personas.length ? html`<div class="grid">${pm.product.personas.map((p) => html`<div class="pcard"><b>${p.name}</b><p>${p.need}</p></div>`)}</div>` : html`<p class="empty">No personas yet.</p>`}
  <h2>Metrics</h2>
  ${list(pm.product.metrics, 'No metrics yet.', base)}
  <p class="src">Source of truth: <code>apps/${pm.app}/pm/cards/</code>, <code>apps/${pm.app}/pm/briefs/</code> and <code>apps/${pm.app}/pm/product.md</code> in DuganLabs/public, rolled up in the generated root <code>BOARD.md</code>. JSON: <a href="${base}.json">${base}.json</a>.</p>
${canWrite ? dropDialog() : ''}`;
  const scripts = canWrite
    ? `<script nonce="${nonce}">${PM_FILTER_JS}${PM_ACTIONS_JS}</script>`
    : `<script nonce="${nonce}">${PM_FILTER_JS}</script>`;
  return boardDocument(c,{nonce,email,home,logout,title:'Board',path:base,body,navigation,actionsUrl:canWrite && base+'/actions',scripts});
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

export function briefPage(c, pm, brief, { nonce, email = '', base = '/pm', home = '/', logout = '/logout', navigation, canWrite = false }) {
  const p = acProgress(brief);
  const meta = Object.entries(brief.props).filter(([, v]) => v);
  const briefActs = canWrite ? ownerActionsHtml(brief, { isCard: false }) : '';
  const body = html`
  <a class="back" href="${base}">← Product board</a>
  <article class="brief">
  <h1>${brief.id} · ${brief.title}</h1>
  <p class="sub">${status(brief.status)} · acceptance ${p.done}/${p.total}</p>
  ${briefActs ? html`<div class="brief-actions" data-id="${brief.id}" data-title="${brief.title}" data-status="${brief.status}">${briefActs}</div>` : ''}
  ${meta.length ? html`<dl class="stats">${meta.map(([k, v]) => html`<div class="stat"><dt>${k}</dt><dd class="metav">${inline(v)}</dd></div>`)}</dl>` : ''}
  ${brief.sections.map((s) => html`<h2>${s.name}</h2>${s.text ? mdBlock(s.text) : html`<p class="empty">None.</p>`}`)}
  </article>
  <p class="src">Source: <code>apps/${pm.app}/pm/briefs/${brief.file}</code></p>
${canWrite ? dropDialog() : ''}`;
  return boardDocument(c,{nonce,email,home,logout,title:brief.id,path:base+'/briefs/'+brief.id,body,navigation,actionsUrl:canWrite && base+'/actions',
    ...(canWrite ? { scripts: `<script nonce="${nonce}">${PM_ACTIONS_JS}</script>` } : {}),
  });
}

// ---- Portfolio (F5, duganlabs T7): private.duganlabs.com/pm, every app on one page. Server-rendered, no script. ----
export const PORTFOLIO_CSS = String.raw`
.pm .tiles{list-style:none;margin:0;padding:0;display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))}
.pm .tile{background:var(--bn-surface,var(--surface));border:1px solid var(--line);border-radius:var(--radius);padding:16px 18px;box-shadow:var(--shadow);min-inline-size:0;overflow-wrap:anywhere}
.pm .tile h3{display:flex;align-items:center;gap:10px;margin:0;font-size:1.0625rem}
.pm .tile h3 a{display:inline-flex;align-items:center;gap:10px;min-height:44px;color:inherit}
.pm .tile .meta{display:flex;flex-wrap:wrap;gap:4px 12px;margin:2px 0 0;color:var(--muted);font-size:.8125rem}
.pm .counts{display:grid;grid-template-columns:repeat(auto-fit,minmax(64px,1fr));gap:8px;margin:12px 0 0}
.pm .counts div{border:1px solid var(--line);border-radius:10px;padding:6px 8px;min-inline-size:0}
.pm .counts dt{font-size:.75rem;color:var(--muted)}
.pm .counts dd{margin:0;font-size:1.125rem;font-weight:700;font-variant-numeric:tabular-nums}
.pm .tile details{margin-top:12px}
.pm .tile summary{cursor:pointer;min-height:44px;display:flex;align-items:center;font-weight:600;font-size:.875rem}
.pm .tile .items{margin-top:4px}
.pm .tile-err{margin:12px 0 0;padding:10px 12px;border:1px solid var(--err);border-radius:10px;color:var(--err);font-weight:600}
.pm .updated{color:var(--muted);font-size:.875rem;margin:8px 0 0}
`;

const PT_TIME = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', dateStyle: 'medium', timeStyle: 'short' });
const ptTime = (iso) => PT_TIME.format(new Date(iso)).replace(/\s/g, ' ') + ' PT';

const tileMark = (row) => {
  const mc = { name: row.name, brand: { mark: row.mark } };
  return hasMark(mc) ? raw(`<span class="mark mark-svg" aria-hidden="true">${inlineMark(mc)}</span>`) : html`<span class="mark" aria-hidden="true">${monogram(mc)}</span>`;
};

function sourceLine(snapshot) {
  return snapshot
    ? html`<p class="sub">Board source <a href="https://github.com/DuganLabs/public/commit/${snapshot.revision}">${snapshot.revision.slice(0,8)}</a> · <time datetime="${snapshot.at}">${ptTime(snapshot.at)}</time></p>`
    : html`<p class="sub">Board source time unavailable.</p>`;
}

function metrics(open, active, columns) {
  return html`<div class="stat"><dt>Unresolved</dt><dd>${open}</dd></div>
    <div class="stat"><dt>Active</dt><dd>${active}</dd></div>
    <div class="stat"><dt>Blocked</dt><dd>${columns.Blocked}</dd></div>
    <div class="stat"><dt>Done</dt><dd>${columns.Done}</dd></div>
    <div class="stat"><dt>Dropped</dt><dd>${columns.Dropped}</dd></div>`;
}

function workItem(w) {
  return html`<li class="item" data-status="${w.status}"><span class="id">${w.id}</span><span><span class="t">${w.title}</span> ${status(w.status)}</span><span class="meta">${priChip(w.priority)}${w.brief ? html`<span>brief: ${w.brief}</span>` : ''}${w.epic ? html`<span>epic: ${w.epic}</span>` : ''}${proof(w)}</span></li>`;
}

function appTile(row) {
  const head = html`<h3><a href="${row.href}">${tileMark(row)}<span>${row.name}</span></a></h3>
  <p class="meta"><span>${row.domain}</span>${row.error ? '' : html`<span>Highest open priority: ${row.openPriority || 'none'}</span>`}</p>`;
  if (row.error) return html`<li class="tile" data-app="${row.app}">${head}<p class="tile-err" role="alert">${row.error}</p></li>`;
  return html`<li class="tile" data-app="${row.app}">${head}
  <dl class="counts" aria-label="${row.name} cards by column">${Object.entries({ ...row.columns, Total:row.open+row.columns.Done+row.columns.Dropped }).map(([col, n]) => html`<div><dt>${col}</dt><dd>${n}</dd></div>`)}</dl>
  <p class="meta"><span>${row.active} active</span><span>${row.openBriefs} of ${row.briefs.length} briefs open</span></p>
  ${row.work.length ? bnAccordion({
    summary: html`Open work (${row.work.length})<span class="sr-only"> · ${row.name}</span>`,
    content: html`<ul class="items">${row.work.map(workItem)}</ul>`,
  }) : html`<p class="meta"><span>No unresolved cards.</span></p>`}
  ${row.openBriefs ? bnAccordion({
    summary: html`Open briefs (${row.openBriefs})<span class="sr-only"> · ${row.name}</span>`,
    content: html`<ul class="items">${row.briefs.filter(unresolved).map(b => html`<li class="item"><span class="id">${b.id}</span><span><a href="${row.href}/briefs/${b.id}">${b.title}</a> ${status(b.status)}</span><span class="meta">${b.acceptance.done} of ${b.acceptance.total} criteria met</span></li>`)}</ul>`,
  }) : ''}</li>`;
}

function epicItem(e) {
  return html`<li class="item"><span class="id">${e.id}</span><span><span class="t">${e.title}</span> ${status(e.status)}</span><span class="meta">${priChip(e.priority)}<span>apps: ${e.apps || 'none'}</span><span>${e.cards.done} done · ${e.cards.dropped} dropped · ${e.cards.open} unresolved</span><span>${e.openBriefs} of ${e.briefs.length} briefs open</span>${e.status === 'done' && e.openBriefs ? html`<span>Epic closed with brief acceptance outstanding</span>` : ''}</span></li>`;
}

/** Full HTML for the portfolio. model is buildPortfolio(); c is the host site's content (withBrand applied). */
export function portfolioPage(c, model, { nonce, navigation, email = '', home = '/', logout = '/logout' }) {
  const own = model.apps.find((a) => a.app === model.own && !a.error);
  const t = model.totals;
  const body = html`
  <h1>${navigation?.length?'PM Boards':'Portfolio'}</h1>
  <p class="sub">${t.apps} app boards. Open a product for its cards and acceptance criteria.</p>
  ${sourceLine(model.snapshot)}
  ${model.receipt ? html`<p class="updated">Last verified tenant release <a href="https://github.com/DuganLabs/public/actions/runs/${model.receipt.promotion}">${model.receipt.source.slice(0,8)}</a> · <time datetime="${model.receipt.recordedAt}">${ptTime(model.receipt.recordedAt)}</time>${model.snapshot && model.snapshot.revision !== model.receipt.source ? ' · Different source revisions' : ''}</p>` : html`<p class="updated">Tenant release receipt unavailable.</p>`}
  ${t.failed ? html`<p role="alert">${t.failed} boards unavailable. Totals exclude them.</p>` : ''}
  <dl class="stats" data-layout="paired" aria-label="Portfolio totals">
    ${metrics(t.open, t.active, t)}
    <div class="stat"><dt>Open briefs</dt><dd>${t.openBriefs}</dd></div>
  </dl>
  <h2 id="apps-h">Apps</h2>
  <p class="sub">Open work includes backlog, active and blocked cards. Active covers Ready, In Progress and Review. Release and acceptance have separate checks.</p>
  <ul class="tiles" aria-labelledby="apps-h">${model.apps.map(appTile)}</ul>
  <h2 id="epics-h">Epics</h2>
  ${model.epics.length ? html`<ul class="items" aria-labelledby="epics-h">${model.epics.map(epicItem)}</ul>` : html`<p class="empty">No epics yet.</p>`}
  <h2 id="own-h">DuganLabs board and briefs</h2>
  ${own ? html`<p><a href="/pm/${own.app}">DuganLabs board</a> · <a href="/pm/${own.app}.json">board JSON</a></p>
  <ul class="items" aria-labelledby="own-h">${own.briefs.map((b) => html`<li class="item"><span class="id">${b.id}</span><span><a class="t" href="/pm/${own.app}/briefs/${b.id}">${b.title}</a> ${status(b.status)}</span><span class="meta"><span>acceptance: ${b.acceptance.done}/${b.acceptance.total}</span>${b.epic ? html`<span>epic: ${b.epic}</span>` : ''}</span></li>`)}</ul>` : html`<p class="empty">The DuganLabs board could not be read.</p>`}
  <p class="src">Source of truth: every <code>apps/&lt;app&gt;/pm/cards/</code> and <code>pm/EPICS.md</code> in DuganLabs/public, rolled up in the generated root <code>BOARD.md</code>. JSON: <a href="/pm.json">/pm.json</a>.</p>
`;
  return boardDocument(c,{nonce,email,home,logout,title:'PM Boards',path:'/pm',body,navigation,portfolio:true});
}
