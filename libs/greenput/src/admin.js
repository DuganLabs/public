// private.greenput.com/admin (greenput T30 / brief F6).
// Owner-only platform admin console operating the existing greenput-api /api/admin/*
// endpoints behind the shared BaseNative passkey gate.
//
// Security invariants:
//   - Never served on the apex (greenput.com); private.greenput.com only.
//   - Signed-out GET redirects 302 to /login?next=%2Fadmin; non-GET returns 403.
//   - svc-test-owner (role: 'reader') is strictly read-only (GET/HEAD only, zero write UI).
//   - Unknown / missing roles fail closed (403).
//   - Strict nonce CSP (zero inline styles), noindex, Cache-Control: private, no-store.
import { layout, monogram } from '@duganlabs/basenative/render';
import { html, raw } from '@duganlabs/basenative/escape';
import { withBrand } from '@duganlabs/basenative/brand';
import { hasMark, inlineMark } from '@duganlabs/basenative/logo';
import { isPrivateHost, requireOwner } from '@duganlabs/basenative';

export const ADMIN_PATH = '/admin';
export const ADMIN_LINK = {
  href: ADMIN_PATH,
  icon: 'shield',
  title: 'Admin',
  text: 'Metrics, workspaces, users, activity and flags',
};

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

const SECURITY = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'cross-origin-opener-policy': 'same-origin',
  'cache-control': 'private, no-store',
  'x-robots-tag': 'noindex, nofollow',
};

const nonceOf = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));

export function resolveAdminApiOrigin(hostname, env = {}) {
  if (typeof env.GREENPUT_API_URL === 'string' && /^https?:\/\//.test(env.GREENPUT_API_URL)) {
    return env.GREENPUT_API_URL.replace(/\/+$/, '');
  }
  if (hostname === 'private.greenput.com') return 'https://api.greenput.com';
  if (hostname.endsWith('.greenput.site') || hostname.endsWith('.workers.dev')) return 'https://api.greenput.site';
  return 'https://api.greenput.com';
}

