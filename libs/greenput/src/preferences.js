// GreenPut Privacy and Communication Preferences Center (greenput T16 / brief F14).
// - Token-gated consumer JSON API (/api/preferences/*) + private-host owner API (/api/preferences/owner/*).
// - BaseNative-styled HTML preferences view (/preferences, /preferences/:token) meeting F14 CDO design ACs:
//   * noindex, nofollow, Cache-Control: private, no-store, zero analytics/pixels/third-party scripts/GTM.
//   * Zero PII on invalid, expired, malformed, or missing tokens; branded "Send a new link" flow.
//   * Separate fieldset/legend per category, native switch toggles (>= 44x44), text state, aria-live polite
//     confirmations, inline error revert+retry, resubscribe-pending DOI notice, suppressed notice,
//     one-action "Unsubscribe from all", no-JS form POST fallback, and 375px-safe consent history box.
import { isPrivateHost, requireOwner, baseSecurityHeaders } from '@duganlabs/basenative';
import { footerCredit } from './footer.js';
import { detectGpc } from './consent-mode.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

const PRIVATE_BASE_HEADERS = {
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow',
};

const PRIVATE_JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  ...PRIVATE_BASE_HEADERS,
};

const jsonReply = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: PRIVATE_JSON_HEADERS });

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

function makeNonce() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function opaqueActorId(email) {
  if (typeof email !== 'string' || !email.trim()) return 'owner_opaque';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email.trim().toLowerCase()));
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return 'owner_' + hex.slice(0, 16);
}

function assertBinding(leads) {
  if (!leads || typeof leads.fetch !== 'function') {
    throw new TypeError('preferences: LEADS service binding is required');
  }
}

