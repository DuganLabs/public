// duganlabs T27 (brief F25): the dogfooding scorecard at private.duganlabs.com/scorecard.
// Pure model (buildDogfoodReport) plus an upstream wrapper for createPrivateGate (withScorecard). The gate has already
// checked the owner passkey session (fail closed, 302 to /login) before the wrapper runs, so nothing here is public.
// Read-only: GET and HEAD only.
//
// Data: dl-leads GET /scorecard through the LEADS service binding (greenput T32, #330): one row per domain with counters
// and latencies only. Every row is reduced to the known counter fields before use, so no address, name, hash or free text
// can reach the page even if the upstream answer changes. Numbers are never invented: a metric without data says so.
//
//   GET /scorecard       HTML scorecard
//   GET /scorecard.json  the same model as JSON (weekly roll-up for Chief / SEM)
//   GET /scorecard.md    the weekly roll-up as Markdown
import { layout, monogram } from '@duganlabs/basenative/render';
import { html, raw } from '@duganlabs/basenative/escape';
import { withBrand } from '@duganlabs/basenative/brand';
import { hasMark, inlineMark } from '@duganlabs/basenative/logo';
import { buildScorecard, percentile } from '@duganlabs/greenput/scorecard';
import { GATE } from '@duganlabs/greenput/gate';
import { PM_CSS, PORTFOLIO_CSS } from './page.js';

export const SCORECARD_PATH = '/scorecard';
export const SCORECARD_LINK = { href: SCORECARD_PATH, icon: 'trend', title: 'Dogfooding scorecard', text: 'GreenPut email subscribe metrics and acceptance gate' };
export const FLOW_TYPES = ['email-subscribe'];

const SECURITY = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'cross-origin-opener-policy': 'same-origin',
  'cache-control': 'private, no-store',
  'x-robots-tag': 'noindex, nofollow',
};
const COUNTS = ['sent', 'pending', 'confirmed', 'unsubscribed', 'suppressed', 'hardBounces', 'softBounces', 'complaints', 'flowErrors'];
const DOMAIN = /^[a-z0-9][a-z0-9-]{0,62}(?:\.[a-z0-9][a-z0-9-]{0,62})*$/;
const WEEK = 7 * 86400000;
const DAY = 86400000;
const nonceOf = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
const PT_TIME = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const ptTime = (iso) => PT_TIME.format(new Date(iso)).replace(/\s/g, ' ') + ' PT';

const isCount = (v) => Number.isInteger(v) && v >= 0;
const samples = (v) => (Array.isArray(v) ? v.filter((x) => Number.isInteger(x) && x >= 0) : []);

/**
 * Reduce whatever dl-leads answered to counter rows only. Unknown fields are dropped; a row whose domain is not a plain
 * hostname or source tag, or whose counters are not integers >= 0, is dropped and counted. Returns null if not an array.
 */
export function sanitizeRows(input, migrated = new Set()) {
  if (!Array.isArray(input)) return null;
  const rows = [];
  let dropped = 0;
  for (const r of input) {
    if (!r || typeof r !== 'object' || typeof r.domain !== 'string' || !DOMAIN.test(r.domain) || COUNTS.some((k) => r[k] !== undefined && !isCount(r[k]))) { dropped++; continue; }
    const row = { domain: r.domain, migrated: migrated.has(r.domain) };
    for (const k of COUNTS) row[k] = r[k] ?? 0;
    row.intakeMs = samples(r.intakeMs);
    row.unsubscribeMs = samples(r.unsubscribeMs);
    // Optional gate inputs (greenput T418923): kept only when dl-leads records them.
    if (typeof r.firstSendAt === 'string' && !Number.isNaN(Date.parse(r.firstSendAt))) row.firstSendAt = r.firstSendAt;
    if (isCount(r.unsubscribeFailures)) row.unsubscribeFailures = r.unsubscribeFailures;
    rows.push(row);
  }
  return { rows, dropped };
}

const pct = (x) => (x === null || x === undefined ? 'no data' : (x * 100).toFixed(x > 0 && x < 0.001 ? 3 : 2).replace(/\.?0+$/, '') + '%');
const ms = (x) => (x === null || x === undefined ? 'no data' : x + ' ms');

/** Delivery rate: sends not recorded as a hard bounce, over sends. Null without sends. */
const deliveryRate = (sent, hard) => (sent > 0 ? Math.max(0, sent - hard) / sent : null);