export const ADMIN_CSS = String.raw`
.gp-admin{min-inline-size:0}
.gp-admin h1{overflow-wrap:anywhere}
.gp-admin h2{font-size:1.125rem;letter-spacing:-.01em;margin:32px 0 12px}
.gp-admin section{scroll-margin-top:72px;min-inline-size:0}
.gp-admin .sec-nav{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0 20px}
.gp-admin .sec-nav a{display:inline-flex;align-items:center;min-height:44px;padding:0 14px;border-radius:999px;border:1px solid var(--bn-border,var(--control-border));background:var(--bn-surface,var(--surface));color:var(--bn-fg,var(--fg));text-decoration:none;font-size:.875rem;font-weight:600}
.gp-admin .sec-nav a:focus-visible,.gp-admin .btn:focus-visible,.gp-admin input:focus-visible,.gp-admin .table-wrap:focus-visible{outline:2px solid var(--bn-accent,var(--accent));outline-offset:2px;scroll-margin-top:72px}
.gp-admin .panel-box{background:var(--bn-surface,var(--surface));border:1px solid var(--line);border-radius:var(--radius);padding:16px 18px;box-shadow:var(--shadow);margin:0 0 20px;min-inline-size:0}
.gp-admin .auth-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px}
.gp-admin .auth-actions{display:flex;flex-wrap:wrap;gap:8px}
.gp-admin .btn{font:inherit;font-size:.875rem;font-weight:600;min-height:44px;min-width:44px;padding:0 14px;border-radius:10px;border:1px solid var(--bn-border,var(--control-border));background:var(--bn-surface,var(--surface));color:var(--bn-fg,var(--fg));cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px}
.gp-admin .btn:disabled{opacity:.6;cursor:not-allowed}
.gp-admin .btn-primary{background:var(--bn-accent,var(--accent));color:var(--bn-accent-ink,var(--accent-ink));border-color:var(--bn-accent,var(--accent))}
.gp-admin .btn-danger{color:var(--err);border-color:var(--err)}
.gp-admin .btn-confirm{border-width:2px;font-weight:700}
.gp-admin .notice,.gp-admin .alert,.gp-admin .empty{margin:12px 0;padding:12px 14px;border-radius:10px;border:1px solid var(--line);background:var(--bn-surface,var(--surface));font-size:.9375rem;overflow-wrap:anywhere}
.gp-admin .alert{border-color:var(--err);color:var(--err);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;font-weight:600}
.gp-admin .ok-msg{border-color:var(--ok);color:var(--ok);font-weight:600}
.gp-admin .muted{color:var(--muted);font-size:.875rem;margin:4px 0 0}
.gp-admin .sec-body{min-height:72px;min-inline-size:0}
.gp-admin .sec-body[aria-busy="true"]{opacity:.75}
.gp-admin .search-bar{display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px;margin:0 0 12px}
.gp-admin .field{display:grid;gap:6px;flex:1 1 220px;min-inline-size:0}
.gp-admin .field label{font-size:.875rem;font-weight:600;color:var(--bn-fg,var(--fg))}
.gp-admin .field input{font:inherit;min-height:44px;padding:0 12px;border-radius:10px;border:1px solid var(--bn-border,var(--control-border));background:var(--bn-surface,var(--surface));color:var(--bn-fg,var(--fg));min-inline-size:0;width:100%}
.gp-admin .table-wrap{overflow-x:auto;border:1px solid var(--line);border-radius:var(--radius);background:var(--bn-surface,var(--surface));max-width:100%}
.gp-admin table{width:100%;border-collapse:collapse;font-size:.875rem}
.gp-admin caption{text-align:start;padding:12px 14px;font-weight:600;color:var(--muted);border-bottom:1px solid var(--line)}
.gp-admin th,.gp-admin td{text-align:start;padding:10px 14px;border-bottom:1px solid var(--line);vertical-align:middle;overflow-wrap:anywhere}
.gp-admin thead th{font-size:.75rem;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);background:var(--bn-bg,var(--bg))}
.gp-admin tbody tr:last-child th,.gp-admin tbody tr:last-child td{border-bottom:none}
.gp-admin .row-acts{display:flex;flex-wrap:wrap;gap:6px}
.gp-admin .pager{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-top:12px}
.gp-admin .pager-info{font-size:.875rem;color:var(--muted);font-variant-numeric:tabular-nums}
.gp-admin .pager-btns{display:flex;flex-wrap:wrap;gap:8px}
.gp-admin .ws-detail{margin-top:14px;padding:14px 16px;border:1px solid var(--line-strong);border-radius:var(--radius);background:var(--bn-surface,var(--surface))}
.gp-admin .flag-list{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.gp-admin .flag-item{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding:14px 16px;border:1px solid var(--line);border-radius:var(--radius);background:var(--bn-surface,var(--surface))}
.gp-admin .flag-info{flex:1 1 260px;min-inline-size:0}
.gp-admin .flag-name{font-weight:700;font-size:.9375rem}
.gp-admin .flag-ctrl{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
.gp-admin .switch-label{display:inline-flex;align-items:center;gap:10px;min-height:44px;cursor:pointer;font-weight:600;font-size:.875rem}
.gp-admin .switch-label input[type="checkbox"]{width:24px;height:24px;accent-color:var(--bn-accent,var(--accent));cursor:pointer}
.gp-admin .state-pill{display:inline-block;padding:2px 10px;border-radius:999px;border:1px solid var(--line-strong);font-size:.75rem;font-weight:700}
.gp-admin .state-on{color:var(--ok);border-color:var(--ok)}
.gp-admin .state-off{color:var(--muted);border-color:var(--line-strong)}
dialog.gp-dialog{max-width:min(440px,calc(100vw - 32px));width:100%;padding:20px;border-radius:var(--radius);border:1px solid var(--line-strong);background:var(--bn-surface,var(--surface));color:var(--bn-fg,var(--fg));box-shadow:var(--shadow)}
dialog.gp-dialog::backdrop{background:color-mix(in srgb,var(--fg) 45%,transparent)}
dialog.gp-dialog h2{margin:0 0 8px;font-size:1.0625rem}
dialog.gp-dialog p{margin:0 0 16px;color:var(--muted);font-size:.9375rem;overflow-wrap:anywhere}
dialog.gp-dialog .dlg-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px}
@media (max-width:640px){
  .gp-admin .table-wrap{border:none;background:transparent;overflow:visible}
  .gp-admin table,.gp-admin thead,.gp-admin tbody,.gp-admin tr,.gp-admin th,.gp-admin td{display:block;width:100%}
  .gp-admin thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  .gp-admin tbody{display:grid;gap:10px}
  .gp-admin tbody tr{border:1px solid var(--line);border-radius:var(--radius);background:var(--bn-surface,var(--surface));padding:8px 12px}
  .gp-admin tbody th,.gp-admin tbody td{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:6px 0;border-bottom:1px solid var(--line)}
  .gp-admin tbody th::before,.gp-admin tbody td::before{content:attr(data-label);font-size:.75rem;font-weight:600;color:var(--muted);flex:0 0 auto}
  .gp-admin tbody td:last-child{border-bottom:none}
}
@media (prefers-reduced-motion:reduce){.gp-admin *,.gp-admin *::before,.gp-admin *::after{transition:none!important;animation:none!important}}
@media (forced-colors:active){.gp-admin .btn:focus-visible,.gp-admin .sec-nav a:focus-visible{outline:2px solid Highlight}}
`;