async function callBinding(leads, path, init = {}) {
  assertBinding(leads);
  const res = await leads.fetch('https://leads.internal' + path, init);
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

/** Request a short-lived signed preferences link via dl-leads. */
export function requestPreferencesLinkClient(leads, body) {
  return callBinding(leads, '/preferences/link', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
}

/** Read verified preferences state (by token or owner subjectId) via dl-leads. */
export function getPreferencesStateClient(leads, query = {}) {
  const qs = new URLSearchParams();
  for (const k of ['token', 'subjectId', 'gpc', 'region']) {
    if (query[k] != null && query[k] !== '') qs.set(k, String(query[k]));
  }
  return callBinding(leads, '/preferences/state?' + qs.toString(), { method: 'GET' });
}

/** Read consent history (date, disclosure version, seller; zero raw PII) via dl-leads. */
export function getPreferencesHistoryClient(leads, query = {}) {
  const qs = new URLSearchParams();
  for (const k of ['token', 'subjectId']) {
    if (query[k] != null && query[k] !== '') qs.set(k, String(query[k]));
  }
  return callBinding(leads, '/preferences/history?' + qs.toString(), { method: 'GET' });
}

/** Apply a single-action preference update via dl-leads. */
export function updatePreferenceClient(leads, body, { actorId } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (actorId) headers['x-preferences-actor-id'] = String(actorId);
  return callBinding(leads, '/preferences/update', {
    method: 'POST',
    headers,
    body: JSON.stringify(body ?? {}),
  });
}

/** Apply one-action "Unsubscribe from all" via dl-leads. */
export function unsubscribeAllClient(leads, body) {
  return callBinding(leads, '/preferences/unsubscribe-all', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
}

const PREFS_CSS = `
:root{color-scheme:light dark;--bg:#f6f7f5;--card:#ffffff;--ink:#141714;--muted:#464c46;--line:#cfd4ce;--accent:#1f6f43;--accent-ink:#ffffff;--focus:#0d5bd9;--err-bg:#fdf2f2;--err-ink:#9b1c1c;--ok-bg:#eef8f2;--ok-ink:#14532d;--warn-bg:#fef9ec;--warn-ink:#7c4a03;--sw-off:#d4d8d3;--sw-bd:#596059}
@media(prefers-color-scheme:dark){:root{--bg:#0c0e0c;--card:#141814;--ink:#f2f4f2;--muted:#b8c0b8;--line:#2d342d;--accent:#3fb975;--accent-ink:#08170e;--focus:#7cb3ff;--err-bg:#2c1414;--err-ink:#fca5a5;--ok-bg:#0f291a;--ok-ink:#86efac;--warn-bg:#2b2108;--warn-ink:#fcd34d;--sw-off:#2c332c;--sw-bd:#8a948a}}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:var(--bg);color:var(--ink);font:400 16px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;overflow-x:hidden}
.shell{max-width:720px;margin:0 auto;padding:24px 16px 48px}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-bottom:16px;border-bottom:1px solid var(--line);margin-bottom:24px}
.brand{font-weight:700;font-size:1.125rem;color:var(--ink);text-decoration:none}
.masked{font-size:.9375rem;color:var(--muted)}
h1{font-size:1.5rem;line-height:1.25;margin:0 0 8px}
p.lead{margin:0 0 20px;color:var(--muted)}
.status{min-height:1.5rem;margin:0 0 16px;padding:12px 14px;border-radius:8px;font-weight:500}
.status:empty{display:none}
.status.ok{background:var(--ok-bg);color:var(--ok-ink);border:1px solid var(--accent)}
.status.err{background:var(--err-bg);color:var(--err-ink);border:1px solid var(--err-ink)}
.status.warn{background:var(--warn-bg);color:var(--warn-ink);border:1px solid var(--warn-ink)}
fieldset{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;margin:0 0 18px}
legend{font-weight:700;font-size:1rem;padding:0 6px}
.row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 0;border-top:1px solid var(--line)}
.row:first-of-type{border-top:0}
.row-meta{flex:1;min-width:0}
.row-title{font-weight:600;display:block}
.row-state{font-size:.875rem;color:var(--muted);display:block}
.toggle-wrap{display:inline-flex;align-items:center;gap:10px;min-width:44px;min-height:44px;cursor:pointer}
input[type="checkbox"][role="switch"]{appearance:none;-webkit-appearance:none;width:48px;height:28px;min-width:48px;min-height:28px;border-radius:999px;background:var(--sw-off);border:2px solid var(--sw-bd);position:relative;cursor:pointer;transition:background .18s ease,border-color .18s ease}
input[type="checkbox"][role="switch"]::after{content:"";position:absolute;top:2px;left:2px;width:20px;height:20px;border-radius:50%;background:var(--card);border:1px solid var(--sw-bd);transition:transform .18s ease}
input[type="checkbox"][role="switch"]:checked{background:var(--accent);border-color:var(--accent)}
input[type="checkbox"][role="switch"]:checked::after{transform:translateX(20px);border-color:var(--accent)}
input[type="checkbox"][role="switch"]:disabled{opacity:.55;cursor:not-allowed}
:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
@media(prefers-reduced-motion:reduce){input[type="checkbox"][role="switch"],input[type="checkbox"][role="switch"]::after{transition:none}}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:10px 16px;border-radius:8px;border:1px solid var(--accent);background:var(--accent);color:var(--accent-ink);font:600 .9375rem/1.2 inherit;cursor:pointer;text-decoration:none}
.btn.secondary{background:transparent;color:var(--ink);border-color:var(--sw-bd)}
.btn.danger{background:var(--err-bg);color:var(--err-ink);border-color:var(--err-ink)}
.field{display:flex;flex-direction:column;gap:6px;margin-bottom:14px}
.field input[type="text"],.field input[type="email"]{min-height:44px;padding:10px 12px;border-radius:8px;border:1px solid var(--sw-bd);background:var(--card);color:var(--ink);font:inherit}
.history-box{max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch;border:1px solid var(--line);border-radius:8px}
table{width:100%;border-collapse:collapse;font-size:.875rem;min-width:460px}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-weight:600;color:var(--muted)}
.nojs-save{margin-top:8px}
footer{margin-top:32px;padding-top:16px;border-top:1px solid var(--line);font-size:.875rem;color:var(--muted);display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between}
footer a{color:var(--ink)}
`;

function renderFooter(content) {
  const credit = footerCredit().toString();
  return `<footer>
  <div>${credit}</div>
  <nav aria-label="Privacy links">
    <a href="/privacy">Privacy policy</a> · <a href="/preferences">Preferences</a>
  </nav>
</footer>`;
}

/**
 * Render the BaseNative-styled F14 Preferences Center HTML page.
 * Zero analytics, zero pixels, zero third-party scripts, zero live GTM.
 * When state is absent (invalid/expired/missing token), renders zero PII and a single "Send a new link" form.
 */
export function renderPreferencesPage({
  content,
  nonce,
  state = null,
  token = '',
  statusMessage = '',
  errorMessage = '',
  gpc = false,
  linkRequested = false,
  tokenError = '',
}) {
  const siteName = esc(content?.name || 'GreenPut');
  const title = state ? `Privacy & communication preferences — ${siteName}` : `Verify your link — ${siteName}`;

  if (!state) {
    const expiredCopy =
      tokenError === 'token-expired'
        ? 'This preferences link has expired. Enter your email or phone number below to send a new link.'
        : tokenError === 'invalid-token'
          ? 'This preferences link is not valid. Enter your email or phone number below to send a new link.'
          : 'Enter the email address or phone number on file to receive a short-lived link to manage your privacy and communication preferences.';

    const banner = linkRequested
      ? `<div id="pref-status" class="status ok" role="status" aria-live="polite">If that contact is on file, a new preferences link is on its way.</div>`
      : errorMessage
        ? `<div id="pref-status" class="status err" role="status" aria-live="polite">${esc(errorMessage)}</div>`
        : `<div id="pref-status" class="status" role="status" aria-live="polite"></div>`;

    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${title}</title>
<style nonce="${esc(nonce)}">${PREFS_CSS}</style>
</head>
<body>
<main class="shell">
  <header>
    <a class="brand" href="/">${siteName}</a>
  </header>
  <h1>Privacy &amp; communication preferences</h1>
  <p class="lead">${esc(expiredCopy)}</p>
  ${banner}
  <form method="POST" action="/preferences/request-link">
    <fieldset>
      <legend>Request a preferences link</legend>
      <div class="field">
        <label for="pref-contact">Email address or phone number</label>
        <input id="pref-contact" name="contact" type="text" autocomplete="email" required placeholder="you@example.com or +15555550100">
      </div>
      <button class="btn" type="submit">Send a new link</button>
    </fieldset>
  </form>
  ${renderFooter(content)}
</main>
</body>
</html>`;
  }

  const actionUrl = '/preferences/' + encodeURIComponent(token);
  const statusClass = errorMessage ? 'status err' : statusMessage ? 'status ok' : 'status';
  const statusText = errorMessage || statusMessage || '';

  const emailListsHtml = (state.emailLists ?? [])
    .map((list) => {
      const checked = list.subscribed ? ' checked' : '';
      const disabled = list.suppressed ? ' disabled' : '';
      const stateLabel = list.suppressed
        ? 'Unsubscribed — this address cannot be resubscribed here'
        : list.resubscribePending
          ? 'Unsubscribed — Check your inbox to confirm'
          : list.subscribed
            ? 'Subscribed'
            : 'Unsubscribed';
      return `<form class="row" method="POST" action="${actionUrl}" data-pref-form data-kind="email_list" data-list-id="${esc(list.id)}">
  <input type="hidden" name="kind" value="email_list">
  <input type="hidden" name="listId" value="${esc(list.id)}">
  <div class="row-meta">
    <label class="row-title" for="list-${esc(list.id)}">${esc(list.name)}</label>
    <span class="row-state" data-state-text>${esc(stateLabel)}</span>
  </div>
  <span class="toggle-wrap">
    <input id="list-${esc(list.id)}" type="checkbox" role="switch" name="granted" value="1"${checked}${disabled} aria-label="${esc(list.name)}">
  </span>
  <noscript><button class="btn secondary nojs-save" type="submit">Save</button></noscript>
</form>`;
    })
    .join('\n');

  const channelNames = { call: 'Phone calls', sms: 'Text messages (SMS)', email: 'Email' };
  const channelsHtml = Object.entries(state.channels ?? {})
    .map(([ch, info]) => {
      const checked = info.granted ? ' checked' : '';
      const disabled = info.suppressed ? ' disabled' : '';
      const stateLabel = info.suppressed
        ? 'Unsubscribed — this address cannot be resubscribed here'
        : info.resubscribePending
          ? 'Unsubscribed — Check your inbox to confirm'
          : info.granted
            ? 'Subscribed'
            : 'Unsubscribed';
      return `<form class="row" method="POST" action="${actionUrl}" data-pref-form data-kind="channel" data-channel="${esc(ch)}">
  <input type="hidden" name="kind" value="channel">
  <input type="hidden" name="channel" value="${esc(ch)}">
  <div class="row-meta">
    <label class="row-title" for="ch-${esc(ch)}">${esc(channelNames[ch] || ch)}</label>
    <span class="row-state" data-state-text>${esc(stateLabel)}</span>
  </div>
  <span class="toggle-wrap">
    <input id="ch-${esc(ch)}" type="checkbox" role="switch" name="granted" value="1"${checked}${disabled} aria-label="${esc(channelNames[ch] || ch)}">
  </span>
  <noscript><button class="btn secondary nojs-save" type="submit">Save</button></noscript>
</form>`;
    })
    .join('\n');

  const sellersHtml =
    (state.sellers ?? []).length === 0
      ? '<p class="row-state">No individual sellers are currently linked to your contact.</p>'
      : state.sellers
          .map((s) => {
            const checked = s.granted ? ' checked' : '';
            const stateLabel = s.granted ? 'Subscribed' : 'Unsubscribed';
            return `<form class="row" method="POST" action="${actionUrl}" data-pref-form data-kind="seller" data-seller-id="${esc(s.sellerId)}">
  <input type="hidden" name="kind" value="seller">
  <input type="hidden" name="sellerId" value="${esc(s.sellerId)}">
  <div class="row-meta">
    <label class="row-title" for="seller-${esc(s.sellerId)}">${esc(s.sellerId)}</label>
    <span class="row-state" data-state-text>${esc(stateLabel)}</span>
  </div>
  <span class="toggle-wrap">
    <input id="seller-${esc(s.sellerId)}" type="checkbox" role="switch" name="granted" value="1"${checked} aria-label="${esc(s.sellerId)}">
  </span>
  <noscript><button class="btn secondary nojs-save" type="submit">Save</button></noscript>
</form>`;
          })
          .join('\n');

  const saleShareChecked = state.privacy?.saleShareOptOut ? ' checked' : '';
  const saleShareLabel = state.privacy?.saleShareOptOut ? 'Opted out' : 'Allowed';
  const limitSensChecked = state.privacy?.limitSensitiveData ? ' checked' : '';
  const limitSensLabel = state.privacy?.limitSensitiveData ? 'Limited' : 'Standard';

  const cookieCats = state.cookies?.categories ?? { necessary: true, analytics: false, advertising: false, personalization: false };
  const gpcActive = Boolean(gpc || state.cookies?.gpcApplied);
  const cookieItems = [
    { key: 'necessary', label: 'Strictly necessary', locked: true, on: true },
    { key: 'analytics', label: 'Analytics', locked: false, on: Boolean(cookieCats.analytics) },
    { key: 'advertising', label: 'Advertising', locked: gpcActive, on: Boolean(cookieCats.advertising) },
    { key: 'personalization', label: 'Personalization', locked: gpcActive, on: Boolean(cookieCats.personalization) },
  ];
  const cookiesHtml = cookieItems
    .map((ci) => {
      const checked = ci.on ? ' checked' : '';
      const disabled = ci.locked ? ' disabled' : '';
      const stateLabel = ci.key === 'necessary'
        ? 'Always on'
        : ci.locked && gpcActive
          ? 'Off (Global Privacy Control active)'
          : ci.on
            ? 'On'
            : 'Off';
      return `<form class="row" method="POST" action="${actionUrl}" data-pref-form data-kind="cookies" data-cookie-key="${esc(ci.key)}">
  <input type="hidden" name="kind" value="cookies">
  <input type="hidden" name="cookieKey" value="${esc(ci.key)}">
  <div class="row-meta">
    <label class="row-title" for="ck-${esc(ci.key)}">${esc(ci.label)}</label>
    <span class="row-state" data-state-text>${esc(stateLabel)}</span>
  </div>
  <span class="toggle-wrap">
    <input id="ck-${esc(ci.key)}" type="checkbox" role="switch" name="granted" value="1"${checked}${disabled} aria-label="${esc(ci.label)} cookies">
  </span>
  <noscript><button class="btn secondary nojs-save" type="submit">Save</button></noscript>
</form>`;
    })
    .join('\n');

  const historyRows = (state.history ?? [])
    .map(
      (h) => `<tr>
  <td>${esc(h.recordedAt)}</td>
  <td>${esc(h.disclosureVersionId || '—')}</td>
  <td>${esc(h.sellerId || 'GreenPut')}</td>
  <td>${esc(h.channel)}</td>
  <td>${esc(h.eventType)}</td>
</tr>`,
    )
    .join('\n');

  const historyHtml =
    historyRows.length > 0
      ? `<div class="history-box" tabindex="0" aria-label="Consent history">
  <table>
    <thead><tr><th>Date</th><th>Disclosure version</th><th>Seller</th><th>Channel</th><th>Event</th></tr></thead>
    <tbody>${historyRows}</tbody>
  </table>
</div>`
      : '<p class="row-state">No consent events recorded yet.</p>';

  const inlineScript = `(function(){
  var token = ${JSON.stringify(token)};
  var statusEl = document.getElementById('pref-status');
  function setStatus(cls, text, retryFn){
    statusEl.className = 'status ' + cls;
    statusEl.textContent = text;
    if(retryFn){
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn secondary';
      btn.style.marginLeft = '12px';
      btn.textContent = 'Retry';
      btn.addEventListener('click', retryFn);
      statusEl.appendChild(btn);
    }
  }
  document.querySelectorAll('form[data-pref-form]').forEach(function(form){
    var input = form.querySelector('input[type="checkbox"][role="switch"]');
    var stateText = form.querySelector('[data-state-text]');
    if(!input || input.disabled) return;
    function send(){
      var kind = form.getAttribute('data-kind');
      var checked = input.checked;
      var payload = { token: token, kind: kind };
      if(kind === 'email_list'){ payload.listId = form.getAttribute('data-list-id'); payload.granted = checked; }
      else if(kind === 'channel'){ payload.channel = form.getAttribute('data-channel'); payload.granted = checked; }
      else if(kind === 'seller'){ payload.sellerId = form.getAttribute('data-seller-id'); payload.granted = checked; }
      else if(kind === 'sale_share'){ payload.optOut = checked; }
      else if(kind === 'limit_sensitive_data'){ payload.limit = checked; }
      else if(kind === 'cookies'){ var ck = form.getAttribute('data-cookie-key'); payload.categories = {}; payload.categories[ck] = checked; }
      fetch('/api/preferences/update', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload)
      }).then(function(r){ return r.json().then(function(d){ return { ok: r.ok, status: r.status, data: d }; }); })
      .then(function(res){
        if(res.data && res.data.pendingConfirmation){
          input.checked = false;
          if(stateText) stateText.textContent = 'Unsubscribed — Check your inbox to confirm';
          setStatus('warn', res.data.message || 'Check your inbox to confirm');
          input.focus();
          return;
        }
        if(!res.ok || !res.data || !res.data.ok){
          input.checked = !checked;
          var msg = (res.data && res.data.message) || 'Could not save change. Please try again.';
          setStatus('err', msg, res.data && res.data.suppressed ? null : send);
          input.focus();
          return;
        }
        if(stateText){
          if(kind === 'sale_share') stateText.textContent = checked ? 'Opted out' : 'Allowed';
          else if(kind === 'limit_sensitive_data') stateText.textContent = checked ? 'Limited' : 'Standard';
          else if(kind === 'cookies') stateText.textContent = checked ? 'On' : 'Off';
          else stateText.textContent = checked ? 'Subscribed' : 'Unsubscribed';
        }
        setStatus('ok', res.data.message || 'Saved.');
        input.focus();
      }).catch(function(){
        input.checked = !checked;
        setStatus('err', 'Network error while saving.', send);
        input.focus();
      });
    }
    input.addEventListener('change', send);
  });
})();`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${title}</title>
<style nonce="${esc(nonce)}">${PREFS_CSS}</style>
</head>
<body>
<main class="shell">
  <header>
    <a class="brand" href="/">${siteName}</a>
    ${state.contactMasked ? `<span class="masked">${esc(state.contactMasked)}</span>` : ''}
  </header>
  <h1>Privacy &amp; communication preferences</h1>
  <p class="lead">Every toggle saves immediately in one action. Withdrawing consent is as easy as granting it.</p>
  <div id="pref-status" class="${statusClass}" role="status" aria-live="polite">${esc(statusText)}</div>

  <fieldset>
    <legend>Email lists</legend>
    ${emailListsHtml}
    <form method="POST" action="${actionUrl}" style="margin-top:12px">
      <input type="hidden" name="kind" value="unsubscribe_all">
      <button class="btn danger" type="submit">Unsubscribe from all</button>
    </form>
  </fieldset>

  <fieldset>
    <legend>Channels</legend>
    ${channelsHtml}
  </fieldset>

  <fieldset>
    <legend>Sellers</legend>
    ${sellersHtml}
  </fieldset>

  <fieldset>
    <legend>Sale or share of personal information</legend>
    <form class="row" method="POST" action="${actionUrl}" data-pref-form data-kind="sale_share">
      <input type="hidden" name="kind" value="sale_share">
      <div class="row-meta">
        <label class="row-title" for="priv-sale-share">Do not sell or share my personal information</label>
        <span class="row-state" data-state-text>${esc(saleShareLabel)}</span>
      </div>
      <span class="toggle-wrap">
        <input id="priv-sale-share" type="checkbox" role="switch" name="optOut" value="1"${saleShareChecked} aria-label="Do not sell or share my personal information">
      </span>
      <noscript><button class="btn secondary nojs-save" type="submit">Save</button></noscript>
    </form>
  </fieldset>

  <fieldset>
    <legend>Limit sensitive personal information</legend>
    <form class="row" method="POST" action="${actionUrl}" data-pref-form data-kind="limit_sensitive_data">
      <input type="hidden" name="kind" value="limit_sensitive_data">
      <div class="row-meta">
        <label class="row-title" for="priv-limit-sens">Limit use of my sensitive personal information</label>
        <span class="row-state" data-state-text>${esc(limitSensLabel)}</span>
      </div>
      <span class="toggle-wrap">
        <input id="priv-limit-sens" type="checkbox" role="switch" name="limit" value="1"${limitSensChecked} aria-label="Limit use of my sensitive personal information">
      </span>
      <noscript><button class="btn secondary nojs-save" type="submit">Save</button></noscript>
    </form>
  </fieldset>

  <fieldset>
    <legend>Cookie choices</legend>
    ${cookiesHtml}
  </fieldset>

  <fieldset>
    <legend>Consent history</legend>
    ${historyHtml}
  </fieldset>

  ${renderFooter(content)}
</main>
<script nonce="${esc(nonce)}">${inlineScript}</script>
</body>
</html>`;
}

function htmlResponse(html, nonce, status = 200) {
  return new Response(html, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      ...PRIVATE_BASE_HEADERS,
      ...baseSecurityHeaders(nonce),
    },
  });
}