/** Cards tagged "source: dogfood" on the given boards, opened and closed (done or dropped). */
export function dogfoodIssues(boards = []) {
  const out = { opened: 0, closed: 0, items: [] };
  for (const b of boards) {
    for (const c of b?.pm?.project?.backlog ?? []) {
      const tagged = /^dogfood\b/i.test(String(c.props?.source ?? '')) || Object.values(c.props ?? {}).some((v) => /source:\s*dogfood/i.test(String(v))) || /source:\s*dogfood/i.test(c.title ?? '');
      if (!tagged) continue;
      const closed = c.status === 'done' || c.status === 'dropped';
      out.opened++;
      if (closed) out.closed++;
      out.items.push({ board: b.app, id: c.id, title: c.title, status: c.status, closed });
    }
  }
  return out;
}

/**
 * Acceptance gate for one flow type, criterion by criterion (F25):
 *   >= 30 days on >= 3 DuganLabs domains, bounce rate < 2%, complaint rate < 0.1%, 0 unsubscribe failures, 0 Sev-1 incidents.
 * Days come from each domain's firstSendAt, unsubscribe failures from a recorded count, Sev-1 from sev1Incidents (a number
 * supplied by operations). Anything not recorded is "unknown" and can never pass: the gate fails closed.
 * Rates are measured over all sends of the migrated DuganLabs domains.
 */
export function flowGate({ rows, migratedDomains, sev1Incidents = null, unsubscribeFailures = null, now = Date.now(), gate = GATE }) {
  const onFlow = rows.filter((r) => migratedDomains.has(r.domain));
  const sent = onFlow.reduce((a, r) => a + r.sent, 0);
  const hard = onFlow.reduce((a, r) => a + r.hardBounces, 0);
  const complaints = onFlow.reduce((a, r) => a + r.complaints, 0);
  const crit = [];

  const dated = onFlow.filter((r) => r.sent > 0 && r.firstSendAt);
  const daysOf = (r) => Math.max(0, Math.floor((now - Date.parse(r.firstSendAt)) / DAY));
  if (!dated.length) {
    crit.push({ id: 'days', label: gate.minDays + '+ days on ' + gate.minDomains + '+ DuganLabs domains', status: 'unknown', detail: 'first send date per domain is not recorded by dl-leads yet; 0 of ' + gate.minDomains + ' domains can be shown to have ' + gate.minDays + ' days' });
  } else {
    const mature = dated.filter((r) => daysOf(r) >= gate.minDays);
    crit.push({ id: 'days', label: gate.minDays + '+ days on ' + gate.minDomains + '+ DuganLabs domains', status: mature.length >= gate.minDomains ? 'pass' : 'fail', detail: mature.length + ' of ' + gate.minDomains + ' domains at ' + gate.minDays + '+ days (' + dated.map((r) => r.domain + ': ' + daysOf(r) + ' d').join(', ') + ')' });
  }

  const bounce = sent > 0 ? hard / sent : null;
  crit.push({ id: 'bounce', label: 'bounce rate below ' + gate.maxBounceRate * 100 + '%', status: bounce === null ? 'unknown' : bounce < gate.maxBounceRate ? 'pass' : 'fail', detail: bounce === null ? 'no sends recorded yet' : pct(bounce) + ' (' + hard + ' hard bounces / ' + sent + ' sends)' });

  const complaint = sent > 0 ? complaints / sent : null;
  crit.push({ id: 'complaint', label: 'complaint rate below ' + gate.maxComplaintRate * 100 + '%', status: complaint === null ? 'unknown' : complaint < gate.maxComplaintRate ? 'pass' : 'fail', detail: complaint === null ? 'no sends recorded yet' : pct(complaint) + ' (' + complaints + ' complaints / ' + sent + ' sends)' });

  // The flow-wide total from dl-leads (header x-dl-unsubscribe-failures) wins: it includes failures that could not be
  // attributed to a domain and is known even when no domain has a row yet. Otherwise sum the per-domain counts.
  const ufKnown = onFlow.length > 0 && onFlow.every((r) => isCount(r.unsubscribeFailures));
  const uf = isCount(unsubscribeFailures) ? unsubscribeFailures : ufKnown ? onFlow.reduce((a, r) => a + r.unsubscribeFailures, 0) : null;
  crit.push({ id: 'unsubscribe', label: '0 unsubscribe failures', status: uf === null ? 'unknown' : uf === 0 ? 'pass' : 'fail', detail: uf === null ? 'unsubscribe failures are not recorded by dl-leads yet' : uf + ' recorded' });

  const s1 = isCount(sev1Incidents) ? sev1Incidents : null;
  crit.push({ id: 'sev1', label: '0 Sev-1 incidents', status: s1 === null ? 'unknown' : s1 === 0 ? 'pass' : 'fail', detail: s1 === null ? 'no Sev-1 incident record is kept in the repo or dl-leads; confirm from the incident cards before offering the flow' : s1 + ' recorded' });

  return { pass: crit.every((c) => c.status === 'pass'), criteria: crit, domains: onFlow.map((r) => r.domain) };
}