export const ADMIN_JS = String.raw`
(() => {
  const main = document.querySelector('main.gp-admin[data-api-origin]');
  if (!main) return;
  const API = main.dataset.apiOrigin;
  const CAN_WRITE = main.dataset.canWrite === 'true';

  const authMsg = document.getElementById('admin-auth-msg');
  const authActions = document.getElementById('admin-auth-actions');
  const dialog = document.getElementById('gp-delete-dialog');
  const dlgDesc = document.getElementById('gp-delete-desc');
  const dlgCancel = dialog ? dialog.querySelector('[data-dlg-cancel]') : null;
  const dlgConfirm = dialog ? dialog.querySelector('[data-dlg-confirm]') : null;
  let pendingDelete = null;

  const state = {
    wsPage: 1, wsQuery: '',
    usersPage: 1, usersQuery: '',
    actPage: 1,
  };

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === undefined || v === null || v === false) continue;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = String(v);
        else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v === true ? '' : String(v));
      }
    }
    for (const c of children) {
      if (c === null || c === undefined || c === false) continue;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return node;
  }

  function b64uToBuf(str) {
    const pad = str.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(str.length / 4) * 4, '=');
    const bin = atob(pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }

  function bufToB64u(buf) {
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  async function apiFetch(path, init = {}) {
    const method = (init.method || 'GET').toUpperCase();
    if (!CAN_WRITE && method !== 'GET' && method !== 'HEAD') {
      return { ok: false, status: 403, error: 'Read-only session cannot perform write actions.' };
    }
    try {
      const res = await fetch(API + path, {
        credentials: 'include',
        ...init,
        headers: { accept: 'application/json', ...(init.headers || {}) },
      });
      let json = null;
      try { json = await res.json(); } catch { json = null; }
      if (res.status === 401 || res.status === 403) {
        return { ok: false, status: res.status, authRequired: true, error: 'Admin sign-in required' };
      }
      if (!res.ok) {
        const msg = (json && json.error && (json.error.message || json.error)) || ('Request failed (HTTP ' + res.status + ')');
        return { ok: false, status: res.status, error: typeof msg === 'string' ? msg : ('Request failed (HTTP ' + res.status + ')') };
      }
      return { ok: true, status: res.status, json };
    } catch {
      return { ok: false, status: 0, error: 'Could not reach api.greenput.com.' };
    }
  }

  function renderLoading(box, label) {
    box.setAttribute('aria-busy', 'true');
    box.replaceChildren(el('p', { class: 'notice', role: 'status', 'aria-live': 'polite', text: label }));
  }

  function renderError(box, msg, onRetry) {
    box.setAttribute('aria-busy', 'false');
    const row = el('div', { class: 'alert', role: 'alert', 'aria-live': 'assertive' },
      el('span', { text: msg }),
      el('button', { type: 'button', class: 'btn', text: 'Try again', onclick: onRetry }),
    );
    box.replaceChildren(row);
  }

  function renderEmpty(box, msg) {
    box.setAttribute('aria-busy', 'false');
    box.replaceChildren(el('p', { class: 'empty', text: msg }));
  }

  function renderPager(meta, label, onPage) {
    const total = Number(meta?.total ?? 0);
    const page = Number(meta?.page ?? 1);
    const perPage = Number(meta?.perPage ?? 20) || 20;
    const pages = Math.max(1, Math.ceil(total / perPage));
    return el('nav', { class: 'pager', 'aria-label': label },
      el('span', { class: 'pager-info', 'aria-current': 'page', text: 'Page ' + page + ' of ' + pages + ' (' + total + ' total)' }),
      el('div', { class: 'pager-btns' },
        el('button', { type: 'button', class: 'btn', disabled: page <= 1, text: 'Previous', 'aria-label': 'Previous page of ' + label, onclick: () => onPage(page - 1) }),
        el('button', { type: 'button', class: 'btn', disabled: page >= pages, text: 'Next', 'aria-label': 'Next page of ' + label, onclick: () => onPage(page + 1) }),
      ),
    );
  }

  async function loadMetrics() {
    const box = document.getElementById('metrics-body');
    renderLoading(box, 'Loading metrics\u2026');
    const r = await apiFetch('/api/admin/metrics');
    if (!r.ok) return renderError(box, r.error, loadMetrics);
    box.setAttribute('aria-busy', 'false');
    const d = r.json?.data || {};
    const items = [
      ['Workspaces', String(d.workspaces ?? 0)],
      ['Users', String(d.users ?? 0)],
      ['Leads', String(d.leads ?? 0)],
      ['Jobs', String(d.jobs ?? 0)],
      ['Revenue', '$' + Number(d.revenue ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })],
    ];
    box.replaceChildren(
      el('dl', { class: 'stats', 'aria-label': 'Platform metrics' },
        ...items.map(([k, v]) => el('div', { class: 'stat' }, el('dt', { text: k }), el('dd', { text: v }))),
      ),
    );
  }

  async function openWorkspaceDetail(id, detailBox) {
    renderLoading(detailBox, 'Loading workspace details\u2026');
    const r = await apiFetch('/api/admin/workspaces/' + encodeURIComponent(id));
    if (!r.ok) return renderError(detailBox, r.error, () => openWorkspaceDetail(id, detailBox));
    detailBox.setAttribute('aria-busy', 'false');
    const w = r.json?.data || {};
    const users = Array.isArray(w.users) ? w.users : [];
    detailBox.replaceChildren(
      el('div', { class: 'ws-detail', role: 'region', 'aria-label': 'Workspace details' },
        el('h3', { text: (w.name || id) + ' (' + id + ')' }),
        el('p', { class: 'muted', text: 'Plan: ' + (w.plan || 'default') + ' · Created: ' + (w.created_at || 'unknown') }),
        users.length
          ? el('ul', null, ...users.map((u) => el('li', { text: (u.first_name || '') + ' ' + (u.last_name || '') + ' · ' + (u.email || '') + ' (' + (u.role || 'member') + ')' })))
          : el('p', { class: 'muted', text: 'No users in this workspace.' }),
      ),
    );
  }

  async function loadWorkspaces() {
    const box = document.getElementById('workspaces-body');
    renderLoading(box, 'Loading workspaces\u2026');
    const qs = new URLSearchParams({ page: String(state.wsPage), per_page: '20' });
    if (state.wsQuery) qs.set('q', state.wsQuery);
    const r = await apiFetch('/api/admin/workspaces?' + qs.toString());
    if (!r.ok) return renderError(box, r.error, loadWorkspaces);
    const rows = Array.isArray(r.json?.data) ? r.json.data : [];
    if (!rows.length) return renderEmpty(box, state.wsQuery ? 'No workspaces match that search.' : 'No workspaces found.');
    box.setAttribute('aria-busy', 'false');
    const detailBox = el('div', { id: 'ws-detail-slot' });
    const statusBox = el('p', { id: 'ws-action-status', class: 'notice', role: 'status', 'aria-live': 'polite', hidden: true });
    const table = el('table', null,
      el('caption', { text: 'Workspaces' }),
      el('thead', null, el('tr', null,
        el('th', { scope: 'col', text: 'Workspace' }),
        el('th', { scope: 'col', text: 'Users' }),
        el('th', { scope: 'col', text: 'Leads' }),
        el('th', { scope: 'col', text: 'Jobs' }),
        el('th', { scope: 'col', text: 'Actions' }),
      )),
      el('tbody', null, ...rows.map((w) => {
        const name = w.name || w.id;
        const acts = el('div', { class: 'row-acts' },
          el('button', { type: 'button', class: 'btn', text: 'Details', 'aria-label': 'View details for ' + name, onclick: () => openWorkspaceDetail(w.id, detailBox) }),
          CAN_WRITE ? el('button', {
            type: 'button',
            class: 'btn btn-danger',
            text: 'Delete',
            'aria-label': 'Delete workspace ' + name,
            onclick: (ev) => openDeleteDialog({ id: w.id, name, trigger: ev.currentTarget, statusBox }),
          }) : null,
        );
        return el('tr', null,
          el('th', { scope: 'row', 'data-label': 'Workspace', text: name }),
          el('td', { 'data-label': 'Users', text: String(w.user_count ?? 0) }),
          el('td', { 'data-label': 'Leads', text: String(w.lead_count ?? 0) }),
          el('td', { 'data-label': 'Jobs', text: String(w.job_count ?? 0) }),
          el('td', { 'data-label': 'Actions' }, acts),
        );
      })),
    );
    box.replaceChildren(
      statusBox,
      el('div', { class: 'table-wrap', role: 'region', 'aria-labelledby': 'h-workspaces', tabindex: '0' }, table),
      renderPager(r.json?.meta, 'Workspaces', (p) => { state.wsPage = p; loadWorkspaces(); }),
      detailBox,
    );
  }

  async function loadUsers() {
    const box = document.getElementById('users-body');
    renderLoading(box, 'Loading users\u2026');
    const qs = new URLSearchParams({ page: String(state.usersPage), per_page: '20' });
    if (state.usersQuery) qs.set('q', state.usersQuery);
    const r = await apiFetch('/api/admin/users?' + qs.toString());
    if (!r.ok) return renderError(box, r.error, loadUsers);
    const rows = Array.isArray(r.json?.data) ? r.json.data : [];
    if (!rows.length) return renderEmpty(box, state.usersQuery ? 'No users match that search.' : 'No users found.');
    box.setAttribute('aria-busy', 'false');
    const table = el('table', null,
      el('caption', { text: 'Users' }),
      el('thead', null, el('tr', null,
        el('th', { scope: 'col', text: 'Name' }),
        el('th', { scope: 'col', text: 'Email' }),
        el('th', { scope: 'col', text: 'Role' }),
        el('th', { scope: 'col', text: 'Workspace' }),
      )),
      el('tbody', null, ...rows.map((u) => {
        const fullName = ((u.first_name || '') + ' ' + (u.last_name || '')).trim() || u.id;
        return el('tr', null,
          el('th', { scope: 'row', 'data-label': 'Name', text: fullName }),
          el('td', { 'data-label': 'Email', text: u.email || '' }),
          el('td', { 'data-label': 'Role', text: u.role || '' }),
          el('td', { 'data-label': 'Workspace', text: u.workspace_name || 'None' }),
        );
      })),
    );
    box.replaceChildren(
      el('div', { class: 'table-wrap', role: 'region', 'aria-labelledby': 'h-users', tabindex: '0' }, table),
      renderPager(r.json?.meta, 'Users', (p) => { state.usersPage = p; loadUsers(); }),
    );
  }

  async function loadActivity() {
    const box = document.getElementById('activity-body');
    renderLoading(box, 'Loading activity\u2026');
    const qs = new URLSearchParams({ page: String(state.actPage), per_page: '20' });
    const r = await apiFetch('/api/admin/activity?' + qs.toString());
    if (!r.ok) return renderError(box, r.error, loadActivity);
    const rows = Array.isArray(r.json?.data) ? r.json.data : [];
    if (!rows.length) return renderEmpty(box, 'No recent activity recorded.');
    box.setAttribute('aria-busy', 'false');
    const table = el('table', null,
      el('caption', { text: 'Recent activity' }),
      el('thead', null, el('tr', null,
        el('th', { scope: 'col', text: 'Action' }),
        el('th', { scope: 'col', text: 'Workspace' }),
        el('th', { scope: 'col', text: 'Actor' }),
        el('th', { scope: 'col', text: 'When' }),
      )),
      el('tbody', null, ...rows.map((a) => {
        const actor = ((a.first_name || '') + ' ' + (a.last_name || '')).trim() || a.user_id || 'System';
        return el('tr', null,
          el('th', { scope: 'row', 'data-label': 'Action', text: a.action || a.type || a.id || 'Event' }),
          el('td', { 'data-label': 'Workspace', text: a.workspace_name || 'None' }),
          el('td', { 'data-label': 'Actor', text: actor }),
          el('td', { 'data-label': 'When', text: a.created_at || '' }),
        );
      })),
    );
    box.replaceChildren(
      el('div', { class: 'table-wrap', role: 'region', 'aria-labelledby': 'h-activity', tabindex: '0' }, table),
      renderPager(r.json?.meta, 'Activity', (p) => { state.actPage = p; loadActivity(); }),
    );
  }

  async function patchFlag(name, enabled, statusEl, reload) {
    const r = await apiFetch('/api/admin/feature-flags/' + encodeURIComponent(name), {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    if (!r.ok) {
      statusEl.hidden = false;
      statusEl.className = 'alert';
      statusEl.setAttribute('role', 'alert');
      statusEl.replaceChildren(el('span', { text: r.error }));
      await reload();
      return;
    }
    statusEl.hidden = false;
    statusEl.className = 'notice ok-msg';
    statusEl.setAttribute('role', 'status');
    statusEl.replaceChildren(
      el('span', { text: name + ' is now ' + (enabled ? 'On' : 'Off') + '. ' }),
      el('button', { type: 'button', class: 'btn', text: 'Undo', onclick: () => patchFlag(name, !enabled, statusEl, reload) }),
    );
    await reload();
  }

  async function loadFlags() {
    const box = document.getElementById('flags-body');
    renderLoading(box, 'Loading feature flags\u2026');
    const r = await apiFetch('/api/admin/feature-flags');
    if (!r.ok) return renderError(box, r.error, loadFlags);
    const flags = Array.isArray(r.json?.data) ? r.json.data : [];
    if (!flags.length) return renderEmpty(box, 'No feature flags are defined.');
    box.setAttribute('aria-busy', 'false');
    const statusEl = el('div', { class: 'notice', role: 'status', 'aria-live': 'polite', hidden: true });
    const list = el('ul', { class: 'flag-list' }, ...flags.map((f) => {
      const id = 'flag-' + f.name;
      const pill = el('span', { class: 'state-pill ' + (f.enabled ? 'state-on' : 'state-off'), text: f.enabled ? 'On' : 'Off' });
      const ctrl = CAN_WRITE
        ? el('div', { class: 'flag-ctrl' },
            pill,
            el('label', { class: 'switch-label', for: id },
              el('input', {
                id,
                type: 'checkbox',
                role: 'switch',
                checked: Boolean(f.enabled),
                onchange: (ev) => patchFlag(f.name, Boolean(ev.target.checked), statusEl, loadFlags),
              }),
              el('span', { text: f.enabled ? 'Turn off' : 'Turn on' }),
            ),
          )
        : el('div', { class: 'flag-ctrl' }, pill);
      return el('li', { class: 'flag-item' },
        el('div', { class: 'flag-info' },
          el('div', { class: 'flag-name', text: f.name }),
          el('p', { class: 'muted', text: f.description || 'No description.' }),
        ),
        ctrl,
      );
    }));
    box.replaceChildren(statusEl, list);
  }

  function closeDeleteDialog(restoreFocus) {
    const trigger = pendingDelete ? pendingDelete.trigger : null;
    pendingDelete = null;
    if (dialog && dialog.open) dialog.close();
    if (restoreFocus && trigger && typeof trigger.focus === 'function') trigger.focus();
  }

  function openDeleteDialog(target) {
    if (!dialog || typeof dialog.showModal !== 'function') return;
    pendingDelete = target;
    if (dlgDesc) dlgDesc.textContent = 'Permanently delete workspace "' + target.name + '" (' + target.id + ')? This cannot be undone.';
    dialog.showModal();
    if (dlgCancel) dlgCancel.focus();
  }

  if (dialog) {
    dialog.addEventListener('cancel', (e) => { e.preventDefault(); closeDeleteDialog(true); });
    dialog.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab' || !dialog.open) return;
      const focusable = [...dialog.querySelectorAll('button:not([disabled])')];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    if (dlgCancel) dlgCancel.addEventListener('click', () => closeDeleteDialog(true));
    if (dlgConfirm) dlgConfirm.addEventListener('click', async () => {
      const target = pendingDelete;
      closeDeleteDialog(true);
      if (!target) return;
      const r = await apiFetch('/api/admin/workspaces/' + encodeURIComponent(target.id), { method: 'DELETE' });
      if (!r.ok) {
        target.statusBox.hidden = false;
        target.statusBox.className = 'alert';
        target.statusBox.setAttribute('role', 'alert');
        target.statusBox.textContent = r.error;
        return;
      }
      target.statusBox.hidden = false;
      target.statusBox.className = 'notice ok-msg';
      target.statusBox.setAttribute('role', 'status');
      target.statusBox.textContent = 'Deleted workspace ' + target.name + '.';
      await Promise.all([loadMetrics(), loadWorkspaces()]);
    });
  }

  async function adminPasskeySignIn(btn) {
    if (!window.PublicKeyCredential || !navigator.credentials) {
      authMsg.textContent = 'Passkeys are not supported in this browser.';
      return;
    }
    btn.disabled = true;
    authMsg.textContent = 'Waiting for admin passkey\u2026';
    const optRes = await apiFetch('/api/admin/auth/webauthn/login/options', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (!optRes.ok) {
      btn.disabled = false;
      authMsg.textContent = optRes.error + ' Try again.';
      return;
    }
    try {
      const opts = optRes.json?.data || optRes.json;
      const pub = {
        ...opts,
        challenge: b64uToBuf(opts.challenge),
        allowCredentials: (opts.allowCredentials || []).map((c) => ({ ...c, id: b64uToBuf(c.id) })),
      };
      const cred = await navigator.credentials.get({ publicKey: pub });
      const payload = {
        id: cred.id,
        rawId: bufToB64u(cred.rawId),
        type: cred.type,
        response: {
          clientDataJSON: bufToB64u(cred.response.clientDataJSON),
          authenticatorData: bufToB64u(cred.response.authenticatorData),
          signature: bufToB64u(cred.response.signature),
          userHandle: cred.response.userHandle ? bufToB64u(cred.response.userHandle) : undefined,
        },
      };
      const verRes = await apiFetch('/api/admin/auth/webauthn/login/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!verRes.ok) {
        btn.disabled = false;
        authMsg.textContent = verRes.error + ' Try again.';
        return;
      }
      authMsg.textContent = 'Signed in to GreenPut Admin.';
      await initSession();
    } catch {
      btn.disabled = false;
      authMsg.textContent = 'Admin passkey sign-in cancelled or failed. Try again.';
    }
  }

  async function adminLogout() {
    await apiFetch('/api/admin/auth/logout', { method: 'POST' });
    authMsg.textContent = 'Signed out of GreenPut Admin.';
    await initSession();
  }

  async function loadAllSections() {
    await Promise.all([loadMetrics(), loadWorkspaces(), loadUsers(), loadActivity(), loadFlags()]);
  }

  async function initSession() {
    authActions.replaceChildren();
    const me = await apiFetch('/api/admin/auth/me');
    if (me.ok && me.json?.data?.user) {
      const u = me.json.data.user;
      authMsg.textContent = 'Admin API session active (' + (u.email || 'admin') + ').';
      if (CAN_WRITE) {
        authActions.appendChild(el('button', { type: 'button', class: 'btn', text: 'Sign out admin', onclick: adminLogout }));
      }
      await loadAllSections();
      return;
    }
    authMsg.textContent = CAN_WRITE
      ? 'Admin sign-in required to load GreenPut API data.'
      : 'Admin sign-in required (read-only preview session cannot sign in or mutate data).';
    if (CAN_WRITE) {
      const signInBtn = el('button', { type: 'button', class: 'btn btn-primary', text: 'Sign in with admin passkey' });
      signInBtn.addEventListener('click', () => adminPasskeySignIn(signInBtn));
      authActions.appendChild(signInBtn);
    }
    await loadAllSections();
  }

  const wsForm = document.getElementById('ws-search-form');
  if (wsForm) wsForm.addEventListener('submit', (e) => {
    e.preventDefault();
    state.wsQuery = (document.getElementById('ws-q')?.value || '').trim();
    state.wsPage = 1;
    loadWorkspaces();
  });

  const usrForm = document.getElementById('usr-search-form');
  if (usrForm) usrForm.addEventListener('submit', (e) => {
    e.preventDefault();
    state.usersQuery = (document.getElementById('usr-q')?.value || '').trim();
    state.usersPage = 1;
    loadUsers();
  });

  initSession();
})();
`;