/**
 * Preferences center HTTP route handler for GreenPut Worker:
 *   - Public consumer HTML: GET/POST /preferences, /preferences/request-link, /preferences/:token
 *   - Public consumer token-gated JSON API: /api/preferences/{link,state,history,update,unsubscribe-all}
 *   - Private-host owner/reader JSON API: /api/preferences/owner/{state,history,update}
 *     (svc-test-owner reader = GET/HEAD only, 403 read-only on writes; owner = GET/HEAD/POST).
 */
export async function preferencesRoute(request, env, { content } = {}) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  const gpc = detectGpc({ headers: request.headers });
  const region = request.headers.get('cf-ipcountry') || url.searchParams.get('region') || 'US';

  // ---- Private-host owner/reader API (/api/preferences/owner/*) ----
  if (path.startsWith('/api/preferences/owner/')) {
    const isPrivate = isPrivateHost(url.hostname, content?.domain, env) || LOCAL_HOSTS.has(url.hostname);
    if (!isPrivate) return jsonReply({ ok: false, error: 'not-found' }, 404);
    const who = await requireOwner(request, env);
    if (who.deny) {
      if (who.deny === 'read-only') return jsonReply({ ok: false, error: 'read-only' }, 403);
      if (who.deny === 'not-configured') return jsonReply({ ok: false, error: 'not-configured' }, 403);
      return jsonReply({ ok: false, error: 'unauthorized' }, 401);
    }
    const role = who.role;
    if (role !== 'owner' && role !== 'reader') {
      return jsonReply({ ok: false, error: 'forbidden' }, 403);
    }
    if (!env?.LEADS || typeof env.LEADS.fetch !== 'function') {
      return jsonReply({ ok: false, error: 'leads-binding-missing' }, 503);
    }
    const isRead = method === 'GET' || method === 'HEAD';
    if (!isRead && role === 'reader') {
      return jsonReply({ ok: false, error: 'read-only' }, 403);
    }
    if (isRead && path === '/api/preferences/owner/state') {
      const subjectId = url.searchParams.get('subjectId') || '';
      const r = await getPreferencesStateClient(env.LEADS, { subjectId, gpc: gpc ? '1' : '0', region });
      return jsonReply(r.data, r.status);
    }
    if (isRead && path === '/api/preferences/owner/history') {
      const subjectId = url.searchParams.get('subjectId') || '';
      const r = await getPreferencesHistoryClient(env.LEADS, { subjectId });
      return jsonReply(r.data, r.status);
    }
    if (method === 'POST' && path === '/api/preferences/owner/update') {
      const body = await request.json().catch(() => null);
      if (!body || typeof body !== 'object') return jsonReply({ ok: false, error: 'invalid-body' }, 400);
      const actorId = await opaqueActorId(who.email);
      const { actorType: _at, actorId: _ai, ...safeOwnerBody } = body;
      const r = await updatePreferenceClient(env.LEADS, { ...safeOwnerBody, gpc, region }, { actorId });
      return jsonReply(r.data, r.status);
    }
    return jsonReply({ ok: false, error: 'not-found' }, 404);
  }

  // ---- Public consumer token-gated JSON API (/api/preferences/*) ----
  if (path.startsWith('/api/preferences/')) {
    if (!env?.LEADS || typeof env.LEADS.fetch !== 'function') {
      return jsonReply({ ok: false, error: 'leads-binding-missing' }, 503);
    }
    if (method === 'POST' && path === '/api/preferences/link') {
      const body = await request.json().catch(() => null);
      if (!body || typeof body !== 'object') return jsonReply({ ok: false, error: 'invalid-body' }, 400);
      const r = await requestPreferencesLinkClient(env.LEADS, body);
      if (r.status === 429) return jsonReply({ ok: false, error: 'rate-limited' }, 429);
      if (r.status === 400) return jsonReply({ ok: false, error: 'invalid-contact' }, 400);
      // Anti-enumeration: never return raw token or PII to public unverified caller.
      return jsonReply(
        { ok: true, message: 'If that contact is on file, a new preferences link is on its way.' },
        202,
      );
    }
    if ((method === 'GET' || method === 'HEAD') && path === '/api/preferences/state') {
      const token = url.searchParams.get('token') || '';
      if (!token) return jsonReply({ ok: false, error: 'invalid-token' }, 401);
      const r = await getPreferencesStateClient(env.LEADS, { token, gpc: gpc ? '1' : '0', region });
      return jsonReply(r.data, r.status);
    }
    if ((method === 'GET' || method === 'HEAD') && path === '/api/preferences/history') {
      const token = url.searchParams.get('token') || '';
      if (!token) return jsonReply({ ok: false, error: 'invalid-token' }, 401);
      const r = await getPreferencesHistoryClient(env.LEADS, { token });
      return jsonReply(r.data, r.status);
    }
    if (method === 'POST' && path === '/api/preferences/update') {
      const body = await request.json().catch(() => null);
      if (!body || typeof body !== 'object' || typeof body.token !== 'string' || !body.token) {
        return jsonReply({ ok: false, error: 'invalid-token' }, 401);
      }
      const { actorType: _at, actorId: _ai, subjectId: _sid, ...safeConsumerBody } = body;
      const r = await updatePreferenceClient(env.LEADS, { ...safeConsumerBody, gpc, region, pageUrl: url.origin + '/preferences' });
      return jsonReply(r.data, r.status);
    }
    if (method === 'POST' && path === '/api/preferences/unsubscribe-all') {
      const body = await request.json().catch(() => null);
      if (!body || typeof body !== 'object' || typeof body.token !== 'string' || !body.token) {
        return jsonReply({ ok: false, error: 'invalid-token' }, 401);
      }
      const r = await unsubscribeAllClient(env.LEADS, { token: body.token, gpc, region, pageUrl: url.origin + '/preferences' });
      return jsonReply(r.data, r.status);
    }
    return jsonReply({ ok: false, error: 'not-found' }, 404);
  }

  // ---- Consumer HTML view (/preferences, /preferences/request-link, /preferences/:token) ----
  if (path !== '/preferences' && !path.startsWith('/preferences/')) return null;
  const nonce = makeNonce();

  if (path === '/preferences' && (method === 'GET' || method === 'HEAD')) {
    return htmlResponse(renderPreferencesPage({ content, nonce, gpc }), nonce, 200);
  }

  if (path === '/preferences/request-link' && method === 'POST') {
    let contact = '';
    try {
      const fd = await request.formData();
      contact = String(fd.get('contact') ?? '').trim();
    } catch {
      contact = '';
    }
    if (env?.LEADS && typeof env.LEADS.fetch === 'function' && contact) {
      await requestPreferencesLinkClient(env.LEADS, { contact }).catch(() => null);
    }
    return htmlResponse(renderPreferencesPage({ content, nonce, gpc, linkRequested: true }), nonce, 200);
  }

  const token = decodeURIComponent(path.slice('/preferences/'.length));
  if (!token || token.includes('/')) {
    return htmlResponse(renderPreferencesPage({ content, nonce, gpc, tokenError: 'invalid-token' }), nonce, 401);
  }
  if (!env?.LEADS || typeof env.LEADS.fetch !== 'function') {
    return htmlResponse(
      renderPreferencesPage({ content, nonce, gpc, errorMessage: 'Preferences service is temporarily unavailable.' }),
      nonce,
      503,
    );
  }

  if (method === 'GET' || method === 'HEAD') {
    const r = await getPreferencesStateClient(env.LEADS, { token, gpc: gpc ? '1' : '0', region });
    if (!r.ok || !r.data?.ok) {
      return htmlResponse(
        renderPreferencesPage({ content, nonce, gpc, tokenError: r.data?.error || 'invalid-token' }),
        nonce,
        401,
      );
    }
    return htmlResponse(renderPreferencesPage({ content, nonce, state: r.data, token, gpc }), nonce, 200);
  }

  if (method === 'POST') {
    let fd;
    try {
      fd = await request.formData();
    } catch {
      fd = new FormData();
    }
    const kind = String(fd.get('kind') ?? '').trim();
    const payload = { token, kind, gpc, region, pageUrl: url.origin + '/preferences' };
    if (kind === 'email_list') {
      payload.listId = String(fd.get('listId') ?? '');
      payload.granted = fd.get('granted') === '1';
    } else if (kind === 'channel') {
      payload.channel = String(fd.get('channel') ?? '');
      payload.granted = fd.get('granted') === '1';
    } else if (kind === 'seller') {
      payload.sellerId = String(fd.get('sellerId') ?? '');
      payload.granted = fd.get('granted') === '1';
    } else if (kind === 'sale_share') {
      payload.optOut = fd.get('optOut') === '1';
    } else if (kind === 'limit_sensitive_data') {
      payload.limit = fd.get('limit') === '1';
    } else if (kind === 'cookies') {
      const ck = String(fd.get('cookieKey') ?? '');
      payload.categories = { [ck]: fd.get('granted') === '1' };
    }
    const upd = await updatePreferenceClient(env.LEADS, payload);
    if (upd.status === 401) {
      return htmlResponse(
        renderPreferencesPage({ content, nonce, gpc, tokenError: upd.data?.error || 'invalid-token' }),
        nonce,
        401,
      );
    }
    const state = upd.data?.state || (await getPreferencesStateClient(env.LEADS, { token, gpc: gpc ? '1' : '0', region })).data;
    const statusMessage = upd.ok && upd.data?.ok ? upd.data.message || 'Saved.' : '';
    const errorMessage = !upd.ok || !upd.data?.ok ? upd.data?.message || 'Could not save change.' : '';
    return htmlResponse(
      renderPreferencesPage({ content, nonce, state: state?.ok ? state : null, token, statusMessage, errorMessage, gpc }),
      nonce,
      upd.ok ? 200 : upd.status,
    );
  }

  return null;
}
