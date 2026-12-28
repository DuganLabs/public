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
import { RECORDS_CSS as ADMIN_CSS } from '@duganlabs/basenative/records';
import { hasMark, inlineMark } from '@duganlabs/basenative/logo';
import { bnAppearance, bnButton, bnCard, bnFooter, bnNavbar, bnStatGrid, iconReference, isPrivateHost, requireOwner } from '@duganlabs/basenative';

export const ADMIN_PATH = '/admin';
export const ADMIN_LINK = {
  href: ADMIN_PATH,
  icon: 'shield',
  title: 'Platform administration',
  text: 'Manage sites, accounts and platform features',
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

export { ADMIN_CSS };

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

  let sessionGeneration = 0;
  async function apiFetch(path, init = {}) {
    const generation = sessionGeneration;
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
      if (generation !== sessionGeneration) return { ok: false, authRequired: true, error: 'Session changed.' };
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
    if (pages === 1 && page === 1 && Number.isSafeInteger(meta?.total) && total > 0) {
      return el('p', { class: 'pager-info', text: total === 1 ? '1 result' : total.toLocaleString('en-US') + ' results' });
    }
    return el('nav', { class: 'pager', 'aria-label': label },
      el('span', { class: 'pager-info', 'aria-current': 'page', text: 'Page ' + page + ' of ' + pages + ' (' + total + ' total)' }),
      el('div', { class: 'pager-btns' },
        el('button', { type: 'button', class: 'btn', disabled: page <= 1, text: 'Previous', 'aria-label': 'Previous page of ' + label, onclick: () => onPage(page - 1) }),
        el('button', { type: 'button', class: 'btn', disabled: page >= pages, text: 'Next', 'aria-label': 'Next page of ' + label, onclick: () => onPage(page + 1) }),
      ),
    );
  }

  // Only bind explicit, integer-cent amounts. An older API sent a job
  // subtotal as "revenue". Missing evidence must never look like zero.
  const whole = n => Number.isSafeInteger(n) && n >= 0;
  const amount = cents => '$' + Math.floor(cents / 100).toLocaleString('en-US') + '.' +
    String(cents % 100).padStart(2, '0');
  let metricRead = 0;
  async function loadMetrics() {
    const box = document.getElementById('metrics-body');
    const read = ++metricRead;
    const retry = box.contains(document.activeElement);
    renderLoading(box, 'Loading platform records…');
    const r = await apiFetch('/api/admin/metrics', { cache: 'no-store' });
    if (read !== metricRead) return;
    const data = r.json?.data;
    if (!r.ok || !data || typeof data !== 'object' || Array.isArray(data)) {
      renderError(box, r.authRequired ? r.error : 'Platform records are unavailable.', loadMetrics);
    } else {
      const view = document.getElementById('metric-template').content.cloneNode(true);
      // The current API includes a job subtotal only. Never present that as a payment.
      if (!data.records) {
        view.querySelector('[data-commercial]').replaceChildren(
          el('p', { class: 'sub', text: 'Payment and fee totals are unavailable for these counts.' }),
        );
      }
      for (const field of view.querySelectorAll('[data-count]')) {
        const count = data[field.dataset.count];
        field.textContent = whole(count) ? count.toLocaleString('en-US') : 'Unknown';
      }
      for (const field of view.querySelectorAll('[data-record]')) {
        const key = field.dataset.record;
        const record = data.records?.[key];
        if (!whole(record?.count) || !whole(record?.cents) || (!record.count && record.cents)) continue;
        field.textContent = amount(record.cents);
        const count = view.querySelector('[data-detail="' + key + '"]');
        const noun = count.dataset.unit;
        count.textContent = record.count.toLocaleString('en-US') + ' ' + noun + (record.count === 1 ? '' : 's');
      }
      box.replaceChildren(view);
      box.setAttribute('aria-busy', 'false');
    }
    if (retry && document.activeElement === document.body) document.getElementById('h-metrics').focus();
  }

  const displayName = user => ((user.first_name || '') + ' ' + (user.last_name || '')).trim();
  function displayLabel(value) {
    if (typeof value !== 'string') return '';
    const label = value.replace(/[_-]+/g, ' ').trim();
    return label.charAt(0).toUpperCase() + label.slice(1);
  }

  const calendar = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  function recordTime(raw) {
    // D1's datetime('now') and the API's ISO timestamps both represent UTC.
    if (typeof raw !== 'string') return null;
    const iso = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(raw) ? raw.replace(' ', 'T') + 'Z' : raw;
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(iso)) return null;
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 19) !== iso.slice(0, 19)) return null;
    return { iso, day: calendar.format(date), clock: iso.slice(11, 19) };
  }

  // Keep table relationships when BaseNative stacks cells at phone widths.
  function recordTable(title, columns, rows) {
    return el('table', { role: 'table' },
      el('caption', { text: title }),
      el('thead', { role: 'rowgroup' }, el('tr', { role: 'row' },
        ...columns.map(text => el('th', { role: 'columnheader', scope: 'col', text })))),
      el('tbody', { role: 'rowgroup' }, ...rows.map(cells => el('tr', { role: 'row' },
        ...cells.map((value, i) => el(i ? 'td' : 'th', {
          role: i ? 'cell' : 'rowheader', scope: i ? undefined : 'row', 'data-label': columns[i],
        }, value))))),
    );
  }

  let workspaceRead = 0, userRead = 0, detailRead = 0;
  async function openWorkspaceDetail(id, detailBox) {
    const read = ++detailRead;
    renderLoading(detailBox, 'Loading workspace details\u2026');
    const r = await apiFetch('/api/admin/workspaces/' + encodeURIComponent(id));
    if (read !== detailRead || !detailBox.isConnected) return;
    if (!r.ok || r.json?.data?.id !== id || !Array.isArray(r.json?.data?.users)) {
      return renderError(detailBox, r.error || 'Workspace details are unavailable.', () => openWorkspaceDetail(id, detailBox));
    }
    detailBox.setAttribute('aria-busy', 'false');
    const w = r.json.data;
    const users = w.users;
    const billing = new Map([['trialing','Trial'],['active','Active'],['past_due','Past due'],
      ['canceled','Canceled'],['trial_expired','Trial expired']]);
    const created = recordTime(w.created_at);
    const detail = (label, value) => el('div', null, el('dt', { text: label }), el('dd', null, value));
    detailBox.replaceChildren(
      el('div', { class: 'ws-detail', 'data-bn': 'record-detail', role: 'region', 'aria-label': 'Workspace details' },
        el('h3', { tabindex: '-1', text: w.name || 'Workspace details' }),
        el('dl', null,
          detail('Workspace ID', String(id)),
          detail('Billing', billing.get(w.billing_status) || 'Unknown'),
          detail('Created', created ? el('time', { datetime: created.iso, text: created.day + ' · ' + created.clock + ' UTC' }) : 'Unknown'),
        ),
        users.length
          ? el('ul', { 'aria-label': 'Workspace users' }, ...users.map((u) => el('li', {
            text: [displayName(u), u.email, displayLabel(u.role)].filter(Boolean).join(' · ') || 'User details unknown',
          })))
          : el('p', { class: 'muted', text: 'No users in this workspace.' }),
      ),
    );
    detailBox.querySelector('h3').focus({ preventScroll: true });
    detailBox.querySelector('[data-bn="record-detail"]').scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }

  async function loadWorkspaces() {
    const read = ++workspaceRead;
    detailRead++;
    const box = document.getElementById('workspaces-body');
    renderLoading(box, 'Loading workspaces\u2026');
    const qs = new URLSearchParams({ page: String(state.wsPage), per_page: '20' });
    if (state.wsQuery) qs.set('q', state.wsQuery);
    const r = await apiFetch('/api/admin/workspaces?' + qs.toString());
    if (read !== workspaceRead) return;
    if (!r.ok) return renderError(box, r.error, loadWorkspaces);
    const rows = Array.isArray(r.json?.data) ? r.json.data : [];
    if (!rows.length) return renderEmpty(box, state.wsQuery ? 'No workspaces match that search.' : 'No workspaces found.');
    box.setAttribute('aria-busy', 'false');
    const detailBox = el('div', { id: 'ws-detail-slot' });
    const statusBox = el('p', { id: 'ws-action-status', class: 'notice', role: 'status', 'aria-live': 'polite', hidden: true });
    const count = value => whole(value) ? value.toLocaleString('en-US') : 'Unknown';
    const table = recordTable('Workspaces', ['Workspace', 'Users', 'Leads', 'Jobs', 'Actions'],
      rows.map((w) => {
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
        return [name, count(w.user_count), count(w.lead_count), count(w.job_count), acts];
      }),
    );
    box.replaceChildren(
      statusBox,
      el('div', { class: 'table-wrap', role: 'region', 'aria-labelledby': 'h-workspaces' }, table),
      renderPager(r.json?.meta, 'Workspaces', (p) => { state.wsPage = p; loadWorkspaces(); }),
      detailBox,
    );
  }

  async function loadUsers() {
    const read = ++userRead;
    const box = document.getElementById('users-body');
    renderLoading(box, 'Loading users\u2026');
    const qs = new URLSearchParams({ page: String(state.usersPage), per_page: '20' });
    if (state.usersQuery) qs.set('q', state.usersQuery);
    const r = await apiFetch('/api/admin/users?' + qs.toString());
    if (read !== userRead) return;
    if (!r.ok) return renderError(box, r.error, loadUsers);
    const rows = Array.isArray(r.json?.data) ? r.json.data : [];
    if (!rows.length) return renderEmpty(box, state.usersQuery ? 'No users match that search.' : 'No users found.');
    box.setAttribute('aria-busy', 'false');
    const table = recordTable('Users', ['Name', 'Email', 'Role', 'Workspace'],
      rows.map(u => [displayName(u) || 'Name unavailable', u.email || 'Unknown',
        displayLabel(u.role) || 'Unknown', u.workspace_name || 'None']),
    );
    box.replaceChildren(
      el('div', { class: 'table-wrap', role: 'region', 'aria-labelledby': 'h-users' }, table),
      renderPager(r.json?.meta, 'Users', (p) => { state.usersPage = p; loadUsers(); }),
    );
  }

  // The admin feed contains no record titles or job numbers. Surface only
  // known events, workspace scope and a short reference for work records.
  // Raw metadata, actor names and arbitrary IDs can contain personal data.
  const objects = new Set(['asset', 'branding', 'campaign', 'customer', 'estimate', 'file',
    'inventory_item', 'job', 'lead', 'opportunity', 'review', 'user', 'vehicle', 'workspace']);
  const actions = new Set(['accepted', 'converted', 'created', 'created_from_quote', 'deleted',
    'delivered', 'invoiced', 'qualified', 'sent', 'subscribed', 'updated', 'uploaded']);
  const events = new Map([
    ['availability_updated', 'Availability updated'], ['change_order_approved', 'Change order approved'],
    ['change_order_proposed', 'Change order proposed'], ['change_order_rejected', 'Change order rejected'],
    ['checkout_completed', 'Checkout completed'], ['custom_domain_requested', 'Custom domain requested'],
    ['custom_domain_removed', 'Custom domain removed'], ['deletion_requested', 'Deletion requested'],
    ['delivery_undone', 'Delivery reversed'], ['dispute_created', 'Dispute opened'],
    ['invite_accepted', 'Team invitation accepted'], ['job_created', 'Job created'],
    ['no_show', 'No-show recorded'], ['payment_created', 'Payment created'],
    ['request_created', 'Review request created'], ['transaction', 'Inventory transaction'],
    ['usage_balance_updated', 'Usage balance updated'],
  ]);
  function activitySummary(row) {
    const kind = objects.has(row.entity_type) ? displayLabel(row.entity_type) : '';
    const verb = row.action === 'paid' ? 'marked paid' : actions.has(row.action) ? row.action.replaceAll('_', ' ') : '';
    const action = events.get(row.action) || (verb
      ? (kind || 'Record') + ' ' + verb : kind ? kind + ' activity' : 'Activity recorded');
    const workspace = typeof row.workspace_name === 'string' ? row.workspace_name.trim() : '';
    const scope = workspace && !/@|\d{7}/.test(workspace) ? workspace : 'Workspace unknown';
    const ref = ['job', 'estimate', 'opportunity', 'campaign'].includes(row.entity_type) &&
      typeof row.entity_id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(row.entity_id)
      ? 'ref ' + row.entity_id.slice(-6).toUpperCase() : '';
    const subject = kind && (!verb || ref) ? [kind, ref].filter(Boolean).join(' ') : '';
    return { action, detail: [scope, subject].filter(Boolean).join(' · ') };
  }

  async function loadActivity() {
    const box = document.getElementById('activity-body');
    renderLoading(box, 'Loading activity\u2026');
    const qs = new URLSearchParams({ page: String(state.actPage), per_page: '20' });
    const r = await apiFetch('/api/admin/activity?' + qs.toString());
    if (!r.ok) return renderError(box, r.error, loadActivity);
    const rows = r.json?.data;
    if (!Array.isArray(rows)) return renderError(box, 'Activity is unavailable.', loadActivity);
    if (!rows.length) return renderEmpty(box, 'No recent activity recorded.');
    box.setAttribute('aria-busy', 'false');
    // Keep the API's order and page boundaries, including ties. Only group adjacent days.
    const groups = [];
    let day, list;
    for (const row of rows) {
      const stamp = recordTime(row.created_at);
      const heading = stamp ? stamp.day + ' · UTC' : 'Date unavailable';
      if (heading !== day) {
        day = heading;
        const id = 'activity-day-' + groups.length;
        list = el('ul', { 'data-grouped': 'true', 'aria-labelledby': id, role: 'list' });
        groups.push(el('div', { class: 'grouped-list inset activity-log', 'data-bn': 'grouped-list', 'data-variant': 'inset' },
          el('h3', { id, class: 'grouped-heading', text: heading }), list));
      }
      const { action, detail } = activitySummary(row);
      list.appendChild(el('li', { class: 'grouped-row', 'data-bn': 'list-row' },
        el('div', { class: 'grouped-copy' },
          el('b', { text: action }),
          el('span', { class: 'grouped-detail', text: detail })),
        stamp ? el('time', { class: 'grouped-detail', datetime: stamp.iso, text: stamp.clock }) : null,
      ));
    }
    box.replaceChildren(
      ...groups,
      renderPager(r.json?.meta, 'Activity', (p) => { state.actPage = p; loadActivity(); }),
    );
  }

  function featureRow(feature, index) {
    // Only the API's registered panel-photo feature supports a write.
    const photos = feature.name === 'intake_panel_photo';
    const title = photos ? 'Electrical panel photos' : displayLabel(feature.name) || 'Platform feature';
    const id = 'feature-' + index;
    const detail = el('p', { id: id + '-detail', class: 'muted' });
    const info = el('div', { class: 'flag-info' }, el('div', { class: 'flag-name', text: title }), detail);
    const row = el('li', { class: 'flag-item' }, info);
    let current = feature.enabled;
    function describe() {
      const scope = typeof current === 'boolean' ? (current ? 'On' : 'Off') + ' for all workspaces.' : 'Status unavailable.';
      detail.textContent = scope + ' ' + (photos
        ? 'Allow homeowners to attach a photo to a quote request for contractor review. Quotes still work without photos.'
        : feature.description || 'No description available.');
    }
    describe();
    if (!CAN_WRITE || !photos || typeof current !== 'boolean') return row;
    const notice = el('div', { role: 'status', 'aria-live': 'polite' });
    info.appendChild(notice);
    const control = el('input', {
      id, type: 'checkbox', role: 'switch', 'data-bn': 'checkbox', 'data-variant': 'switch',
      'aria-label': title, 'aria-describedby': id + '-detail', checked: current,
      onchange: () => save(control.checked),
    });
    row.appendChild(el('div', { class: 'flag-ctrl' }, el('label', { class: 'record-switch', for: id }, control)));

    async function save(enabled) {
      if (control.disabled || enabled === current) return;
      control.disabled = true;
      notice.replaceChildren();
      const r = await apiFetch('/api/admin/feature-flags/' + encodeURIComponent(feature.name), {
        method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled }),
      });
      if (r.ok && r.json?.data?.name === feature.name && r.json.data.enabled === enabled) {
        const previous = current;
        current = enabled;
        describe();
        notice.replaceChildren(el('span', { text: title + (current ? ' enabled. ' : ' disabled. ') }),
          el('button', { type: 'button', class: 'btn', text: 'Undo', onclick: () => save(previous) }));
      } else {
        notice.textContent = r.authRequired ? 'Admin sign-in required.' : 'Could not confirm the change. Reload to check the current setting.';
      }
      control.checked = current;
      control.disabled = false;
      if (document.activeElement === document.body && control.isConnected) control.focus({ preventScroll: true });
    }
    return row;
  }

  async function loadFlags() {
    const box = document.getElementById('flags-body');
    renderLoading(box, 'Loading feature flags\u2026');
    const r = await apiFetch('/api/admin/feature-flags');
    if (!r.ok) return renderError(box, r.error, loadFlags);
    const flags = r.json?.data;
    if (!Array.isArray(flags) || flags.some(f => !f || typeof f.name !== 'string')) return renderError(box, 'Platform features are unavailable.', loadFlags);
    if (!flags.length) return renderEmpty(box, 'No platform features are available.');
    box.setAttribute('aria-busy', 'false');
    box.replaceChildren(el('ul', { class: 'flag-list' }, ...flags.map(featureRow)));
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

  function clearRecords() {
    sessionGeneration++;
    workspaceRead++;
    userRead++;
    detailRead++;
    metricRead++;
    state.wsQuery = state.usersQuery = '';
    state.wsPage = state.usersPage = state.actPage = 1;
    for (const field of main.querySelectorAll('input[type=search]')) field.value = '';
    for (const section of main.querySelectorAll('section')) {
      section.hidden = true;
      const box = section.querySelector('.sec-body');
      if (box) box.replaceChildren();
    }
    main.querySelector('nav[aria-label="Admin sections"]').hidden = true;
  }

  async function adminLogout() {
    clearRecords();
    const result = await apiFetch('/api/admin/auth/logout', { method: 'POST' });
    if (!result.ok && !result.authRequired) {
      authMsg.textContent = 'Could not confirm sign-out. Try signing out again.';
      return;
    }
    await initSession();
  }

  async function loadAllSections() {
    await Promise.all([loadMetrics(), loadWorkspaces(), loadUsers(), loadActivity(), loadFlags()]);
  }

  async function initSession() {
    clearRecords();
    authActions.replaceChildren();
    const me = await apiFetch('/api/admin/auth/me');
    if (me.ok && me.json?.data?.user) {
      const u = me.json.data.user;
      authMsg.textContent = 'Platform administrator signed in' + (u.email ? ' as ' + u.email : '') + '.';
      if (CAN_WRITE) {
        authActions.appendChild(el('button', { type: 'button', class: 'btn', text: 'Sign out admin', onclick: adminLogout }));
      }
      for (const section of main.querySelectorAll('section')) section.hidden = false;
      main.querySelector('nav[aria-label="Admin sections"]').hidden = false;
      await loadAllSections();
      return;
    }
    if (!me.authRequired) {
      authMsg.textContent = 'Could not check administrator access. Reload the page to try again.';
      return;
    }
    authMsg.textContent = CAN_WRITE
      ? 'You’re signed in to the owner hub. Platform records require a separate administrator passkey.'
      : 'Admin sign-in required. This read-only preview cannot start an admin session.';
    if (CAN_WRITE) {
      const signInBtn = el('button', { type: 'button', class: 'btn btn-primary', text: 'Sign in with admin passkey' });
      signInBtn.addEventListener('click', () => adminPasskeySignIn(signInBtn));
      authActions.appendChild(signInBtn);
    }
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

function platformMetrics() {
  const counts = [['workspaces', 'Workspaces'], ['users', 'Users'], ['leads', 'Leads'], ['jobs', 'Jobs']];
  const records = [
    ['jobValue', 'Job value', 'non-cancelled job'],
    ['customerPayments', 'Customer payments', 'successful payment'],
    ['pendingFees', 'Pending GreenPut fees', 'pending booking fee'],
    ['paidFees', 'Paid GreenPut fees', 'paid booking fee'],
  ];
  return html`<template id="metric-template">
    ${bnStatGrid({ ariaLabel: 'Platform counts', stats: counts.map(([key, label]) => ({
      label, value: html`<span data-count="${key}">Unknown</span>`,
    })) })}
    <div data-commercial><h3>Commercial records</h3>
    <p class="sub">All workspaces · USD · Settlement and net revenue are unverified.</p>
    ${bnStatGrid({ ariaLabel: 'Commercial records in USD', attrs: { 'data-layout': 'detailed' },
      stats: records.map(([key, label, unit]) => ({
        label, value: html`<span data-record="${key}">Unknown</span>`,
        detail: html`<span data-detail="${key}" data-unit="${unit}">Records unavailable</span>`,
      })),
    })}
    <p class="sub">Job value includes scheduled work. Customer payments exclude refunded records. GreenPut fees are billed separately to the business.</p></div>
  </template>`;
}

function searchRecords(key, label, hint) {
  return html`<div class="tools"><search aria-label="${label}">
    <form id="${key}-search-form" class="search">
      <label class="sr-only" for="${key}-q">${label}</label>
      <input id="${key}-q" type="search" placeholder="${hint}" autocapitalize="off" autocomplete="off">
      ${bnButton({ variant: 'ghost', type: 'submit', label: 'Search', ariaLabel: label })}
    </form>
  </search></div>`;
}

function siteDirectory(sites) {
  return html`<nav data-bn="directory" aria-labelledby="h-sites">
    <h2 id="h-sites">Site workspaces</h2>
    <div class="hub">${sites.map(({ content, mount }) => bnCard({
      variant: 'hub', title: content.name, subtitle: content.domain,
      href: 'https://private.' + content.domain + (mount || '/'),
      trailingIcon: raw(iconReference('outward')), rel: 'noreferrer',
    }))}</div>
  </nav>`;
}

export function adminPage(content, { nonce, email = '', role = 'reader', apiOrigin = 'https://api.greenput.com', home = '/', logout = '/logout', sites = [] }) {
  const c = withBrand(content);
  const canWrite = role === 'owner';
  const body = html`<div class="app">
${bnNavbar({
  brandName: c.name, brandMark: brandEl(c), brandPill: 'Private', brandHref: home, variant: 'bar',
  trailing: html`<div class="who"><a href="${home}">Hub</a><a href="${logout}">Sign out</a></div>`,
})}
<style nonce="${nonce}">${raw(ADMIN_CSS)}</style>
<main id="main" tabindex="-1" class="wrap page gp-admin" data-bn="records" data-api-origin="${apiOrigin}" data-can-write="${String(canWrite)}">
  <div class="bar-inline">
    <h1>Platform administration</h1>
    ${canWrite ? html`<nav class="chips" aria-label="GreenPut portals">
      ${bnButton({ href: 'https://app.greenput.com/login', label: 'Business portal', variant: 'ghost', iconEnd: raw(iconReference('outward')), rel: 'noreferrer' })}
      ${bnButton({ href: 'https://app.greenput.com/portal/login', label: 'Customer portal', variant: 'ghost', iconEnd: raw(iconReference('outward')), rel: 'noreferrer' })}
    </nav>` : ''}
  </div>
  ${canWrite ? html`<p class="sub">Manage sites and platform access here. Use the Business portal for jobs, estimates and invoices.</p>` : ''}
  ${canWrite && sites.length ? siteDirectory(sites) : ''}
  <div class="bar-inline">
    <h2>Platform records</h2>
    <nav aria-label="Admin sections" hidden><div class="chips">
      ${['Workspaces', 'Users', 'Activity', 'Flags'].map(label =>
        bnButton({ href: '#sec-' + label.toLowerCase(), label: label === 'Flags' ? 'Features' : label, variant: 'chip' }))}
    </div></nav>
  </div>
  <noscript><p class="notice" role="status">Enable JavaScript to check administrator access and load platform records.</p></noscript>
  <div class="panel-box" role="region" aria-label="Platform administrator access">
    <div class="auth-row">
      <p id="admin-auth-msg" role="status" aria-live="polite">Checking administrator access…</p>
      <div id="admin-auth-actions" class="auth-actions"></div>
    </div>
  </div>
  <section hidden id="sec-metrics" aria-labelledby="h-metrics">
    <h2 id="h-metrics" tabindex="-1">Platform metrics</h2>
    ${platformMetrics()}
    <div id="metrics-body" class="sec-body"></div>
  </section>
  <section hidden id="sec-workspaces" aria-labelledby="h-workspaces">
    <h2 id="h-workspaces">Workspaces</h2>
    ${searchRecords('ws', 'Search workspaces', 'Workspace name or email')}
    <div id="workspaces-body" class="sec-body"></div>
  </section>
  <section hidden id="sec-users" aria-labelledby="h-users">
    <h2 id="h-users">Users</h2>
    ${searchRecords('usr', 'Search users', 'User name or email')}
    <div id="users-body" class="sec-body"></div>
  </section>
  <section hidden id="sec-activity" aria-labelledby="h-activity">
    <h2 id="h-activity">Workspace activity</h2>
    <div id="activity-body" class="sec-body"></div>
  </section>
  <section hidden id="sec-flags" aria-labelledby="h-flags">
    <h2 id="h-flags">Platform features</h2>
    <div id="flags-body" class="sec-body"></div>
  </section>
  ${canWrite ? html`<dialog id="gp-delete-dialog" class="gp-dialog" data-bn="record-dialog" aria-labelledby="gp-delete-title" aria-describedby="gp-delete-desc">
    <h2 id="gp-delete-title">Delete workspace?</h2>
    <p id="gp-delete-desc">Permanently delete this workspace?</p>
    <div class="dlg-actions">
      <button type="button" class="btn" data-dlg-cancel>Cancel</button>
      <button type="button" class="btn btn-danger btn-confirm" data-dlg-confirm>Delete workspace</button>
    </div>
  </dialog>` : ''}
</main>${bnFooter({ className: 'owner-footer', content: html`<span>GreenPut · ${email || 'Private admin'}</span>${bnAppearance()}` })}</div>`;

  return layout(c, {
    title: `Platform administration · ${c.name}`,
    description: 'Manage GreenPut sites and platform access.',
    nonce,
    body,
    path: ADMIN_PATH,
    bodyClass: 'owner-portal',
    noindex: true,
    scripts: `<script nonce="${nonce}">${ADMIN_JS}</script>`,
  });
}

/**
 * Route handler for private.greenput.com/admin behind requireOwner.
 * Returns a Response if the request targets /admin on the private host, or null otherwise.
 */
export async function adminRoute(request, env, { content, login = '/login', home = '/', logout = '/logout', sites = [] }) {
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
  const page = adminPage(content, { nonce, email: who.email ?? '', role: who.role, apiOrigin, home, logout, sites });
  const headers = {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': [
      "default-src 'none'",
      `script-src 'nonce-${nonce}'`,
      `style-src 'nonce-${nonce}'`,
      "img-src 'self' data:",
      "font-src 'self'",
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