const brandEl = (c) => (hasMark(c)
  ? raw(`<span class="mark mark-svg" aria-hidden="true">${inlineMark(c)}</span>`)
  : html`<span class="mark" aria-hidden="true">${monogram(c)}</span>`);

export function adminPage(content, { nonce, email = '', role = 'reader', apiOrigin = 'https://api.greenput.com', home = '/', logout = '/logout' }) {
  const c = withBrand(content);
  const canWrite = role === 'owner';
  const body = html`<div class="app">
<header class="bar"><div class="wrap">
  <a class="brand" href="${home}">${brandEl(c)}<span>${c.name}</span><span class="pill">Private</span></a>
  <div class="who">${email ? html`<span>${email}</span>` : ''}<a href="${home}">Hub</a><a href="${logout}">Sign out</a></div>
</div></header>
<style nonce="${nonce}">${raw(ADMIN_CSS)}</style>
<main id="main" tabindex="-1" class="wrap page gp-admin" data-api-origin="${apiOrigin}" data-can-write="${String(canWrite)}">
  <h1>Admin</h1>
  <p class="sub">Platform admin for GreenPut via <code>${apiOrigin}/api/admin/*</code>. Owner passkey gate and admin API session stay separate.</p>
  <noscript><p class="notice" role="status">JavaScript is required to load live admin data from api.greenput.com. Enable scripts to sign in with your admin passkey.</p></noscript>
  <nav class="sec-nav" aria-label="Admin sections">
    <a href="#sec-metrics">Metrics</a>
    <a href="#sec-workspaces">Workspaces</a>
    <a href="#sec-users">Users</a>
    <a href="#sec-activity">Activity</a>
    <a href="#sec-flags">Flags</a>
  </nav>
  <div class="panel-box" role="region" aria-label="Admin API session">
    <div class="auth-row">
      <p id="admin-auth-msg" role="status" aria-live="polite">Checking admin API session…</p>
      <div id="admin-auth-actions" class="auth-actions"></div>
    </div>
  </div>
  <section id="sec-metrics" aria-labelledby="h-metrics">
    <h2 id="h-metrics">Metrics</h2>
    <div id="metrics-body" class="sec-body"></div>
  </section>
  <section id="sec-workspaces" aria-labelledby="h-workspaces">
    <h2 id="h-workspaces">Workspaces</h2>
    <form id="ws-search-form" class="search-bar" role="search" aria-label="Search workspaces">
      <div class="field"><label for="ws-q">Search workspaces</label><input id="ws-q" name="q" type="search" autocomplete="off" placeholder="Name or email"></div>
      <button type="submit" class="btn">Search</button>
    </form>
    <div id="workspaces-body" class="sec-body"></div>
  </section>
  <section id="sec-users" aria-labelledby="h-users">
    <h2 id="h-users">Users</h2>
    <form id="usr-search-form" class="search-bar" role="search" aria-label="Search users">
      <div class="field"><label for="usr-q">Search users</label><input id="usr-q" name="q" type="search" autocomplete="off" placeholder="Name or email"></div>
      <button type="submit" class="btn">Search</button>
    </form>
    <div id="users-body" class="sec-body"></div>
  </section>
  <section id="sec-activity" aria-labelledby="h-activity">
    <h2 id="h-activity">Activity</h2>
    <div id="activity-body" class="sec-body"></div>
  </section>
  <section id="sec-flags" aria-labelledby="h-flags">
    <h2 id="h-flags">Flags</h2>
    <div id="flags-body" class="sec-body"></div>
  </section>
  ${canWrite ? html`<dialog id="gp-delete-dialog" class="gp-dialog" aria-labelledby="gp-delete-title" aria-describedby="gp-delete-desc">
    <h2 id="gp-delete-title">Delete workspace?</h2>
    <p id="gp-delete-desc">Permanently delete this workspace?</p>
    <div class="dlg-actions">
      <button type="button" class="btn" data-dlg-cancel>Cancel</button>
      <button type="button" class="btn btn-danger btn-confirm" data-dlg-confirm>Delete workspace</button>
    </div>
  </dialog>` : ''}
</main></div>`;

  return layout(c, {
    title: `Admin · ${c.name}`,
    description: c.brand?.description || 'Private GreenPut platform admin.',
    nonce,
    body,
    path: ADMIN_PATH,
    noindex: true,
    scripts: `<script nonce="${nonce}">${ADMIN_JS}</script>`,
  });
}