/**
 * tenants: [{ app, content }] for every DuganLabs site. A domain counts as migrated when its content.json enables
 * signup with double opt-in (the GreenPut email-subscribe flow, brief F24).
 * boards: [{ app, pm }] scanned for "source: dogfood" cards.
 */
export function buildDogfoodReport({ leadsRows, leadsError = null, tenants = [], boards = [], sev1Incidents = null, unsubscribeFailures = null, now = new Date() }) {
  const migrated = new Set(tenants.filter((t) => t?.content?.signup?.enabled === true && t?.content?.signup?.doubleOptIn?.enabled === true && typeof t.content.domain === 'string').map((t) => t.content.domain));
  const clean = leadsRows === null || leadsRows === undefined ? null : sanitizeRows(leadsRows, migrated);
  const error = leadsError ?? (leadsRows !== null && leadsRows !== undefined && clean === null ? 'dl-leads /scorecard did not return a list' : null);
  const rows = clean?.rows ?? [];
  // Every migrated domain is listed, even with no events yet, so an empty domain reads as "no data", not as missing.
  const seen = new Set(rows.map((r) => r.domain));
  // T418923: when dl-leads records unsubscribe failures (flow-wide total present), a migrated domain with no row has 0.
  const recorded = isCount(unsubscribeFailures) || rows.some((r) => isCount(r.unsubscribeFailures)) ? { unsubscribeFailures: 0 } : {};
  const all = [...rows, ...[...migrated].filter((d) => !seen.has(d)).map((d) => ({ domain: d, migrated: true, sent: 0, pending: 0, confirmed: 0, unsubscribed: 0, suppressed: 0, hardBounces: 0, softBounces: 0, complaints: 0, flowErrors: 0, intakeMs: [], unsubscribeMs: [], ...recorded }))].sort((a, b) => a.domain.localeCompare(b.domain));
  const card = buildScorecard(all);
  const domains = card.domains.map((d, i) => ({
    ...d,
    deliveryRate: deliveryRate(d.sent, d.hardBounces),
    unsubscribeLatencyP95Ms: d.p95UnsubscribeMs,
    unsubscribeFailures: isCount(all[i].unsubscribeFailures) ? all[i].unsubscribeFailures : null,
    firstSendAt: all[i].firstSendAt ?? null,
  }));
  const intake = all.flatMap((r) => r.intakeMs ?? []);
  const unsub = all.flatMap((r) => r.unsubscribeMs ?? []);
  const t = card.totals;
  const gates = FLOW_TYPES.map((flow) => ({ flow, ...flowGate({ rows: all, migratedDomains: migrated, sev1Incidents, unsubscribeFailures, now: now.getTime() }) }));
  return {
    generatedAt: now.toISOString(),
    windowStart: new Date(now.getTime() - WEEK).toISOString(),
    source: error ? 'unavailable' : 'dl-leads GET /scorecard (LEADS binding)',
    error,
    droppedRows: clean?.dropped ?? 0,
    domains,
    totals: {
      ...t,
      deliveryRate: deliveryRate(t.sent, domains.reduce((a, d) => a + d.hardBounces, 0)),
      unsubscribed: domains.reduce((a, d) => a + d.unsubscribed, 0),
      p95IntakeMs: percentile(intake, 95),
      p95UnsubscribeMs: percentile(unsub, 95),
      unsubscribeSamples: unsub.length,
      unsubscribeFailures: isCount(unsubscribeFailures) ? unsubscribeFailures : all.length && all.every((r) => isCount(r.unsubscribeFailures)) ? all.reduce((a, r) => a + r.unsubscribeFailures, 0) : null,
    },
    migrated: { count: migrated.size, domains: [...migrated].sort() },
    gates,
    dogfoodIssues: dogfoodIssues(boards),
  };
}

/** Read dl-leads /scorecard through the LEADS binding. Never throws; an error becomes an honest "unavailable". */
export async function fetchLeadsScorecard(env) {
  if (!env?.LEADS || typeof env.LEADS.fetch !== 'function') return { rows: null, error: 'LEADS binding not configured' };
  try {
    const r = await env.LEADS.fetch('https://leads.internal/scorecard', { method: 'GET' });
    if (!r.ok) return { rows: null, error: 'dl-leads /scorecard answered HTTP ' + r.status };
    // T418923: flow-wide gate inputs travel as headers beside the row array. Absent (older dl-leads) means not recorded.
    const hdr = (name) => { const v = r.headers.get(name); return v !== null && /^\d{1,9}$/.test(v.trim()) ? Number(v.trim()) : null; };
    return { rows: await r.json(), error: null, sev1Incidents: hdr('x-dl-sev1-incidents'), unsubscribeFailures: hdr('x-dl-unsubscribe-failures') };
  } catch {
    return { rows: null, error: 'dl-leads /scorecard could not be reached' };
  }
}

const STATUS_TEXT = { pass: 'Pass', fail: 'Fail', unknown: 'Not enough data' };

const SCORECARD_CSS = String.raw`
.pm .scroll{overflow-x:auto;max-inline-size:100%}
.pm table{border-collapse:collapse;width:100%;font-size:.875rem;font-variant-numeric:tabular-nums}
.pm th,.pm td{text-align:start;padding:8px 10px;border-bottom:1px solid var(--line);white-space:nowrap}
.pm th{color:var(--muted);font-weight:600}
.pm td.num,.pm th.num{text-align:end}
.pm .gate{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.pm .gate li{display:grid;grid-template-columns:auto minmax(0,1fr);gap:2px 10px;background:var(--bn-surface,var(--surface));border:1px solid var(--line);border-radius:12px;padding:10px 12px}
.pm .gate .d{grid-column:2;color:var(--muted);font-size:.8125rem;overflow-wrap:anywhere}
.pm .verdict{font-weight:700}
.pm .v-pass{color:var(--ok)}
.pm .v-fail{color:var(--err)}
.pm .v-unknown{color:var(--muted)}
.pm pre.roll{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--bn-surface,var(--surface));border:1px solid var(--line);border-radius:12px;padding:12px;font-size:.8125rem}
`;

const brandEl = (c) => (hasMark(c) ? raw('<span class="mark mark-svg" aria-hidden="true">' + inlineMark(c) + '</span>') : html`<span class="mark" aria-hidden="true">${monogram(c)}</span>`);