/**
 * Route handler for private.greenput.com/admin behind requireOwner.
 * Returns a Response if the request targets /admin on the private host, or null otherwise.
 */
export async function adminRoute(request, env, { content, login = '/login', home = '/', logout = '/logout' }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  if (path !== ADMIN_PATH) return null;
  const onPrivate = isPrivateHost(url.hostname, content.domain, env) || LOCAL_HOSTS.has(url.hostname);
  if (!onPrivate) return null;

  const who = await requireOwner(request, env);
  if (who.deny) {
    const nav = request.method === 'GET' || request.method === 'HEAD';
    if (nav && who.deny !== 'not-configured') {
      const next = `${path}${url.search}`;
      const safe = next.startsWith('/') && !next.startsWith('//') && !next.includes('\\') ? `${login}?next=${encodeURIComponent(next)}` : login;
      return new Response(null, { status: 302, headers: { location: safe, 'cache-control': 'no-store' } });
    }
    return new Response('Forbidden', { status: 403, headers: { 'cache-control': 'no-store', 'content-type': 'text/plain; charset=utf-8' } });
  }

  if (who.role !== 'owner' && who.role !== 'reader') {
    return new Response('Forbidden', { status: 403, headers: { 'cache-control': 'no-store', 'content-type': 'text/plain; charset=utf-8' } });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD', ...SECURITY } });
  }

  const nonce = nonceOf();
  const apiOrigin = resolveAdminApiOrigin(url.hostname, env);
  const page = adminPage(content, { nonce, email: who.email ?? '', role: who.role, apiOrigin, home, logout });
  const headers = {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': [
      "default-src 'none'",
      `script-src 'nonce-${nonce}'`,
      `style-src 'nonce-${nonce}'`,
      "img-src 'self' data:",
      `connect-src 'self' ${apiOrigin}`,
      "frame-src 'none'",
      "form-action 'self'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
    ].join('; '),
    ...SECURITY,
  };
  return new Response(request.method === 'HEAD' ? null : page, { status: 200, headers });
}