export function scorecardPage(c, m, { nonce, home = '/', logout = '/logout' }) {
  const t = m.totals;
  const cols = [
    ['Sent', (d) => d.sent], ['Confirmed', (d) => d.confirmed], ['Pending', (d) => d.pending],
    ['Confirmation rate', (d) => pct(d.confirmationRate)], ['Delivery rate', (d) => pct(d.deliveryRate)],
    ['Bounce rate', (d) => pct(d.bounceRate)], ['Complaint rate', (d) => pct(d.complaintRate)],
    ['Unsubscribed', (d) => d.unsubscribed], ['Unsubscribe latency p95', (d) => ms(d.unsubscribeLatencyP95Ms)],
    ['Unsubscribe failures', (d) => (d.unsubscribeFailures === null ? 'not recorded' : d.unsubscribeFailures)],
    ['Flow errors', (d) => d.flowErrors], ['Intake latency p95', (d) => ms(d.p95IntakeMs)],
  ];
  const body = html`<div class="app">
<header class="bar"><div class="wrap">
  <a class="brand" href="${home}">${brandEl(c)}<span>${c.name}</span><span class="pill">Private</span></a>
  <div class="who"><a href="/pm">Portfolio</a><a href="${home}">Hub</a><a href="${logout}">Sign out</a></div>
</div></header>
<style nonce="${nonce}">${raw(PM_CSS)}${raw(PORTFOLIO_CSS)}${raw(SCORECARD_CSS)}</style>
<main id="main" tabindex="-1" class="wrap page pm">
  <h1>Dogfooding scorecard</h1>
  <p class="sub">GreenPut email subscribe on the DuganLabs domains, from real events in dl-leads. Counters and latencies only, no personal data.</p>
  <p class="updated">Rendered <time datetime="${m.generatedAt}">${ptTime(m.generatedAt)}</time>. Source: ${m.source}.</p>
  ${m.error ? html`<p class="tile-err" role="alert">Counters unavailable: ${m.error}. Nothing below is estimated.</p>` : ''}
  ${m.droppedRows ? html`<p class="tile-err" role="alert">${m.droppedRows} upstream row(s) were dropped because they were malformed.</p>` : ''}
  <dl class="stats" aria-label="Totals">
    <div class="stat"><dt>Migrated domains</dt><dd>${m.migrated.count}</dd></div>
    <div class="stat"><dt>Sends</dt><dd>${t.sent}</dd></div>
    <div class="stat"><dt>Confirmation rate</dt><dd>${pct(t.confirmationRate)}</dd></div>
    <div class="stat"><dt>Delivery rate</dt><dd>${pct(t.deliveryRate)}</dd></div>
    <div class="stat"><dt>Bounce rate</dt><dd>${pct(t.bounceRate)}</dd></div>
    <div class="stat"><dt>Complaint rate</dt><dd>${pct(t.complaintRate)}</dd></div>
    <div class="stat"><dt>Flow errors</dt><dd>${t.flowErrors}</dd></div>
    <div class="stat"><dt>Intake p95</dt><dd>${ms(t.p95IntakeMs)}</dd></div>
    <div class="stat"><dt>Unsubscribe p95</dt><dd>${ms(t.p95UnsubscribeMs)}</dd></div>
  </dl>
  <h2 id="gate-h">Acceptance gate</h2>
  ${m.gates.map((g) => html`<h3>${g.flow}: <span class="verdict ${g.pass ? 'v-pass' : 'v-fail'}">${g.pass ? 'PASS, may be offered to customers' : 'NOT PASSED, not offered to customers'}</span></h3>
  <ul class="gate" aria-labelledby="gate-h">${g.criteria.map((k) => html`<li data-criterion="${k.id}" data-status="${k.status}"><span class="verdict v-${k.status}">${STATUS_TEXT[k.status]}</span><span>${k.label}</span><span class="d">${k.detail}</span></li>`)}</ul>`)}
  <h2 id="domains-h">Per domain</h2>
  <div class="scroll"><table aria-labelledby="domains-h">
    <thead><tr><th scope="col">Domain</th><th scope="col">Migrated</th>${cols.map(([h]) => html`<th scope="col" class="num">${h}</th>`)}</tr></thead>
    <tbody>${m.domains.length ? m.domains.map((d) => html`<tr data-domain="${d.domain}"><th scope="row">${d.domain}</th><td>${d.migrated ? 'yes' : 'no'}</td>${cols.map(([, f]) => html`<td class="num">${f(d)}</td>`)}</tr>`) : html`<tr><td colspan="${cols.length + 2}">No domains reported yet.</td></tr>`}</tbody>
  </table></div>
  <h2 id="migrated-h">Migrated domains (${m.migrated.count})</h2>
  <p>${m.migrated.domains.join(', ') || 'None.'}</p>
  <h2 id="dogfood-h">Dogfood-found issues</h2>
  <p>${m.dogfoodIssues.opened} opened, ${m.dogfoodIssues.closed} closed (cards tagged <code>source: dogfood</code> on the greenput and basenative boards).</p>
  ${m.dogfoodIssues.items.length ? html`<ul class="items">${m.dogfoodIssues.items.map((i) => html`<li class="item"><span class="id">${i.board}/${i.id}</span><span class="t">${i.title}</span><span class="meta"><span>${i.status}</span></span></li>`)}</ul>` : ''}
  <h2 id="weekly-h">Weekly roll-up</h2>
  <p>Machine-readable: <a href="/scorecard.json">/scorecard.json</a> · <a href="/scorecard.md">/scorecard.md</a></p>
  <pre class="roll">${weeklyMarkdown(m)}</pre>
  <p class="src">Definitions: confirmation rate = confirmed / (confirmed + pending). Delivery rate = (sends - hard bounces) / sends. Bounce rate = hard bounces / sends. Complaint rate = complaints / sends. Latencies are nearest-rank p95. Runbook: <code>docs/runbooks/greenput-email-subscribe.md</code>.</p>
</main></div>`;
  return layout(c, { title: 'Dogfooding scorecard · ' + c.name, description: 'Private dogfooding scorecard.', nonce, body, path: SCORECARD_PATH, noindex: true });
}

/** Weekly roll-up as Markdown, counters only. */
export function weeklyMarkdown(m) {
  const t = m.totals;
  const lines = [
    '# Dogfooding weekly roll-up',
    '',
    'Generated: ' + m.generatedAt + ' (all recorded events to date). Source: ' + m.source + '.',
    ...(m.error ? ['Counters unavailable: ' + m.error] : []),
    '',
    '## Totals',
    '- Sends: ' + t.sent,
    '- Confirmation rate: ' + pct(t.confirmationRate),
    '- Delivery rate: ' + pct(t.deliveryRate),
    '- Bounce rate: ' + pct(t.bounceRate),
    '- Complaint rate: ' + pct(t.complaintRate),
    '- Unsubscribe latency p95: ' + ms(t.p95UnsubscribeMs) + ' (' + t.unsubscribeSamples + ' samples); unsubscribe failures: ' + (isCount(t.unsubscribeFailures) ? t.unsubscribeFailures : 'not recorded'),
    '- Flow errors: ' + t.flowErrors,
    '- Intake latency p95: ' + ms(t.p95IntakeMs),
    '- Migrated domains: ' + m.migrated.count + ' (' + (m.migrated.domains.join(', ') || 'none') + ')',
    '',
    '## Acceptance gate',
    ...m.gates.flatMap((g) => ['- ' + g.flow + ': ' + (g.pass ? 'PASS' : 'NOT PASSED'), ...g.criteria.map((k) => '  - ' + STATUS_TEXT[k.status] + ': ' + k.label + ' (' + k.detail + ')')]),
    '',
    '## Per domain',
    '| Domain | Sent | Confirm % | Delivery % | Bounce % | Complaint % | Unsub p95 | Flow errors | Intake p95 |',
    '|---|---|---|---|---|---|---|---|---|',
    ...m.domains.map((d) => '| ' + [d.domain, d.sent, pct(d.confirmationRate), pct(d.deliveryRate), pct(d.bounceRate), pct(d.complaintRate), ms(d.unsubscribeLatencyP95Ms), d.flowErrors, ms(d.p95IntakeMs)].join(' | ') + ' |'),
    '',
    '## Dogfood-found issues',
    '- Opened: ' + m.dogfoodIssues.opened + ', closed: ' + m.dogfoodIssues.closed,
  ];
  return lines.join('\n') + '\n';
}

/**
 * Wrap an upstream (portfolioUpstream) so /scorecard, /scorecard.json and /scorecard.md are answered here and everything
 * else goes to next. Runs only after createPrivateGate has accepted the owner session.
 */
export function withScorecard(next, { content, tenants = [], boards = [], sev1Incidents = null, now = () => new Date() }) {
  if (typeof next !== 'function' || !content) throw new Error('withScorecard needs next and { content }');
  const c = withBrand(content);
  return async (request, env, who = {}) => {
    const path = new URL(request.url).pathname.replace(/\/+$/, '') || '/';
    if (path !== SCORECARD_PATH && path !== SCORECARD_PATH + '.json' && path !== SCORECARD_PATH + '.md') return next(request, env, who);
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD', ...SECURITY } });
    const { rows, error, sev1Incidents: recordedSev1, unsubscribeFailures } = await fetchLeadsScorecard(env);
    // An explicit sev1Incidents option (operations) wins; otherwise the count dl-leads recorded.
    const model = buildDogfoodReport({ leadsRows: rows, leadsError: error, tenants, boards, sev1Incidents: sev1Incidents ?? recordedSev1 ?? null, unsubscribeFailures: unsubscribeFailures ?? null, now: now() });
    const head = request.method === 'HEAD';
    if (path === SCORECARD_PATH + '.json') return new Response(head ? null : JSON.stringify(model), { headers: { 'content-type': 'application/json; charset=utf-8', ...SECURITY } });
    if (path === SCORECARD_PATH + '.md') return new Response(head ? null : weeklyMarkdown(model), { headers: { 'content-type': 'text/markdown; charset=utf-8', ...SECURITY } });
    const nonce = nonceOf();
    return new Response(head ? null : scorecardPage(c, model, { nonce }), {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': ["default-src 'none'", "script-src 'nonce-" + nonce + "'", "style-src 'nonce-" + nonce + "'", "img-src 'self' data:", "connect-src 'self'", "frame-src 'none'", "form-action 'self'", "base-uri 'none'", "frame-ancestors 'none'"].join('; '),
        ...SECURITY,
      },
    });
  };
}
